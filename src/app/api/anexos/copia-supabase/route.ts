// GET /api/anexos/copia-supabase — copia para o Backblaze os arquivos antigos que
// ainda estão no Supabase (PDFs de Documentos e anexos dos Assistentes).
//
// Só Super Admin, abrindo o link logado no sistema; o resultado sai em texto.
// SÓ COPIA (nada é apagado) e pode repetir: o que já foi copiado é pulado. Sai do
// projeto depois que os buckets do Supabase forem esvaziados.

import { type NextRequest, NextResponse } from "next/server";
import { autorizarApi, registrarLog } from "@/lib/acessos/servidor";
import { ehSuperAdmin } from "@/lib/acessos/permissoes";
import { configB2 } from "@/lib/anexos/b2";
import { PASTA_NO_B2, type BucketAntigo } from "@/lib/anexos/arquivos";
import { copiarBucket, type ResultadoCopia } from "@/lib/anexos/copia-supabase";

export const maxDuration = 60;
const PRAZO_MS = 40_000; // sobra tempo para terminar as cópias em andamento

const ROTULO: Record<BucketAntigo, string> = {
  "documentos-gerados": "PDFs de Documentos",
  "chat-anexos": "Anexos dos Assistentes",
};

function texto(status: number, linhas: string[]): NextResponse {
  return new NextResponse(`${linhas.join("\n")}\n`, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function GET(req: NextRequest) {
  const auth = await autorizarApi();
  if (!auth.ok) {
    if (auth.resposta.status === 401) return NextResponse.redirect(new URL("/login", req.url), 302);
    return auth.resposta;
  }
  if (!ehSuperAdmin(auth.acesso)) return texto(403, ["Só um Super Admin pode copiar os arquivos."]);

  const cfg = configB2();
  if (!cfg) return texto(503, ["O Backblaze não está configurado. Nada foi copiado."]);

  const limite = Date.now() + PRAZO_MS;
  const resultados: ResultadoCopia[] = [];
  try {
    for (const bucket of Object.keys(PASTA_NO_B2) as BucketAntigo[]) {
      resultados.push(await copiarBucket(cfg, bucket, limite));
    }
  } catch (e) {
    console.error(`[copia-supabase] ${(e as Error).message}`);
    return texto(500, ["A cópia parou antes do fim.", (e as Error).message, "Nada foi apagado. Abra este link de novo para continuar."]);
  }

  const copiados = resultados.reduce((s, r) => s + r.copiados, 0);
  const pendentes = resultados.reduce((s, r) => s + r.faltam + r.falhas.length, 0);
  if (copiados > 0 || pendentes > 0) {
    await registrarLog({
      tipo: "system",
      acao: "arquivos_copiados_backblaze",
      descricao: `Cópia dos arquivos antigos para o Backblaze: ${copiados} copiado(s), ${pendentes} pendente(s).`,
      usuario: auth.acesso,
      metadados: { resultados: resultados.map((r) => ({ ...r, falhas: r.falhas.slice(0, 20) })) },
      req,
    });
  }

  return texto(200, [
    "Cópia dos arquivos antigos: Supabase → Backblaze",
    "",
    ...resultados.flatMap((r) => [
      `${ROTULO[r.bucket]}: ${r.noSupabase} no Supabase, ${r.jaEstavam + r.copiados} no Backblaze`
        + ` (${r.copiados} copiado(s) agora, ${r.jaEstavam} já estava(m) lá)`,
      ...(r.faltam ? [`  faltam ${r.faltam}`] : []),
      ...r.falhas.map((f) => `  FALHOU ${f}`),
    ]),
    "",
    pendentes > 0
      ? "AINDA NÃO TERMINOU: abra este link de novo para continuar."
      : "TUDO COPIADO. Nada foi apagado do Supabase.",
  ]);
}
