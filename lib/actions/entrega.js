'use server';

import { revalidatePath } from 'next/cache';
import { requireProfile } from '@/lib/auth';
import { dbError } from '@/lib/messages';
import { isValidIsrc, isValidUpc, normalizeIsrc, normalizeUpc } from '@/lib/delivery';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, max) => String(v || '').trim().slice(0, max);
const MISSING = { error: 'Falta rodar a migração 0012 no Supabase (veja o README).' };
const missing = (e) => ['42703', 'PGRST204'].includes(e?.code) || /isrc|upc|copyright|schema cache/i.test(e?.message || '');

export async function saveEpDelivery(epId, f) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(epId))) return { error: 'EP não encontrado.' };
  const upc = normalizeUpc(f?.upc);
  if (upc && !isValidUpc(upc)) return { error: 'O UPC precisa ter 12 ou 13 números e o dígito verificador correto. Confira com o distribuidor.' };
  const yearRaw = txt(f?.copyright_year, 4);
  const year = yearRaw ? Number(yearRaw) : null;
  if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2100)) return { error: 'Ano inválido.' };
  const row = {
    upc: upc || null,
    label: txt(f?.label, 80),
    genre: txt(f?.genre, 60),
    language: txt(f?.language, 40),
    copyright_owner: txt(f?.copyright_owner, 80),
    copyright_year: year,
  };
  const { error } = await supabase.from('eps').update(row).eq('id', epId);
  if (error) {
    if (error.code === '23505') return { error: 'Esse UPC já está em outro EP.' };
    return missing(error) ? MISSING : { error: dbError(error) };
  }
  revalidatePath(`/eps/${epId}`);
  return { ok: true };
}

export async function saveTrackDelivery(epId, trackId, isrcRaw, explicit) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(trackId))) return { error: 'Faixa não encontrada.' };
  const isrc = normalizeIsrc(isrcRaw);
  if (isrc && !isValidIsrc(isrc)) return { error: 'ISRC inválido. O formato é BR-XXX-AA-NNNNN (2 letras, 3 letras/números, 2 números do ano e 5 números).' };
  const { error } = await supabase.from('tracks').update({ isrc: isrc || null, explicit: Boolean(explicit) }).eq('id', trackId);
  if (error) {
    if (error.code === '23505') return { error: 'Esse ISRC já está em outra faixa.' };
    return missing(error) ? MISSING : { error: dbError(error) };
  }
  revalidatePath(`/eps/${epId}`);
  return { ok: true };
}
