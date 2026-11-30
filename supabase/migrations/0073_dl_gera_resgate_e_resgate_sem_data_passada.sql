-- ============================================================================
-- 0073 — Repasse da DL gera o resgate + resgate nunca nasce com data passada
-- ============================================================================
-- Pedidos da Adri (WhatsApp 27-nov-2026), com a configuração que ela usa desde
-- o fim de novembro: conta padrão = SICREDI FUNDO EMPRESARIAL, data = dia útil
-- anterior, um resgate por dia, descrição "Resgate Fundo Empresarial".
--
-- 1) "Não está gerando o resgate da conta padrão (fundo empresarial) nos casos
--    dos repasses (DL)."
--    A 0070 fazia a perna de saída da DL (corrente Sicredi) nascer JÁ COBERTA,
--    supondo o resgate global do 1º dia útil lançado à mão. Os repasses do meio
--    do mês (05/11, 10/11, 12/11, 17/11, 27/11) não têm global por trás: o
--    resgate não nascia e ela lançava à mão. Agora a perna nasce com origem =
--    conta da programação (Fundo) e GERA o par como qualquer título. Com a origem
--    igual à conta padrão, entra no resgate do dia junto com os demais títulos
--    que caem na mesma data de resgate (27/11, os dois lançados no dia: 1.000,00
--    da vidraçaria + 1.446,92 da DL = 2.446,92, um por dia). Título programado
--    antes, com resgate no dia útil anterior, fica naquele resgate (como no
--    extrato: são dois resgates no banco).
--    Quando ela lançar um resgate global à mão, marca a perna como "Já coberto"
--    na Origem do recurso, como em qualquer título.
--
-- 2) "Como eu estou fazendo um pgto com a data de hoje, eu não faria um resgate
--    ontem, nós conseguimos gerar com a data de hoje?"
--    Com a regra "dia útil anterior", o título lançado no próprio dia do
--    pagamento ganhava resgate com data de ontem. Agora, se o dia útil anterior
--    já passou (é antes de hoje, horário de Brasília) e o pagamento é hoje ou
--    depois, o resgate vai para o dia do pagamento. Programado com antecedência
--    continua no dia útil anterior; lançamento retroativo (vencimento já passado)
--    segue a regra de antes.
--
--    Como a data passa a depender de "hoje", um título já ligado a um resgate do
--    dia que continua válido (no dia útil anterior, ou no próprio dia quando o
--    dia útil anterior já passou) não muda de resgate quando o vínculo é
--    recalculado em outro dia (sync da DL/DV, troca da forma de pagamento etc.).
--
-- A consolidação e o desfazer do repasse nunca foram barrados pela validação de
-- saldo (a perna não gerava par) e a tela da DL não tem "Executar mesmo assim":
-- os dois seguem sem a validação (a mesma chave que o reparo da 0070 usa).
--
-- Sem reparo de dados: em 30-nov não havia perna da DL em aberto (as de
-- novembro estão pagas e a de 27/11 ela acertou à mão). Uma perna "já coberta"
-- pode ter sido marcada de propósito (resgate global lançado à mão), então a
-- migration só LISTA as que estiverem em aberto, para conferência.
--
-- Sem coluna nova e sem foreign key. Depende da 0070. Idempotente.

do $$
begin
  if not exists (select 1 from pg_proc where proname = 'fn_resgate_origem_efetiva') then
    raise exception 'Aplique a 0070_resgate_pela_origem_do_recurso.sql antes da 0073.';
  end if;
end $$;

-- ###########################################################################
-- 1) Data do resgate: a regra configurada, sem nascer no passado
-- ###########################################################################
create or replace function public.fn_hoje_brasilia()
returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

comment on function public.fn_hoje_brasilia() is
  'Data de hoje no horário de Brasília (o banco roda em UTC: depois das 21h já seria amanhã). Migration 0073.';

