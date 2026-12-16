// DELETE /api/documentos/[id]
// Apaga os PDFs do documento (a versão atual e as anteriores) e o registro.

import { NextResponse, type NextRequest } from "next/server";
import { autorizarApi } from "@/lib/acessos/servidor";
import { apagarArquivos } from "@/lib/anexos/arquivos";
import { configB2 } from "@/lib/anexos/b2";

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: "id obrigatório" }, { status: 400 });

  const auth = await autorizarApi({ modulos: ["documentos"], nivel: "edicao" });
  if (!auth.ok) return auth.resposta;
  const { supabase } = auth;

  const { data: row, error } = await supabase
    .from("documentos_gerados")
    .select("id, pdf_path")
    .eq("id", id)
    .maybeSingle();
  if (error || !row) return NextResponse.json({ error: "Documento não encontrado" }, { status: 404 });

  // As versões anteriores saem junto com o registro (cascade): sem apagar os
  // PDFs delas aqui, eles ficariam guardados sem ninguém conseguir achar.
  const { data: versoes, error: vErr } = await supabase
    .from("documentos_gerados_versoes")
    .select("pdf_path")
    .eq("documento_id", id);
  if (vErr) {
    return NextResponse.json({ error: `Nada foi excluído: ${vErr.message}` }, { status: 500 });
  }
  const pdfs = [...new Set([row.pdf_path, ...(versoes ?? []).map((v) => v.pdf_path)])]
    .filter((p): p is string => !!p);

  if (pdfs.length > 0) {
    const cfg = configB2();
    if (!cfg) {
      return NextResponse.json(
        { error: "O armazenamento de arquivos (Backblaze) não está configurado. Nada foi excluído. Avise o administrador." },
        { status: 503 },
      );
    }
    try {
      await apagarArquivos(cfg, "documentos-gerados", pdfs);
    } catch (e) {
      console.error(`[documentos] falha ao apagar os PDFs de ${id}: ${(e as Error).message}`);
      return NextResponse.json(
        { error: "Não foi possível apagar o PDF no armazenamento. O documento continua na lista; tente de novo." },
        { status: 500 },
      );
    }
  }

  const { error: delErr } = await supabase
    .from("documentos_gerados")
    .delete()
    .eq("id", id);
  if (delErr) {
    return NextResponse.json({ error: `Falha ao remover registro: ${delErr.message}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
