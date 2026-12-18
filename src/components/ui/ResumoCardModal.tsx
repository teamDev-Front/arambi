"use client";
// Resumo que abre ao clicar num card do topo do Financeiro ou da DL (Adri e Ana, 16-dez-2026):
// total, quantidade e a relação dos lançamentos daquele recorte. É só consulta: a
// lista da tela já fica com o mesmo filtro, para fechar e trabalhar (editar, dar baixa).

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, FileSearch, Loader2, X } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { formatCurrency, formatDate } from "@/lib/utils/format";

const POR_VEZ = 50;

export interface LinhaResumo {
  id: string;
  data: string | null;
  descricao: string | null;
  quem: string | null;
  conta: string;
  contaCod: string;
  valor: number;
}

export type OrdemResumo = "asc" | "desc";
export type BuscarResumo = (pagina: number, porPagina: number, ordem: OrdemResumo) => Promise<{ linhas: LinhaResumo[]; total: number }>;

export interface ResumoCard {
  key: string;
  titulo: string;
  subtitulo: string;
  rotuloTotal: string;
  rotuloQtd: string;
  vazio: string;
  icon: ReactNode;
  iconClass: string;
  valorClass: string;
  qtd: number;
  total: number;
  /** Títulos das colunas data, quem e conta (mudam entre Financeiro e DL). */
  colunas: { data: string; quem: string; conta: string };
  /** DL: o detalhado é gravado sem sinal — verde pareceria entrada. */
  valorSemSinal?: boolean;
  /** Busca com o mesmo recorte que o card aplica na lista da tela. */
  buscar: BuscarResumo;
}

/** Montar com `key` do card: cada abertura começa do zero. */
export function ResumoCardModal({ resumo, onClose }: { resumo: ResumoCard; onClose: () => void }) {
  const [ordem, setOrdem] = useState<OrdemResumo>("asc");
  const [dados, setDados] = useState<{ ordem: OrdemResumo; rows: LinhaResumo[]; total: number; pagina: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [buscandoMais, setBuscandoMais] = useState(false);
  const { buscar, colunas } = resumo;

  useEffect(() => {
    let vivo = true;
    buscar(1, POR_VEZ, ordem)
      .then((r) => { if (vivo) { setDados({ ordem, rows: r.linhas, total: r.total, pagina: 1 }); setErro(null); } })
      .catch((e: unknown) => { if (vivo) setErro((e as Error).message ?? String(e)); });
    return () => { vivo = false; };
  }, [buscar, ordem]);

  async function mostrarMais() {
    if (!dados || buscandoMais) return;
    setBuscandoMais(true);
    try {
      const r = await buscar(dados.pagina + 1, POR_VEZ, dados.ordem);
      // Trocou a ordem no meio do caminho: esta página é da ordem antiga, descarta.
      setDados((d) => (d && d.ordem === dados.ordem && d.pagina === dados.pagina
        ? { ...d, rows: [...d.rows, ...r.linhas], total: r.total, pagina: d.pagina + 1 } : d));
    } catch (e: unknown) {
      setErro((e as Error).message ?? String(e));
    } finally {
      setBuscandoMais(false);
    }
  }

  const carregando = !erro && (!dados || dados.ordem !== ordem);

  return (
    <Modal open onClose={onClose} size="xl">
      <div className="p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className={`h-11 w-11 shrink-0 rounded-xl flex items-center justify-center ${resumo.iconClass}`}>{resumo.icon}</span>
          <div className="min-w-0 flex-1 basis-40">
            <h2 className="text-lg font-semibold leading-tight text-stone-800">{resumo.titulo}</h2>
            <p className="text-xs text-stone-500">{resumo.subtitulo}</p>
          </div>
          <div className={`flex items-center gap-4 rounded-xl px-4 py-2 ${resumo.iconClass}`}>
            <span className="leading-tight">
              <span className="block text-[11px] text-stone-600">{resumo.rotuloTotal}</span>
              <span className={`block text-base font-bold tabular-nums whitespace-nowrap ${resumo.valorClass}`}>{formatCurrency(resumo.total)}</span>
            </span>
            <span className="leading-tight border-l border-black/10 pl-4">
              <span className="block text-[11px] text-stone-600">{resumo.rotuloQtd}</span>
              <span className="block text-base font-bold tabular-nums text-stone-800">{resumo.qtd}</span>
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar resumo"
            className="order-first ml-auto sm:order-none sm:ml-0 p-1.5 rounded-lg hover:bg-stone-100 text-stone-500 transition">
            <X size={18} />
          </button>
        </div>

        <div className="max-h-[52vh] overflow-auto rounded-lg border border-stone-200">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-stone-50">
              <tr className="text-left text-[10px] uppercase tracking-wide text-stone-500">
                <th className="px-3 py-2 font-semibold">
                  <button type="button" onClick={() => setOrdem((o) => (o === "asc" ? "desc" : "asc"))}
                    className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-stone-800"
                    title={ordem === "asc" ? "Da data mais antiga à mais nova. Clique para inverter." : "Da data mais nova à mais antiga. Clique para inverter."}>
                    {colunas.data} {ordem === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                </th>
                <th className="px-3 py-2 font-semibold">Descrição</th>
                <th className="px-3 py-2 font-semibold">{colunas.quem}</th>
                <th className="px-3 py-2 font-semibold">{colunas.conta}</th>
                <th className="px-3 py-2 font-semibold text-right">Valor (R$)</th>
              </tr>
            </thead>
            <tbody>
              {erro ? (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-red-600">Não foi possível carregar os lançamentos: {erro}</td></tr>
              ) : carregando || !dados ? (
                <tr><td colSpan={5} className="px-3 py-10 text-center text-stone-400">
                  <Loader2 size={16} className="inline-block animate-spin mr-2" /> Carregando…
                </td></tr>
              ) : dados.rows.length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-10 text-center text-stone-500">
                  <FileSearch size={28} className="mx-auto mb-2 text-stone-300" /> {resumo.vazio}
                </td></tr>
              ) : dados.rows.map((t) => (
                <tr key={t.id} className="border-t border-stone-100">
                  <td className="px-3 py-2 whitespace-nowrap text-stone-600">{t.data ? formatDate(t.data) : "—"}</td>
                  <td className="px-3 py-2 text-stone-800">{t.descricao || "—"}</td>
                  <td className="px-3 py-2 text-stone-600">{t.quem || "—"}</td>
                  <td className="px-3 py-2 text-stone-600">
                    {t.conta}
                    <span className="block text-[10px] text-stone-400">{t.contaCod}</span>
                  </td>
                  <td className={`px-3 py-2 text-right tabular-nums whitespace-nowrap font-medium ${resumo.valorSemSinal ? "text-stone-800" : t.valor < 0 ? "text-red-600" : "text-emerald-700"}`}>
                    {formatCurrency(t.valor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!erro && !carregando && dados && dados.total > dados.rows.length && (
          <div className="flex items-center justify-center gap-3 text-xs text-stone-500">
            Mostrando {dados.rows.length} de {dados.total}
            <Button size="sm" variant="outline" loading={buscandoMais} onClick={mostrarMais}>Mostrar mais</Button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
          <p className="text-xs text-stone-500">A lista da tela já está com este filtro. Feche para editar ou dar baixa.</p>
          <Button size="sm" onClick={onClose}>Fechar e ver na lista</Button>
        </div>
      </div>
    </Modal>
  );
}