-- A regra pura (corpo da 0068): mesmo dia ou dia útil anterior sem atravessar o mês.
create or replace function public.fn_dia_resgate_regra(p_venc date)
returns date
language plpgsql
stable
as $$
declare
  v_dia date;
begin
  if p_venc is null then return null; end if;

  -- 0068: o Sicredinvest Automático resgata no fim do dia do pagamento.
  if public.fn_app_config('resgate_data_regra', 'dia_util_anterior') = 'mesmo_dia' then
    return p_venc;
  end if;

  v_dia := public.fn_dia_util_anterior(p_venc);
  -- 0050: atravessou a virada do mês → resgata no próprio dia do vencimento.
  if to_char(v_dia, 'YYYY-MM') is distinct from to_char(p_venc, 'YYYY-MM') then
    return p_venc;
  end if;
  return v_dia;
end;
$$;

comment on function public.fn_dia_resgate_regra(date) is
  'Data do resgate pela regra configurada, sem olhar o dia de hoje: no próprio dia (resgate_data_regra = mesmo_dia, 0068) ou no dia útil anterior, sem atravessar o mês (0050). Migration 0073.';

create or replace function public.fn_dia_resgate(p_venc date)
returns date
language plpgsql
stable
as $$
declare
  v_dia  date;
  v_hoje date := public.fn_hoje_brasilia();
begin
  if p_venc is null then return null; end if;
  v_dia := public.fn_dia_resgate_regra(p_venc);

  -- 0073: pagamento de hoje (ou de um dia à frente, lançado no fim de semana)
  -- cujo dia útil anterior já passou → o resgate é no próprio dia do pagamento.
  if v_dia < v_hoje and p_venc >= v_hoje then
    return p_venc;
  end if;
  return v_dia;
end;
$$;

comment on function public.fn_dia_resgate(date) is
  'Data do resgate automático de um título: a da regra (fn_dia_resgate_regra) ou, se ela já passou e o pagamento é hoje ou depois, o próprio dia do pagamento (0073).';

-- ###########################################################################
-- 2) O vínculo atual ainda vale? (para a data não "pular" num recálculo)
-- ###########################################################################
-- Mesma etiqueta de fn_resgate_invest_obter (0070), sem criar nada.
create or replace function public.fn_resgate_tag_dia(p_dia date, p_lote text, p_origem uuid)
returns text language sql stable as $$
  select 'auto:resgate_invest:' || to_char(p_dia, 'YYYY-MM-DD') || '#' || public.fn_resgate_lote_efetivo(p_lote)
         || coalesce(':C' || public.fn_resgate_origem_efetiva(p_origem)::text, '')
$$;

comment on function public.fn_resgate_tag_dia(date, text, uuid) is
  'Etiqueta do resgate do dia para a data, o lote e a origem do recurso informados — a mesma que fn_resgate_invest_obter usa. Migration 0073.';

-- true = o título já está num resgate do dia (em aberto) que continua certo para
-- ele: mesma conta e mesmo lote, no dia da regra OU no próprio dia do pagamento.
-- O próprio dia só vale quando o dia da regra já passou (só então o piso de
-- hoje pode tê-lo escolhido); com antecedência, o certo é o dia da regra.
-- Com agrupamento por agendamento o lote é novo a cada transação, então nunca
-- vale e o comportamento fica o de antes.
create or replace function public.fn_resgate_dia_ainda_vale(
  p_resgate uuid,
  p_forma   public.forma_pgto,
  p_venc    date,
  p_status  public.status_aramburu,
  p_lote    text,
  p_origem  uuid
)
returns boolean language sql stable as $$
  select p_resgate is not null
     and p_venc is not null
     and not public.fn_titulo_provisionado(p_status)
     and p_forma is distinct from 'cartao_credito'::public.forma_pgto
     and exists (
       select 1
         from public.transacoes_empresa r
        where r.id = p_resgate
          and r.status in ('resgate', 'a_resgatar')
          and (r.origem_planilha = public.fn_resgate_tag_dia(public.fn_dia_resgate_regra(p_venc), p_lote, p_origem)
               or (public.fn_dia_resgate_regra(p_venc) < public.fn_hoje_brasilia()
                   and r.origem_planilha = public.fn_resgate_tag_dia(p_venc, p_lote, p_origem))))
