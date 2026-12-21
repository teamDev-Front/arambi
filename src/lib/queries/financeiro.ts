// Queries do módulo Financeiro (transacoes_empresa).
// Roda no client (browser) usando @supabase/ssr createBrowserClient.

import { createClient } from "@/lib/supabase/client";
import { emLotes } from "./lotes";
import { compararCodigo } from "./configuracoes";
import { semCamposDeOrigem } from "./preservar-origem";
import { suportaAnexos } from "./anexos";
import type {
  TransacaoEmpresaRow,
  TransacaoEmpresaInsert,
  TransacaoEmpresaUpdate,
  ClassificacaoFinanceiraRow,
  ContaBancariaEmpresaRow,
  FornecedorRow,
  StatusAramburu,
  TipoDespesa,
} from "@/types";

// Linha "enriquecida" trazida via select com joins.
export interface TransacaoEmpresaRich extends TransacaoEmpresaRow {
  conta_contabil?: { codigo: string; nome: string } | null;
  centro_custo?:   { codigo: string; nome: string } | null;
  conta_bancaria?: { id: string; nome: string; apelido: string | null } | null;
  /** Quantos anexos (0075) — só vem quando a migration está aplicada. */
  anexos_qtd?: number;
}

/** Filtro "Documentos" (anexos, 0075). */
export type FiltroDocumento = "com" | "sem" | "pago_sem_comprovante";

export interface ListarTransacoesFiltros {
  search?: string;                  // descrição/fornecedor/ref
  status?: StatusAramburu | StatusAramburu[]; // 1 status ou lista (multi-seleção)
  contaContabilCod?: string | string[];  // "2.7" — 1 conta ou lista (multi-seleção)
  centroCustoCod?: string | string[]; // "2.7.2" — string (1) ou lista (multi-seleção)
  contaBancariaId?: string | string[];   // 1 banco ou lista (multi-seleção)
  /** Tipo de despesa (fixa/variável/eventual/periódica) — RF 31-jul. */
  tipoDespesa?: string | string[];
  /**
   * Forma de pagamento — RF 31-jul. Serve principalmente ao controle da FATURA
   * DO CARTÃO: escolher a competência + "Cartão de Crédito" lista tudo que cai
   * na fatura do mês.
   */
  formaPgto?: string | string[];
  /**
   * Competência (mês de referência) em "YYYY-MM". Desde 17-ago aceita LISTA: o
   * seletor do header virou multi-seleção com checkbox em todas as telas.
   * Lista vazia = sem recorte (todas as competências).
   */
  mesReferencia?: string | string[];
  dataDe?: string;                  // vencimento (coluna data)
  dataAte?: string;
  emissaoDe?: string;               // emissão (coluna data_emissao) — UX 23-jul
  emissaoAte?: string;
  /** Filtro por valor (magnitude em R$, ignora o sinal) — UX 23-jul. */
  valorMin?: number;
  valorMax?: number;
  /** Recorte por ids explícitos (ex.: lançamentos TAGUEADOS — RF 24-jul). */
  ids?: string[];
  /**
   * Só lançamentos com valor NEGATIVO (17-ago). É o que separa a linha do
   * SICREDINVEST da do SICREDI num par de resgate: ambos têm status
   * "A resgatar", mas só o negativo é a saída do Invest — e é essa que ela
   * acompanha ("não é necessário do valor positivo > SICREDI, já que, ao marcar
   * o resgate no SICREDINVEST, o sistema atualiza automaticamente o status
   * correspondente no SICREDI, por estarem amarrados").
   */
  somenteNegativos?: boolean;
  /** Anexos (0075): com documento, sem documento, pago sem comprovante. */
  documento?: FiltroDocumento;
}

export interface ListarTransacoesResult {
  rows: TransacaoEmpresaRich[];
  total: number;
}

const TRANS_SELECT = `
  *,
  conta_contabil:classificacao_financeira!transacoes_empresa_conta_contabil_cod_fkey(codigo, nome),
  centro_custo:classificacao_financeira!transacoes_empresa_centro_custo_cod_fkey(codigo, nome),
  conta_bancaria:contas_bancarias_empresa!conta_bancaria_id(id, nome, apelido)
`;

// Aplica os filtros da tela a qualquer query builder de transacoes_empresa.
// Tipagem propositalmente frouxa (igual a aplicarEscopo em builders.ts): o filter
// builder do supabase-js encadeia os mesmos métodos retornando o mesmo tipo — a
// interface mínima abaixo basta e evita brigar com as colunas tipadas. Reusado na
// listagem paginada e na exportação para garantir EXATAMENTE o mesmo recorte.
interface QueryFiltravel {
  eq: (col: string, val: unknown) => QueryFiltravel;
  gt: (col: string, val: unknown) => QueryFiltravel;
  in: (col: string, vals: readonly unknown[]) => QueryFiltravel;
  gte: (col: string, val: unknown) => QueryFiltravel;
  lte: (col: string, val: unknown) => QueryFiltravel;
  lt:  (col: string, val: unknown) => QueryFiltravel;
  or: (filtros: string) => QueryFiltravel;
}

// eq quando é 1 valor, in quando é lista (vazia = sem filtro).
function eqOuIn(r: QueryFiltravel, col: string, v: string | string[] | undefined): QueryFiltravel {
  if (!v) return r;
  if (Array.isArray(v)) return v.length > 0 ? r.in(col, v) : r;
  return r.eq(col, v);
}

function aplicarFiltros<T>(query: T, filtros: ListarTransacoesFiltros): T {
  let r = query as unknown as QueryFiltravel;
  if (filtros.search) {
    const s = filtros.search.replace(/[%_,]/g, " ").trim();
    if (s) r = r.or(`descricao.ilike.%${s}%,fornecedor_nome.ilike.%${s}%,ref.ilike.%${s}%`);
  }
  r = eqOuIn(r, "status", filtros.status);
  r = eqOuIn(r, "centro_custo_cod", filtros.centroCustoCod);
  r = eqOuIn(r, "conta_contabil_cod", filtros.contaContabilCod);
  r = eqOuIn(r, "conta_bancaria_id", filtros.contaBancariaId);
  r = eqOuIn(r, "tipo_despesa", filtros.tipoDespesa);
  r = eqOuIn(r, "forma_pgto", filtros.formaPgto);
  r = eqOuIn(r, "mes_referencia", filtros.mesReferencia);
  if (filtros.somenteNegativos)  r = r.lt("valor", 0);
  if (filtros.dataDe)            r = r.gte("data", filtros.dataDe);
  if (filtros.dataAte)           r = r.lte("data", filtros.dataAte);
  if (filtros.emissaoDe)         r = r.gte("data_emissao", filtros.emissaoDe);
  if (filtros.emissaoAte)        r = r.lte("data_emissao", filtros.emissaoAte);
  // Anexos (0075): campos calculados anexos_qtd / tem_comprovante do PostgREST.
  if (filtros.documento === "com") r = r.gt("anexos_qtd", 0);
  else if (filtros.documento === "sem") r = r.eq("anexos_qtd", 0);
  else if (filtros.documento === "pago_sem_comprovante") r = r.eq("status", "pago").eq("tem_comprovante", false);
  if (filtros.ids) {
    // Lista vazia = recorte vazio (uuid sentinela evita `in ()` inválido).
    r = r.in("id", filtros.ids.length > 0 ? filtros.ids : ["00000000-0000-0000-0000-000000000000"]);
  }
  // Valor por MAGNITUDE (independe de entrada/saída): |valor| entre min e max.
  if (filtros.valorMin != null && filtros.valorMin > 0) {
    r = r.or(`valor.gte.${filtros.valorMin},valor.lte.${-filtros.valorMin}`);
  }
  if (filtros.valorMax != null && filtros.valorMax > 0) {
    r = r.gte("valor", -filtros.valorMax).lte("valor", filtros.valorMax);
  }
  return r as unknown as T;
}

