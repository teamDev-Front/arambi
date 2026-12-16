-- ============================================================================
-- 0076 — DL: forma de pagamento do repasse em Configurações → Automações
-- ============================================================================
-- Pedido da Adriane (16-dez-2026, autorizado pela Ana): o repasse é feito por
-- Pix, mas "Consolidar repasse" criava as 3 linhas como Transferência e ela
-- trocava à mão. A forma passa a vir de Automações → Distribuição de Lucros
-- (chave dl_repasse_forma_pgto), com Pix de padrão.
--
--   • vale para as 3 linhas do repasse: saída da conta de origem, entrada no
--     INTER e distribuição para os sócios;
--   • só para os repasses consolidados a partir daqui: nenhum lançamento que já
--     existe é alterado;
--   • o resgate não muda: só cartão de crédito tem regra própria (0048), e ele
--     não é aceito aqui.
--
-- Pré-requisito: 0074. Idempotente.

insert into public.app_config (chave, valor, descricao) values
  ('dl_repasse_forma_pgto', 'pix',
   'Forma de pagamento das 3 linhas criadas por "Consolidar repasse" da DL: pix (padrão) ou transferencia. Vale para os próximos repasses. Migration 0076.')
on conflict (chave) do nothing;

-- Chave ausente ou com valor desconhecido = Pix: um valor errado na configuração
-- não pode impedir o repasse nem cair na regra do cartão.
create or replace function public.fn_dl_forma_repasse()
returns public.forma_pgto language sql stable as $$
  select case lower(coalesce(public.fn_app_config('dl_repasse_forma_pgto'), ''))
           when 'transferencia' then 'transferencia'
           else 'pix'
         end::public.forma_pgto
$$;

comment on function public.fn_dl_forma_repasse() is
  'Forma de pagamento do repasse da DL escolhida em Automações (dl_repasse_forma_pgto); padrão Pix. Migration 0076.';

-- Consolidar repasse — corpo da 0074; muda só a forma de pagamento das 3 linhas.
create or replace function public.fn_consolidar_repasse_dl(
  p_mes text,
  p_data date default current_date,
  p_incluir_transferencia boolean default true
)
returns uuid
language plpgsql
as $$
declare
  v_soma   numeric(15,2);
  v_qtd    int;
  v_grupo  text := 'dl_repasse:' || gen_random_uuid();
  v_origem uuid;
  v_inter  uuid;
  v_global uuid;
  v_mes_humano text;
  v_forma  public.forma_pgto := public.fn_dl_forma_repasse();
  v_f_socios uuid := public.fn_fornecedor_id('Sócios Aramburu Participações');
  v_f_part   uuid := public.fn_fornecedor_id('Aramburu Participações Ltda');
  v_f_agro   uuid := public.fn_fornecedor_id('Agropecuária Aramburu Ltda');