$$;

comment on function public.fn_resgate_dia_ainda_vale(uuid, public.forma_pgto, date, public.status_aramburu, text, uuid) is
  'true quando o resgate do dia já ligado ao título continua válido (mesma conta e lote, no dia da regra ou no dia do pagamento): o recálculo não o troca por outro só porque "hoje" mudou. Migration 0073.';

-- ###########################################################################
-- 3) Religar — corpo da 0070, mantendo o vínculo que ainda vale
-- ###########################################################################
create or replace function public.fn_resgate_religar_titulo(p_id uuid)
returns void
language plpgsql
as $$
declare
  v_t      public.transacoes_empresa%rowtype;
  v_alvo   uuid;
  v_antigo uuid;
  v_lote   text := public.fn_resgate_lote();
begin
  select * into v_t from public.transacoes_empresa where id = p_id;
  if not found then return; end if;
  v_antigo := v_t.resgate_auto_id;

  if public.fn_resgates_auto_sicredi_ativos()
     and public.fn_titulo_puxa_resgate(v_t.conta_bancaria_id, v_t.valor, v_t.status, v_t.dispensa_resgate) then
    if public.fn_resgate_dia_ainda_vale(
         v_antigo, v_t.forma_pgto, v_t.data, v_t.status, v_lote, v_t.resgate_origem_id) then
      v_alvo := v_antigo;   -- 0073
    else
      v_alvo := public.fn_resgate_alvo_do_titulo(
        v_t.forma_pgto, v_t.data, v_t.status, v_lote, v_t.resgate_origem_id);
    end if;
  end if;

  if v_alvo is distinct from v_antigo then
    update public.transacoes_empresa set resgate_auto_id = v_alvo where id = p_id;
    if v_antigo is not null then perform public.fn_resgate_invest_recalc(v_antigo, false); end if;
  end if;
  if v_alvo is not null then perform public.fn_resgate_invest_recalc(v_alvo, false); end if;
end;
$$;

comment on function public.fn_resgate_religar_titulo(uuid) is
  'Vincula o lançamento ao resgate certo e recalcula o antigo e o novo — o que tg_te_resgate_invest_link/recalc fazem, para quando a mudança vem de dentro de outro gatilho (guarda de profundidade). Sem validação de saldo. Mantém o resgate do dia que ainda vale (0073). Migrations 0069/0070/0073.';

-- ###########################################################################
-- 4) Gatilho de vínculo — corpo da 0070, mantendo o vínculo que ainda vale
-- ###########################################################################
create or replace function public.tg_te_resgate_invest_link()
returns trigger
language plpgsql
as $$
declare
  v_sic            uuid;
  v_eh_driver      boolean;
  v_era_driver     boolean;
  v_status_resgate public.status_aramburu;
  v_alvo           uuid;
  v_prov_old       boolean;
  v_prov_new       boolean;
