"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LinkModulo } from "@/components/acessos/LinkModulo";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input, Select, Textarea } from "@/components/ui/Input";
import {
  obterConfigApp, CONFIG_RESGATE, CONFIG_RESGATE_CONTA_ORIGEM,
  obterRotulosOrigem, ROTULOS_ORIGEM_PADRAO, type RotulosOrigem,
} from "@/lib/queries/configuracoes";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { CompetenciaMultiSelect } from "@/components/ui/CompetenciaMultiSelect";
import { ComboBox } from "@/components/ui/ComboBox";
import { StatusSelect } from "@/components/ui/StatusSelect";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { BankLogo } from "@/components/ui/BankLogo";
import { Pagination } from "@/components/ui/Pagination";
import { SelectAllHeader } from "@/components/ui/SelectAllHeader";
import { RelatorioEscopoModal } from "@/components/financeiro/RelatorioEscopoModal";
import { CamposExportModal, type CamposExportEscolha } from "@/components/financeiro/CamposExportModal";
import { getNomeUsuarioAtual, linhaEmissao } from "@/lib/auth/usuario-atual";
import { ResgateComposicaoModal } from "@/components/financeiro/ResgateComposicaoModal";
import { ConferenciaSicrediModal } from "@/components/financeiro/ConferenciaSicrediModal";
import { ehResgateAutomatico } from "@/lib/queries/resgates";
import { usePapeis } from "@/lib/plano/papeis-client";
import { useContaOrigemDL } from "@/lib/hooks/useContaOrigemDL";
import type { ListarTransacoesFiltros, FiltroDocumento } from "@/lib/queries/financeiro";
import {
  Plus, FileText, Search, Edit2, Eye, Trash2, Copy,
  TrendingUp, Loader2,
  FileDown, CalendarRange,
  ChevronUp, ChevronDown, Wallet, FilterX,
  AlertTriangle, CalendarClock, CalendarDays,
  Tag, X, ListChecks, BarChart3, Layers, Scale, CheckCircle2, Paperclip,
} from "lucide-react";
import { BancoDetalheModal } from "@/components/dashboard/BancoDetalheModal";
import { CardIndicador, QtdCard } from "@/components/ui/CardIndicador";
import { ResumoCardModal, type BuscarResumo, type ResumoCard } from "@/components/ui/ResumoCardModal";
import { AnexosLancamento, type AnexoPendente } from "@/components/anexos/AnexosLancamento";
import { enviarAnexo, suportaAnexos } from "@/lib/queries/anexos";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import {
  listarTransacoesEmpresa,
  listarTransacoesParaExport,
  listarIdsValoresPorFiltro,
  obterStatusPorIds,
  criarTransacaoEmpresa,
  criarTransacoesEmpresaLote,
  atualizarTransacaoEmpresa,
  atualizarStatusEmMassa,
  deletarTransacaoEmpresa,
  deletarTransacoesEmpresaEmMassa,
  listarClassificacoes,
  listarContasEmpresa,
  listarFornecedores,
  garantirFornecedor,
  getIndicadoresVencimentos,
  listarMesesFinanceiro,
  STATUS_ENTRADA_PENDENTE,
  STATUS_PROGRAMACAO_BANCARIA,
  STATUS_PROVISIONADO,
  gerarLinhaSaldoDv,
  isErroSaldoInvest,
  suportaOrigemRecurso,
  camposDaOrigem,
  PREFIXO_ORIGEM_COBERTA,
  suportaAplicacaoAutomatica,
  origemDosCampos,
  obterOrigensPorIds,
  aplicarOrigemRecursoEmMassa,
  restaurarOrigens,
  aplicarCampoEmMassa,
  restaurarCampoEmMassa,
  substituirDescricaoEmMassa,
  aplicarValorEmMassa,
  restaurarValoresEmMassa,
  restaurarDescricoes,
  resumirContasPagas,
  type CampoEmMassa,
  ORIGEM_SALDO_DA_CONTA,
  criarTransacoesSemSaldoInvest,
  atualizarTransacaoSemSaldoInvest,
  atualizarStatusEmMassaSemSaldoInvest,
  type TransacaoEmpresaRich,
  type IndicadoresVencimentos,
  obterResumoDespesaVariavel,
  type ResumoDespesaVariavel,
} from "@/lib/queries/financeiro";
import {
  desfazerCriacao, desfazerEdicao, desfazerExclusao, desfazerStatusEmMassa,
} from "@/lib/queries/desfazer";
import { getSaldoAtualPorBanco, type SaldoAtualBanco } from "@/lib/queries/dashboard";
import {
  exportFinanceiroPdf,
  exportFinanceiroXlsx,
  type FinanceiroExportMeta,
} from "@/lib/export/financeiro-export";
import {
  criarDetalhado,
  listarSocios,
  listarClassificacoesPessoais,
  listarContasDoSocio,
} from "@/lib/queries/distribuicao";
import { useStatusConfig, getStatusLabel } from "@/lib/utils/status-config";
import {
  FORMA_PGTO_LABEL,
  TIPO_DESPESA_LABEL,
  OBS_OBRA_LABEL,
  STATUS_DL_LABEL,
  type StatusAramburu,
  type StatusDL,
  type FormaPgto,
  type TipoDespesa,
  type ObsObra,
  type ClassificacaoFinanceiraRow,
  type ContaBancariaEmpresaRow,
  type FornecedorRow,
  type TransacaoEmpresaInsert,
  type TransacaoSocioInsert,
  type SocioRow,
  type ClassificacaoPessoalRow,
  type ContaBancariaSocioRow,
} from "@/types";
import { useToast } from "@/components/ui/Toast";
import { UnsavedChangesDialog } from "@/components/ui/UnsavedChangesDialog";
import { useUnsavedGuard } from "@/lib/hooks/useUnsavedGuard";
import { useModulo } from "@/components/acessos/PermissoesProvider";

const PAGE_SIZE = 25;
/**
 * Teto de "Selecionar todos os registros do filtro" (04-set-2026) — o mesmo
 * da exportação. Acima disso a seleção fica com os primeiros N e a tela avisa.
 */
const SELECAO_FILTRO_CAP = 5000;

/**
 * Opções dos filtros Tipo de Despesa e Forma de Pagamento (RF 31-jul).
 *
 * O "sem" (—) entra na lista de propósito: é como a Lola acha o que ficou sem
 * classificar. Fica por último para não competir com as opções de uso diário.
 */
const semPorUltimo = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[])
    .sort((a, b) => (a === "sem" ? 1 : b === "sem" ? -1 : 0))
    .map((k) => ({ value: k as string, label: k === "sem" ? "— (sem definição)" : labels[k] }));

const TIPO_DESPESA_OPTIONS = semPorUltimo(TIPO_DESPESA_LABEL);

const FILTRO_DOCUMENTO_OPTIONS: { value: FiltroDocumento; label: string }[] = [
  { value: "com", label: "Com documento" },
  { value: "sem", label: "Sem documento" },
  { value: "pago_sem_comprovante", label: "Pago sem comprovante" },
];

const NOME_MES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

/** "2026-08" → "08/2026" (rótulo curto do card de Despesa Variável). */
/**
 * Filtros (docx 11.12, item 1.6): itens inativos continuam disponíveis para achar
 * lançamentos antigos, mas vão para o fim da lista e aparecem como "Inativo".
 */
function opcoesFiltro<T extends { inativo?: boolean }>(opcoes: T[]): T[] {
  return [...opcoes.filter((o) => !o.inativo), ...opcoes.filter((o) => o.inativo)];
}

const mesHumano = (m: string) => (m?.length === 7 ? `${m.slice(5)}/${m.slice(0, 4)}` : m || "—");
const FORMA_PGTO_OPTIONS = semPorUltimo(FORMA_PGTO_LABEL);

type FormState = {
  data: string;            // Vencimento
  data_emissao: string;    // Emissão (opcional)
  conta_contabil_cod: string;
  centro_custo_cod: string;
  tipo_despesa: TipoDespesa;
  fornecedor_nome: string;
  descricao: string;
  obs_obra: ObsObra;
  ref: string;
  parcelas: string;
  forma_pgto: FormaPgto;
  conta_bancaria_id: string;
  status: StatusAramburu;
  valor: string;
  observacao: string;
  /**
   * Origem do recurso (0068) da saída da corrente Sicredi: "" = conta padrão
   * dos resgates (gera o resgate automático), "saldo" = pago pelo saldo da
   * própria conta (dispensa_resgate, 0049), id = conta de investimento (gera o
   * resgate naquela conta, 0070), "coberto:<id>" = já coberto por resgate lançado
   * à parte, como o global do 1º dia útil (não gera nada).
   */
  origem_recurso: string;
  /** "Aplicar em qual conta?" (0069) — id da conta de investimento, "" = sem. */
  aplicar_em: string;
};

/**
 * Interpreta o campo Parcelas para a geração automática (RF 23-jul):
 *   "6"   → parcelas 1/6..6/6   (quantidade informada)
 *   "2/6" → parcelas 2/6..6/6   (série começando no meio)
 * Qualquer outro texto (livre, ex.: "6x cartão") não gera série.
 */
function parseParcelas(texto: string): { inicio: number; total: number } | null {
  const t = texto.trim();
  if (!t) return null;
  let m = t.match(/^(\d{1,3})\s*\/\s*(\d{1,3})$/);
  if (m) {
    const inicio = Number(m[1]), total = Number(m[2]);
    if (inicio >= 1 && total >= inicio && total <= 120) return { inicio, total };
    return null;
  }
  m = t.match(/^(\d{1,3})$/);
  if (m) {
    const total = Number(m[1]);
    if (total >= 1 && total <= 120) return { inicio: 1, total };
  }
  return null;
}

