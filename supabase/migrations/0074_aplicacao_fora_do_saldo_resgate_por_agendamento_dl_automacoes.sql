-- ============================================================================
-- 0074 — Aplicação fora do saldo, resgate por dia de agendamento, Automações da
--        DL, textos da Origem do recurso, Colaboradores só do Super Admin e
--        troca de texto na descrição em lote
-- ============================================================================
-- Pedidos da Adri (WhatsApp 01/12 e 08/12, docx "Sistema AramBI - dia 11.12"):
--
-- 1) "Aplicação" (amarelo) não mexe no saldo. Pela regra dela, só verde (Pago,
--    Repassado, Aplicado, Resgatado) e azul-claro (Recebido) contam. Desde a 0033
--    a view de saldo contava 'aplicacao' como realizado (e até como entrada). O
--    mesmo valia no fluxo por banco, no fluxo mensal e no aviso de saldo do
--    resgate. A entrada automática na conta de investimento (0069) espelhava
--    Aplicação como "A receber"; passa a "Provisionado" (amarelo ↔ amarelo).
--    O saldo projetado passa a incluir 'a_aplicar' (era o único previsto de fora:
--    a entrada espelho entrava e a saída não).
--
-- 2) Resgate já agendado não soma com o novo (docx, item 3.1). Com "um resgate
--    por dia", tudo que caía na mesma data entrava na mesma linha, inclusive o que
--    ela já tinha agendado no banco semanas antes. Agora é um resgate por dia DE
--    AGENDAMENTO: o que vai ao banco no mesmo dia soma (ex.: 27/11, DL + vidraçaria
--    = 2.446,92); o que foi agendado em outro dia para a mesma data fica em outra
--    linha. A etiqueta ganha a data do agendamento (…#D20261202). As linhas
--    antigas (…#D) continuam valendo para os títulos que já estão nelas.
--
-- 3) Automações → DL (docx, item 1.1): gera resgate (sim/não), conta do resgate e
--    data (mesmo dia ou dia útil anterior; vazio = a regra geral). Valem para os
--    repasses consolidados daqui para frente.
--
-- 4) Origem do recurso (docx, item 1.7): as descrições fixas viram chaves de
--    Automações (a tela usa o texto padrão quando a chave está vazia).
--
-- 5) Colaboradores sai de Configurações e vai para Acessos, só com o Super Admin
--    (docx, item 1.3): a gravação na tabela passa a exigir o Super Admin.
--
-- 6) Alterar descrições em lote (docx, item 2.1, depois do "Espelhar ano"):
--    fn_substituir_descricao troca um texto por outro nos lançamentos escolhidos
--    (com desfazer).
--
-- Sem coluna nova e sem foreign key. Depende da 0073. Idempotente.

do $$
begin
  if not exists (select 1 from pg_proc where proname = 'fn_resgate_dia_ainda_vale') then
    raise exception 'Aplique a 0073_dl_gera_resgate_e_resgate_sem_data_passada.sql antes da 0074.';
  end if;
end $$;

-- ###########################################################################
-- 1) "Aplicação" fora do saldo realizado
-- ###########################################################################
create or replace view public.v_saldo_atual_por_banco
with (security_invoker = true) as
select
  cb.id                as conta_bancaria_id,
  cb.nome              as banco_nome,
  cb.apelido           as banco_apelido,
  cb.banco             as banco_instituicao,
  cb.agencia           as banco_agencia,
  cb.ordem             as banco_ordem,

  -- Saldo conciliado (soma de tudo que de fato entrou/saiu).
  -- 'resgate' (provisionado) REMOVIDO; 'resgatado' (realizado) mantido.
  -- 0074: 'aplicacao' (amarelo) também saiu: é programação, não movimento.
  coalesce(sum(te.valor) filter (
    where te.status in (
      'saldo_inicial',
      'recebido', 'pago',
      'repassado',
      'aplicado',
      'resgatado'
    )
  ), 0)                                                           as saldo_atual,

  -- Compromissos previstos
  coalesce(sum(te.valor) filter (where te.status = 'a_pagar'),    0) as a_pagar,
  coalesce(sum(te.valor) filter (where te.status = 'a_receber'),  0) as a_receber,
  coalesce(sum(te.valor) filter (where te.status = 'a_repassar'), 0) as a_repassar,
  coalesce(sum(te.valor) filter (where te.status = 'a_resgatar'), 0) as a_resgatar,
  coalesce(sum(te.valor) filter (
    where te.status in ('provisionado','provisionado_dl','provisionado_dv')
  ), 0)                                                           as provisionado,

  -- Quebra mais granular pro card (entradas / saídas realizadas separadas).
  -- 'resgate' (provisionado) REMOVIDO daqui também — não é entrada realizada.
  coalesce(sum(te.valor) filter (
    where te.status in ('saldo_inicial','recebido','resgatado')
  ), 0)                                                           as entradas_realizadas,
  coalesce(sum(te.valor) filter (
    where te.status in ('pago','repassado','aplicado')
  ), 0)                                                           as saidas_realizadas,

  -- Saldo "projetado" = saldo atual + previstos (inclui 'resgate', que lá segue
  -- anulando o 'provisionado'). Inalterado.
  coalesce(sum(te.valor) filter (
    where te.status in (
      'saldo_inicial','recebido','pago','repassado','aplicado','aplicacao','a_aplicar',
      'resgatado','resgate','a_pagar','a_receber','a_repassar','a_resgatar',
      'provisionado','provisionado_dl','provisionado_dv'
    )
  ), 0)                                                           as saldo_projetado,

  count(te.id)                                                    as total_lancamentos,

  -- Identificação completa (RF-FIN-01/02)
  cb.numero_banco      as banco_numero,
  cb.tipo_instituicao  as banco_tipo_instituicao,
  cb.numero_conta      as banco_numero_conta,
  cb.digito            as banco_digito,
  cb.tipo              as banco_tipo