begin
  if pg_trigger_depth() > 1 then return new; end if;

  v_sic := public.fn_conta_sicredi_corrente();
  if v_sic is null then return new; end if;

  -- As próprias linhas de resgate (todas as famílias e o espelho) nunca são título.
  if new.origem_planilha like 'auto:resgate_invest%' then
    return new;
  end if;

  v_eh_driver := public.fn_titulo_puxa_resgate(
    new.conta_bancaria_id, new.valor, new.status, new.dispensa_resgate);

  if tg_op = 'INSERT' then
    if v_eh_driver and public.fn_resgates_auto_sicredi_ativos() then
      new.resgate_auto_id := public.fn_resgate_alvo_do_titulo(
        new.forma_pgto, new.data, new.status, public.fn_resgate_lote(), new.resgate_origem_id);
    end if;
    return new;
  end if;

  -- UPDATE
  v_era_driver := public.fn_titulo_puxa_resgate(
    old.conta_bancaria_id, old.valor, old.status, old.dispensa_resgate);

  if not v_eh_driver then
    -- Saiu do escopo (mudou de banco, virou entrada, virou APLICAÇÃO, foi marcado
    -- como pago pelo saldo da conta ou já coberto por resgate lançado à parte)
    -- → desvincula; o AFTER recalcula o resgate antigo, que encolhe (ou some).
    new.resgate_auto_id := null;
    return new;
  end if;

  if new.resgate_auto_id is null then
    -- Título sem resgate porque ela apagou o par continua sem — a não ser que
    -- agora tenha passado a puxar, ou que ela tenha escolhido outra origem.
    if (not v_era_driver or new.resgate_origem_id is distinct from old.resgate_origem_id)
       and public.fn_resgates_auto_sicredi_ativos() then
      new.resgate_auto_id := public.fn_resgate_alvo_do_titulo(
        new.forma_pgto, new.data, new.status, public.fn_resgate_lote(), new.resgate_origem_id);
    end if;
    return new;
  end if;

  v_prov_old := public.fn_titulo_provisionado(old.status);
  v_prov_new := public.fn_titulo_provisionado(new.status);

  -- Muda de resgate quando muda o vencimento, a forma de pagamento, a origem do
  -- recurso OU quando o título sai da programação e vai para o banco (0053).
  if new.data is distinct from old.data
     or new.forma_pgto is distinct from old.forma_pgto
     or new.resgate_origem_id is distinct from old.resgate_origem_id
     or v_prov_new is distinct from v_prov_old then

    select status into v_status_resgate
      from public.transacoes_empresa where id = new.resgate_auto_id;

    if v_status_resgate is null then
      new.resgate_auto_id := public.fn_resgate_alvo_do_titulo(
        new.forma_pgto, new.data, new.status, public.fn_resgate_lote(), new.resgate_origem_id);
    elsif v_status_resgate <> 'resgatado'
          and not public.fn_resgate_dia_ainda_vale(          -- 0073
                new.resgate_auto_id, new.forma_pgto, new.data, new.status,
                public.fn_resgate_lote(), new.resgate_origem_id) then
      v_alvo := public.fn_resgate_alvo_do_titulo(
        new.forma_pgto, new.data, new.status, public.fn_resgate_lote(), new.resgate_origem_id);
      if v_alvo is distinct from new.resgate_auto_id then
        new.resgate_auto_id := v_alvo;
      end if;
    end if;
  end if;

  return new;
end;
$$;

comment on function public.tg_te_resgate_invest_link() is
  'Vincula títulos do Sicredi ao resgate certo: mensal programado enquanto provisionado, do dia na conta da origem do recurso depois que vai para o banco (0053/0070); fatura no cartão (0048); fora do escopo os pagos pelo saldo da conta (0049), os já cobertos por resgate à parte (0070) e as APLICAÇÕES (0054). O resgate do dia que ainda vale não é trocado num recálculo (0073).';