begin
  if p_mes is null or p_mes !~ '^\d{4}-\d{2}$' then
    raise exception 'Mês inválido (esperado YYYY-MM).';
  end if;

  select coalesce(sum(valor), 0), count(*) into v_soma, v_qtd
  from public.transacoes_socio
  where mes_referencia = p_mes and status = 'a_pagar' and repasse_id is null;

  if v_qtd = 0 then
    raise exception 'Nenhum lançamento detalhado com status "A repassar" (e sem repasse) em %.', p_mes;
  end if;
  if v_soma <= 0 then
    raise exception 'A soma do detalhado "A repassar" de % é R$ % — verifique os valores antes de consolidar.', p_mes, v_soma;
  end if;

  perform 1 from public.classificacao_financeira where codigo in ((select public.fn_cod('dl')),(select public.fn_cod('dl_lucros')),(select public.fn_cod('transf_enviadas_conta')),(select public.fn_cod('transf_enviadas')),(select public.fn_cod('transf_recebidas_conta')),(select public.fn_cod('transf_recebidas')))
  having count(*) = 6;
  if not found then
    raise exception 'Plano de contas incompleto: são necessárias as classificações %/%, %/% e %/% (Configurações → Plano de Contas).',
      public.fn_cod('dl'), public.fn_cod('dl_lucros'), public.fn_cod('transf_enviadas_conta'), public.fn_cod('transf_enviadas'), public.fn_cod('transf_recebidas_conta'), public.fn_cod('transf_recebidas');
  end if;

  select id into v_inter from public.contas_bancarias_empresa
   where ativa = true and banco ilike '%inter%' order by ordem nulls last limit 1;
  if v_inter is null then
    raise exception 'Conta do Banco Inter não encontrada em Bancos (necessária para o repasse).';
  end if;

  if p_incluir_transferencia then
    v_origem := public.fn_conta_origem_dl();
    if v_origem is null then
      raise exception 'Conta de origem da Distribuição de Lucros não encontrada — escolha em Configurações → Automações.';
    end if;
  end if;

  v_mes_humano := substring(p_mes from 6 for 2) || '/' || substring(p_mes from 1 for 4);

  -- 0073: o par da perna não barra o repasse pela validação de saldo (vale só
  -- nesta transação).
  perform set_config('arambi.invest_sem_validacao', 'on', true);

  -- Global 2.8 — saída do INTER para os sócios, "A repassar".
  insert into public.transacoes_empresa (
    data, conta_contabil_cod, centro_custo_cod, tipo_despesa,
    descricao, obs_obra, forma_pgto, conta_bancaria_id,
    status, valor, observacao, origem_planilha, fornecedor_id, fornecedor_nome
  ) values (
    p_data, public.fn_cod('dl'), public.fn_cod('dl_lucros'), 'sem',
    'Distribuição de Lucro — repasse ' || v_mes_humano,
    'sem', v_forma, v_inter,
    'a_repassar', -v_soma,
    'Consolidado automaticamente de ' || v_qtd || ' lançamento(s) detalhado(s) por sócio (tela Distribuição de Lucro).',
    v_grupo, v_f_socios, 'Sócios Aramburu Participações'
  ) returning id into v_global;

  -- Par de transferência conta de origem → INTER (2.9.1 / 1.9.1).
  -- 0073: a perna que sai da corrente Sicredi GERA o resgate; 0074: na conta e
  -- na data escolhidas em Automações → DL (ou "já coberta", se lá estiver "não").
  if p_incluir_transferencia then
    insert into public.transacoes_empresa (
      data, conta_contabil_cod, centro_custo_cod, tipo_despesa,
      descricao, obs_obra, forma_pgto, conta_bancaria_id,
      status, valor, observacao, origem_planilha, fornecedor_id, fornecedor_nome,
      resgate_origem_id, dispensa_resgate
    ) values (
      p_data, public.fn_cod('transf_enviadas_conta'), public.fn_cod('transf_enviadas'), 'sem',
      'Transf. Entre Contas_Distribuição de Lucro ' || v_mes_humano,
      'sem', v_forma, v_origem,
      'a_pagar', -v_soma, null, v_grupo, v_f_part, 'Aramburu Participações Ltda',
      public.fn_dl_origem_recurso(v_origem),
      -- 0074: "Gera resgate: não" em Automações → DL = a perna nasce "já coberta".
      public.fn_dl_origem_recurso(v_origem) is not null
        and public.fn_app_config('dl_resgate_gera', 'on') = 'off'
    ), (
      p_data, public.fn_cod('transf_recebidas_conta'), public.fn_cod('transf_recebidas'), 'sem',
      'Transf. Entre Contas_Distribuição de Lucro ' || v_mes_humano,
      'sem', v_forma, v_inter,
      'a_receber', v_soma, null, v_grupo, v_f_agro, 'Agropecuária Aramburu Ltda',
      null, false
    );
  end if;

  update public.transacoes_socio
     set repasse_id = v_global
   where mes_referencia = p_mes and status = 'a_pagar' and repasse_id is null;

  return v_global;
end;
$$;
