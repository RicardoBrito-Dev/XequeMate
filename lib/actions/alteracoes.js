'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { requireProfile } from '@/lib/auth';
import { dbError, safeNext, withParam } from '@/lib/messages';
import { fmtDay, isDay } from '@/lib/dates';
import { notify, teamIds } from '@/lib/push';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const missing = (e) => ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(e?.code) || /booking_requests|request_booking_change|decide_booking_change|schema cache/i.test(e?.message || '');
const NEED = 'Falta rodar a migração 0016 no Supabase (veja o README).';
const when = (d, h) => `${fmtDay(d)}, ${String(h).padStart(2, '0')}h`;

function refresh() {
  revalidatePath('/agenda');
  revalidatePath('/painel');
}

// Artista: pede para mudar dia, horário ou duração de uma sessão confirmada
export async function requestChange(formData) {
  const { supabase, profile } = await requireProfile(['artist']);
  const back = safeNext(formData.get('back'), '/agenda');
  const id = String(formData.get('id') || '');
  const date = String(formData.get('date') || '');
  const start = Number.parseInt(formData.get('start_hour'), 10);
  const duration = Number.parseInt(formData.get('duration'), 10);
  const note = String(formData.get('note') || '').trim().slice(0, 300);
  const stop = (m) => redirect(withParam(back, 'erro', m));
  if (!UUID.test(id)) stop('Sessão não encontrada.');
  if (!isDay(date)) stop('Escolha a nova data.');
  if (!Number.isInteger(start) || !Number.isInteger(duration)) stop('Escolha o horário e a duração.');

  const { error } = await supabase.rpc('request_booking_change', { p_booking: id, p_date: date, p_start: start, p_duration: duration, p_note: note });
  if (error) stop(missing(error) ? NEED : dbError(error));

  const who = profile.stage_name || profile.name || 'Um artista';
  after(async () => notify({ to: await teamIds(), cat: 'sessoes', title: 'Pedido de alteração', body: `${who} pediu para mudar uma sessão para ${when(date, start)}.`, url: '/painel' }));
  refresh();
  redirect(withParam(back, 'msg', 'alteracao_enviada'));
}

export async function withdrawChange(formData) {
  const { supabase } = await requireProfile(['artist']);
  const back = safeNext(formData.get('back'), '/agenda');
  const id = String(formData.get('request_id') || '');
  if (!UUID.test(id)) redirect(withParam(back, 'erro', 'Pedido não encontrado.'));
  const { error } = await supabase.rpc('withdraw_booking_change', { p_request: id });
  if (error) redirect(withParam(back, 'erro', missing(error) ? NEED : dbError(error)));
  refresh();
  redirect(withParam(back, 'msg', 'alteracao_retirada'));
}

async function decide(formData, approve) {
  const { supabase, profile } = await requireProfile(['admin', 'staff']);
  const back = safeNext(formData.get('back'), '/painel');
  const id = String(formData.get('request_id') || '');
  if (!UUID.test(id)) redirect(withParam(back, 'erro', 'Pedido não encontrado.'));
  const { data: r } = await supabase.from('booking_requests').select('artist_id, new_date, new_start').eq('id', id).maybeSingle();
  const { error } = await supabase.rpc('decide_booking_change', { p_request: id, p_approve: approve });
  if (error) redirect(withParam(back, 'erro', missing(error) ? NEED : dbError(error)));
  if (r) {
    after(() =>
      notify({
        to: r.artist_id,
        except: profile.id,
        cat: 'sessoes',
        title: approve ? 'Alteração aprovada' : 'Alteração recusada',
        body: approve ? `Sua sessão foi para ${when(r.new_date, r.new_start)}.` : 'O estúdio não pôde mudar esse horário. A sessão continua como estava.',
        url: '/agenda',
      }),
    );
  }
  refresh();
  redirect(withParam(back, 'msg', approve ? 'alteracao_aprovada' : 'alteracao_recusada'));
}

export async function approveChange(formData) {
  await decide(formData, true);
}

export async function rejectChange(formData) {
  await decide(formData, false);
}
