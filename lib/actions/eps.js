'use server';

import crypto from 'node:crypto';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { notify, teamIds } from '@/lib/push';
import { requireProfile, isTeam } from '@/lib/auth';
import { dbError } from '@/lib/messages';
import { isDay } from '@/lib/dates';
import { deleteObjects, getJson, headObject, peaksKey, previewKey, putJson, r2Ready, signedGetUrl, signedPutUrl } from '@/lib/r2';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = ['EP', 'Single', 'Álbum', 'Mixtape'];
const STATUSES = ['em produção', 'mixagem', 'masterização', 'pronto', 'lançado'];
const AUDIO_EXT = ['wav', 'mp3', 'm4a', 'aac', 'flac', 'ogg', 'aif', 'aiff', 'wma'];
const MAX_BYTES = 600 * 1024 * 1024;
const txt = (v, max) => String(v || '').trim().slice(0, max);
const ext = (name) => (String(name).split('.').pop() || '').toLowerCase();

function refresh(epId) {
  revalidatePath(`/eps/${epId}`);
  revalidatePath('/eps');
  revalidatePath('/painel');
}

// ---------- EPs ----------

export async function createEp(_prev, formData) {
  const { supabase, profile } = await requireProfile();
  const team = isTeam(profile);
  const artistId = team ? String(formData.get('artist_id') || '') : profile.id;
  const title = txt(formData.get('title'), 120);
  const kind = String(formData.get('kind') || 'EP');
  if (!UUID.test(artistId)) return { error: 'Escolha o artista.' };
  if (!title) return { error: 'Dê um nome ao lançamento.' };
  if (!KINDS.includes(kind)) return { error: 'Escolha o tipo.' };

  const { data, error } = await supabase.from('eps').insert({ artist_id: artistId, title, kind }).select('id').single();
  if (error) return { error: dbError(error) };
  revalidatePath('/eps');
  redirect(`/eps/${data.id}`);
}

export async function updateEp(_prev, formData) {
  const { supabase } = await requireProfile();
  const id = String(formData.get('id') || '');
  const title = txt(formData.get('title'), 120);
  const kind = String(formData.get('kind') || '');
  const status = String(formData.get('status') || '');
  const release = String(formData.get('release_date') || '');
  if (!UUID.test(id)) return { error: 'EP não encontrado.' };
  if (!title) return { error: 'Dê um nome ao lançamento.' };
  if (!KINDS.includes(kind)) return { error: 'Tipo inválido.' };
  if (!STATUSES.includes(status)) return { error: 'Situação inválida.' };
  if (release && !isDay(release)) return { error: 'Data inválida.' };

  const { data, error } = await supabase
    .from('eps')
    .update({ title, kind, status, release_date: release || null, notes: txt(formData.get('notes'), 500) })
    .eq('id', id)
    .select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: 'Você não tem permissão para alterar este EP.' };
  refresh(id);
  return { ok: true };
}

export async function deleteEp(_prev, formData) {
  const { supabase } = await requireProfile();
  const id = String(formData.get('id') || '');
  if (!UUID.test(id)) return { error: 'EP não encontrado.' };
  const { data: vers } = await supabase.from('track_versions').select('storage_key').eq('ep_id', id);
  const { data: epRow } = await supabase.from('eps').select('cover_key').eq('id', id).maybeSingle();
  const { data, error } = await supabase.from('eps').delete().eq('id', id).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: 'Você não tem permissão para excluir este EP.' };
  if (r2Ready()) await deleteObjects([...(vers || []).map((v) => v.storage_key), ...(epRow?.cover_key ? [epRow.cover_key] : [])]);
  revalidatePath('/eps');
  revalidatePath('/painel');
  redirect('/eps');
}

// ---------- Capa ----------

// 1) pede um link para enviar a imagem (o navegador já reduz e corta em quadrado)
export async function startCoverUpload(epId, size) {
  const { supabase } = await requireProfile();
  if (!r2Ready()) return { error: 'O armazenamento ainda não foi configurado (faltam as chaves do R2 na Vercel).' };
  if (!UUID.test(String(epId))) return { error: 'EP não encontrado.' };
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > 8 * 1024 * 1024) return { error: 'A imagem precisa ter até 8 MB.' };
  const { data: ep } = await supabase.from('eps').select('id').eq('id', epId).maybeSingle();
  if (!ep) return { error: 'Você não tem acesso a este EP.' };
  const key = `eps/${epId}/cover/${crypto.randomUUID()}.jpg`;
  return { ok: true, key, url: signedPutUrl(key, 600) };
}

