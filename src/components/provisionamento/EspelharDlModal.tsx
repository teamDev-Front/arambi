"use client";
// "Espelhar ano" da Distribuição de Lucro — detalhado por sócio (Adri,
// 14-dez-2026: "Do mesmo jeito do fin."). Mesma ideia do espelhamento do
// Financeiro: prévia mês a mês antes de gravar, cópias provisionadas, e rodar de
// novo não duplica (cada cópia carrega a etiqueta da origem).

import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { CopyPlus, Loader2, AlertTriangle, Check, CalendarDays } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { STATUS_DL_LABEL, type ClassificacaoPessoalRow, type StatusDL } from "@/types";
import { listarClassificacoesPessoais } from "@/lib/queries/distribuicao";
import {
  executarEspelhamentoDl, montarPreviaEspelhamentoDl, type EspelhamentoDlPrevia,
} from "@/lib/queries/espelhamento";

const NOME_MES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

/** Vendas para sócio são lançadas quando acontecem (como as vendas no Financeiro). */
const ehVenda = (c: ClassificacaoPessoalRow) => /venda/i.test(c.nome);

interface Props {
  open: boolean;
  onClose: () => void;
  anoOrigem: string;
  anos: string[];
  podeEditar: boolean;
}

export function EspelharDlModal({ open, onClose, anoOrigem, anos, podeEditar }: Props) {
  const toast = useToast();
  const [origem, setOrigem] = useState(anoOrigem);
  const [destino, setDestino] = useState(String(Number(anoOrigem) + 1));
  const [classifs, setClassifs] = useState<ClassificacaoPessoalRow[]>([]);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [status, setStatus] = useState<StatusDL>("provisionado");
  const [previa, setPrevia] = useState<EspelhamentoDlPrevia | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset intencional na abertura
    setOrigem(anoOrigem);
    setDestino(String(Number(anoOrigem) + 1));
    listarClassificacoesPessoais()
      .then((cs) => {
        const ativas = cs.filter((c) => c.ativo);
        setClassifs(ativas);
        setMarcadas(ativas.filter((c) => !ehVenda(c)).map((c) => c.codigo));
      })
      .catch((e: unknown) => setErro((e as Error).message ?? String(e)));
  }, [open, anoOrigem]);

  const carregarPrevia = useCallback(async () => {
    if (!open || classifs.length === 0) return;
    setCarregando(true);
    setErro(null);
    try {
      setPrevia(await montarPreviaEspelhamentoDl({ anoOrigem: origem, anoDestino: destino, classificacoes: marcadas, status }));
    } catch (e: unknown) {
      setErro((e as Error).message ?? String(e));
      setPrevia(null);
    } finally {
      setCarregando(false);
    }
  }, [open, classifs.length, origem, destino, marcadas, status]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { carregarPrevia(); }, [carregarPrevia]);

  const mesmoAno = origem === destino;
  const podeGravar = podeEditar && !!previa && previa.novas > 0 && !mesmoAno && !carregando && !gravando;

  function alternar(cod: string) {
    setMarcadas((m) => (m.includes(cod) ? m.filter((x) => x !== cod) : [...m, cod]));
  }

  async function gravar() {
    if (!podeGravar || !previa) return;
    const resumo =
      `Criar ${previa.novas} lançamento${previa.novas === 1 ? "" : "s"} da DL como ` +
      `${STATUS_DL_LABEL[status]} em ${destino}, no total de ${formatCurrency(previa.totalNovas)}?` +
      `\n\nEles nascem como cópia dos de ${origem}, com a mesma data no ano seguinte. A linha global ` +
      `da DL no Financeiro de cada mês vem junto. Você pode revisar cada um depois na Distribuição de Lucro.`;
    if (!confirm(resumo)) return;
    setGravando(true);
    try {
      const r = await executarEspelhamentoDl({ anoOrigem: origem, anoDestino: destino, classificacoes: marcadas, status }, previa);
      toast.success(
        `DL de ${destino} provisionada`,
        `${r.criados} lançamento${r.criados === 1 ? "" : "s"} criado${r.criados === 1 ? "" : "s"}. ` +
        "Revise na Distribuição de Lucro filtrando pela competência.",
      );
      onClose();
    } catch (e: unknown) {
      toast.error("Espelhamento da DL interrompido", (e as Error).message ?? String(e));
      await carregarPrevia();
    } finally {
      setGravando(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Espelhar a Distribuição de Lucro para o ano seguinte" size="lg">
      <div className="p-5 space-y-5">
        <p className="text-xs text-stone-500 leading-relaxed">
          Copia o <b>detalhado por sócio</b> de um ano para o outro na <b>mesma data</b>, como no espelhamento
          do Financeiro. As cópias nascem <b>provisionadas</b>; a linha global da DL de cada mês no Financeiro
          vem sozinha. A Data do Repasse fica em branco: ela é definida ao consolidar o repasse.
        </p>

        <div className="flex items-end gap-3 flex-wrap">
          <label className="text-xs text-stone-500 flex flex-col gap-1">
            Copiar de
            <select value={origem} onChange={(e) => setOrigem(e.target.value)}
              className="h-9 rounded-lg border border-stone-200 px-2 text-sm bg-white">
              {(anos.includes(origem) ? anos : [origem, ...anos]).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <span className="text-stone-300 pb-2">→</span>
          <label className="text-xs text-stone-500 flex flex-col gap-1">
            Para
            <input type="number" min={2000} max={2100} value={destino}
              onChange={(e) => setDestino(e.target.value)}
              className="h-9 w-24 rounded-lg border border-stone-200 px-2 text-sm tabular-nums" />
          </label>
          <label className="text-xs text-stone-500 flex flex-col gap-1 ml-auto">
            Status das cópias
            <select value={status} onChange={(e) => setStatus(e.target.value as StatusDL)}
              className="h-9 rounded-lg border border-stone-200 px-2 text-sm bg-white">
              <option value="provisionado">{STATUS_DL_LABEL.provisionado}</option>
              <option value="a_pagar">{STATUS_DL_LABEL.a_pagar}</option>
            </select>
          </label>
        </div>

        {mesmoAno && (
          <p className="text-xs text-red-600 flex items-center gap-1.5">
            <AlertTriangle size={13} /> Origem e destino são o mesmo ano — escolha um destino diferente.
          </p>
        )}

        <div>
          <p className="text-xs font-semibold text-stone-700 mb-2">O que espelhar</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {classifs.map((c) => {
              const sel = marcadas.includes(c.codigo);
              return (
                <button key={c.codigo} type="button" onClick={() => alternar(c.codigo)}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left transition ${
                    sel ? "border-accent-300 bg-accent-50/60" : "border-stone-200 hover:bg-stone-50"}`}>
                  <span className={`w-4 h-4 mt-0.5 rounded border flex items-center justify-center shrink-0 ${
                    sel ? "bg-accent-500 border-accent-500 text-white" : "border-stone-300"}`}>
                    {sel && <Check size={11} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-stone-800">{c.codigo} {c.nome}</span>
                    {ehVenda(c) && (
                      <span className="block text-[11px] text-stone-500 leading-snug">Em geral não se espelha: lançada quando a venda acontece</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-stone-400 leading-relaxed">
            Ficam sempre de fora os lançamentos automáticos de venda para sócio.
          </p>
        </div>

        <div className="rounded-xl border border-stone-200 overflow-hidden">
          <div className="bg-stone-50 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
            <span className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
              <CalendarDays size={13} className="text-stone-400" /> Prévia — o que será criado em {destino}
            </span>
            {carregando && <Loader2 size={14} className="animate-spin text-stone-400" />}
          </div>
          {erro && (
            <p className="px-4 py-4 text-xs text-red-600 flex items-start gap-2">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" /> {erro}
            </p>
          )}
          {!erro && previa && !carregando && (
            <div className="px-4 py-3 space-y-3">
              <div className="flex flex-wrap gap-x-8 gap-y-2">
                <span className="leading-tight">
                  <span className="block text-[10px] uppercase tracking-wide text-stone-400 font-semibold">Lançamentos novos</span>
                  <b className="text-lg tabular-nums text-stone-800">{previa.novas}</b>
                </span>
                <span className="leading-tight">
                  <span className="block text-[10px] uppercase tracking-wide text-stone-400 font-semibold">Total no ano</span>
                  <b className="text-lg tabular-nums text-stone-800">{formatCurrency(previa.totalNovas)}</b>
                </span>
                {previa.jaEspelhadas > 0 && (
                  <span className="leading-tight">
                    <span className="block text-[10px] uppercase tracking-wide text-stone-400 font-semibold">Já espelhados antes</span>
                    <b className="text-lg tabular-nums text-stone-400">{previa.jaEspelhadas}</b>
                    <span className="text-[11px] text-stone-400"> (não duplicam)</span>
                  </span>
                )}
              </div>
              {previa.novas === 0 ? (
                <p className="text-xs text-stone-500 py-2">
                  {previa.linhas.length === 0
                    ? `Nenhum lançamento da DL de ${origem} nas classificações marcadas.`
                    : `Tudo o que havia para espelhar de ${origem} já foi criado em ${destino} numa rodada anterior.`}
                </p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-stone-400 border-b border-stone-100">
                      <th className="py-1.5 text-left font-semibold uppercase tracking-wide">Mês</th>
                      <th className="py-1.5 text-right font-semibold uppercase tracking-wide">Lançamentos</th>
                      <th className="py-1.5 text-right font-semibold uppercase tracking-wide">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previa.porMes.map((m) => (
                      <tr key={m.mes} className="border-b border-stone-50 last:border-0">
                        <td className="py-1.5 text-stone-700">{NOME_MES[Number(m.mes.slice(5)) - 1]}</td>
                        <td className="py-1.5 text-right tabular-nums text-stone-600">{m.qtd}</td>
                        <td className="py-1.5 text-right tabular-nums text-stone-800">{formatCurrency(m.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {previa.novas > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-stone-500 hover:text-stone-700 select-none">
                    Ver os {previa.novas} lançamentos que serão criados
                  </summary>
                  <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-stone-100">
                    <table className="w-full text-[11px]">
                      <tbody>
                        {previa.linhas.filter((l) => !l.jaExiste).map((l) => (
                          <tr key={l.origem.id} className="border-b border-stone-50 last:border-0">
                            <td className="px-2 py-1 text-stone-500 whitespace-nowrap tabular-nums">{formatDate(l.dataDestino)}</td>
                            <td className="px-2 py-1 text-stone-500 max-w-[110px] truncate">
                              {l.origem.socio?.apelido ?? l.origem.socio?.nome_completo ?? ""}
                            </td>
                            <td className="px-2 py-1 text-stone-700 max-w-[220px] truncate" title={l.origem.descricao}>{l.origem.descricao}</td>
                            <td className="px-2 py-1 text-right text-stone-800 tabular-nums whitespace-nowrap">
                              {formatCurrency(Number(l.origem.valor))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={gravando}>Cancelar</Button>
          {podeEditar && (
            <Button onClick={gravar} loading={gravando} disabled={!podeGravar}>
              <CopyPlus size={14} />
              {previa && previa.novas > 0 ? `Espelhar ${previa.novas} para ${destino}` : "Espelhar"}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
