'use server';

import { revalidatePath } from 'next/cache';
import { requireProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { notify, pushConfigured } from '@/lib/push';
import { PUSH_CAT_IDS } from '@/lib/push-cats';
import { dbError } from '@/lib/messages';

const NEED = { error: 'Falta rodar a migração 0015 no Supabase (veja o README).' };
const missing = (e) => ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(e?.code) || /push_subscriptions|push_off|schema cache/i.test(e?.message || '');

export async function savePushSubscription(sub, userAgent) {
  const { profile } = await requireProfile();
  const endpoint = String(sub?.endpoint || '');
  const p256dh = String(sub?.keys?.p256dh || '');
  const auth = String(sub?.keys?.auth || '');
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) return { error: 'Aparelho inválido.' };
  const admin = createAdminClient();
  if (!admin) return { error: 'Falta a chave secreta do Supabase no servidor.' };
  // o mesmo aparelho pode trocar de pessoa: grava por endpoint
  const { error } = await admin
    .from('push_subscriptions')
    .upsert({ user_id: profile.id, endpoint, p256dh, auth, user_agent: String(userAgent || '').slice(0, 200) }, { onConflict: 'endpoint' });
  if (error) return missing(error) ? NEED : { error: dbError(error) };
  revalidatePath('/perfil');
  return { ok: true };
}

export async function removePushSubscription(endpoint) {
  const { supabase } = await requireProfile();
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', String(endpoint || ''));
  if (error) return missing(error) ? NEED : { error: dbError(error) };
  revalidatePath('/perfil');
  return { ok: true };
}

export async function savePushPrefs(off) {
  const { supabase, profile } = await requireProfile();
  const list = [...new Set((Array.isArray(off) ? off : []).filter((c) => PUSH_CAT_IDS.includes(c)))];
  const { error } = await supabase.from('profiles').update({ push_off: list }).eq('id', profile.id);
  if (error) return missing(error) ? NEED : { error: dbError(error) };
  revalidatePath('/perfil');
  return { ok: true };
}

export async function sendTestPush() {
  const { profile } = await requireProfile();
  if (!pushConfigured()) return { error: 'Os avisos ainda não foram ligados no servidor (faltam as chaves VAPID na Vercel).' };
  await notify({ to: profile.id, cat: '__teste', title: 'Xeque Mate', body: 'Pronto! Os avisos estão funcionando neste aparelho.', url: '/perfil' });
  return { ok: true };
}
