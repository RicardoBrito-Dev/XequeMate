-- Etapa 5.1: link para compartilhar o EP (só ouvir, sem login).
-- Rode uma vez no SQL Editor, depois da 0006.
-- Quem tem o link ouve as faixas (versão atual). Dá para pausar o link ou trocar por um novo a qualquer momento.

create table public.ep_shares (
  id uuid primary key default gen_random_uuid(),
  ep_id uuid not null unique references public.eps(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  allow_download boolean not null default false,
  active boolean not null default true,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.ep_shares enable row level security;
create policy "compartilhar: tudo" on public.ep_shares for all to authenticated
  using (public.can_access_ep(ep_id)) with check (public.can_access_ep(ep_id));

-- O que a página pública enxerga: só o necessário, e só com o link ativo
create or replace function public.share_view(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s record;
  e record;
begin
  if p_token is null or char_length(p_token) < 20 then return null; end if;
  select * into s from public.ep_shares where token = p_token and active;
  if not found then return null; end if;
  select x.title, x.kind, x.status, x.release_date, x.notes, x.cover_key,
         coalesce(nullif(p.stage_name, ''), p.name) as artist
    into e
    from public.eps x join public.profiles p on p.id = x.artist_id
   where x.id = s.ep_id;
  return jsonb_build_object(
    'title', e.title, 'kind', e.kind, 'status', e.status, 'release_date', e.release_date,
    'notes', e.notes, 'cover_key', e.cover_key, 'artist', e.artist,
    'allow_download', s.allow_download,
    'tracks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'version_id', v.id, 'number', v.number, 'label', v.label,
        'duration', v.duration_sec, 'key', v.storage_key, 'file_name', v.file_name
      ) order by t.position, t.created_at)
      from public.tracks t
      cross join lateral (
        select vv.* from public.track_versions vv
         where vv.track_id = t.id
         order by (vv.id = t.current_version_id) desc, vv.number desc
         limit 1
      ) v
      where t.ep_id = s.ep_id
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.share_view(text) from public;
grant execute on function public.share_view(text) to anon, authenticated;
