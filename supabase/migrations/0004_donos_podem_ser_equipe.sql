-- Etapa 3.1: admin e equipe também podem ter EPs e compromissos na agenda
-- (por exemplo, o dono do estúdio que também é artista).
-- Rode uma vez no SQL Editor, depois da 0003. Quem instalou direto com a 0002/0003 já corrigidas pode pular.

create or replace function public.events_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.artist_id <> old.artist_id and not public.is_team() then
    raise exception 'Você não pode mudar o dono do compromisso.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.profiles where id = new.artist_id) then
    raise exception 'O compromisso precisa ter um dono cadastrado.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then new.created_by := auth.uid(); end if;
  return new;
end $$;

create or replace function public.eps_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.artist_id <> old.artist_id and not public.is_team() then
    raise exception 'Você não pode mudar o dono do EP.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.profiles where id = new.artist_id) then
    raise exception 'O EP precisa ter um dono cadastrado.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then new.created_by := auth.uid(); end if;
  return new;
end $$;