// 2) depois do envio, grava a capa no EP e apaga a anterior
export async function saveCover(epId, key) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(epId))) return { error: 'EP não encontrado.' };
  if (typeof key !== 'string' || !key.startsWith(`eps/${epId}/cover/`) || key.length > 400) return { error: 'Arquivo inválido.' };
  const head = await headObject(key);
  if (!head.ok) return { error: 'A imagem não chegou ao armazenamento. Tente de novo.' };
  const { data: old } = await supabase.from('eps').select('cover_key').eq('id', epId).maybeSingle();
  const { data, error } = await supabase.from('eps').update({ cover_key: key }).eq('id', epId).select('id');
  if (error || !data?.length) {
    await deleteObjects([key]);
    return { error: error ? dbError(error) : 'Você não tem permissão para alterar este EP.' };
  }
  if (old?.cover_key && old.cover_key !== key) await deleteObjects([old.cover_key]);
  refresh(epId);
  return { ok: true };
}

export async function removeCover(epId) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(epId))) return { error: 'EP não encontrado.' };
  const { data: old } = await supabase.from('eps').select('cover_key').eq('id', epId).maybeSingle();
  const { data, error } = await supabase.from('eps').update({ cover_key: null }).eq('id', epId).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: 'Você não tem permissão para alterar este EP.' };
  if (old?.cover_key && r2Ready()) await deleteObjects([old.cover_key]);
  refresh(epId);
  return { ok: true };
}

// ---------- Faixas ----------

export async function addTrack(epId, title) {
  const { supabase } = await requireProfile();
  const name = txt(title, 120);
  if (!UUID.test(String(epId))) return { error: 'EP não encontrado.' };
  if (!name) return { error: 'Dê um nome à faixa.' };
  const { data, error } = await supabase.from('tracks').insert({ ep_id: epId, title: name }).select('id').single();
  if (error) return { error: dbError(error) };
  if (UUID.test(String(epId))) await tellEp(supabase, profile, epId, { cat: 'faixas', title: 'Comentário novo', body: (who, ep) => `${who} comentou em ${ep}: ${text.slice(0, 80)}` });
  refresh(epId);
  return { ok: true, id: data.id };
}

export async function renameTrack(epId, trackId, title) {
  const { supabase } = await requireProfile();
  const name = txt(title, 120);
  if (!UUID.test(String(trackId)) || !name) return { error: 'Nome inválido.' };
  const { data, error } = await supabase.from('tracks').update({ title: name }).eq('id', trackId).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: 'Você não tem permissão para alterar esta faixa.' };
  refresh(epId);
  return { ok: true };
}

export async function reorderTracks(epId, orderedIds) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(epId)) || !Array.isArray(orderedIds) || orderedIds.length > 100 || !orderedIds.every((i) => UUID.test(String(i)))) {
    return { error: 'Ordem inválida.' };
  }
  const results = await Promise.all(orderedIds.map((id, i) => supabase.from('tracks').update({ position: i }).eq('id', id).eq('ep_id', epId)));
  const failed = results.find((r) => r.error);
  if (failed) return { error: dbError(failed.error) };
  refresh(epId);
  return { ok: true };
}

export async function deleteTrack(epId, trackId) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(trackId))) return { error: 'Faixa não encontrada.' };
  const { data: vers } = await supabase.from('track_versions').select('storage_key').eq('track_id', trackId);
  const { data, error } = await supabase.from('tracks').delete().eq('id', trackId).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: 'Você não tem permissão para excluir esta faixa.' };
  if (r2Ready()) await deleteObjects((vers || []).map((v) => v.storage_key));
  refresh(epId);
  return { ok: true };
}

// ---------- Versões (áudio) ----------

// 1) O navegador pede um link para enviar o arquivo direto ao R2
export async function startUpload(trackId, fileName, size) {
  const { supabase } = await requireProfile();
  if (!r2Ready()) return { error: 'O armazenamento de áudio ainda não foi configurado (faltam as chaves do R2 na Vercel).' };
  if (!UUID.test(String(trackId))) return { error: 'Faixa não encontrada.' };
  const name = txt(fileName, 200);
  const bytes = Number(size);
  if (!AUDIO_EXT.includes(ext(name))) return { error: `Envie um arquivo de áudio (${AUDIO_EXT.join(', ')}).` };
  if (!Number.isFinite(bytes) || bytes <= 0) return { error: 'Arquivo vazio.' };
  if (bytes > MAX_BYTES) return { error: 'O arquivo passa de 600 MB. Envie um arquivo menor.' };

  const { data: track } = await supabase.from('tracks').select('id, ep_id').eq('id', trackId).maybeSingle();
  if (!track) return { error: 'Você não tem acesso a esta faixa.' };

  const safe = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-80) || 'audio';
  const key = `eps/${track.ep_id}/${track.id}/${crypto.randomUUID()}-${safe}`;
  return { ok: true, key, url: signedPutUrl(key) };
}

