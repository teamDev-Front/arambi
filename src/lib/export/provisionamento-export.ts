// Exportação da grade do Provisionamento Anual (áudio da Ana/Adri, 11-dez-2026:
// "exportar em PDF e exportar em Excel ... já fazer uma soma rapidinho").
// Mesmo motor dos outros relatórios: buildXlsx e gerarPdfTabela.

import { buildXlsx, xmoney, xtext, type XlsxValue } from "./xlsx";
import { baixarArquivo, exportarPdfTabela, nomeArquivoRelatorio, type PdfColuna } from "./pdf-tabela";
import { formatCurrency } from "@/lib/utils/format";

export const MESES_PROV = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export interface LinhaExportProv {
  /** "secao" = faixa ENTRADAS/SAÍDAS; "total" = rodapé. */
  tipo: "secao" | "linha" | "total";
  rotulo: string;
  valores: number[]; // 12 meses
  total: number;
}

export interface ProvExportMeta {
  ano: string;
  /** Quando há seleção: "Soma da seleção: R$ … (linhas × meses)". */
  selecao?: string;
  emitidoPor?: string;
}

/** Inteiro com milhar, sem R$ e sem centavos (cabe 12 meses no A4 deitado). */
function fmtInteiro(n: number): string {
  if (!n) return "—";
  return Math.round(n).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
}

export function exportProvisionamentoXlsx(linhas: LinhaExportProv[], meta: ProvExportMeta): void {
  const titleRows = [`AramBI — Provisionamento Anual ${meta.ano}`, "Previsto = provisionado + a pagar/receber, por mês (R$)"];
  if (meta.selecao) titleRows.push(meta.selecao);
  if (meta.emitidoPor) titleRows.push(meta.emitidoPor);

  const rows: XlsxValue[][] = linhas.map((l) => {
    if (l.tipo === "secao") return [xtext(l.rotulo, { bold: true }), ...Array(13).fill(xtext(""))];
    const bold = l.tipo === "total";
    return [
      xtext(l.rotulo, { bold }),
      ...l.valores.map((v) => xmoney(v, { bold })),
      xmoney(l.total, { bold }),
    ];
  });

  const bytes = buildXlsx({
    sheetName: `Provisionamento ${meta.ano}`,
    titleRows,
    columns: [
      { header: "Conta", width: 42 },
      ...MESES_PROV.map((m) => ({ header: m, width: 13 })),
      { header: "Total", width: 15 },
    ],
    rows,
  });
  baixarArquivo(
    bytes,
    nomeArquivoRelatorio(`provisionamento-${meta.ano}`, "xlsx"),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
}

export async function exportProvisionamentoPdf(linhas: LinhaExportProv[], meta: ProvExportMeta): Promise<void> {
  const colunas: PdfColuna[] = [
    { header: "Conta", width: 150, wrap: 2, expandir: true },
    ...MESES_PROV.map((m) => ({ header: m, width: 44, align: "right" as const })),
    { header: "Total", width: 56, align: "right" as const, bold: true },
  ];
  const corpo = linhas.filter((l) => l.tipo !== "total");
  const total = linhas.find((l) => l.tipo === "total");
  const subtitulos = ["Previsto = provisionado + a pagar/receber, por mês (valores em R$, sem centavos)"];
  if (meta.selecao) subtitulos.push(meta.selecao);

  await exportarPdfTabela(
    {
      titulo: `Provisionamento Anual ${meta.ano}`,
      subtitulos,
      colunas,
      linhas: corpo.map((l) =>
        l.tipo === "secao"
          ? [l.rotulo.toUpperCase(), ...Array(13).fill("")]
          : [l.rotulo, ...l.valores.map(fmtInteiro), fmtInteiro(l.total)]),
      linhaTotais: total ? [total.rotulo, ...total.valores.map(fmtInteiro), fmtInteiro(total.total)] : undefined,
      totais: total ? [{ rotulo: "Resultado previsto no ano", valor: formatCurrency(total.total), destaque: true, negativo: total.total < 0 }] : undefined,
      emitidoPor: meta.emitidoPor,
    },
    nomeArquivoRelatorio(`provisionamento-${meta.ano}`, "pdf"),
  );
}
