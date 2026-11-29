'use server';

import crypto from 'node:crypto';
import { requireProfile } from '@/lib/auth';
import { dbError } from '@/lib/messages';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const missing = (e) => ['42P01', 'PGRST205'].includes(e?.code) || /ep_shares/i.test(e?.message || '');
const MISSING = { error: 'Falta rodar a migração 0007 no Supabase (veja o README).' };

export async function getShare(epId) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(epId))) return { error: 'EP não encontrado.' };
  const { data, error } = await supabase.from('ep_shares').select('token, allow_download, active').eq('ep_id', epId).maybeSingle();
  if (error) return missing(error) ? MISSING : { error: dbError(error) };
  return { share: data || null };
}

// enabled: liga/pausa o link; allowDownload: libera baixar; regenerate: troca o link (o antigo para de funcionar)
export async function saveShare(epId, { enabled, allowDownload, regenerate } = {}) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(epId))) return { error: 'EP não encontrado.' };
  const { data: cur, error: e1 } = await supabase.from('ep_shares').select('id').eq('ep_id', epId).maybeSingle();
  if (e1) return missing(e1) ? MISSING : { error: dbError(e1) };

  const row = { active: Boolean(enabled), allow_download: Boolean(allowDownload) };
  if (regenerate) row.token = crypto.randomBytes(24).toString('hex');
  const q = cur ? supabase.from('ep_shares').update(row).eq('id', cur.id) : supabase.from('ep_shares').insert({ ep_id: epId, ...row });
  const { data, error } = await q.select('token, allow_download, active').single();
  if (error) return missing(error) ? MISSING : { error: dbError(error) };
  return { share: data };
}