export async function listarTransacoesEmpresa(
  filtros: ListarTransacoesFiltros = {},
  page = 1,
  pageSize = 25,
  sortDir: "asc" | "desc" = "asc",
  /** "registro" = mais recentes por criação (Últimos Lançamentos da Home, 20-out). */
  ordenarPor: "vencimento" | "registro" = "vencimento",
): Promise<ListarTransacoesResult> {
  const supabase = createClient();

  // Ordem por vencimento — default CRESCENTE (UX-03), invertível pelo clique
  // no cabeçalho "Vencimento" da tela. created_at desempata, e o id fecha: linhas
  // importadas juntas têm o mesmo created_at, e sem ele a paginação podia repetir
  // ou pular lançamento entre uma página e outra.
  const asc = sortDir === "asc";
  const [primeira, segunda] = ordenarPor === "registro" ? ["created_at", "data"] : ["data", "created_at"];
  // Clipe da tabela (0075): o campo calculado só existe depois da migration.
  const comAnexos = await suportaAnexos();
  let q = supabase
    .from("transacoes_empresa")
    .select((comAnexos ? `${TRANS_SELECT}, anexos_qtd` : TRANS_SELECT) as typeof TRANS_SELECT, { count: "exact" })
    .order(primeira, { ascending: asc })
    .order(segunda, { ascending: asc })
    .order("id", { ascending: asc });

  q = aplicarFiltros(q, filtros);

  const from = (page - 1) * pageSize;
  q = q.range(from, from + pageSize - 1);

  const { data, count, error } = await q;
  if (error) throw error;
  return { rows: (data ?? []) as unknown as TransacaoEmpresaRich[], total: count ?? 0 };
}

// ----------------------------------------------------------------------------
// Exportação (PDF / XLSX) — traz TODAS as linhas do recorte (não paginado).
// Precedência: seleção manual (ids) > filtros aplicados. Limitado a `cap`
// linhas por segurança/performance; `capped` sinaliza truncamento à UI.
// ----------------------------------------------------------------------------
export interface ExportTransacoesResult {
  rows: TransacaoEmpresaRich[];
  total: number;
  capped: boolean;
}

// ----------------------------------------------------------------------------
// Leitura paginada (13-dez-2026): o Supabase de produção devolve NO MÁXIMO 1.000
// linhas por resposta ("max rows"), mesmo pedindo range(0, 4999). Exportar,
// "selecionar todos do filtro", o resumo da capa e o card "Contas pagas" paravam
// calados em 1.000. Agora leem de 1.000 em 1.000 até o limite pedido.
// ----------------------------------------------------------------------------
const PAGINA_SUPABASE = 1000;

interface ConsultaPaginavel {
  range: (de: number, ate: number) => PromiseLike<{ data: unknown; error: unknown; count?: number | null }>;
}

async function lerPaginado<T>(montar: () => ConsultaPaginavel, cap: number): Promise<{ rows: T[]; count: number }> {
  const rows: T[] = [];
  let count = 0;
  for (let de = 0; de < cap; de += PAGINA_SUPABASE) {
    const ate = Math.min(de + PAGINA_SUPABASE, cap) - 1;
    const { data, error, count: c } = await montar().range(de, ate);
    if (error) throw error;
    if (de === 0) count = c ?? 0;
    const lote = (data ?? []) as T[];
    rows.push(...lote);
    if (lote.length < ate - de + 1) break;
  }
  return { rows, count: Math.max(count, rows.length) };
}

export async function listarTransacoesParaExport(
  opts: { filtros?: ListarTransacoesFiltros; transacaoIds?: string[]; cap?: number } = {},
): Promise<ExportTransacoesResult> {
  const supabase = createClient();
  const cap = opts.cap ?? 5000;

  if (opts.transacaoIds && opts.transacaoIds.length > 0) {
    // Seleção manual em LOTES (04-set): "Selecionar todos os registros do
    // filtro" pode juntar milhares de ids — numa URL só o gateway recusa.
    const ids = opts.transacaoIds.slice(0, cap);
    const partes = await emLotes(ids, async (lote) => {
      const { data, error } = await supabase
        .from("transacoes_empresa")
        .select(TRANS_SELECT)
        .in("id", lote);
      if (error) throw error;
      return (data ?? []) as TransacaoEmpresaRich[];
    });
    const rows = partes.flat().sort((a, b) =>
      a.data < b.data ? -1 : a.data > b.data ? 1
        : a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);
    return { rows, total: opts.transacaoIds.length, capped: opts.transacaoIds.length > ids.length };
  }
  const { rows, count } = await lerPaginado<TransacaoEmpresaRich>(() => aplicarFiltros(
    supabase
      .from("transacoes_empresa")
      .select(TRANS_SELECT, { count: "exact" })
      .order("data", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    opts.filtros ?? {},
  ), cap);
  return { rows, total: count, capped: count > rows.length };
}

// ----------------------------------------------------------------------------
// "Selecionar todos os registros do filtro" (04-set-2026) — só id + valor de
// TODAS as páginas do recorte atual, na mesma ordem da listagem. É o que
// alimenta a seleção (checkboxes) e a autossoma sem carregar as linhas ricas.
// ----------------------------------------------------------------------------
export interface IdsValoresResult {
  itens: { id: string; valor: number }[];
  total: number;
  capped: boolean;
}

export async function listarIdsValoresPorFiltro(
  filtros: ListarTransacoesFiltros,
  cap = 5000,
  sortDir: "asc" | "desc" = "asc",
): Promise<IdsValoresResult> {
  const supabase = createClient();
  const asc = sortDir === "asc";
  const { rows, count } = await lerPaginado<{ id: string; valor: number }>(() => aplicarFiltros(
    supabase
      .from("transacoes_empresa")
      .select("id, valor", { count: "exact" })
      .order("data", { ascending: asc })
      .order("created_at", { ascending: asc })
      .order("id", { ascending: asc }),
    filtros,
  ), cap);
  const itens = rows.map((r) => ({ id: r.id, valor: Number(r.valor) || 0 }));
  return { itens, total: count, capped: count > itens.length };
}

/**
 * Card "Contas pagas" (docx 11.12, item 1.8): quantidade e soma das saídas Pago
 * nas competências (vazio = todas). Conta no banco (fn_contas_pagas_resumo,
 * 0074); antes da migration, lê as linhas paginadas.
 */
export async function resumirContasPagas(meses: string[]): Promise<{ qtd: number; total: number }> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc(
    "fn_contas_pagas_resumo" as never,
    { p_meses: meses.length ? meses : null } as never,
  );
  if (!error) {
    const linha = ((data ?? []) as { qtd: number | string; total: number | string }[])[0];
    return { qtd: Number(linha?.qtd ?? 0), total: Number(linha?.total ?? 0) };
  }
  const r = await listarIdsValoresPorFiltro(
    { status: ["pago"], somenteNegativos: true, mesReferencia: meses.length ? meses : undefined },
    50000,
  );
  return { qtd: r.total, total: r.itens.reduce((s, i) => s + i.valor, 0) };
}

