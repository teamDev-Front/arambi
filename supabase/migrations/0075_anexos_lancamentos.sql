-- ============================================================================
-- 0075 — Anexos (NF, boleto, comprovante) nos lançamentos do Financeiro e da DL
-- ============================================================================
-- Pedido da Ana (gestão, 30-nov-2026), fechado com o Humberley em dez/2026: os
-- arquivos ficam no Backblaze B2 (bucket privado, API compatível com S3). Esta
-- tabela guarda só o cadastro de cada arquivo; o arquivo vai direto do navegador
-- para o B2 por link assinado emitido pelo servidor (/api/anexos).
--
-- Regras:
--   • quem vê o Financeiro (ou a DL) vê os anexos daquele módulo (RLS de leitura);
--   • gravar e excluir é só pelo servidor (service role), depois de conferir que
--     a pessoa edita o módulo — não há política de escrita para usuários;
--   • o anexo nasce "pendente" e só vira "ativo" depois que o servidor confere o
--     arquivo no B2 (tamanho e tipo real);
--   • SEM foreign key para o lançamento: quando o lançamento vai para a Lixeira o
--     anexo fica, e volta junto se ele for restaurado (mesmo id). Quando o
--     lançamento some de vez (expurgo da Lixeira), fn_anexos_orfaos() o encontra
--     e a limpeza diária apaga o arquivo e o cadastro.
--
-- Campos calculados para a tela (o PostgREST os aceita no select e nos filtros):
--   transacoes_empresa: anexos_qtd(), tem_comprovante()
--   transacoes_socio:   anexos_qtd_dl(), tem_comprovante_dl()
--
-- Idempotente. Não mexe em nenhuma tabela existente.

create table if not exists public.anexos (
  id                    uuid primary key default gen_random_uuid(),
  transacao_empresa_id  uuid,           -- sem FK de propósito (Lixeira)
  transacao_socio_id    uuid,           -- sem FK de propósito (Lixeira)
  tipo                  text not null default 'outro'
                        check (tipo in ('nf', 'boleto', 'comprovante', 'outro')),
  nome_arquivo          text not null check (length(nome_arquivo) between 1 and 200),
  mime                  text not null check (mime in (
                          'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
                          'application/xml', 'text/xml')),
  tamanho               bigint not null check (tamanho > 0 and tamanho <= 10485760),
  storage_key           text not null unique,
  status                text not null default 'pendente' check (status in ('pendente', 'ativo')),
  enviado_por           uuid,
  enviado_por_nome      text,
  created_at            timestamptz not null default now(),
  confirmado_em         timestamptz,
  constraint anexos_um_lancamento check (num_nonnulls(transacao_empresa_id, transacao_socio_id) = 1)
);

comment on table public.anexos is
  'Arquivos (NF, boleto, comprovante, outro) ligados a um lançamento do Financeiro ou da DL. O arquivo fica no Backblaze B2 (storage_key); só o servidor grava. Sem FK para o lançamento: acompanha a Lixeira pelo id. Migration 0075.';

create index if not exists idx_anexos_empresa on public.anexos (transacao_empresa_id) where transacao_empresa_id is not null;
create index if not exists idx_anexos_socio   on public.anexos (transacao_socio_id)   where transacao_socio_id is not null;
create index if not exists idx_anexos_pendente on public.anexos (created_at) where status = 'pendente';

alter table public.anexos enable row level security;

drop policy if exists anexos_select on public.anexos;
create policy anexos_select on public.anexos
  for select
  using (
    (transacao_empresa_id is not null and (select public.fn_pode_ver_modulo('financeiro')))
    or (transacao_socio_id is not null and (select public.fn_pode_ver_modulo('distribuicao')))
  );

revoke all on public.anexos from anon;
revoke insert, update, delete on public.anexos from authenticated;
grant select on public.anexos to authenticated;

