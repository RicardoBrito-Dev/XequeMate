-- Etapa 8: entrega do EP (ISRC por faixa, UPC e dados para o distribuidor).
-- Rode uma vez no SQL Editor, depois da 0011.

alter table public.tracks add column if not exists isrc text;
alter table public.tracks add column if not exists explicit boolean not null default false;
alter table public.tracks drop constraint if exists tracks_isrc_fmt;
alter table public.tracks add constraint tracks_isrc_fmt check (isrc is null or isrc ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{2}[0-9]{5}$');
create unique index if not exists tracks_isrc_key on public.tracks (isrc) where isrc is not null;

alter table public.eps add column if not exists upc text;
alter table public.eps add column if not exists label text not null default '';
alter table public.eps add column if not exists genre text not null default '';
alter table public.eps add column if not exists language text not null default 'Português';
alter table public.eps add column if not exists copyright_owner text not null default '';
alter table public.eps add column if not exists copyright_year int;
alter table public.eps drop constraint if exists eps_upc_fmt;
alter table public.eps add constraint eps_upc_fmt check (upc is null or upc ~ '^[0-9]{12,13}$');
alter table public.eps drop constraint if exists eps_year_fmt;
alter table public.eps add constraint eps_year_fmt check (copyright_year is null or copyright_year between 1900 and 2100);
create unique index if not exists eps_upc_key on public.eps (upc) where upc is not null;
