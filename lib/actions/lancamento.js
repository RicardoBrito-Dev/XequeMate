'use server';

import { revalidatePath } from 'next/cache';
import { requireProfile } from '@/lib/auth';
import { dbError } from '@/lib/messages';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, max) => String(v || '').trim().slice(0, max);
const MISSING = { error: 'Falta rodar a migração 0008 no Supabase (veja o README).' };
const missing = (e) => ['42P01', 'PGRST205'].includes(e?.code) || /track_credits|ep_checklist/i.test(e?.message || '');

export async function addCredit(epId, trackId, role, name, split) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(trackId))) return { error: 'Faixa não encontrada.' };
  const r = txt(role, 40);
  const n = txt(name, 80);
  if (!r) return { error: 'Escolha a função (ex.: Produtor).' };
  if (!n) return { error: 'Escreva o nome da pessoa.' };
  let sp = null;
  if (split !== '' && split !== null && split !== undefined) {
    sp = Number(String(split).replace(',', '.'));
    if (!Number.isFinite(sp) || sp < 0 || sp > 100) return { error: 'A divisão vai de 0 a 100%.' };
    sp = Math.round(sp * 100) / 100;
  }
  const { error } = await supabase.from('track_credits').insert({ track_id: trackId, role: r, name: n, split: sp });
  if (error) return missing(error) ? MISSING : { error: dbError(error) };
  revalidatePath(`/eps/${epId}`);
  return { ok: true };
}

export async function deleteCredit(epId, id) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(id))) return { error: 'Crédito não encontrado.' };
  const { error } = await supabase.from('track_credits').delete().eq('id', id);
  if (error) return { error: dbError(error) };
  revalidatePath(`/eps/${epId}`);
  return { ok: true };
}

export async function setChecklist(epId, item, done) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(epId))) return { error: 'EP não encontrado.' };
  const key = txt(item, 40);
  if (!key) return { error: 'Item inválido.' };
  const { error } = await supabase
    .from('ep_checklist')
    .upsert({ ep_id: epId, item: key, done: Boolean(done), updated_at: new Date().toISOString() }, { onConflict: 'ep_id,item' });
  if (error) return missing(error) ? MISSING : { error: dbError(error) };
  revalidatePath(`/eps/${epId}`);
  return { ok: true };
}
