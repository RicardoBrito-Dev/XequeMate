import { createAdminClient } from '@/lib/supabase/admin';

export const vapidPublicKey = () => String(process.env.VAPID_PUBLIC_KEY || '').trim();
const vapidPrivateKey = () => String(process.env.VAPID_PRIVATE_KEY || '').trim();
const vapidSubject = () => String(process.env.VAPID_SUBJECT || '').trim() || 'mailto:contato@xequemate.app';
export const pushConfigured = () => Boolean(vapidPublicKey() && vapidPrivateKey());

async function webpush() {
  const mod = await import('web-push');
  const wp = mod.default || mod;
  wp.setVapidDetails(vapidSubject(), vapidPublicKey(), vapidPrivateKey());
  return wp;
}

// Ids das pessoas da equipe (admin = só admins; team = admins + equipe)
export async function teamIds({ onlyAdmin = false } = {}) {
  const admin = createAdminClient();
  if (!admin) return [];
  const { data } = await admin.from('profiles').select('id').in('role', onlyAdmin ? ['admin'] : ['admin', 'staff']).eq('active', true);
  return (data || []).map((r) => r.id);
}

/**
 * Manda um aviso para o celular das pessoas. Nunca derruba a ação que o chamou.
 * to: id ou lista de ids; except: id que não deve receber (quem fez a ação).
 */
export async function notify({ to, except, cat, title, body, url = '/painel' }) {
  try {
    if (!pushConfigured()) return;
    const admin = createAdminClient();
    if (!admin) return;
    let ids = [...new Set([].concat(to || []).filter(Boolean))].filter((id) => id !== except);
    if (!ids.length) return;

    const { data: people } = await admin.from('profiles').select('id, push_off').in('id', ids);
    ids = (people || []).filter((p) => !(p.push_off || []).includes(cat)).map((p) => p.id);
    if (!ids.length) return;

    const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').in('user_id', ids);
    if (!subs?.length) return;

    const wp = await webpush();
    const payload = JSON.stringify({ title, body, url, tag: cat });
    const dead = [];
    await Promise.all(
      subs.map(async (s) => {
        try {
          await wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 });
        } catch (e) {
          if (e?.statusCode === 404 || e?.statusCode === 410) dead.push(s.id);
        }
      }),
    );
    if (dead.length) await admin.from('push_subscriptions').delete().in('id', dead);
  } catch {
    /* aviso é um extra: se falhar, a ação segue normal */
  }
}