from public.contas_bancarias_empresa cb
left join public.transacoes_empresa te on te.conta_bancaria_id = cb.id
where cb.ativa = true
group by cb.id, cb.nome, cb.apelido, cb.banco, cb.agencia, cb.ordem,
         cb.numero_banco, cb.tipo_instituicao, cb.numero_conta, cb.digito, cb.tipo
order by cb.ordem;

comment on view public.v_saldo_atual_por_banco is
  'Saldo bancário conciliado por banco (espelha "Saldo Disponível" da planilha) + '
  'identificação completa. saldo_atual conta só o realizado: sem "Resgate" provisionado '
  '(0033) e sem "Aplicação" amarela (0074). O projetado inclui A aplicar (0074).';

create or replace view public.v_fluxo_caixa_bancos
with (security_invoker = true) as
with meses as (
  select distinct mes_referencia
    from public.transacoes_empresa
   where mes_referencia is not null
),
contas as (
  select id, nome, apelido, banco, ordem
    from public.contas_bancarias_empresa
   where ativa = true and tipo = 'corrente'
),
mov as (
  select te.mes_referencia, te.conta_bancaria_id,
         coalesce(sum(te.valor) filter (where te.status in
           ('saldo_inicial','recebido','pago','repassado','aplicado','resgatado')), 0) as movimento
    from public.transacoes_empresa te
   where te.mes_referencia is not null
   group by 1, 2
),
grade as (
  select m.mes_referencia, c.id as conta_bancaria_id, c.nome, c.apelido, c.banco, c.ordem,
         coalesce(v.movimento, 0) as movimento
    from meses m
   cross join contas c
    left join mov v on v.mes_referencia = m.mes_referencia and v.conta_bancaria_id = c.id
),
acc as (
  select *,
         sum(movimento) over (partition by conta_bancaria_id order by mes_referencia
                              rows between unbounded preceding and current row) as saldo_final
    from grade
)
select
  mes_referencia,
  conta_bancaria_id,
  nome    as banco_nome,
  apelido as banco_apelido,
  banco   as banco_instituicao,
  ordem   as banco_ordem,
  (saldo_final - movimento)::numeric(15,2) as saldo_inicial,
  movimento::numeric(15,2)                 as movimento_mes,
  saldo_final::numeric(15,2)               as saldo_final
from acc
order by mes_referencia, ordem nulls last;

