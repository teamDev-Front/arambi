-- ============================================================================
-- 0078 — Programação de resgates segue a conta atual · espelhamento sem a frase
--        fixa · documentos com mais de um tipo
-- ============================================================================
-- Pedidos da Adriane (19 a 21-dez-2026):
--
-- A) RESGATE PROGRAMADO (provisionados de 2027 fora da soma do Sicredi Fácil)
--    A programação de 2027 nasceu quando a conta era o Fundo Empresarial. A
--    saída (espelho) de um resgate nunca troca de conta depois de criada, então
--    ela apagou essas linhas. Linha automática não vai para a Lixeira, e o título
--    que perde o resgate só voltava a ter um se a ORIGEM DO RECURSO mudasse — e
--    escolher o Sicredi Fácil, que é a conta padrão, grava o mesmo valor de antes.
--    Agora:
--      • a programação do mês atual em diante (linhas "Provisionados de MM/AAAA")
--        sai da conta configurada hoje em Automações (resgate_conta_programacao),
--        desde que ela esteja ativa. Resgate do dia, de fatura e o que já foi
--        resgatado continuam onde nasceram;
--      • título PROVISIONADO do mês atual em diante que estiver sem resgate volta
--        para a programação do mês assim que for salvo (antes: só mudando a origem);
--      • reparo: os provisionados do mês atual em diante sem resgate são religados
--        agora, e as programações futuras saem da conta configurada.
--    "Já coberto" e "pago pelo saldo da conta" continuam sem gerar resgate.
--
-- B) ESPELHAMENTO: a observação "Espelhado do lançamento de … Revise valor e
--    vencimento." sai dos lançamentos já espelhados (Financeiro e DL), e a cópia
--    da observação do lançamento de origem também (o app deixa os próximos com a
--    observação em branco: ela escreve só o que é daquele lançamento).
--
-- C) DOCUMENTOS: um arquivo pode ter vários tipos (ex.: Nota Fiscal + Boleto +
--    Termo de Transferência Bancária). Coluna nova anexos.tipos; a coluna antiga
--    `tipo` vira o primeiro da lista, sincronizada nos dois sentidos (o app antigo
--    continua funcionando até o deploy). Tipo novo: termo_transferencia. "Pago sem
--    comprovante" passa a olhar a lista.
--
-- Pré-requisitos: 0073, 0074 e 0075. Idempotente.

-- ---------------------------------------------------------------------------
-- A1) Conta do par: a programação futura segue a conta configurada hoje.
--     Corpo da 0070 + o primeiro item do coalesce.
-- ---------------------------------------------------------------------------
create or replace function public.fn_resgate_conta_do_par(p_resgate_id uuid)
returns uuid language sql stable as $$
  select coalesce(
    -- 0078: "Provisionados de MM/AAAA" do mês atual em diante, ainda não
    -- resgatado, sai da conta da programação configurada agora (se ativa).
    (select c.id
       from public.transacoes_empresa r
       join public.contas_bancarias_empresa c on c.id = public.fn_conta_resgate_programacao()
      where r.id = p_resgate_id
        and r.origem_planilha like 'auto:resgate_invest_prov:%'
        and r.status = 'resgate'
        and r.data >= date_trunc('month', public.fn_hoje_brasilia())::date
        and c.ativa = true),
    (select e.conta_bancaria_id
       from public.transacoes_empresa e
      where e.origem_planilha = 'auto:resgate_invest_saida:' || p_resgate_id::text
        and e.conta_bancaria_id is not null
      order by e.created_at
      limit 1),
    (select case
              when r.origem_planilha like 'auto:resgate_invest_prov:%'   then public.fn_conta_resgate_programacao()
              when r.origem_planilha like 'auto:resgate_invest_fatura:%' then public.fn_conta_resgate_fatura()
              when r.origem_planilha ~ '^auto:resgate_invest:.*:C[0-9a-f-]{36}$'
                then substring(r.origem_planilha from ':C([0-9a-f-]{36})$')::uuid
            end
       from public.transacoes_empresa r
      where r.id = p_resgate_id),
    public.fn_conta_sicredi_invest())
$$;

comment on function public.fn_resgate_conta_do_par(uuid) is
  'Conta de investimento da saída de um resgate: a programação do mês atual em diante segue a conta configurada hoje (0078); os demais pares ficam na conta em que nasceram; sem par, a regra da família. Migrations 0068/0070/0078.';

