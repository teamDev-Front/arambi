"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LinkModulo } from "@/components/acessos/LinkModulo";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Tooltip } from "@/components/ui/Tooltip";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Loader2, CalendarClock, HelpCircle, FileDown, FileSpreadsheet, X } from "lucide-react";
import { IndicadoresFluxo } from "@/components/dashboard/IndicadoresFluxo";
import { DetalheCelulaModal, type CelulaSelecionada } from "@/components/provisionamento/DetalheCelulaModal";
import { formatCurrency } from "@/lib/utils/format";
import { usePapeis } from "@/lib/plano/papeis-client";
import { getFluxoPlanilha, type FluxoPlanilhaMes } from "@/lib/queries/dashboard";
import {
  listarProvisionamentoAnual, listarResumoDlAno, listarVendasPorMesAno, listarAnosDisponiveis,
} from "@/lib/queries/provisionamento";
import {
  exportProvisionamentoPdf, exportProvisionamentoXlsx, type LinhaExportProv,
} from "@/lib/export/provisionamento-export";
import { getNomeUsuarioAtual, linhaEmissao } from "@/lib/auth/usuario-atual";
import type { ProvisionamentoAnualRow, DlMensalResumoRow, VendaPorPeriodoRow } from "@/types";

const MESES_LABEL = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