/**
 * Status atual de cada id — snapshot do "Desfazer" das ações em massa quando
 * a seleção passa da página carregada (04-set). Em lotes.
 */
export async function obterStatusPorIds(ids: string[]): Promise<Array<{ id: string; status: string }>> {
  if (ids.length === 0) return [];
  const supabase = createClient();
  const partes = await emLotes(ids, async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .select("id, status")
      .in("id", lote);
    if (error) throw error;
    return (data ?? []) as Array<{ id: string; status: string }>;
  });
  return partes.flat();
}

// ----------------------------------------------------------------------------
// Resumo do escopo (RF-FIN-09) — alimenta o modal de revisão antes de gerar
// o relatório. Precedência: seleção manual (ids) > filtros aplicados.
// ----------------------------------------------------------------------------
/**
 * Uma linha do recorte, só com o que o modal "Gerar relatório" precisa para
 * recalcular quantidade e total ao desmarcar (29-out). Sem banco/centro = "".
 */
export interface ResumoEscopoLinha {
  valor: number;
  /** Competência "YYYY-MM" — capa pelo recorte marcado (13-dez) escolhe o mês por aqui. */
  mes: string;
  status: StatusAramburu;
  conta: string;
  centro: string;
  tipo: TipoDespesa;
}

export interface ResumoEscopo {
  count: number;                         // total de lançamentos no recorte
  soma: number;                          // soma líquida dos valores (com sinal)
  contas: { id: string; nome: string }[];
  centros: { cod: string; nome: string }[];
  statuses: StatusAramburu[];
  capped: boolean;                       // true se o recorte excedeu o limite de amostragem
  linhas: ResumoEscopoLinha[];           // as linhas lidas (até o limite de amostragem)
}

const RESUMO_CAP = 10000;

export async function resumirEscopoTransacoes(
  scope: { filtros?: ListarTransacoesFiltros; transacaoIds?: string[] },
): Promise<ResumoEscopo> {
  const supabase = createClient();
  // Consulta nova a cada página: o builder do supabase-js acumula filtros.
  const montarBase = () => supabase
    .from("transacoes_empresa")
    .select(
      `id, valor, status, mes_referencia, conta_bancaria_id, centro_custo_cod, tipo_despesa,
       centro_custo:classificacao_financeira!transacoes_empresa_centro_custo_cod_fkey(codigo, nome),
       conta_bancaria:contas_bancarias_empresa!conta_bancaria_id(id, nome, apelido)`,
      { count: "exact" },
    );

  type Row = {
    id: string;
    valor: number;
    status: StatusAramburu;
    mes_referencia: string | null;
    conta_bancaria_id: string | null;
    centro_custo_cod: string | null;
    tipo_despesa: TipoDespesa;
    centro_custo: { codigo: string; nome: string } | null;
    conta_bancaria: { id: string; nome: string; apelido: string | null } | null;
  };
  let rows: Row[];
  let count: number | null;

  if (scope.transacaoIds && scope.transacaoIds.length) {
    // Em lotes (04-set): a seleção pode ser "todos os registros do filtro".
    const ids = scope.transacaoIds.slice(0, RESUMO_CAP);
    const partes = await emLotes(ids, async (lote) => {
      const { data, error } = await supabase
        .from("transacoes_empresa")
        .select(
          `id, valor, status, mes_referencia, conta_bancaria_id, centro_custo_cod, tipo_despesa,
           centro_custo:classificacao_financeira!transacoes_empresa_centro_custo_cod_fkey(codigo, nome),
           conta_bancaria:contas_bancarias_empresa!conta_bancaria_id(id, nome, apelido)`,
        )
        .in("id", lote);
      if (error) throw error;
      return (data ?? []) as unknown as Row[];
    });
    rows = partes.flat();
    count = scope.transacaoIds.length;
  } else {
    // Mesmo recorte da listagem/exportação (inclui os filtros novos de 23-jul),
    // lido de 1.000 em 1.000 (limite do Supabase por resposta).
    const lido = await lerPaginado<Row>(
      () => aplicarFiltros(montarBase().order("id", { ascending: true }), scope.filtros ?? {}),
      RESUMO_CAP,
    );
    rows = lido.rows;
    count = lido.count;
  }

  let soma = 0;
  const contas = new Map<string, string>();
  const centros = new Map<string, string>();
  const statuses = new Set<StatusAramburu>();
  for (const r of rows) {
    soma += Number(r.valor);
    if (r.conta_bancaria) contas.set(r.conta_bancaria.id, r.conta_bancaria.apelido ?? r.conta_bancaria.nome);
    if (r.centro_custo) centros.set(r.centro_custo.codigo, r.centro_custo.nome);
    statuses.add(r.status);
  }

  return {
    count: count ?? rows.length,
    soma,
    contas: Array.from(contas, ([id, nome]) => ({ id, nome })),
    centros: Array.from(centros, ([cod, nome]) => ({ cod, nome })),
    statuses: Array.from(statuses),
    capped: (count ?? 0) > rows.length,
    linhas: rows.map((r) => ({
      valor: Number(r.valor) || 0,
      mes: r.mes_referencia ?? "",
      status: r.status,
      conta: r.conta_bancaria_id ?? "",
      centro: r.centro_custo_cod ?? "",
      tipo: r.tipo_despesa,
    })),
  };
}

// ----------------------------------------------------------------------------
// Indicadores de vencimento (cards do topo da tela Financeiro — ajuste 24-jul)
// Substituem os antigos KPIs "da página": mostram a foto GLOBAL do que está em
// aberto — atrasado, vencendo hoje e o que sai/entra até o fim do mês corrente.
// ----------------------------------------------------------------------------

/**
 * As DUAS famílias do que está em aberto (ajuste 17-ago-2026) — é a legenda de
 * cores da planilha virando dois cards separados, no lugar do antigo "A pagar
 * até 31/08" que misturava as duas:
 *
 *   🔴 PROGRAMAÇÃO BANCÁRIA — já foi ao banco, não muda mais.
 *   🟡 PROVISIONADO         — ainda é programação, pode mudar.
 *
 * Nas palavras dela (14-ago): "as linhas em amarelo representam as programações,
 * enquanto as linhas em vermelho correspondem aos lançamentos efetivamente
 * realizados no banco".
 */
export const STATUS_PROGRAMACAO_BANCARIA: StatusAramburu[] = [
  "a_pagar", "a_repassar", "a_aplicar", "a_resgatar",
];
export const STATUS_PROVISIONADO: StatusAramburu[] = [
  "provisionado", "aplicacao", "resgate", "provisionado_dv", "provisionado_dl",
];

/**
 * Saídas em aberto — recorte histórico da v_kpi_mensal, mantido porque o
 * "Contas em atraso" e os filtros salvos ainda apontam para ele.
 */
export const STATUS_SAIDA_PENDENTE: StatusAramburu[] = [
  "a_pagar", "a_repassar", "a_aplicar", "provisionado", "provisionado_dl", "provisionado_dv",
];
/**
 * Entradas em aberto. "A resgatar" saiu daqui em 17-ago: no card A RECEBER ele
 * inflava o número com o lado positivo do par de resgate ("deixar apenas os
 * valores de A RECEBER"). O resgate continua visível — pelo lado NEGATIVO
 * (SICREDINVEST), nos cards Vencem hoje e Programação bancária.
 */
