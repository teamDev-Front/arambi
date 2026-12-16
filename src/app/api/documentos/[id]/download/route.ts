// GET /api/documentos/[id]/download
// Devolve um link temporário (5 min) para baixar o PDF do Backblaze (ou do
// Supabase, se for um documento antigo ainda não copiado).

import { NextResponse, type NextRequest } from "next/server";
import { autorizarApi } from "@/lib/acessos/servidor";
import { linkDoArquivo } from "@/lib/anexos/arquivos";
import { configB2 } from "@/lib/anexos/b2";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: "id obrigatório" }, { status: 400 });

  // Baixar é leitura: basta ver o módulo Documentos.
  const auth = await autorizarApi({ modulos: ["documentos"] });
  if (!auth.ok) return auth.resposta;
  const { supabase } = auth;

  const { data: row, error } = await supabase
    .from("documentos_gerados")
    .select("id, pdf_path, beneficiario, tipo")
    .eq("id", id)
    .maybeSingle();

  if (error || !row) {
    return NextResponse.json({ error: "Documento não encontrado" }, { status: 404 });
  }
  if (!row.pdf_path) {
    return NextResponse.json({ error: "Documento sem PDF associado" }, { status: 410 });
  }

  const cfg = configB2();
  if (!cfg) {
    return NextResponse.json(
      { error: "O armazenamento de arquivos (Backblaze) não está configurado. Avise o administrador." },
      { status: 503 },
    );
  }

  const base = (row.beneficiario ?? row.tipo).replace(/[^\w-]+/g, "-").slice(0, 60);
  const filename = `${base || "documento"}.pdf`;
  let url: string | null;
  try {
    url = await linkDoArquivo(cfg, "documentos-gerados", row.pdf_path, filename, "application/pdf", false);
  } catch (e) {
    console.error(`[documentos] falha ao gerar o link de "${row.pdf_path}": ${(e as Error).message}`);
    return NextResponse.json({ error: "Não foi possível abrir o PDF agora. Tente de novo." }, { status: 500 });
  }
  if (!url) {
    return NextResponse.json({ error: "O PDF deste documento não está no armazenamento." }, { status: 404 });
  }

  return NextResponse.json({ download_url: url, filename });
}
