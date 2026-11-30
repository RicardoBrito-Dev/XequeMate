-- Etapa 6.2: pacotes, cupons e indicação. Rode uma vez no SQL Editor, depois da 0009.
-- Pacote: o artista compra (Pix), o admin confirma, as horas viram crédito e o admin usa nas sessões.
-- Cupom: desconto em % ou R$ numa sessão ou num pacote.
-- Indicação: cada artista tem um código; quando o indicado paga pela 1ª vez, quem indicou ganha horas.

alter table public.settings add column if not exists referral_hours int not null default 2 check (referral_hours >= 0);

-- ---------- pacotes ----------
create table if not exists public.packages (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text not null default '',
  price       numeric(10,2) not null check (price >= 0),
  hours       int check (hours is null or hours > 0),   -- horas de gravação que viram crédito (opcional)
  active      boolean not null default true,
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.packages enable row level security;
drop policy if exists "pacotes: ver" on public.packages;
create policy "pacotes: ver" on public.packages for select to authenticated
  using (public.is_active() and (active or public.is_admin()));
drop policy if exists "pacotes: admin edita" on public.packages;
create policy "pacotes: admin edita" on public.packages for all to authenticated
  using (public.is_admin() and public.is_active()) with check (public.is_admin() and public.is_active());

insert into public.packages (name, description, price, hours, sort) values
  ('Single completo', 'Gravação, mix e master de 1 faixa', 1600, null, 1),
  ('10h de gravação', 'Pacote de 10 horas para usar quando quiser', 1300, 10, 2),
  ('EP 4 faixas', 'Gravação, mix e master de 4 faixas', 4900, null, 3),
  ('Mix + master', 'Mix e master de 1 faixa já gravada', 900, null, 4)
on conflict (name) do nothing;

-- ---------- cupons (só o admin enxerga; o artista usa pelo código) ----------
create table if not exists public.coupons (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code = upper(code) and length(code) between 3 and 30),
  kind        text not null check (kind in ('percent', 'valor')),
  amount      numeric(10,2) not null check (amount > 0),
  scope       text not null default 'tudo' check (scope in ('sessoes', 'pacotes', 'tudo')),
  valid_until date,
  max_uses    int check (max_uses is null or max_uses > 0),
  uses        int not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  check (kind <> 'percent' or amount <= 100)
);
alter table public.coupons enable row level security;
drop policy if exists "cupons: admin" on public.coupons;
create policy "cupons: admin" on public.coupons for all to authenticated
  using (public.is_admin() and public.is_active()) with check (public.is_admin() and public.is_active());

-- ---------- compras de pacote (também guarda o bônus de indicação) ----------
create table if not exists public.purchases (
  id          uuid primary key default gen_random_uuid(),
  artist_id   uuid not null references public.profiles (id) on delete cascade,
  package_id  uuid references public.packages (id) on delete set null,
  name        text not null,
  price       numeric(10,2) not null default 0,
  discount    numeric(10,2) not null default 0,
  coupon_id   uuid references public.coupons (id) on delete set null,
  hours_total int,
  hours_used  int not null default 0,
  pay_status  text not null default 'aberto' check (pay_status in ('aberto', 'informado', 'pago')),
  paid_at     timestamptz,
  source      text not null default 'compra' check (source in ('compra', 'indicacao', 'cortesia')),
  created_at  timestamptz not null default now(),
  check (hours_total is null or hours_used <= hours_total)
);
create index if not exists purchases_artist_idx on public.purchases (artist_id);
alter table public.purchases enable row level security;
drop policy if exists "compras: ver" on public.purchases;
create policy "compras: ver" on public.purchases for select to authenticated
  using (public.is_active() and (artist_id = auth.uid() or public.is_admin()));
-- sem política de escrita: tudo passa pelas funções abaixo

-- ---------- sessões: desconto, cupom e pacote usado ----------
alter table public.bookings add column if not exists discount numeric(10,2) not null default 0;
alter table public.bookings add column if not exists coupon_id uuid references public.coupons (id) on delete set null;
alter table public.bookings add column if not exists package_purchase_id uuid references public.purchases (id) on delete set null;
alter table public.bookings drop constraint if exists bookings_pay_status_check;
alter table public.bookings add constraint bookings_pay_status_check check (pay_status in ('aberto', 'informado', 'pago', 'pacote'));

