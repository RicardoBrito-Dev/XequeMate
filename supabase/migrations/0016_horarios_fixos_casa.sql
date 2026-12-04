-- 0016: artista da casa (sem cobrança), horários fixos na semana e pedidos de alteração de horário

alter table public.profiles add column if not exists house boolean not null default true;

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
    if new.house is distinct from old.house then
      raise exception 'Só o admin define se é artista da casa.' using errcode = '42501';
    end if;
    if new.role is distinct from old.role or new.active is distinct from old.active then
      raise exception 'Só o admin pode mudar o tipo de acesso.' using errcode = '42501';
    end if;
  elsif old.id = auth.uid() and (new.role <> 'admin' or not new.active) then
    raise exception 'Você não pode tirar o seu próprio acesso de admin.' using errcode = '42501';
  end if;
  return new;
end $$;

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

  -- Artista da casa não paga: o valor da sessão fica zerado
  if exists (select 1 from public.profiles p where p.id = new.artist_id and p.house) then
    new.price := 0;
    new.discount := 0;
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

-- ---------- horários fixos ----------
create table if not exists public.recurring_slots (
  id          uuid primary key default gen_random_uuid(),
  artist_id   uuid not null references public.profiles (id) on delete cascade,
  service_id  uuid not null references public.services (id) on delete restrict,
  weekday     int  not null check (weekday between 0 and 6),          -- 0 = segunda
  start_hour  int  not null check (start_hour between 0 and 23),
  duration    int  not null check (duration between 1 and 12),
  engineer_id uuid references public.profiles (id) on delete set null,
  note        text not null default '' check (char_length(note) <= 300),
  start_date  date not null default current_date,
  active      boolean not null default true,
  created_by  uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (start_hour + duration <= 24)
);
create index if not exists recurring_slots_artist_idx on public.recurring_slots (artist_id);
alter table public.recurring_slots enable row level security;
drop policy if exists "fixos: ver" on public.recurring_slots;
create policy "fixos: ver" on public.recurring_slots for select to authenticated
  using (public.is_team() or artist_id = auth.uid());
drop policy if exists "fixos: equipe escreve" on public.recurring_slots;
create policy "fixos: equipe escreve" on public.recurring_slots for all to authenticated
  using (public.is_team()) with check (public.is_team());

alter table public.bookings add column if not exists slot_id uuid references public.recurring_slots (id) on delete set null;
create unique index if not exists bookings_slot_day_uniq on public.bookings (slot_id, date) where slot_id is not null;

-- Cria as sessões confirmadas dos horários fixos para as próximas semanas (pode rodar quantas vezes quiser)
create or replace function public.generate_recurring(p_weeks int default 4)
returns int language plpgsql security definer set search_path = public as $$
declare
  s     public.recurring_slots;
  d     date;
  n     int := 0;
  today date := public.today_sp();
  last  date := public.today_sp() + (least(greatest(coalesce(p_weeks, 4), 1), 12) * 7);
begin
  if auth.uid() is not null and not public.is_team() then
    return 0;
  end if;
  for s in select * from public.recurring_slots where active loop
    for d in
      select g::date from generate_series(greatest(today, s.start_date), last, interval '1 day') g
       where extract(isodow from g) = s.weekday + 1
    loop
      continue when exists (select 1 from public.bookings where slot_id = s.id and date = d);
      begin
        insert into public.bookings (artist_id, service_id, date, start_hour, duration, status, engineer_id, note, slot_id)
        values (s.artist_id, s.service_id, d, s.start_hour, s.duration, 'confirmado', s.engineer_id, s.note, s.id);
        n := n + 1;
      exception when others then
        null;   -- horário ocupado ou fora do funcionamento: pula esse dia
      end;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.generate_recurring(int) from public, anon;
grant execute on function public.generate_recurring(int) to authenticated, service_role;