export const STATUS_ENTRADA_PENDENTE: StatusAramburu[] = ["a_receber"];

/** Tudo que está em aberto, das duas famílias — base do "Contas em atraso". */
const STATUS_EM_ABERTO: StatusAramburu[] = [
  ...STATUS_PROGRAMACAO_BANCARIA, ...STATUS_PROVISIONADO,
];

export interface IndicadorVencimento {
  qtd: number;
  total: number; // magnitude em R$ (sempre positiva)
}

export interface IndicadoresVencimentos {
  hoje: string;                             // YYYY-MM-DD no fuso LOCAL
  fimDoMes: string;                         // último dia do mês corrente
  emAtraso: IndicadorVencimento;            // saídas em aberto (as duas famílias) com vencimento < hoje
  vencemHoje: IndicadorVencimento;          // saídas em aberto vencendo hoje (inclui A resgatar do Invest)
  programacaoBancariaAteFimDoMes: IndicadorVencimento; // 🔴 de hoje até o fim do mês
  provisionadoAteFimDoMes: IndicadorVencimento;        // 🟡 de hoje até o fim do mês
  aReceberAteFimDoMes: IndicadorVencimento; // entradas em aberto até o fim do mês (inclui atrasadas)
}

/** Data em ISO no fuso LOCAL — toISOString() usa UTC e "vira o dia" mais cedo no Brasil. */
function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const INDICADORES_CAP = 10000;

export async function getIndicadoresVencimentos(): Promise<IndicadoresVencimentos> {
  const agora = new Date();
  const hoje = isoLocal(agora);
  const fimDoMes = isoLocal(new Date(agora.getFullYear(), agora.getMonth() + 1, 0));

  const supabase = createClient();
  const { data, error } = await supabase
    .from("transacoes_empresa")
    .select("data, valor, status")
    .in("status", [...STATUS_EM_ABERTO, ...STATUS_ENTRADA_PENDENTE])
    .lte("data", fimDoMes)
    .range(0, INDICADORES_CAP - 1);
  if (error) throw error;

  const zero = (): IndicadorVencimento => ({ qtd: 0, total: 0 });
  const r: IndicadoresVencimentos = {
    hoje,
    fimDoMes,
    emAtraso: zero(),
    vencemHoje: zero(),
    programacaoBancariaAteFimDoMes: zero(),
    provisionadoAteFimDoMes: zero(),
    aReceberAteFimDoMes: zero(),
  };
  const soma = (ind: IndicadorVencimento, valor: number) => {
    ind.qtd += 1;
    ind.total += Math.abs(valor);
  };

  const rows = (data ?? []) as { data: string; valor: number; status: StatusAramburu }[];
  for (const t of rows) {
    const valor = Number(t.valor);

    if (STATUS_ENTRADA_PENDENTE.includes(t.status)) {
      // Entradas atrasadas não têm card próprio — entram aqui para não sumirem.
      soma(r.aReceberAteFimDoMes, valor);
      continue;
    }

    // Só o lado NEGATIVO conta. Um resgate é um PAR de linhas do mesmo valor
    // (+ na corrente Sicredi, − no Sicredi Invest); somar as duas dobraria o
    // número e ainda faria um resgate "aumentar" o que há a pagar no mês.
    if (valor >= 0) continue;

    if (t.data < hoje) {
      soma(r.emAtraso, valor);
      continue;
    }

    if (STATUS_PROGRAMACAO_BANCARIA.includes(t.status)) {
      soma(r.programacaoBancariaAteFimDoMes, valor);
    } else {
      soma(r.provisionadoAteFimDoMes, valor);
    }
    if (t.data === hoje) soma(r.vencemHoje, valor);
  }
  return r;
}

// ----------------------------------------------------------------------------
// Despesas Variáveis (DV) — RF 31-jul-2026
// ----------------------------------------------------------------------------
// Espelha a fórmula que a Adriane usava na planilha:
//
//   =-1*( SOMASES(valor; mês; "Agosto"; tipo; "Despesas Variáveis"; status; "A pagar")
//       + SOMASES(... ; status; "Pago")
//       + SOMASES(... ; status; "Provisionado") ) - 20000
//
// Dois pontos que a fórmula deixa explícitos e valem ouro aqui:
//
//   1. O status "Provisionado DV" NÃO entra na soma. Aquela linha consolidada
//      que ela deixa lançada no financeiro É o próprio saldo (utilizado + linha
//      DV = 20.000). Somá-la junto zeraria o indicador todo mês.
//   2. O sinal: os lançamentos são negativos; o -1 traz o "utilizado" positivo.
//
// Conferência contra a planilha dela: fev/2026 → utilizado 11.916,92 e saldo
// 8.083,08 — exatamente o que aparece no print do Excel.
//
// 17-ago-2026: "somar/creditar a DV quando existir um lançamento positivo".
// O caso é a devolução — NF 1886 paga por engano (−1.750), NF cancelada e a
// diferença de +190 estornada com Tipo de Despesa "Despesas Variáveis" e status
// "Recebido". Sem os status de ENTRADA na lista, esses 190 ficavam de fora e o
// mês seguia consumindo um limite que já tinha voltado. Como a soma é feita com
// o SINAL do lançamento (-valor), o positivo credita sozinho.
const DV_STATUS_UTILIZADO: StatusAramburu[] = [
  "a_pagar", "pago", "provisionado",
  "recebido", "a_receber",
];

/** Limite mensal de DV (app_config). Default 20k = o valor que ela usa hoje. */
export const DV_LIMITE_PADRAO = 20000;

export interface DespesaVariavelMes {
  mes: string;            // "YYYY-MM"
  utilizado: number;      // positivo
  saldo: number;          // limite − utilizado (negativo = estourou)
  saldoAcumulado: number; // soma corrida dos saldos do ano
}

export interface ResumoDespesaVariavel {
  limiteMensal: number;
  meses: DespesaVariavelMes[];
  totalUtilizado: number;
  saldoAno: number;
}

export async function obterLimiteDespesaVariavel(): Promise<number> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("app_config").select("valor").eq("chave", "limite_despesa_variavel_mensal").maybeSingle();
  if (error) return DV_LIMITE_PADRAO;   // chave ainda não criada → default
  const n = Number((data as { valor: string } | null)?.valor);
  return Number.isFinite(n) && n > 0 ? n : DV_LIMITE_PADRAO;
}

/**
 * Histórico mensal de Despesas Variáveis de um ano — alimenta o card do
 * Financeiro e o modal "Despesas Variáveis / Histórico mensal".
 */