-- ---------- indicação no perfil ----------
create or replace function public.gen_referral_code()
returns text language sql volatile as $$
  select 'XM' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5))
$$;
alter table public.profiles add column if not exists referral_code text default public.gen_referral_code();
alter table public.profiles add column if not exists referred_by uuid references public.profiles (id) on delete set null;
alter table public.profiles add column if not exists referral_rewarded boolean not null default false;
update public.profiles set referral_code = public.gen_referral_code() where referral_code is null;
create unique index if not exists profiles_referral_code_key on public.profiles (referral_code);

create or replace function public.profiles_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then          -- painel do Supabase / chave secreta do servidor
    return new;
  end if;
  if new.id is distinct from old.id or new.email is distinct from old.email then
    raise exception 'Esse campo não pode ser alterado aqui.' using errcode = '42501';
  end if;
  if (new.referral_code, new.referred_by, new.referral_rewarded)
     is distinct from (old.referral_code, old.referred_by, old.referral_rewarded)
     and coalesce(current_setting('xm.pay', true), '') <> '1' then
    raise exception 'A indicação não pode ser alterada aqui.' using errcode = '42501';
  end if;
  if not public.is_admin() then
    if new.role is distinct from old.role or new.active is distinct from old.active then
      raise exception 'Só o admin pode mudar o tipo de acesso.' using errcode = '42501';
    end if;
  elsif old.id = auth.uid() and (new.role <> 'admin' or not new.active) then
    raise exception 'Você não pode tirar o seu próprio acesso de admin.' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------- regras da agenda (0009 + desconto/pacote) ----------
create or replace function public.bookings_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  cfg     public.settings;
  svc     public.services;
  clash   public.bookings;
  server  boolean := auth.uid() is null;          -- painel do Supabase / servidor
  team    boolean := server or public.is_team();
