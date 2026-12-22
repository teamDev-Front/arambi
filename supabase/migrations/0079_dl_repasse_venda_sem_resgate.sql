-- ============================================================================
-- 0079 — Repasse de VENDA ao sócio sai do saldo da conta corrente (sem resgate)
-- ============================================================================
-- Pedido da Adriane (22-dez-2026): a venda destinada à Ana Beatriz entra na
-- conta da empresa e é repassada ao Inter e depois à conta dela. Não precisa de
-- resgate. Mas o Provisionado DL global do mês somava esse repasse e puxava o
-- resgate do Sicredi Fácil: a projeção mostrava o dinheiro duas vezes na conta
-- corrente (fev/2027: R$ 159 mil que não vão existir).
--
-- Agora, do jeito que ela sugeriu:
--   • a DL provisionada do mês vira DUAS linhas automáticas, com a mesma
--     descrição: a de sempre (puxa o resgate, como hoje) e a do repasse de venda
--     (etiqueta dl_auto:<mês>:venda), com origem do recurso = saldo da própria
--     conta corrente e a observação dizendo que é repasse de venda e de qual sócio;
--   • no "Consolidar repasse", a perna que sai da conta corrente também se divide:
--     a parte da venda nasce do saldo da conta, sem resgate;
--   • reparo: refaz as linhas do mês atual em diante.
-- Repasse de venda = lançamento do detalhado gerado pela Venda Futura
-- (venda_auto:) ou com a classificação de contratos de venda (nome com "venda").
-- Repasses já consolidados ficam como estão.
--
-- Pré-requisitos: 0069, 0074, 0076. Idempotente.

create or replace function public.fn_dl_eh_repasse_venda(p_origem text, p_classificacao text)
returns boolean language sql stable as $$
  select coalesce(p_origem, '') like 'venda_auto:%'
      or exists (select 1 from public.classificacao_pessoal c
                  where c.codigo = p_classificacao and c.nome ilike '%venda%')
$$;

comment on function public.fn_dl_eh_repasse_venda(text, text) is
  'Lançamento do detalhado da DL que é repasse de venda ao sócio: gerado pela Venda Futura (venda_auto:) ou classificado como contrato de venda. Sai do saldo da conta corrente, sem resgate. Migration 0079.';

-- SOMASE da DL: corpo da 0069, agora com duas linhas por mês.
create or replace function public.fn_sync_provisionado_dl(p_mes text)
returns void
language plpgsql
as $$
declare
  v_tag       text := 'dl_auto:' || p_mes;
  v_tag_venda text := 'dl_auto:' || p_mes || ':venda';             -- 0079
  v_soma      numeric(15,2);
  v_venda     numeric(15,2);
  v_socios    text;
  v_obs_venda text;
  v_banco     uuid;
  v_id        uuid;
