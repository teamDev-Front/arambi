// Anexos dos lançamentos (migration 0075) — lado do navegador.
// O arquivo vai direto para o Backblaze B2 por link assinado; o servidor
// (/api/anexos) autoriza antes e confere o arquivo depois. Nenhuma função aqui
// diz que deu certo sem a confirmação do servidor.

import { createClient } from "@/lib/supabase/client";
import type { AnexoRow } from "@/types";
import {
  ANEXO_MAX_BYTES, mimeDoArquivo, type OrigemAnexo, type TipoAnexo,
} from "@/lib/anexos/regras";

let suporte: Promise<boolean> | null = null;

/** A tabela de anexos existe (migration 0075 aplicada)? Uma consulta por sessão. */
export function suportaAnexos(): Promise<boolean> {
  suporte ??= (async () => {
    const { error } = await createClient().from("anexos").select("id", { head: true, count: "exact" }).limit(1);
    if (!error) return true;
    // Só "tabela não existe" fica guardado; falha passageira tenta de novo depois.
    if (!/does not exist|schema cache|find the table|relation/i.test(error.message ?? "")) suporte = null;
    return false;
  })().catch(() => { suporte = null; return false; });
  return suporte;
}

export async function listarAnexos(origem: OrigemAnexo, lancamentoId: string): Promise<AnexoRow[]> {
  const col = origem === "empresa" ? "transacao_empresa_id" : "transacao_socio_id";
  const { data, error } = await createClient()
    .from("anexos")
    .select("*")
    .eq(col, lancamentoId)
    .eq("status", "ativo")
    .order("created_at");
  if (error) throw error;
  return (data ?? []) as AnexoRow[];
}

async function lerErro(res: Response, padrao: string): Promise<string> {
  try {
    const j = (await res.json()) as { error?: string };
    return j.error || padrao;
  } catch {
    return padrao;
  }
}

/**
 * Envia um arquivo: prepara (servidor) → manda para o B2 → confirma (servidor).
 * Lança erro com a mensagem do servidor em qualquer etapa que falhar.
 */
export async function enviarAnexo(
  origem: OrigemAnexo,
  lancamentoId: string,
  tipos: TipoAnexo[],
  arquivo: File,
): Promise<AnexoRow> {
  if (tipos.length === 0) throw new Error(`"${arquivo.name}": escolha o tipo do documento.`);
  const mime = mimeDoArquivo(arquivo.name, arquivo.type);
  if (!mime) throw new Error(`"${arquivo.name}": tipo não permitido. Envie PDF, JPG, PNG, WEBP ou XML.`);
  if (arquivo.size <= 0) throw new Error(`"${arquivo.name}" está vazio.`);
  if (arquivo.size > ANEXO_MAX_BYTES) throw new Error(`"${arquivo.name}" passa de 10 MB.`);

  const prep = await fetch("/api/anexos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ origem, lancamentoId, tipos, nome: arquivo.name, mime, tamanho: arquivo.size }),
  });
  if (!prep.ok) throw new Error(await lerErro(prep, "Não foi possível preparar o envio."));
  const { id, uploadUrl } = (await prep.json()) as { id: string; uploadUrl: string };

  let put: Response;
  try {
    put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": mime }, body: arquivo });
  } catch {
    throw new Error(`"${arquivo.name}": a conexão com o armazenamento falhou. Tente de novo.`);
  }
  if (!put.ok) throw new Error(`"${arquivo.name}": o armazenamento recusou o arquivo (${put.status}). Tente de novo.`);

  const conf = await fetch(`/api/anexos/${id}/confirmar`, { method: "POST" });
  if (!conf.ok) throw new Error(await lerErro(conf, `"${arquivo.name}": não foi possível confirmar o envio.`));
  const { anexo } = (await conf.json()) as { anexo: AnexoRow };
  return anexo;
}

export async function excluirAnexo(id: string): Promise<void> {
  const res = await fetch(`/api/anexos/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await lerErro(res, "Não foi possível excluir o anexo."));
}

export async function trocarTiposAnexo(id: string, tipos: TipoAnexo[]): Promise<void> {
  const res = await fetch(`/api/anexos/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tipos }),
  });
  if (!res.ok) throw new Error(await lerErro(res, "Não foi possível trocar o tipo."));
}

/** Link que abre o anexo (passa pela autorização do servidor). */
export function urlAnexo(id: string, baixar = false): string {
  return `/api/anexos/${id}${baixar ? "?download=1" : ""}`;
}
