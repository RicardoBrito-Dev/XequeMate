'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { notify, teamIds } from '@/lib/push';
import { requireProfile } from '@/lib/auth';
import { dbError } from '@/lib/messages';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, max) => String(v || '').trim().slice(0, max);
const money = (v) => Math.round(Number(String(v || '').replace(',', '.')) * 100) / 100;
const missing = (e) =>
  ['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(e?.code) || /packages|coupons|purchases|referral|schema cache/i.test(e?.message || '');
const MISSING = { error: 'Falta rodar a migração 0010 no Supabase (veja o README).' };
const bad = (id) => !UUID.test(String(id));

function refresh() {
  for (const p of ['/servicos', '/financeiro', '/pagamentos', '/painel']) revalidatePath(p);
}
function fail(error) {
  return missing(error) ? MISSING : { error: dbError(error) };
}

/* ---------- admin: pacotes ---------- */
export async function savePacote(_prev, formData) {
  const { supabase } = await requireProfile(['admin']);
  const id = String(formData.get('id') || '');
  const name = txt(formData.get('name'), 60);
  const price = money(formData.get('price'));
  const hoursRaw = txt(formData.get('hours'), 4);
  const hours = hoursRaw ? Number(hoursRaw) : null;
  if (!name) return { error: 'Dê um nome ao pacote.' };
  if (!Number.isFinite(price) || price < 0 || price > 1000000) return { error: 'Coloque um preço válido.' };
  if (hours !== null && (!Number.isInteger(hours) || hours < 1 || hours > 500)) return { error: 'Horas de gravação: um número inteiro, ou deixe vazio.' };
  if (id && bad(id)) return { error: 'Pacote não encontrado.' };
  const row = { name, price, hours, description: txt(formData.get('description'), 400), active: formData.get('active') !== 'false' };
  const { error } = id ? await supabase.from('packages').update(row).eq('id', id) : await supabase.from('packages').insert({ ...row, sort: 99 });
  if (error) return error.code === '23505' ? { error: 'Já existe um pacote com esse nome.' } : fail(error);
  refresh();
  return { ok: true, at: Date.now() };
}

export async function setPacoteActive(id, active) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(id)) return { error: 'Pacote não encontrado.' };
  const { error } = await supabase.from('packages').update({ active: Boolean(active) }).eq('id', id);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

export async function deletePacote(id) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(id)) return { error: 'Pacote não encontrado.' };
  const { error } = await supabase.from('packages').delete().eq('id', id);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

/* ---------- admin: cupons ---------- */
export async function saveCupom(_prev, formData) {
  const { supabase } = await requireProfile(['admin']);
  const id = String(formData.get('id') || '');
  const code = txt(formData.get('code'), 30).toUpperCase().replace(/\s+/g, '');
  const kind = formData.get('kind') === 'valor' ? 'valor' : 'percent';
  const amount = money(formData.get('amount'));
  const scope = ['sessoes', 'pacotes', 'tudo'].includes(formData.get('scope')) ? formData.get('scope') : 'tudo';
  const until = txt(formData.get('valid_until'), 10);
  const maxRaw = txt(formData.get('max_uses'), 6);
  const max = maxRaw ? Number(maxRaw) : null;
  if (code.length < 3) return { error: 'O código precisa de pelo menos 3 letras ou números.' };
  if (!/^[A-Z0-9_-]+$/.test(code)) return { error: 'Use só letras, números, - e _ no código.' };
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Coloque o valor do desconto.' };
  if (kind === 'percent' && amount > 100) return { error: 'O desconto em % vai até 100.' };
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { error: 'Data de validade inválida.' };
  if (max !== null && (!Number.isInteger(max) || max < 1)) return { error: 'Limite de usos: um número inteiro, ou deixe vazio.' };
  if (id && bad(id)) return { error: 'Cupom não encontrado.' };
  const row = { code, kind, amount, scope, valid_until: until || null, max_uses: max, active: formData.get('active') !== 'false' };
  const { error } = id ? await supabase.from('coupons').update(row).eq('id', id) : await supabase.from('coupons').insert(row);
  if (error) return error.code === '23505' ? { error: 'Já existe um cupom com esse código.' } : fail(error);
  refresh();
  return { ok: true, at: Date.now() };
}