begin
  if p_mes is null then return; end if;

  if not exists (select 1 from public.classificacao_financeira where codigo = (select public.fn_cod('dl')))
     or not exists (select 1 from public.classificacao_financeira where codigo = (select public.fn_cod('dl_lucros'))) then
    return;
  end if;

  begin
    perform public.fn_dl_readotar_orfa(p_mes);
  exception when others then
    null;
  end;

  if exists (
    select 1 from public.transacoes_empresa
    where mes_referencia = p_mes
      and centro_custo_cod = (select public.fn_cod('dl_lucros'))
      and status in ('provisionado', 'provisionado_dl')
      and (origem_planilha is null or origem_planilha not like 'dl_auto:%')
  ) then
    return;
  end if;

  select coalesce(sum(t.valor) filter (where not public.fn_dl_eh_repasse_venda(t.origem_planilha, t.classificacao_pessoal)), 0),
         coalesce(sum(t.valor) filter (where public.fn_dl_eh_repasse_venda(t.origem_planilha, t.classificacao_pessoal)), 0),
         string_agg(distinct coalesce(nullif(btrim(s.apelido), ''), s.nome_completo), ', ')
           filter (where public.fn_dl_eh_repasse_venda(t.origem_planilha, t.classificacao_pessoal))
    into v_soma, v_venda, v_socios
    from public.transacoes_socio t
    left join public.socios s on s.id = t.socio_id
   where t.mes_referencia = p_mes and t.status = 'provisionado';

  v_banco := public.fn_conta_origem_dl();   -- 0069 (era o CORA fixo)

  -- 1) A linha de sempre: puxa o resgate do mês.
  if v_soma <= 0 then
    -- O resgate mensal que a linha alimentava encolhe junto (0069).
    for v_id in
      delete from public.transacoes_empresa where origem_planilha = v_tag
      returning resgate_auto_id
    loop
      if v_id is not null then perform public.fn_resgate_invest_recalc(v_id, false); end if;
    end loop;
  else
    select id into v_id from public.transacoes_empresa where origem_planilha = v_tag limit 1;

    if v_id is not null then
      update public.transacoes_empresa set valor = -v_soma
       where id = v_id and valor is distinct from -v_soma;      -- 0079: só grava se mudou
      perform public.fn_resgate_religar_titulo(v_id);   -- 0069
    else
      insert into public.transacoes_empresa (
        data, conta_contabil_cod, centro_custo_cod, tipo_despesa,
        descricao, obs_obra, forma_pgto, conta_bancaria_id,
        status, valor, observacao, origem_planilha, fornecedor_id, fornecedor_nome
      ) values (
        to_date(p_mes || '-01', 'YYYY-MM-DD'), public.fn_cod('dl'), public.fn_cod('dl_lucros'), 'sem',
        public.fn_dl_descricao_auto(),
        'sem', 'sem', v_banco,
        'provisionado_dl', -v_soma,
        'Linha mantida automaticamente pela soma do detalhado por sócio (tela Distribuição de Lucro). Não editar o valor à mão.',
        v_tag, public.fn_fornecedor_id('Aramburu Participações Ltda'), 'Aramburu Participações Ltda'
      )
      returning id into v_id;
      perform public.fn_resgate_religar_titulo(v_id);   -- 0069
    end if;
  end if;

  -- 2) Repasse de venda (0079): sai do saldo da própria conta, sem resgate.
  if v_venda <= 0 then
    delete from public.transacoes_empresa where origem_planilha = v_tag_venda;
  else
    v_obs_venda := 'Repasse de venda' || coalesce(' — ' || v_socios, '') ||
      '. Sai do saldo da própria conta corrente (o valor da venda entra aqui antes do repasse): não gera resgate. ' ||
      'Linha mantida automaticamente pela soma do detalhado por sócio. Não editar o valor à mão.';
    v_id := null;
    update public.transacoes_empresa
       set valor = -v_venda, observacao = v_obs_venda, dispensa_resgate = true, resgate_origem_id = null
     where origem_planilha = v_tag_venda
       and (valor is distinct from -v_venda or observacao is distinct from v_obs_venda
            or dispensa_resgate is distinct from true or resgate_origem_id is not null)
    returning id into v_id;

    if v_id is null and not exists (select 1 from public.transacoes_empresa where origem_planilha = v_tag_venda) then
      insert into public.transacoes_empresa (
        data, conta_contabil_cod, centro_custo_cod, tipo_despesa,
        descricao, obs_obra, forma_pgto, conta_bancaria_id,
        status, valor, observacao, origem_planilha, fornecedor_id, fornecedor_nome,
        resgate_origem_id, dispensa_resgate
      ) values (
        to_date(p_mes || '-01', 'YYYY-MM-DD'), public.fn_cod('dl'), public.fn_cod('dl_lucros'), 'sem',
        public.fn_dl_descricao_auto(),
        'sem', 'sem', v_banco,
        'provisionado_dl', -v_venda, v_obs_venda,
        v_tag_venda, public.fn_fornecedor_id('Aramburu Participações Ltda'), 'Aramburu Participações Ltda',
        null, true
      );
    end if;
  end if;
exception when others then
  null;
end;
$$;

