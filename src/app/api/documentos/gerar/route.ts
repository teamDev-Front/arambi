// POST /api/documentos/gerar
//
// Body:
//   {
//     "tipo":  "<DocumentoGeradoTipo>",
//     "dados": { ... payload do gerador ... }
//   }
//
// Response 200:
//   {
//     "id":          "<uuid>",
//     "pdf_path":    "<yyyy/mm/arquivo.pdf — no Backblaze fica em documentos/…>",
//     "download_url":"<signed URL temporária>",
//     "filename":    "<sugestão para o navegador>"
//   }

import { NextResponse, type NextRequest } from "next/server";
import { autorizarApi } from "@/lib/acessos/servidor";
import { apagarArquivo, configB2, enviarArquivo, urlDeLeitura } from "@/lib/anexos/b2";
import { chaveNoB2 } from "@/lib/anexos/arquivos";
import { gerarDocumentoPdf, resumoDocumento, type DocumentoPayloadMap } from "@/lib/pdf";
import type { DocumentoGeradoTipo, Json } from "@/types";

const TIPOS_VALIDOS: DocumentoGeradoTipo[] = [
  "recibo_vale_combustivel",
  "recibo_aluguel",
  "recibo_pagamento_prestador",
  "termo_autorizacao_pagamento_terceiros",
  "termo_transferencia_bancaria",
  "contrato_prestacao_servicos",
];