export async function setCupomActive(id, active) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(id)) return { error: 'Cupom não encontrado.' };
  const { error } = await supabase.from('coupons').update({ active: Boolean(active) }).eq('id', id);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

export async function deleteCupom(id) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(id)) return { error: 'Cupom não encontrado.' };
  const { error } = await supabase.from('coupons').delete().eq('id', id);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

export async function saveReferralHours(_prev, formData) {
  const { supabase } = await requireProfile(['admin']);
  const h = Number(String(formData.get('hours') || '').trim());
  if (!Number.isInteger(h) || h < 0 || h > 100) return { error: 'Horas de bônus: um número inteiro de 0 a 100.' };
  const { error } = await supabase.from('settings').update({ referral_hours: h }).eq('id', true);
  if (error) return fail(error);
  refresh();
  return { ok: true, at: Date.now() };
}

/* ---------- admin: pagamentos de pacote e uso nas sessões ---------- */
export async function setPurchasePayment(id, status) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(id)) return { error: 'Pacote não encontrado.' };
  const { error } = await supabase.rpc('set_purchase_payment', { p_purchase: id, p_status: status });
  if (error) return fail(error);
  if (status === 'pago') {
    const { data: pu } = await supabase.from('purchases').select('artist_id, name').eq('id', id).maybeSingle();
    if (pu) after(() => notify({ to: pu.artist_id, cat: 'pagamentos', title: 'Pagamento confirmado', body: `O estúdio confirmou o pagamento do pacote ${pu.name}.`, url: '/pagamentos' }));
  }
  refresh();
  return { ok: true };
}

export async function quitarComPacote(bookingId, purchaseId) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(bookingId) || bad(purchaseId)) return { error: 'Sessão ou pacote não encontrado.' };
  const { error } = await supabase.rpc('use_booking_package', { p_booking: bookingId, p_purchase: purchaseId });
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

/* ---------- artista ---------- */
export async function buyPackage(packageId, code) {
  const { supabase } = await requireProfile();
  if (bad(packageId)) return { error: 'Pacote não encontrado.' };
  const { error } = await supabase.rpc('buy_package', { p_package: packageId, p_code: txt(code, 30) || null });
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

export async function applyCoupon(bookingId, code) {
  const { supabase } = await requireProfile();
  if (bad(bookingId)) return { error: 'Sessão não encontrada.' };
  if (!txt(code, 30)) return { error: 'Digite o código do cupom.' };
  const { error } = await supabase.rpc('apply_coupon_booking', { p_booking: bookingId, p_code: txt(code, 30) });
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

export async function reportPurchase(id) {
  const { supabase, profile } = await requireProfile();
  if (bad(id)) return { error: 'Pacote não encontrado.' };
  const { error } = await supabase.rpc('report_purchase_payment', { p_purchase: id });
  if (error) return fail(error);
  const who = profile.stage_name || profile.name || 'Um artista';
  after(async () => notify({ to: await teamIds({ onlyAdmin: true }), except: profile.id, cat: 'pagamentos', title: 'Pix informado', body: `${who} avisou que pagou um pacote.`, url: '/financeiro' }));
  refresh();
  return { ok: true };
}

export async function cancelPurchase(id) {
  const { supabase } = await requireProfile();
  if (bad(id)) return { error: 'Pacote não encontrado.' };
  const { error } = await supabase.rpc('cancel_purchase', { p_purchase: id });
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

export async function informarIndicacao(_prev, formData) {
  const { supabase } = await requireProfile();
  const code = txt(formData.get('code'), 20);
  if (!code) return { error: 'Digite o código de quem indicou você.' };
  const { error } = await supabase.rpc('use_referral', { p_code: code });
  if (error) return fail(error);
  refresh();
  return { ok: true, at: Date.now() };
}