-- ---------------------------------------------------------------------------
-- Campos calculados (clipe com contador e filtros "sem documento" /
-- "pago sem comprovante"). security invoker: respeitam o RLS acima.
-- ---------------------------------------------------------------------------
create or replace function public.anexos_qtd(public.transacoes_empresa)
returns integer language sql stable as $$
  select count(*)::int from public.anexos a
   where a.transacao_empresa_id = $1.id and a.status = 'ativo'
$$;

create or replace function public.tem_comprovante(public.transacoes_empresa)
returns boolean language sql stable as $$
  select exists (select 1 from public.anexos a
                  where a.transacao_empresa_id = $1.id and a.status = 'ativo' and a.tipo = 'comprovante')
$$;

create or replace function public.anexos_qtd_dl(public.transacoes_socio)
returns integer language sql stable as $$
  select count(*)::int from public.anexos a
   where a.transacao_socio_id = $1.id and a.status = 'ativo'
$$;

create or replace function public.tem_comprovante_dl(public.transacoes_socio)
returns boolean language sql stable as $$
  select exists (select 1 from public.anexos a
                  where a.transacao_socio_id = $1.id and a.status = 'ativo' and a.tipo = 'comprovante')
$$;

comment on function public.anexos_qtd(public.transacoes_empresa) is 'Quantos anexos ativos o lançamento do Financeiro tem (campo calculado da tela). Migration 0075.';
comment on function public.tem_comprovante(public.transacoes_empresa) is 'true se o lançamento do Financeiro tem comprovante anexado. Migration 0075.';
comment on function public.anexos_qtd_dl(public.transacoes_socio) is 'Quantos anexos ativos o lançamento da DL tem (campo calculado da tela). Migration 0075.';
comment on function public.tem_comprovante_dl(public.transacoes_socio) is 'true se o lançamento da DL tem comprovante anexado. Migration 0075.';

revoke all on function public.anexos_qtd(public.transacoes_empresa) from public, anon;
revoke all on function public.tem_comprovante(public.transacoes_empresa) from public, anon;
revoke all on function public.anexos_qtd_dl(public.transacoes_socio) from public, anon;
revoke all on function public.tem_comprovante_dl(public.transacoes_socio) from public, anon;
grant execute on function public.anexos_qtd(public.transacoes_empresa) to authenticated, service_role;
grant execute on function public.tem_comprovante(public.transacoes_empresa) to authenticated, service_role;
grant execute on function public.anexos_qtd_dl(public.transacoes_socio) to authenticated, service_role;
grant execute on function public.tem_comprovante_dl(public.transacoes_socio) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Limpeza: o que a rotina diária (/api/anexos/limpeza) apaga do B2 e daqui.
--   • lançamento que não existe mais nem está na Lixeira (expurgado ou
--     descartado);
--   • envio que nunca foi confirmado (pendente há mais de 1 dia).
-- Só o servidor chama (service role).
-- ---------------------------------------------------------------------------
create or replace function public.fn_anexos_orfaos()
returns setof public.anexos
language sql
stable
security definer
set search_path = public
as $$
  select a.*
    from public.anexos a
   where (a.status = 'pendente' and a.created_at < now() - interval '1 day')
      or (a.transacao_empresa_id is not null
          and not exists (select 1 from public.transacoes_empresa t where t.id = a.transacao_empresa_id)
          and not exists (select 1 from public.lixeira l
                           where l.registro_id = a.transacao_empresa_id and l.restaurado_em is null))
      or (a.transacao_socio_id is not null
          and not exists (select 1 from public.transacoes_socio t where t.id = a.transacao_socio_id)
          and not exists (select 1 from public.lixeira l
                           where l.registro_id = a.transacao_socio_id and l.restaurado_em is null))
$$;

comment on function public.fn_anexos_orfaos() is
  'Anexos a apagar: envio nunca confirmado (pendente > 1 dia) ou lançamento que saiu de vez (nem na tabela, nem na Lixeira). Usada pela limpeza diária do servidor. Migration 0075.';

revoke all on function public.fn_anexos_orfaos() from public, anon, authenticated;
grant execute on function public.fn_anexos_orfaos() to service_role;
