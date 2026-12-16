"use client";
import { useEffect, useState } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { CopyPlus, Landmark, ListChecks, Loader2, SlidersHorizontal, Users } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EspelharAnoModal } from "@/components/provisionamento/EspelharAnoModal";
import { EspelharDlModal } from "@/components/provisionamento/EspelharDlModal";
import { listarAnosDisponiveis } from "@/lib/queries/provisionamento";
import { usePermissoes } from "@/components/acessos/PermissoesProvider";
import {
  obterConfigApp, obterConfigAppSeExistir, salvarConfigApp, CONFIG_RESGATES_SICREDI,
  CONFIG_LIMITE_DV, CONFIG_FATURA_CARTAO_DIA, CONFIG_RESGATE_CONTA_ORIGEM, CONFIG_RESGATE, CONFIG_DL_CONTA_ORIGEM,
  CONFIG_DV_CONTA, CONFIG_DL_RESGATE, CONFIG_DL_FORMA_REPASSE, CONFIG_ORIGEM_ROTULOS, ROTULOS_ORIGEM_PADRAO,
} from "@/lib/queries/configuracoes";
import { listarContasEmpresa } from "@/lib/queries/bancos";
import type { ContaBancariaEmpresaRow } from "@/types";

/**
 * Configurações → Automações (ajuste 27-jul).
 *
 * Toggle dos RESGATES AUTOMÁTICOS do Sicredi Invest: hoje, toda despesa
 * lançada na conta Sicredi gera automaticamente um resgate do Invest para
 * cobrir o pagamento. Quando a operação passar a ser direto na conta corrente,
 * basta DESLIGAR aqui — sem reconfigurar nada no sistema (pedido da Lola:
 * "como podemos deixar no sistema, para não ter que reconfigurar futuramente?").
 *
 * Desde a 0064 (reunião 20-out) dá para escolher DE QUAL conta de investimento
 * os resgates saem (SICREDINVEST, SICREDI EMPRESARIAL, SICREDI APLICAÇÃO
 * AUTOMÁTICA…) — ver ContaOrigemResgates.
 */
