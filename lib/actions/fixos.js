'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireProfile } from '@/lib/auth';
import { dbError, withParam } from '@/lib/messages';
import { todaySP } from '@/lib/dates';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BACK = '/agenda/fixos';
const missing = (e) => ['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(e?.code) || /recurring_slots|generate_recurring|schema cache/i.test(e?.message || '');
const NEED = 'Falta rodar a migração 0016 no Supabase (veja o README).';
const stop = (msg) => redirect(withParam(BACK, 'erro', msg));
const fail = (e) => stop(missing(e) ? NEED : dbError(e));

function refresh() {
  revalidatePath('/agenda');
  revalidatePath('/agenda/fixos');
  revalidatePath('/painel');
}

// Cria um horário fixo e já gera as sessões das próximas 4 semanas
export async function saveSlot(formData) {
  const { supabase } = await requireProfile(['admin', 'staff']);
  const row = {
    artist_id: String(formData.get('artist_id') || ''),
    service_id: String(formData.get('service_id') || ''),
    weekday: Number.parseInt(formData.get('weekday'), 10),
    start_hour: Number.parseInt(formData.get('start_hour'), 10),
    duration: Number.parseInt(formData.get('duration'), 10),
    note: String(formData.get('note') || '').trim().slice(0, 300),
    start_date: todaySP(),
  };
  const eng = String(formData.get('engineer_id') || '');
  row.engineer_id = UUID.test(eng) ? eng : null;
  if (!UUID.test(row.artist_id)) stop('Escolha o artista.');
  if (!UUID.test(row.service_id)) stop('Escolha o serviço.');
  if (!(row.weekday >= 0 && row.weekday <= 6)) stop('Escolha o dia da semana.');
  if (!Number.isInteger(row.start_hour) || !Number.isInteger(row.duration)) stop('Escolha o horário e a duração.');

  const { error } = await supabase.from('recurring_slots').insert(row);
  if (error) fail(error);
  const gen = await supabase.rpc('generate_recurring', { p_weeks: 4 });
  if (gen.error) fail(gen.error);
  refresh();
  redirect(`${BACK}?msg=fixo_salvo`);
}

// Remove o horário fixo e cancela as sessões futuras que ele gerou
export async function deleteSlot(formData) {
  const { supabase } = await requireProfile(['admin', 'staff']);
  const id = String(formData.get('id') || '');
  if (!UUID.test(id)) stop('Horário fixo não encontrado.');
  const up = await supabase.from('bookings').update({ status: 'cancelado' }).eq('slot_id', id).eq('status', 'confirmado').gte('date', todaySP());
  if (up.error) fail(up.error);
  const { error } = await supabase.from('recurring_slots').delete().eq('id', id);
  if (error) fail(error);
  refresh();
  redirect(`${BACK}?msg=fixo_removido`);
}
