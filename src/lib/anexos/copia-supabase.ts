// Cópia única dos arquivos antigos: Supabase Storage → Backblaze B2 (dez/2026).
// SÓ COPIA: nada é apagado do Supabase. Pode rodar quantas vezes precisar — o
// que já está no B2 com o mesmo tamanho é pulado. Depois que os dois buckets do
// Supabase forem esvaziados, este arquivo e a rota podem sair do projeto.

import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { apagarArquivo, enviarArquivo, listarPasta, tamanhoNoB2, type ConfigB2 } from "@/lib/anexos/b2";
import { PASTA_NO_B2, chaveNoB2, type BucketAntigo } from "@/lib/anexos/arquivos";

const PAGINA = 100;
const SIMULTANEOS = 4;

interface ArquivoAntigo { path: string; tamanho: number; mime: string }

export interface ResultadoCopia {
  bucket: BucketAntigo;
  noSupabase: number;
  jaEstavam: number;
  copiados: number;
  /** Não deu tempo nesta rodada. */
  faltam: number;
  falhas: string[];
}

async function listarSupabase(bucket: BucketAntigo): Promise<ArquivoAntigo[]> {
  const storage = createAdminClient().storage.from(bucket);
  const arquivos: ArquivoAntigo[] = [];
  const pastas = [""];
  while (pastas.length > 0) {
    const pasta = pastas.pop()!;
    for (let offset = 0; ; offset += PAGINA) {
      const { data, error } = await storage.list(pasta, {
        limit: PAGINA, offset, sortBy: { column: "name", order: "asc" },
      });
      if (error) throw new Error(`não foi possível listar ${bucket}/${pasta}: ${error.message}`);
      for (const item of data) {
        const path = pasta ? `${pasta}/${item.name}` : item.name;
        if (item.id === null) pastas.push(path);          // subpasta
        else if (item.name !== ".emptyFolderPlaceholder") {
          arquivos.push({
            path,
            tamanho: Number(item.metadata?.size ?? 0),
            mime: String(item.metadata?.mimetype ?? "application/octet-stream"),
          });
        }
      }
      if (data.length < PAGINA) break;
    }
  }
  return arquivos;
}

async function copiarUm(cfg: ConfigB2, bucket: BucketAntigo, a: ArquivoAntigo): Promise<void> {
  const { data, error } = await createAdminClient().storage.from(bucket).download(a.path);
  if (error || !data) throw new Error(error?.message ?? "download vazio");
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.length !== a.tamanho) throw new Error(`baixou ${bytes.length} B de ${a.tamanho} B`);
  const chave = chaveNoB2(bucket, a.path);
  await enviarArquivo(cfg, chave, bytes, a.mime);
  const gravado = await tamanhoNoB2(cfg, chave);
  if (gravado !== a.tamanho) {
    // A leitura procura primeiro no B2: uma cópia ruim esconderia o original.
    await apagarArquivo(cfg, chave);
    throw new Error(`gravou ${gravado ?? 0} B de ${a.tamanho} B`);
  }
}

/** Copia o que falta de um bucket. Para de começar cópias novas depois de `limite` (Date.now()). */
export async function copiarBucket(cfg: ConfigB2, bucket: BucketAntigo, limite: number): Promise<ResultadoCopia> {
  const [antigos, noB2] = await Promise.all([listarSupabase(bucket), listarPasta(cfg, PASTA_NO_B2[bucket])]);
  const fila = antigos.filter((a) => noB2.get(PASTA_NO_B2[bucket] + a.path) !== a.tamanho);
  const r: ResultadoCopia = {
    bucket, noSupabase: antigos.length, jaEstavam: antigos.length - fila.length, copiados: 0, faltam: 0, falhas: [],
  };
  await Promise.all(Array.from({ length: SIMULTANEOS }, async () => {
    while (fila.length > 0 && Date.now() < limite) {
      const a = fila.shift()!;
      try {
        await copiarUm(cfg, bucket, a);
        r.copiados++;
      } catch (e) {
        r.falhas.push(`${a.path}: ${(e as Error).message}`);
      }
    }
  }));
  r.faltam = fila.length;
  return r;
}