create or replace view public.v_fluxo_caixa_mensal
with (security_invoker = true) as
with por_mes as (
  select
    te.mes_referencia,
    -- Saldo disponível: SÓ contas-corrente (igual à planilha — investimentos ficam
    -- de fora; o dinheiro investido entra de volta via "resgate" do próximo mês).
    coalesce(sum(te.valor) filter (where te.status in
      ('saldo_inicial','recebido','pago','repassado','aplicado','resgatado','resgate')
      and cbe.tipo = 'corrente'), 0)                                                   as movimento_realizado,
    -- Saídas do mês (todas as contas): realizadas + provisionadas + a pagar — negativas
    coalesce(sum(te.valor) filter (where te.status in
      ('provisionado','provisionado_dv','provisionado_dl','a_pagar','a_repassar','a_aplicar','pago','repassado','aplicado','aplicacao')), 0) as saidas_mes,
    -- Resgates de investimento (entradas "certas" que caem na conta-corrente)
    coalesce(sum(te.valor) filter (where te.status in ('resgate','a_resgatar','resgatado')), 0) as resgate_mes,
    -- Outras entradas = a receber/recebido que NÃO são vendas (conta 1.2)
    coalesce(sum(te.valor) filter (where te.status in ('a_receber','recebido') and te.conta_contabil_cod not like ((select public.fn_cod('receita_parceria')) || '%')), 0) as outros_entradas_mes,
    -- Vendas (conta 1.2) — excluídas do indicador de próximo mês
    coalesce(sum(te.valor) filter (where te.status in ('a_receber','recebido') and te.conta_contabil_cod like ((select public.fn_cod('receita_parceria')) || '%')), 0) as vendas_mes
  from public.transacoes_empresa te
  left join public.contas_bancarias_empresa cbe on cbe.id = te.conta_bancaria_id
  where te.mes_referencia is not null
  group by te.mes_referencia
),
acc as (
  select
    *,
    sum(movimento_realizado) over (order by mes_referencia rows between unbounded preceding and current row) as saldo_final_acumulado
  from por_mes
)
select
  mes_referencia,
  saldo_final_acumulado,
  saidas_mes,
  resgate_mes,
  outros_entradas_mes,
  vendas_mes,
  coalesce(lead(saidas_mes) over (order by mes_referencia), 0)                         as saidas_proximo_mes,
  coalesce(lead(resgate_mes + outros_entradas_mes) over (order by mes_referencia), 0)  as entradas_garantidas_proximo_mes,
  saldo_final_acumulado
    + coalesce(lead(saidas_mes + resgate_mes + outros_entradas_mes) over (order by mes_referencia), 0) as saldo_menos_proximo_mes
from acc
order by mes_referencia;

revoke all on public.v_fluxo_caixa_mensal from anon;

-- Grade do Provisionamento Anual: Aplicação (amarelo) é provisionado, não realizado.
create or replace view public.v_provisionamento_anual
with (security_invoker = true) as
select
  te.mes_referencia,
  substring(te.mes_referencia from 1 for 4)                       as ano,
  te.conta_contabil_cod,
  cf.nome                                                          as conta_contabil_nome,
  cf.natureza,
  coalesce(sum(te.valor) filter (where te.status in
    ('saldo_inicial','recebido','pago','repassado','aplicado','resgatado')), 0)              as realizado,
  coalesce(sum(te.valor) filter (where te.status in
    ('a_pagar','a_receber','a_repassar','a_aplicar','a_resgatar')), 0)                      as em_aberto,
  coalesce(sum(te.valor) filter (where te.status in
    ('provisionado','provisionado_dl','provisionado_dv','resgate','aplicacao')), 0)         as provisionado,
  count(*)                                                                                   as qtd_lancamentos
from public.transacoes_empresa te
join public.classificacao_financeira cf on cf.codigo = te.conta_contabil_cod
group by te.mes_referencia, te.conta_contabil_cod, cf.nome, cf.natureza
order by te.mes_referencia, te.conta_contabil_cod;

-- Aviso de saldo do resgate — corpo da 0068, sem 'aplicacao' no saldo da conta.
create or replace function public.fn_resgate_invest_recalc(p_resgate_id uuid, p_validar boolean default true)
returns void
language plpgsql
as $$
declare
  v_resgate      public.transacoes_empresa%rowtype;
  v_total        numeric(15,2);
  v_eh_prog      boolean;
  v_status_novo  public.status_aramburu;
  v_invest       uuid := public.fn_resgate_conta_do_par(p_resgate_id);
  v_sic          uuid := public.fn_conta_sicredi_corrente();
  v_saldo_invest numeric(15,2);
  v_comprometido numeric(15,2);
  v_disponivel   numeric(15,2);
  v_nome_conta   text;
