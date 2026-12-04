-- Etapa 9: Projetos (quadro de etapas, prazos e tarefas por trabalho).
-- Rode uma vez no SQL Editor, depois da 0012.
-- Equipe e admin criam e movem projetos; o artista vê só os dele (somente leitura).

create table if not exists public.projects (
  id         uuid primary key default gen_random_uuid(),
  artist_id  uuid not null references public.profiles (id) on delete cascade,
  ep_id      uuid references public.eps (id) on delete set null,
  title      text not null check (char_length(title) between 1 and 120),
  notes      text not null default '' check (char_length(notes) <= 1000),
  stage      text not null default 'briefing'
             check (stage in ('briefing', 'gravacao', 'edicao', 'mixagem', 'masterizacao', 'entrega', 'concluido')),
  due_date   date,
  owner_id   uuid references public.profiles (id) on delete set null,   -- responsável no estúdio
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_artist_idx on public.projects (artist_id);
create index if not exists projects_stage_idx on public.projects (stage, due_date);

create table if not exists public.project_tasks (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 140),
  done       boolean not null default false,
  due_date   date,
  created_at timestamptz not null default now()
);
create index if not exists project_tasks_idx on public.project_tasks (project_id, created_at);

create or replace function public.can_see_project(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active() and exists (
    select 1 from public.projects p where p.id = p_project and (public.is_team() or p.artist_id = auth.uid())
  );
$$;

create or replace function public.projects_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if not exists (select 1 from public.profiles where id = new.artist_id and role = 'artist') then
    raise exception 'O projeto precisa ser de um artista.' using errcode = '23514';
  end if;
  if new.ep_id is not null and not exists (select 1 from public.eps where id = new.ep_id and artist_id = new.artist_id) then
    raise exception 'Esse EP não é desse artista.' using errcode = '23514';
  end if;
  if new.owner_id is not null and not exists (select 1 from public.profiles where id = new.owner_id and role in ('admin', 'staff')) then
    raise exception 'O responsável precisa ser da equipe.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists projects_guard on public.projects;
create trigger projects_guard before insert or update on public.projects
  for each row execute function public.projects_guard();

alter table public.projects enable row level security;
alter table public.project_tasks enable row level security;

drop policy if exists "projetos: ver" on public.projects;
create policy "projetos: ver" on public.projects for select to authenticated
  using (public.is_active() and (public.is_team() or artist_id = auth.uid()));
drop policy if exists "projetos: equipe cria" on public.projects;
create policy "projetos: equipe cria" on public.projects for insert to authenticated
  with check (public.is_active() and public.is_team());
drop policy if exists "projetos: equipe edita" on public.projects;
create policy "projetos: equipe edita" on public.projects for update to authenticated
  using (public.is_active() and public.is_team()) with check (public.is_active() and public.is_team());
drop policy if exists "projetos: equipe apaga" on public.projects;
create policy "projetos: equipe apaga" on public.projects for delete to authenticated
  using (public.is_active() and public.is_team());

drop policy if exists "tarefas: ver" on public.project_tasks;
create policy "tarefas: ver" on public.project_tasks for select to authenticated
  using (public.can_see_project(project_id));
drop policy if exists "tarefas: equipe mexe" on public.project_tasks;
create policy "tarefas: equipe mexe" on public.project_tasks for all to authenticated
  using (public.is_active() and public.is_team()) with check (public.is_active() and public.is_team());
