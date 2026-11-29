-- Etapa 3: EPs (faixas, versões de áudio e comentários no tempo da música)
-- Rode uma vez no SQL Editor do Supabase, depois da 0001 e da 0002.
-- Os arquivos de áudio ficam no Cloudflare R2; aqui só ficam os registros.

create table public.eps (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  kind text not null default 'EP' check (kind in ('EP','Single','Álbum','Mixtape')),
  status text not null default 'em produção' check (status in ('em produção','mixagem','masterização','pronto','lançado')),
  release_date date,
  notes text not null default '' check (char_length(notes) <= 500),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index eps_artist_idx on public.eps (artist_id);

create table public.tracks (
  id uuid primary key default gen_random_uuid(),
  ep_id uuid not null references public.eps(id) on delete cascade,
  position int not null default 0,
  title text not null check (char_length(title) between 1 and 120),
  current_version_id uuid,
  created_at timestamptz not null default now()
);
create index tracks_ep_idx on public.tracks (ep_id, position);

create table public.track_versions (
  id uuid primary key default gen_random_uuid(),
  ep_id uuid not null references public.eps(id) on delete cascade,
  track_id uuid not null references public.tracks(id) on delete cascade,
  number int not null,
  label text not null default '' check (char_length(label) <= 60),
  storage_key text not null unique check (char_length(storage_key) <= 400),
  file_name text not null default '' check (char_length(file_name) <= 200),
  mime text not null default '' check (char_length(mime) <= 100),
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  duration_sec numeric(8,2) check (duration_sec is null or duration_sec >= 0),
  notes text not null default '' check (char_length(notes) <= 300),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (track_id, number)
);
create index track_versions_track_idx on public.track_versions (track_id);
create index track_versions_ep_idx on public.track_versions (ep_id);

alter table public.tracks
  add constraint tracks_current_version_fk foreign key (current_version_id)
  references public.track_versions(id) on delete set null;

create table public.track_comments (
  id uuid primary key default gen_random_uuid(),
  ep_id uuid not null references public.eps(id) on delete cascade,
  version_id uuid not null references public.track_versions(id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  time_sec numeric(8,2) check (time_sec is null or time_sec >= 0),
  body text not null check (char_length(body) between 1 and 500),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index track_comments_version_idx on public.track_comments (version_id, time_sec);
create index track_comments_ep_idx on public.track_comments (ep_id);

-- Quem pode mexer num EP: o artista dono, a equipe e o admin (e a conta precisa estar ativa)
create or replace function public.can_access_ep(p_ep uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active() and exists (
    select 1 from public.eps e where e.id = p_ep and (public.is_team() or e.artist_id = auth.uid())
  );
$$;

alter table public.eps enable row level security;
alter table public.tracks enable row level security;
alter table public.track_versions enable row level security;
alter table public.track_comments enable row level security;

-- EPs
create policy "eps: ver" on public.eps for select to authenticated
  using (public.is_active() and (public.is_team() or artist_id = auth.uid()));
create policy "eps: criar" on public.eps for insert to authenticated
  with check (public.is_active() and (public.is_team() or artist_id = auth.uid()));
create policy "eps: alterar" on public.eps for update to authenticated
  using (public.is_active() and (public.is_team() or artist_id = auth.uid()))
  with check (public.is_active() and (public.is_team() or artist_id = auth.uid()));
create policy "eps: apagar" on public.eps for delete to authenticated
  using (public.is_active() and (public.is_team() or artist_id = auth.uid()));

-- Faixas, versões e comentários seguem o EP
create policy "faixas: tudo" on public.tracks for all to authenticated
  using (public.can_access_ep(ep_id)) with check (public.can_access_ep(ep_id));
create policy "versoes: tudo" on public.track_versions for all to authenticated
  using (public.can_access_ep(ep_id)) with check (public.can_access_ep(ep_id));
create policy "comentarios: ver" on public.track_comments for select to authenticated
  using (public.can_access_ep(ep_id));
create policy "comentarios: criar" on public.track_comments for insert to authenticated
  with check (public.can_access_ep(ep_id) and author_id = auth.uid());
create policy "comentarios: alterar" on public.track_comments for update to authenticated
  using (public.can_access_ep(ep_id)) with check (public.can_access_ep(ep_id));
create policy "comentarios: apagar" on public.track_comments for delete to authenticated
  using (public.can_access_ep(ep_id) and (author_id = auth.uid() or public.is_team()));

-- EP: o dono só muda pela equipe, e precisa ser artista
create or replace function public.eps_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.artist_id <> old.artist_id and not public.is_team() then
    raise exception 'Você não pode mudar o dono do EP.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.profiles where id = new.artist_id and role = 'artist') then
    raise exception 'O EP precisa ser de um artista.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then new.created_by := auth.uid(); end if;
  return new;
end $$;
create trigger eps_guard before insert or update on public.eps
  for each row execute function public.eps_guard();

-- Faixa nova entra no fim da lista; o EP da faixa não muda
create or replace function public.tracks_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.ep_id <> old.ep_id then
    raise exception 'A faixa não pode mudar de EP.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('tracks:' || new.ep_id::text));
    select coalesce(max(position), -1) + 1 into new.position from public.tracks where ep_id = new.ep_id;
  end if;
  if new.current_version_id is not null and not exists (
    select 1 from public.track_versions v where v.id = new.current_version_id and v.track_id = new.id
  ) then
    raise exception 'Versão inválida para esta faixa.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger tracks_guard before insert or update on public.tracks
  for each row execute function public.tracks_guard();

-- Versão: pega o EP da faixa, numera sozinha (v1, v2...) e vira a versão atual da faixa
create or replace function public.versions_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare t_ep uuid;
begin
  if tg_op = 'UPDATE' then
    if new.track_id <> old.track_id or new.ep_id <> old.ep_id or new.storage_key <> old.storage_key or new.number <> old.number then
      raise exception 'Não é possível trocar o arquivo ou a faixa de uma versão.' using errcode = '23514';
    end if;
    return new;
  end if;
  select ep_id into t_ep from public.tracks where id = new.track_id;
  if t_ep is null then raise exception 'Faixa não encontrada.' using errcode = '23514'; end if;
  new.ep_id := t_ep;
  if new.storage_key not like 'eps/' || t_ep::text || '/' || new.track_id::text || '/%' then
    raise exception 'Arquivo fora do lugar certo.' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtext('versions:' || new.track_id::text));
  select coalesce(max(number), 0) + 1 into new.number from public.track_versions where track_id = new.track_id;
  return new;
end $$;
create trigger versions_guard before insert or update on public.track_versions
  for each row execute function public.versions_guard();

create or replace function public.versions_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.tracks set current_version_id = new.id where id = new.track_id;
  return new;
end $$;
create trigger versions_after after insert on public.track_versions
  for each row execute function public.versions_after();

-- Comentário: o EP vem da versão. Quem não é o autor (nem equipe) só pode marcar como resolvido.
create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_ep uuid;
begin
  if tg_op = 'INSERT' then
    select ep_id into v_ep from public.track_versions where id = new.version_id;
    if v_ep is null then raise exception 'Versão não encontrada.' using errcode = '23514'; end if;
    new.ep_id := v_ep;
    new.author_id := auth.uid();
    new.done := false;
    return new;
  end if;
  if new.ep_id <> old.ep_id or new.version_id <> old.version_id or new.author_id <> old.author_id then
    raise exception 'Este campo do comentário não pode ser alterado.' using errcode = '23514';
  end if;
  if (new.body <> old.body or new.time_sec is distinct from old.time_sec) and old.author_id <> auth.uid() and not public.is_team() then
    raise exception 'Só quem escreveu pode editar o comentário.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger comments_guard before insert or update on public.track_comments
  for each row execute function public.comments_guard();
