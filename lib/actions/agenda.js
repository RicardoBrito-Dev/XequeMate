'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { notify, teamIds } from '@/lib/push';
import { requireProfile, isTeam } from '@/lib/auth';
import { dbError, safeNext, withParam } from '@/lib/messages';
import { fmtDay, isDay, todaySP, weekOffset } from '@/lib/dates';

const UUID = /^[0-9a-f-]{36}$/i;

function refresh() {
  revalidatePath('/agenda');
  revalidatePath('/painel');
}

// Pedido (artista) ou sessão confirmada (equipe)
export async function createBooking(_prev, formData) {
  const { supabase, profile } = await requireProfile();
  const team = isTeam(profile);

  const pick = team ? String(formData.get('artist_id') || '') : profile.id;
  const guest = team && pick === '__guest' ? String(formData.get('guest_name') || '').trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  const row = {
    artist_id: guest ? null : pick,
    guest_name: guest || null,
    service_id: String(formData.get('service_id') || ''),
    date: String(formData.get('date') || ''),
    start_hour: Number.parseInt(formData.get('start_hour'), 10),
    duration: Number.parseInt(formData.get('duration'), 10),
    note: String(formData.get('note') || '').trim().slice(0, 300),
  };
  if (team) {
    row.status = 'confirmado';
    const eng = String(formData.get('engineer_id') || '');
    row.engineer_id = UUID.test(eng) ? eng : null;
  }

  if (team && pick === '__guest' && !guest) return { error: 'Escreva o nome de quem vai gravar.' };
  if (!guest && !UUID.test(row.artist_id)) return { error: 'Escolha o artista.' };
  if (!UUID.test(row.service_id)) return { error: 'Escolha o serviço.' };
  if (!isDay(row.date)) return { error: 'Escolha a data.' };
  if (!Number.isInteger(row.start_hour) || !Number.isInteger(row.duration)) return { error: 'Escolha o horário e a duração.' };

  const { error } = await supabase.from('bookings').insert(row);
  if (error) return { error: dbError(error) };

  refresh();
  const when = `${fmtDay(row.date)}, ${String(row.start_hour).padStart(2, '0')}h`;
  after(async () => {
    if (team) {
      await notify({ to: row.artist_id, except: profile.id, cat: 'sessoes', title: 'Sessão marcada', body: `Sua sessão foi marcada para ${when}.`, url: '/agenda' });
    } else {
      const who = profile.stage_name || profile.name || 'Um artista';
      await notify({ to: await teamIds(), cat: 'sessoes', title: 'Novo pedido de sessão', body: `${who} pediu ${when}.`, url: '/agenda' });
    }
  });
  const week = weekOffset(todaySP(), row.date);
  redirect(`/agenda?semana=${week}&msg=${team ? 'sessao_marcada' : 'pedido'}`);
}

async function updateBooking(formData, changes, okCode, notice) {
  const { supabase, profile } = await requireProfile();
  const id = String(formData.get('id') || '');
  const back = safeNext(formData.get('back'), '/agenda');
  if (!UUID.test(id)) redirect(withParam(back, 'erro', 'Sessão não encontrada.'));

  const { data, error } = await supabase.from('bookings').update(changes).eq('id', id).select('id, artist_id, date, start_hour');
  if (error) redirect(withParam(back, 'erro', dbError(error)));
  if (!data?.length) redirect(withParam(back, 'erro', 'Você não tem permissão para alterar essa sessão.'));

  refresh();
  if (notice) {
    const b = data[0];
    const when = `${fmtDay(b.date)}, ${String(b.start_hour).padStart(2, '0')}h`;
    after(async () => {
      if (notice === 'cancel' && !isTeam(profile)) {
        const who = profile.stage_name || profile.name || 'Um artista';
        await notify({ to: await teamIds(), except: profile.id, cat: 'sessoes', title: 'Sessão cancelada', body: `${who} cancelou ${when}.`, url: '/agenda' });
        return;
      }
      const text = {
        approve: ['Sessão confirmada', `Sua sessão de ${when} foi confirmada.`],
        reject: ['Pedido recusado', `Seu pedido de ${when} não pôde ser aceito.`],
        cancel: ['Sessão cancelada', `Sua sessão de ${when} foi cancelada.`],
      }[notice];
      await notify({ to: b.artist_id, except: profile.id, cat: 'sessoes', title: text[0], body: text[1], url: '/agenda' });
    });
  }
  redirect(withParam(back, 'msg', okCode));
}

export async function approveBooking(formData) {
  await updateBooking(formData, { status: 'confirmado' }, 'aprovada', 'approve');
}

export async function rejectBooking(formData) {
  await updateBooking(formData, { status: 'cancelado' }, 'recusada', 'reject');
}

export async function cancelBooking(formData) {
  await updateBooking(formData, { status: 'cancelado' }, 'cancelada', 'cancel');
}

export async function setEngineer(formData) {
  const eng = String(formData.get('engineer_id') || '');
  await updateBooking(formData, { engineer_id: UUID.test(eng) ? eng : null }, 'tecnico');
}

// Equipe/admin: muda dia, horário e/ou duração de uma sessão (o banco confere conflito e horário de funcionamento)
export async function rescheduleBooking(formData) {
  const { supabase, profile } = await requireProfile(['admin', 'staff']);
  const id = String(formData.get('id') || '');
  const back = safeNext(formData.get('back'), '/agenda');
  const date = String(formData.get('date') || '');
  const start = Number.parseInt(formData.get('start_hour'), 10);
  const duration = Number.parseInt(formData.get('duration'), 10);
  const fail = (msg) => redirect(withParam(back, 'erro', msg));
  if (!UUID.test(id)) fail('Sessão não encontrada.');
  if (!isDay(date)) fail('Escolha a nova data.');
  if (!Number.isInteger(start) || !Number.isInteger(duration) || duration < 1 || duration > 12) fail('Escolha o horário e a duração.');

  const { data: cur } = await supabase.from('bookings').select('artist_id, date, start_hour, duration, status, pay_status').eq('id', id).maybeSingle();
  if (!cur) fail('Sessão não encontrada.');
  if (cur.status === 'cancelado') fail('Essa sessão já foi cancelada.');
  if (cur.date === date && cur.start_hour === start && cur.duration === duration) fail('Escolha um dia, horário ou duração diferente.');
  if (cur.duration !== duration && (cur.pay_status === 'pago' || cur.pay_status === 'pacote')) {
    fail('Essa sessão já está paga. Para mudar a duração, desfaça o pagamento no Financeiro primeiro.');
  }

  const { data, error } = await supabase.from('bookings').update({ date, start_hour: start, duration }).eq('id', id).select('id');
  if (error) fail(dbError(error));
  if (!data?.length) fail('Você não tem permissão para alterar essa sessão.');

  const when = `${fmtDay(date)}, ${String(start).padStart(2, '0')}h`;
  after(() => notify({ to: cur.artist_id, except: profile.id, cat: 'sessoes', title: 'Sessão reagendada', body: `Sua sessão foi para ${when}.`, url: '/agenda' }));
  refresh();
  redirect(withParam(back, 'msg', 'reagendada'));
}