begin
  if p_resgate_id is null then return; end if;

  select * into v_resgate
    from public.transacoes_empresa
   where id = p_resgate_id
     and (origem_planilha like 'auto:resgate_invest:%'
       or origem_planilha like 'auto:resgate_invest_fatura:%'
       or origem_planilha like 'auto:resgate_invest_prov:%')
   for update;
  if not found then return; end if;

  if v_resgate.status = 'resgatado' then return; end if;

  v_eh_prog := v_resgate.origem_planilha like 'auto:resgate_invest_prov:%';

  select coalesce(sum(-valor), 0)
    into v_total
    from public.transacoes_empresa
   where resgate_auto_id = p_resgate_id;

  if v_total <= 0 then
    delete from public.transacoes_empresa where id = p_resgate_id;
    return;
  end if;

  v_status_novo := case when v_eh_prog then 'resgate' else 'a_resgatar' end;

  if p_validar and v_invest is not null
     and public.fn_app_config('resgate_validar_saldo', 'on') <> 'off' then   -- 0068
    select coalesce(sum(valor), 0) into v_saldo_invest
      from public.transacoes_empresa
     where conta_bancaria_id = v_invest
       and status in ('saldo_inicial', 'recebido', 'pago', 'repassado', 'aplicado', 'resgatado');   -- 0074: sem 'aplicacao'

    if exists (select 1 from public.transacoes_empresa where conta_bancaria_id = v_invest) then
      select coalesce(sum(valor), 0) into v_comprometido
        from public.transacoes_empresa
       where conta_bancaria_id = v_sic
         and conta_contabil_cod = (select public.fn_cod('resgate'))
         and status in ('resgate', 'a_resgatar')
         and id <> p_resgate_id
         and public.fn_resgate_conta_do_par(id) = v_invest;

      v_disponivel := v_saldo_invest - v_comprometido;
      if v_total > v_disponivel
         and coalesce(current_setting('arambi.invest_sem_validacao', true), 'off') <> 'on' then
        if v_invest is not distinct from public.fn_conta_sicredi_invest_padrao() then
          raise exception
            'Saldo insuficiente na conta Sicredi Invest: o resgate de % excede o disponível de % (saldo % menos % já comprometidos em outros resgates).',
            to_char(v_total, 'FM999G999G990D00'), to_char(v_disponivel, 'FM999G999G990D00'),
            to_char(v_saldo_invest, 'FM999G999G990D00'), to_char(v_comprometido, 'FM999G999G990D00');
        end if;

        select coalesce(nullif(btrim(apelido), ''), nome) into v_nome_conta
          from public.contas_bancarias_empresa where id = v_invest;
        raise exception
          'Saldo insuficiente na conta de investimento %: o resgate de % excede o disponível de % (saldo % menos % já comprometidos em outros resgates).',
          coalesce(v_nome_conta, 'escolhida'),
          to_char(v_total, 'FM999G999G990D00'), to_char(v_disponivel, 'FM999G999G990D00'),
          to_char(v_saldo_invest, 'FM999G999G990D00'), to_char(v_comprometido, 'FM999G999G990D00');
      end if;
    end if;
  end if;

  update public.transacoes_empresa
     set valor = v_total, status = v_status_novo
   where id = p_resgate_id
     and (valor is distinct from v_total or status is distinct from v_status_novo);
end;
$$;

-- Entrada automática da aplicação (0069): Aplicação (amarelo) → Provisionado.
create or replace function public.fn_aplicacao_status_entrada(p_status public.status_aramburu)
returns public.status_aramburu language sql immutable as $$
  select (case
    when p_status in ('aplicado', 'pago', 'recebido') then 'recebido'
    when p_status in ('provisionado', 'provisionado_dl', 'provisionado_dv', 'aplicacao') then 'provisionado'
    else 'a_receber'
  end)::public.status_aramburu
$$;

comment on function public.fn_aplicacao_status_entrada(public.status_aramburu) is
  'Status da entrada automática da aplicação a partir do status da saída: Aplicado → Recebido; Aplicação ou provisionado → Provisionado (0074, regra de cores da Adri); A aplicar/A pagar → A receber. Migrations 0069/0074.';

-- Reparo: entradas automáticas que estão com o status antigo.
update public.transacoes_empresa e
   set status = public.fn_aplicacao_status_entrada(s.status)
  from public.transacoes_empresa s
 where e.origem_planilha = 'auto:aplicacao:' || s.id::text
   and e.status is distinct from public.fn_aplicacao_status_entrada(s.status);

-- ###########################################################################
-- 2) Um resgate por dia DE AGENDAMENTO
-- ###########################################################################
-- A data do agendamento entra SÓ no resgate do dia. fn_resgate_lote_efetivo
-- (0068) continua igual: a fatura do cartão usa o mesmo lote e precisa seguir
-- com um resgate por mês (revisão de 13-dez).
create or replace function public.fn_resgate_lote_do_dia(p_lote text)
returns text language sql stable as $$
  select case when public.fn_resgate_lote_efetivo(p_lote) = 'D'
              then 'D' || to_char(public.fn_hoje_brasilia(), 'YYYYMMDD')
              else public.fn_resgate_lote_efetivo(p_lote) end
$$;

comment on function public.fn_resgate_lote_do_dia(text) is
  'Lote da etiqueta do resgate DO DIA: "D" + data do agendamento (um por dia de agendamento, 0074) quando resgate_agrupamento = dia; senão o lote da transação (0053). A fatura do cartão segue com fn_resgate_lote_efetivo. Migration 0074.';

update public.app_config
   set descricao = 'Resgate do dia: dia (um por dia de agendamento: soma o que foi ao banco no mesmo dia; o que já estava agendado antes para a mesma data fica em outra linha, 0074) ou agendamento (um por leva que foi ao banco junta — 0053). Migrations 0068/0074.'
 where chave = 'resgate_agrupamento';