// Valor compacto para caber 12 meses na tela: R$ 1,9 mi / 61,4 mil / 331
function fmtCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1_000) return `${(n / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
}

interface LinhaConta {
  cod: string;
  nome: string;
  natureza: "entrada" | "saida";
  previsto: number[];   // provisionado + em aberto, por mês (index 0 = jan)
  realizado: number[];
  totalPrevisto: number;
  totalRealizado: number;
}

/** Chaves das linhas que não são conta contábil (conferência). */
const LINHA_VENDAS = "__vendas__";
const LINHA_DL = "__dl__";

export function ProvisionamentoPage() {
  const toast = useToast();
  // Conta da DL pelo papel (0066) — 2.8 hoje.
  const papeis = usePapeis();

  const anoCorrente = String(new Date().getFullYear());
  const hoje = new Date();
  const mesAtual = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
  const [ano, setAno] = useState(anoCorrente);
  const [anos, setAnos] = useState<string[]>([anoCorrente]);
  const [rows, setRows] = useState<ProvisionamentoAnualRow[]>([]);
  const [dl, setDl] = useState<DlMensalResumoRow[]>([]);
  const [vendas, setVendas] = useState<VendaPorPeriodoRow[]>([]);
  const [fluxo, setFluxo] = useState<FluxoPlanilhaMes[] | null>([]);
  const [loading, setLoading] = useState(true);
  // Seleção para a autossoma (áudio de 11.12): linhas marcadas × meses marcados.
  const [selLinhas, setSelLinhas] = useState<Set<string>>(new Set());
  const [selMeses, setSelMeses] = useState<Set<number>>(new Set());
  const [celula, setCelula] = useState<CelulaSelecionada | null>(null);
  const [exportando, setExportando] = useState<"" | "pdf" | "xlsx">("");

  useEffect(() => {
    listarAnosDisponiveis()
      .then(setAnos)
      .catch((e: unknown) => toast.error("Erro carregando anos", (e as Error).message ?? String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [p, d, v, fx] = await Promise.all([
        listarProvisionamentoAnual(ano),
        listarResumoDlAno(ano),
        listarVendasPorMesAno(ano),
        // Mesma fonte dos cards da Home (0060); sem a view, os cards somem.
        getFluxoPlanilha().catch(() => null),
      ]);
      setRows(p); setDl(d); setVendas(v); setFluxo(fx);
    } catch (e: unknown) {
      toast.error("Erro carregando provisionamento", (e as Error).message ?? String(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ano]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); setSelLinhas(new Set()); setSelMeses(new Set()); }, [fetchData]);

  const mesIdx = (mesRef: string) => Number(mesRef.slice(5, 7)) - 1;
  const mesCorrenteIdx = ano === anoCorrente ? new Date().getMonth() : -1;
  const mesesDoAno = useMemo(() => MESES_LABEL.map((_, i) => `${ano}-${String(i + 1).padStart(2, "0")}`), [ano]);
  const fluxoAno = useMemo(() => (fluxo ?? []).filter((l) => l.mes_referencia.startsWith(`${ano}-`)), [fluxo, ano]);

  // ---- linhas por conta contábil ----
  const linhas = useMemo<LinhaConta[]>(() => {
    const m = new Map<string, LinhaConta>();
    for (const r of rows) {
      let l = m.get(r.conta_contabil_cod);
      if (!l) {
        l = {
          cod: r.conta_contabil_cod,
          nome: r.conta_contabil_nome,
          natureza: r.natureza,
          previsto: Array(12).fill(0),
          realizado: Array(12).fill(0),
          totalPrevisto: 0,
          totalRealizado: 0,
        };
        m.set(r.conta_contabil_cod, l);
      }
      const i = mesIdx(r.mes_referencia);
      const prev = Number(r.provisionado) + Number(r.em_aberto);
      l.previsto[i] += prev;
      l.realizado[i] += Number(r.realizado);
      l.totalPrevisto += prev;
      l.totalRealizado += Number(r.realizado);
    }
    return Array.from(m.values()).sort((a, b) =>
      a.cod.localeCompare(b.cod, undefined, { numeric: true }));
  }, [rows]);

  const entradas = useMemo(() => linhas.filter((l) => l.natureza === "entrada"), [linhas]);
  const saidas   = useMemo(() => linhas.filter((l) => l.natureza === "saida"), [linhas]);

  // ---- linhas de conferência: vendas firmadas + DL detalhado ----
  const vendasMes = useMemo(() => {
    const arr = Array(12).fill(0) as number[];
    for (const v of vendas) {
      if (!v.destino_empresa || !v.mes_recebimento) continue;
      arr[mesIdx(v.mes_recebimento)] += Number(v.valor_total);
    }
    return arr;
  }, [vendas]);

  const dlMes = useMemo(() => {
    const arr = Array(12).fill(0) as number[];
    for (const d of dl) {
      arr[mesIdx(d.mes_referencia)] -= Number(d.provisionado) + Number(d.a_pagar);
    }
    return arr;
  }, [dl]);

  // Total do mês = só os lançamentos do Financeiro. As vendas firmadas já geram
  // a receita no Financeiro (desde jul/out-2026): somar a linha de contratos
  // contava a venda em dobro — agora ela é só conferência, como a da DL.
  const totalPrevistoMes = useMemo(() => {
    const arr = Array(12).fill(0) as number[];
    for (const l of linhas) l.previsto.forEach((v, i) => { arr[i] += v; });
    return arr;
  }, [linhas]);
  const totalAno = totalPrevistoMes.reduce((s, v) => s + v, 0);

  // ---- seleção e autossoma ----
  const valoresDaLinha = useCallback((chave: string): number[] => {
    if (chave === LINHA_VENDAS) return vendasMes;
    if (chave === LINHA_DL) return dlMes;
    return linhas.find((l) => l.cod === chave)?.previsto ?? Array(12).fill(0);
  }, [linhas, vendasMes, dlMes]);

  const somaSelecao = useMemo(() => {
    if (selLinhas.size === 0) return null;
    const meses = selMeses.size ? Array.from(selMeses) : MESES_LABEL.map((_, i) => i);
    let total = 0;
    for (const chave of selLinhas) {
      const v = valoresDaLinha(chave);
      for (const i of meses) total += v[i] ?? 0;
    }
    return { total, linhas: selLinhas.size, meses: selMeses.size || 12 };
  }, [selLinhas, selMeses, valoresDaLinha]);

  const textoSelecao = somaSelecao
    ? `Soma da seleção: ${formatCurrency(somaSelecao.total)} (${somaSelecao.linhas} linha${somaSelecao.linhas > 1 ? "s" : ""} × ${
        selMeses.size ? Array.from(selMeses).sort((a, b) => a - b).map((i) => MESES_LABEL[i]).join(", ") : "ano inteiro"})`
    : undefined;

  function alternarLinha(chave: string) {
    setSelLinhas((s) => { const n = new Set(s); if (n.has(chave)) n.delete(chave); else n.add(chave); return n; });
  }
  function alternarMes(i: number) {
    setSelMeses((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  }

  // ---- exportação ----
  function linhasExport(): LinhaExportProv[] {
    const conta = (l: LinhaConta): LinhaExportProv =>
      ({ tipo: "linha", rotulo: `${l.cod} ${l.nome}`, valores: l.previsto, total: l.totalPrevisto });
    const out: LinhaExportProv[] = [];
    if (entradas.length) out.push({ tipo: "secao", rotulo: "Entradas", valores: [], total: 0 }, ...entradas.map(conta));
    out.push({ tipo: "linha", rotulo: "Conferência: vendas firmadas (contratos)", valores: vendasMes, total: vendasMes.reduce((s, v) => s + v, 0) });
    if (saidas.length) out.push({ tipo: "secao", rotulo: "Saídas", valores: [], total: 0 }, ...saidas.map(conta));
    out.push({ tipo: "linha", rotulo: "Conferência: DL detalhado por sócio", valores: dlMes, total: dlMes.reduce((s, v) => s + v, 0) });
    out.push({ tipo: "total", rotulo: "Previsto no mês (Financeiro)", valores: totalPrevistoMes, total: totalAno });
    return out;
  }

  async function exportar(tipo: "pdf" | "xlsx") {
    if (exportando) return;
    setExportando(tipo);
    try {
      const meta = { ano, selecao: textoSelecao, emitidoPor: linhaEmissao(await getNomeUsuarioAtual()) };
      if (tipo === "pdf") await exportProvisionamentoPdf(linhasExport(), meta);
      else exportProvisionamentoXlsx(linhasExport(), meta);
    } catch (e: unknown) {
      toast.error("Não foi possível exportar", (e as Error).message ?? String(e));
    } finally {
      setExportando("");
    }
  }

  // ---- células ----
  const celulaConta = (l: LinhaConta, i: number) => {
    const previsto = l.previsto[i];
    const realizado = l.realizado[i];
    const marcado = selLinhas.has(l.cod) && (selMeses.size === 0 || selMeses.has(i));
    const vazio = previsto === 0 && realizado === 0;
    return (
      <td key={i} className={`px-1 py-0.5 text-right whitespace-nowrap ${i === mesCorrenteIdx ? "bg-accent-50/50" : ""} ${marcado ? "bg-sky-50" : ""}`}>
        <button
          type="button"
          disabled={vazio}
          onClick={() => setCelula({ contaCod: l.cod, contaNome: l.nome, mes: mesesDoAno[i] })}
          title={vazio ? undefined : "Ver os lançamentos desta soma"}
          className="w-full rounded px-1 py-1 text-right enabled:hover:bg-stone-100 enabled:cursor-pointer disabled:cursor-default"
        >
          {previsto !== 0
            ? <span className={`text-xs font-semibold ${previsto < 0 ? "text-red-600" : "text-emerald-700"}`}>{fmtCompact(previsto)}</span>
            : <span className="text-stone-300 text-xs">—</span>}
          {realizado !== 0 && (
            <div className="text-[10px] text-stone-400" title="Já realizado no mês">{fmtCompact(realizado)}</div>
          )}
        </button>
      </td>
    );
  };

  const celulaSimples = (chave: string, v: number, i: number) => {
    const marcado = selLinhas.has(chave) && (selMeses.size === 0 || selMeses.has(i));
    return (
      <td key={i} className={`px-2 py-1.5 text-right whitespace-nowrap ${i === mesCorrenteIdx ? "bg-accent-50/50" : ""} ${marcado ? "bg-sky-50" : ""}`}>
        {v !== 0
          ? <span className={`text-xs font-semibold ${v < 0 ? "text-red-600" : "text-emerald-700"}`}>{fmtCompact(v)}</span>
          : <span className="text-stone-300 text-xs">—</span>}
      </td>
    );
  };

  const caixa = (chave: string, rotulo: string) => (
    <input type="checkbox" checked={selLinhas.has(chave)} onChange={() => alternarLinha(chave)}
      aria-label={`Somar a linha ${rotulo}`} className="mr-2 align-middle accent-sky-600 cursor-pointer" />
  );

  const linhaConta = (l: LinhaConta, corTotal: string) => (
    <tr key={l.cod} className="border-b border-stone-50 hover:bg-stone-50/60 transition-colors">
      <td className="px-3 py-1.5 text-xs text-stone-700 whitespace-nowrap sticky left-0 bg-white">
        {caixa(l.cod, l.nome)}
        <span className="text-stone-400 mr-1">{l.cod}</span>{l.nome}
        {l.cod === papeis.dl && (
          <LinkModulo href="/dashboard/distribuicao" className="ml-1 text-accent-600 hover:underline text-[10px]">
            ver detalhado →
          </LinkModulo>
        )}
      </td>
      {MESES_LABEL.map((_, i) => celulaConta(l, i))}
      <td className={`px-3 py-1.5 text-right text-xs font-bold whitespace-nowrap ${corTotal}`}>
        {l.totalPrevisto !== 0 ? fmtCompact(l.totalPrevisto) : "—"}
      </td>
    </tr>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0f1f1c]">Provisionamento Anual</h1>
          <p className="text-sm text-stone-500">
            Tudo que está programado até dezembro — custos, repasses e vendas firmadas, sem depender de planilha
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* "Espelhar ano" foi para Configurações → Automações (vídeo da Adri,
              11.12): esta tela é de consulta. */}
          <Button variant="outline" size="sm" onClick={() => exportar("pdf")} disabled={loading || !!exportando}>
            {exportando === "pdf" ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />} PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => exportar("xlsx")} disabled={loading || !!exportando}>
            {exportando === "xlsx" ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />} Excel
          </Button>
          <select value={ano} onChange={(e) => setAno(e.target.value)}
            className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-sm">
            {(anos.includes(ano) ? anos : [ano, ...anos]).map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
      </div>

      {/* Cards iguais aos da Home (vídeo da Adri, 11.12): mesmos filtros —
          Despesas Aramburu sem aplicações, sem transferências, sem DL. */}
      {fluxo === null ? (
        <p className="text-xs text-amber-700">Os indicadores aparecem depois que a migration 0060 for aplicada.</p>
      ) : (
        <IndicadoresFluxo linhas={fluxoAno} meses={mesesDoAno.filter((m) => fluxoAno.some((l) => l.mes_referencia === m))}
          mesAtual={mesAtual} semDespesaVariavel />
      )}

      {/* Grade anual */}
      <Card>
        <CardHeader>
          <CardTitle>
            Grade anual — {ano}
            <Tooltip text="Número principal = previsto (provisionado + a pagar/receber). Número menor cinza = já realizado no mês. Clique num valor para ver os lançamentos. Marque linhas (e, se quiser, meses no cabeçalho) para somar. Fonte: lançamentos do Financeiro — editar lá reflete aqui na hora." position="bottom">
              <HelpCircle size={12} className="inline-block ml-1 text-stone-300" />
            </Tooltip>
          </CardTitle>
          <CalendarClock size={16} className="text-stone-400" />
        </CardHeader>
        {somaSelecao && (
          <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
            <span>
              <b className="tabular-nums">{formatCurrency(somaSelecao.total)}</b>{" "}
              <span className="text-sky-700">
                — {somaSelecao.linhas} linha{somaSelecao.linhas > 1 ? "s" : ""} ×{" "}
                {selMeses.size ? Array.from(selMeses).sort((a, b) => a - b).map((i) => MESES_LABEL[i]).join(", ") : "ano inteiro (marque os meses no cabeçalho para recortar)"}
              </span>
            </span>
            <button type="button" onClick={() => { setSelLinhas(new Set()); setSelMeses(new Set()); }}
              className="inline-flex items-center gap-1 text-xs text-sky-700 hover:text-sky-900">
              <X size={12} /> Limpar seleção
            </button>
          </div>
        )}
        <CardContent className="p-0">
          {loading ? (
            <div className="px-4 py-12 text-center text-stone-400">
              <Loader2 size={18} className="inline-block animate-spin mr-2" /> Carregando…
            </div>
          ) : linhas.length === 0 ? (
            <div className="px-4 py-12 text-center text-stone-400">
              Nenhum lançamento em {ano}. Os valores aparecem aqui automaticamente a partir do{" "}
              <LinkModulo href="/dashboard/financeiro" className="underline">Financeiro</LinkModulo>.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-100">
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap sticky left-0 bg-stone-50">Conta</th>
                    {MESES_LABEL.map((m, i) => (
                      <th key={m} className={`px-2 py-2 text-right text-[10px] font-semibold uppercase tracking-wide ${i === mesCorrenteIdx ? "text-accent-600" : "text-stone-500"}`}>
                        <label className="inline-flex flex-col items-end gap-0.5 cursor-pointer" title={`Somar só ${m} (com as linhas marcadas)`}>
                          {m}
                          <input type="checkbox" checked={selMeses.has(i)} onChange={() => alternarMes(i)}
                            aria-label={`Somar o mês ${m}`} className="accent-sky-600 cursor-pointer" />
                        </label>
                      </th>
                    ))}
                    <th className="px-3 py-2.5 text-right text-[10px] font-semibold text-stone-500 uppercase tracking-wide">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {/* Entradas da empresa */}
                  {entradas.length > 0 && (
                    <tr className="bg-emerald-50/40 border-b border-stone-100">
                      <td colSpan={14} className="px-3 py-1.5 text-[10px] font-bold text-emerald-800 uppercase tracking-wide">Entradas</td>
                    </tr>
                  )}
                  {entradas.map((l) => linhaConta(l, "text-emerald-700"))}
                  {/* Vendas firmadas (conferência) */}
                  <tr className="border-b border-stone-50 hover:bg-stone-50/60 transition-colors">
                    <td className="px-3 py-1.5 text-xs text-stone-500 whitespace-nowrap sticky left-0 bg-white italic">
                      {caixa(LINHA_VENDAS, "vendas firmadas")}
                      <LinkModulo href="/dashboard/vendas-futuras" className="hover:underline" title="Contratos firmados no módulo Vendas Futuras — mês previsto de recebimento. A receita já está nas entradas do Financeiro; esta linha é conferência e não entra no total.">
                        ↳ conferência: vendas firmadas (contratos)
                      </LinkModulo>
                    </td>
                    {vendasMes.map((v, i) => celulaSimples(LINHA_VENDAS, v, i))}
                    <td className="px-3 py-1.5 text-right text-xs font-bold text-stone-500 whitespace-nowrap italic">
                      {fmtCompact(vendasMes.reduce((s, v) => s + v, 0))}
                    </td>
                  </tr>

                  {/* Saídas da empresa */}
                  {saidas.length > 0 && (
                    <tr className="bg-red-50/40 border-b border-stone-100">
                      <td colSpan={14} className="px-3 py-1.5 text-[10px] font-bold text-red-800 uppercase tracking-wide">Saídas</td>
                    </tr>
                  )}
                  {saidas.map((l) => linhaConta(l, "text-red-600"))}
                  {/* DL detalhado (conferência) */}
                  <tr className="border-b border-stone-50 hover:bg-stone-50/60 transition-colors">
                    <td className="px-3 py-1.5 text-xs text-stone-500 whitespace-nowrap sticky left-0 bg-white italic">
                      {caixa(LINHA_DL, "DL detalhado")}
                      <LinkModulo href="/dashboard/distribuicao" className="hover:underline" title={`Soma do detalhado por sócio (provisionado + a pagar) — deve bater com a linha ${papeis.dl}. Abra a Distribuição de Lucro para ver o detalhado do mês.`}>
                        ↳ conferência: DL detalhado por sócio
                      </LinkModulo>
                    </td>
                    {dlMes.map((v, i) => celulaSimples(LINHA_DL, v, i))}
                    <td className="px-3 py-1.5 text-right text-xs font-bold text-stone-500 whitespace-nowrap italic">
                      {fmtCompact(dlMes.reduce((s, v) => s + v, 0))}
                    </td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr className="bg-stone-100 border-t-2 border-stone-200 font-semibold text-stone-700">
                    <td className="px-3 py-2 text-xs uppercase tracking-wide sticky left-0 bg-stone-100">Previsto no mês (Financeiro)</td>
                    {MESES_LABEL.map((_, i) => {
                      const v = totalPrevistoMes[i];
                      return (
                        <td key={i} className={`px-2 py-2 text-right text-xs whitespace-nowrap ${v < 0 ? "text-red-700" : "text-emerald-700"} ${i === mesCorrenteIdx ? "bg-accent-50/60" : ""}`}>
                          {v !== 0 ? fmtCompact(v) : "—"}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-right text-xs whitespace-nowrap">
                      {formatCurrency(totalAno)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <DetalheCelulaModal celula={celula} onClose={() => setCelula(null)} />

      <p className="text-xs text-stone-400">
        Fontes: lançamentos do <LinkModulo href="/dashboard/financeiro" className="underline">Financeiro</LinkModulo> (provisionado,
        a pagar/receber e realizado), contratos de <LinkModulo href="/dashboard/vendas-futuras" className="underline">Vendas Futuras</LinkModulo> e
        o detalhado da <LinkModulo href="/dashboard/distribuicao" className="underline">Distribuição de Lucro</LinkModulo>.
        Nada é digitado aqui — esta tela só espelha o que já está lançado, como as planilhas de provisionamento faziam.
      </p>
    </div>
  );
}