export async function obterResumoDespesaVariavel(ano: string): Promise<ResumoDespesaVariavel> {
  const supabase = createClient();
  const [limiteMensal, res] = await Promise.all([
    obterLimiteDespesaVariavel(),
    supabase
      .from("transacoes_empresa")
      .select("mes_referencia, valor")
      .eq("tipo_despesa", "variavel")
      .in("status", DV_STATUS_UTILIZADO)
      .gte("data", `${ano}-01-01`)
      .lte("data", `${ano}-12-31`)
      .range(0, 9999),
  ]);
  if (res.error) throw res.error;

  const porMes = new Map<string, number>();
  for (const r of (res.data ?? []) as { mes_referencia: string; valor: number }[]) {
    porMes.set(r.mes_referencia, (porMes.get(r.mes_referencia) ?? 0) - Number(r.valor));
  }

  // Os 12 meses sempre aparecem: o histórico é uma leitura do ano inteiro, e
  // um mês sem lançamento tem saldo cheio (é informação, não ausência dela).
  const meses: DespesaVariavelMes[] = [];
  let acumulado = 0;
  let totalUtilizado = 0;
  for (let m = 1; m <= 12; m++) {
    const chave = `${ano}-${String(m).padStart(2, "0")}`;
    const utilizado = porMes.get(chave) ?? 0;
    const saldo = limiteMensal - utilizado;
    acumulado += saldo;
    totalUtilizado += utilizado;
    meses.push({ mes: chave, utilizado, saldo, saldoAcumulado: acumulado });
  }
  return { limiteMensal, meses, totalUtilizado, saldoAno: acumulado };
}

/**
 * Cria (ou readota) a linha "Provisionado DV" automática de um mês — migration
 * 0054. A partir daí o banco a mantém igual ao SALDO do teto: cada despesa
 * variável nova debita sozinha, e um lançamento positivo credita de volta.
 *
 * É a resposta ao "quando eu lançar esse valor de 20k com o status PROVISIONADO
 * DV, o sistema entende que esse é o limite disponível e vai debitando
 * automático?" — passa a entender, a partir do clique neste botão.
 */
/**
 * Retorna o id da linha, ou `null` quando o mês JÁ PASSOU do teto — nesse caso
 * não há saldo a programar e a linha não fica no Financeiro (0055: "neste caso
 * ele deveria sumir, pois excedeu os 20 mil mensal").
 */
export async function gerarLinhaSaldoDv(mes: string): Promise<string | null> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("fn_dv_gerar_linha" as never, { p_mes: mes } as never);
  if (error) throw error;
  return (data as unknown as string | null) ?? null;
}

/**
 * Meses (YYYY-MM) com lançamento na empresa, do menor ao maior, incluindo o mês
 * corrente — alimenta o seletor de Competência do header (ajuste 28-jul).
 * Mesma abordagem O(1) do listarMesesDetalhado da Distribuição.
 */
export async function listarMesesFinanceiro(): Promise<string[]> {
  const supabase = createClient();
  const [minRes, maxRes] = await Promise.all([
    supabase.from("transacoes_empresa").select("data").order("data", { ascending: true }).limit(1).maybeSingle(),
    supabase.from("transacoes_empresa").select("data").order("data", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (minRes.error) throw minRes.error;
  if (maxRes.error) throw maxRes.error;
  const min = (minRes.data?.data as string | undefined)?.slice(0, 7);
  const max = (maxRes.data?.data as string | undefined)?.slice(0, 7);
  const hoje = new Date();
  const mesCorrente = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
  if (!min || !max) return [mesCorrente];

  const inicio = min < mesCorrente ? min : mesCorrente;
  const fim = max > mesCorrente ? max : mesCorrente;
  const meses: string[] = [];
  let [y, m] = inicio.split("-").map(Number);
  const [yf, mf] = fim.split("-").map(Number);
  let guard = 0;
  while ((y < yf || (y === yf && m <= mf)) && guard++ < 600) {
    meses.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) { m = 1; y++; }
  }
  return meses;
}

/**
 * Erro lançado quando uma operação atinge 0 linhas — geralmente RLS bloqueando
 * (usuário sem permissão) ou registro inexistente.
 */
class PermissionOrNotFoundError extends Error {
  constructor(operacao: string) {
    super(
      `Operação não realizada (${operacao}). ` +
      `Provavelmente sua conta não tem permissão (precisa ser admin ou editor). ` +
      `Verifique sua role em public.users no Supabase.`
    );
    this.name = "PermissionOrNotFoundError";
  }
}

export async function criarTransacaoEmpresa(payload: TransacaoEmpresaInsert): Promise<TransacaoEmpresaRow> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("transacoes_empresa")
    .insert(payload)
    .select()
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new PermissionOrNotFoundError("criar lançamento");
  return data as TransacaoEmpresaRow;
}

export async function atualizarTransacaoEmpresa(
  id: string,
  payload: TransacaoEmpresaUpdate,
): Promise<TransacaoEmpresaRow> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("transacoes_empresa")
    // A edição nunca toca em origem_planilha (ver preservar-origem.ts): apagar a
    // etiqueta transformava linhas automáticas (DL, repasse, resgate do Invest)
    // em "manuais" e travava os triggers que as mantêm.
    .update(semCamposDeOrigem(payload))
    .eq("id", id)
    .select()
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new PermissionOrNotFoundError("atualizar lançamento");
  return data as TransacaoEmpresaRow;
}

/**
 * Cria vários lançamentos de uma vez (parcelas geradas no cadastro — 23-jul).
 * Um único INSERT: ou grava tudo, ou nada (inclusive se o trigger de resgate
 * do Sicredi bloquear por saldo insuficiente no Invest).
 */
export async function criarTransacoesEmpresaLote(payloads: TransacaoEmpresaInsert[]): Promise<TransacaoEmpresaRow[]> {
  if (payloads.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("transacoes_empresa")
    .insert(payloads)
    .select();
  if (error) throw error;
  if (!data || data.length === 0) throw new PermissionOrNotFoundError("criar lançamentos");
  return data as TransacaoEmpresaRow[];
}

/**
 * Muda o status de vários lançamentos de uma vez (seleção múltipla — 23-jul).
 * UPDATE único: atômico (se um lançamento do Sicredi estourar o saldo do
 * Invest, nada muda).
 */
export async function atualizarStatusEmMassa(ids: string[], status: StatusAramburu): Promise<number> {
  if (ids.length === 0) return 0;
  const supabase = createClient();
  // Em lotes de 150 ids (04-set): a seleção pode ser "todos os registros do
  // filtro". Cada lote continua sendo um UPDATE único (atômico dentro dele).
  const partes = await emLotes(ids, async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .update({ status })
      .in("id", lote)
      .select("id");
    if (error) throw error;
    return data?.length ?? 0;
  });
  const n = partes.reduce((s, x) => s + x, 0);
  if (n === 0) throw new PermissionOrNotFoundError("atualizar status em massa");
  return n;
}

// ----------------------------------------------------------------------------
// Origem do recurso (0068) — de onde vem o dinheiro de uma saída da corrente
// Sicredi. No formulário e em massa o valor é: "" = conta padrão dos resgates
// (gera o resgate automático), "saldo" = pago pelo saldo da própria conta
// (dispensa_resgate, 0049), o id de uma conta de investimento (gera o par naquela
// conta, 0070 — avulso do dia pelo Fundo Empresarial) ou "coberto:<id>" (já coberto
// por resgate lançado à parte — o global do 1º dia útil —, não gera nada).
// ----------------------------------------------------------------------------
export const ORIGEM_SALDO_DA_CONTA = "saldo";
export const PREFIXO_ORIGEM_COBERTA = "coberto:";

export function camposDaOrigem(origem: string): { resgate_origem_id: string | null; dispensa_resgate: boolean } {
  if (origem === ORIGEM_SALDO_DA_CONTA) return { resgate_origem_id: null, dispensa_resgate: true };
  if (origem.startsWith(PREFIXO_ORIGEM_COBERTA)) {
    return { resgate_origem_id: origem.slice(PREFIXO_ORIGEM_COBERTA.length), dispensa_resgate: true };
  }
  return { resgate_origem_id: origem || null, dispensa_resgate: false };
}

