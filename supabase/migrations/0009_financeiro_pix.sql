-- Etapa 6.1: Financeiro com Pix (cobrança das sessões).
-- Rode uma vez no SQL Editor, depois da 0008.
-- Cada sessão passa a ter situação de pagamento: em aberto -> informado pelo artista -> pago (confirmado pelo admin).

alter table public.settings add column if not exists pix_key  text not null default '';
alter table public.settings add column if not exists pix_name text not null default '';
alter table public.settings add column if not exists pix_city text not null default '';

alter table public.bookings add column if not exists pay_status text not null default 'aberto';
alter table public.bookings add column if not exists paid_at timestamptz;
do $$ begin
  alter table public.bookings add constraint bookings_pay_status_check check (pay_status in ('aberto', 'informado', 'pago'));
exception when duplicate_object then null; end $$;
create index if not exists bookings_pay_idx on public.bookings (pay_status) where pay_status <> 'pago';

-- Regras da agenda (as mesmas de antes) + proteção do pagamento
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
  end if;
  if tg_op = 'UPDATE' then
    if (new.pay_status, new.paid_at) is distinct from (old.pay_status, old.paid_at)
       and not server and coalesce(current_setting('xm.pay', true), '') <> '1' then
      raise exception 'O pagamento só muda pelo Financeiro.' using errcode = '42501';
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

-- Admin marca como pago, informado ou em aberto
create or replace function public.set_payment(p_booking uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() or not public.is_active() then
    raise exception 'Só o admin mexe nos pagamentos.' using errcode = '42501';
  end if;
  if p_status not in ('aberto', 'informado', 'pago') then
    raise exception 'Situação de pagamento inválida.' using errcode = '23514';
  end if;
  perform set_config('xm.pay', '1', true);
  update public.bookings
     set pay_status = p_status, paid_at = case when p_status = 'pago' then now() else null end
   where id = p_booking;
  if not found then
    raise exception 'Sessão não encontrada.' using errcode = '23514';
  end if;
end $$;

-- Artista avisa que pagou (o admin ainda confirma o recebimento)
create or replace function public.report_payment(p_booking uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  perform set_config('xm.pay', '1', true);
  update public.bookings
     set pay_status = 'informado'
   where id = p_booking and artist_id = auth.uid() and status = 'confirmado' and pay_status = 'aberto';
  if not found then
    raise exception 'Não foi possível avisar o pagamento desta sessão.' using errcode = '23514';
  end if;
end $$;

revoke execute on function public.set_payment(uuid, text) from public, anon;
revoke execute on function public.report_payment(uuid) from public, anon;
grant execute on function public.set_payment(uuid, text) to authenticated;
grant execute on function public.report_payment(uuid) to authenticated;