begin
  if not server and not public.is_active() then
    raise exception 'Sua conta está desativada. Fale com o estúdio.' using errcode = '42501';
  end if;

  -- Pagamento: o artista nunca define; só muda pelas funções set_payment / report_payment
  if tg_op = 'INSERT' and not server then
    new.pay_status := 'aberto';
    new.paid_at := null;
    new.discount := 0;
    new.coupon_id := null;
    new.package_purchase_id := null;
  end if;
  if tg_op = 'UPDATE' then
    if (new.pay_status, new.paid_at, new.discount, new.coupon_id, new.package_purchase_id)
       is distinct from (old.pay_status, old.paid_at, old.discount, old.coupon_id, old.package_purchase_id)
       and not server and coalesce(current_setting('xm.pay', true), '') <> '1' then
      raise exception 'O pagamento só muda pelo Financeiro.' using errcode = '42501';
    end if;
    -- Sessão paga com pacote que é cancelada: as horas voltam para o pacote
    if new.status = 'cancelado' and old.status <> 'cancelado'
       and old.pay_status = 'pacote' and old.package_purchase_id is not null then
      update public.purchases set hours_used = greatest(0, hours_used - old.duration)
       where id = old.package_purchase_id;
      new.pay_status := 'aberto';
      new.paid_at := null;
      new.package_purchase_id := null;
    end if;
    if (new.artist_id, new.service_id, new.service_name, new.date, new.start_hour, new.duration, new.status, new.price, new.note, new.engineer_id)
       is not distinct from
       (old.artist_id, old.service_id, old.service_name, old.date, old.start_hour, old.duration, old.status, old.price, old.note, old.engineer_id) then
      return new;
    end if;
  end if;

  -- Artista só pode cancelar a própria sessão, e só se ainda não passou
  if tg_op = 'UPDATE' and not team then
    if new.status <> 'cancelado'
       or (new.artist_id, new.service_id, new.date, new.start_hour, new.duration, new.note, new.engineer_id, new.price)
          is distinct from
          (old.artist_id, old.service_id, old.date, old.start_hour, old.duration, old.note, old.engineer_id, old.price) then
      raise exception 'Você só pode cancelar a sua sessão.' using errcode = '42501';
    end if;
    if old.date < public.today_sp() then
      raise exception 'Sessões que já passaram não podem ser canceladas.' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and new.status = 'cancelado' then
    return new;
  end if;

  select * into svc from public.services where id = new.service_id;
  if not found then
    raise exception 'Escolha um serviço.' using errcode = '23514';
  end if;

  -- Preço sempre calculado aqui, nunca vem do navegador
  if tg_op = 'INSERT'
     or new.service_id is distinct from old.service_id
     or new.duration is distinct from old.duration then
    new.service_name := svc.name;
    new.price := svc.price_per_hour * new.duration;
    if tg_op = 'UPDATE' then
      new.discount := 0;
      new.coupon_id := null;
    end if;
  end if;

  if not team then
    new.artist_id   := auth.uid();
    new.status      := 'pendente';
    new.engineer_id := null;
    new.created_by  := auth.uid();
    if not svc.active then
      raise exception 'Esse serviço não está disponível no momento.' using errcode = '23514';
    end if;
    if new.date < public.today_sp() then
      raise exception 'Escolha uma data a partir de hoje.' using errcode = '23514';
    end if;
  end if;

  select * into cfg from public.settings where id;
  if new.start_hour < cfg.open_hour or new.start_hour + new.duration > cfg.close_hour then
    raise exception 'O estúdio funciona das %h às %h. Ajuste o início ou a duração.', cfg.open_hour, cfg.close_hour
      using errcode = '23514';
  end if;

  if new.engineer_id is not null
     and not exists (select 1 from public.profiles where id = new.engineer_id and role in ('admin', 'staff')) then
    raise exception 'Escolha alguém da equipe como técnico.' using errcode = '23514';
  end if;

  -- Evita dois pedidos simultâneos no mesmo dia passarem juntos
  perform pg_advisory_xact_lock(hashtext('booking-' || new.date::text));

  select * into clash from public.bookings b
   where b.date = new.date
     and b.status <> 'cancelado'
     and b.id <> new.id
     and b.start_hour < new.start_hour + new.duration
     and new.start_hour < b.start_hour + b.duration
   limit 1;
  if found then
    raise exception 'O estúdio já está ocupado das %:00 às %:00 nesse dia.',
      lpad(clash.start_hour::text, 2, '0'), lpad((clash.start_hour + clash.duration)::text, 2, '0')
      using errcode = '23P01';
  end if;

  return new;
end $$;


-- ---------- funções ----------
-- Lê e valida um cupom (trava a linha para contar o uso sem corrida)
create or replace function public._take_coupon(p_code text, p_scope text, p_base numeric, out o_id uuid, out o_discount numeric)
language plpgsql security definer set search_path = public as $$
declare c public.coupons;
begin
  select * into c from public.coupons where code = upper(btrim(coalesce(p_code, ''))) for update;
  if not found or not c.active then
    raise exception 'Cupom inválido.' using errcode = '23514';
  end if;
  if c.valid_until is not null and c.valid_until < public.today_sp() then
    raise exception 'Esse cupom já venceu.' using errcode = '23514';
  end if;
  if c.max_uses is not null and c.uses >= c.max_uses then
    raise exception 'Esse cupom já foi usado o máximo de vezes.' using errcode = '23514';
  end if;
  if c.scope <> 'tudo' and c.scope <> p_scope then
    raise exception 'Esse cupom não vale para %.', case when p_scope = 'sessoes' then 'sessões' else 'pacotes' end
      using errcode = '23514';
  end if;
  o_id := c.id;
  o_discount := case when c.kind = 'percent' then round(p_base * c.amount / 100, 2) else least(c.amount, p_base) end;
  o_discount := least(greatest(o_discount, 0), p_base);
  update public.coupons set uses = uses + 1 where id = c.id;
end $$;

