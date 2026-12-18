// Card do topo do Financeiro e da Distribuição de Lucro — um só, para as duas
// telas ficarem iguais (Adri e Ana, 16-dez-2026): ícone, rótulo na cor do card e
// "2 contas". O valor saiu daqui (no notebook aparecia cortado): está no resumo
// que abre no clique. O rótulo quebra em duas linhas em vez de ser cortado.

import type { ReactNode } from "react";

interface Props {
  icon: ReactNode;
  iconClass: string;
  labelClass: string;
  label: string;
  help: string;
  onClick: () => void;
  /** Conteúdo da 2ª linha — normalmente <QtdCard />. */
  children: ReactNode;
}

export function CardIndicador({ icon, iconClass, labelClass, label, help, onClick, children }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={help}
      className="rounded-xl border border-stone-200 bg-white shadow-sm px-2.5 py-2.5 flex items-center gap-2 text-left transition-colors hover:border-stone-300 hover:bg-stone-50 cursor-pointer"
    >
      <span className={`h-8 w-8 shrink-0 rounded-full flex items-center justify-center ${iconClass}`}>{icon}</span>
      <span className="leading-tight min-w-0">
        <span className={`block text-[10px] font-semibold uppercase tracking-wide ${labelClass}`}>{label}</span>
        <span className="block text-sm font-bold tabular-nums text-stone-800">{children}</span>
      </span>
    </button>
  );
}

/** "2 contas" — o número em destaque e a unidade em cinza. */
export function QtdCard({ qtd, unidade }: { qtd: number; unidade: string }) {
  return (
    <span className="whitespace-nowrap">
      {qtd} <span className="font-normal text-stone-400">{unidade}{qtd === 1 ? "" : "s"}</span>
    </span>
  );
}