-- Resgate do dia por conta — corpo da 0070, observação do agrupamento por dia nova.
create or replace function public.fn_resgate_invest_obter(p_dia date, p_lote text, p_origem uuid)
returns uuid
language plpgsql
as $$
declare
  v_sic    uuid := public.fn_conta_sicredi_corrente();
  v_forn   uuid;
  v_id     uuid;
  v_conta  uuid := public.fn_resgate_origem_efetiva(p_origem);
  v_tag    text := 'auto:resgate_invest:' || to_char(p_dia, 'YYYY-MM-DD') || '#' || public.fn_resgate_lote_do_dia(p_lote)   -- 0074: + data do agendamento
                   || case when public.fn_resgate_origem_efetiva(p_origem) is not null
                           then ':C' || public.fn_resgate_origem_efetiva(p_origem)::text else '' end;
begin
  if v_sic is null or p_dia is null then return null; end if;

  select id into v_id
    from public.transacoes_empresa
   where origem_planilha = v_tag
     and status in ('resgate', 'a_resgatar')
   order by created_at
   limit 1;
  if v_id is not null then return v_id; end if;

  select id into v_forn from public.fornecedores
   where nome = 'Banco Cooperativa Sicredi' limit 1;

  insert into public.transacoes_empresa
    (data, conta_contabil_cod, centro_custo_cod, tipo_despesa, obs_obra,
     forma_pgto, conta_bancaria_id, status, valor,
     fornecedor_id, fornecedor_nome, descricao, origem_planilha, observacao)
  values
    (p_dia, public.fn_cod('resgate'), public.fn_cod('resgate_sicredi'), 'sem', 'sem', 'sem',
     v_sic, 'a_resgatar', 0,
     v_forn, 'Banco Cooperativa Sicredi',
     case when v_conta is not null
       then 'Resgate ' || public.fn_conta_apelido(v_conta)
       else public.fn_resgate_descricao()
     end,
     v_tag,
     public.fn_resgate_observacao(
       case
         when v_conta is not null
           then 'Resgate da conta escolhida na origem do recurso: soma os títulos da conta corrente com essa origem neste dia.'
         when public.fn_app_config('resgate_agrupamento', 'agendamento') = 'dia'
           then 'Resgate do dia: soma os títulos da conta corrente que foram para o banco no mesmo dia (agendamento de ' ||
                to_char(public.fn_hoje_brasilia(), 'DD/MM/YYYY') || '). Um agendamento feito em outro dia para a mesma data gera outra linha.'
         else 'Resgate de um agendamento: soma os títulos que foram para o banco juntos, ' ||
              'com vencimento no dia útil seguinte. Um agendamento novo no mesmo dia gera ' ||
              'outra linha, para o extrato bater lançamento a lançamento.'
       end, v_conta is null))
  returning id into v_id;
  return v_id;
end;
$$;

-- A etiqueta do resgate bate com o dia, o lote e a conta? No agrupamento por dia,
-- qualquer data de agendamento serve (…#D, …#D20261202): o título que já está num
-- resgate do dia certo não muda de linha só porque o recálculo roda em outro dia.
create or replace function public.fn_resgate_tag_bate(p_tag text, p_dia date, p_lote text, p_origem uuid)
returns boolean language sql stable as $$
  select case
    when public.fn_resgate_lote_efetivo(p_lote) = 'D' then
      coalesce(p_tag ~ ('^auto:resgate_invest:' || to_char(p_dia, 'YYYY-MM-DD') || '#D[0-9]{0,8}'
                        || coalesce(':C' || public.fn_resgate_origem_efetiva(p_origem)::text, '') || '$'), false)
    else p_tag is not distinct from public.fn_resgate_tag_dia(p_dia, p_lote, p_origem)
  end
$$;

comment on function public.fn_resgate_tag_bate(text, date, text, uuid) is
  'true quando a etiqueta do resgate é a do dia, lote e conta informados; no agrupamento por dia aceita qualquer data de agendamento. Migration 0074.';

-- ###########################################################################
-- 3) Automações → DL: gera resgate, conta e data
-- ###########################################################################
insert into public.app_config (chave, valor, descricao) values
  ('dl_resgate_gera', 'on',
   'Repasse da DL gera o resgate da perna que sai da corrente Sicredi: on = gera (0073); off = a perna nasce "já coberta" (resgate lançado à mão). Migration 0074.'),
  ('dl_resgate_conta', '',
   'Conta de investimento do resgate da DL (id em Bancos). Vazio = a conta da programação mensal (Fundo). Migration 0074.'),
  ('dl_resgate_data_regra', '',
   'Data do resgate da DL: mesmo_dia (no dia da transferência) ou dia_util_anterior. Vazio = a regra geral dos resgates. Migration 0074.')