-- ---------- pedidos de alteração de horário ----------
create table if not exists public.booking_requests (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null references public.bookings (id) on delete cascade,
  artist_id    uuid not null references public.profiles (id) on delete cascade,
  new_date     date not null,
  new_start    int  not null check (new_start between 0 and 23),
  new_duration int  not null check (new_duration between 1 and 12),
  note         text not null default '' check (char_length(note) <= 300),
  status       text not null default 'pendente' check (status in ('pendente', 'aprovado', 'recusado', 'retirado')),
  decided_by   uuid references public.profiles (id) on delete set null,
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists booking_requests_booking_idx on public.booking_requests (booking_id);
create index if not exists booking_requests_status_idx on public.booking_requests (status) where status = 'pendente';
alter table public.booking_requests enable row level security;
drop policy if exists "alteracoes: ver" on public.booking_requests;
create policy "alteracoes: ver" on public.booking_requests for select to authenticated
  using (public.is_team() or artist_id = auth.uid());

create or replace function public.request_booking_change(p_booking uuid, p_date date, p_start int, p_duration int, p_note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  b   public.bookings;
  cfg public.settings;
  rid uuid;
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Sua conta está desativada. Fale com o estúdio.' using errcode = '42501';
  end if;
  select * into b from public.bookings where id = p_booking and artist_id = auth.uid() for update;
  if not found then
    raise exception 'Sessão não encontrada.' using errcode = '23514';
  end if;
  if b.status <> 'confirmado' then
    raise exception 'Só dá para pedir alteração de uma sessão confirmada.' using errcode = '23514';
  end if;
  if b.date < public.today_sp() then
    raise exception 'Essa sessão já passou.' using errcode = '23514';
  end if;
  if p_date is null or p_date < public.today_sp() then
    raise exception 'Escolha uma data a partir de hoje.' using errcode = '23514';
  end if;
  if p_start is null or p_duration is null or p_duration < 1 or p_duration > 12 then
    raise exception 'Escolha o horário e a duração.' using errcode = '23514';
  end if;
  if (p_date, p_start, p_duration) is not distinct from (b.date, b.start_hour, b.duration) then
    raise exception 'Escolha um dia, horário ou duração diferente.' using errcode = '23514';
  end if;
  select * into cfg from public.settings where id;
  if p_start < cfg.open_hour or p_start + p_duration > cfg.close_hour then
    raise exception 'O estúdio funciona das %h às %h.', cfg.open_hour, cfg.close_hour using errcode = '23514';
  end if;
  if exists (select 1 from public.booking_requests where booking_id = b.id and status = 'pendente') then
    raise exception 'Já existe um pedido de alteração esperando resposta para essa sessão.' using errcode = '23514';
  end if;
  insert into public.booking_requests (booking_id, artist_id, new_date, new_start, new_duration, note)
  values (b.id, auth.uid(), p_date, p_start, p_duration, left(btrim(coalesce(p_note, '')), 300))
  returning id into rid;
  return rid;
end $$;
revoke all on function public.request_booking_change(uuid, date, int, int, text) from public, anon;
grant execute on function public.request_booking_change(uuid, date, int, int, text) to authenticated;

create or replace function public.withdraw_booking_change(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.booking_requests set status = 'retirado', decided_at = now()
   where id = p_request and artist_id = auth.uid() and status = 'pendente';
  if not found then
    raise exception 'Pedido não encontrado.' using errcode = '23514';
  end if;
end $$;
revoke all on function public.withdraw_booking_change(uuid) from public, anon;
grant execute on function public.withdraw_booking_change(uuid) to authenticated;

create or replace function public.decide_booking_change(p_request uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.booking_requests;
  b public.bookings;
begin
  if not public.is_team() or not public.is_active() then
    raise exception 'Só a equipe responde aos pedidos.' using errcode = '42501';
  end if;
  select * into r from public.booking_requests where id = p_request for update;
  if not found or r.status <> 'pendente' then
    raise exception 'Esse pedido não está mais esperando resposta.' using errcode = '23514';
  end if;
  select * into b from public.bookings where id = r.booking_id for update;
  if not found or b.status <> 'confirmado' then
    update public.booking_requests set status = 'recusado', decided_by = auth.uid(), decided_at = now() where id = r.id;
    return;
  end if;
  if p_approve then
    if r.new_duration <> b.duration and b.pay_status in ('pago', 'pacote') then
      raise exception 'Essa sessão já está paga. Desfaça o pagamento no Financeiro para mudar a duração.' using errcode = '23514';
    end if;
    update public.bookings set date = r.new_date, start_hour = r.new_start, duration = r.new_duration where id = b.id;
    update public.booking_requests set status = 'aprovado', decided_by = auth.uid(), decided_at = now() where id = r.id;
  else
    update public.booking_requests set status = 'recusado', decided_by = auth.uid(), decided_at = now() where id = r.id;
  end if;
end $$;
revoke all on function public.decide_booking_change(uuid, boolean) from public, anon;
grant execute on function public.decide_booking_change(uuid, boolean) to authenticated;