// 2) Depois do envio, registra a versão no banco (confere se o arquivo chegou)
// Avisa o outro lado: se a equipe mexeu, o artista; se o artista mexeu, a equipe
async function tellEp(supabase, profile, epId, { cat, title, body }) {
  const { data: ep } = await supabase.from('eps').select('artist_id, title').eq('id', epId).maybeSingle();
  if (!ep) return;
  const who = profile.stage_name || profile.name || 'Alguém';
  const text = body(who, ep.title);
  const url = `/eps/${epId}`;
  after(async () => {
    const to = isTeam(profile) ? ep.artist_id : await teamIds();
    await notify({ to, except: profile.id, cat, title, body: text, url });
  });
}

export async function registerVersion({ trackId, key, fileName, size, mime, duration, label, notes }) {
  const { supabase, profile } = await requireProfile();
  if (!UUID.test(String(trackId))) return { error: 'Faixa não encontrada.' };
  const { data: track } = await supabase.from('tracks').select('id, ep_id').eq('id', trackId).maybeSingle();
  if (!track) return { error: 'Você não tem acesso a esta faixa.' };
  const prefix = `eps/${track.ep_id}/${track.id}/`;
  if (typeof key !== 'string' || !key.startsWith(prefix) || key.length > 400) return { error: 'Arquivo inválido.' };

  const head = await headObject(key);
  if (!head.ok) return { error: 'O arquivo não chegou ao armazenamento. Tente enviar de novo.' };

  const dur = Number(duration);
  const { data, error } = await supabase
    .from('track_versions')
    .insert({
      track_id: track.id,
      storage_key: key,
      file_name: txt(fileName, 200),
      mime: txt(mime, 100),
      size_bytes: head.size,
      duration_sec: Number.isFinite(dur) && dur > 0 && dur < 100000 ? Math.round(dur * 100) / 100 : null,
      label: txt(label, 60),
      notes: txt(notes, 300),
    })
    .select('id')
    .single();
  if (error) {
    await deleteObjects([key]);
    return { error: dbError(error) };
  }
  await tellEp(supabase, profile, track.ep_id, { cat: 'faixas', title: 'Versão nova enviada', body: (who, ep) => `${who} enviou uma versão nova em ${ep}.` });
  refresh(track.ep_id);
  return { ok: true, id: data.id };
}

export async function setCurrentVersion(epId, trackId, versionId) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(trackId)) || !UUID.test(String(versionId))) return { error: 'Versão inválida.' };
  const { data, error } = await supabase.from('tracks').update({ current_version_id: versionId }).eq('id', trackId).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: 'Você não tem permissão para alterar esta faixa.' };
  refresh(epId);
  return { ok: true };
}

export async function deleteVersion(epId, versionId) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(versionId))) return { error: 'Versão não encontrada.' };
  const { data: v } = await supabase.from('track_versions').select('id, track_id, storage_key').eq('id', versionId).maybeSingle();
  if (!v) return { error: 'Versão não encontrada.' };
  const { error } = await supabase.from('track_versions').delete().eq('id', versionId);
  if (error) return { error: dbError(error) };
  if (r2Ready()) await deleteObjects([v.storage_key]);

  // se era a versão atual, a mais nova que sobrou passa a ser a atual
  const { data: track } = await supabase.from('tracks').select('current_version_id').eq('id', v.track_id).maybeSingle();
  if (track && !track.current_version_id) {
    const { data: last } = await supabase.from('track_versions').select('id').eq('track_id', v.track_id).order('number', { ascending: false }).limit(1);
    if (last?.length) await supabase.from('tracks').update({ current_version_id: last[0].id }).eq('id', v.track_id);
  }
  refresh(epId);
  return { ok: true };
}

// Link para tocar (ou baixar) uma versão. Para tocar, usa a prévia MP3 quando existe (mais leve).
export async function getPlayUrl(versionId, download = false) {
  const { supabase } = await requireProfile();
  if (!r2Ready()) return { error: 'O armazenamento de áudio ainda não foi configurado.' };
  if (!UUID.test(String(versionId))) return { error: 'Versão não encontrada.' };
  let { data: v, error } = await supabase
    .from('track_versions')
    .select('storage_key, file_name, number, track_id, preview_size')
    .eq('id', versionId)
    .maybeSingle();
  if (error) {
    // migração 0014 ainda não rodou
    ({ data: v } = await supabase.from('track_versions').select('storage_key, file_name, number, track_id').eq('id', versionId).maybeSingle());
  }
  if (!v) return { error: 'Você não tem acesso a esta versão.' };
  if (!download && v.preview_size > 0) return { ok: true, url: signedGetUrl(previewKey(v.storage_key)), preview: true };
  const { data: tr } = await supabase.from('tracks').select('title').eq('id', v.track_id).maybeSingle();
  const base = `${tr?.title || 'faixa'} v${v.number}`.replace(/[^\w\- ]+/g, '').trim() || 'faixa';
  const e = ext(v.file_name) || 'wav';
  return { ok: true, url: signedGetUrl(v.storage_key, { download: download ? `${base}.${e}` : '' }) };
}

