-- Etapa 5.2: créditos das faixas e checklist de lançamento do EP.
-- Rode uma vez no SQL Editor, depois da 0007.

-- Créditos: quem fez o quê em cada faixa (compositor, produtor, mix...), com a divisão (%) opcional
create table public.track_credits (
  id uuid primary key default gen_random_uuid(),
  ep_id uuid not null references public.eps(id) on delete cascade,
  track_id uuid not null references public.tracks(id) on delete cascade,
  role text not null check (char_length(role) between 1 and 40),
  name text not null check (char_length(name) between 1 and 80),
  split numeric(5,2) check (split is null or (split >= 0 and split <= 100)),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index track_credits_track_idx on public.track_credits (track_id);
create index track_credits_ep_idx on public.track_credits (ep_id);

create or replace function public.credits_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select ep_id into new.ep_id from public.tracks where id = new.track_id;
  if new.ep_id is null then
    raise exception 'Faixa não encontrada.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger credits_guard before insert on public.track_credits
  for each row execute function public.credits_guard();

-- Checklist de lançamento: um registro por item marcado
create table public.ep_checklist (
  ep_id uuid not null references public.eps(id) on delete cascade,
  item text not null check (char_length(item) between 1 and 40),
  done boolean not null default false,
  updated_by uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (ep_id, item)
);

alter table public.track_credits enable row level security;
alter table public.ep_checklist enable row level security;
create policy "creditos: tudo" on public.track_credits for all to authenticated
  using (public.can_access_ep(ep_id)) with check (public.can_access_ep(ep_id));
create policy "checklist: tudo" on public.ep_checklist for all to authenticated
  using (public.can_access_ep(ep_id)) with check (public.can_access_ep(ep_id));