export function origemDosCampos(r: { resgate_origem_id?: string | null; dispensa_resgate?: boolean | null }): string {
  if (r.dispensa_resgate) {
    return r.resgate_origem_id ? PREFIXO_ORIGEM_COBERTA + r.resgate_origem_id : ORIGEM_SALDO_DA_CONTA;
  }
  return r.resgate_origem_id ?? "";
}

let suportaOrigemCache: Promise<boolean> | null = null;

/**
 * A coluna resgate_origem_id existe (migration 0068 aplicada)? Testa uma vez
 * por carga da página: antes da 0068 a tela segue com o checkbox antigo e não
 * manda a coluna nova (o banco recusaria o lançamento inteiro).
 */
export function suportaOrigemRecurso(): Promise<boolean> {
  suportaOrigemCache ??= (async () => {
    const { error } = await createClient().from("transacoes_empresa").select("resgate_origem_id").limit(1);
    return !error;
  })();
  return suportaOrigemCache;
}

let suportaAplicacaoCache: Promise<boolean> | null = null;

/** A coluna aplicacao_destino_id existe (migration 0069 aplicada)? */
export function suportaAplicacaoAutomatica(): Promise<boolean> {
  suportaAplicacaoCache ??= (async () => {
    const { error } = await createClient().from("transacoes_empresa").select("aplicacao_destino_id").limit(1);
    return !error;
  })();
  return suportaAplicacaoCache;
}

export interface OrigemAnterior {
  id: string;
  resgate_origem_id: string | null;
  dispensa_resgate: boolean;
}

/** Origem atual de cada id — snapshot do "Desfazer" da origem em massa. */
export async function obterOrigensPorIds(ids: string[]): Promise<OrigemAnterior[]> {
  if (ids.length === 0) return [];
  const supabase = createClient();
  const partes = await emLotes(ids, async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .select("id, resgate_origem_id, dispensa_resgate")
      .in("id", lote);
    if (error) throw error;
    return (data ?? []) as OrigemAnterior[];
  });
  return partes.flat();
}

/**
 * Aplica a origem do recurso nos selecionados. Só mexe no que ela afeta: saída
 * da conta corrente informada, fora do cartão (a fatura tem regra própria).
 * Devolve quantos lançamentos mudaram — o resto da seleção fica como estava.
 */
export async function aplicarOrigemRecursoEmMassa(
  ids: string[],
  origem: string,
  contaCorrenteId: string,
): Promise<number> {
  if (ids.length === 0) return 0;
  const supabase = createClient();
  const campos = camposDaOrigem(origem);
  const partes = await emLotes(ids, async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .update(campos)
      .in("id", lote)
      .eq("conta_bancaria_id", contaCorrenteId)
      .lt("valor", 0)
      .neq("forma_pgto", "cartao_credito")
      .select("id");
    if (error) throw error;
    return data?.length ?? 0;
  });
  return partes.reduce((s, x) => s + x, 0);
}

/** Desfaz a origem em massa: volta cada lançamento à origem que tinha. */
export async function restaurarOrigens(anteriores: OrigemAnterior[]): Promise<void> {
  const supabase = createClient();
  // Agrupa por valor anterior: poucas atualizações, mesmo com milhares de ids.
  const grupos = new Map<string, OrigemAnterior[]>();
  for (const a of anteriores) {
    const k = `${a.resgate_origem_id ?? ""}|${a.dispensa_resgate}`;
    grupos.set(k, [...(grupos.get(k) ?? []), a]);
  }
  for (const lista of grupos.values()) {
    const { resgate_origem_id, dispensa_resgate } = lista[0];
    await emLotes(lista.map((a) => a.id), async (lote) => {
      const { error } = await supabase
        .from("transacoes_empresa")
        .update({ resgate_origem_id, dispensa_resgate })
        .in("id", lote);
      if (error) throw error;
      return 0;
    });
  }
}

// ----------------------------------------------------------------------------
// Banco / vencimento em massa (Adri, 30-out) — "Alterar…" da barra dos
// selecionados. Linhas que o sistema mantém sozinho (resgates e espelhos, DV,
// DL, vendas) ficam de fora: a automação que as criou reescreveria o banco ou a
// data, e trocar o banco de um espelho quebraria o par. Exceção (24-nov): o
// BANCO da linha de saldo DV — ver automaticaBloqueiaCampo.
// ----------------------------------------------------------------------------
const PREFIXOS_AUTOMATICOS = ["auto:", "dv_auto", "dl_auto", "dl_repasse", "venda_auto", "venda_taxa_auto"];

export function ehLinhaAutomatica(origem: string | null | undefined): boolean {
  return !!origem && PREFIXOS_AUTOMATICOS.some((p) => origem.startsWith(p));
}

/** Nome da automação dona da linha, para o aviso dizer o que ficou de fora. */
function tipoDaAutomatica(origem: string): string {
  if (origem.startsWith("dv_auto")) return "saldo DV";
  if (origem.startsWith("dl_")) return "DL";
  if (origem.startsWith("venda_")) return "venda";
  return "resgate";
}

/** ref = Referência (NF / recibo) — Adri, 21-dez, para fechar o espelhamento. */
export type CampoEmMassa = "conta_bancaria_id" | "data" | "ref";

/**
 * A linha de saldo DV pode trocar de BANCO em lote: fn_dv_sync_linha só
 * reescreve valor e observação (0054/0055), e a edição individual já permitia.
 * O vencimento continua fora: a etiqueta dv_auto:<mês> amarra a linha ao mês.
 */
function automaticaBloqueiaCampo(origem: string | null | undefined, campo: CampoEmMassa): boolean {
  if (!ehLinhaAutomatica(origem)) return false;
  if (campo === "conta_bancaria_id" && origem!.startsWith("dv_auto")) return false;
  return true;
}

export interface CampoAnterior {
  id: string;
  valor: string | null;
}

export interface ResultadoCampoEmMassa {
  alterados: number;
  /** Selecionados que o sistema mantém sozinho — ficaram como estavam. */
  automaticos: number;
  /** Quais automações eram essas ("resgate", "DL", "venda", "saldo DV"). */
  tiposAutomaticos: string[];
  /** Editáveis que já tinham o valor pedido. */
  jaIguais: number;
  /** Valor de cada alterado ANTES — o que o "Desfazer" restaura. */
  anteriores: CampoAnterior[];
}

