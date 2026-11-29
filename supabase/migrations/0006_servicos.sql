-- Etapa 4.1: catálogo de serviços (aba "Serviços").
-- Rode uma vez no SQL Editor, depois da 0005.
-- Cada serviço passa a ter descrição, categoria e como é cobrado: por hora, valor fixo ou por faixa.
-- Só os serviços cobrados "por hora" aparecem ao marcar uma sessão na agenda.

alter table public.services add column if not exists description text not null default '';
alter table public.services add column if not exists category text not null default '';
alter table public.services add column if not exists unit text not null default 'hora';

do $$ begin
  alter table public.services add constraint services_unit_check check (unit in ('hora', 'fixo', 'faixa'));
exception when duplicate_object then null; end $$;