-- ---------------------------------------------------------------------------
-- A2) Espelho: corpo da 0068; a programação futura troca de conta junto.
-- ---------------------------------------------------------------------------
create or replace function public.fn_resgate_invest_espelho_sync(p_id uuid)
returns void
language plpgsql
as $$
declare
  v_row       public.transacoes_empresa%rowtype;
  v_sic       uuid := public.fn_conta_sicredi_corrente();
  v_invest    uuid := public.fn_resgate_conta_do_par(p_id);       -- conta do par (0068)
  v_padrao    uuid := public.fn_conta_sicredi_invest_padrao();    -- SICREDINVEST: régua do histórico (0064)
  v_tag       text := 'auto:resgate_invest_saida:' || p_id::text;
  v_espelho   uuid;
  v_baseline  date;
  v_eligivel  boolean;
  v_segue     boolean;                                            -- 0078
begin
  if v_sic is null or v_invest is null then return; end if;

  select id into v_espelho
    from public.transacoes_empresa
   where origem_planilha = v_tag
   limit 1;

  select * into v_row from public.transacoes_empresa where id = p_id;

  v_eligivel := found
    and v_row.conta_bancaria_id = v_sic
    and v_row.conta_contabil_cod = public.fn_cod('resgate')
    and v_row.status in ('resgate', 'a_resgatar', 'resgatado')
    and v_row.valor > 0
    and coalesce(v_row.origem_planilha, '') not like 'auto:resgate_invest_saida:%';

  if not v_eligivel then
    if v_espelho is not null then
      delete from public.transacoes_empresa where id = v_espelho;
    end if;
    return;
  end if;

  if v_espelho is null then
    -- Criação: pendente sempre; resgatado só depois do baseline.
    if v_row.status = 'resgatado' then
      select max(data) into v_baseline
        from public.transacoes_empresa
       where conta_bancaria_id = v_padrao and status = 'saldo_inicial';
      if v_baseline is null or v_row.data <= v_baseline then
        return;  -- histórico já embutido no saldo lançado do Invest
      end if;
      if v_invest is distinct from v_padrao then
        select max(data) into v_baseline
          from public.transacoes_empresa
         where conta_bancaria_id = v_invest and status = 'saldo_inicial';
        if v_baseline is null or v_row.data <= v_baseline then
          return;
        end if;
      end if;
    end if;
    insert into public.transacoes_empresa
      (data, conta_contabil_cod, centro_custo_cod, tipo_despesa, obs_obra, forma_pgto,
       conta_bancaria_id, status, valor, fornecedor_id, fornecedor_nome,
       descricao, origem_planilha)
    values
      (v_row.data, public.fn_cod('resgate'), public.fn_cod('resgate_sicredi'), 'sem', 'sem', 'sem',
       v_invest, v_row.status, -v_row.valor, v_row.fornecedor_id, v_row.fornecedor_nome,
       case when public.fn_app_config('resgate_descricao', '') <> ''
         then coalesce(v_row.descricao, 'resgate')
         else 'Saída do Invest p/ Conta Corrente — ' || coalesce(v_row.descricao, 'resgate')
       end,
       v_tag);
    return;
  end if;

  -- Espelho existe → mantém em sincronia (data/valor/status). A CONTA dele
  -- nunca é reescrita — exceto na programação do mês atual em diante, que
  -- segue a conta configurada hoje (0078; fn_resgate_conta_do_par já a devolve).
  v_segue := v_row.origem_planilha like 'auto:resgate_invest_prov:%'
         and v_row.status = 'resgate'
         and v_row.data >= date_trunc('month', public.fn_hoje_brasilia())::date;

  update public.transacoes_empresa set
    data              = v_row.data,
    valor             = -v_row.valor,
    status            = v_row.status,
    conta_bancaria_id = case when v_segue then v_invest else conta_bancaria_id end
  where id = v_espelho
    and (data   is distinct from v_row.data
      or valor  is distinct from -v_row.valor
      or status is distinct from v_row.status
      or (v_segue and conta_bancaria_id is distinct from v_invest));
end;
$$;

-- ---------------------------------------------------------------------------
-- A3) Vínculo do título: corpo da 0074; o provisionado do mês atual em diante
--     sem resgate volta para a programação quando é salvo.
-- ---------------------------------------------------------------------------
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
    -- Título A PAGAR sem resgate porque ela apagou o par continua sem — a não
    -- ser que agora tenha passado a puxar, ou que ela tenha escolhido outra
    -- origem. O PROVISIONADO do mês atual em diante volta para a programação
    -- do mês ao ser salvo (0078): programação é a soma de tudo que está
    -- provisionado, e escolher a conta padrão não "muda" a origem.
    if (not v_era_driver
        or new.resgate_origem_id is distinct from old.resgate_origem_id
        or (public.fn_titulo_provisionado(new.status)
            and new.data >= date_trunc('month', public.fn_hoje_brasilia())::date))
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

