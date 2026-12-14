"use client";
// Clique numa célula da grade do Provisionamento Anual → os lançamentos que
// compõem aquela soma (vídeo da Adri, 11-dez-2026: "quando clicar seria
// interessante abrir uma outra tela e mostrar quais são essas despesas").
// Mesma régua de status da v_provisionamento_anual (0036/0074).

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { LinkModulo } from "@/components/acessos/LinkModulo";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency, formatDate } from "@/lib/utils/format";

const REALIZADO = new Set(["saldo_inicial", "recebido", "pago", "repassado", "aplicado", "resgatado"]);

interface Lanc {
  id: string;
  data: string;
  descricao: string;
  fornecedor_nome: string | null;
  status: string;
  valor: number;
  conta_bancaria: { apelido: string | null; nome: string } | null;
}

export interface CelulaSelecionada {
  contaCod: string;
  contaNome: string;
  /** "YYYY-MM" */
  mes: string;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function DetalheCelulaModal({ celula, onClose }: { celula: CelulaSelecionada | null; onClose: () => void }) {
  // Resultado guardado com a chave da célula: trocar de célula mostra "Carregando…"
  // sem precisar zerar estado dentro do efeito.
  const chave = celula ? `${celula.contaCod}|${celula.mes}` : "";
  const [dados, setDados] = useState<{ chave: string; rows: Lanc[]; erro: string | null } | null>(null);

  useEffect(() => {
    if (!celula) return;
    let vivo = true;
    const k = `${celula.contaCod}|${celula.mes}`;
    createClient()
      .from("transacoes_empresa")
      .select("id, data, descricao, fornecedor_nome, status, valor, conta_bancaria:contas_bancarias_empresa!conta_bancaria_id(apelido, nome)")
      .eq("conta_contabil_cod", celula.contaCod)
      .eq("mes_referencia", celula.mes)
      .order("data")
      .order("created_at")
      .then(({ data, error }) => {
        if (!vivo) return;
        setDados({ chave: k, rows: error ? [] : ((data ?? []) as unknown as Lanc[]), erro: error ? error.message : null });
      });
    return () => { vivo = false; };
  }, [celula]);

  const rows = dados && dados.chave === chave ? dados.rows : null;
  const erro = dados && dados.chave === chave ? dados.erro : null;
  const mesHumano = celula ? `${MESES[Number(celula.mes.slice(5, 7)) - 1]} de ${celula.mes.slice(0, 4)}` : "";
  const previstos = (rows ?? []).filter((r) => !REALIZADO.has(r.status));
  const realizados = (rows ?? []).filter((r) => REALIZADO.has(r.status));
  const soma = (l: Lanc[]) => l.reduce((s, r) => s + Number(r.valor), 0);

  return (
    <Modal open={!!celula} onClose={onClose} size="xl"
      title={celula ? `${celula.contaCod} ${celula.contaNome} — ${mesHumano}` : ""}>
      {rows === null ? (
        <div className="py-10 text-center text-stone-400">
          <Loader2 size={16} className="inline-block animate-spin mr-2" /> Carregando…
        </div>
      ) : erro ? (
        <p className="text-sm text-red-600">Não foi possível carregar os lançamentos: {erro}</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-stone-400">Nenhum lançamento nesta conta neste mês.</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="rounded-lg bg-amber-50 px-3 py-1.5 text-amber-800">
              Previsto (provisionado + em aberto): <b className="tabular-nums">{formatCurrency(soma(previstos))}</b>
            </span>
            <span className="rounded-lg bg-stone-100 px-3 py-1.5 text-stone-700">
              Já realizado: <b className="tabular-nums">{formatCurrency(soma(realizados))}</b>
            </span>
          </div>
          <div className="max-h-[55vh] overflow-auto rounded-lg border border-stone-100">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-stone-50">
                <tr className="text-left text-[10px] uppercase tracking-wide text-stone-500">
                  <th className="px-3 py-2">Vencimento</th>
                  <th className="px-3 py-2">Descrição</th>
                  <th className="px-3 py-2">Fornecedor</th>
                  <th className="px-3 py-2">Banco</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {[...previstos, ...realizados].map((r) => (
                  <tr key={r.id} className={`border-t border-stone-50 ${REALIZADO.has(r.status) ? "text-stone-400" : ""}`}>
                    <td className="px-3 py-1.5 whitespace-nowrap">{formatDate(r.data)}</td>
                    <td className="px-3 py-1.5">{r.descricao}</td>
                    <td className="px-3 py-1.5">{r.fornecedor_nome ?? "—"}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{r.conta_bancaria?.apelido || r.conta_bancaria?.nome || "—"}</td>
                    <td className="px-3 py-1.5"><StatusBadge status={r.status} /></td>
                    <td className={`px-3 py-1.5 text-right tabular-nums whitespace-nowrap ${Number(r.valor) < 0 ? "text-red-600" : "text-emerald-700"}`}>
                      {formatCurrency(Number(r.valor))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-stone-400">
            Lançamentos da competência {celula?.mes.slice(5, 7)}/{celula?.mes.slice(0, 4)} nesta conta. Para editar, abra o{" "}
            <LinkModulo href="/dashboard/financeiro" className="underline">Financeiro</LinkModulo>.
          </p>
        </div>
      )}
    </Modal>
  );
}