/** Aplica o mesmo banco ou o mesmo vencimento em todos os selecionados editáveis. */
export async function aplicarCampoEmMassa(
  ids: string[],
  campo: CampoEmMassa,
  valor: string,
): Promise<ResultadoCampoEmMassa> {
  if (ids.length === 0) return { alterados: 0, automaticos: 0, tiposAutomaticos: [], jaIguais: 0, anteriores: [] };
  const supabase = createClient();
  const atuais = (await emLotes(ids, async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .select(`id, origem_planilha, ${campo}`)
      .in("id", lote);
    if (error) throw error;
    return (data ?? []) as unknown as Array<Record<string, string | null>>;
  })).flat();

  const editaveis = atuais.filter((r) => !automaticaBloqueiaCampo(r.origem_planilha, campo));
  const tiposAutomaticos = Array.from(new Set(
    atuais
      .filter((r) => automaticaBloqueiaCampo(r.origem_planilha, campo))
      .map((r) => tipoDaAutomatica(r.origem_planilha as string)),
  ));
  const mudam = editaveis.filter((r) => r[campo] !== valor);
  const anteriores = mudam.map((r) => ({ id: r.id as string, valor: r[campo] }));

  const partes = await emLotes(mudam.map((r) => r.id as string), async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .update({ [campo]: valor } as never)
      .in("id", lote)
      .select("id");
    if (error) throw error;
    return data?.length ?? 0;
  });
  return {
    alterados: partes.reduce((s, x) => s + x, 0),
    automaticos: atuais.length - editaveis.length,
    tiposAutomaticos,
    jaIguais: editaveis.length - mudam.length,
    anteriores,
  };
}

/** Desfaz o banco/vencimento em massa: cada lançamento volta ao valor que tinha. */
export async function restaurarCampoEmMassa(campo: CampoEmMassa, anteriores: CampoAnterior[]): Promise<void> {
  const supabase = createClient();
  const grupos = new Map<string | null, string[]>();
  for (const a of anteriores) grupos.set(a.valor, [...(grupos.get(a.valor) ?? []), a.id]);
  for (const [valor, lista] of grupos) {
    await emLotes(lista, async (lote) => {
      const { error } = await supabase
        .from("transacoes_empresa")
        .update({ [campo]: valor } as never)
        .in("id", lote);
      if (error) throw error;
      return 0;
    });
  }
}

// ----------------------------------------------------------------------------
// Mesmo VALOR em todos os selecionados (Adri, 21-dez — ajuda depois do "Espelhar
// ano"). O sinal de cada um fica: saída continua saída, entrada continua
// entrada. Linhas das automações ficam de fora, como no banco e no vencimento.
// ----------------------------------------------------------------------------
export interface ValorAnterior { id: string; valor: number }

export interface ResultadoValorEmMassa {
  alterados: number;
  automaticos: number;
  tiposAutomaticos: string[];
  jaIguais: number;
  /** Valor de cada alterado ANTES — o que o "Desfazer" restaura. */
  anteriores: ValorAnterior[];
}

/** Grava cada grupo de mesmo valor de uma vez; se um grupo falha, desfaz os anteriores. */
async function gravarValores(supabase: ReturnType<typeof createClient>, grupos: Map<number, string[]>): Promise<number> {
  const feitos: { ids: string[] }[] = [];
  let total = 0;
  try {
    for (const [valor, ids] of grupos) {
      const partes = await emLotes(ids, async (lote) => {
        const { data, error } = await supabase
          .from("transacoes_empresa")
          .update({ valor })
          .in("id", lote)
          .select("id");
        if (error) throw error;
        return data?.length ?? 0;
      });
      feitos.push({ ids });
      total += partes.reduce((s, x) => s + x, 0);
    }
  } catch (e) {
    if (feitos.length > 0) (e as { feitos?: typeof feitos }).feitos = feitos;
    throw e;
  }
  return total;
}

export async function aplicarValorEmMassa(ids: string[], valorAbs: number): Promise<ResultadoValorEmMassa> {
  const vazio = { alterados: 0, automaticos: 0, tiposAutomaticos: [], jaIguais: 0, anteriores: [] };
  if (ids.length === 0 || !(valorAbs > 0)) return vazio;
  const supabase = createClient();
  const atuais = (await emLotes(ids, async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .select("id, valor, conta_contabil_cod, origem_planilha")
      .in("id", lote);
    if (error) throw error;
    return (data ?? []) as { id: string; valor: number; conta_contabil_cod: string; origem_planilha: string | null }[];
  })).flat();

  const editaveis = atuais.filter((r) => !ehLinhaAutomatica(r.origem_planilha));
  const tiposAutomaticos = Array.from(new Set(
    atuais.filter((r) => ehLinhaAutomatica(r.origem_planilha)).map((r) => tipoDaAutomatica(r.origem_planilha as string)),
  ));
  // Sinal do próprio lançamento; valor zerado segue o grupo da conta (2 = saída).
  const novoDe = (r: { valor: number; conta_contabil_cod: string }) => {
    const v = Number(r.valor);
    const saida = v < 0 || (v === 0 && String(r.conta_contabil_cod).startsWith("2"));
    return Math.round((saida ? -valorAbs : valorAbs) * 100) / 100;
  };
  const mudam = editaveis.filter((r) => Number(r.valor) !== novoDe(r));
  const anteriores = mudam.map((r) => ({ id: r.id, valor: Number(r.valor) }));

  const grupos = new Map<number, string[]>();
  for (const r of mudam) grupos.set(novoDe(r), [...(grupos.get(novoDe(r)) ?? []), r.id]);
  let alterados: number;
  try {
    alterados = await gravarValores(supabase, grupos);
  } catch (e) {
    // Um grupo gravou e o outro não: volta o que já tinha mudado (nada fica pela metade).
    if ((e as { feitos?: unknown[] }).feitos) {
      const gravados = new Set(((e as { feitos: { ids: string[] }[] }).feitos).flatMap((f) => f.ids));
      await restaurarValoresEmMassa(anteriores.filter((a) => gravados.has(a.id))).catch(() => undefined);
    }
    throw e;
  }
  return {
    alterados,
    automaticos: atuais.length - editaveis.length,
    tiposAutomaticos,
    jaIguais: editaveis.length - mudam.length,
    anteriores,
  };
}

/** Desfaz o valor em massa: cada lançamento volta ao valor que tinha. */
export async function restaurarValoresEmMassa(anteriores: ValorAnterior[]): Promise<void> {
  if (anteriores.length === 0) return;
  const grupos = new Map<number, string[]>();
  for (const a of anteriores) grupos.set(a.valor, [...(grupos.get(a.valor) ?? []), a.id]);
  await gravarValores(createClient(), grupos);
}

// ----------------------------------------------------------------------------
// Trocar texto na descrição em lote (docx 11.12, item 2.1 — depois do "Espelhar
// ano"). O banco faz a troca (fn_substituir_descricao, 0074) e ignora as linhas
// das automações. Antes, guarda a descrição de cada um para o "Desfazer".
// ----------------------------------------------------------------------------
export interface DescricaoAnterior { id: string; descricao: string }

export async function substituirDescricaoEmMassa(
  ids: string[], de: string, para: string,
): Promise<{ alterados: number; anteriores: DescricaoAnterior[] }> {
  if (ids.length === 0 || !de) return { alterados: 0, anteriores: [] };
  const supabase = createClient();
  const partes = await emLotes(ids, async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .select("id, descricao, origem_planilha")
      .in("id", lote);
    if (error) throw error;
    return (data ?? []) as { id: string; descricao: string; origem_planilha: string | null }[];
  });
  const anteriores = partes.flat()
    .filter((r) => (r.descricao ?? "").includes(de) && !ehLinhaAutomatica(r.origem_planilha))
    .map((r) => ({ id: r.id, descricao: r.descricao }));
  if (anteriores.length === 0) return { alterados: 0, anteriores };

  const { data, error } = await supabase.rpc(
    "fn_substituir_descricao" as never,
    { p_ids: anteriores.map((a) => a.id), p_de: de, p_para: para } as never,
  );
  if (error) {
    if (/fn_substituir_descricao|schema cache|does not exist/i.test(error.message)) {
      throw new Error("A troca de descrição em lote fica disponível depois que a migration 0074 for aplicada no banco.");
    }
    throw error;
  }
  return { alterados: Number(data ?? 0), anteriores };
}

