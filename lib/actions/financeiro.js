'use server';

import { revalidatePath } from 'next/cache';
import { requireProfile } from '@/lib/auth';
import { dbError } from '@/lib/messages';
import { normalizePixKey } from '@/lib/pix';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, max) => String(v || '').trim().slice(0, max);
const missing = (e) => ['42703', '42883', 'PGRST202', 'PGRST204'].includes(e?.code) || /pix_|pay_status|set_payment|report_payment|schema cache/i.test(e?.message || '');
const MISSING = { error: 'Falta rodar a migração 0009 no Supabase (veja o README).' };

function refresh() {
  revalidatePath('/financeiro');
  revalidatePath('/pagamentos');
  revalidatePath('/painel');
}

export async function savePix(_prev, formData) {
  const { supabase } = await requireProfile(['admin']);
  const key = normalizePixKey(formData.get('pix_key'));
  const name = txt(formData.get('pix_name'), 25);
  const city = txt(formData.get('pix_city'), 15);
  if (!key || key.length > 77) return { error: 'Coloque a chave Pix do estúdio (CPF/CNPJ, e-mail, celular com +55 ou chave aleatória).' };
  if (!name) return { error: 'Coloque o nome de quem recebe (até 25 letras).' };
  if (!city) return { error: 'Coloque a cidade (até 15 letras).' };
  const { error } = await supabase.from('settings').update({ pix_key: key, pix_name: name, pix_city: city }).eq('id', true);
  if (error) return missing(error) ? MISSING : { error: dbError(error) };
  refresh();
  return { ok: true, at: Date.now() };
}

// Admin: 'pago' | 'informado' | 'aberto'
export async function setPayment(bookingId, status) {
  const { supabase } = await requireProfile(['admin']);
  if (!UUID.test(String(bookingId))) return { error: 'Sessão não encontrada.' };
  const { error } = await supabase.rpc('set_payment', { p_booking: bookingId, p_status: status });
  if (error) return missing(error) ? MISSING : { error: dbError(error) };
  refresh();
  return { ok: true };
}

// Artista: avisa que pagou
export async function reportPayment(bookingId) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(bookingId))) return { error: 'Sessão não encontrada.' };
  const { error } = await supabase.rpc('report_payment', { p_booking: bookingId });
  if (error) return missing(error) ? MISSING : { error: dbError(error) };
  refresh();
  return { ok: true };
}
