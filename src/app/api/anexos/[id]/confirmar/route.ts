// POST /api/anexos/<id>/confirmar — depois que o navegador mandou o arquivo
// para o Backblaze B2. O servidor confere o arquivo de verdade antes de
// liberar: existe, tem o tamanho declarado (até 10 MB) e os primeiros bytes
// batem com o tipo (PDF, JPG, PNG, WEBP ou XML). Não bateu → apaga e recusa.
//
// → 200 { anexo }   Erros: 400 · 401 · 403 · 404 · 422 (arquivo recusado) · 503 · 500

import { type NextRequest, NextResponse } from "next/server";
import { autorizarApi, registrarLog } from "@/lib/acessos/servidor";
import { createAdminClient } from "@/lib/supabase/admin";
import { apagarArquivo, conferirArquivo, configB2, copiarArquivo } from "@/lib/anexos/b2";
import { ANEXO_MAX_BYTES, detectarMimeReal, mimeConfere } from "@/lib/anexos/regras";
import {
  MODULO_DA_ORIGEM, NAO_CONFIGURADO, carregarAnexo, erro, origemDoAnexo,
} from "@/lib/anexos/servidor";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const anexo = await carregarAnexo(id).catch(() => null);
  const auth = await autorizarApi({
    modulos: anexo ? [MODULO_DA_ORIGEM[origemDoAnexo(anexo)]] : ["financeiro", "distribuicao"],
    nivel: "edicao",
  });
  if (!auth.ok) return auth.resposta;
  if (!anexo) return erro(404, "Anexo não encontrado.");
  if (anexo.enviado_por && anexo.enviado_por !== auth.user.id) {
    return erro(403, "Só quem iniciou o envio pode confirmá-lo.");
  }
  if (anexo.status === "ativo") return NextResponse.json({ anexo });

  const cfg = configB2();
  if (!cfg) return erro(503, NAO_CONFIGURADO);
  const admin = createAdminClient();

  let arquivo;
  try {
    arquivo = await conferirArquivo(cfg, anexo.storage_key);
  } catch (e) {
    console.error(`[anexos] falha ao conferir no B2: ${(e as Error).message}`);
    return erro(500, "Não foi possível conferir o arquivo enviado. Tente de novo.");
  }
  if (!arquivo) {
    return erro(404, "O arquivo não chegou ao armazenamento. Envie de novo.");
  }

  const detectado = detectarMimeReal(arquivo.inicio);
  const motivo =
    arquivo.tamanho > ANEXO_MAX_BYTES ? "o arquivo passa de 10 MB"
    : arquivo.tamanho !== anexo.tamanho ? "o tamanho recebido não confere com o arquivo escolhido"
    : !mimeConfere(anexo.mime, detectado) ? "o conteúdo do arquivo não é do tipo informado (PDF, JPG, PNG, WEBP ou XML)"
    : null;

  if (motivo) {
    try {
      await apagarArquivo(cfg, anexo.storage_key);
      await admin.from("anexos").delete().eq("id", anexo.id);
    } catch (e) {
      // Fica "pendente": a limpeza diária apaga o arquivo e o cadastro depois.
      console.warn(`[anexos] arquivo recusado não pôde ser apagado agora (${(e as Error).message}); a limpeza diária tenta de novo.`);
    }
    return erro(422, `Arquivo recusado: ${motivo}.`);
  }

  // Conferido: copia para a chave final, que o navegador nunca recebeu — o link
  // de envio não consegue mais trocar o arquivo (revisão de 13-dez).
  const chaveEnvio = anexo.storage_key;
  const chaveFinal = chaveEnvio.replace(/^uploads\//, "anexos/");
  if (chaveFinal !== chaveEnvio) {
    try {
      await copiarArquivo(cfg, chaveEnvio, chaveFinal, anexo.mime);
    } catch (e) {
      console.error(`[anexos] falha ao copiar para a chave final: ${(e as Error).message}`);
      return erro(500, "O arquivo chegou, mas não foi possível concluir o envio. Tente confirmar de novo.");
    }
  }

  const { data, error } = await admin.from("anexos")
    .update({ status: "ativo", confirmado_em: new Date().toISOString(), storage_key: chaveFinal })
    .eq("id", anexo.id)
    .select("*")
    .single();
  if (error || !data) return erro(500, "O arquivo chegou, mas não foi possível concluir o cadastro. Tente de novo.");

  if (chaveFinal !== chaveEnvio) {
    try { await apagarArquivo(cfg, chaveEnvio); } catch (e) {
      // Sobra em uploads/: a regra de ciclo de vida do bucket limpa (GUIA_BACKBLAZE.md).
      console.warn(`[anexos] cópia de envio não apagada (${(e as Error).message}).`);
    }
  }

  await registrarLog({
    tipo: "crud",
    acao: "anexo_enviado",
    descricao: `Anexo enviado: ${anexo.nome_arquivo}`,
    usuario: auth.acesso,
    metadados: { anexo_id: anexo.id, origem: origemDoAnexo(anexo), tipos: anexo.tipos ?? [anexo.tipo], lancamento_id: anexo.transacao_empresa_id ?? anexo.transacao_socio_id },
    req,
  });
  return NextResponse.json({ anexo: data });
}