-- ###########################################################################
-- 5) Repasse da DL: a perna de saída GERA o resgate — corpo da 0070
-- ###########################################################################
comment on function public.fn_dl_origem_recurso(uuid) is
  'Origem do recurso da saída da DL: saindo da corrente Sicredi, a conta da programação mensal (Fundo). A perna gera o par como qualquer título (0073); quando houver resgate global lançado à mão, ela marca "Já coberto". Migrations 0069/0070/0073.';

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
    'sem', 'transferencia', v_inter,
    'a_repassar', -v_soma,
    'Consolidado automaticamente de ' || v_qtd || ' lançamento(s) detalhado(s) por sócio (tela Distribuição de Lucro).',
    v_grupo, v_f_socios, 'Sócios Aramburu Participações'
  ) returning id into v_global;

  -- Par de transferência conta de origem → INTER (2.9.1 / 1.9.1).
  -- 0073: a perna que sai da corrente Sicredi GERA o resgate (origem = Fundo,
  -- sem "já coberto"); com a origem igual à conta padrão, soma no resgate do dia.
  if p_incluir_transferencia then
    insert into public.transacoes_empresa (
      data, conta_contabil_cod, centro_custo_cod, tipo_despesa,
      descricao, obs_obra, forma_pgto, conta_bancaria_id,
      status, valor, observacao, origem_planilha, fornecedor_id, fornecedor_nome,
      resgate_origem_id, dispensa_resgate
    ) values (
      p_data, public.fn_cod('transf_enviadas_conta'), public.fn_cod('transf_enviadas'), 'sem',
      'Transf. Entre Contas_Distribuição de Lucro ' || v_mes_humano,
      'sem', 'transferencia', v_origem,
      'a_pagar', -v_soma, null, v_grupo, v_f_part, 'Aramburu Participações Ltda',
      public.fn_dl_origem_recurso(v_origem),
      false
    ), (
      p_data, public.fn_cod('transf_recebidas_conta'), public.fn_cod('transf_recebidas'), 'sem',
      'Transf. Entre Contas_Distribuição de Lucro ' || v_mes_humano,
      'sem', 'transferencia', v_inter,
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

-- Desfazer o repasse — corpo da 0044; a remoção do par também não esbarra na
-- validação de saldo.
create or replace function public.fn_desfazer_repasse_dl(p_repasse_id uuid)
returns void
language plpgsql
as $$
declare
  v_tag text;
begin
  select origem_planilha into v_tag
  from public.transacoes_empresa
  where id = p_repasse_id and origem_planilha like 'dl_repasse:%';

  if v_tag is null then
    raise exception 'Lançamento não é um repasse consolidado pelo sistema.';
  end if;

  if exists (
    select 1 from public.transacoes_empresa
    where origem_planilha = v_tag and status not in ('a_pagar', 'a_receber', 'a_repassar')
  ) then
    raise exception 'Este repasse já tem lançamentos baixados (Pago/Recebido/Repassado) — dê baixa manualmente ou estorne antes de desfazer.';
  end if;

  perform set_config('arambi.invest_sem_validacao', 'on', true);   -- 0073

  update public.transacoes_socio set repasse_id = null where repasse_id = p_repasse_id;
  delete from public.transacoes_empresa where origem_planilha = v_tag;
end;
$$;

-- ###########################################################################
-- 6) Conferência (sem alterar nada) — pernas da DL em aberto "já cobertas"
-- ###########################################################################
-- Nasceram cobertas pela regra antiga ou foram marcadas de propósito (resgate
-- global lançado à mão). Quem decide é ela: para gerar o par, trocar a Origem
-- do recurso da perna de "Já coberto" para o Fundo.
do $$
declare
  v_sic uuid := public.fn_conta_sicredi_corrente();
  r     record;
  v_qtd int := 0;
begin
  if v_sic is null then return; end if;
  for r in
    select t.data, t.valor, t.descricao
      from public.transacoes_empresa t
     where t.conta_bancaria_id = v_sic
       and t.valor < 0
       and t.status = 'a_pagar'
       and t.origem_planilha like 'dl_repasse:%'
       and t.dispensa_resgate
     order by t.data
  loop
    v_qtd := v_qtd + 1;
    raise notice '0073: perna da DL em aberto marcada "já coberto": % | % | %', r.data, r.valor, r.descricao;
  end loop;
  raise notice '0073: % perna(s) da DL em aberto marcadas "já coberto" (nada foi alterado).', v_qtd;
end $$;