export async function restaurarDescricoes(anteriores: DescricaoAnterior[]): Promise<void> {
  if (anteriores.length === 0) return;
  const supabase = createClient();
  const { error } = await supabase.rpc("fn_restaurar_descricoes" as never, { p_itens: anteriores } as never);
  if (error) throw error;
}

/**
 * Exclui vários lançamentos de uma vez (ações em lote — RF 24-jul).
 * DELETE único com retorno dos ids: se RLS bloquear tudo, erra; se bloquear
 * parte, o chamador compara o retorno com o pedido e avisa.
 */
export async function deletarTransacoesEmpresaEmMassa(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const supabase = createClient();
  // Em lotes (04-set) — ver atualizarStatusEmMassa.
  const partes = await emLotes(ids, async (lote) => {
    const { data, error } = await supabase
      .from("transacoes_empresa")
      .delete()
      .in("id", lote)
      .select("id");
    if (error) throw error;
    return data?.length ?? 0;
  });
  const n = partes.reduce((s, x) => s + x, 0);
  if (n === 0) throw new PermissionOrNotFoundError("excluir lançamentos em massa");
  return n;
}

// ----------------------------------------------------------------------------
// "Executar mesmo assim" (migration 0046) — a validação de saldo do Sicredi
// Invest (0044) bloqueia a gravação; quando o usuário confirma no modal, a
// operação é refeita pelas RPCs abaixo, que pulam SÓ essa validação (a RLS de
// escrita continua valendo). O bypass é local da transação — a operação
// seguinte volta a validar normalmente.
// ----------------------------------------------------------------------------

/**
 * Detecta o erro da validação de saldo do Invest (0044). Desde a 0064 o resgate
 * pode sair de outra conta de investimento (Configurações → Automações) — aí a
 * mensagem é "Saldo insuficiente na conta de investimento <APELIDO>: …". A da
 * SICREDINVEST continua a mesma de sempre.
 */
export function isErroSaldoInvest(msg: string): boolean {
  return msg.includes("Saldo insuficiente na conta Sicredi Invest")
    || msg.includes("Saldo insuficiente na conta de investimento");
}

export async function criarTransacoesSemSaldoInvest(payloads: TransacaoEmpresaInsert[]): Promise<void> {
  if (payloads.length === 0) return;
  const supabase = createClient();
  const { error } = await supabase.rpc(
    "fn_criar_transacoes_sem_saldo_invest" as never,
    { p_payloads: payloads } as never,
  );
  if (error) throw error;
}

export async function atualizarTransacaoSemSaldoInvest(
  id: string,
  payload: TransacaoEmpresaUpdate,
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc(
    "fn_atualizar_transacao_sem_saldo_invest" as never,
    { p_id: id, p_payload: semCamposDeOrigem(payload) } as never,
  );
  if (error) throw error;
}

export async function atualizarStatusEmMassaSemSaldoInvest(
  ids: string[],
  status: StatusAramburu,
): Promise<number> {
  if (ids.length === 0) return 0;
  const supabase = createClient();
  const { data, error } = await supabase.rpc(
    "fn_status_massa_sem_saldo_invest" as never,
    { p_ids: ids, p_status: status } as never,
  );
  if (error) throw error;
  return (data as unknown as number) ?? 0;
}

export async function deletarTransacaoEmpresa(id: string): Promise<void> {
  const supabase = createClient();
  // Pedimos retorno da row deletada pra confirmar que de fato saiu (RLS pode
  // bloquear silenciosamente — sem erro, mas sem deletar nada).
  const { data, error } = await supabase
    .from("transacoes_empresa")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new PermissionOrNotFoundError("excluir lançamento");
}

// ----------------------------------------------------------------------------
// Lookups (carregados uma vez por sessão na página)
// ----------------------------------------------------------------------------
export async function listarClassificacoes(
  /** Filtros da tabela (docx 11.12, item 1.6): as inativas entram, marcadas. */
  incluirInativas = false,
): Promise<ClassificacaoFinanceiraRow[]> {
  const supabase = createClient();
  let q = supabase.from("classificacao_financeira").select("*");
  if (!incluirInativas) q = q.eq("ativo", true);
  const { data, error } = await q;
  if (error) throw error;
  // Ordena por CÓDIGO (1.1 < 1.1.3 < 1.2 < 2.10) em vez da coluna `ordem`:
  // classificações criadas no Admin ficam com `ordem` NULL e caíam no FIM dos
  // filtros/selects (ajuste 29-jul — "1.1.3 Inter" aparecia depois do 2.9.x).
  return ([...((data ?? []) as ClassificacaoFinanceiraRow[])])
    .sort((a, b) => compararCodigo(a.codigo, b.codigo));
}

export async function listarContasEmpresa(
  /** Filtro e banco gravado em lançamento antigo (14-dez): as inativas entram — a tela marca. */
  incluirInativas = false,
): Promise<ContaBancariaEmpresaRow[]> {
  const supabase = createClient();
  let q = supabase.from("contas_bancarias_empresa").select("*");
  if (!incluirInativas) q = q.eq("ativa", true);
  const { data, error } = await q.order("ordem");
  if (error) throw error;
  return data as ContaBancariaEmpresaRow[];
}

/**
 * Fornecedores/prestadores cadastrados (caixa de seleção com busca — 23-jul).
 * A tabela `fornecedores` é o cadastro (deduplicado); os lançamentos guardam
 * fornecedor_id + snapshot do nome.
 */
export async function listarFornecedores(): Promise<FornecedorRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("fornecedores")
    .select("*")
    .eq("ativo", true)
    .order("nome");
  if (error) throw error;
  return (data ?? []) as FornecedorRow[];
}

/**
 * Garante que um fornecedor exista no cadastro e retorna o id — quando a Lola
 * digita um nome novo no lançamento, ele vira cadastro automaticamente.
 * Case-insensitive contra a lista carregada; corrida de UNIQUE(nome) tratada
 * relendo a linha existente.
 *
 * NUNCA lança: se o cadastro falhar (ex.: RLS antes da migration 0044), o
 * lançamento segue apenas com o nome em texto (fornecedor_id = null), como era
 * antes — o cadastro do fornecedor não pode travar o financeiro.
 */
export async function garantirFornecedor(
  nome: string,
  conhecidos: FornecedorRow[],
): Promise<{ id: string; nome: string } | null> {
  const alvo = nome.trim();
  if (!alvo) return null;
  const existente = conhecidos.find((f) => f.nome.trim().toLowerCase() === alvo.toLowerCase());
  if (existente) return { id: existente.id, nome: existente.nome };

  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("fornecedores")
      .insert({ nome: alvo, cnpj: null, apelido: null, observacao: null, ativo: true })
      .select("id, nome")
      .maybeSingle();
    if (!error && data) return data as { id: string; nome: string };

    // Nome já cadastrado (unique) — busca a linha existente.
    const { data: achado } = await supabase
      .from("fornecedores")
      .select("id, nome")
      .ilike("nome", alvo)
      .limit(1)
      .maybeSingle();
    if (achado) return achado as { id: string; nome: string };
    return null;
  } catch {
    return null;
  }
}
