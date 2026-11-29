-- Etapa 3.2: capa do EP (a imagem fica no Cloudflare R2, aqui fica só o caminho dela)
-- Rode uma vez no SQL Editor, depois da 0004.

alter table public.eps
  add column cover_key text check (cover_key is null or char_length(cover_key) <= 400);

-- A capa só pode apontar para um arquivo da pasta do próprio EP
create or replace function public.eps_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.artist_id <> old.artist_id and not public.is_team() then
    raise exception 'Você não pode mudar o dono do EP.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.profiles where id = new.artist_id) then
    raise exception 'O EP precisa ter um dono cadastrado.' using errcode = '23514';
  end if;
  if new.cover_key is not null and new.cover_key not like 'eps/' || new.id::text || '/cover/%' then
    raise exception 'Capa fora do lugar certo.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then new.created_by := auth.uid(); end if;
  return new;
end $$;
