// PDFs de Documentos e anexos dos Assistentes no Backblaze B2. SÓ NO SERVIDOR.
//
// Até 16-dez-2026 esses arquivos moravam em dois buckets do Supabase. Os novos
// vão direto para o B2, com o MESMO caminho de antes dentro de uma pasta:
//   documentos-gerados / 2026/12/x.pdf   →  documentos/2026/12/x.pdf
//   chat-anexos        / <usuário>/x.pdf →  chat/<usuário>/x.pdf
// Por isso nada muda no banco (documentos_gerados.pdf_path, chat_mensagens.anexos).
//
// Leitura: procura no B2 e, se não achar, no Supabase — os antigos continuam
// abrindo enquanto não são copiados (/api/anexos/copia-supabase). Exclusão:
// apaga dos dois. A permissão é conferida na rota, antes de chamar estas funções.

import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { apagarArquivo, baixarArquivo, tamanhoNoB2, urlDeLeitura, type ConfigB2 } from "@/lib/anexos/b2";

export const PASTA_NO_B2 = {
  "documentos-gerados": "documentos/",
  "chat-anexos": "chat/",
} as const;

/** Nome do bucket antigo no Supabase — identifica o tipo do arquivo. */
export type BucketAntigo = keyof typeof PASTA_NO_B2;

const LINK_TTL_SEC = 300;

export function chaveNoB2(bucket: BucketAntigo, path: string): string {
  // pdf_path é editável por quem edita Documentos: não pode escapar da pasta.
  if (!path || path.split("/").some((p) => p === ".." || p === "." || p === "")) {
    throw new Error("caminho de arquivo inválido");
  }
  return PASTA_NO_B2[bucket] + path;
}

/** Arquivo (ou o bucket antigo inteiro, depois de aposentado) que não existe no Supabase. */
function naoExiste(mensagem: string): boolean {
  return /not.?found/i.test(mensagem);
}

/** Link temporário (5 min) do arquivo. null = não existe em lugar nenhum. */
export async function linkDoArquivo(
  cfg: ConfigB2, bucket: BucketAntigo, path: string, nome: string, mime: string, inline: boolean,
): Promise<string | null> {
  const chave = chaveNoB2(bucket, path);
  if ((await tamanhoNoB2(cfg, chave)) !== null) return urlDeLeitura(cfg, chave, nome, mime, inline);

  const { data, error } = await createAdminClient().storage.from(bucket)
    .createSignedUrl(path, LINK_TTL_SEC, inline ? undefined : { download: nome });
  if (error && !naoExiste(error.message)) throw new Error(error.message);
  return data?.signedUrl ?? null;
}

/** Conteúdo do arquivo. null = não existe. Maior que maxBytes → erro, sem baixar do B2. */
export async function lerArquivo(
  cfg: ConfigB2, bucket: BucketAntigo, path: string, maxBytes: number,
): Promise<Uint8Array | null> {
  const chave = chaveNoB2(bucket, path);
  const tamanho = await tamanhoNoB2(cfg, chave);
  if (tamanho !== null) {
    if (tamanho > maxBytes) throw new Error(`tamanho inesperado (${tamanho} B; esperado até ${maxBytes} B)`);
    return baixarArquivo(cfg, chave);
  }
  const { data, error } = await createAdminClient().storage.from(bucket).download(path);
  if (error && !naoExiste(error.message)) throw new Error(error.message);
  if (!data) return null;
  if (data.size > maxBytes) throw new Error(`tamanho inesperado (${data.size} B; esperado até ${maxBytes} B)`);
  return new Uint8Array(await data.arrayBuffer());
}

/** Apaga do B2 e do Supabase. Falhou em qualquer um → erro (dá para repetir). */
export async function apagarArquivos(cfg: ConfigB2, bucket: BucketAntigo, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  for (const p of paths) await apagarArquivo(cfg, chaveNoB2(bucket, p));
  const { error } = await createAdminClient().storage.from(bucket).remove(paths);
  if (error && !naoExiste(error.message)) throw new Error(error.message);
}