-- Quem indicou ganha horas quando o indicado paga pela primeira vez
create or replace function public._reward_referral(p_artist uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles; h int;
begin
  select * into p from public.profiles where id = p_artist for update;
  if not found or p.referred_by is null or p.referral_rewarded then return; end if;
  if not exists (select 1 from public.profiles where id = p.referred_by and active) then return; end if;
  select referral_hours into h from public.settings where id;
  perform set_config('xm.pay', '1', true);
  update public.profiles set referral_rewarded = true where id = p_artist;
  if coalesce(h, 0) > 0 then
    insert into public.purchases (artist_id, name, price, hours_total, pay_status, paid_at, source)
    values (p.referred_by, 'Indicação: ' || coalesce(nullif(p.stage_name, ''), nullif(p.name, ''), 'novo artista'),
            0, h, 'pago', now(), 'indicacao');
  end if;
end $$;

-- Artista aplica um cupom numa sessão confirmada ainda em aberto
create or replace function public.apply_coupon_booking(p_booking uuid, p_code text)
returns numeric language plpgsql security definer set search_path = public as $$
declare b public.bookings; cid uuid; d numeric;
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  select * into b from public.bookings where id = p_booking and artist_id = auth.uid() for update;
  if not found or b.status <> 'confirmado' or b.pay_status <> 'aberto' then
    raise exception 'Não é possível aplicar cupom nesta sessão.' using errcode = '23514';
  end if;
  if b.coupon_id is not null then
    raise exception 'Esta sessão já tem um cupom.' using errcode = '23514';
  end if;
  select o_id, o_discount into cid, d from public._take_coupon(p_code, 'sessoes', b.price);
  perform set_config('xm.pay', '1', true);
  update public.bookings set discount = d, coupon_id = cid where id = p_booking;
  return d;
end $$;

-- Artista pede um pacote (fica em aberto até pagar)
create or replace function public.buy_package(p_package uuid, p_code text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare k public.packages; cid uuid; d numeric := 0; pid uuid;
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  select * into k from public.packages where id = p_package and active;
  if not found then
    raise exception 'Esse pacote não está disponível.' using errcode = '23514';
  end if;
  if btrim(coalesce(p_code, '')) <> '' then
    select o_id, o_discount into cid, d from public._take_coupon(p_code, 'pacotes', k.price);
  end if;
  insert into public.purchases (artist_id, package_id, name, price, discount, coupon_id, hours_total)
  values (auth.uid(), k.id, k.name, k.price, d, cid, k.hours)
  returning id into pid;
  return pid;
end $$;

-- Artista avisa que pagou o pacote
create or replace function public.report_purchase_payment(p_purchase uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  update public.purchases set pay_status = 'informado'
   where id = p_purchase and artist_id = auth.uid() and pay_status = 'aberto' and source = 'compra';
  if not found then
    raise exception 'Não foi possível avisar o pagamento deste pacote.' using errcode = '23514';
  end if;
end $$;

-- Artista cancela um pedido de pacote que ainda não foi pago
create or replace function public.cancel_purchase(p_purchase uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pu public.purchases;
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  select * into pu from public.purchases
   where id = p_purchase and (artist_id = auth.uid() or public.is_admin()) and pay_status <> 'pago' for update;
  if not found then
    raise exception 'Não foi possível cancelar este pedido.' using errcode = '23514';
  end if;
  if pu.coupon_id is not null then
    update public.coupons set uses = greatest(0, uses - 1) where id = pu.coupon_id;
  end if;
  delete from public.purchases where id = p_purchase;
end $$;

-- Admin confirma / desfaz o pagamento de um pacote
create or replace function public.set_purchase_payment(p_purchase uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare pu public.purchases;
begin
  if not public.is_admin() or not public.is_active() then
    raise exception 'Só o admin mexe nos pagamentos.' using errcode = '42501';
  end if;
  if p_status not in ('aberto', 'informado', 'pago') then
    raise exception 'Situação de pagamento inválida.' using errcode = '23514';
  end if;
  select * into pu from public.purchases where id = p_purchase for update;
  if not found then
    raise exception 'Pacote não encontrado.' using errcode = '23514';
  end if;
  if pu.pay_status = 'pago' and p_status <> 'pago' and pu.hours_used > 0 then
    raise exception 'Este pacote já foi usado em sessões. Desfaça o uso antes.' using errcode = '23514';
  end if;
  update public.purchases
     set pay_status = p_status, paid_at = case when p_status = 'pago' then coalesce(paid_at, now()) else null end
   where id = p_purchase;
  if p_status = 'pago' then
    perform public._reward_referral(pu.artist_id);
  end if;
end $$;

-- Admin marca a sessão como paga, informada ou em aberto (agora devolve horas de pacote)
create or replace function public.set_payment(p_booking uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if not public.is_admin() or not public.is_active() then
    raise exception 'Só o admin mexe nos pagamentos.' using errcode = '42501';
  end if;
  if p_status not in ('aberto', 'informado', 'pago') then
    raise exception 'Situação de pagamento inválida.' using errcode = '23514';
  end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then
    raise exception 'Sessão não encontrada.' using errcode = '23514';
  end if;
  perform set_config('xm.pay', '1', true);
  if b.pay_status = 'pacote' and b.package_purchase_id is not null then
    update public.purchases set hours_used = greatest(0, hours_used - b.duration) where id = b.package_purchase_id;
  end if;
  update public.bookings
     set pay_status = p_status,
         paid_at = case when p_status = 'pago' then now() else null end,
         package_purchase_id = null
   where id = p_booking;
  if p_status = 'pago' then
    perform public._reward_referral(b.artist_id);
  end if;
end $$;

-- Admin usa horas de um pacote pago para quitar uma sessão
create or replace function public.use_booking_package(p_booking uuid, p_purchase uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.bookings; pu public.purchases;
begin
  if not public.is_admin() or not public.is_active() then
    raise exception 'Só o admin mexe nos pagamentos.' using errcode = '42501';
  end if;
  select * into b from public.bookings where id = p_booking for update;
  select * into pu from public.purchases where id = p_purchase for update;
  if b.id is null or pu.id is null or b.artist_id <> pu.artist_id then
    raise exception 'Sessão e pacote precisam ser do mesmo artista.' using errcode = '23514';
  end if;
  if b.status <> 'confirmado' or b.pay_status not in ('aberto', 'informado') then
    raise exception 'Esta sessão não pode ser quitada com pacote.' using errcode = '23514';
  end if;
  if pu.pay_status <> 'pago' or pu.hours_total is null or pu.hours_total - pu.hours_used < b.duration then
    raise exception 'O pacote não tem horas suficientes (precisa de %h).', b.duration using errcode = '23514';
  end if;
  perform set_config('xm.pay', '1', true);
  update public.purchases set hours_used = hours_used + b.duration where id = p_purchase;
  update public.bookings set pay_status = 'pacote', paid_at = now(), package_purchase_id = p_purchase where id = p_booking;
end $$;

-- Artista informa o código de quem indicou (só antes do primeiro pagamento)
create or replace function public.use_referral(p_code text)
returns void language plpgsql security definer set search_path = public as $$
declare me public.profiles; r public.profiles;
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  select * into me from public.profiles where id = auth.uid() for update;
  if me.referred_by is not null then
    raise exception 'Você já informou um código de indicação.' using errcode = '23514';
  end if;
  select * into r from public.profiles where referral_code = upper(btrim(coalesce(p_code, ''))) and active;
  if not found then
    raise exception 'Código de indicação não encontrado.' using errcode = '23514';
  end if;
  if r.id = me.id then
    raise exception 'Você não pode indicar a si mesmo.' using errcode = '23514';
  end if;
  if exists (select 1 from public.bookings where artist_id = me.id and pay_status in ('pago', 'pacote'))
     or exists (select 1 from public.purchases where artist_id = me.id and source = 'compra' and pay_status = 'pago') then
    raise exception 'O código só vale antes do seu primeiro pagamento.' using errcode = '23514';
  end if;
  perform set_config('xm.pay', '1', true);
  update public.profiles set referred_by = r.id where id = me.id;
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'apply_coupon_booking(uuid, text)', 'buy_package(uuid, text)', 'report_purchase_payment(uuid)',
    'cancel_purchase(uuid)', 'set_purchase_payment(uuid, text)', 'set_payment(uuid, text)',
    'use_booking_package(uuid, uuid)', 'use_referral(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke execute on function public._take_coupon(text, text, numeric) from public, anon, authenticated;
  revoke execute on function public._reward_referral(uuid) from public, anon, authenticated;
end $$;