export function AutomacoesTab({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const [resgatesAtivos, setResgatesAtivos] = useState<boolean | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    obterConfigApp(CONFIG_RESGATES_SICREDI, "on")
      .then((v) => setResgatesAtivos(v !== "off"))
      .catch((e: unknown) => {
        setResgatesAtivos(true);
        toast.error("Erro carregando configuração", (e as Error).message ?? String(e));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function alternar() {
    if (resgatesAtivos === null || salvando) return;
    const novo = !resgatesAtivos;
    setSalvando(true);
    try {
      await salvarConfigApp(CONFIG_RESGATES_SICREDI, novo ? "on" : "off");
      setResgatesAtivos(novo);
      toast.success(
        novo ? "Resgates automáticos LIGADOS" : "Resgates automáticos DESLIGADOS",
        novo
          ? "Despesas na conta Sicredi voltam a gerar o resgate automático da conta de investimento."
          : "Novos lançamentos na conta Sicredi NÃO geram mais resgate automático. Os resgates já existentes não foram alterados.",
      );
    } catch (e: unknown) {
      toast.error("Não foi possível salvar", (e as Error).message ?? String(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <Card>
        <CardHeader>
          <CardTitle>Resgates automáticos — Sicredi</CardTitle>
          <Landmark size={16} className="text-stone-400" />
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="text-sm text-stone-600 space-y-2 max-w-xl">
              <p>
                <b className="text-stone-800">Como funciona hoje:</b> ao lançar uma despesa vinculada à conta
                Sicredi (0913), o sistema gera automaticamente um <b>resgate da conta de investimento</b>{" "}
                (escolhida abaixo) para suprir o pagamento, na data e no agrupamento das regras abaixo.
                No lançamento, a <b>origem do recurso</b> diz se ele gera esse resgate.
              </p>
              <p>
                Quando vocês deixarem de trabalhar com essa sistemática e passarem a operar direto na{" "}
                <b>conta corrente</b>, basta desligar a chave ao lado — nenhuma outra configuração é
                necessária, e dá para religar a qualquer momento.
              </p>
              <p className="text-xs text-stone-400">
                Desligar NÃO altera resgates e vínculos já existentes — apenas os lançamentos novos deixam de
                gerar resgate automático.
              </p>
            </div>
            {resgatesAtivos === null ? (
              <span className="inline-flex items-center gap-2 text-sm text-stone-400">
                <Loader2 size={16} className="animate-spin" /> Carregando…
              </span>
            ) : (
              <button
                type="button"
                role="switch"
                aria-checked={resgatesAtivos}
                disabled={!canEdit || salvando}
                onClick={alternar}
                title={canEdit
                  ? (resgatesAtivos ? "Clique para DESLIGAR os resgates automáticos" : "Clique para LIGAR os resgates automáticos")
                  : "Apenas quem edita Configurações pode alterar"}
                className={`relative inline-flex h-8 w-32 items-center rounded-full transition-colors text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  resgatesAtivos ? "bg-emerald-600 text-white" : "bg-stone-300 text-stone-700"
                }`}
              >
                <span className={`absolute h-6 w-6 rounded-full bg-white shadow transition-all ${resgatesAtivos ? "right-1" : "left-1"}`} />
                <span className={`w-full ${resgatesAtivos ? "pr-8 text-right" : "pl-8 text-left"} px-3`}>
                  {salvando ? "…" : resgatesAtivos ? "LIGADO" : "DESLIGADO"}
                </span>
              </button>
            )}
          </div>

          <ContaOrigemResgates canEdit={canEdit} />
          <RegrasResgates canEdit={canEdit} />
        </CardContent>
      </Card>
      {/* Textos das opções da Origem do recurso (docx 11.12, item 1.7 — 0074) */}
      <TextosOrigemRecurso canEdit={canEdit} />
      {/* Distribuição de Lucros (Adri, 30-out — 0069; resgate da DL — 0074) */}
      <ContaOrigemDL canEdit={canEdit} />
      {/* Espelhar ano: saiu do Provisionamento Anual (vídeo da Adri, 11.12) */}
      <EspelharAnoConfig canEdit={canEdit} />
      {/* Parâmetros numéricos (RF 31-jul) — limite de DV e vencimento da fatura */}
      <Card>
        <CardHeader>
          <CardTitle>Parâmetros do Financeiro</CardTitle>
          <SlidersHorizontal size={16} className="text-stone-400" />
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="text-sm text-stone-600 max-w-xl space-y-1">
              <p><b className="text-stone-800">Limite mensal de Despesas Variáveis</b></p>
              <p className="text-xs leading-relaxed">
                Teto usado pelo card <b>Despesa Variável</b> do Financeiro: o saldo do mês é este limite
                menos o que já foi lançado como Despesa Variável (status A pagar, Pago e Provisionado).
                É o mesmo &quot;20 mil&quot; que era controlado na planilha.
              </p>
            </div>
            <ParametroNumerico
              chave={CONFIG_LIMITE_DV}
              fallback="20000"
              sufixo="R$"
              largura="w-32"
              canEdit={canEdit}
              min={0}
              rotuloSucesso="Limite de Despesa Variável atualizado"
            />
          </div>

          {/* Banco da linha de saldo DV (Adri, 24-nov — migration 0072) */}
          <ContaDV canEdit={canEdit} />

          <div className="flex items-start justify-between gap-4 flex-wrap border-t border-stone-100 pt-4">
            <div className="text-sm text-stone-600 max-w-xl space-y-1">
              <p><b className="text-stone-800">Vencimento da fatura do cartão Sicredi</b></p>
              <p className="text-xs leading-relaxed">
                Dia do mês em que a fatura vence. Os lançamentos do Sicredi com forma de pagamento
                <b> Cartão de Crédito</b> geram <b>um único resgate</b>, da conta da fatura (Regras dos
                resgates), nesta data ou no dia útil anterior, conforme a regra de data. As demais formas de
                pagamento seguem a regra normal.
              </p>
            </div>
            <ParametroNumerico
              chave={CONFIG_FATURA_CARTAO_DIA}
              fallback="15"
              sufixo="dia"
              largura="w-20"
              canEdit={canEdit}
              min={1}
              max={28}
              rotuloSucesso="Vencimento da fatura atualizado"
            />
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-stone-400">
        As automações valem para todo o sistema. Alterações exigem as migrations 0047 e 0048 aplicadas no banco
        (a conta de origem dos resgates, a 0064; as regras dos resgates, a 0068; o banco da linha de saldo DV, a 0072).
      </p>
    </div>
  );
}

/** Mesma regra de fn_conta_sicredi_invest_padrao() no banco (0044/0064). */
function ehSicredInvest(c: ContaBancariaEmpresaRow): boolean {
  return c.nome === "Cooperativa Sicredi Investimento (0913)" || c.apelido === "SICREDINVEST";
}

function rotuloConta(c: ContaBancariaEmpresaRow): string {
  return c.apelido?.trim() || c.nome;
}

/** Valor do <select> enquanto a conta gravada for inválida (força o onChange). */
const OPCAO_INVALIDA = "__invalida__";

/**
 * Conta de origem dos resgates automáticos (migration 0064, reunião 20-out).
 *
 * Grava em app_config `resgate_conta_origem` o id da conta de investimento;
 * vazio = SICREDINVEST (padrão). O banco só aceita conta ATIVA de tipo
 * investimento — qualquer outra coisa cai na SICREDINVEST, e a tela avisa.
 * Vale para os resgates criados a partir da troca: os que já existem continuam
 * na conta deles (o banco nunca muda a conta de um par já criado).
 */
function ContaOrigemResgates({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const [contas, setContas] = useState<ContaBancariaEmpresaRow[]>([]);
  // null = a chave não existe → migration 0064 ainda não aplicada.
  const [gravado, setGravado] = useState<string | null>(null);
  const [carregado, setCarregado] = useState(false);
  const [erroCarga, setErroCarga] = useState(false);
  const [pendente, setPendente] = useState<string | null>(null); // escolha aguardando confirmação
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    Promise.all([listarContasEmpresa(), obterConfigAppSeExistir(CONFIG_RESGATE_CONTA_ORIGEM)])
      .then(([cs, v]) => {
        setContas(cs);
        setGravado(v);
      })
      .catch((e: unknown) => {
        setErroCarga(true);
        toast.error("Erro carregando a conta de origem dos resgates", (e as Error).message ?? String(e));
      })
      .finally(() => setCarregado(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const migrationAplicada = gravado !== null;
  const investimentos = contas.filter((c) => c.ativa && c.tipo === "investimento");
  const padrao = contas.filter(ehSicredInvest).sort((a, b) => Number(b.ativa) - Number(a.ativa))[0];
  const nomePadrao = padrao ? rotuloConta(padrao) : "SICREDINVEST";
  const idGravado = (gravado ?? "").trim().toLowerCase();
  const configurada = idGravado ? investimentos.find((c) => c.id.toLowerCase() === idGravado) : undefined;
  const invalida = idGravado !== "" && !configurada;
  const efetiva = configurada ?? padrao;
  const valorSelect = invalida
    ? OPCAO_INVALIDA
    : configurada && configurada.id !== padrao?.id ? configurada.id : "";

  // A SICREDINVEST é gravada como vazio ("sem configuração" = comportamento de sempre).
  const opcoes = investimentos.map((c) => ({
    value: c.id === padrao?.id ? "" : c.id,
    label: c.id === padrao?.id ? `${rotuloConta(c)} (padrão)` : rotuloConta(c),
  }));
  if (!opcoes.some((o) => o.value === "")) opcoes.unshift({ value: "", label: `${nomePadrao} (padrão)` });

  function nomeDe(v: string): string {
    if (v === "") return nomePadrao;
    const c = investimentos.find((x) => x.id === v);
    return c ? rotuloConta(c) : "escolhida";
  }

  async function confirmar() {
    if (pendente === null || salvando) return;
    setSalvando(true);
    try {
      await salvarConfigApp(CONFIG_RESGATE_CONTA_ORIGEM, pendente);
      setGravado(pendente);
      toast.success(
        `Resgates novos saem da conta ${nomeDe(pendente)}`,
        "Os resgates já criados continuam na conta em que foram lançados.",
      );
      setPendente(null);
    } catch (e: unknown) {
      toast.error("Não foi possível salvar", (e as Error).message ?? String(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex items-start justify-between gap-4 flex-wrap border-t border-stone-100 pt-4">
      <div className="text-sm text-stone-600 max-w-xl space-y-1">
        <p><b className="text-stone-800">Conta padrão dos resgates do dia a dia</b></p>
        <p className="text-xs leading-relaxed">
          Conta de investimento de onde sai o dinheiro de cada resgate (a linha negativa do par; a
          positiva continua na conta Sicredi). Vale para os resgates criados a partir da troca — os que
          já existem continuam na conta em que foram lançados. Lançamento com outra <b>origem do
          recurso</b> (ex.: Fundo Empresarial) gera o resgate naquela conta; marcado como <b>já
          coberto</b> (resgate global lançado à mão) não gera nada.
        </p>
        {carregado && !erroCarga && !migrationAplicada && (
          <p className="text-xs text-amber-700">
            Disponível depois que a migration 0064 for aplicada no banco. Até lá, os resgates saem da{" "}
            {nomePadrao}.
          </p>
        )}
        {invalida && (
          <p className="text-xs text-amber-700">
            A conta escolhida está inativa ou não é de investimento — os resgates novos estão saindo da{" "}
            {nomePadrao}. Escolha uma conta na lista.
          </p>
        )}
        {migrationAplicada && efetiva?.compoe_fluxo_caixa === false && (
          <p className="text-xs text-stone-400">
            {rotuloConta(efetiva)} não entra no Saldo Fluxo de Caixa (Bancos): no Fluxo de Caixa da Home, o
            resgate aparece só como entrada na conta Sicredi.
          </p>
        )}
      </div>
      {!carregado ? (
        <span className="inline-flex items-center gap-2 text-sm text-stone-400">
          <Loader2 size={16} className="animate-spin" /> Carregando…
        </span>
      ) : (
        <select
          value={valorSelect}
          onChange={(e) => { if (e.target.value !== valorSelect) setPendente(e.target.value); }}
          disabled={!canEdit || !migrationAplicada || erroCarga || salvando}
          title={!canEdit
            ? "Apenas quem edita Configurações pode alterar"
            : migrationAplicada ? "Conta de investimento dos resgates automáticos novos" : "Aplique a migration 0064 no banco"}
          className="h-9 max-w-[18rem] rounded-lg border border-stone-200 bg-white px-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-accent-400 disabled:opacity-50"
        >
          {invalida && <option value={OPCAO_INVALIDA} disabled>Conta inválida — usando {nomePadrao}</option>}
          {opcoes.map((o) => (
            <option key={o.value || "padrao"} value={o.value}>{o.label}</option>
          ))}
        </select>
      )}

      <ConfirmDialog
        open={pendente !== null}
        title={`Resgates novos vão sair da conta ${nomeDe(pendente ?? "")}`}
        description={
          "Vale só para os resgates criados a partir de agora. Os que já existem continuam na conta em que foram lançados.\n\n" +
          "A validação de saldo dos resgates novos passa a olhar o saldo dessa conta — confira se o saldo inicial dela está lançado no Financeiro."
        }
        confirmText="Trocar a conta"
        busy={salvando}
        onConfirm={confirmar}
        onCancel={() => { if (!salvando) setPendente(null); }}
      />
    </div>
  );
}

/**
 * Regras dos resgates automáticos (migration 0068 — Sicredinvest Automático,
 * documentos da Adri de 29/30-out): data, agrupamento, conta da programação
 * mensal e da fatura, descrição, observação e aviso de saldo. "Para que eu
 * mesma consiga ajustar determinadas regras conforme a necessidade operacional."
 * Cada campo salva sozinho; vale para os resgates criados dali em diante.
 */
function RegrasResgates({ canEdit }: { canEdit: boolean }) {
  const [contas, setContas] = useState<ContaBancariaEmpresaRow[]>([]);
  // null = a chave não existe → migration 0068 ainda não aplicada.
  const [aplicada, setAplicada] = useState<boolean | null>(null);

  useEffect(() => {
    Promise.all([listarContasEmpresa(), obterConfigAppSeExistir(CONFIG_RESGATE.dataRegra)])
      .then(([cs, v]) => { setContas(cs); setAplicada(v !== null); })
      .catch(() => setAplicada(false));
  }, []);

  const contasInvestimento = [
    { value: "", label: "Mesma dos resgates do dia a dia" },
    ...contas.filter((c) => c.ativa && c.tipo === "investimento")
      .map((c) => ({ value: c.id, label: rotuloConta(c) })),
  ];

  return (
    <div className="border-t border-stone-100 pt-4 space-y-4">
      <div className="text-sm text-stone-600 space-y-1">
        <p><b className="text-stone-800">Regras dos resgates</b></p>
        <p className="text-xs leading-relaxed">
          Valem para os resgates criados a partir da mudança. Os que já existem continuam como estão.
        </p>
        {aplicada === false && (
          <p className="text-xs text-amber-700">Disponível depois que a migration 0068 for aplicada no banco.</p>
        )}
      </div>
      {aplicada === null && (
        <span className="inline-flex items-center gap-2 text-sm text-stone-400">
          <Loader2 size={16} className="animate-spin" /> Carregando…
        </span>
      )}
      {aplicada && (
        <>
          <LinhaRegra titulo="Data do resgate"
            ajuda="O Sicredinvest Automático resgata no fim do dia do pagamento. No dia útil anterior: se essa data já passou (pagamento lançado no próprio dia), o resgate sai no dia do pagamento — nunca com data passada.">
            <ParametroSelect chave={CONFIG_RESGATE.dataRegra} fallback="dia_util_anterior" canEdit={canEdit}
              rotuloSucesso="Data dos resgates atualizada"
              opcoes={[
                { value: "mesmo_dia", label: "No dia do pagamento" },
                { value: "dia_util_anterior", label: "No dia útil anterior" },
              ]} />
          </LinhaRegra>
          <LinhaRegra titulo="Resgates do mesmo dia"
            ajuda="Um por dia de agendamento: soma o que vai ao banco no mesmo dia; um resgate agendado antes para a mesma data fica em outra linha e não muda (desde 13/12). Por leva: cada leva de títulos que vai ao banco junta gera uma linha própria.">
            <ParametroSelect chave={CONFIG_RESGATE.agrupamento} fallback="agendamento" canEdit={canEdit}
              rotuloSucesso="Agrupamento dos resgates atualizado"
              opcoes={[
                { value: "dia", label: "Um por dia de agendamento" },
                { value: "agendamento", label: "Um por leva (cada envio ao banco)" },
              ]} />
          </LinhaRegra>
          <LinhaRegra titulo="Conta da programação mensal (Provisionados)"
            ajuda="Linha amarela que soma, no último dia do mês, o que ainda está provisionado na conta Sicredi.">
            <ParametroSelect chave={CONFIG_RESGATE.contaProgramacao} fallback="" canEdit={canEdit}
              rotuloSucesso="Conta da programação mensal atualizada" opcoes={contasInvestimento} />
          </LinhaRegra>
          <LinhaRegra titulo="Conta do resgate da fatura do cartão"
            ajuda="O resgate da fatura sai desta conta, na data da regra acima (dia do vencimento da fatura ou dia útil anterior).">
            <ParametroSelect chave={CONFIG_RESGATE.contaFatura} fallback="" canEdit={canEdit}
              rotuloSucesso="Conta do resgate da fatura atualizada" opcoes={contasInvestimento} />
          </LinhaRegra>
          <LinhaRegra titulo="Descrição dos resgates"
            ajuda="Nas duas pernas dos resgates do dia a dia. Vazio = texto antigo (obra da sede). A linha mensal e a fatura levam o nome da conta delas.">
            <ParametroTexto chave={CONFIG_RESGATE.descricao} canEdit={canEdit}
              placeholder="Resgate da Conta Investimento Invest - Reserva p/ Construção da Sede"
              rotuloSucesso="Descrição dos resgates atualizada" />
          </LinhaRegra>
          <LinhaRegra titulo="Observação automática"
            ajuda="Desligada, as linhas de resgate novas saem sem observação. O texto vale para os resgates do dia a dia (vazio = texto padrão).">
            <div className="flex flex-col items-end gap-2">
              <ParametroChave chave={CONFIG_RESGATE.observacaoAtiva} canEdit={canEdit}
                rotuloSucesso={(on) => on ? "Observação automática ligada" : "Observação automática desligada"} />
              <ParametroTexto chave={CONFIG_RESGATE.observacao} canEdit={canEdit}
                placeholder="Texto padrão" rotuloSucesso="Texto da observação atualizado" />
            </div>
          </LinhaRegra>
          <LinhaRegra titulo="Aviso de saldo insuficiente"
            ajuda="Ligado, o sistema avisa quando o resgate passa do saldo lançado da conta de investimento e pede &quot;Executar mesmo assim&quot;.">
            <ParametroChave chave={CONFIG_RESGATE.validarSaldo} canEdit={canEdit}
              rotuloSucesso={(on) => on ? "Aviso de saldo ligado" : "Aviso de saldo desligado"} />
          </LinhaRegra>
        </>
      )}
    </div>
  );
}

/**
 * "Conta bancária de origem – Distribuição de Lucros" (0069): regra central —
 * trocar aqui muda de onde saem os repasses novos, a linha provisionada do mês
 * e os textos da tela Distribuição de Lucro.
 */
function ContaOrigemDL({ canEdit }: { canEdit: boolean }) {
  const [contas, setContas] = useState<ContaBancariaEmpresaRow[]>([]);
  const [aplicada, setAplicada] = useState<boolean | null>(null);

  useEffect(() => {
    Promise.all([listarContasEmpresa(), obterConfigAppSeExistir(CONFIG_DL_CONTA_ORIGEM)])
      .then(([cs, v]) => { setContas(cs); setAplicada(v !== null); })
      .catch(() => setAplicada(false));
  }, []);

  const [resgateDL, setResgateDL] = useState<boolean | null>(null);
  useEffect(() => {
    obterConfigAppSeExistir(CONFIG_DL_RESGATE.gera)
      .then((v) => setResgateDL(v !== null))
      .catch(() => setResgateDL(false));
  }, []);

  const [formaDL, setFormaDL] = useState<boolean | null>(null);
  useEffect(() => {
    obterConfigAppSeExistir(CONFIG_DL_FORMA_REPASSE)
      .then((v) => setFormaDL(v !== null))
      .catch(() => setFormaDL(false));
  }, []);

  const opcoes = [
    { value: "", label: "CORA (como era até out/2026)" },
    ...contas.filter((c) => c.ativa && c.tipo === "corrente")
      .map((c) => ({ value: c.id, label: rotuloConta(c) })),
  ];
  const contasResgateDL = [
    { value: "", label: "Conta da programação mensal (padrão)" },
    ...contas.filter((c) => c.ativa && c.tipo === "investimento")
      .map((c) => ({ value: c.id, label: rotuloConta(c) })),
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Distribuição de Lucros</CardTitle>
        <Users size={16} className="text-stone-400" />
      </CardHeader>
      <CardContent className="space-y-4">
        {aplicada === null && (
          <span className="inline-flex items-center gap-2 text-sm text-stone-400">
            <Loader2 size={16} className="animate-spin" /> Carregando…
          </span>
        )}
        {aplicada === false && (
          <p className="text-xs text-amber-700">Disponível depois que a migration 0069 for aplicada no banco.</p>
        )}
        {aplicada && (
          <LinhaRegra titulo="Conta bancária de origem – Distribuição de Lucros"
            ajuda="De onde sai a transferência do repasse para o INTER e onde nasce a linha provisionada do mês. Saindo da corrente Sicredi, a transferência é coberta pelo resgate da programação mensal (não gera resgate do Automático). Vale para os repasses novos; os já lançados ficam como estão.">
            <ParametroSelect chave={CONFIG_DL_CONTA_ORIGEM} fallback="" canEdit={canEdit}
              rotuloSucesso="Conta de origem da Distribuição de Lucros atualizada" opcoes={opcoes} />
          </LinhaRegra>
        )}
        {aplicada && formaDL === false && (
          <p className="text-xs text-amber-700">A forma de pagamento do repasse aparece depois que a migration 0076 for aplicada no banco.</p>
        )}
        {aplicada && formaDL && (
          <LinhaRegra titulo="Forma de pagamento do repasse"
            ajuda="Com que forma nascem as 3 linhas do repasse: a saída da conta de origem, a entrada no INTER e a distribuição para os sócios. Vale para os próximos repasses; os já lançados ficam como estão.">
            <ParametroSelect chave={CONFIG_DL_FORMA_REPASSE} fallback="pix" canEdit={canEdit}
              rotuloSucesso="Forma de pagamento do repasse atualizada"
              opcoes={[
                { value: "pix", label: "Pix" },
                { value: "transferencia", label: "Transferência" },
              ]} />
          </LinhaRegra>
        )}
        {aplicada && resgateDL === false && (
          <p className="text-xs text-amber-700">As opções do resgate da DL aparecem depois que a migration 0074 for aplicada no banco.</p>
        )}
        {aplicada && resgateDL && (
          <div className="border-t border-stone-100 pt-4 space-y-4">
            <div className="text-sm text-stone-600 space-y-1">
              <p><b className="text-stone-800">Resgate do repasse</b></p>
              <p className="text-xs leading-relaxed">
                Quando a transferência do repasse sai da corrente Sicredi. Vale para os repasses consolidados a partir da mudança.
              </p>
            </div>
            <LinhaRegra titulo="Gera resgate"
              ajuda="Ligado, o repasse gera o resgate (entrada na corrente + saída da conta abaixo), somando no resgate do dia. Desligado, a perna nasce &quot;já coberta&quot;: use quando lançar o resgate à mão.">
              <ParametroChave chave={CONFIG_DL_RESGATE.gera} canEdit={canEdit}
                rotuloSucesso={(on) => on ? "Repasse da DL volta a gerar resgate" : "Repasse da DL não gera mais resgate"} />
            </LinhaRegra>
            <LinhaRegra titulo="Conta do resgate"
              ajuda="De qual conta de investimento sai o resgate do repasse.">
              <ParametroSelect chave={CONFIG_DL_RESGATE.conta} fallback="" canEdit={canEdit}
                rotuloSucesso="Conta do resgate da DL atualizada" opcoes={contasResgateDL} />
            </LinhaRegra>
            <LinhaRegra titulo="Data do resgate"
              ajuda="No mesmo dia da transferência ou no dia útil anterior. O resgate nunca nasce com data passada.">
              <ParametroSelect chave={CONFIG_DL_RESGATE.dataRegra} fallback="" canEdit={canEdit}
                rotuloSucesso="Data do resgate da DL atualizada"
                opcoes={[
                  { value: "", label: "Igual aos demais resgates" },
                  { value: "mesmo_dia", label: "No dia da transferência" },
                  { value: "dia_util_anterior", label: "No dia útil anterior" },
                ]} />
            </LinhaRegra>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Banco da linha "Despesa Variável — Saldo do mês" (0072). Ao trocar, o banco
 * move sozinho as linhas de saldo DV ainda provisionadas, do mês atual em diante
 * (gatilho tg_app_config_dv_conta), e religa o resgate de cada uma.
 */
function ContaDV({ canEdit }: { canEdit: boolean }) {
  const [contas, setContas] = useState<ContaBancariaEmpresaRow[]>([]);
  const [aplicada, setAplicada] = useState<boolean | null>(null);

  useEffect(() => {
    Promise.all([listarContasEmpresa(), obterConfigAppSeExistir(CONFIG_DV_CONTA)])
      .then(([cs, v]) => { setContas(cs); setAplicada(v !== null); })
      .catch(() => setAplicada(false));
  }, []);

  const opcoes = [
    { value: "", label: "CORA (como era até nov/2026)" },
    ...contas.filter((c) => c.ativa && c.tipo === "corrente")
      .map((c) => ({ value: c.id, label: rotuloConta(c) })),
  ];

  return (
    <div className="flex items-start justify-between gap-4 flex-wrap border-t border-stone-100 pt-4">
      <div className="text-sm text-stone-600 max-w-xl space-y-1">
        <p><b className="text-stone-800">Banco da linha de saldo de Despesas Variáveis</b></p>
        <p className="text-xs leading-relaxed">
          Conta onde nasce a linha automática <b>Despesa Variável — Saldo do mês</b>. Ao trocar, as linhas de
          saldo ainda <b>Provisionado DV</b>, do mês atual em diante, mudam junto; as de meses anteriores ficam
          como estão. Na conta Sicredi, o saldo entra no resgate da programação mensal (Provisionados).
        </p>
        {aplicada === false && (
          <p className="text-xs text-amber-700">Disponível depois que a migration 0072 for aplicada no banco.</p>
        )}
      </div>
      {aplicada === null && <Loader2 size={16} className="animate-spin text-stone-400" />}
      {aplicada && (
        <ParametroSelect chave={CONFIG_DV_CONTA} fallback="" canEdit={canEdit}
          rotuloSucesso="Banco da linha de saldo DV atualizado — as linhas em aberto foram junto"
          opcoes={opcoes} />
      )}
    </div>
  );
}

/**
 * Textos das opções da Origem do recurso (0074, docx 11.12 item 1.7). O nome da
 * conta continua vindo do apelido em Bancos (vale no sistema inteiro); aqui só a
 * descrição depois dele. Vazio = texto padrão.
 */
function TextosOrigemRecurso({ canEdit }: { canEdit: boolean }) {
  const [aplicada, setAplicada] = useState<boolean | null>(null);
  useEffect(() => {
    obterConfigAppSeExistir(CONFIG_ORIGEM_ROTULOS.geraPadrao)
      .then((v) => setAplicada(v !== null))
      .catch(() => setAplicada(false));
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Origem do recurso — textos das opções</CardTitle>
        <ListChecks size={16} className="text-stone-400" />
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-stone-500 leading-relaxed">
          As opções aparecem como <b>nome da conta — descrição</b>. O nome vem do cadastro em Bancos; aqui vocês
          ajustam a descrição. Campo vazio = texto padrão (mostrado em cinza).
        </p>
        {aplicada === null && <Loader2 size={16} className="animate-spin text-stone-400" />}
        {aplicada === false && (
          <p className="text-xs text-amber-700">Disponível depois que a migration 0074 for aplicada no banco.</p>
        )}
        {aplicada && (
          <>
            <LinhaRegra titulo="Conta padrão" ajuda="Gera o resgate na conta padrão dos resgates.">
              <ParametroTexto chave={CONFIG_ORIGEM_ROTULOS.geraPadrao} canEdit={canEdit}
                placeholder={ROTULOS_ORIGEM_PADRAO.geraPadrao} rotuloSucesso="Texto da conta padrão atualizado" />
            </LinhaRegra>
            <LinhaRegra titulo="Outras contas" ajuda="Gera o resgate na conta escolhida.">
              <ParametroTexto chave={CONFIG_ORIGEM_ROTULOS.geraConta} canEdit={canEdit}
                placeholder={ROTULOS_ORIGEM_PADRAO.geraConta} rotuloSucesso="Texto das outras contas atualizado" />
            </LinhaRegra>
            <LinhaRegra titulo="Já coberto" ajuda="Não gera nada: o resgate foi lançado à parte (global).">
              <ParametroTexto chave={CONFIG_ORIGEM_ROTULOS.coberto} canEdit={canEdit}
                placeholder={ROTULOS_ORIGEM_PADRAO.coberto} rotuloSucesso="Texto do já coberto atualizado" />
            </LinhaRegra>
            <LinhaRegra titulo="Saldo da própria conta" ajuda="Texto completo da opção (sem nome de conta).">
              <ParametroTexto chave={CONFIG_ORIGEM_ROTULOS.saldo} canEdit={canEdit}
                placeholder={ROTULOS_ORIGEM_PADRAO.saldo} rotuloSucesso="Texto do saldo da própria conta atualizado" />
            </LinhaRegra>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * "Espelhar ano" (17-ago) — saiu do Provisionamento Anual a pedido da Adri
 * (vídeo de 11.12): o Provisionamento é para consultar; executar fica aqui.
 */
function EspelharAnoConfig({ canEdit: podeConfig }: { canEdit: boolean }) {
  // Grava lançamentos no Financeiro: precisa editar Configurações E o Financeiro
  // (o RLS de transacoes_empresa barraria de qualquer jeito — revisão de 13-dez).
  const { podeEditar } = usePermissoes();
  const canEdit = podeConfig && podeEditar("financeiro");
  // DL (Adri, 14-dez): grava no detalhado por sócio — precisa editar a DL.
  const canEditDl = podeConfig && podeEditar("distribuicao");
  const [aberto, setAberto] = useState(false);
  const [abertoDl, setAbertoDl] = useState(false);
  const [anos, setAnos] = useState<string[]>([]);
  const anoCorrente = String(new Date().getFullYear());
  useEffect(() => {
    listarAnosDisponiveis().then(setAnos).catch(() => setAnos([anoCorrente]));
  }, [anoCorrente]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Provisionamento Anual — Espelhar ano</CardTitle>
        <CopyPlus size={16} className="text-stone-400" />
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-stone-600 leading-relaxed max-w-xl">
          Copia as despesas fixas e periódicas do Financeiro, e o detalhado por sócio da Distribuição de Lucro, de um ano
          para o seguinte, já provisionados, sem lançar item por item.
          Depois, para ajustar as descrições em lote, use no Financeiro: selecione os lançamentos e{" "}
          <b>Alterar… → Descrição</b>.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setAberto(true)} disabled={!canEdit}
            title={canEdit ? undefined : "Precisa poder editar Configurações e o Financeiro"}>
            <CopyPlus size={14} /> Espelhar ano — Financeiro
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAbertoDl(true)} disabled={!canEditDl}
            title={canEditDl ? "Copia o detalhado por sócio da Distribuição de Lucro para o ano seguinte" : "Precisa poder editar Configurações e a Distribuição de Lucro"}>
            <CopyPlus size={14} /> Espelhar ano — Distribuição de Lucro
          </Button>
        </div>
        <EspelharAnoModal
          open={aberto}
          onClose={() => setAberto(false)}
          anoOrigem={anos.includes(anoCorrente) ? anoCorrente : (anos[anos.length - 1] ?? anoCorrente)}
          anos={anos.length ? anos : [anoCorrente]}
          onConcluido={() => setAberto(false)}
          podeEditarOverride={canEdit}
        />
        <EspelharDlModal
          open={abertoDl}
          onClose={() => setAbertoDl(false)}
          anoOrigem={anos.includes(anoCorrente) ? anoCorrente : (anos[anos.length - 1] ?? anoCorrente)}
          anos={anos.length ? anos : [anoCorrente]}
          podeEditar={canEditDl}
        />
      </CardContent>
    </Card>
  );
}

function LinhaRegra({ titulo, ajuda, children }: { titulo: string; ajuda: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 flex-wrap">
      <div className="text-sm text-stone-600 max-w-md space-y-0.5">
        <p className="text-stone-800 font-medium">{titulo}</p>
        <p className="text-xs leading-relaxed">{ajuda}</p>
      </div>
      {children}
    </div>
  );
}

/** Lista ligada a uma chave do app_config — salva ao escolher. */
function ParametroSelect({
  chave, fallback, opcoes, canEdit, rotuloSucesso,
}: {
  chave: string;
  fallback: string;
  opcoes: { value: string; label: string }[];
  canEdit: boolean;
  rotuloSucesso: string;
}) {
  const toast = useToast();
  const [valor, setValor] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    obterConfigApp(chave, fallback).then(setValor).catch(() => setValor(fallback));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  async function escolher(novo: string) {
    if (salvando || novo === valor) return;
    const anterior = valor;
    setValor(novo);
    setSalvando(true);
    try {
      await salvarConfigApp(chave, novo);
      toast.success(rotuloSucesso);
    } catch (e: unknown) {
      setValor(anterior);
      toast.error("Não foi possível salvar", (e as Error).message ?? String(e));
    } finally {
      setSalvando(false);
    }
  }

  if (valor === null) return <Loader2 size={16} className="animate-spin text-stone-400" />;
  // Valor gravado que não está na lista (ex.: conta desativada) continua visível.
  const lista = opcoes.some((o) => o.value === valor) ? opcoes : [{ value: valor, label: "Conta inválida — usando o padrão" }, ...opcoes];
  return (
    <select
      value={valor}
      onChange={(e) => escolher(e.target.value)}
      disabled={!canEdit || salvando}
      title={canEdit ? undefined : "Apenas quem edita Configurações pode alterar"}
      className="h-9 max-w-[18rem] rounded-lg border border-stone-200 bg-white px-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-accent-400 disabled:opacity-50"
    >
      {lista.map((o) => <option key={o.value || "vazio"} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** Texto ligado a uma chave do app_config — salva ao sair do campo (ou Enter). */
function ParametroTexto({
  chave, placeholder, canEdit, rotuloSucesso,
}: {
  chave: string;
  placeholder: string;
  canEdit: boolean;
  rotuloSucesso: string;
}) {
  const toast = useToast();
  const [valor, setValor] = useState<string | null>(null);
  const [original, setOriginal] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    obterConfigApp(chave, "")
      .then((v) => { setValor(v); setOriginal(v); })
      .catch(() => { setValor(""); setOriginal(""); });
  }, [chave]);

  async function salvar() {
    if (valor === null || salvando) return;
    const limpo = valor.trim();
    if (limpo === original) { setValor(limpo); return; }
    setSalvando(true);
    try {
      await salvarConfigApp(chave, limpo);
      setOriginal(limpo);
      setValor(limpo);
      toast.success(rotuloSucesso);
    } catch (e: unknown) {
      toast.error("Não foi possível salvar", (e as Error).message ?? String(e));
      setValor(original);
    } finally {
      setSalvando(false);
    }
  }

  if (valor === null) return <Loader2 size={16} className="animate-spin text-stone-400" />;
  return (
    <input
      type="text"
      value={valor}
      placeholder={placeholder}
      maxLength={200}
      disabled={!canEdit || salvando}
      onChange={(e) => setValor(e.target.value)}
      onBlur={salvar}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      title={canEdit ? "Digite e saia do campo (ou tecle Enter) para salvar" : "Apenas quem edita Configurações pode alterar"}
      className="w-72 h-9 rounded-lg border border-stone-200 px-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-accent-400 disabled:opacity-50"
    />
  );
}

/** Chave liga/desliga ("on"/"off") do app_config — salva ao clicar. */
function ParametroChave({
  chave, canEdit, rotuloSucesso,
}: {
  chave: string;
  canEdit: boolean;
  rotuloSucesso: (ligado: boolean) => string;
}) {
  const toast = useToast();
  const [ligado, setLigado] = useState<boolean | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    obterConfigApp(chave, "on").then((v) => setLigado(v !== "off")).catch(() => setLigado(true));
  }, [chave]);

  async function alternar() {
    if (ligado === null || salvando) return;
    const novo = !ligado;
    setSalvando(true);
    try {
      await salvarConfigApp(chave, novo ? "on" : "off");
      setLigado(novo);
      toast.success(rotuloSucesso(novo));
    } catch (e: unknown) {
      toast.error("Não foi possível salvar", (e as Error).message ?? String(e));
    } finally {
      setSalvando(false);
    }
  }

  if (ligado === null) return <Loader2 size={16} className="animate-spin text-stone-400" />;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      disabled={!canEdit || salvando}
      onClick={alternar}
      title={canEdit ? undefined : "Apenas quem edita Configurações pode alterar"}
      className={`relative inline-flex h-7 w-28 items-center rounded-full transition-colors text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        ligado ? "bg-emerald-600 text-white" : "bg-stone-300 text-stone-700"
      }`}
    >
      <span className={`absolute h-5 w-5 rounded-full bg-white shadow transition-all ${ligado ? "right-1" : "left-1"}`} />
      <span className={`w-full ${ligado ? "pr-7 text-right" : "pl-7 text-left"} px-3`}>
        {salvando ? "…" : ligado ? "LIGADO" : "DESLIGADO"}
      </span>
    </button>
  );
}

/**
 * Campo numérico ligado a uma chave do app_config. Salva no blur/Enter e só
 * grava quando o valor realmente mudou — evita escrita a cada foco perdido.
 */
function ParametroNumerico({
  chave, fallback, sufixo, largura, canEdit, min, max, rotuloSucesso,
}: {
  chave: string;
  fallback: string;
  sufixo: string;
  largura: string;
  canEdit: boolean;
  min?: number;
  max?: number;
  rotuloSucesso: string;
}) {
  const toast = useToast();
  const [valor, setValor] = useState<string | null>(null);
  const [original, setOriginal] = useState<string>(fallback);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    obterConfigApp(chave, fallback)
      .then((v) => { setValor(v); setOriginal(v); })
      .catch(() => { setValor(fallback); setOriginal(fallback); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  async function salvar() {
    if (valor === null || salvando || valor === original) return;
    const n = Number(valor);
    if (!Number.isFinite(n) || n < (min ?? 0) || (max != null && n > max)) {
      toast.warning("Valor inválido", `Informe um número entre ${min ?? 0} e ${max ?? "…"}.`);
      setValor(original);
      return;
    }
    setSalvando(true);
    try {
      await salvarConfigApp(chave, String(n));
      setOriginal(String(n));
      setValor(String(n));
      toast.success(rotuloSucesso);
    } catch (e: unknown) {
      toast.error("Não foi possível salvar", (e as Error).message ?? String(e));
      setValor(original);
    } finally {
      setSalvando(false);
    }
  }

  if (valor === null) {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-stone-400">
        <Loader2 size={16} className="animate-spin" /> Carregando…
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <span className="text-xs text-stone-400 uppercase font-semibold">{sufixo}</span>
      <input
        type="number"
        value={valor}
        min={min}
        max={max}
        disabled={!canEdit || salvando}
        onChange={(e) => setValor(e.target.value)}
        onBlur={salvar}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        title={canEdit ? "Digite e saia do campo (ou tecle Enter) para salvar" : "Apenas quem edita Configurações pode alterar"}
        className={`${largura} h-9 rounded-lg border border-stone-200 px-2.5 text-sm text-right tabular-nums focus:outline-none focus:ring-1 focus:ring-accent-400 disabled:opacity-50`}
      />
      {salvando && <Loader2 size={14} className="animate-spin text-stone-400" />}
    </span>
  );
}