on conflict (chave) do nothing;

create or replace function public.fn_dl_origem_recurso(p_conta uuid)
returns uuid language sql stable as $$
  select case when p_conta is not null and p_conta = public.fn_conta_sicredi_corrente()
              then coalesce(public.fn_conta_investimento_configurada('dl_resgate_conta'),
                            public.fn_conta_resgate_programacao()) end
$$;

comment on function public.fn_dl_origem_recurso(uuid) is
  'Origem do recurso da saída da DL: saindo da corrente Sicredi, a conta escolhida em Automações → DL (dl_resgate_conta) ou, sem ela, a da programação mensal (Fundo). Migrations 0069/0070/0073/0074.';

-- Regra de data da DL: só vale para a perna do repasse (etiqueta dl_repasse:).
create or replace function public.fn_dl_resgate_data_regra()
returns text language sql stable as $$
  select case when public.fn_app_config('dl_resgate_data_regra', '') in ('mesmo_dia', 'dia_util_anterior')
              then public.fn_app_config('dl_resgate_data_regra', '') end
$$;

create or replace function public.fn_dia_resgate_regra_titulo(p_venc date, p_origem_planilha text)
returns date
language plpgsql
stable
as $$
declare
  v_regra text;
  v_dia   date;
begin
  if p_venc is null then return null; end if;
  if coalesce(p_origem_planilha, '') like 'dl_repasse:%' then
    v_regra := public.fn_dl_resgate_data_regra();
  end if;
  if v_regra is null then
    return public.fn_dia_resgate_regra(p_venc);
  end if;
  if v_regra = 'mesmo_dia' then
    return p_venc;
  end if;
  v_dia := public.fn_dia_util_anterior(p_venc);
  if to_char(v_dia, 'YYYY-MM') is distinct from to_char(p_venc, 'YYYY-MM') then
    return p_venc;
  end if;
  return v_dia;
end;
$$;

comment on function public.fn_dia_resgate_regra_titulo(date, text) is
  'Data do resgate pela regra, sem olhar o dia de hoje: a da DL (Automações → DL) para a perna do repasse; senão a regra geral (fn_dia_resgate_regra). Migration 0074.';

create or replace function public.fn_dia_resgate_titulo(p_venc date, p_origem_planilha text)
returns date
language plpgsql
stable
as $$
declare
  v_dia  date;
  v_hoje date := public.fn_hoje_brasilia();
begin
  if p_venc is null then return null; end if;
  v_dia := public.fn_dia_resgate_regra_titulo(p_venc, p_origem_planilha);
  -- 0073: o resgate nunca nasce no passado quando o pagamento é hoje ou depois.
  if v_dia < v_hoje and p_venc >= v_hoje then
    return p_venc;
  end if;
  return v_dia;
end;
$$;

comment on function public.fn_dia_resgate_titulo(date, text) is
  'Data do resgate de um título: a da regra (fn_dia_resgate_regra_titulo) ou, se ela já passou e o pagamento é hoje ou depois, o próprio dia do pagamento (0073). Migration 0074.';

create or replace function public.fn_resgate_alvo_do_titulo(
  p_forma           public.forma_pgto,
  p_venc            date,
  p_status          public.status_aramburu,
  p_lote            text,
  p_origem          uuid,
  p_origem_planilha text
)
returns uuid
language plpgsql
as $$
begin
  if p_venc is null then return null; end if;

  -- 🟡 Ainda é programação → linha única do mês, qualquer que seja a origem.
  if public.fn_titulo_provisionado(p_status) then
    return public.fn_resgate_prov_mensal_obter(p_venc);
  end if;

  -- 🔴 Já foi para o banco.
  if p_forma = 'cartao_credito' then
    return public.fn_resgate_fatura_cartao_obter(p_venc, p_lote);
  end if;
  return public.fn_resgate_invest_obter(public.fn_dia_resgate_titulo(p_venc, p_origem_planilha), p_lote, p_origem);
end;
$$;

comment on function public.fn_resgate_alvo_do_titulo(public.forma_pgto, date, public.status_aramburu, text, uuid, text) is
  'Resgate que deve receber um título do Sicredi: mensal programado enquanto provisionado (0053), consolidado da fatura no cartão (0048) ou do dia na conta da origem do recurso (0070), na data da regra do título (DL tem a sua, 0074).';

-- A assinatura de antes continua: sem a origem da linha, regra geral.
create or replace function public.fn_resgate_alvo_do_titulo(
  p_forma  public.forma_pgto,
  p_venc   date,
  p_status public.status_aramburu,
  p_lote   text,
  p_origem uuid
)
returns uuid language sql as $$
  select public.fn_resgate_alvo_do_titulo(p_forma, p_venc, p_status, p_lote, p_origem, null::text)