-- ---------------------------------------------------------------------------
-- A4) Reparo: programação futura na conta configurada + provisionados sem
--     resgate religados. Sem a trava de saldo (vale só nesta transação).
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  perform set_config('arambi.invest_sem_validacao', 'on', true);

  if public.fn_conta_sicredi_corrente() is null or not public.fn_resgates_auto_sicredi_ativos() then
    raise notice '0078: resgates automáticos desligados — reparo pulado (as funções foram atualizadas).';
    return;
  end if;

  -- Saídas da programação futura → conta configurada hoje.
  for r in
    select id
      from public.transacoes_empresa
     where origem_planilha like 'auto:resgate_invest_prov:%'
       and status = 'resgate'
       and data >= date_trunc('month', public.fn_hoje_brasilia())::date
  loop
    perform public.fn_resgate_invest_espelho_sync(r.id);
  end loop;

  -- Provisionados do mês atual em diante que ficaram sem resgate.
  for r in
    select t.id
      from public.transacoes_empresa t
     where t.conta_bancaria_id = public.fn_conta_sicredi_corrente()
       and t.resgate_auto_id is null
       and public.fn_titulo_provisionado(t.status)
       and t.data >= date_trunc('month', public.fn_hoje_brasilia())::date
       and coalesce(t.origem_planilha, '') not like 'auto:resgate_invest%'
       and public.fn_titulo_puxa_resgate(t.conta_bancaria_id, t.valor, t.status, t.dispensa_resgate)
     order by t.data, t.id
  loop
    perform public.fn_resgate_religar_titulo(r.id);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- B) Espelhamento: tira a frase fixa dos lançamentos já espelhados. A cópia da
--    observação do lançamento de origem sai junto quando é idêntica à dele (era
--    dado do ano anterior); texto que ela mudou depois fica.
-- ---------------------------------------------------------------------------
update public.transacoes_empresa t
   set observacao = case when x.resto is null or x.resto = btrim(coalesce(o.observacao, '')) then null else x.resto end
  from (select id,
               nullif(btrim(regexp_replace(observacao,
                 '^Espelhado do lançamento de [0-9]{2}/[0-9]{2}/[0-9]{4} na virada de [0-9]{4} para [0-9]{4}\. Revise valor e vencimento\.\s*', '')), '') as resto,
               substring(origem_planilha from '^espelho:[0-9]{4}:([0-9a-f-]{36})$') as origem_id
          from public.transacoes_empresa
         where origem_planilha like 'espelho:%'
           and observacao ~ '^Espelhado do lançamento de [0-9]{2}/[0-9]{2}/[0-9]{4} na virada de [0-9]{4} para [0-9]{4}\. Revise valor e vencimento\.') x
  left join public.transacoes_empresa o on o.id::text = x.origem_id
 where t.id = x.id;

update public.transacoes_socio t
   set observacao = case when x.resto is null or x.resto = btrim(coalesce(o.observacao, '')) then null else x.resto end
  from (select id,
               nullif(btrim(regexp_replace(observacao,
                 '^Espelhado do lançamento de [0-9]{2}/[0-9]{2}/[0-9]{4} na virada de [0-9]{4} para [0-9]{4}\. Revise valor e vencimento\.\s*', '')), '') as resto,
               substring(origem_planilha from '^espelho:[0-9]{4}:([0-9a-f-]{36})$') as origem_id
          from public.transacoes_socio
         where origem_planilha like 'espelho:%'
           and observacao ~ '^Espelhado do lançamento de [0-9]{2}/[0-9]{2}/[0-9]{4} na virada de [0-9]{4} para [0-9]{4}\. Revise valor e vencimento\.') x
  left join public.transacoes_socio o on o.id::text = x.origem_id
 where t.id = x.id;

-- ---------------------------------------------------------------------------
-- C) Documentos com vários tipos.
-- ---------------------------------------------------------------------------
alter table public.anexos drop constraint if exists anexos_tipo_check;
alter table public.anexos add constraint anexos_tipo_check
  check (tipo in ('nf', 'boleto', 'termo_transferencia', 'comprovante', 'outro'));

alter table public.anexos add column if not exists tipos text[] not null default '{}';
update public.anexos set tipos = array[tipo] where cardinality(tipos) = 0;

