-- 0017: sessão para cliente sem cadastro (artista de fora): nome livre em vez de perfil

alter table public.bookings add column if not exists guest_name text;
alter table public.bookings drop constraint if exists bookings_guest_name_check;
alter table public.bookings add constraint bookings_guest_name_check
  check (guest_name is null or char_length(btrim(guest_name)) between 1 and 80);
alter table public.bookings alter column artist_id drop not null;
alter table public.bookings drop constraint if exists bookings_who_check;
alter table public.bookings add constraint bookings_who_check
  check (artist_id is not null or guest_name is not null);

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
    new.guest_name  := null;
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
