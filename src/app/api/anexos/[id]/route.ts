// /api/anexos/<id>
//
// GET     → 302 para um link assinado de 5 min no Backblaze B2 (abre no
//           navegador; ?download=1 baixa). Quem vê o módulo do lançamento abre.
//           É também o link que vai na capa: pede login como qualquer tela.
// PATCH   { tipos: [..] } → troca os tipos do documento (0078; { tipo } ainda vale).
// DELETE  → apaga o arquivo no B2 (todas as versões) e o cadastro.
//
// Erros: 400 · 401 · 403 · 404 · 409 (ainda não confirmado) · 503 (B2) · 500

import { type NextRequest, NextResponse } from "next/server";
import { autorizarApi, registrarLog } from "@/lib/acessos/servidor";
import { createAdminClient } from "@/lib/supabase/admin";
import { apagarArquivo, configB2, urlDeLeitura } from "@/lib/anexos/b2";
import { normalizarTipos, semColunaTipos } from "@/lib/anexos/regras";
import {
  MODULO_DA_ORIGEM, NAO_CONFIGURADO, carregarAnexo, erro, origemDoAnexo,
} from "@/lib/anexos/servidor";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const anexo = await carregarAnexo(id).catch(() => null);
  // Mesmo 404 para "não existe" e "não pode ver" vem DEPOIS da autorização.
  const auth = await autorizarApi({ modulos: anexo ? [MODULO_DA_ORIGEM[origemDoAnexo(anexo)]] : ["financeiro", "distribuicao"] });
  if (!auth.ok) {
    // Link aberto da capa (PDF) sem sessão: leva para o login em vez de um JSON.
    if (auth.resposta.status === 401) return NextResponse.redirect(new URL("/login", req.url), 302);
    return auth.resposta;
  }
  if (!anexo) return erro(404, "Anexo não encontrado.");
  if (anexo.status !== "ativo") return erro(409, "Este anexo ainda não terminou de ser enviado.");

  const cfg = configB2();
  if (!cfg) return erro(503, "O armazenamento de anexos (Backblaze) não está configurado. Avise o administrador.");

  try {
    const inline = req.nextUrl.searchParams.get("download") !== "1";
    const url = await urlDeLeitura(cfg, anexo.storage_key, anexo.nome_arquivo, anexo.mime, inline);
    const res = NextResponse.redirect(url, 302);
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (e) {
    console.error(`[anexos] falha ao assinar leitura: ${(e as Error).message}`);
    return erro(500, "Não foi possível abrir o anexo. Tente novamente.");
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  let corpo: { tipo?: unknown; tipos?: unknown };
  try {
    corpo = (await req.json()) as { tipo?: unknown; tipos?: unknown };
  } catch {
    return erro(400, "Body JSON inválido.");
  }
  const tipos = normalizarTipos(corpo.tipos ?? corpo.tipo);
  if (!tipos) return erro(400, "Escolha pelo menos um tipo válido.");

  const anexo = await carregarAnexo(id).catch(() => null);
  const auth = await autorizarApi({
    modulos: anexo ? [MODULO_DA_ORIGEM[origemDoAnexo(anexo)]] : ["financeiro", "distribuicao"],
    nivel: "edicao",
  });
  if (!auth.ok) return auth.resposta;
  if (!anexo) return erro(404, "Anexo não encontrado.");

  const admin = createAdminClient();
  let { error } = await admin.from("anexos").update({ tipo: tipos[0], tipos }).eq("id", anexo.id);
  if (semColunaTipos(error)) {
    // Deploy antes da 0078: guarda só o primeiro tipo.
    ({ error } = await admin.from("anexos").update({ tipo: tipos[0] }).eq("id", anexo.id));
  }
  if (error) return erro(500, "Não foi possível trocar o tipo.");
  return NextResponse.json({ ok: true, tipo: tipos[0], tipos });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const anexo = await carregarAnexo(id).catch(() => null);
  const auth = await autorizarApi({
    modulos: anexo ? [MODULO_DA_ORIGEM[origemDoAnexo(anexo)]] : ["financeiro", "distribuicao"],
    nivel: "edicao",
  });
  if (!auth.ok) return auth.resposta;
  if (!anexo) return erro(404, "Anexo não encontrado.");

  const cfg = configB2();
  if (!cfg) return erro(503, NAO_CONFIGURADO.replace("Nenhum arquivo foi enviado.", "Nada foi excluído."));

  try {
    await apagarArquivo(cfg, anexo.storage_key);
  } catch (e) {
    console.error(`[anexos] falha ao apagar no B2: ${(e as Error).message}`);
    return erro(500, "Não foi possível apagar o arquivo no armazenamento. Nada foi excluído; tente novamente.");
  }

  const admin = createAdminClient();
  const { error } = await admin.from("anexos").delete().eq("id", anexo.id);
  if (error) return erro(500, "O arquivo foi apagado, mas o cadastro não. Atualize a tela e tente de novo.");

  await registrarLog({
    tipo: "crud",
    acao: "anexo_excluido",
    descricao: `Anexo excluído: ${anexo.nome_arquivo}`,
    usuario: auth.acesso,
    metadados: { anexo_id: anexo.id, origem: origemDoAnexo(anexo), lancamento_id: anexo.transacao_empresa_id ?? anexo.transacao_socio_id },
    req,
  });
  return NextResponse.json({ ok: true });
}
