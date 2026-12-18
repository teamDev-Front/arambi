-- ============================================================================
-- 0077 — Fluxo de Caixa: contas Sicredi encerradas voltam a contar
-- ============================================================================
-- Pedido da Adriane (18-dez-2026, conferência de 2026): de julho em diante as
-- Saídas vinham sem os resgates e o "Saldo (−) contas do próximo mês" sem a
-- Sicredinvest (julho: 213.048,53 em vez de 233.827,09; outubro negativo).
--
-- Causa: o cálculo usa a marca "Compõe o Saldo Fluxo de Caixa" de cada conta
-- (Bancos), e ela vale para TODOS os meses. Ao encerrar contas Sicredi em
-- dezembro a marca foi tirada, e os meses em que elas foram usadas perderam os
-- resgates e o saldo. Nenhum lançamento mudou.
--
-- Aqui: recoloca a marca nas contas que a planilha (VS 5) soma — todas, menos
-- Inter e XP. Conta encerrada tem saldo zero, então não muda os próximos meses.
-- A tela Bancos passa a pedir confirmação antes de desmarcar.
--
-- Não altera lançamentos, views nem funções. Idempotente.

do $$
declare
  v_alvo  constant text[] := array['CORA', 'SICREDI', 'SICREDI MJU', 'SICREDINVEST',
    'SICREDI FUNDO EMPRESARIAL', 'SICREDINVEST AUTOMATICO', 'SICREDI FACIL'];
  v_falta text;
begin
  select string_agg(a, ', ') into v_falta
    from unnest(v_alvo) a
   where not exists (select 1 from public.contas_bancarias_empresa c
                      where translate(upper(trim(c.apelido)), 'ÁÀÂÃÉÊÍÓÔÕÚÇ', 'AAAAEEIOOOUC') = a);
  if v_falta is not null then
    raise exception '0077: conta(s) não encontrada(s) em Bancos pelo apelido: %. Nada foi alterado.', v_falta;
  end if;
end $$;

comment on column public.contas_bancarias_empresa.compoe_fluxo_caixa is
  'Soma no "Saldo Fluxo de Caixa", nas Saídas (resgates) e no "Saldo (−) contas do próximo mês", em TODOS os meses. Conta encerrada continua marcada (saldo zero não muda os próximos meses). Padrão da planilha VS 5: todas, menos Inter e XP. Migrations 0060/0077.';

-- Recoloca a marca e mostra como estava e como ficou.
with antes as (
  select id, apelido, ativa, ordem, compoe_fluxo_caixa as marca from public.contas_bancarias_empresa
), marcadas as (
  update public.contas_bancarias_empresa c
     set compoe_fluxo_caixa = true
   where translate(upper(trim(c.apelido)), 'ÁÀÂÃÉÊÍÓÔÕÚÇ', 'AAAAEEIOOOUC') in ('CORA', 'SICREDI', 'SICREDI MJU',
           'SICREDINVEST', 'SICREDI FUNDO EMPRESARIAL', 'SICREDINVEST AUTOMATICO', 'SICREDI FACIL')
     and c.compoe_fluxo_caixa is distinct from true
  returning c.id, c.compoe_fluxo_caixa
)
select a.apelido, a.ativa,
       case when a.marca then 'sim' else 'NÃO' end                                  as contava_antes,
       case when coalesce(m.compoe_fluxo_caixa, a.marca) then 'sim' else 'NÃO' end as conta_agora
  from antes a
  left join marcadas m using (id)
 order by a.ordem nulls last, a.apelido;