function slugify(s: string): string {
  return s
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function POST(req: NextRequest) {
  let body: { tipo?: DocumentoGeradoTipo; dados?: unknown; id?: string; salvar_sem_pdf?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body JSON inválido" }, { status: 400 });
  }

  if (!body.tipo || !TIPOS_VALIDOS.includes(body.tipo)) {
    return NextResponse.json(
      { error: `tipo inválido. Use um de: ${TIPOS_VALIDOS.join(", ")}` },
      { status: 400 },
    );
  }
  if (!body.dados || typeof body.dados !== "object") {
    return NextResponse.json({ error: "dados (objeto) obrigatório" }, { status: 400 });
  }
  // id presente → edição (RF-09): registra uma nova versão do documento existente.
  const editId = typeof body.id === "string" && body.id ? body.id : null;

  // Gerar/versionar documento grava dados: exige EDIÇÃO em Documentos (0058).
  const auth = await autorizarApi({ modulos: ["documentos"], nivel: "edicao" });
  if (!auth.ok) return auth.resposta;
  const { supabase, user } = auth;

  const tipo  = body.tipo;
  const dados = body.dados as DocumentoPayloadMap[typeof tipo];

  // ── SALVAR SEM GERAR PDF (RF 24-jul) — só na edição ─────────────────────
  // Atualiza dados + campos-resumo do documento existente, mantendo o PDF e a
  // versão atuais. Útil para corrigir o cadastro sem emitir novo arquivo.
  if (body.salvar_sem_pdf === true) {
    if (!editId) {
      return NextResponse.json(
        { error: "salvar_sem_pdf só é permitido na edição de um documento existente" },
        { status: 400 },
      );
    }
    const resumoSalvar = resumoDocumento(tipo, dados);
    const { data: upd, error: updErr } = await supabase
      .from("documentos_gerados")
      .update({
        dados:          dados as unknown as Json,
        numero:         resumoSalvar.numero,
        beneficiario:   resumoSalvar.beneficiario,
        valor:          resumoSalvar.valor,
        descricao:      resumoSalvar.descricao,
        mes_referencia: resumoSalvar.mes_referencia,
        updated_at:     new Date().toISOString(),
      })
      .eq("id", editId)
      .select("id, versao_atual, pdf_path")
      .maybeSingle();
    if (updErr || !upd) {
      return NextResponse.json(
        { error: `Falha ao salvar alterações: ${updErr?.message ?? "documento não encontrado (permissão?)"}` },
        { status: 500 },
      );
    }
    return NextResponse.json({
      id:           upd.id,
      pdf_path:     upd.pdf_path,
      versao:       upd.versao_atual ?? 1,
      download_url: null,
      filename:     null,
      salvo_sem_pdf: true,
    });
  }

  // O PDF vai para o Backblaze: sem ele configurado, nem gera (nada fica pela metade).
  const cfg = configB2();
  if (!cfg) {
    return NextResponse.json(
      { error: "O armazenamento de arquivos (Backblaze) não está configurado. O documento não foi gerado. Avise o administrador." },
      { status: 503 },
    );
  }

  // 1) Gera o PDF
  let pdfBytes: Uint8Array;
  try {
    pdfBytes = await gerarDocumentoPdf(tipo, dados);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Falha ao gerar PDF: ${msg}` }, { status: 500 });
  }

  // 2) Resumo (campos auxiliares para a tabela)
  const resumo = resumoDocumento(tipo, dados);

  // 3) Caminho do arquivo — yyyy/mm/<uuid>-<nome>.pdf
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const docUuid = crypto.randomUUID();
  const baseName = slugify(resumo.beneficiario ?? tipo) || tipo;
  const pdfPath = `${y}/${m}/${docUuid}-${baseName}.pdf`;

  // 4) Upload
  const chave = chaveNoB2("documentos-gerados", pdfPath);
  try {
    await enviarArquivo(cfg, chave, pdfBytes, "application/pdf");
  } catch (e) {
    console.error(`[documentos] falha ao gravar o PDF no B2: ${(e as Error).message}`);
    return NextResponse.json(
      { error: "Não foi possível guardar o PDF no armazenamento. O documento não foi salvo; tente de novo." },
      { status: 500 },
    );
  }
  // O registro falhou depois do envio: apaga o PDF que ficou sem dono.
  const descartarPdf = () => apagarArquivo(cfg, chave).catch((e: Error) => {
    console.warn(`[documentos] PDF sem dono não apagado (${chave}): ${e.message}`);
  });

  // 5) Persiste — edição (nova versão) ou criação
  let docId: string;
  let versao: number;

  if (editId) {
    // RF-09 — nova versão atômica (insert versão + update da versão atual).
    // A função não está no Database tipado; chamada via wrapper tipado local.
    const rpcArgs = {
      p_documento_id:   editId,
      p_dados:          dados as unknown as Json,
      p_numero:         resumo.numero,
      p_beneficiario:   resumo.beneficiario,
      p_valor:          resumo.valor,
      p_descricao:      resumo.descricao,
      p_mes_referencia: resumo.mes_referencia,
      p_pdf_path:       pdfPath,
      p_pdf_size:       pdfBytes.length,
      p_created_by:     user.id,
    };
    const rpcRes = await supabase.rpc("fn_registrar_versao_documento" as never, rpcArgs as never);
    const novaVersao = rpcRes.data as number | null;
    const rpcErr = rpcRes.error as { message: string; code?: string } | null;
    if (rpcErr || novaVersao == null) {
      await descartarPdf();
      return NextResponse.json(
        { error: `Falha ao registrar nova versão: ${rpcErr?.message ?? "documento não encontrado"}` },
        { status: rpcErr?.code === "42501" ? 403 : 500 },
      );
    }
    docId = editId;
    versao = novaVersao;
  } else {
    // Criação — insere a linha principal + a versão 1
    const { data: row, error: insErr } = await supabase
      .from("documentos_gerados")
      .insert({
        tipo,
        numero:         resumo.numero,
        beneficiario:   resumo.beneficiario,
        valor:          resumo.valor,
        descricao:      resumo.descricao,
        mes_referencia: resumo.mes_referencia,
        dados:          dados as unknown as Json,
        pdf_path:       pdfPath,
        pdf_size:       pdfBytes.length,
        created_by:     user.id,
      })
      .select("id")
      .maybeSingle();

    if (insErr || !row) {
      await descartarPdf();
      return NextResponse.json(
        { error: `Falha ao registrar documento: ${insErr?.message ?? "desconhecido"}` },
        { status: 500 },
      );
    }
    docId = row.id;
    versao = 1;

    // Versão 1 no histórico (best-effort: a linha principal é a fonte da verdade)
    const { error: vErr } = await supabase.from("documentos_gerados_versoes").insert({
      documento_id:   docId,
      versao:         1,
      numero:         resumo.numero,
      beneficiario:   resumo.beneficiario,
      valor:          resumo.valor,
      descricao:      resumo.descricao,
      mes_referencia: resumo.mes_referencia,
      dados:          dados as unknown as Json,
      pdf_path:       pdfPath,
      pdf_size:       pdfBytes.length,
      created_by:     user.id,
    });
    if (vErr) console.warn(`[documentos] Falha ao registrar versão 1 de ${docId}: ${vErr.message}`);
  }

  // 6) RF-02 — registra a descrição no histórico (best-effort, não bloqueia)
  if (resumo.descricao && resumo.descricao.trim()) {
    try {
      const r = await supabase.rpc(
        "fn_registrar_descricao_documento" as never,
        { p_tipo: tipo, p_descricao: resumo.descricao } as never,
      );
      if (r.error) console.warn(`[documentos] histórico de descrição: ${r.error.message}`);
    } catch (e) {
      console.warn(`[documentos] histórico de descrição falhou: ${(e as Error).message}`);
    }
  }

  // 7) Signed URL para download imediato
  const filename = `${baseName || tipo}.pdf`;
  const downloadUrl = await urlDeLeitura(cfg, chave, filename, "application/pdf", false).catch(() => null);

  return NextResponse.json({
    id:           docId,
    pdf_path:     pdfPath,
    versao,
    download_url: downloadUrl,
    filename,
  });
}
