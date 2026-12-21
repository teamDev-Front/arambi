"use client";
// Tipos do documento (Adri, 21-dez): um arquivo pode ter vários — NF + boleto +
// termo de transferência no mesmo PDF. Seletor com marcação e as etiquetas
// coloridas que aparecem ao lado do nome do arquivo (desenho dela).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeftRight, Barcode, Check, ChevronDown, Ellipsis, FileCheck2, FileText } from "lucide-react";
import { TIPOS_ANEXO, rotuloTipoAnexo, rotuloTipos, type TipoAnexo } from "@/lib/anexos/regras";

const VISUAL: Record<TipoAnexo, { icone: (tam: number) => ReactNode; etiqueta: string; caixa: string }> = {
  nf: { icone: (t) => <FileText size={t} />, etiqueta: "bg-emerald-50 text-emerald-700 border-emerald-200", caixa: "bg-emerald-50 text-emerald-600" },
  boleto: { icone: (t) => <Barcode size={t} />, etiqueta: "bg-sky-50 text-sky-700 border-sky-200", caixa: "bg-sky-50 text-sky-600" },
  termo_transferencia: { icone: (t) => <ArrowLeftRight size={t} />, etiqueta: "bg-amber-50 text-amber-700 border-amber-200", caixa: "bg-amber-50 text-amber-600" },
  comprovante: { icone: (t) => <FileCheck2 size={t} />, etiqueta: "bg-violet-50 text-violet-700 border-violet-200", caixa: "bg-violet-50 text-violet-600" },
  outro: { icone: (t) => <Ellipsis size={t} />, etiqueta: "bg-stone-100 text-stone-600 border-stone-200", caixa: "bg-stone-100 text-stone-500" },
};

/** Etiquetas dos tipos de um arquivo, na ordem fixa. */
export function EtiquetasTipos({ tipos }: { tipos: TipoAnexo[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {tipos.map((t) => (
        <span key={t} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${VISUAL[t].etiqueta}`}>
          {VISUAL[t].icone(11)} {rotuloTipoAnexo(t)}
        </span>
      ))}
    </span>
  );
}

interface SeletorProps {
  value: TipoAnexo[];
  onChange: (tipos: TipoAnexo[]) => void;
  ariaLabel: string;
  /** Conteúdo do botão; sem ele, "Selecionar tipo(s)" ou os tipos marcados. */
  gatilho?: ReactNode;
  /** Classe do botão (o padrão é o do cabeçalho da seção). */
  classeGatilho?: string;
  disabled?: boolean;
  /** Abre o menu por fora (ex.: clicou em Anexar sem escolher o tipo). */
  abrirSinal?: number;
}

/** Menu com marcação dos tipos — um ou mais. */
export function SeletorTipos({ value, onChange, ariaLabel, gatilho, classeGatilho, disabled, abrirSinal }: SeletorProps) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- abre quando o pai pede
    if (abrirSinal) setAberto(true);
  }, [abrirSinal]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setAberto(false); } };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc, true); };
  }, [aberto]);

  const marcar = (t: TipoAnexo) => {
    const nova = value.includes(t) ? value.filter((x) => x !== t) : [...value, t];
    onChange(TIPOS_ANEXO.map((x) => x.value).filter((v) => nova.includes(v)));
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setAberto((a) => !a)}
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-label={ariaLabel}
        title={value.length ? rotuloTipos(value) : "Escolha o que tem no arquivo — pode ser mais de um"}
        className={classeGatilho ?? `inline-flex h-8 max-w-[15rem] items-center gap-1.5 rounded-lg border bg-white px-2.5 text-xs font-medium disabled:opacity-50 ${
          aberto ? "border-[#a67c20] ring-1 ring-[#a67c20]/30" : "border-stone-200"} ${value.length ? "text-stone-700" : "text-stone-500"}`}
      >
        {gatilho ?? (
          <>
            <span className="truncate">{value.length ? rotuloTipos(value) : "Selecionar tipo(s)"}</span>
            <ChevronDown size={13} className="shrink-0 text-stone-400" />
          </>
        )}
      </button>
      {aberto && (
        <div role="listbox" aria-multiselectable aria-label={ariaLabel}
          className="absolute right-0 z-40 mt-1 w-72 rounded-xl border border-stone-200 bg-white p-1 shadow-lg">
          {TIPOS_ANEXO.map((t) => {
            const sel = value.includes(t.value);
            return (
              <button key={t.value} type="button" role="option" aria-selected={sel} onClick={() => marcar(t.value)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs text-stone-700 hover:bg-stone-50">
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${sel ? "border-[#a67c20] bg-[#a67c20] text-white" : "border-stone-300 bg-white"}`}>
                  {sel && <Check size={11} strokeWidth={3} />}
                </span>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${VISUAL[t.value].caixa}`}>{VISUAL[t.value].icone(13)}</span>
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