$$;

create or replace function public.fn_resgate_dia_ainda_vale(
  p_resgate         uuid,
  p_forma           public.forma_pgto,
  p_venc            date,
  p_status          public.status_aramburu,
  p_lote            text,
  p_origem          uuid,
  p_origem_planilha text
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
          and (public.fn_resgate_tag_bate(r.origem_planilha,
                 public.fn_dia_resgate_regra_titulo(p_venc, p_origem_planilha), p_lote, p_origem)
               or (public.fn_dia_resgate_regra_titulo(p_venc, p_origem_planilha) < public.fn_hoje_brasilia()
                   and public.fn_resgate_tag_bate(r.origem_planilha, p_venc, p_lote, p_origem))))
$$;

comment on function public.fn_resgate_dia_ainda_vale(uuid, public.forma_pgto, date, public.status_aramburu, text, uuid, text) is
  'true quando o resgate do dia já ligado ao título continua válido (mesma conta, no dia da regra do título ou no dia do pagamento; no agrupamento por dia, qualquer data de agendamento): o recálculo não o troca por outro. Migrations 0073/0074.';

create or replace function public.fn_resgate_dia_ainda_vale(
  p_resgate uuid,
  p_forma   public.forma_pgto,
  p_venc    date,
  p_status  public.status_aramburu,
  p_lote    text,
  p_origem  uuid
)
returns boolean language sql stable as $$
  select public.fn_resgate_dia_ainda_vale(p_resgate, p_forma, p_venc, p_status, p_lote, p_origem, null::text)
$$;

-- Religar — corpo da 0073, com a origem da linha.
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
         v_antigo, v_t.forma_pgto, v_t.data, v_t.status, v_lote, v_t.resgate_origem_id,
         v_t.origem_planilha) then   -- 0074: + origem (regra de data da DL)
      v_alvo := v_antigo;   -- 0073
    else
      v_alvo := public.fn_resgate_alvo_do_titulo(
        v_t.forma_pgto, v_t.data, v_t.status, v_lote, v_t.resgate_origem_id, v_t.origem_planilha);
    end if;
  end if;

  if v_alvo is distinct from v_antigo then
    update public.transacoes_empresa set resgate_auto_id = v_alvo where id = p_id;
    if v_antigo is not null then perform public.fn_resgate_invest_recalc(v_antigo, false); end if;
  end if;
  if v_alvo is not null then perform public.fn_resgate_invest_recalc(v_alvo, false); end if;
end;
$$;

-- Gatilho de vínculo — corpo da 0073, com a origem da linha.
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
        new.forma_pgto, new.data, new.status, public.fn_resgate_lote(), new.resgate_origem_id, new.origem_planilha);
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
        new.forma_pgto, new.data, new.status, public.fn_resgate_lote(), new.resgate_origem_id, new.origem_planilha);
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
        new.forma_pgto, new.data, new.status, public.fn_resgate_lote(), new.resgate_origem_id, new.origem_planilha);
    elsif v_status_resgate <> 'resgatado'
          and not public.fn_resgate_dia_ainda_vale(          -- 0073/0074
                new.resgate_auto_id, new.forma_pgto, new.data, new.status,
                public.fn_resgate_lote(), new.resgate_origem_id, new.origem_planilha) then
      v_alvo := public.fn_resgate_alvo_do_titulo(
        new.forma_pgto, new.data, new.status, public.fn_resgate_lote(), new.resgate_origem_id, new.origem_planilha);
      if v_alvo is distinct from new.resgate_auto_id then
        new.resgate_auto_id := v_alvo;
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- Consolidar repasse — corpo da 0073 + "gera resgate" de Automações → DL.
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
      'sem', 'transferencia', v_origem,
      'a_pagar', -v_soma, null, v_grupo, v_f_part, 'Aramburu Participações Ltda',
      public.fn_dl_origem_recurso(v_origem),
      -- 0074: "Gera resgate: não" em Automações → DL = a perna nasce "já coberta".
      public.fn_dl_origem_recurso(v_origem) is not null
        and public.fn_app_config('dl_resgate_gera', 'on') = 'off'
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