// Prévia MP3: 1) link para enviar  2) confirma que chegou e guarda o tamanho
export async function startPreviewUpload(versionId) {
  const { supabase } = await requireProfile();
  if (!r2Ready() || !UUID.test(String(versionId))) return { error: 'Versão inválida.' };
  const { data: v } = await supabase.from('track_versions').select('storage_key').eq('id', versionId).maybeSingle();
  if (!v) return { error: 'Você não tem acesso a esta versão.' };
  return { ok: true, url: signedPutUrl(previewKey(v.storage_key)) };
}

export async function registerPreview(versionId) {
  const { supabase } = await requireProfile();
  if (!r2Ready() || !UUID.test(String(versionId))) return { error: 'Versão inválida.' };
  const { data: v } = await supabase.from('track_versions').select('storage_key, ep_id').eq('id', versionId).maybeSingle();
  if (!v) return { error: 'Você não tem acesso a esta versão.' };
  const head = await headObject(previewKey(v.storage_key));
  if (!head.ok || head.size <= 0) return { error: 'A prévia não chegou ao armazenamento.' };
  const { error } = await supabase.from('track_versions').update({ preview_size: head.size }).eq('id', versionId);
  if (error) return { error: /preview_size/.test(error.message || '') ? 'Falta rodar a migração 0014 no Supabase (veja o README).' : dbError(error) };
  refresh(v.ep_id);
  return { ok: true, size: head.size };
}

// Forma de onda (picos) guardada ao lado do áudio, no R2
export async function getWaveform(versionId) {
  const { supabase } = await requireProfile();
  if (!r2Ready() || !UUID.test(String(versionId))) return { peaks: null };
  const { data: v } = await supabase.from('track_versions').select('storage_key').eq('id', versionId).maybeSingle();
  if (!v) return { peaks: null };
  const peaks = await getJson(peaksKey(v.storage_key));
  return { peaks: Array.isArray(peaks) ? peaks : null };
}

export async function saveWaveform(versionId, peaks) {
  const { supabase } = await requireProfile();
  if (!r2Ready() || !UUID.test(String(versionId))) return { error: 'Versão inválida.' };
  if (!Array.isArray(peaks) || peaks.length < 50 || peaks.length > 600) return { error: 'Forma de onda inválida.' };
  const clean = peaks.map((n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0))));
  const { data: v } = await supabase.from('track_versions').select('storage_key').eq('id', versionId).maybeSingle();
  if (!v) return { error: 'Você não tem acesso a esta versão.' };
  const ok = await putJson(peaksKey(v.storage_key), clean);
  return ok ? { ok: true } : { error: 'Não consegui guardar a forma de onda.' };
}

// ---------- Comentários ----------

export async function addComment(epId, versionId, timeSec, body) {
  const { supabase, profile } = await requireProfile();
  const text = txt(body, 500);
  if (!UUID.test(String(versionId))) return { error: 'Versão não encontrada.' };
  if (!text) return { error: 'Escreva o comentário.' };
  const t = timeSec === null || timeSec === undefined ? null : Number(timeSec);
  if (t !== null && (!Number.isFinite(t) || t < 0 || t > 100000)) return { error: 'Tempo inválido.' };
  const { data, error } = await supabase
    .from('track_comments')
    .insert({ version_id: versionId, time_sec: t === null ? null : Math.round(t * 100) / 100, body: text })
    .select('id')
    .single();
  if (error) return { error: dbError(error) };
  if (UUID.test(String(epId))) await tellEp(supabase, profile, epId, { cat: 'faixas', title: 'Comentário novo', body: (who, ep) => `${who} comentou em ${ep}: ${text.slice(0, 80)}` });
  refresh(epId);
  return { ok: true, id: data.id };
}

export async function setCommentDone(epId, commentId, done) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(commentId))) return { error: 'Comentário não encontrado.' };
  const { error } = await supabase.from('track_comments').update({ done: Boolean(done) }).eq('id', commentId);
  if (error) return { error: dbError(error) };
  refresh(epId);
  return { ok: true };
}

export async function deleteComment(epId, commentId) {
  const { supabase } = await requireProfile();
  if (!UUID.test(String(commentId))) return { error: 'Comentário não encontrado.' };
  const { data, error } = await supabase.from('track_comments').delete().eq('id', commentId).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: 'Você só pode apagar os seus comentários.' };
  refresh(epId);
  return { ok: true };
}