/** Soma dias a uma data ISO no fuso LOCAL (sem o recuo de dia do parse UTC). */
function isoAddDias(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Soma meses a uma data ISO preservando o dia (trava no fim do mês curto). */
function addMeses(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const totalMeses = (m - 1) + n;
  const ano = y + Math.floor(totalMeses / 12);
  const mes = (totalMeses % 12) + 1;
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const dia = Math.min(d, ultimoDia);
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/**
 * TAG do dia (RF 24-jul) — o "pintar de amarelo" da planilha: marca os
 * lançamentos que estão sendo trabalhados hoje (agendados/enviados ao banco)
 * para depois gerar relatório/capa só com eles. Persistida no NAVEGADOR
 * (localStorage): sobrevive a filtros, paginação e recarregamento; some só
 * quando a própria pessoa limpa. Guardamos um snapshot leve para o painel
 * flutuante funcionar mesmo com o lançamento fora da página atual.
 */
type TagSnapshot = {
  id: string;
  data: string;
  descricao: string | null;
  fornecedor: string | null;
  valor: number;
};

const TAGS_STORAGE_KEY = "arambi.financeiro.tags.v1";

function carregarTags(): Map<string, TagSnapshot> {
  if (typeof window === "undefined") return new Map();
  try {
    const raw = window.localStorage.getItem(TAGS_STORAGE_KEY);
    if (!raw) return new Map();
    const arr = JSON.parse(raw) as TagSnapshot[];
    if (!Array.isArray(arr)) return new Map();
    return new Map(
      arr
        .filter((t) => t && typeof t.id === "string")
        .map((t) => [t.id, { ...t, valor: Number(t.valor) || 0 }]),
    );
  } catch {
    return new Map();
  }
}

const EMPTY_FORM: FormState = {
  data: new Date().toISOString().slice(0, 10),
  data_emissao: "",
  conta_contabil_cod: "",
  centro_custo_cod: "",
  tipo_despesa: "sem",
  fornecedor_nome: "",
  descricao: "",
  obs_obra: "sem",
  ref: "",
  parcelas: "",
  forma_pgto: "sem",
  conta_bancaria_id: "",
  status: "pago",
  valor: "",
  observacao: "",
  origem_recurso: "",
  aplicar_em: "",
};

/** Valor do seletor de origem em massa antes de ela escolher ("" já é "padrão"). */
const SEM_ORIGEM_ESCOLHIDA = "__escolher__";

export function FinanceiroPage() {
  const toast = useToast();
  // Modo leitura (Acessos): sem edição no módulo, a tela só consulta, filtra e exporta.
  const { podeEditar } = useModulo("financeiro");
  // Contas pelo papel (0066): DL (2.8 hoje) e resgate (1.8 hoje) acompanham a
  // troca de código no Plano de Contas.
  const papeis = usePapeis();
  const contaOrigemDL = useContaOrigemDL();

  // ---- dados ----
  const [rows, setRows] = useState<TransacaoEmpresaRich[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // ---- lookups (carregados uma vez) ----
  const [classificacoes, setClassificacoes] = useState<ClassificacaoFinanceiraRow[]>([]);
  // Todas as contas (ativas + inativas): o filtro e o banco gravado em lançamento
  // antigo precisam das inativas (SICREDINVEST, Fundo…). `bancos` = só as ativas,
  // que seguem valendo para todo lançamento novo e para as regras da tela.
  const [bancosTodos, setBancosTodos] = useState<ContaBancariaEmpresaRow[]>([]);
  const bancos = useMemo(() => bancosTodos.filter((b) => b.ativa), [bancosTodos]);
  // Origem do recurso (0068): a coluna existe? E a conta padrão dos resgates,
  // que dá nome à opção "resgate automático".
  const [suportaOrigem, setSuportaOrigem] = useState(false);
  const [suportaAplicacao, setSuportaAplicacao] = useState(false);
  const [contaPadraoResgateId, setContaPadraoResgateId] = useState("");
  const [contaProgramacaoId, setContaProgramacaoId] = useState("");
  // Textos das opções da Origem do recurso (Automações, 0074).
  const [rotulosOrigem, setRotulosOrigem] = useState<RotulosOrigem>({ ...ROTULOS_ORIGEM_PADRAO });
  const [fornecedores, setFornecedores] = useState<FornecedorRow[]>([]);

  // ---- resumo dos saldos bancários no cabeçalho (RF 23-jul) ----
  const [saldosBanco, setSaldosBanco] = useState<SaldoAtualBanco[]>([]);

  // ---- indicadores de vencimento nos cards do topo (ajuste 24-jul) ----
  const [indicadores, setIndicadores] = useState<IndicadoresVencimentos | null>(null);

  // ---- TAGs do dia (RF 24-jul) ----
  // Carregadas do localStorage APÓS a montagem (evita mismatch de hidratação);
  // só gravamos de volta depois de carregar, para não sobrescrever o salvo.
  const [tags, setTags] = useState<Map<string, TagSnapshot>>(new Map());
  const [tagsCarregadas, setTagsCarregadas] = useState(false);
  const [tagPanelOpen, setTagPanelOpen] = useState(false);
  const [mostrarSoTagueados, setMostrarSoTagueados] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hidratação do localStorage pós-mount
    setTags(carregarTags());
    setTagsCarregadas(true);
  }, []);
  useEffect(() => {
    if (!tagsCarregadas) return;
    try {
      window.localStorage.setItem(TAGS_STORAGE_KEY, JSON.stringify(Array.from(tags.values())));
    } catch {
      // localStorage indisponível (modo privado/cota) — tags seguem em memória.
    }
  }, [tags, tagsCarregadas]);
  // Sem tags não existe "só tagueados" — desliga o recorte automaticamente.
  useEffect(() => {
    if (tags.size === 0 && mostrarSoTagueados) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMostrarSoTagueados(false);
    }
  }, [tags, mostrarSoTagueados]);

  const toggleTag = useCallback((row: TransacaoEmpresaRich) => {
    setTags((prev) => {
      const next = new Map(prev);
      if (next.has(row.id)) next.delete(row.id);
      else next.set(row.id, {
        id: row.id,
        data: row.data,
        descricao: row.descricao ?? null,
        fornecedor: row.fornecedor_nome ?? null,
        valor: Number(row.valor),
      });
      return next;
    });
  }, []);

  /**
   * Taguear/destaguear TUDO que está na tela de uma vez (17-ago). Mesma regra
   * do "Selecionar todos" ao lado: se a página inteira já está tagueada, o
   * clique tira; senão, completa o que falta (sem mexer nas tags de outras
   * páginas — elas são o trabalho do dia acumulado).
   */
  const togglePageTags = useCallback(() => {
    if (rows.length === 0) return;
    const todosTagueados = rows.every((r) => tags.has(r.id));
    setTags((prev) => {
      const next = new Map(prev);
      for (const row of rows) {
        if (todosTagueados) next.delete(row.id);
        else next.set(row.id, {
          id: row.id,
          data: row.data,
          descricao: row.descricao ?? null,
          fornecedor: row.fornecedor_nome ?? null,
          valor: Number(row.valor),
        });
      }
      return next;
    });
  }, [rows, tags]);

  const removerTag = useCallback((id: string) => {
    setTags((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const somaTags = useMemo(() => {
    let s = 0;
    tags.forEach((t) => { s += t.valor; });
    return s;
  }, [tags]);

  function limparTags() {
    if (!confirm(`Limpar ${tags.size === 1 ? "a tag" : `as ${tags.size} tags`} do dia? Os lançamentos em si não são alterados.`)) return;
    setTags(new Map());
    setTagPanelOpen(false);
  }

  // ---- filtros / UI (todos multi-seleção — RF 23-jul) ----
  const [search, setSearch] = useState("");
  // Competência (mês de referência) — seletor no HEADER, padronizado com a
  // Distribuição (ajuste 28-jul). "" = todas as competências.
  const [filterCompetencias, setFilterCompetencias] = useState<string[]>([]);
  // Anexos (0075): filtro "Documentos" e fila do lançamento novo.
  const [filterDocumento, setFilterDocumento] = useState<"" | FiltroDocumento>("");
  const [anexosOk, setAnexosOk] = useState(false);
  const [anexosPendentes, setAnexosPendentes] = useState<AnexoPendente[]>([]);
  const [mesesCompetencia, setMesesCompetencia] = useState<string[]>([]);
  useEffect(() => {
    listarMesesFinanceiro().then(setMesesCompetencia).catch(() => undefined);
     
  }, []);
  const [filterStatus, setFilterStatus] = useState<StatusAramburu[]>([]);
  const [filterContaContabil, setFilterContaContabil] = useState<string[]>([]);
  const [filterCentroCusto, setFilterCentroCusto] = useState<string[]>([]);
  const [filterBanco, setFilterBanco] = useState<string[]>([]);
  // Tipo de Despesa + Forma de Pagamento (RF 31-jul) — controle da fatura do cartão.
  const [filterTipoDespesa, setFilterTipoDespesa] = useState<string[]>([]);
  const [filterFormaPgto, setFilterFormaPgto] = useState<string[]>([]);
  // Períodos: vencimento E emissão (o filtro de mês saiu — RF 23-jul).
  const [filterDataDe, setFilterDataDe] = useState("");
  const [filterDataAte, setFilterDataAte] = useState("");
  const [filterEmissaoDe, setFilterEmissaoDe] = useState("");
  const [filterEmissaoAte, setFilterEmissaoAte] = useState("");
  // Filtro por valor (magnitude R$ — ignora o sinal).
  // Recorte "só o lado que sai" (17-ago) — ligado pelos cards de vencimento.
  // Num par de resgate, separa a linha negativa (SICREDINVEST) da positiva
  // (SICREDI), que são o mesmo dinheiro visto dos dois lados.
  const [filterSoNegativos, setFilterSoNegativos] = useState(false);
  const [filterValorMin, setFilterValorMin] = useState("");
  const [filterValorMax, setFilterValorMax] = useState("");
  const [page, setPage] = useState(1);
  // Ordenação por vencimento — alternada pelo clique no cabeçalho da coluna.
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  // ---- exportação (REL-01/02) ----
  const [exportandoPdf, setExportandoPdf] = useState(false);
  const [exportandoXlsx, setExportandoXlsx] = useState(false);

  // ---- seleção manual p/ relatório por escopo (RF-FIN-09) ----
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Valores dos selecionados (id → valor) — alimenta a autossoma estilo Excel
  // (RF 24-jul) mesmo quando a seleção atravessa páginas.
  const [selectedValores, setSelectedValores] = useState<Map<string, number>>(new Map());
  // Despesas Variáveis (RF 31-jul) — card + histórico mensal.
  const [dvResumo, setDvResumo] = useState<ResumoDespesaVariavel | null>(null);
  const [dvOpen, setDvOpen] = useState(false);
  // Clique no banco abre os últimos lançamentos dele, como na Home (docx 11.12, item 1.2).
  const [bancoModal, setBancoModal] = useState<SaldoAtualBanco | null>(null);
  // Resumo do card clicado (16-dez): abre por cima, com a lista já filtrada embaixo.
  const [resumoCard, setResumoCard] = useState<ResumoCard | null>(null);
  // Card "Contas pagas" (docx 11.12, item 1.8): saídas Pago da competência escolhida.
  const [contasPagas, setContasPagas] = useState<{ qtd: number; total: number } | null>(null);
  // Tela de seleção de campos da exportação (RF 31-jul).
  const [camposExportOpen, setCamposExportOpen] = useState(false);
  // Análises do Sicredi (pedido 04-ago): composição do resgate e conferência.
  const [resgateVerId, setResgateVerId] = useState<string | null>(null);
  const [conferenciaOpen, setConferenciaOpen] = useState(false);
  const [dvAno, setDvAno] = useState(() => String(new Date().getFullYear()));
  const [dvGerando, setDvGerando] = useState(false);

  // "Ver selecionados" (RF 31-jul) — lista completa da seleção, fora do filtro.
  const [selecionadosOpen, setSelecionadosOpen] = useState(false);
  const [selecionadosRows, setSelecionadosRows] = useState<TransacaoEmpresaRich[]>([]);
  const [selecionadosLoading, setSelecionadosLoading] = useState(false);
  const [escopoOpen, setEscopoOpen] = useState(false);
  const [escopoTipo, setEscopoTipo] = useState<"por_filtros" | "por_selecao">("por_filtros");

  // ---- status em massa dos selecionados (RF 23-jul) ----
  // "Alterar…" (Adri, 30-out): escolhe O QUE mudar e só então o valor.
  const [bulkCampo, setBulkCampo] = useState<"" | "status" | "banco" | "vencimento" | "origem" | "descricao" | "valor" | "ref">("");
  // Trocar texto na descrição (docx 11.12, item 2.1 — depois do "Espelhar ano").
  const [bulkDe, setBulkDe] = useState("");
  const [bulkPara, setBulkPara] = useState("");
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkBanco, setBulkBanco] = useState("");
  const [bulkVencimento, setBulkVencimento] = useState("");
  const [bulkValor, setBulkValor] = useState("");
  const [bulkRef, setBulkRef] = useState("");
  const [bulkOrigem, setBulkOrigem] = useState(SEM_ORIGEM_ESCOLHIDA);
  const [bulkBusy, setBulkBusy] = useState(false);
  // ---- exclusão em massa dos selecionados (RF 24-jul) ----
  const [bulkDeleteBusy, setBulkDeleteBusy] = useState(false);

  // ---- confirmação "Executar mesmo assim" — saldo do Invest (0046) ----
  // A validação da 0044 bloqueia; aqui viramos o bloqueio em confirmação: o
  // erro abre um modal e, confirmando, a operação roda pelas RPCs forçadas.
  const [confirmInvest, setConfirmInvest] = useState<{ mensagem: string; executar: () => Promise<void> } | null>(null);
  const [confirmInvestBusy, setConfirmInvestBusy] = useState(false);

  async function executarConfirmInvest() {
    if (!podeEditar) return;
    if (!confirmInvest) return;
    setConfirmInvestBusy(true);
    try {
      await confirmInvest.executar();
      setConfirmInvest(null);
    } catch (e: unknown) {
      toast.error("Não foi possível executar", (e as Error).message ?? String(e));
    } finally {
      setConfirmInvestBusy(false);
    }
  }

  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  // Linha como estava ao abrir a edição — base do "Desfazer" (RF 31-jul).
  const [editSnapshot, setEditSnapshot] = useState<TransacaoEmpresaRich | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const guard = useUnsavedGuard(modalOpen, form, () => setModalOpen(false));
  const [saving, setSaving] = useState(false);

  // ---- saída global × detalhada (call 24-jun: conta 2.8 Distribuição de Lucro) ----
  // "Global" = lançamento normal da empresa (Cora → Inter). "Detalhada" = linha
  // por sócio, gravada em transacoes_socio (o detalhado da tela Distribuição).
  const [tipoSaida, setTipoSaida] = useState<"global" | "detalhada">("global");
  const [socios, setSocios] = useState<SocioRow[]>([]);
  const [classifsPessoais, setClassifsPessoais] = useState<ClassificacaoPessoalRow[]>([]);
  const [contasSocio, setContasSocio] = useState<ContaBancariaSocioRow[]>([]);
  const [dlSocioId, setDlSocioId] = useState("");
  const [dlClassif, setDlClassif] = useState("");
  const [dlContaSocioId, setDlContaSocioId] = useState("");
  const [dlStatus, setDlStatus] = useState<StatusDL>("provisionado");
  const mostraTipoSaida = form.conta_contabil_cod === papeis.dl && !editId;
  const salvandoDetalhada = mostraTipoSaida && tipoSaida === "detalhada";

  // A origem do recurso (0068) — e o "pago pelo saldo da conta" (0049), que
  // virou uma das opções — só faz sentido em SAÍDA da corrente Sicredi. Mesma
  // régua do banco (fn_conta_sicredi_corrente): a conta 0913 pelo nome. Antes,
  // "nome com sicredi e sem invest" pegava também o Fundo Empresarial.
  const sicrediCorrente = useMemo(
    () => bancos.find((b) => b.nome === "Cooperativa Sicredi (0913)"),
    [bancos],
  );
  // Aplicação automática (Adri, 30-out): saída da conta corrente em Aplicações
  // Financeiras pergunta "Aplicar em qual conta?" e o banco gera a entrada.
  const contaDoForm = bancos.find((b) => b.id === form.conta_bancaria_id);
  const bancoInativoDoForm = form.conta_bancaria_id && !contaDoForm
    ? bancosTodos.find((b) => b.id === form.conta_bancaria_id)
    : undefined;
  // Nome de uma conta que não está nas opções do select (inativada, ou fora da
  // lista daquele campo): "(inativa)" só quando ela está mesmo inativa.
  const rotuloContaFora = (id: string) => {
    const b = bancosTodos.find((x) => x.id === id);
    if (!b) return { nome: "Conta removida", inativa: true };
    return { nome: `${b.apelido?.trim() || b.nome}${b.ativa ? "" : " (inativa)"}`, inativa: !b.ativa };
  };
  const ehAplicacaoCorrente = suportaAplicacao
    && form.centro_custo_cod === papeis.aplicacoes_financeiras
    && Number(form.valor) < 0
    && contaDoForm?.tipo === "corrente";
  const contasParaAplicar = useMemo(
    () => bancos.filter((b) => b.ativa && b.tipo === "investimento"),
    [bancos],
  );
  const ehSaidaSicredi = !!sicrediCorrente
    && form.conta_bancaria_id === sicrediCorrente.id
    && Number(form.valor) < 0;

  // Opções da origem do recurso (0070): cada conta de investimento gera o resgate
  // nela (a padrão, ou a do avulso do dia); "já coberto" não gera nada — é o lote
  // pago pelo resgate global do 1º dia útil; ou o saldo da própria conta.
  const opcoesOrigem = useMemo(() => {
    const nome = (b?: ContaBancariaEmpresaRow) => b?.apelido?.trim() || b?.nome || "conta padrão";
    const invest = bancos.filter((b) => b.ativa && b.tipo === "investimento");
    const padrao = invest.find((b) => b.id === contaPadraoResgateId)
      ?? bancos.find((b) => b.nome === "Cooperativa Sicredi Investimento (0913)" || b.apelido === "SICREDINVEST");
    const outras = invest.filter((b) => b.id !== padrao?.id);
    // "Já coberto" (13-dez): a conta da programação mensal (Fundo), MESMO quando
    // ela é também a conta padrão — antes só as outras apareciam e faltava
    // justamente "Fundo — já coberto". Sem programação configurada, todas.
    const daProgramacao = invest.filter((b) => b.id === contaProgramacaoId);
    return [
      { value: "", label: `${nome(padrao)} — ${rotulosOrigem.geraPadrao}` },
      ...outras.map((b) => ({ value: b.id, label: `${nome(b)} — ${rotulosOrigem.geraConta}` })),
      ...(daProgramacao.length > 0 ? daProgramacao : invest).map((b) => ({
        value: PREFIXO_ORIGEM_COBERTA + b.id,
        label: `${nome(b)} — ${rotulosOrigem.coberto}`,
      })),
      { value: ORIGEM_SALDO_DA_CONTA, label: rotulosOrigem.saldo },
    ];
  }, [bancos, contaPadraoResgateId, contaProgramacaoId, rotulosOrigem]);

  // Lookups da saída detalhada — carregados só quando a opção aparece.
  useEffect(() => {
    if (!mostraTipoSaida || socios.length > 0) return;
    Promise.all([listarSocios(), listarClassificacoesPessoais()])
      .then(([s, c]) => { setSocios(s); setClassifsPessoais(c); })
      .catch((e: unknown) => toast.error("Erro carregando sócios", (e as Error).message ?? String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mostraTipoSaida]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset síncrono intencional ao trocar de sócio
    if (!dlSocioId) { setContasSocio([]); return; }
    listarContasDoSocio(dlSocioId)
      .then(setContasSocio)
      .catch((e: unknown) => toast.error("Erro carregando contas do sócio", (e as Error).message ?? String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dlSocioId]);

  // ---- derivados ----
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const classificacoesN2 = useMemo(
    () => classificacoes.filter((c) => c.nivel === 2),
    [classificacoes],
  );
  const classificacoesN3 = useMemo(
    () => classificacoes.filter((c) => c.nivel === 3),
    [classificacoes],
  );
  // Filtros da tabela: ativas + inativas (marcadas). O formulário segue só com as ativas.
  const [classificacoesFiltro, setClassificacoesFiltro] = useState<ClassificacaoFinanceiraRow[]>([]);
  const filtroN2 = useMemo(
    () => (classificacoesFiltro.length ? classificacoesFiltro : classificacoes).filter((c) => c.nivel === 2),
    [classificacoesFiltro, classificacoes],
  );
  const filtroN3 = useMemo(
    () => (classificacoesFiltro.length ? classificacoesFiltro : classificacoes).filter((c) => c.nivel === 3),
    [classificacoesFiltro, classificacoes],
  );
  const childrenOf = useCallback(
    (parent: string) => classificacoesN3.filter((c) => c.parent_codigo === parent),
    [classificacoesN3],
  );

  // Filtros dependentes (RF 24-jul): com Conta(s) Contábil(is) selecionada(s), o
  // filtro de Centro de Custo mostra só os centros vinculados — mesma lógica do
  // modal "Nova Transação".
  const centrosFiltraveis = useMemo(
    () => (filterContaContabil.length
      ? filtroN3.filter((c) => c.parent_codigo && filterContaContabil.includes(c.parent_codigo))
      : filtroN3),
    [filtroN3, filterContaContabil],
  );

  // Status data-driven (Admin → Status & Cores). Ativos para os filtros/seleções.
  const { entries: statusEntries, map: statusMap } = useStatusConfig();
  const statusAtivos = useMemo(() => statusEntries.filter((e) => e.ativo), [statusEntries]);

  // Cards de vencimento no topo (ajuste 24-jul — substituem os KPIs "da página").
  // Clicar num card abre o resumo (16-dez) e espelha o recorte dele nos filtros da tabela.
  //
  // 17-ago-2026: o antigo "A pagar até 31/08" virou DOIS cards, porque ele
  // misturava as duas leituras da planilha e escondia justamente a diferença
  // que importa na hora de agendar no banco:
  //   🔴 PROGRAMAÇÃO BANCÁRIA — A pagar / A repassar / A aplicar / A resgatar.
  //      Já foi para o banco. Vermelho, a cor que ela usa para "realizado no
  //      extrato".
  //   🟡 PROVISIONADO — Provisionado / Aplicação / Resgate / Provisionado DV /
  //      Provisionado DL. Ainda é programação e pode mudar. Dourado, a cor que
  //      o card "A pagar até…" usava.
  type IndicadorKey = "atraso" | "hoje" | "programacao" | "provisionado" | "receber";
  const indicadorCards = useMemo(() => {
    if (!indicadores) return [];
    const hojeFmt = formatDate(indicadores.hoje);
    const fimFmt = formatDate(indicadores.fimDoMes);
    const ateDia = fimFmt.slice(0, 5); // "31/07"
    return [
      {
        key: "atraso" as IndicadorKey,
        label: "Contas em atraso",
        labelClass: "text-red-700",
        titulo: "Contas em Atraso",
        subtitulo: "Relação de lançamentos vencidos",
        rotuloTotal: "Total em atraso",
        vazio: "Nenhum lançamento em atraso.",
        unidade: "conta",
        icon: <AlertTriangle size={15} />,
        iconClass: "bg-red-50 text-red-600",
        valorClass: "text-red-600",
        ...indicadores.emAtraso,
        help: `Tudo em aberto (programação bancária e provisionados) vencido antes de hoje (${hojeFmt}). Só o lado que SAI: num resgate, a linha negativa da conta de investimento. Clique para ver o resumo e filtrar a lista.`,
      },
      {
        key: "hoje" as IndicadorKey,
        label: "Vencem hoje",
        labelClass: "text-orange-700",
        titulo: "Vencem Hoje",
        subtitulo: `Relação de lançamentos com vencimento em ${hojeFmt}`,
        rotuloTotal: "Total de hoje",
        vazio: "Nenhum lançamento vence hoje.",
        unidade: "conta",
        icon: <CalendarClock size={15} />,
        iconClass: "bg-orange-50 text-orange-600",
        valorClass: "text-orange-600",
        ...indicadores.vencemHoje,
        help: `Tudo em aberto que vence hoje (${hojeFmt}) — inclui os A resgatar do dia, pelo valor NEGATIVO da conta de investimento (marcar o resgate lá atualiza sozinho o lado positivo do Sicredi). Clique para ver o resumo e filtrar a lista.`,
      },
      {
        key: "programacao" as IndicadorKey,
        label: `Programação bancária até ${ateDia}`,
        labelClass: "text-red-700",
        titulo: `Programação Bancária até ${ateDia}`,
        subtitulo: "O que já foi ao banco: A pagar, A repassar, A aplicar e A resgatar",
        rotuloTotal: "Total programado",
        vazio: "Nenhum lançamento na programação bancária.",
        unidade: "conta",
        icon: <CalendarDays size={15} />,
        iconClass: "bg-red-50 text-red-600",
        valorClass: "text-red-600",
        ...indicadores.programacaoBancariaAteFimDoMes,
        help: `O que já foi ao banco e vence de hoje até ${fimFmt}: A pagar, A repassar, A aplicar e A resgatar (o negativo da conta de investimento). As atrasadas ficam no card "Contas em atraso". Clique para ver o resumo e filtrar a lista.`,
      },
      {
        key: "provisionado" as IndicadorKey,
        label: `Provisionado até ${ateDia}`,
        labelClass: "text-amber-700",
        titulo: `Provisionado até ${ateDia}`,
        subtitulo: "O que ainda é programação e pode mudar",
        rotuloTotal: "Total provisionado",
        vazio: "Nenhum lançamento provisionado.",
        unidade: "conta",
        icon: <CalendarDays size={15} />,
        iconClass: "bg-amber-50 text-amber-700",
        valorClass: "text-amber-700",
        ...indicadores.provisionadoAteFimDoMes,
        help: `O que ainda é programação e pode mudar, vencendo de hoje até ${fimFmt}: Provisionado, Aplicação, Resgate, Provisionado DV e Provisionado DL. Clique para ver o resumo e filtrar a lista.`,
      },
      {
        key: "receber" as IndicadorKey,
        label: `A receber até ${ateDia}`,
        labelClass: "text-emerald-700",
        titulo: `A Receber até ${ateDia}`,
        subtitulo: "Recebimentos em aberto, inclusive os atrasados",
        rotuloTotal: "Total a receber",
        vazio: "Nenhum recebimento em aberto.",
        unidade: "recebimento",
        icon: <TrendingUp size={15} />,
        iconClass: "bg-emerald-50 text-emerald-600",
        valorClass: "text-emerald-600",
        ...indicadores.aReceberAteFimDoMes,
        help: `Apenas os A RECEBER com vencimento até ${fimFmt} — inclui os atrasados. Os A resgatar saíram daqui (17-ago): eles aparecem em "Vencem hoje" e "Programação bancária", pelo valor negativo da conta de investimento. Clique para ver o resumo e filtrar a lista.`,
      },
    ];
  }, [indicadores]);

  // Há algum filtro aplicado? (controla a visibilidade do "Limpar todos os filtros")
  const temFiltrosAtivos = Boolean(
    search || filterCompetencias.length || filterStatus.length || filterContaContabil.length || filterCentroCusto.length ||
    filterBanco.length || filterTipoDespesa.length || filterFormaPgto.length ||
    filterDataDe || filterDataAte || filterEmissaoDe || filterEmissaoAte ||
    filterValorMin || filterValorMax || mostrarSoTagueados || filterSoNegativos || filterDocumento,
  );

  // "Limpar todos os filtros" (RF 24-jul) — volta a listagem ao estado completo.
  // Desliga também o recorte "só tagueados", mas NÃO apaga as tags em si.
  function limparTodosFiltros() {
    setSearch("");
    setFilterCompetencias([]);
    setFilterStatus([]);
    setFilterTipoDespesa([]);
    setFilterFormaPgto([]);
    setFilterContaContabil([]);
    setFilterCentroCusto([]);
    setFilterBanco([]);
    setFilterDataDe("");
    setFilterDataAte("");
    setFilterEmissaoDe("");
    setFilterEmissaoAte("");
    setFilterSoNegativos(false);
    setFilterValorMin("");
    setFilterValorMax("");
    setFilterDocumento("");
    setMostrarSoTagueados(false);
    setPage(1);
  }

  // Recorte de cada card. A lista da tela e o resumo usam ESTE mesmo objeto: os
  // dois mostram sempre os lançamentos que o número do card contou.
  function filtrosDoCard(key: IndicadorKey, ind: IndicadoresVencimentos): ListarTransacoesFiltros {
    const { hoje, fimDoMes } = ind;
    const emAberto = [...STATUS_PROGRAMACAO_BANCARIA, ...STATUS_PROVISIONADO];
    if (key === "atraso") return { status: emAberto, somenteNegativos: true, dataAte: isoAddDias(hoje, -1) };
    if (key === "hoje") return { status: emAberto, somenteNegativos: true, dataDe: hoje, dataAte: hoje };
    if (key === "programacao") return { status: [...STATUS_PROGRAMACAO_BANCARIA], somenteNegativos: true, dataDe: hoje, dataAte: fimDoMes };
    if (key === "provisionado") return { status: [...STATUS_PROVISIONADO], somenteNegativos: true, dataDe: hoje, dataAte: fimDoMes };
    return { status: [...STATUS_ENTRADA_PENDENTE], dataAte: fimDoMes };
  }

  // Zera os filtros e aplica só o recorte do card — a tabela espelha o número.
  function aplicarFiltrosDoCard(f: ListarTransacoesFiltros, competencias: string[] = []) {
    limparTodosFiltros();
    setFilterCompetencias(competencias);
    setFilterStatus([f.status ?? []].flat());
    setFilterSoNegativos(!!f.somenteNegativos);
    setFilterDataDe(f.dataDe ?? "");
    setFilterDataAte(f.dataAte ?? "");
    setPage(1);
  }

  // Relação do resumo: as mesmas linhas da lista, com o recorte do card.
  const colunasResumo = { data: "Vencimento", quem: "Fornecedor", conta: "Conta" };
  const buscarResumo = (filtros: ListarTransacoesFiltros): BuscarResumo => async (pagina, porPagina, ordem) => {
    const r = await listarTransacoesEmpresa(filtros, pagina, porPagina, ordem);
    return {
      total: r.total,
      linhas: r.rows.map((t) => ({
        id: t.id, data: t.data, descricao: t.descricao, quem: t.fornecedor_nome, valor: Number(t.valor),
        conta: t.conta_contabil?.nome ?? t.conta_contabil_cod, contaCod: t.conta_contabil_cod,
      })),
    };
  };

  function abrirCardIndicador(c: (typeof indicadorCards)[number]) {
    if (!indicadores) return;
    const filtros = filtrosDoCard(c.key, indicadores);
    aplicarFiltrosDoCard(filtros);
    setResumoCard({
      key: c.key, titulo: c.titulo, subtitulo: c.subtitulo, rotuloTotal: c.rotuloTotal, vazio: c.vazio,
      rotuloQtd: c.unidade === "conta" ? "Qtd. de contas" : "Qtd. de recebimentos",
      icon: c.icon, iconClass: c.iconClass, valorClass: c.valorClass, qtd: c.qtd, total: c.total,
      colunas: colunasResumo, buscar: buscarResumo(filtros),
    });
  }

  // "Contas pagas" segue a competência do topo: o clique mantém a competência e
  // filtra só as saídas Pagas (o número do card = a tabela).
  const competenciaContasPagas = filterCompetencias.length === 0 ? "Todas"
    : filterCompetencias.length === 1 ? mesHumano(filterCompetencias[0]) : `${filterCompetencias.length} meses`;
  function abrirContasPagas() {
    const competencias = filterCompetencias;
    const filtros: ListarTransacoesFiltros = {
      status: ["pago"], somenteNegativos: true, mesReferencia: competencias.length ? competencias : undefined,
    };
    aplicarFiltrosDoCard(filtros, competencias);
    if (!contasPagas) return; // número ainda carregando: filtra a lista, sem resumo pela metade
    setResumoCard({
      key: "pagas", titulo: `Contas Pagas (${competenciaContasPagas})`,
      subtitulo: competencias.length ? `Saídas pagas na competência ${competencias.map(mesHumano).join(", ")}` : "Saídas pagas em todas as competências",
      rotuloTotal: "Total pago", rotuloQtd: "Qtd. de contas", vazio: "Nenhuma conta paga nesta competência.",
      icon: <CheckCircle2 size={18} />, iconClass: "bg-emerald-50 text-emerald-600", valorClass: "text-emerald-700",
      qtd: contasPagas.qtd, total: Math.abs(contasPagas.total),
      colunas: colunasResumo, buscar: buscarResumo(filtros),
    });
  }

  // ---- seleção (RF-FIN-09) ----
  const allPageTagged = rows.length > 0 && rows.every((r) => tags.has(r.id));
  const allPageSelected = rows.length > 0 && rows.every((r) => selectedIds.has(r.id));
  const togglePageSelection = useCallback(() => {
    if (rows.length === 0) return;
    const allSel = rows.every((r) => selectedIds.has(r.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      rows.forEach((r) => { if (allSel) next.delete(r.id); else next.add(r.id); });
      return next;
    });
    setSelectedValores((prev) => {
      const next = new Map(prev);
      rows.forEach((r) => { if (allSel) next.delete(r.id); else next.set(r.id, Number(r.valor)); });
      return next;
    });
  }, [rows, selectedIds]);
  const toggleOneSelection = useCallback((row: TransacaoEmpresaRich) => {
    const marcado = selectedIds.has(row.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (marcado) next.delete(row.id); else next.add(row.id);
      return next;
    });
    setSelectedValores((prev) => {
      const next = new Map(prev);
      if (marcado) next.delete(row.id); else next.set(row.id, Number(row.valor));
      return next;
    });
  }, [selectedIds]);
  /**
   * "Ver selecionados" (RF 31-jul) — busca no banco TODOS os lançamentos da
   * seleção, não só os que estão no recorte atual da tabela. Sem isso, a Lola
   * via "16 selecionados" com 8 linhas na tela e não tinha como conferir os
   * outros 8 antes de aplicar status ou emitir o relatório.
   */
  const abrirSelecionados = useCallback(async () => {
    if (selectedIds.size === 0) return;
    setSelecionadosOpen(true);
    setSelecionadosLoading(true);
    try {
      const { rows: encontrados } = await listarTransacoesParaExport({
        transacaoIds: Array.from(selectedIds),
        cap: 5000,
      });
      setSelecionadosRows(encontrados);
    } catch (e: unknown) {
      toast.error("Não foi possível carregar os selecionados", (e as Error).message ?? String(e));
      setSelecionadosRows([]);
    } finally {
      setSelecionadosLoading(false);
    }
  }, [selectedIds, toast]);

  /** Tira um lançamento da seleção de dentro do próprio modal. */
  const removerDaSelecao = useCallback((id: string) => {
    setSelectedIds((prev) => { const n = new Set(prev); n.delete(id); return n; });
    setSelectedValores((prev) => { const n = new Map(prev); n.delete(id); return n; });
    setSelecionadosRows((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const limparSelecao = useCallback(() => {
    setSelectedIds(new Set());
    setSelectedValores(new Map());
  }, []);

  // Autossoma estilo Excel (RF 24-jul): soma COM SINAL dos selecionados — serve
  // pra conferir, p.ex., se "A pagar" × "A resgatar" do mesmo título zeram.
  // ---- Despesas Variáveis (RF 31-jul) ----
  // A competência do card segue o seletor do header; com "Todas" selecionada,
  // cai no mês corrente (é o mês que ela está tocando na planilha).
  // Com várias competências marcadas o card de DV segue a MAIS RECENTE — é o
  // mês que ela está tocando; com nenhuma, o mês corrente.
  const dvMes = filterCompetencias.length
    ? [...filterCompetencias].sort().at(-1)!
    : new Date().toISOString().slice(0, 7);
  const dvAnos = useMemo(() => {
    const anos = new Set(mesesCompetencia.map((m) => m.slice(0, 4)));
    anos.add(dvMes.slice(0, 4));
    return Array.from(anos).sort().reverse();
  }, [mesesCompetencia, dvMes]);

  // O resumo carregado cobre o ano do modal; o card precisa do ano do dvMes.
  // Manter os dois em sincronia evita duas queries no caso comum (mesmo ano).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- segue a competência do header
    setDvAno((atual) => (atual === dvMes.slice(0, 4) ? atual : dvMes.slice(0, 4)));
  }, [dvMes]);

  useEffect(() => {
    let cancelado = false;
    obterResumoDespesaVariavel(dvAno)
      .then((r) => { if (!cancelado) setDvResumo(r); })
      .catch(() => { if (!cancelado) setDvResumo(null); });
    return () => { cancelado = true; };
  }, [dvAno]);

  const dvDoMes = dvResumo?.meses.find((m) => m.mes === dvMes);
  const dvUtilizadoMes = dvDoMes?.utilizado ?? 0;
  const dvSaldoMes = dvDoMes?.saldo ?? (dvResumo?.limiteMensal ?? 0);

  const somaSelecionados = useMemo(() => {
    let s = 0;
    selectedValores.forEach((v) => { s += v; });
    return s;
  }, [selectedValores]);

  // Filtros atuais (para gerar relatório pelo recorte) e competência sugerida.
  const filtrosAtuais: ListarTransacoesFiltros = useMemo(() => ({
    search: search || undefined,
    mesReferencia: filterCompetencias.length ? filterCompetencias : undefined,
    status: filterStatus.length ? filterStatus : undefined,
    contaContabilCod: filterContaContabil.length ? filterContaContabil : undefined,
    centroCustoCod: filterCentroCusto.length ? filterCentroCusto : undefined,
    contaBancariaId: filterBanco.length ? filterBanco : undefined,
    tipoDespesa: filterTipoDespesa.length ? filterTipoDespesa : undefined,
    formaPgto: filterFormaPgto.length ? filterFormaPgto : undefined,
    dataDe: filterDataDe || undefined,
    dataAte: filterDataAte || undefined,
    emissaoDe: filterEmissaoDe || undefined,
    emissaoAte: filterEmissaoAte || undefined,
    somenteNegativos: filterSoNegativos || undefined,
    valorMin: filterValorMin ? Math.abs(Number(filterValorMin)) || undefined : undefined,
    valorMax: filterValorMax ? Math.abs(Number(filterValorMax)) || undefined : undefined,
    // "Ver só tagueados" (RF 24-jul): restringe a listagem — e, por tabela,
    // exportações/relatórios "pelos filtros" — aos lançamentos com TAG.
    ids: mostrarSoTagueados && tags.size > 0 ? Array.from(tags.keys()) : undefined,
    documento: filterDocumento || undefined,
  }), [search, filterCompetencias, filterStatus, filterContaContabil, filterCentroCusto, filterBanco,
       filterTipoDespesa, filterFormaPgto, filterDataDe, filterDataAte, filterEmissaoDe, filterEmissaoAte, filterSoNegativos, filterValorMin, filterValorMax,
       mostrarSoTagueados, tags, filterDocumento]);
  const competenciaSugerida = filterCompetencias[0] || filterDataDe?.slice(0, 7) || new Date().toISOString().slice(0, 7);

  /**
   * "Selecionar todos os registros do filtro" (04-set-2026): marca DE UMA VEZ
   * tudo que o filtro devolve, em todas as páginas — sem passar página por
   * página. Convive com o checkbox do cabeçalho, que segue selecionando só a
   * página (as duas opções que a Adri pediu para manter). Busca no banco só
   * id + valor, na mesma ordem e com o mesmo recorte da listagem.
   */
  const [selecionandoTudo, setSelecionandoTudo] = useState(false);
  const selecionarTodosDoFiltro = useCallback(async () => {
    setSelecionandoTudo(true);
    try {
      const { itens, total: totalFiltro, capped } = await listarIdsValoresPorFiltro(filtrosAtuais, SELECAO_FILTRO_CAP, sortDir);
      setSelectedIds(new Set(itens.map((i) => i.id)));
      setSelectedValores(new Map(itens.map((i) => [i.id, i.valor])));
      if (capped) {
        toast.warning(
          "Seleção limitada",
          `O filtro devolve ${totalFiltro.toLocaleString("pt-BR")} lançamentos; foram selecionados os primeiros ${itens.length.toLocaleString("pt-BR")}. Refine o filtro para selecionar o restante.`,
        );
      } else {
        toast.info(
          "Todos os registros do filtro selecionados",
          `${itens.length.toLocaleString("pt-BR")} lançamento${itens.length === 1 ? "" : "s"} de todas as páginas — as ações em massa, a exportação e o relatório usam essa seleção.`,
        );
      }
    } catch (e: unknown) {
      toast.error("Não foi possível selecionar todos os registros", (e as Error).message ?? String(e));
    } finally {
      setSelecionandoTudo(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtrosAtuais, sortDir]);

  function abrirEscopo() {
    setEscopoTipo(selectedIds.size > 0 ? "por_selecao" : "por_filtros");
    setEscopoOpen(true);
  }

  // ---- exportação espelho-da-tela (REL-01/02) ----
  const montarMetaExport = useCallback((qtdNoRecorte?: number): FinanceiroExportMeta => {
    const f: string[] = [];
    if (search) f.push(`Busca: "${search}"`);
    if (filterCompetencias.length) f.push(`Competência: ${filterCompetencias.join(", ")}`);
    if (filterDocumento) {
      f.push(`Documentos: ${filterDocumento === "com" ? "com documento" : filterDocumento === "sem" ? "sem documento" : "pago sem comprovante"}`);
    }
    if (filterStatus.length) f.push(`Status: ${filterStatus.map((s) => getStatusLabel(s)).join(", ")}`);
    if (filterContaContabil.length) {
      f.push(`Conta: ${filterContaContabil.map((cod) => {
        const c = filtroN2.find((x) => x.codigo === cod);
        return c ? `${cod} – ${c.nome}` : cod;
      }).join(", ")}`);
    }
    if (filterCentroCusto.length) {
      f.push(`Centro de custo: ${filterCentroCusto.map((cod) => {
        const c = filtroN3.find((x) => x.codigo === cod);
        return c ? `${cod} – ${c.nome}` : cod;
      }).join(", ")}`);
    }
    if (filterBanco.length) {
      f.push(`Banco: ${filterBanco.map((id) => {
        const b = bancosTodos.find((x) => x.id === id);
        return b?.apelido ?? b?.nome ?? id;
      }).join(", ")}`);
    }
    if (filterTipoDespesa.length) {
      f.push(`Tipo de despesa: ${filterTipoDespesa.map((t) => TIPO_DESPESA_LABEL[t as TipoDespesa] ?? t).join(", ")}`);
    }
    if (filterFormaPgto.length) {
      f.push(`Forma de pgto: ${filterFormaPgto.map((t) => FORMA_PGTO_LABEL[t as FormaPgto] ?? t).join(", ")}`);
    }
    if (filterDataDe || filterDataAte) {
      f.push(`Vencimento: ${filterDataDe ? formatDate(filterDataDe) : "…"} a ${filterDataAte ? formatDate(filterDataAte) : "…"}`);
    }
    if (filterEmissaoDe || filterEmissaoAte) {
      f.push(`Emissão: ${filterEmissaoDe ? formatDate(filterEmissaoDe) : "…"} a ${filterEmissaoAte ? formatDate(filterEmissaoAte) : "…"}`);
    }
    if (filterValorMin || filterValorMax) {
      f.push(`Valor: ${filterValorMin ? formatCurrency(Number(filterValorMin)) : "…"} a ${filterValorMax ? formatCurrency(Number(filterValorMax)) : "…"}`);
    }
    if (filterSoNegativos) f.push('Apenas o lado que sai (valores negativos)');
    if (mostrarSoTagueados && tags.size > 0) {
      // As tags do dia são cruzadas com os demais filtros da tela. "(5)" com só
      // 3 linhas no relatório parecia lançamento perdido (out-2026): quando nem
      // todas passam nos filtros, o cabeçalho diz quantas entraram.
      f.push(qtdNoRecorte != null && qtdNoRecorte < tags.size
        ? `Apenas lançamentos tagueados (${qtdNoRecorte} de ${tags.size})`
        : `Apenas lançamentos tagueados (${tags.size})`);
    }
    const escopo = selectedIds.size > 0
      ? `Seleção manual — ${selectedIds.size} lançamento${selectedIds.size === 1 ? "" : "s"}`
      : "Recorte pelos filtros aplicados na tela";
    return { titulo: "Relatório de Lançamentos Financeiros", escopo, filtros: f };
  }, [search, filterCompetencias, filterStatus, filterContaContabil, filterCentroCusto, filterBanco,
      filterTipoDespesa, filterFormaPgto, filterDataDe, filterDataAte, filterEmissaoDe, filterEmissaoAte,
      filterSoNegativos, filterValorMin, filterValorMax, selectedIds, filtroN2, filtroN3, bancosTodos,
      mostrarSoTagueados, tags, filterDocumento]);

  /**
   * Exporta o recorte (RF 31-jul: passa pela tela de seleção de campos).
   * `escolha` vem do CamposExportModal — quais colunas, se leva a linha de
   * filtros e se leva os totais por banco.
   */
  async function handleExport(formato: "pdf" | "xlsx", escolha: CamposExportEscolha) {
    const setBusy = formato === "pdf" ? setExportandoPdf : setExportandoXlsx;
    setBusy(true);
    try {
      const { rows: exportRows, total: totalExport, capped } = await listarTransacoesParaExport(
        selectedIds.size > 0
          ? { transacaoIds: Array.from(selectedIds) }
          : { filtros: filtrosAtuais },
      );
      if (exportRows.length === 0) {
        toast.info("Nada para exportar", "Nenhum lançamento no recorte atual.");
        return;
      }
      const meta = {
        // Contagem só vale pelo recorte dos filtros; na seleção manual as linhas são as marcadas.
        ...montarMetaExport(selectedIds.size > 0 ? undefined : exportRows.length),
        campos: escolha.campos,
        incluirFiltros: escolha.incluirFiltros,
        incluirTotais: escolha.incluirTotais,
        // RF 20-ago: rodapé com quem emitiu, a data e a hora.
        emitidoPor: linhaEmissao(await getNomeUsuarioAtual()),
      };
      if (capped) meta.aviso = `Exportação limitada às primeiras ${exportRows.length} de ${totalExport} linhas.`;
      if (formato === "pdf") await exportFinanceiroPdf(exportRows, meta);
      else exportFinanceiroXlsx(exportRows, meta);
      setCamposExportOpen(false);
      toast.success("Exportação concluída", `Arquivo ${formato.toUpperCase()} gerado (${exportRows.length} linha${exportRows.length === 1 ? "" : "s"}).`);
    } catch (e: unknown) {
      toast.error("Falha na exportação", (e as Error).message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  // ---- effects ----
  // lookups
  useEffect(() => {
    Promise.all([listarClassificacoes(), listarContasEmpresa(true), listarFornecedores()])
      .then(([cf, cb, forn]) => { setClassificacoes(cf); setBancosTodos(cb); setFornecedores(forn); })
      .catch((e: unknown) =>
        toast.error("Erro carregando cadastros", (e as Error).message ?? String(e))
      );
    // Origem do recurso (0068): sem a coluna, a tela fica no checkbox antigo.
    suportaOrigemRecurso().then(setSuportaOrigem).catch(() => setSuportaOrigem(false));
    suportaAplicacaoAutomatica().then(setSuportaAplicacao).catch(() => setSuportaAplicacao(false));
    obterConfigApp(CONFIG_RESGATE_CONTA_ORIGEM, "").then(setContaPadraoResgateId).catch(() => {});
    obterConfigApp(CONFIG_RESGATE.contaProgramacao, "").then(setContaProgramacaoId).catch(() => {});
    obterRotulosOrigem().then(setRotulosOrigem).catch(() => {});
    listarClassificacoes(true).then(setClassificacoesFiltro).catch(() => {});
    suportaAnexos().then(setAnexosOk).catch(() => setAnexosOk(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resumo dos saldos bancários no cabeçalho — recarregado após cada mutação.
  const fetchSaldos = useCallback(async () => {
    try {
      setSaldosBanco(await getSaldoAtualPorBanco());
    } catch {
      // silencioso: o resumo é informativo; a tabela continua funcionando.
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchSaldos(); }, [fetchSaldos]);

  // Indicadores de vencimento — recarregados após cada mutação (ajuste 24-jul).
  const fetchIndicadores = useCallback(async () => {
    try {
      setIndicadores(await getIndicadoresVencimentos());
    } catch {
      // silencioso: os cards são informativos; a tabela continua funcionando.
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchIndicadores(); }, [fetchIndicadores]);

  // Contas pagas — recarrega ao trocar a competência e depois de cada mutação
  // (os indicadores são recarregados nelas, então servem de gatilho).
  useEffect(() => {
    let vivo = true;
    resumirContasPagas(filterCompetencias)
      .then((r) => { if (vivo) setContasPagas(r); })
      .catch(() => { if (vivo) setContasPagas(null); });
    return () => { vivo = false; };
  }, [filterCompetencias, indicadores]);

  // dados (refetch sempre que filtros / page mudam)
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const { rows, total } = await listarTransacoesEmpresa(filtrosAtuais, page, PAGE_SIZE, sortDir);
      setRows(rows);
      setTotal(total);
    } catch (e: unknown) {
      toast.error("Erro carregando lançamentos", (e as Error).message ?? String(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtrosAtuais, page, sortDir]);
  // fetchData sincroniza a tabela com os filtros/página — o setState interno é intencional.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); }, [fetchData]);

  // ---- ações ----
  function openNew() {
    if (!podeEditar) return;
    setAnexosPendentes([]);
    setEditId(null);
    setEditSnapshot(null);
    setForm({ ...EMPTY_FORM });
    setTipoSaida("global");
    setDlSocioId(""); setDlClassif(""); setDlContaSocioId(""); setDlStatus("provisionado");
    setModalOpen(true);
  }
  function rowToForm(row: TransacaoEmpresaRich): FormState {
    return {
      data: row.data,
      data_emissao: row.data_emissao ?? "",
      conta_contabil_cod: row.conta_contabil_cod,
      centro_custo_cod: row.centro_custo_cod,
      tipo_despesa: row.tipo_despesa,
      fornecedor_nome: row.fornecedor_nome ?? "",
      descricao: row.descricao ?? "",
      obs_obra: row.obs_obra,
      ref: row.ref ?? "",
      parcelas: row.parcelas ?? "",
      forma_pgto: row.forma_pgto,
      conta_bancaria_id: row.conta_bancaria_id ?? "",
      status: row.status,
      valor: String(row.valor),
      observacao: row.observacao ?? "",
      origem_recurso: origemDosCampos(row),
      aplicar_em: row.aplicacao_destino_id ?? "",
    };
  }
  function openEdit(row: TransacaoEmpresaRich) {
    setAnexosPendentes([]);
    setEditId(row.id);
    setEditSnapshot(row);
    setForm(rowToForm(row));
    setModalOpen(true);
  }
  // Duplicar lançamento (RF 23-jul): abre o modal de NOVO já preenchido com os
  // dados do existente — a Lola ajusta só a descrição (ou o que precisar) e salva.
  function openDuplicate(row: TransacaoEmpresaRich) {
    if (!podeEditar) return;
    setAnexosPendentes([]);
    setEditId(null);
    setEditSnapshot(null);
    setTipoSaida("global");
    // Banco inativo não vai para o lançamento novo (14-dez): a cópia levava o id
    // escondido — a tela mostrava "—" e o novo caía numa conta fora dos saldos.
    const novo = rowToForm(row);
    const inativo = novo.conta_bancaria_id
      ? bancosTodos.find((b) => b.id === novo.conta_bancaria_id && !b.ativa)
      : undefined;
    if (inativo) novo.conta_bancaria_id = "";
    setForm(novo);
    setModalOpen(true);
    if (inativo) {
      toast.warning("Escolha o banco", `O banco ${inativo.apelido?.trim() || inativo.nome} está inativo e não foi copiado. Escolha o banco deste novo lançamento e clique em Adicionar.`);
    } else {
      toast.info("Duplicando lançamento", "Revise os campos (ex.: descrição) e clique em Adicionar.");
    }
  }

  // Documentos escolhidos ANTES de salvar um lançamento novo: sobem depois que
  // ele existe. Cada falha aparece; o resumo só conta o que o servidor confirmou.
  async function enviarPendentes(lancamentoId: string, destino = "") {
    const fila = anexosPendentes;
    setAnexosPendentes([]);
    if (fila.length === 0) return;
    let ok = 0;
    for (const p of fila) {
      try {
        await enviarAnexo("empresa", lancamentoId, p.tipos, p.arquivo);
        ok++;
      } catch (e: unknown) {
        toast.error("Documento não enviado", `${(e as Error).message ?? String(e)} Abra o lançamento e anexe de novo.`);
      }
    }
    if (ok > 0) {
      toast.success(ok === 1 ? "Documento anexado" : `${ok} documentos anexados`, destino ? `Anexado${ok === 1 ? "" : "s"} ${destino}.` : undefined);
      await fetchData();
    }
  }

  async function handleSave() {
    if (!podeEditar) return;
    // Saída DETALHADA (conta 2.8): grava no detalhado por sócio (transacoes_socio),
    // não em transacoes_empresa — o global é consolidado depois na tela Distribuição.
    if (salvandoDetalhada) {
      if (!form.data || !form.valor || !dlSocioId || !dlClassif || !form.descricao) {
        toast.warning("Campos obrigatórios", "Sócio, classificação, descrição, vencimento e valor são obrigatórios na saída detalhada.");
        return;
      }
      const contaSel = contasSocio.find((c) => c.id === dlContaSocioId);
      const payload: TransacaoSocioInsert = {
        data: `${form.data.slice(0, 7)}-01`,      // competência = mês do vencimento
        socio_id: dlSocioId,
        classificacao_pessoal: dlClassif,
        descricao: form.descricao,
        conta_bancaria_socio_id: dlContaSocioId || null,
        conta_bancaria_socio_nome: contaSel?.nome ?? null,
        valor: Math.abs(Number(form.valor)),
        // O campo "Vencimento" do modal é o vencimento da DESPESA; a Data do
        // Repasse é definida depois, na tela Distribuição (ajuste 23-jul).
        data_vencimento: null,
        data_vencimento_despesa: form.data,
        status: dlStatus,
        observacao: form.observacao || null,
        origem_planilha: null,
        created_by: null,
      };
      setSaving(true);
      try {
        await criarDetalhado(payload);
        toast.success(
          "Saída detalhada criada",
          "Lançada no detalhado por sócio. Acompanhe e consolide o repasse na tela Distribuição de Lucro.",
        );
        setModalOpen(false);
      } catch (e: unknown) {
        toast.error("Não foi possível criar a saída detalhada", (e as Error).message ?? String(e));
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!form.data || !form.conta_contabil_cod || !form.centro_custo_cod || !form.valor) return;
    setSaving(true);
    try {
      // Fornecedor digitado vira cadastro (id) automaticamente (RF 23-jul).
      let fornecedorId: string | null = null;
      let fornecedorNome: string | null = form.fornecedor_nome.trim() || null;
      if (fornecedorNome) {
        const f = await garantirFornecedor(fornecedorNome, fornecedores);
        if (f) {
          fornecedorId = f.id;
          fornecedorNome = f.nome;
          if (!fornecedores.some((x) => x.id === f.id)) {
            setFornecedores(await listarFornecedores().catch(() => fornecedores));
          }
        }
      }

      const payload: TransacaoEmpresaInsert = {
        data: form.data,
        data_emissao: form.data_emissao || null,
        conta_contabil_cod: form.conta_contabil_cod,
        centro_custo_cod: form.centro_custo_cod,
        tipo_despesa: form.tipo_despesa,
        fornecedor_id: fornecedorId,
        fornecedor_nome: fornecedorNome,
        descricao: form.descricao || null,
        obs_obra: form.obs_obra,
        ref: form.ref || null,
        parcelas: form.parcelas.trim() || null,
        forma_pgto: form.forma_pgto,
        conta_bancaria_id: form.conta_bancaria_id || null,
        status: form.status,
        valor: Number(form.valor),
        observacao: form.observacao || null,
        // Origem do recurso (0068): sem a migration, só o "pago pelo saldo".
        ...(suportaOrigem
          ? camposDaOrigem(form.origem_recurso)
          : { dispensa_resgate: form.origem_recurso === ORIGEM_SALDO_DA_CONTA }),
        // Aplicação automática (0069): só na saída da corrente em Aplicações
        // Financeiras; fora disso o destino é limpo (a entrada some junto).
        // Até 24-nov isto estava no payload do detalhado (transacoes_socio), por
        // engano: o destino nunca era gravado aqui (Adri, 24-nov).
        ...(suportaAplicacao
          ? { aplicacao_destino_id: ehAplicacaoCorrente && form.aplicar_em ? form.aplicar_em : null }
          : {}),
        origem_planilha: null,
        created_by: null,
      };

      // Persistência em dois modos: normal e "forçado" (0046 — pula só a
      // validação de saldo do Invest, depois que o usuário confirma no modal).
      const persistir = async (forcado: boolean) => {
        if (editId) {
          if (forcado) await atualizarTransacaoSemSaldoInvest(editId, payload);
          else await atualizarTransacaoEmpresa(editId, payload);
          // Mantém a autossoma correta se o lançamento editado estiver selecionado.
          if (selectedValores.has(editId)) {
            const novoValor = Number(form.valor);
            setSelectedValores((prev) => new Map(prev).set(editId, novoValor));
          }
          // Atualiza o snapshot da TAG (painel flutuante) se estiver tagueado.
          if (tags.has(editId)) {
            setTags((prev) => {
              const atual = prev.get(editId);
              if (!atual) return prev;
              return new Map(prev).set(editId, {
                ...atual,
                data: form.data,
                descricao: form.descricao || null,
                fornecedor: fornecedorNome,
                valor: Number(form.valor),
              });
            });
          }
          // Desfazer (RF 31-jul): regrava o snapshot capturado no openEdit.
          if (editSnapshot) {
            const anterior = editSnapshot;
            toast.desfazer("Lançamento atualizado", "Você tem 8 segundos para voltar ao valor anterior.", async () => {
              await desfazerEdicao("transacoes_empresa", anterior);
              await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
              toast.info("Edição desfeita", "O lançamento voltou como estava.");
            });
          } else {
            toast.success("Lançamento atualizado");
          }
        } else {
          // LANÇAMENTOS PARCELADOS (RF 23-jul): "3" gera 1/3..3/3; "2/6" gera
          // 2/6..6/6 — uma parcela por mês, mesmo valor, vencimentos mensais.
          const serie = parseParcelas(form.parcelas);
          if (serie && serie.total > serie.inicio) {
            const lote: TransacaoEmpresaInsert[] = [];
            for (let i = serie.inicio; i <= serie.total; i++) {
              lote.push({
                ...payload,
                data: addMeses(form.data, i - serie.inicio),
                parcelas: `${i}/${serie.total}`,
              });
            }
            const resumoParcelas =
              `Parcelas ${serie.inicio}/${serie.total} a ${serie.total}/${serie.total}, vencendo mês a mês a partir de ${formatDate(form.data)}.`;
            if (forcado) {
              // O caminho "Executar mesmo assim" não devolve os ids — sem ids
              // não há como desfazer com segurança, então só confirma.
              await criarTransacoesSemSaldoInvest(lote);
              toast.success(`${lote.length} parcelas geradas`, resumoParcelas);
              if (anexosPendentes.length) {
                toast.warning("Documentos não enviados", "Neste caminho o sistema não recebe as parcelas criadas: abra a parcela pelo lápis e anexe os documentos.");
              }
            } else {
              const criadas = await criarTransacoesEmpresaLote(lote);
              const ids = criadas.map((t) => t.id);
              // Documentos da fila vão para a 1ª parcela gerada.
              if (ids[0]) void enviarPendentes(ids[0], `à parcela ${serie.inicio}/${serie.total}`);
              toast.desfazer(`${lote.length} parcelas geradas`, resumoParcelas, async () => {
                await desfazerCriacao("transacoes_empresa", ids);
                await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
                toast.info("Parcelas removidas", `As ${ids.length} parcelas geradas foram apagadas.`);
              });
            }
          } else {
            const unico: TransacaoEmpresaInsert = {
              ...payload,
              parcelas: serie ? `${serie.inicio}/${serie.total}` : payload.parcelas,
            };
            if (forcado) {
              await criarTransacoesSemSaldoInvest([unico]);
              toast.success("Lançamento criado");
              if (anexosPendentes.length) {
                toast.warning("Documentos não enviados", "Neste caminho o sistema não recebe o lançamento criado: abra-o pelo lápis e anexe os documentos.");
              }
            } else {
              const criado = await criarTransacaoEmpresa(unico);
              void enviarPendentes(criado.id);
              toast.desfazer("Lançamento criado", "Você tem 8 segundos para desfazer.", async () => {
                await desfazerCriacao("transacoes_empresa", [criado.id]);
                await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
                toast.info("Criação desfeita", "O lançamento foi removido.");
              });
            }
          }
        }
        setModalOpen(false);
        await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
      };

      try {
        await persistir(false);
      } catch (e: unknown) {
        const msg = (e as Error).message ?? String(e);
        if (isErroSaldoInvest(msg)) {
          // Saldo do Invest insuficiente → vira confirmação (Cancelar /
          // Executar mesmo assim) em vez de bloquear direto (RF 24-jul tarde).
          setConfirmInvest({ mensagem: msg, executar: () => persistir(true) });
        } else {
          toast.error(editId ? "Não foi possível atualizar" : "Não foi possível criar", msg);
        }
      }
    } catch (e: unknown) {
      const msg = (e as Error).message ?? String(e);
      toast.error(editId ? "Não foi possível atualizar" : "Não foi possível criar", msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!podeEditar) return;
    if (!confirm("Excluir este lançamento?")) return;
    // Snapshot antes de apagar — é o que o "Desfazer" reinsere (mesmo id).
    const snapshot = rows.find((r) => r.id === id);
    try {
      await deletarTransacaoEmpresa(id);
      // Tira o excluído da seleção (se estava) para não somar/exportar fantasma.
      setSelectedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev); next.delete(id); return next;
      });
      setSelectedValores((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev); next.delete(id); return next;
      });
      removerTag(id);
      if (snapshot) {
        toast.desfazer("Lançamento excluído", "Você tem 8 segundos para recuperá-lo.", async () => {
          await desfazerExclusao("transacoes_empresa", [snapshot]);
          await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
          toast.info("Exclusão desfeita", "O lançamento foi restaurado.");
        });
      } else {
        toast.success("Lançamento excluído");
      }
      await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
    } catch (e: unknown) {
      toast.error("Não foi possível excluir", (e as Error).message ?? String(e));
    }
  }

  // ---- status direto na tela (1 linha) — padrão da Distribuição (RF 23-jul) ----
  async function mudarStatusInline(row: TransacaoEmpresaRich, status: StatusAramburu) {
    if (!podeEditar) return;
    const statusAnterior = row.status;
    const concluir = async () => {
      toast.desfazer(
        "Status atualizado",
        `${row.descricao ?? "Lançamento"}: ${getStatusLabel(status)}.`,
        async () => {
          await desfazerStatusEmMassa("transacoes_empresa", [{ id: row.id, status: statusAnterior }]);
          await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
          toast.info("Status revertido", `Voltou para ${getStatusLabel(statusAnterior)}.`);
        },
      );
      await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
    };
    try {
      await atualizarTransacaoEmpresa(row.id, { status });
      await concluir();
    } catch (e: unknown) {
      const msg = (e as Error).message ?? String(e);
      if (isErroSaldoInvest(msg)) {
        // Confirmação em vez de bloqueio (0046).
        setConfirmInvest({
          mensagem: msg,
          executar: async () => {
            await atualizarTransacaoSemSaldoInvest(row.id, { status });
            await concluir();
          },
        });
        await fetchData(); // o select volta ao status real enquanto decide
      } else {
        toast.error("Não foi possível mudar o status", msg);
        await fetchData(); // recarrega para o select voltar ao status real
      }
    }
  }

  // ---- status em massa dos selecionados (RF 23-jul) ----
  async function aplicarStatusEmMassa() {
    if (!podeEditar) return;
    if (!bulkStatus || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    const status = bulkStatus as StatusAramburu;
    // Status de cada linha ANTES da aplicação — é o que o "Desfazer" restaura.
    // Desde 04-set a seleção pode cobrir todas as páginas do filtro, então o
    // snapshot vem do banco; se a consulta falhar, fica o da página (parcial).
    const anterioresPagina = rows
      .filter((r) => selectedIds.has(r.id))
      .map((r) => ({ id: r.id, status: r.status as string }));
    const anteriores = anterioresPagina.length === ids.length
      ? anterioresPagina
      : await obterStatusPorIds(ids).catch(() => anterioresPagina);
    const concluir = async (n: number) => {
      const resumo = `${n} lançamento${n === 1 ? "" : "s"} atualizado${n === 1 ? "" : "s"} para "${getStatusLabel(status)}".`;
      if (anteriores.length > 0) {
        toast.desfazer("Status aplicado", resumo, async () => {
          await desfazerStatusEmMassa("transacoes_empresa", anteriores);
          await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
          toast.info("Status revertido", `${anteriores.length} lançamento${anteriores.length === 1 ? "" : "s"} voltou ao status anterior.`);
        });
      } else {
        toast.success("Status aplicado", resumo);
      }
      limparSelecao();
      setBulkStatus("");
      setBulkCampo("");
      await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
    };
    setBulkBusy(true);
    try {
      const n = await atualizarStatusEmMassa(ids, status);
      await concluir(n);
    } catch (e: unknown) {
      const msg = (e as Error).message ?? String(e);
      if (isErroSaldoInvest(msg)) {
        // Confirmação em vez de bloqueio (0046).
        setConfirmInvest({
          mensagem: msg,
          executar: async () => {
            const n = await atualizarStatusEmMassaSemSaldoInvest(ids, status);
            await concluir(n);
          },
        });
      } else {
        toast.error("Não foi possível aplicar o status", msg);
      }
    } finally {
      setBulkBusy(false);
    }
  }

  // ---- origem do recurso em massa (0068) ----
  // "Essa identificação deverá funcionar tanto para os lançamentos individuais
  // quanto para as programações em lote" (Adri, 30-out): no 1º dia útil ela marca
  // de uma vez os títulos cobertos pelo resgate global do Fundo Empresarial.
  async function aplicarOrigemEmMassa() {
    if (!podeEditar || !sicrediCorrente || bulkOrigem === SEM_ORIGEM_ESCOLHIDA || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    const origem = bulkOrigem;
    const rotulo = opcoesOrigem.find((o) => o.value === origem)?.label ?? "";
    setBulkBusy(true);
    try {
      // Origem de cada linha ANTES — é o que o "Desfazer" restaura.
      const anteriores = await obterOrigensPorIds(ids);
      const n = await aplicarOrigemRecursoEmMassa(ids, origem, sicrediCorrente.id);
      const fora = ids.length - n;
      if (n === 0) {
        toast.info("Nada a alterar", "A origem do recurso vale só para saídas da conta Sicredi, fora do cartão.");
      } else {
        const resumo = `${n} saída${n === 1 ? "" : "s"} da conta Sicredi com origem "${rotulo}".`
          + (fora > 0 ? ` ${fora} selecionado${fora === 1 ? "" : "s"} de outra conta, entrada ou cartão não mudou.` : "");
        toast.desfazer("Origem aplicada", resumo, async () => {
          await restaurarOrigens(anteriores);
          await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
          toast.info("Origem revertida", "Os lançamentos voltaram à origem anterior.");
        });
      }
      setBulkOrigem(SEM_ORIGEM_ESCOLHIDA);
      setBulkCampo("");
      await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
    } catch (e: unknown) {
      toast.error("Não foi possível aplicar a origem", (e as Error).message ?? String(e));
    } finally {
      setBulkBusy(false);
    }
  }

  // ---- banco / vencimento em massa (Adri, 30-out) ----
  async function aplicarCampoSelecionados(campo: CampoEmMassa) {
    if (!podeEditar || selectedIds.size === 0) return;
    const valor = campo === "data" ? bulkVencimento : campo === "ref" ? bulkRef.trim() : bulkBanco;
    if (!valor) return;
    const ids = Array.from(selectedIds);
    const banco = bancos.find((x) => x.id === valor);
    const rotulo = campo === "data"
      ? `vencimento ${formatDate(valor)}`
      : campo === "ref" ? `referência "${valor}"`
      : `banco ${banco?.apelido || banco?.nome || ""}`;
    setBulkBusy(true);
    try {
      const r = await aplicarCampoEmMassa(ids, campo, valor);
      const um = r.automaticos === 1;
      const tipos = r.tiposAutomaticos.join(", ");
      const extra = r.automaticos > 0
        ? ` ${r.automaticos} lançamento${um ? "" : "s"} automático${um ? "" : "s"} (${tipos}) ${um ? "ficou como estava" : "ficaram como estavam"} — o sistema cuida dele${um ? "" : "s"}.`
        : "";
      if (r.alterados === 0) {
        // Só diz "já estavam" quando algum selecionado de fato já tinha o valor —
        // antes dizia isso mesmo quando TODOS eram automáticos (Adri, 24-nov).
        const msg = r.jaIguais > 0
          ? `Os selecionados já estavam com ${rotulo}.${extra}`
          : r.automaticos > 0
            ? `${um ? "O selecionado é um lançamento automático" : "Os selecionados são lançamentos automáticos"} (${tipos}) — o sistema cuida ${um ? "dele" : "deles"}, então não ${um ? "muda" : "mudam"} em lote.`
            : "Nenhum lançamento foi alterado — confira se você tem permissão para editá-los.";
        toast.info("Nada a alterar", msg);
      } else {
        const resumo = `${r.alterados} lançamento${r.alterados === 1 ? "" : "s"} com ${rotulo}.${extra}`;
        toast.desfazer(campo === "data" ? "Vencimento aplicado" : campo === "ref" ? "Referência aplicada" : "Banco aplicado", resumo, async () => {
          await restaurarCampoEmMassa(campo, r.anteriores);
          await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
          toast.info("Alteração revertida", "Os lançamentos voltaram ao valor anterior.");
        });
      }
      limparSelecao();
      setBulkCampo(""); setBulkBanco(""); setBulkVencimento(""); setBulkRef("");
      await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
    } catch (e: unknown) {
      toast.error("Não foi possível aplicar a alteração", (e as Error).message ?? String(e));
    } finally {
      setBulkBusy(false);
    }
  }

  // ---- descrição em lote: trocar um texto por outro (docx 11.12, item 2.1) ----
  async function aplicarDescricaoEmMassa() {
    if (!podeEditar || selectedIds.size === 0 || !bulkDe) return;
    const de = bulkDe;
    const para = bulkPara;
    setBulkBusy(true);
    try {
      const r = await substituirDescricaoEmMassa(Array.from(selectedIds), de, para);
      if (r.alterados === 0) {
        toast.info("Nada a alterar", `Nenhum dos selecionados tem "${de}" na descrição (a busca diferencia maiúsculas; linhas automáticas ficam de fora).`);
      } else {
        toast.desfazer("Descrição alterada",
          `${r.alterados} lançamento${r.alterados === 1 ? "" : "s"}: "${de}" → "${para}".`,
          async () => {
            await restaurarDescricoes(r.anteriores);
            await fetchData();
            toast.info("Alteração revertida", "As descrições voltaram ao texto anterior.");
          });
      }
      limparSelecao();
      setBulkCampo(""); setBulkDe(""); setBulkPara("");
      await fetchData();
    } catch (e: unknown) {
      toast.error("Não foi possível alterar as descrições", (e as Error).message ?? String(e));
    } finally {
      setBulkBusy(false);
    }
  }

  // ---- mesmo valor em todos os selecionados (Adri, 21-dez) ----
  async function aplicarValorSelecionados() {
    const valor = Math.abs(Number(bulkValor));
    if (!podeEditar || selectedIds.size === 0 || !(valor > 0)) return;
    setBulkBusy(true);
    try {
      const r = await aplicarValorEmMassa(Array.from(selectedIds), valor);
      const um = r.automaticos === 1;
      const extra = r.automaticos > 0
        ? ` ${r.automaticos} lançamento${um ? "" : "s"} automático${um ? "" : "s"} (${r.tiposAutomaticos.join(", ")}) ${um ? "ficou como estava" : "ficaram como estavam"} — o sistema cuida dele${um ? "" : "s"}.`
        : "";
      if (r.alterados === 0) {
        toast.info("Nada a alterar", r.jaIguais > 0
          ? `Os selecionados já estavam com ${formatCurrency(valor)}.${extra}`
          : `Os selecionados são lançamentos automáticos — o sistema cuida deles.${extra}`);
      } else {
        toast.desfazer("Valor aplicado",
          `${r.alterados} lançamento${r.alterados === 1 ? "" : "s"} com ${formatCurrency(valor)} (saídas continuam saídas).${extra}`,
          async () => {
            await restaurarValoresEmMassa(r.anteriores);
            await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
            toast.info("Alteração revertida", "Os lançamentos voltaram ao valor anterior.");
          });
      }
      limparSelecao();
      setBulkCampo(""); setBulkValor("");
      await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
    } catch (e: unknown) {
      toast.error("Não foi possível aplicar o valor", (e as Error).message ?? String(e));
    } finally {
      setBulkBusy(false);
    }
  }

  const bulkPronto = (bulkCampo === "status" && !!bulkStatus)
    || (bulkCampo === "valor" && Math.abs(Number(bulkValor)) > 0)
    || (bulkCampo === "ref" && !!bulkRef.trim())
    || (bulkCampo === "banco" && !!bulkBanco)
    || (bulkCampo === "vencimento" && !!bulkVencimento)
    || (bulkCampo === "origem" && bulkOrigem !== SEM_ORIGEM_ESCOLHIDA)
    || (bulkCampo === "descricao" && !!bulkDe && bulkDe !== bulkPara);

  function aplicarAlteracaoEmMassa() {
    if (bulkCampo === "status") return aplicarStatusEmMassa();
    if (bulkCampo === "banco") return aplicarCampoSelecionados("conta_bancaria_id");
    if (bulkCampo === "vencimento") return aplicarCampoSelecionados("data");
    if (bulkCampo === "ref") return aplicarCampoSelecionados("ref");
    if (bulkCampo === "origem") return aplicarOrigemEmMassa();
    if (bulkCampo === "descricao") return aplicarDescricaoEmMassa();
    if (bulkCampo === "valor") return aplicarValorSelecionados();
  }

  // ---- exclusão em massa dos selecionados (RF 24-jul) ----
  async function excluirSelecionados() {
    if (!podeEditar) return;
    const n = selectedIds.size;
    if (n === 0) return;
    const alvo = n === 1 ? "o lançamento selecionado" : `os ${n} lançamentos selecionados`;
    if (!confirm(`Excluir ${alvo}? Você ainda terá 8 segundos para desfazer.`)) return;
    // Snapshots antes de apagar — o "Desfazer" reinsere com os mesmos ids.
    // Desde 04-set a seleção pode cobrir todas as páginas do filtro: o que não
    // está na página vem do banco (se falhar, o desfazer fica parcial).
    const snapshotsPagina = rows.filter((r) => selectedIds.has(r.id));
    setBulkDeleteBusy(true);
    try {
      const snapshots = snapshotsPagina.length === n
        ? snapshotsPagina
        : await listarTransacoesParaExport({ transacaoIds: Array.from(selectedIds), cap: SELECAO_FILTRO_CAP })
            .then((r) => r.rows)
            .catch(() => snapshotsPagina);
      const excluidos = await deletarTransacoesEmpresaEmMassa(Array.from(selectedIds));
      if (excluidos < n) {
        toast.warning("Exclusão parcial", `${excluidos} de ${n} lançamentos excluídos — os demais podem estar protegidos (permissão).`);
      } else if (snapshots.length > 0) {
        toast.desfazer(
          "Lançamentos excluídos",
          `${excluidos} lançamento${excluidos === 1 ? "" : "s"} excluído${excluidos === 1 ? "" : "s"} de uma vez. Você tem 8 segundos para recuperá-los.`,
          async () => {
            await desfazerExclusao("transacoes_empresa", snapshots);
            await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
            toast.info("Exclusão desfeita", `${snapshots.length} lançamento${snapshots.length === 1 ? "" : "s"} restaurado${snapshots.length === 1 ? "" : "s"}.`);
          },
        );
      } else {
        toast.success("Lançamentos excluídos", `${excluidos} lançamento${excluidos === 1 ? "" : "s"} excluído${excluidos === 1 ? "" : "s"} de uma vez.`);
      }
      // Tira os excluídos das tags também (se estavam tagueados).
      setTags((prev) => {
        let mudou = false;
        const next = new Map(prev);
        selectedIds.forEach((id) => { if (next.delete(id)) mudou = true; });
        return mudou ? next : prev;
      });
      limparSelecao();
      await Promise.all([fetchData(), fetchSaldos(), fetchIndicadores()]);
    } catch (e: unknown) {
      toast.error("Não foi possível excluir os selecionados", (e as Error).message ?? String(e));
    } finally {
      setBulkDeleteBusy(false);
    }
  }

  /**
   * Lança (ou adota) a linha "Provisionado DV" do mês e liga a manutenção
   * automática dela no banco — migration 0054.
   */
  async function gerarSaldoDvDoMes() {
    if (!podeEditar) return;
    setDvGerando(true);
    try {
      const id = await gerarLinhaSaldoDv(dvMes);
      const [resumo] = await Promise.all([
        obterResumoDespesaVariavel(dvAno),
        fetchData(),
        fetchIndicadores(),
        fetchSaldos(),
      ]);
      setDvResumo(resumo);
      if (id) {
        toast.success(
          `Saldo de ${mesHumano(dvMes)} lançado no Financeiro`,
          "A linha Provisionado DV do mês passa a acompanhar o saldo sozinha: cada Despesa Variável debita, cada lançamento positivo credita.",
        );
      } else {
        // Mês estourado: a linha do sistema não fica em R$ 0,00 no Financeiro.
        toast.info(
          `${mesHumano(dvMes)} não tem saldo a programar`,
          `A competência já passou do teto de ${formatCurrency(dvResumo?.limiteMensal ?? 0)}, então não existe linha de saldo para lançar. Quando sobrar limite (por um estorno, ou em outra competência), ela aparece sozinha.`,
        );
      }
    } catch (e: unknown) {
      const msg = (e as Error).message ?? String(e);
      toast.error(
        "Não foi possível lançar o saldo",
        /fn_dv_gerar_linha|does not exist|schema cache/i.test(msg)
          ? "A migration 0054 ainda não foi aplicada neste banco."
          : msg,
      );
    } finally {
      setDvGerando(false);
    }
  }

  // Copia as TAGs para a seleção — libera tudo que a seleção já sabe fazer:
  // Exportar PDF/XLSX, Gerar relatório (capa), status em massa, autossoma.
  function selecionarTagueados() {
    if (tags.size === 0) return;
    setSelectedIds(new Set(tags.keys()));
    setSelectedValores(new Map(Array.from(tags.values(), (t) => [t.id, t.valor])));
    setTagPanelOpen(false);
    toast.info(
      "Tagueados na seleção",
      `${tags.size} lançamento${tags.size === 1 ? "" : "s"} selecionado${tags.size === 1 ? "" : "s"} — use Exportar PDF/XLSX ou Gerar relatório (capa) aí em cima.`,
    );
  }

  // ---- render ----
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0f1f1c]">Financeiro</h1>
          <p className="text-sm text-stone-500">
            Lançamentos da Agropecuária Aramburu — espelho da planilha {`"Aramburu_Mensal"`}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {/* Competência no header — multi-seleção com checkbox (17-ago) */}
          <label className="flex items-center gap-1.5 text-xs text-stone-500"
            title="Competência (mês de referência) da listagem, exportações e relatórios. Marque quantas quiser e clique em Aplicar; nenhuma marcada = todas.">
            Competência
            <CompetenciaMultiSelect
              className="w-40"
              options={mesesCompetencia}
              value={filterCompetencias}
              onChange={(v) => { setFilterCompetencias(v); setPage(1); }}
            />
          </label>
          {/* Conferência do Sicredi (pedido 04-ago) — "o Sicredi tem que zerar" */}
          <Button variant="outline" size="sm" onClick={() => setConferenciaOpen(true)}
            title="Confere mês a mês se toda saída do Sicredi tem o resgate equivalente entrando do Invest">
            <Scale size={14} /> Conferência Sicredi
          </Button>
          {/* RF 20-ago: um único botão "Exportar". Os campos e o formato
              (PDF ou XLSX) são escolhidos dentro do CamposExportModal. */}
          <Button variant="outline" size="sm" onClick={() => setCamposExportOpen(true)}
            loading={exportandoPdf || exportandoXlsx} disabled={exportandoPdf || exportandoXlsx}
            title="Escolhe os campos e o formato (PDF ou XLSX) dos lançamentos selecionados ou filtrados">
            <FileDown size={14} /> {selectedIds.size > 0 ? `Exportar (${selectedIds.size})` : "Exportar"}
          </Button>
          <Button variant="outline" size="sm" onClick={abrirEscopo}
            title="Gera o relatório (Capa/Contábil via PDFMonkey) a partir dos filtros ou da seleção">
            <FileText size={14} /> {selectedIds.size > 0 ? `Gerar (${selectedIds.size} selecionados)` : "Gerar relatório"}
          </Button>
          <LinkModulo href="/dashboard/relatorios" semAcesso="ocultar">
            <Button variant="ghost" size="sm">Relatórios PDF</Button>
          </LinkModulo>
          {podeEditar && <Button size="sm" onClick={openNew}><Plus size={14} /> Nova Transação</Button>}
        </div>
      </div>

      {/* Resumo dos saldos bancários (RF 23-jul) */}
      {saldosBanco.length > 0 && (
        <div className="rounded-xl border border-stone-200 bg-white shadow-sm px-4 py-3">
          <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-2 flex items-center gap-1">
            <Wallet size={11} /> Saldos por banco
          </p>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {saldosBanco.map((b) => {
              const saldo = Number(b.saldo_atual);
              return (
                <button key={b.conta_bancaria_id} type="button" onClick={() => setBancoModal(b)}
                  className="flex items-center gap-2 rounded-lg -mx-1.5 px-1.5 py-0.5 text-left hover:bg-stone-50 cursor-pointer"
                  title={`${b.banco_nome} — clique para ver os últimos lançamentos`}>
                  <BankLogo banco={b.banco_instituicao} apelido={b.banco_apelido} size={22} />
                  <div className="leading-tight">
                    <p className="text-[10px] text-stone-400">{b.banco_apelido ?? b.banco_nome}</p>
                    <p className={`text-sm font-bold tabular-nums ${saldo > 0 ? "text-emerald-700" : saldo < 0 ? "text-red-600" : "text-stone-400"}`}>
                      {formatCurrency(saldo)}
                    </p>
                  </div>
                </button>
              );
            })}
            <div className="flex items-center gap-2 pl-4 border-l border-stone-100 ml-auto">
              <div className="leading-tight text-right">
                <p className="text-[10px] text-stone-400 uppercase">Total geral</p>
                <p className="text-sm font-bold tabular-nums text-stone-800">
                  {formatCurrency(saldosBanco.reduce((s, b) => s + Number(b.saldo_atual), 0))}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cards do topo: rótulo e quantidade, no visual de sempre (16 e 18-dez). Total e
          relação ficam no resumo que abre no clique. A grade segue a largura da ÁREA
          (container), não a da tela: o menu lateral abre e fecha. */}
      {indicadores && (
        <div className="@container">
        <div className="grid grid-cols-2 @2xl:grid-cols-4 @min-[74rem]:grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,1.3fr)] gap-3">
          {indicadorCards.map((c) => (
            <CardIndicador key={c.key} icon={c.icon} iconClass={c.iconClass} labelClass={c.labelClass} label={c.label}
              help={`${formatCurrency(c.total)} · ${c.help}`} onClick={() => abrirCardIndicador(c)}>
              <QtdCard qtd={c.qtd} unidade={c.unidade} />
            </CardIndicador>
          ))}

          {/* Contas pagas (docx 11.12, item 1.8) — segue a competência do topo. */}
          <CardIndicador
            icon={<CheckCircle2 size={15} />} iconClass="bg-emerald-50 text-emerald-600" labelClass="text-emerald-700"
            label={`Contas pagas · ${competenciaContasPagas}`}
            help={`Saídas com status Pago ${filterCompetencias.length ? `na competência ${filterCompetencias.map(mesHumano).join(", ")}` : "em todas as competências"}${contasPagas ? `: ${formatCurrency(Math.abs(contasPagas.total))}` : ""}. Acompanha o filtro Competência lá em cima. Clique para ver o resumo e filtrar a lista.`}
            onClick={abrirContasPagas}
          >
            {contasPagas === null
              ? <Loader2 size={13} className="inline-block animate-spin text-stone-300" />
              : <QtdCard qtd={contasPagas.qtd} unidade="conta" />}
          </CardIndicador>

          {/* Despesa Variável (RF 31-jul) — aqui o número é o saldo, não uma quantidade.
              Clique abre o histórico mensal do ano. */}
          <CardIndicador
            icon={<BarChart3 size={15} />} iconClass="bg-sky-50 text-sky-600" labelClass="text-sky-700"
            label={`Despesa Variável · ${mesHumano(dvMes)}`}
            help={
              `Saldo de Despesas Variáveis da competência ${mesHumano(dvMes)}: limite mensal ` +
              `${formatCurrency(dvResumo?.limiteMensal ?? 0)} − utilizado ${formatCurrency(dvUtilizadoMes)}. ` +
              `Considera os lançamentos com Tipo de Despesa "Despesas Variáveis" nos status A pagar, Pago e ` +
              `Provisionado (a linha consolidada "Provisionado DV" é o próprio saldo e não entra na conta). ` +
              `Clique para ver o histórico mês a mês.`
            }
            onClick={() => setDvOpen(true)}
          >
            <span className="font-normal text-stone-400">saldo</span>{" "}
            <span className={`whitespace-nowrap ${dvSaldoMes < 0 ? "text-red-600" : "text-emerald-700"}`}>{formatCurrency(dvSaldoMes)}</span>
          </CardIndicador>
        </div>
        </div>
      )}

      {resumoCard && <ResumoCardModal key={resumoCard.key} resumo={resumoCard} onClose={() => setResumoCard(null)} />}

      <BancoDetalheModal banco={bancoModal} onClose={() => setBancoModal(null)} />

      {/* Histórico de Despesas Variáveis (RF 31-jul) */}
      <Modal open={dvOpen} onClose={() => setDvOpen(false)} title="Despesas Variáveis" size="lg">
        <div className="px-6 pt-4 flex items-center gap-3">
          <span className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center bg-emerald-50 text-emerald-600">
            <BarChart3 size={17} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-stone-800">Histórico mensal</p>
            <p className="text-xs text-stone-500">
              Limite de {formatCurrency(dvResumo?.limiteMensal ?? 0)} por mês · ano {dvAno}
            </p>
          </div>
          <select
            value={dvAno}
            onChange={(e) => setDvAno(e.target.value)}
            className="ml-auto h-8 rounded-lg border border-stone-200 px-2 text-xs bg-white"
            aria-label="Ano do histórico"
          >
            {dvAnos.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <div className="p-4">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-stone-800 text-white">
                {["Mês", "Utilizado (R$)", "Saldo do mês (R$)", "Saldo acumulado (R$)"].map((h, i) => (
                  <th key={h} className={`px-3 py-2 font-semibold uppercase tracking-wide ${i === 0 ? "text-left" : "text-right"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(dvResumo?.meses ?? []).map((m) => (
                <tr key={m.mes} className={`border-b border-stone-50 ${m.mes === dvMes ? "bg-accent-50/60" : ""}`}>
                  <td className="px-3 py-2 text-stone-700 font-medium whitespace-nowrap">
                    <CalendarDays size={11} className="inline-block mr-1.5 text-stone-400" />
                    {NOME_MES[Number(m.mes.slice(5)) - 1]}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-stone-700">{formatCurrency(m.utilizado)}</td>
                  <td className={`px-3 py-2 text-right tabular-nums font-medium ${m.saldo < 0 ? "text-red-600" : "text-emerald-700"}`}>
                    {formatCurrency(m.saldo)}
                  </td>
                  <td className={`px-3 py-2 text-right tabular-nums ${m.saldoAcumulado < 0 ? "text-red-600" : "text-emerald-700"}`}>
                    {formatCurrency(m.saldoAcumulado)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-3 rounded-xl bg-emerald-50/60 border border-emerald-100 px-4 py-3 flex flex-wrap items-center gap-x-10 gap-y-2">
            <span className="leading-tight">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">Total utilizado</p>
              <p className="text-base font-bold tabular-nums text-stone-800">
                {formatCurrency(dvResumo?.totalUtilizado ?? 0)}
              </p>
            </span>
            <span className="leading-tight">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">Saldo disponível no ano</p>
              <p className={`text-base font-bold tabular-nums ${(dvResumo?.saldoAno ?? 0) < 0 ? "text-red-600" : "text-emerald-700"}`}>
                {formatCurrency(dvResumo?.saldoAno ?? 0)}
              </p>
            </span>
          </div>
          {/* Linha automática do saldo (17-ago) — a resposta ao "o sistema vai
              debitando automático desse valor conforme as despesas variáveis
              forem sendo lançadas?". Passa a ir, a partir daqui. */}
          {podeEditar && (
            <div className="mt-3 rounded-xl border border-stone-200 bg-white px-4 py-3 flex items-start justify-between gap-4 flex-wrap">
              <div className="text-xs text-stone-600 max-w-xl space-y-1">
                <p className="font-semibold text-stone-800">
                  Lançar o saldo de {mesHumano(dvMes)} no Financeiro (Provisionado DV)
                </p>
                <p className="leading-relaxed">
                  Cria no Financeiro a linha <b>Provisionado DV</b> do mês e passa a mantê-la igual ao
                  <b> saldo</b> ({formatCurrency(dvResumo?.limiteMensal ?? 0)} − o que já foi usado). A partir daí
                  cada Despesa Variável nova <b>debita sozinha</b>, e um lançamento positivo (devolução, reembolso)
                  <b> credita de volta</b> — sem precisar editar a linha à mão.
                </p>
                <p className="text-[11px] text-stone-400">
                  Se o mês já tem uma linha Provisionado DV, ela é <b>adotada</b> (não duplica) — inclusive
                  a que veio da planilha. Se a competência já passou do teto, não há saldo a programar e a
                  linha não é criada. Vale só para <b>{mesHumano(dvMes)}</b>: para o ano inteiro de uma vez,
                  use <b>Provisionamento Anual → Espelhar ano</b>.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                loading={dvGerando}
                disabled={dvGerando}
                onClick={gerarSaldoDvDoMes}
                title="Cria (ou adota) a linha Provisionado DV do mês e liga a atualização automática"
              >
                <Layers size={14} /> Lançar/atualizar saldo
              </Button>
            </div>
          )}

          <p className="mt-2 text-[11px] text-stone-400 text-center">
            Orçamento mensal programado: {formatCurrency(dvResumo?.limiteMensal ?? 0)} · ajustável em
            Configurações → Automações
          </p>
        </div>
      </Modal>

      {/* Tabela */}
      <Card>
        <CardHeader className="flex-col items-start gap-3 lg:flex-row lg:items-center lg:gap-2">
          <CardTitle>Lançamentos</CardTitle>
          <div className="flex items-center gap-2 flex-wrap ml-auto">
            <div className="relative" title="Busca por descrição, fornecedor ou referência (NF / recibo / nº contrato)">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Buscar descrição, fornecedor, NF, recibo..."
                className="h-8 rounded-lg border border-stone-200 pl-8 pr-3 text-xs w-72 focus:outline-none focus:ring-1 focus:ring-accent-400"
              />
            </div>
            <MultiSelect
              className="w-40"
              value={filterStatus}
              onChange={(v) => { setFilterStatus(v as StatusAramburu[]); setPage(1); }}
              options={statusAtivos.map((e) => ({ value: e.codigo, label: e.label }))}
              placeholder="Todos os status"
              searchPlaceholder="Buscar status…"
              unitLabel="status"
            />
            <MultiSelect
              className="w-40"
              value={filterContaContabil}
              onChange={(v) => {
                setFilterContaContabil(v);
                // Dependência Conta ↔ Centro (RF 24-jul): descarta centros que
                // não pertencem mais às contas selecionadas.
                if (v.length) {
                  const validos = new Set(
                    filtroN3
                      .filter((c) => c.parent_codigo && v.includes(c.parent_codigo))
                      .map((c) => c.codigo),
                  );
                  setFilterCentroCusto((prev) => prev.filter((cod) => validos.has(cod)));
                }
                setPage(1);
              }}
              options={opcoesFiltro(filtroN2.map((c) => ({ value: c.codigo, label: `${c.codigo} – ${c.nome}`, inativo: !c.ativo })))}
              placeholder="Todas as contas"
              searchPlaceholder="Buscar conta…"
              emptyText="Nenhuma conta"
              unitLabel="contas"
            />
            <MultiSelect
              className="w-44"
              value={filterCentroCusto}
              onChange={(v) => { setFilterCentroCusto(v); setPage(1); }}
              options={opcoesFiltro(centrosFiltraveis.map((c) => ({ value: c.codigo, label: `${c.codigo} – ${c.nome}`, inativo: !c.ativo })))}
              placeholder="Todos os centros de custo"
              searchPlaceholder="Buscar centro de custo…"
              emptyText="Nenhum centro de custo"
              unitLabel="centros"
            />
            <MultiSelect
              className="w-36"
              value={filterBanco}
              onChange={(v) => { setFilterBanco(v); setPage(1); }}
              options={opcoesFiltro(bancosTodos.map((b) => ({ value: b.id, label: b.apelido ?? b.nome, inativo: !b.ativa })))}
              placeholder="Todos os bancos"
              searchPlaceholder="Buscar banco…"
              emptyText="Nenhum banco"
              unitLabel="bancos"
            />
            {/* Documentos (anexos — 0075): conferência dos sócios */}
            {anexosOk && (
              // Mesmo seletor dos outros filtros (Adri, 18-dez), mas com uma opção
              // por vez: marcar outra troca a anterior.
              <MultiSelect
                className="w-40"
                value={filterDocumento ? [filterDocumento] : []}
                onChange={(v) => { setFilterDocumento((v.at(-1) ?? "") as "" | FiltroDocumento); setPage(1); }}
                options={FILTRO_DOCUMENTO_OPTIONS}
                placeholder="Todos os documentos"
                searchPlaceholder="Buscar opção…"
                unitLabel="selecionada"
              />
            )}
            {/* Tipo de Despesa e Forma de Pagamento (RF 31-jul). A dupla
                "competência + Cartão de Crédito" é o recorte da FATURA do mês. */}
            <MultiSelect
              className="w-40"
              value={filterTipoDespesa}
              onChange={(v) => { setFilterTipoDespesa(v); setPage(1); }}
              options={TIPO_DESPESA_OPTIONS}
              placeholder="Todas as despesas"
              searchPlaceholder="Buscar tipo…"
              emptyText="Nenhum tipo"
              unitLabel="tipos"
            />
            <MultiSelect
              className="w-44"
              value={filterFormaPgto}
              onChange={(v) => { setFilterFormaPgto(v); setPage(1); }}
              options={FORMA_PGTO_OPTIONS}
              placeholder="Todas as formas de pgto"
              searchPlaceholder="Buscar forma de pgto…"
              emptyText="Nenhuma forma"
              unitLabel="formas"
            />
            {/* Período por VENCIMENTO (RF 23-jul: substitui o filtro de mês) */}
            <div
              className="flex items-center gap-1"
              title="Período pelo VENCIMENTO. Use a mesma data nos dois campos para um único dia."
            >
              <CalendarRange size={14} className="text-stone-400 shrink-0" />
              <span className="text-[10px] uppercase text-stone-400 font-medium">Venc.</span>
              <input
                type="date"
                value={filterDataDe}
                max={filterDataAte || undefined}
                aria-label="Vencimento de"
                onChange={(e) => { setFilterDataDe(e.target.value); setPage(1); }}
                className="h-8 rounded-lg border border-stone-200 px-2 text-xs"
              />
              <span className="text-stone-400 text-xs">até</span>
              <input
                type="date"
                value={filterDataAte}
                min={filterDataDe || undefined}
                aria-label="Vencimento até"
                onChange={(e) => { setFilterDataAte(e.target.value); setPage(1); }}
                className="h-8 rounded-lg border border-stone-200 px-2 text-xs"
              />
              {(filterDataDe || filterDataAte) && (
                <button
                  type="button"
                  onClick={() => { setFilterDataDe(""); setFilterDataAte(""); setPage(1); }}
                  className="text-stone-400 hover:text-stone-600 px-1 text-sm leading-none"
                  title="Limpar período de vencimento"
                  aria-label="Limpar período de vencimento"
                >
                  ×
                </button>
              )}
            </div>
            {/* Período por EMISSÃO (RF 23-jul) */}
            <div
              className="flex items-center gap-1"
              title="Período pela EMISSÃO da NF/documento."
            >
              <CalendarRange size={14} className="text-stone-400 shrink-0" />
              <span className="text-[10px] uppercase text-stone-400 font-medium">Emissão</span>
              <input
                type="date"
                value={filterEmissaoDe}
                max={filterEmissaoAte || undefined}
                aria-label="Emissão de"
                onChange={(e) => { setFilterEmissaoDe(e.target.value); setPage(1); }}
                className="h-8 rounded-lg border border-stone-200 px-2 text-xs"
              />
              <span className="text-stone-400 text-xs">até</span>
              <input
                type="date"
                value={filterEmissaoAte}
                min={filterEmissaoDe || undefined}
                aria-label="Emissão até"
                onChange={(e) => { setFilterEmissaoAte(e.target.value); setPage(1); }}
                className="h-8 rounded-lg border border-stone-200 px-2 text-xs"
              />
              {(filterEmissaoDe || filterEmissaoAte) && (
                <button
                  type="button"
                  onClick={() => { setFilterEmissaoDe(""); setFilterEmissaoAte(""); setPage(1); }}
                  className="text-stone-400 hover:text-stone-600 px-1 text-sm leading-none"
                  title="Limpar período de emissão"
                  aria-label="Limpar período de emissão"
                >
                  ×
                </button>
              )}
            </div>
            {/* Filtro por VALOR (magnitude R$ — RF 23-jul) */}
            <div className="flex items-center gap-1" title="Filtra pelo valor (em R$, ignora se é entrada ou saída).">
              <span className="text-[10px] uppercase text-stone-400 font-medium">R$</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                placeholder="de"
                value={filterValorMin}
                aria-label="Valor mínimo"
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => { setFilterValorMin(e.target.value); setPage(1); }}
                className="h-8 w-20 rounded-lg border border-stone-200 px-2 text-xs"
              />
              <span className="text-stone-400 text-xs">até</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                placeholder="até"
                value={filterValorMax}
                aria-label="Valor máximo"
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => { setFilterValorMax(e.target.value); setPage(1); }}
                className="h-8 w-20 rounded-lg border border-stone-200 px-2 text-xs"
              />
              {(filterValorMin || filterValorMax) && (
                <button
                  type="button"
                  onClick={() => { setFilterValorMin(""); setFilterValorMax(""); setPage(1); }}
                  className="text-stone-400 hover:text-stone-600 px-1 text-sm leading-none"
                  title="Limpar filtro de valor"
                  aria-label="Limpar filtro de valor"
                >
                  ×
                </button>
              )}
            </div>
            {/* Recorte "só o lado que sai" — ligado pelos cards de vencimento (17-ago) */}
            {filterSoNegativos && (
              <span
                className="h-8 inline-flex items-center gap-1.5 rounded-lg bg-red-50 border border-red-200 px-2 text-xs font-medium text-red-700"
                title="Mostrando apenas os valores negativos. Num par de resgate isso deixa só a linha da conta de investimento — a do SICREDI é o mesmo dinheiro entrando."
              >
                Só o lado que sai
                <button
                  type="button"
                  onClick={() => { setFilterSoNegativos(false); setPage(1); }}
                  className="text-red-400 hover:text-red-700 cursor-pointer"
                  aria-label="Mostrar também os valores positivos"
                  title="Mostrar também os valores positivos"
                >
                  ×
                </button>
              </span>
            )}
            {/* Recorte "só tagueados" ativo — chip visível junto dos filtros (RF 24-jul) */}
            {mostrarSoTagueados && (
              <span
                className="h-8 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2 text-xs font-medium text-amber-800"
                title="A tabela está mostrando apenas os lançamentos tagueados"
              >
                <Tag size={12} fill="currentColor" /> Só tagueados
                <button
                  type="button"
                  onClick={() => { setMostrarSoTagueados(false); setPage(1); }}
                  className="text-amber-400 hover:text-amber-700 cursor-pointer"
                  aria-label="Mostrar todos os lançamentos"
                  title="Voltar a mostrar todos"
                >
                  ×
                </button>
              </span>
            )}
            {/* Limpar todos os filtros de uma vez (RF 24-jul) */}
            {temFiltrosAtivos && (
              <button
                type="button"
                onClick={limparTodosFiltros}
                className="h-8 px-2 rounded-lg text-xs font-medium text-stone-500 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-100 transition-colors inline-flex items-center gap-1 cursor-pointer"
                title="Remove todos os filtros da listagem de uma vez (busca, status, contas, bancos, períodos e valor)"
              >
                <FilterX size={13} /> Limpar todos os filtros
              </button>
            )}
          </div>
        </CardHeader>

        {/* Barra de ações em massa — status dos selecionados (RF 23-jul) */}
        {selectedIds.size > 0 && (
          <div className="mx-4 mb-1 rounded-lg bg-accent-50 border border-accent-200 px-3 py-2 flex items-center gap-2 flex-wrap text-xs">
            <span className="font-medium text-stone-700">
              {selectedIds.size} selecionado{selectedIds.size === 1 ? "" : "s"}:
            </span>
            {/* Em modo leitura a seleção segue servindo à exportação e ao relatório */}
            {podeEditar && (
              <>
                {/* Alteração em massa (Adri, 30-out): 1º o que mudar, 2º o valor, 3º Aplicar */}
                <select
                  value={bulkCampo}
                  onChange={(e) => setBulkCampo(e.target.value as typeof bulkCampo)}
                  className="h-7 rounded-lg border border-stone-200 px-2 text-xs bg-white font-medium"
                  title="O que alterar em todos os selecionados"
                >
                  <option value="">Alterar…</option>
                  <option value="status">Status</option>
                  <option value="banco">Banco</option>
                  <option value="vencimento">Data de vencimento</option>
                  {suportaOrigem && sicrediCorrente && <option value="origem">Origem do recurso</option>}
                  <option value="descricao">Descrição (trocar texto)</option>
                  <option value="valor">Valor</option>
                  <option value="ref">Referência (NF / recibo)</option>
                </select>
                {bulkCampo === "ref" && (
                  <input
                    type="text"
                    value={bulkRef}
                    onChange={(e) => setBulkRef(e.target.value)}
                    placeholder="Ex.: AGUARDANDO NF"
                    maxLength={100}
                    aria-label="Nova referência para os selecionados"
                    className="h-7 w-40 rounded-lg border border-stone-200 px-2 text-xs bg-white"
                    title="A mesma Referência (NF / recibo) em todos os selecionados; lançamentos automáticos ficam de fora."
                  />
                )}
                {bulkCampo === "valor" && (
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="0.01"
                    value={bulkValor}
                    onChange={(e) => setBulkValor(e.target.value)}
                    placeholder="Valor (R$)"
                    aria-label="Novo valor para os selecionados"
                    className="h-7 w-32 rounded-lg border border-stone-200 px-2 text-xs bg-white"
                    title="O mesmo valor em todos os selecionados. Saída continua saída e entrada continua entrada; lançamentos automáticos ficam de fora."
                  />
                )}
                {bulkCampo === "descricao" && (
                  <>
                    <input
                      type="text"
                      value={bulkDe}
                      onChange={(e) => setBulkDe(e.target.value)}
                      placeholder="Trocar (ex.: 2026)"
                      maxLength={200}
                      className="h-7 w-36 rounded-lg border border-stone-200 px-2 text-xs bg-white"
                      title="Texto a localizar na descrição dos selecionados (diferencia maiúsculas)"
                    />
                    <input
                      type="text"
                      value={bulkPara}
                      onChange={(e) => setBulkPara(e.target.value)}
                      placeholder="por (ex.: 2027)"
                      maxLength={200}
                      className="h-7 w-36 rounded-lg border border-stone-200 px-2 text-xs bg-white"
                      title="Novo texto (vazio = apagar o trecho)"
                    />
                  </>
                )}
                {bulkCampo === "status" && (
                  <select
                    value={bulkStatus}
                    onChange={(e) => setBulkStatus(e.target.value)}
                    className="h-7 rounded-lg border border-stone-200 px-2 text-xs bg-white"
                    title="Status a aplicar em todos os selecionados"
                  >
                    <option value="">Escolher status…</option>
                    {statusAtivos.map((e) => <option key={e.codigo} value={e.codigo}>{e.label}</option>)}
                  </select>
                )}
                {bulkCampo === "banco" && (
                  <select
                    value={bulkBanco}
                    onChange={(e) => setBulkBanco(e.target.value)}
                    className="h-7 max-w-[16rem] rounded-lg border border-stone-200 px-2 text-xs bg-white"
                    title="Banco a aplicar em todos os selecionados"
                  >
                    <option value="">Escolher banco…</option>
                    {bancos.filter((b) => b.ativa).map((b) => (
                      <option key={b.id} value={b.id}>{b.apelido || b.nome}</option>
                    ))}
                  </select>
                )}
                {bulkCampo === "vencimento" && (
                  <input
                    type="date"
                    value={bulkVencimento}
                    onChange={(e) => setBulkVencimento(e.target.value)}
                    className="h-7 rounded-lg border border-stone-200 px-2 text-xs bg-white"
                    title="Nova data de vencimento para todos os selecionados"
                  />
                )}
                {bulkCampo === "origem" && (
                  <select
                    value={bulkOrigem}
                    onChange={(e) => setBulkOrigem(e.target.value)}
                    className="h-7 max-w-[16rem] rounded-lg border border-stone-200 px-2 text-xs bg-white"
                    title="Origem do recurso das saídas da conta Sicredi selecionadas (fora do cartão)"
                  >
                    <option value={SEM_ORIGEM_ESCOLHIDA}>Escolher origem…</option>
                    {opcoesOrigem.map((o) => <option key={o.value || "padrao"} value={o.value}>{o.label}</option>)}
                  </select>
                )}
                {bulkCampo && (
                  <Button size="sm" variant="outline" disabled={!bulkPronto || bulkBusy || bulkDeleteBusy}
                    loading={bulkBusy}
                    onClick={aplicarAlteracaoEmMassa}
                    title="Aplica a alteração em todos os lançamentos selecionados de uma vez">
                    Aplicar
                  </Button>
                )}
                {/* Exclusão em massa (RF 24-jul) */}
                <Button size="sm" variant="outline" disabled={bulkBusy || bulkDeleteBusy}
                  loading={bulkDeleteBusy}
                  onClick={excluirSelecionados}
                  className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                  title="Exclui DE UMA VEZ todos os lançamentos selecionados (pede confirmação)">
                  <Trash2 size={13} /> Excluir selecionados
                </Button>
              </>
            )}
            {/* Ver todos os selecionados (RF 31-jul): a seleção sobrevive à troca
                de filtros/página, mas só o recorte atual aparece na tabela — aqui
                ela confere a lista COMPLETA antes de aplicar status ou emitir o
                relatório. */}
            <Button size="sm" variant="outline" onClick={abrirSelecionados}
              title="Abre a lista completa dos lançamentos selecionados, inclusive os que estão fora do filtro/página atual">
              <ListChecks size={13} /> Ver selecionados ({selectedIds.size})
            </Button>
            {/* "Selecionar todos os registros do filtro" (04-set) — também
                pelo menu da setinha no cabeçalho da tabela. */}
            {total > selectedIds.size && (
              <Button size="sm" variant="ghost" onClick={selecionarTodosDoFiltro}
                loading={selecionandoTudo} disabled={selecionandoTudo || bulkBusy || bulkDeleteBusy}
                title="Seleciona de uma vez TODOS os lançamentos que o filtro devolve, em todas as páginas">
                Selecionar todos os {total.toLocaleString("pt-BR")} do filtro
              </Button>
            )}
            {/* Autossoma estilo Excel (RF 24-jul) — soma com sinal dos selecionados */}
            <span
              className="ml-auto inline-flex items-center gap-1.5 font-semibold text-stone-700 tabular-nums bg-white border border-accent-200 rounded-lg px-2.5 py-1"
              title="Autossoma (estilo Excel): soma COM SINAL dos lançamentos selecionados — nas conferências, A pagar × A resgatar do mesmo título deve zerar."
            >
              Soma:{" "}
              <span className={somaSelecionados > 0 ? "text-emerald-700" : somaSelecionados < 0 ? "text-red-600" : "text-stone-800"}>
                {formatCurrency(somaSelecionados)}
              </span>
            </span>
            <button onClick={limparSelecao} className="text-stone-400 hover:text-stone-600 underline">
              limpar seleção
            </button>
          </div>
        )}
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-100">
                  {/* Checkbox = todos desta página (como sempre); a setinha
                      abre "todos os registros do filtro" (04-set-2026). */}
                  <th className="px-3 py-3 w-14">
                    <SelectAllHeader
                      paginaSelecionada={allPageSelected}
                      onTogglePagina={togglePageSelection}
                      qtdPagina={rows.length}
                      qtdFiltro={total}
                      qtdSelecionados={selectedIds.size}
                      onSelecionarFiltro={selecionarTodosDoFiltro}
                      onLimpar={limparSelecao}
                      carregando={selecionandoTudo}
                      disabled={loading}
                    />
                  </th>
                  {/* Taguear TODOS os lançamentos da tela de uma vez (17-ago:
                      "permitir seleção múltiplas simultâneas em TAG DO DIA,
                      conforme os lançamentos apresentados na tela"). */}
                  <th className="px-1 py-3 w-8">
                    <button
                      type="button"
                      onClick={togglePageTags}
                      disabled={rows.length === 0}
                      className={`p-1 rounded transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed mx-auto block ${
                        allPageTagged ? "text-amber-500 hover:text-amber-600" : "text-amber-300 hover:text-amber-500"
                      }`}
                      title={allPageTagged
                        ? "Remover a tag de todos os lançamentos desta página"
                        : "Taguear todos os lançamentos desta página de uma vez (o 'pintar de amarelo' da planilha)"}
                      aria-label={allPageTagged ? "Remover tag de todos" : "Taguear todos"}
                    >
                      <Tag size={13} fill={allPageTagged ? "currentColor" : "none"} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => { setSortDir((d) => (d === "asc" ? "desc" : "asc")); setPage(1); }}
                      title={sortDir === "asc" ? "Mais antigos primeiro — clique para inverter" : "Mais recentes primeiro — clique para inverter"}
                      className="inline-flex items-center gap-1 uppercase tracking-wide font-semibold text-stone-500 hover:text-stone-800 transition-colors cursor-pointer select-none"
                    >
                      Vencimento
                      {sortDir === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </th>
                  {["Emissão","Conta","Centro de Custo","Descrição","Fornecedor","Ref.","Banco","Status","Valor","Ações"].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr><td colSpan={13} className="px-4 py-12 text-center text-stone-400">
                    <Loader2 size={18} className="inline-block animate-spin mr-2" />
                    Carregando…
                  </td></tr>
                )}
                {!loading && rows.length === 0 && (
                  <tr><td colSpan={13} className="px-4 py-12 text-center text-stone-400">
                    Nenhuma transação encontrada.
                  </td></tr>
                )}
                {!loading && rows.map((t) => {
                  const selected = selectedIds.has(t.id);
                  const tagueado = tags.has(t.id);
                  return (
                    <tr key={t.id} className={`border-b border-stone-50 transition-colors table-row-alt ${tagueado ? "bg-amber-50/80" : selected ? "bg-accent-50/60" : "hover:bg-stone-50"}`}>
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          aria-label="Selecionar lançamento"
                          checked={selected}
                          onChange={() => toggleOneSelection(t)}
                          className="h-3.5 w-3.5 rounded border-stone-300 accent-accent-500 cursor-pointer"
                        />
                      </td>
                      <td className="px-1 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => toggleTag(t)}
                          className={`p-1 rounded transition cursor-pointer ${tagueado ? "text-amber-500 hover:text-amber-600" : "text-stone-200 hover:text-amber-400"}`}
                          title={tagueado
                            ? "Remover a tag deste lançamento"
                            : "Taguear este lançamento (o 'pintar de amarelo' da planilha — a marcação fica salva mesmo trocando filtros ou recarregando)"}
                          aria-label={tagueado ? "Remover tag" : "Taguear lançamento"}
                        >
                          <Tag size={13} fill={tagueado ? "currentColor" : "none"} />
                        </button>
                      </td>
                      <td className="px-4 py-3 text-stone-500 text-xs whitespace-nowrap">{formatDate(t.data)}</td>
                      <td className="px-4 py-3 text-stone-500 text-xs whitespace-nowrap">
                        {t.data_emissao ? formatDate(t.data_emissao) : <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-stone-700 text-xs">
                        <div className="font-medium text-stone-700">{t.conta_contabil?.nome ?? t.conta_contabil_cod}</div>
                        <div className="text-stone-400 text-[10px]">{t.conta_contabil_cod}</div>
                      </td>
                      <td className="px-4 py-3 text-stone-700 text-xs">
                        <div>{t.centro_custo?.nome ?? t.centro_custo_cod}</div>
                        <div className="text-stone-400 text-[10px]">{t.centro_custo_cod}</div>
                      </td>
                      <td className="px-4 py-3 text-stone-700 max-w-[220px] truncate" title={t.descricao ?? ""}>
                        {(t.anexos_qtd ?? 0) > 0 && (
                          <button type="button" onClick={() => openEdit(t)}
                            title={`${t.anexos_qtd} documento${t.anexos_qtd === 1 ? "" : "s"} anexado${t.anexos_qtd === 1 ? "" : "s"} — clique para ver`}
                            className="mr-1 inline-flex items-center gap-0.5 rounded bg-sky-50 px-1 text-[10px] font-semibold text-sky-700 hover:bg-sky-100 align-middle">
                            <Paperclip size={11} />{t.anexos_qtd}
                          </button>
                        )}
                        {t.descricao || <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-stone-500 text-xs max-w-[160px] truncate" title={t.fornecedor_nome ?? ""}>
                        {t.fornecedor_nome || <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-stone-500 text-xs max-w-[120px] truncate" title={t.ref ?? ""}>
                        {t.ref || <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 text-stone-500 text-xs">
                        {t.conta_bancaria?.apelido ?? t.conta_bancaria?.nome ?? <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3">
                        {podeEditar ? (
                          <StatusSelect
                            value={t.status}
                            onChange={(v) => mudarStatusInline(t, v as StatusAramburu)}
                            options={(statusAtivos.some((e) => e.codigo === t.status)
                              ? statusAtivos
                              : [statusMap.get(t.status) ?? { codigo: t.status, label: getStatusLabel(t.status), cor_bg: "#6b7280", cor_text: "#ffffff", kind: "neutro" as const, ordem: 0, ativo: false, is_sistema: true }, ...statusAtivos]
                            ).map((e) => ({ value: e.codigo, label: e.label, bg: e.cor_bg, text: e.cor_text }))}
                            title="Mudar o status deste lançamento direto na tela"
                            aria-label={`Status de ${t.descricao ?? "lançamento"}`}
                          />
                        ) : (
                          <StatusBadge status={t.status} />
                        )}
                      </td>
                      {/* Cor pelo SINAL do valor (ajuste 27-jul): positivo verde,
                          negativo vermelho — mesmo em resgates saindo do SICREDINVEST. */}
                      <td className={`px-4 py-3 font-semibold text-sm whitespace-nowrap ${Number(t.valor) > 0 ? "text-green-700" : Number(t.valor) < 0 ? "text-red-600" : "text-stone-700"}`}>
                        {formatCurrency(t.valor)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          {/* Composição do resgate / resgate que cobre o título
                              (pedido 04-ago: "não consigo me achar ele fazendo essa soma"). */}
                          {ehResgateAutomatico(t, papeis.resgate) ? (
                            <button onClick={() => setResgateVerId(t.id)}
                              className="p-1.5 rounded hover:bg-emerald-50 text-emerald-500 hover:text-emerald-700 transition"
                              title="Ver de quais títulos este resgate é formado">
                              <Layers size={13} />
                            </button>
                          ) : t.resgate_auto_id ? (
                            <button onClick={() => setResgateVerId(t.resgate_auto_id)}
                              className="p-1.5 rounded hover:bg-emerald-50 text-stone-400 hover:text-emerald-600 transition"
                              title="Ver o resgate do Invest que cobre este lançamento (e os demais títulos somados nele)">
                              <Layers size={13} />
                            </button>
                          ) : null}
                          {/* Em modo leitura o mesmo modal abre só para consulta */}
                          <button onClick={() => openEdit(t)} className="p-1.5 rounded hover:bg-primary-50 text-stone-400 hover:text-primary-600 transition" title={podeEditar ? "Editar" : "Ver detalhes"}>
                            {podeEditar ? <Edit2 size={13} /> : <Eye size={13} />}
                          </button>
                          {podeEditar && (
                            <>
                              <button onClick={() => openDuplicate(t)} className="p-1.5 rounded hover:bg-accent-50 text-stone-400 hover:text-accent-600 transition" title="Duplicar (abre um novo lançamento já preenchido)">
                                <Copy size={13} />
                              </button>
                              <button onClick={() => handleDelete(t.id)} className="p-1.5 rounded hover:bg-red-50 text-stone-400 hover:text-red-500 transition" title="Excluir">
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between px-4 py-3 border-t border-stone-100 gap-3 flex-wrap">
            <div className="flex items-center gap-3 text-xs text-stone-400">
              <span>{loading ? "…" : `${total} lançamento${total === 1 ? "" : "s"}`}</span>
              {selectedIds.size > 0 && (
                <span className="inline-flex items-center gap-2 text-accent-600 font-medium">
                  {selectedIds.size} selecionado{selectedIds.size === 1 ? "" : "s"}
                  <span className="text-stone-500 tabular-nums" title="Autossoma (com sinal) dos selecionados">
                    · Soma: {formatCurrency(somaSelecionados)}
                  </span>
                  <button onClick={limparSelecao} className="text-stone-400 hover:text-stone-600 underline">
                    limpar
                  </button>
                </span>
              )}
            </div>
            <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
          </div>
        </CardContent>
      </Card>

      {/* Modal CRUD */}
      <Modal
        open={modalOpen}
        onClose={guard.requestClose}
        title={!podeEditar ? "Detalhes do Lançamento" : editId ? "Editar Lançamento" : "Novo Lançamento"}
        size="lg"
      >
        {/* Modo leitura: mesmos campos, só para consulta (texto em readOnly p/ rolar e copiar) */}
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Vencimento" type="date" value={form.data} readOnly={!podeEditar}
              onChange={(e) => setForm({ ...form, data: e.target.value })} />
            {!salvandoDetalhada && (
              <Input label="Emissão (opcional)" type="date" value={form.data_emissao} readOnly={!podeEditar}
                onChange={(e) => setForm({ ...form, data_emissao: e.target.value })} />
            )}
          </div>

          {!salvandoDetalhada && (
            <div className="grid grid-cols-2 gap-3">
              <Select label="Tipo de Despesa" value={form.tipo_despesa} disabled={!podeEditar}
                onChange={(e) => setForm({ ...form, tipo_despesa: e.target.value as TipoDespesa })}>
                {Object.entries(TIPO_DESPESA_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Select label="Status" value={form.status} disabled={!podeEditar}
                onChange={(e) => setForm({ ...form, status: e.target.value as StatusAramburu })}>
                {/* Status ativos; inclui o valor atual mesmo se inativado, p/ não perder na edição. */}
                {(statusAtivos.some((e) => e.codigo === form.status)
                  ? statusAtivos
                  : [{ codigo: form.status, label: getStatusLabel(form.status) }, ...statusAtivos]
                ).map((e) => <option key={e.codigo} value={e.codigo}>{e.label}</option>)}
              </Select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Select label="Conta Contábil"
              value={form.conta_contabil_cod}
              disabled={!podeEditar}
              onChange={(e) => setForm({ ...form, conta_contabil_cod: e.target.value, centro_custo_cod: "" })}>
              <option value="">Selecione…</option>
              {classificacoesN2.map((c) => (
                <option key={c.codigo} value={c.codigo}>{c.codigo} – {c.nome}</option>
              ))}
            </Select>
            {!salvandoDetalhada && (
              <Select label="Centro de Custo"
                value={form.centro_custo_cod}
                disabled={!podeEditar || !form.conta_contabil_cod}
                onChange={(e) => setForm({ ...form, centro_custo_cod: e.target.value })}>
                <option value="">Selecione…</option>
                {childrenOf(form.conta_contabil_cod).map((c) => (
                  <option key={c.codigo} value={c.codigo}>{c.codigo} – {c.nome}</option>
                ))}
              </Select>
            )}
          </div>

          {/* Conta 2.8 (Distribuição de Lucro): escolher entre saída global e detalhada (call 24-jun) */}
          {mostraTipoSaida && (
            <div className="rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 space-y-2">
              <p className="text-xs font-semibold text-stone-600 uppercase tracking-wide">Tipo de saída</p>
              <div className="flex gap-5 text-sm text-stone-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="tipo-saida" checked={tipoSaida === "global"} disabled={!podeEditar}
                    onChange={() => setTipoSaida("global")}
                    className="h-4 w-4 accent-accent-500" />
                  Saída global <span className="text-xs text-stone-400">(valor total — {contaOrigemDL} → Inter)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="tipo-saida" checked={tipoSaida === "detalhada"} disabled={!podeEditar}
                    onChange={() => setTipoSaida("detalhada")}
                    className="h-4 w-4 accent-accent-500" />
                  Saída detalhada <span className="text-xs text-stone-400">(por sócio — Inter → conta pessoal)</span>
                </label>
              </div>
              {salvandoDetalhada && (
                <p className="text-[11px] text-stone-500">
                  A saída detalhada vai para o detalhado por sócio (tela <b>Distribuição de Lucro</b>), onde você
                  confere, marca {"“A pagar”"} e consolida o valor global — sem duplicar lançamentos.
                </p>
              )}
            </div>
          )}

          {salvandoDetalhada && (
            <div className="grid grid-cols-2 gap-3">
              <Select label="Sócio *" value={dlSocioId} disabled={!podeEditar}
                onChange={(e) => { setDlSocioId(e.target.value); setDlContaSocioId(""); }}>
                <option value="">Selecione…</option>
                {socios.map((s) => <option key={s.id} value={s.id}>{s.apelido ?? s.nome_completo}</option>)}
              </Select>
              <Select label="Classificação *" value={dlClassif} disabled={!podeEditar}
                onChange={(e) => setDlClassif(e.target.value)}>
                <option value="">Selecione…</option>
                {classifsPessoais.map((c) => <option key={c.codigo} value={c.codigo}>{c.codigo} – {c.nome}</option>)}
              </Select>
              <Select label="Conta destino do sócio" value={dlContaSocioId}
                disabled={!podeEditar || !dlSocioId}
                onChange={(e) => setDlContaSocioId(e.target.value)}>
                <option value="">—</option>
                {contasSocio.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </Select>
              <Select label="Status" value={dlStatus} disabled={!podeEditar}
                onChange={(e) => setDlStatus(e.target.value as StatusDL)}>
                {(Object.keys(STATUS_DL_LABEL) as StatusDL[]).map((s) =>
                  <option key={s} value={s}>{STATUS_DL_LABEL[s]}</option>)}
              </Select>
            </div>
          )}

          <Input label="Descrição" value={form.descricao} readOnly={!podeEditar}
            onChange={(e) => setForm({ ...form, descricao: e.target.value })}
            placeholder={salvandoDetalhada ? "IPTU, Folha de pagamento, Energia…" : "Descrição do lançamento"} />

          <div className="grid grid-cols-2 gap-3">
            {!salvandoDetalhada && podeEditar && (
              <ComboBox
                label="Fornecedor / contraparte"
                value={form.fornecedor_nome}
                onChange={(v) => setForm({ ...form, fornecedor_nome: v })}
                options={fornecedores.map((f) => ({ value: f.id, label: f.nome }))}
                placeholder="Digite para buscar o cadastrado…"
              />
            )}
            {!salvandoDetalhada && !podeEditar && (
              <Input label="Fornecedor / contraparte" value={form.fornecedor_nome} readOnly />
            )}
            <Input
              label={salvandoDetalhada ? "Valor (R$)" : "Valor (R$, negativo = saída)"}
              type="number" step="0.01"
              min={salvandoDetalhada ? "0" : undefined}
              value={form.valor}
              readOnly={!podeEditar}
              onChange={(e) => setForm({ ...form, valor: e.target.value })} />
          </div>

          {!salvandoDetalhada && (
            <div className="grid grid-cols-3 gap-3">
              <Select label="Forma de Pgto" value={form.forma_pgto} disabled={!podeEditar}
                onChange={(e) => setForm({ ...form, forma_pgto: e.target.value as FormaPgto })}>
                {Object.entries(FORMA_PGTO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Select label="Banco" value={form.conta_bancaria_id} disabled={!podeEditar}
                onChange={(e) => setForm({ ...form, conta_bancaria_id: e.target.value })}>
                <option value="">—</option>
                {bancos.map((b) => <option key={b.id} value={b.id}>{b.apelido ?? b.nome}</option>)}
                {/* Banco gravado que foi inativado depois (SICREDINVEST, Fundo…): sem
                    esta opção o select mostrava "—" e parecia que o banco tinha sumido. */}
                {bancoInativoDoForm && (
                  <option value={bancoInativoDoForm.id}>{bancoInativoDoForm.apelido ?? bancoInativoDoForm.nome} (inativa)</option>
                )}
              </Select>
              <Select label="Obs. Obra" value={form.obs_obra} disabled={!podeEditar}
                onChange={(e) => setForm({ ...form, obs_obra: e.target.value as ObsObra })}>
                {Object.entries(OBS_OBRA_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </div>
          )}

          {!salvandoDetalhada && (
            <div className="grid grid-cols-2 gap-3">
              <Input label="Referência (NF / recibo)" value={form.ref} readOnly={!podeEditar}
                onChange={(e) => setForm({ ...form, ref: e.target.value })}
                placeholder='NF 12345 / "AGUARDANDO NF"' />
              <div className="flex flex-col gap-1.5">
                <Input label="Parcelas (quantidade ou n/N)" value={form.parcelas} readOnly={!podeEditar}
                  onChange={(e) => setForm({ ...form, parcelas: e.target.value })}
                  placeholder={editId ? "2/12" : "ex.: 6 (gera 1/6 a 6/6) ou 2/12"} />
                {!editId && (() => {
                  const serie = parseParcelas(form.parcelas);
                  if (!serie || serie.total <= serie.inicio) return null;
                  const qtd = serie.total - serie.inicio + 1;
                  return (
                    <p className="text-[11px] text-accent-700 bg-accent-50 border border-accent-200 rounded-lg px-2 py-1">
                      Ao adicionar, serão geradas <b>{qtd} parcelas</b> ({serie.inicio}/{serie.total} a {serie.total}/{serie.total}),
                      uma por mês a partir de {form.data ? formatDate(form.data) : "…"} — cada uma com o valor informado.
                    </p>
                  );
                })()}
              </div>
            </div>
          )}

          {/* "Aplicar em qual conta?" (Adri, 30-out — migration 0069) */}
          {ehAplicacaoCorrente && (
            <div className="space-y-1">
              <Select
                label="Aplicar em qual conta?"
                value={form.aplicar_em}
                disabled={!podeEditar}
                onChange={(e) => setForm({ ...form, aplicar_em: e.target.value })}
              >
                <option value="">Não gerar a entrada (lanço à mão)</option>
                {contasParaAplicar.map((b) => (
                  <option key={b.id} value={b.id}>{b.apelido || b.nome}</option>
                ))}
                {form.aplicar_em && !contasParaAplicar.some((b) => b.id === form.aplicar_em) && (
                  <option value={form.aplicar_em}>{rotuloContaFora(form.aplicar_em).nome} — não gera a entrada</option>
                )}
              </Select>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                Ao salvar, o sistema lança sozinho a <b>entrada</b> na conta escolhida ({papeis.outros_recebimentos}
                {" "}Outros Recebimentos, mesma data, valor e descrição). <b>A aplicar</b> → entrada <b>A receber</b>;{" "}
                <b>Aplicado</b> → <b>Recebido</b>. Editar ou excluir esta saída atualiza a entrada junto.
              </p>
            </div>
          )}

          {/* Origem do recurso (0068) — de onde vem o dinheiro da saída da corrente
              Sicredi. No cartão (fatura tem regra própria) e antes da migration,
              fica o "pago pelo saldo da conta" (0049), que é uma das opções. */}
          {ehSaidaSicredi && suportaOrigem && form.forma_pgto !== "cartao_credito" && (
            <div className="space-y-1">
              <Select
                label="Origem do recurso"
                value={form.origem_recurso}
                disabled={!podeEditar}
                onChange={(e) => setForm({ ...form, origem_recurso: e.target.value })}
              >
                {opcoesOrigem.map((o) => <option key={o.value || "padrao"} value={o.value}>{o.label}</option>)}
                {form.origem_recurso && !opcoesOrigem.some((o) => o.value === form.origem_recurso) && (
                  <option value={form.origem_recurso}>
                    {form.origem_recurso.startsWith(PREFIXO_ORIGEM_COBERTA)
                      ? `${rotuloContaFora(form.origem_recurso.slice(PREFIXO_ORIGEM_COBERTA.length)).nome} — ${rotulosOrigem.coberto}`
                      : rotuloContaFora(form.origem_recurso).inativa
                        ? `${rotuloContaFora(form.origem_recurso).nome} — resgate na conta padrão`
                        : `${rotuloContaFora(form.origem_recurso).nome} — ${rotulosOrigem.geraConta}`}
                  </option>
                )}
              </Select>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                <b>Gera o resgate:</b> o sistema lança as duas linhas, a entrada na conta corrente e a saída
                da conta escolhida, um resgate por dia de agendamento em cada conta (regras em Configurações → Automações).{" "}
                <b>Já coberto:</b> para o que o resgate global do 1º dia útil paga, lançado à mão: não gera
                nada. <b>Saldo da própria conta:</b> para as tarifas.
              </p>
            </div>
          )}
          {ehSaidaSicredi && !(suportaOrigem && form.forma_pgto !== "cartao_credito") && (
            <label className="flex items-start gap-2.5 rounded-lg border border-stone-200 px-3 py-2.5 cursor-pointer hover:bg-stone-50 select-none">
              <input
                type="checkbox"
                checked={form.origem_recurso === ORIGEM_SALDO_DA_CONTA}
                disabled={!podeEditar}
                onChange={(e) => setForm({ ...form, origem_recurso: e.target.checked ? ORIGEM_SALDO_DA_CONTA : "" })}
                className="h-3.5 w-3.5 mt-0.5 rounded border-stone-300 accent-accent-500 cursor-pointer"
              />
              <span className="text-xs leading-relaxed">
                <b className="text-stone-800">Pago pelo saldo da própria conta</b> — não gera resgate do Invest.
                <span className="block text-stone-500">
                  Para as tarifas bancárias, cobertas pela transferência que deixa saldo na conta Sicredi.
                </span>
              </span>
            </label>
          )}

          <Textarea label="Observação" value={form.observacao} readOnly={!podeEditar}
            onChange={(e) => setForm({ ...form, observacao: e.target.value })}
            rows={2} placeholder="Anotações livres (exceções, regras especiais…)" />

          {/* Documentos (anexos — 0075, pedido da Ana) */}
          {/* Linha que o sistema apaga e recria (resgate, provisionado da DL, saldo DV)
              não recebe documento — mesma regra da rota /api/anexos. Repasse da DL e
              receita de venda mantêm o id, então aceitam (ex.: comprovante do repasse). */}
          {anexosOk && !salvandoDetalhada && !/^(auto:|dl_auto:|dv_auto)/.test(editSnapshot?.origem_planilha ?? "") && (
            <AnexosLancamento
              origem="empresa"
              lancamentoId={editId}
              podeEditar={podeEditar}
              pendentes={anexosPendentes}
              onPendentesChange={setAnexosPendentes}
              onMudou={() => { void fetchData(); }}
            />
          )}

          <div className="flex gap-3 justify-end pt-2">
            <Button variant="ghost" onClick={guard.requestClose}>{podeEditar ? "Cancelar" : "Fechar"}</Button>
            {podeEditar && (
              <Button onClick={handleSave} loading={saving} disabled={saving}>
                {editId ? "Salvar Alterações" : "Adicionar"}
              </Button>
            )}
          </div>
        </div>
      </Modal>
      <UnsavedChangesDialog open={guard.confirmOpen} onStay={guard.stay} onDiscard={guard.discard} />

      {/* Composição do resgate + conferência do Sicredi (pedido 04-ago) */}
      <ResgateComposicaoModal
        open={!!resgateVerId}
        resgateId={resgateVerId}
        onClose={() => setResgateVerId(null)}
      />
      <ConferenciaSicrediModal
        open={conferenciaOpen}
        onClose={() => setConferenciaOpen(false)}
        anos={dvAnos}
        anoInicial={dvAno}
        onVerResgate={(id) => { setConferenciaOpen(false); setResgateVerId(id); }}
      />

      {/* Seleção de campos antes de exportar (RF 31-jul) */}
      <CamposExportModal
        open={camposExportOpen}
        onClose={() => setCamposExportOpen(false)}
        totalLinhas={selectedIds.size > 0 ? selectedIds.size : total}
        escopo={selectedIds.size > 0 ? "Seleção manual" : "Recorte pelos filtros da tela"}
        exportando={exportandoPdf ? "pdf" : exportandoXlsx ? "xlsx" : null}
        onExportar={handleExport}
      />

      {/* Lista completa da seleção (RF 31-jul) — inclusive fora do filtro/página */}
      <Modal
        open={selecionadosOpen}
        onClose={() => setSelecionadosOpen(false)}
        title={`Lançamentos selecionados (${selectedIds.size})`}
        size="xl"
      >
        <div className="px-6 pt-4 text-xs text-stone-500 leading-relaxed">
          Todos os lançamentos marcados, <b>independentemente dos filtros</b> aplicados na tela — é
          esta lista que vai para o status em massa, a exportação e o relatório.
        </div>
        <div className="p-4 max-h-[60vh] overflow-auto">
          {selecionadosLoading ? (
            <div className="py-12 text-center text-stone-400">
              <Loader2 size={18} className="inline-block animate-spin mr-2" /> Carregando…
            </div>
          ) : selecionadosRows.length === 0 ? (
            <div className="py-12 text-center text-stone-400">Nenhum lançamento na seleção.</div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-100 text-stone-500 uppercase tracking-wide">
                  {["Vencimento", "Conta", "Descrição", "Fornecedor", "Banco", "Status", "Valor", ""].map((h) => (
                    <th key={h} className="px-3 py-2 text-left font-semibold whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selecionadosRows.map((r) => (
                  <tr key={r.id} className="border-b border-stone-50 hover:bg-stone-50">
                    <td className="px-3 py-2 whitespace-nowrap text-stone-500">{formatDate(r.data)}</td>
                    <td className="px-3 py-2 text-stone-600 whitespace-nowrap">{r.conta_contabil_cod}</td>
                    <td className="px-3 py-2 text-stone-700 max-w-[260px] truncate" title={r.descricao ?? ""}>
                      {r.descricao ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-stone-500 max-w-[160px] truncate" title={r.fornecedor_nome ?? ""}>
                      {r.fornecedor_nome ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-stone-500 whitespace-nowrap">
                      {r.conta_bancaria?.apelido ?? r.conta_bancaria?.nome ?? "—"}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-stone-600">{getStatusLabel(r.status)}</td>
                    <td className={`px-3 py-2 font-semibold tabular-nums whitespace-nowrap ${
                      Number(r.valor) < 0 ? "text-red-600" : "text-emerald-700"}`}>
                      {formatCurrency(Number(r.valor))}
                    </td>
                    <td className="px-3 py-2">
                      <button
                        onClick={() => removerDaSelecao(r.id)}
                        className="text-stone-400 hover:text-red-600 transition cursor-pointer"
                        title="Tirar este lançamento da seleção"
                        aria-label="Tirar da seleção"
                      >
                        <X size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-stone-100 border-t-2 border-stone-200 font-semibold text-stone-700">
                  <td colSpan={6} className="px-3 py-2 uppercase tracking-wide">
                    Soma da seleção ({selecionadosRows.length})
                  </td>
                  <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                    {formatCurrency(selecionadosRows.reduce((s, r) => s + Number(r.valor), 0))}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          )}
        </div>
        <div className="px-6 py-4 border-t border-stone-100 flex items-center justify-between gap-2 bg-stone-50/50">
          <button onClick={() => { limparSelecao(); setSelecionadosOpen(false); }}
            className="text-xs text-stone-500 hover:text-red-600 underline cursor-pointer">
            limpar seleção inteira
          </button>
          <Button variant="outline" onClick={() => setSelecionadosOpen(false)}>Fechar</Button>
        </div>
      </Modal>

      {/* Geração de relatório pelo recorte (RF-FIN-09) */}
      <RelatorioEscopoModal
        open={escopoOpen}
        onClose={() => setEscopoOpen(false)}
        scopeType={escopoTipo}
        filtros={filtrosAtuais}
        transacaoIds={Array.from(selectedIds)}
        tagIds={Array.from(tags.keys())}
        mesReferenciaDefault={competenciaSugerida}
      />

      {/* Confirmação "Executar mesmo assim" — saldo insuficiente no Invest (0046) */}
      <Modal
        open={!!confirmInvest}
        onClose={() => { if (!confirmInvestBusy) setConfirmInvest(null); }}
        title="Saldo insuficiente na conta de investimento"
        size="sm"
      >
        <div className="p-6 space-y-3">
          <div className="flex gap-2.5 items-start rounded-lg bg-red-50 border border-red-100 px-3 py-2.5">
            <AlertTriangle size={16} className="text-red-500 shrink-0 mt-0.5" />
            <p className="text-sm text-stone-700 leading-relaxed">{confirmInvest?.mensagem}</p>
          </div>
          <p className="text-xs text-stone-500 leading-relaxed">
            Você pode <b>executar mesmo assim</b>: a operação será gravada e o resgate agendado ficará
            acima do saldo disponível da conta de investimento — ajuste o saldo (ou os valores) depois. A regra continua
            valendo: esta confirmação vale só para esta operação; na próxima o sistema alerta de novo.
          </p>
        </div>
        <div className="px-6 py-4 border-t border-stone-100 flex items-center justify-end gap-2 bg-stone-50/50">
          <Button variant="ghost" onClick={() => setConfirmInvest(null)} disabled={confirmInvestBusy}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={executarConfirmInvest} loading={confirmInvestBusy} disabled={confirmInvestBusy}>
            Executar mesmo assim
          </Button>
        </div>
      </Modal>

      {/* Painel flutuante das TAGs do dia (RF 24-jul) */}
      {tags.size > 0 && (
        <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2">
          {tagPanelOpen && (
            <div className="w-80 max-w-[calc(100vw-2.5rem)] rounded-xl border border-amber-200 bg-white shadow-xl overflow-hidden">
              <div className="px-3 py-2 bg-amber-50 border-b border-amber-100 flex items-center justify-between">
                <p className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                  <Tag size={12} /> Tagueados do dia ({tags.size})
                </p>
                <button
                  type="button"
                  onClick={() => setTagPanelOpen(false)}
                  className="text-amber-400 hover:text-amber-600 cursor-pointer"
                  aria-label="Fechar painel de tags"
                >
                  <X size={14} />
                </button>
              </div>
              <ul className="max-h-64 overflow-y-auto divide-y divide-stone-50 text-xs">
                {Array.from(tags.values()).map((t) => (
                  <li key={t.id} className="px-3 py-2 flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-stone-700" title={t.descricao ?? undefined}>
                        {t.descricao || t.fornecedor || "(sem descrição)"}
                      </p>
                      <p className="text-[10px] text-stone-400 truncate">
                        {formatDate(t.data)}{t.fornecedor ? ` · ${t.fornecedor}` : ""}
                      </p>
                    </div>
                    <span className={`font-semibold tabular-nums whitespace-nowrap ${t.valor < 0 ? "text-red-600" : "text-emerald-700"}`}>
                      {formatCurrency(t.valor)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removerTag(t.id)}
                      className="text-stone-300 hover:text-red-500 cursor-pointer shrink-0"
                      title="Remover tag"
                      aria-label="Remover tag"
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="px-3 py-2 border-t border-stone-100 flex items-center justify-between text-xs">
                <span className="text-stone-500">Soma (com sinal):</span>
                <span className="font-bold tabular-nums text-stone-800">{formatCurrency(somaTags)}</span>
              </div>
              <div className="px-3 pb-3 pt-1 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => { setMostrarSoTagueados((v) => !v); setPage(1); }}
                  title="Filtra a tabela para mostrar apenas os lançamentos tagueados — exportações e relatórios 'pelos filtros' passam a usar só eles"
                >
                  {mostrarSoTagueados ? "Mostrar todos" : "Ver só tagueados"}
                </Button>
                {/* "Só o lado que sai" junto dos tagueados (Adri, 30-out): mesmo
                    recorte dos cards de vencimento — só os valores negativos. */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={filterSoNegativos}
                  onClick={() => { setFilterSoNegativos((v) => !v); setPage(1); }}
                  className={`h-8 inline-flex items-center gap-1.5 rounded-lg border px-2 text-xs font-medium cursor-pointer ${
                    filterSoNegativos
                      ? "bg-red-50 border-red-300 text-red-700"
                      : "bg-white border-stone-200 text-stone-600 hover:bg-stone-50"
                  }`}
                  title={filterSoNegativos
                    ? "Ligado: mostra só os valores negativos (saídas). Clique para ver também as entradas."
                    : "Desligado: mostra entradas e saídas. Clique para ver só os valores negativos (saídas)."}
                >
                  <span className={`inline-block h-3 w-5 rounded-full relative transition-colors ${filterSoNegativos ? "bg-red-500" : "bg-stone-300"}`}>
                    <span className={`absolute top-0.5 h-2 w-2 rounded-full bg-white transition-all ${filterSoNegativos ? "left-2.5" : "left-0.5"}`} />
                  </span>
                  Só o lado que sai
                </button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={selecionarTagueados}
                  title="Copia as tags para a seleção (checkboxes) — libera Exportar PDF/XLSX, Gerar relatório (capa) e ações em massa com os tagueados"
                >
                  Usar nos relatórios
                </Button>
                <button
                  type="button"
                  onClick={limparTags}
                  className="text-stone-400 hover:text-red-500 underline ml-auto text-xs cursor-pointer"
                >
                  limpar tags
                </button>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setTagPanelOpen((v) => !v)}
            className="rounded-full bg-amber-500 hover:bg-amber-600 text-white shadow-lg px-4 h-10 flex items-center gap-2 text-sm font-semibold cursor-pointer transition-colors"
            title="Lançamentos tagueados do dia — clique para abrir o painel"
          >
            <Tag size={15} fill="currentColor" />
            {tags.size} · {formatCurrency(somaTags)}
          </button>
        </div>
      )}
    </div>
  );
}