-- ###########################################################################
-- 4) Textos da Origem do recurso (a tela usa o padrão quando vazio)
-- ###########################################################################
insert into public.app_config (chave, valor, descricao) values
  ('origem_rotulo_gera_padrao', '',
   'Origem do recurso: texto da opção da conta padrão (depois do nome da conta). Vazio = "gera o resgate (padrão)". Migration 0074.'),
  ('origem_rotulo_gera_conta', '',
   'Origem do recurso: texto das outras contas que geram o resgate (depois do nome da conta). Vazio = "gera o resgate desta conta". Migration 0074.'),
  ('origem_rotulo_coberto', '',
   'Origem do recurso: texto da opção "já coberto" (depois do nome da conta). Vazio = "já coberto por resgate lançado (não gera)". Migration 0074.'),
  ('origem_rotulo_saldo', '',
   'Origem do recurso: texto da opção do saldo da própria conta. Vazio = "Saldo da própria conta (tarifas) — sem resgate". Migration 0074.')
on conflict (chave) do nothing;

-- ###########################################################################
-- 5) Colaboradores: gravação só do Super Admin (tela foi para Acessos)
-- ###########################################################################
drop policy if exists colaboradores_write on public.colaboradores;
create policy colaboradores_write on public.colaboradores
  for all
  using      ((select public.fn_is_admin()))
  with check ((select public.fn_is_admin()));

-- ###########################################################################
-- 6) Trocar texto na descrição de vários lançamentos (com desfazer)
-- ###########################################################################
-- security invoker: o RLS de transacoes_empresa decide quem pode. As linhas das
-- automações (resgates, DL, DV, aplicação) ficam de fora: a sincronia reescreveria.
create or replace function public.fn_substituir_descricao(p_ids uuid[], p_de text, p_para text)
returns integer
language plpgsql
security invoker
as $$
declare
  v_qtd integer;
begin
  if coalesce(p_de, '') = '' then
    raise exception 'Informe o texto a localizar.';
  end if;
  update public.transacoes_empresa
     set descricao = replace(descricao, p_de, coalesce(p_para, ''))
   where id = any(p_ids)
     and strpos(descricao, p_de) > 0
     and coalesce(origem_planilha, '') !~ '^(auto:|dl_auto:|dv_auto)';
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

comment on function public.fn_substituir_descricao(uuid[], text, text) is
  'Troca um texto por outro na descrição dos lançamentos informados (diferencia maiúsculas). Ignora as linhas das automações. Devolve quantos mudaram. Migration 0074.';

create or replace function public.fn_restaurar_descricoes(p_itens jsonb)
returns integer
language plpgsql
security invoker
as $$
declare
  v_qtd integer;
begin
  update public.transacoes_empresa t
     set descricao = i.descricao
    from jsonb_to_recordset(coalesce(p_itens, '[]'::jsonb)) as i(id uuid, descricao text)
   where t.id = i.id
     and t.descricao is distinct from i.descricao;
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

comment on function public.fn_restaurar_descricoes(jsonb) is
  'Desfazer do fn_substituir_descricao: grava de volta [{id, descricao}]. Migration 0074.';

revoke all on function public.fn_substituir_descricao(uuid[], text, text) from public, anon;
revoke all on function public.fn_restaurar_descricoes(jsonb) from public, anon;
grant execute on function public.fn_substituir_descricao(uuid[], text, text) to authenticated;
grant execute on function public.fn_restaurar_descricoes(jsonb) to authenticated;

-- ###########################################################################
-- 6b) Card "Contas pagas" (docx 11.12, item 1.8): contagem e soma no banco
-- ###########################################################################
-- Saídas com status Pago da competência escolhida (vazio = todas). security
-- invoker: o RLS decide o que entra. A tela usa isto em vez de ler as linhas.
create or replace function public.fn_contas_pagas_resumo(p_meses text[] default null)
returns table (qtd bigint, total numeric)
language sql
stable
security invoker
as $$
  select count(*), coalesce(sum(t.valor), 0)
    from public.transacoes_empresa t
   where t.status = 'pago'
     and t.valor < 0
     and (p_meses is null or cardinality(p_meses) = 0 or t.mes_referencia = any(p_meses))
$$;

comment on function public.fn_contas_pagas_resumo(text[]) is
  'Card "Contas pagas" do Financeiro: quantidade e soma das saídas Pago nas competências informadas (vazio = todas). Migration 0074.';

revoke all on function public.fn_contas_pagas_resumo(text[]) from public, anon;
grant execute on function public.fn_contas_pagas_resumo(text[]) to authenticated;

-- ###########################################################################
-- 7) Conferência: as views recriadas seguem com o RLS de quem consulta (0060)
-- ###########################################################################
do $$
declare v_falta text;
begin
  select string_agg(c.relname, ', ') into v_falta
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
   where c.relname in ('v_saldo_atual_por_banco', 'v_fluxo_caixa_bancos', 'v_fluxo_caixa_mensal', 'v_provisionamento_anual')
     and not coalesce('security_invoker=true' = any(c.reloptions), false);
  if v_falta is not null then
    raise exception '0074: view(s) sem security_invoker: %', v_falta;
  end if;
end $$;
