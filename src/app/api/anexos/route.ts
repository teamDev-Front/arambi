// /api/anexos — prepara o envio de um anexo (NF, boleto, comprovante) de um
// lançamento do Financeiro ou da DL (migration 0075).
//
// O arquivo NÃO passa por aqui (o corpo das Functions da Vercel é limitado a
// 4,5 MB): a rota confere a permissão, cria o cadastro "pendente" e devolve um
// link assinado de envio do Backblaze B2. O navegador manda o arquivo direto
// para o B2 e depois chama POST /api/anexos/<id>/confirmar.
//
// POST { origem: "empresa"|"dl", lancamentoId, tipos: [..], nome, mime, tamanho }
//      (tipo solto ainda é aceito — app antigo, antes da 0078)
//   → 200 { id, uploadUrl, mime }
// Erros: 400 · 401 · 403 (sem edição no módulo) · 404 (lançamento) ·
//        409 (limite por lançamento) · 503 (B2 não configurado) · 500

import { type NextRequest, NextResponse } from "next/server";
import { autorizarApi } from "@/lib/acessos/servidor";
import { createAdminClient } from "@/lib/supabase/admin";
import { configB2, urlDeEnvio } from "@/lib/anexos/b2";
import {
  ANEXO_MAX_BYTES, ANEXO_MAX_POR_LANCAMENTO, EXT_POR_MIME,
  limparNomeArquivo, normalizarTipos, semColunaTipos, slugNomeArquivo, type OrigemAnexo,
} from "@/lib/anexos/regras";
import { MODULO_DA_ORIGEM, NAO_CONFIGURADO, TABELA_DA_ORIGEM, erro } from "@/lib/anexos/servidor";

interface Corpo {
  origem?: unknown;
  lancamentoId?: unknown;
  tipo?: unknown;
  tipos?: unknown;
  nome?: unknown;
  mime?: unknown;
  tamanho?: unknown;
}

export async function POST(req: NextRequest) {
  let corpo: Corpo;
  try {
    corpo = (await req.json()) as Corpo;
  } catch {
    return erro(400, "Body JSON inválido.");
  }

  const origem = corpo.origem === "empresa" || corpo.origem === "dl" ? (corpo.origem as OrigemAnexo) : null;
  const lancamentoId = typeof corpo.lancamentoId === "string" && /^[0-9a-f-]{36}$/i.test(corpo.lancamentoId)
    ? corpo.lancamentoId : null;
  const tipos = normalizarTipos(corpo.tipos ?? corpo.tipo);
  const nome = typeof corpo.nome === "string" ? limparNomeArquivo(corpo.nome) : "";
  const mime = typeof corpo.mime === "string" ? corpo.mime : "";
  const tamanho = corpo.tamanho;

  if (!origem) return erro(400, "origem inválida.");
  if (!lancamentoId) return erro(400, "lançamento inválido.");
  if (!tipos) return erro(400, "Escolha o tipo do documento (um ou mais).");
  if (!nome) return erro(400, "Nome do arquivo obrigatório.");
  const ext = EXT_POR_MIME[mime];
  if (!ext) return erro(400, "Tipo de arquivo não permitido. Envie PDF, JPG, PNG, WEBP ou XML.");
  if (typeof tamanho !== "number" || !Number.isInteger(tamanho) || tamanho <= 0) return erro(400, "tamanho inválido.");
  if (tamanho > ANEXO_MAX_BYTES) return erro(400, "Arquivo maior que 10 MB.");

  const auth = await autorizarApi({ modulos: [MODULO_DA_ORIGEM[origem]], nivel: "edicao" });
  if (!auth.ok) return auth.resposta;

  const cfg = configB2();
  if (!cfg) return erro(503, NAO_CONFIGURADO);

  const admin = createAdminClient();
  const { data: lanc, error: errLanc } = await admin
    .from(TABELA_DA_ORIGEM[origem]).select("id, origem_planilha").eq("id", lancamentoId).maybeSingle();
  if (errLanc) return erro(500, "Não foi possível conferir o lançamento.");
  if (!lanc) return erro(404, "Lançamento não encontrado (salve o lançamento antes de anexar).");
  // Linhas das automações (resgates, DL, DV) são apagadas e recriadas pelo
  // sistema: o anexo se perderia junto (revisão de 13-dez).
  if (/^(auto:|dl_auto:|dv_auto)/.test(String((lanc as { origem_planilha?: string | null }).origem_planilha ?? ""))) {
    return erro(400, "Lançamentos automáticos (resgates, DL, saldo DV) não recebem documentos: o sistema recria essas linhas. Anexe no lançamento de origem.");
  }

  const colLanc = origem === "empresa" ? "transacao_empresa_id" : "transacao_socio_id";
  const { count } = await admin.from("anexos").select("id", { count: "exact", head: true }).eq(colLanc, lancamentoId);
  if ((count ?? 0) >= ANEXO_MAX_POR_LANCAMENTO) {
    return erro(409, `Este lançamento já tem ${ANEXO_MAX_POR_LANCAMENTO} anexos. Exclua algum antes de enviar outro.`);
  }

  // O navegador só recebe o link de uploads/…; a chave final (anexos/…) é do servidor.
  const key = `uploads/${origem}/${lancamentoId}/${crypto.randomUUID()}-${slugNomeArquivo(nome)}.${ext}`;
  const cadastro = {
    transacao_empresa_id: origem === "empresa" ? lancamentoId : null,
    transacao_socio_id: origem === "dl" ? lancamentoId : null,
    tipo: tipos[0],
    tipos,
    nome_arquivo: nome,
    mime,
    tamanho,
    storage_key: key,
    status: "pendente" as const,
    enviado_por: auth.user.id,
    enviado_por_nome: auth.acesso.nome ?? null,
  };
  let { data: novo, error: errIns } = await admin.from("anexos").insert(cadastro).select("id").single();
  if (semColunaTipos(errIns)) {
    // Deploy antes da 0078: grava só o primeiro tipo, como antes.
    const { tipos: _sem, ...antigo } = cadastro;
    void _sem;
    ({ data: novo, error: errIns } = await admin.from("anexos").insert(antigo).select("id").single());
  }
  if (errIns || !novo) {
    console.error(`[anexos] falha ao cadastrar: ${errIns?.message}`);
    const semTabela = /relation .*anexos|does not exist|schema cache/i.test(errIns?.message ?? "");
    return erro(500, semTabela
      ? "A tabela de anexos ainda não existe (migration 0075). Avise o administrador."
      : "Não foi possível preparar o envio. Tente novamente.");
  }

  try {
    const uploadUrl = await urlDeEnvio(cfg, key, mime);
    return NextResponse.json({ id: novo.id, uploadUrl, mime });
  } catch (e) {
    console.error(`[anexos] falha ao assinar envio: ${(e as Error).message}`);
    await admin.from("anexos").delete().eq("id", novo.id);
    return erro(500, "Não foi possível preparar o envio no armazenamento. Tente novamente.");
  }
}