-- Consolidar repasse: corpo da 0076; a perna da conta corrente se divide (0079).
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
  v_venda  numeric(15,2);                                          -- 0079
  v_socios text;                                                   -- 0079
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
    -- 0079: o repasse de VENDA (o dinheiro da venda já entrou na conta) sai do
    -- saldo da própria conta corrente, sem resgate. O resto segue a regra da DL.
    select coalesce(sum(t.valor), 0),
           string_agg(distinct coalesce(nullif(btrim(s.apelido), ''), s.nome_completo), ', ')
      into v_venda, v_socios
      from public.transacoes_socio t
      left join public.socios s on s.id = t.socio_id
     where t.mes_referencia = p_mes and t.status = 'a_pagar' and t.repasse_id is null
       and public.fn_dl_eh_repasse_venda(t.origem_planilha, t.classificacao_pessoal);

    if v_soma - v_venda > 0 then
      insert into public.transacoes_empresa (
        data, conta_contabil_cod, centro_custo_cod, tipo_despesa,
        descricao, obs_obra, forma_pgto, conta_bancaria_id,
        status, valor, observacao, origem_planilha, fornecedor_id, fornecedor_nome,
        resgate_origem_id, dispensa_resgate
      ) values (
        p_data, public.fn_cod('transf_enviadas_conta'), public.fn_cod('transf_enviadas'), 'sem',
        'Transf. Entre Contas_Distribuição de Lucro ' || v_mes_humano,
        'sem', v_forma, v_origem,
        'a_pagar', -(v_soma - v_venda), null, v_grupo, v_f_part, 'Aramburu Participações Ltda',
        public.fn_dl_origem_recurso(v_origem),
        -- 0074: "Gera resgate: não" em Automações → DL = a perna nasce "já coberta".
        public.fn_dl_origem_recurso(v_origem) is not null
          and public.fn_app_config('dl_resgate_gera', 'on') = 'off'
      );
    end if;

    if v_venda > 0 then
      insert into public.transacoes_empresa (
        data, conta_contabil_cod, centro_custo_cod, tipo_despesa,
        descricao, obs_obra, forma_pgto, conta_bancaria_id,
        status, valor, observacao, origem_planilha, fornecedor_id, fornecedor_nome,
        resgate_origem_id, dispensa_resgate
      ) values (
        p_data, public.fn_cod('transf_enviadas_conta'), public.fn_cod('transf_enviadas'), 'sem',
        'Transf. Entre Contas_Distribuição de Lucro ' || v_mes_humano,
        'sem', v_forma, v_origem,
        'a_pagar', -v_venda,
        'Repasse de venda' || coalesce(' — ' || v_socios, '') ||
          '. Sai do saldo da própria conta corrente (o valor da venda já entrou aqui): não gera resgate.',
        v_grupo, v_f_part, 'Aramburu Participações Ltda',
        null, true
      );
    end if;

    insert into public.transacoes_empresa (
      data, conta_contabil_cod, centro_custo_cod, tipo_despesa,
      descricao, obs_obra, forma_pgto, conta_bancaria_id,
      status, valor, observacao, origem_planilha, fornecedor_id, fornecedor_nome,
      resgate_origem_id, dispensa_resgate
    ) values (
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

-- Reparo: refaz as linhas da DL do mês atual em diante.
do $$
declare
  v_mes text;
begin
  perform set_config('arambi.invest_sem_validacao', 'on', true);
  for v_mes in
    select distinct mes_referencia
      from public.transacoes_socio
     where status = 'provisionado'
       and mes_referencia >= to_char(public.fn_hoje_brasilia(), 'YYYY-MM')
    union
    select distinct mes_referencia
      from public.transacoes_empresa
     where origem_planilha like 'dl_auto:%'
       and mes_referencia >= to_char(public.fn_hoje_brasilia(), 'YYYY-MM')
     order by 1
  loop
    perform public.fn_sync_provisionado_dl(v_mes);
  end loop;
end $$;

-- Resultado: DL provisionada por mês (com e sem resgate) e o resgate programado.
select to_char(to_date(m.mes || '-01', 'YYYY-MM-DD'), 'MM/YYYY') as mes,
       coalesce(to_char(-(select valor from public.transacoes_empresa where origem_planilha = 'dl_auto:' || m.mes), 'FM999G999G990D00'), '—') as dl_com_resgate,
       coalesce(to_char(-(select valor from public.transacoes_empresa where origem_planilha = 'dl_auto:' || m.mes || ':venda'), 'FM999G999G990D00'), '—') as repasse_venda_sem_resgate,
       coalesce((select observacao from public.transacoes_empresa where origem_planilha = 'dl_auto:' || m.mes || ':venda'), '') as observacao_venda,
       coalesce(to_char((select valor from public.transacoes_empresa where origem_planilha = 'auto:resgate_invest_prov:' || m.mes and status = 'resgate'), 'FM999G999G990D00'), '—') as resgate_programado,
       case when (select coalesce(sum(valor), 0) from public.transacoes_socio where mes_referencia = m.mes and status = 'provisionado')
               = (select coalesce(-sum(valor), 0) from public.transacoes_empresa where origem_planilha in ('dl_auto:' || m.mes, 'dl_auto:' || m.mes || ':venda'))
            then 'ok' else 'CONFERIR' end as detalhado_bate
  from (select distinct mes_referencia as mes
          from public.transacoes_socio
         where status = 'provisionado'
           and mes_referencia >= to_char(public.fn_hoje_brasilia(), 'YYYY-MM')) m
 order by m.mes;