alter table public.anexos drop constraint if exists anexos_tipos_check;
alter table public.anexos add constraint anexos_tipos_check
  check (cardinality(tipos) between 1 and 5
         and tipos <@ array['nf', 'boleto', 'termo_transferencia', 'comprovante', 'outro']);

comment on column public.anexos.tipos is
  'Tipos do documento (um arquivo pode juntar NF, boleto, termo de transferência, comprovante, outro), sem repetição e na ordem fixa. `tipo` = o primeiro, mantido pelo gatilho tg_anexos_tipos. Migration 0078.';

-- Ordem fixa e sem repetição; `tipo` acompanha (o app antigo grava só `tipo`).
create or replace function public.tg_anexos_tipos()
returns trigger
language plpgsql
as $$
declare
  v_ordem constant text[] := array['nf', 'boleto', 'termo_transferencia', 'comprovante', 'outro'];
begin
  if tg_op = 'UPDATE' and new.tipos is not distinct from old.tipos and new.tipo is distinct from old.tipo then
    new.tipos := array[new.tipo];                       -- só a coluna antiga mudou
  elsif coalesce(cardinality(new.tipos), 0) = 0 then
    new.tipos := array[coalesce(new.tipo, 'outro')];    -- insert sem a lista
  end if;
  select array_agg(t order by array_position(v_ordem, t))
    into new.tipos
    from (select distinct unnest(new.tipos) as t) x;
  new.tipo := new.tipos[1];
  return new;
end;
$$;

drop trigger if exists tg_anexos_tipos on public.anexos;
create trigger tg_anexos_tipos
  before insert or update of tipo, tipos on public.anexos
  for each row execute function public.tg_anexos_tipos();

create or replace function public.tem_comprovante(public.transacoes_empresa)
returns boolean language sql stable as $$
  select exists (select 1 from public.anexos a
                  where a.transacao_empresa_id = $1.id and a.status = 'ativo' and 'comprovante' = any (a.tipos))
$$;

create or replace function public.tem_comprovante_dl(public.transacoes_socio)
returns boolean language sql stable as $$
  select exists (select 1 from public.anexos a
                  where a.transacao_socio_id = $1.id and a.status = 'ativo' and 'comprovante' = any (a.tipos))
$$;

-- ---------------------------------------------------------------------------
-- Resultado: a programação de resgates daqui em diante e as conferências.
-- ---------------------------------------------------------------------------
select item, resultado from (
  select 1 as ordem, r.data as quando,
         'Resgate programado ' || to_char(r.data, 'MM/YYYY') as item,
         (select count(*) from public.transacoes_empresa t where t.resgate_auto_id = r.id) || ' título(s) · R$ ' ||
         to_char(r.valor, 'FM999G999G990D00') || ' · sai da ' ||
         coalesce((select coalesce(nullif(btrim(c.apelido), ''), c.nome)
                     from public.transacoes_empresa e
                     join public.contas_bancarias_empresa c on c.id = e.conta_bancaria_id
                    where e.origem_planilha = 'auto:resgate_invest_saida:' || r.id::text
                    limit 1), '(sem saída)') as resultado
    from public.transacoes_empresa r
   where r.origem_planilha like 'auto:resgate_invest_prov:%'
     and r.status = 'resgate'
     and r.data >= date_trunc('month', public.fn_hoje_brasilia())::date
  union all
  select 2, null, 'Provisionados (mês atual em diante) ainda sem resgate — deve ser 0',
         count(*)::text
    from public.transacoes_empresa t
   where t.conta_bancaria_id = public.fn_conta_sicredi_corrente()
     and t.resgate_auto_id is null
     and public.fn_titulo_provisionado(t.status)
     and t.data >= date_trunc('month', public.fn_hoje_brasilia())::date
     and coalesce(t.origem_planilha, '') not like 'auto:resgate_invest%'
     and public.fn_titulo_puxa_resgate(t.conta_bancaria_id, t.valor, t.status, t.dispensa_resgate)
  union all
  select 3, null, 'Observações "Espelhado do lançamento…" restantes — deve ser 0',
         ((select count(*) from public.transacoes_empresa where origem_planilha like 'espelho:%' and observacao like 'Espelhado do lançamento de %')
        + (select count(*) from public.transacoes_socio   where origem_planilha like 'espelho:%' and observacao like 'Espelhado do lançamento de %'))::text
  union all
  select 4, null, 'Documentos com tipo(s) definido(s)',
         (select count(*) filter (where cardinality(tipos) >= 1) || ' de ' || count(*) from public.anexos)
) x
order by ordem, quando;
