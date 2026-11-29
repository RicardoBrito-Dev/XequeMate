'use server';

import { revalidatePath } from 'next/cache';
import { requireProfile } from '@/lib/auth';
import { dbError } from '@/lib/messages';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNITS = ['hora', 'fixo', 'faixa'];
const txt = (v, max) => String(v || '').trim().slice(0, max);

function refresh() {
  revalidatePath('/servicos');
  revalidatePath('/agenda');
  revalidatePath('/configuracoes');
}

const missing = (e) => ['42703', 'PGRST204'].includes(e?.code) || /column .* (does not exist|of relation)|schema cache/i.test(e?.message || '');

export async function saveServico(_prev, formData) {
  const { supabase } = await requireProfile(['admin']);
  const id = String(formData.get('id') || '');
  const name = txt(formData.get('name'), 60);
  const price = Number(String(formData.get('price') || '').replace(',', '.'));
  const unit = String(formData.get('unit') || 'hora');
  if (!name) return { error: 'Dê um nome ao serviço.' };
  if (!Number.isFinite(price) || price < 0 || price > 1000000) return { error: 'Coloque um preço válido.' };
  if (!UNITS.includes(unit)) return { error: 'Escolha como o serviço é cobrado.' };
  if (id && !UUID.test(id)) return { error: 'Serviço não encontrado.' };

  const row = {
    name,
    price_per_hour: Math.round(price * 100) / 100,
    unit,
    category: txt(formData.get('category'), 40),
    description: txt(formData.get('description'), 400),
    active: formData.get('active') !== 'false',
  };
  const { error } = id ? await supabase.from('services').update(row).eq('id', id) : await supabase.from('services').insert({ ...row, sort: 99 });
  if (error) {
    if (missing(error)) return { error: 'Falta rodar a migração 0006 no Supabase (veja o README).' };
    return { error: error.code === '23505' ? 'Já existe um serviço com esse nome.' : dbError(error) };
  }
  refresh();
  return { ok: true, at: Date.now() };
}

export async function setServicoActive(id, active) {
  const { supabase } = await requireProfile(['admin']);
  if (!UUID.test(String(id))) return { error: 'Serviço não encontrado.' };
  const { error } = await supabase.from('services').update({ active: Boolean(active) }).eq('id', id);
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: true };
}

export async function deleteServico(id) {
  const { supabase } = await requireProfile(['admin']);
  if (!UUID.test(String(id))) return { error: 'Serviço não encontrado.' };
  const { error } = await supabase.from('services').delete().eq('id', id);
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: true };
}
