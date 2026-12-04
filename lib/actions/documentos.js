'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { notify, teamIds } from '@/lib/push';
import { requireProfile } from '@/lib/auth';
import { dbError } from '@/lib/messages';
import { renderDoc } from '@/lib/docs';
import { MESF, parseDay, todaySP } from '@/lib/dates';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, max) => String(v || '').trim().slice(0, max);
const bad = (id) => !UUID.test(String(id));
const missing = (e) => ['42P01', '42703', '42883', 'PGRST202', 'PGRST205'].includes(e?.code) || /documents|doc_templates|schema cache/i.test(e?.message || '');
const MISSING = { error: 'Falta rodar a migração 0011 no Supabase (veja o README).' };
const fail = (e) => (missing(e) ? MISSING : { error: dbError(e) });

function refresh(id) {
  revalidatePath('/documentos');
  if (id) revalidatePath(`/documentos/${id}`);
  revalidatePath('/painel');
}

/* ---------- modelos ---------- */
export async function saveTemplate(_prev, formData) {
  const { supabase } = await requireProfile(['admin']);
  const id = String(formData.get('id') || '');
  const name = txt(formData.get('name'), 80);
  const body = String(formData.get('body') || '').slice(0, 30000);
  if (!name) return { error: 'Dê um nome ao modelo.' };
  if (!body.trim()) return { error: 'Escreva o texto do modelo.' };
  if (id && bad(id)) return { error: 'Modelo não encontrado.' };
  const row = { name, body, active: formData.get('active') !== 'false' };
  const { error } = id ? await supabase.from('doc_templates').update(row).eq('id', id) : await supabase.from('doc_templates').insert({ ...row, sort: 99 });
  if (error) return error.code === '23505' ? { error: 'Já existe um modelo com esse nome.' } : fail(error);
  refresh();
  return { ok: true, at: Date.now() };
}

export async function deleteTemplate(id) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(id)) return { error: 'Modelo não encontrado.' };
  const { error } = await supabase.from('doc_templates').delete().eq('id', id);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

/* ---------- documentos (admin) ---------- */
export async function createDocument(_prev, formData) {
  const { supabase } = await requireProfile(['admin']);
  const tpl = String(formData.get('template') || '');
  const artist = String(formData.get('artist') || '');
  const ep = String(formData.get('ep') || '');
  if (bad(tpl)) return { error: 'Escolha um modelo.' };
  if (bad(artist)) return { error: 'Escolha o artista.' };
  if (ep && bad(ep)) return { error: 'EP inválido.' };

  const [t, a, e, cfg] = await Promise.all([
    supabase.from('doc_templates').select('*').eq('id', tpl).maybeSingle(),
    supabase.from('profiles').select('id, name, stage_name, email, role').eq('id', artist).maybeSingle(),
    ep ? supabase.from('eps').select('id, title, artist_id').eq('id', ep).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('settings').select('studio_name, pix_city').eq('id', true).maybeSingle(),
  ]);
  if (t.error) return fail(t.error);
  if (!t.data) return { error: 'Modelo não encontrado.' };
  if (!a.data || a.data.role !== 'artist') return { error: 'Escolha um artista.' };
  if (ep && (!e.data || e.data.artist_id !== artist)) return { error: 'Esse EP não é desse artista.' };

  const today = todaySP();
  const d = parseDay(today);
  const city = txt(cfg.data?.pix_city, 40);
  const valor = txt(formData.get('valor'), 80);
  const vars = {
    estudio: cfg.data?.studio_name || 'Xeque Mate Studio',
    nome: a.data.name || a.data.stage_name,
    artista: a.data.stage_name || a.data.name,
    email: a.data.email || '',
    valor: valor || 'a combinar entre as partes',
    projeto_frase: e.data ? ` do projeto "${e.data.title}"` : '',
    projeto_titulo: e.data ? ` — ${e.data.title}` : '',
    observacoes: txt(formData.get('observacoes'), 1500) || 'Sem observações adicionais.',
    cidade_data: `${city ? `${city}, ` : ''}${d.getUTCDate()} de ${MESF[d.getUTCMonth()]} de ${d.getUTCFullYear()}.`,
  };
  const title = txt(formData.get('title'), 160) || `${t.data.name} · ${vars.artista}`;
  const { data, error } = await supabase
    .from('documents')
    .insert({ artist_id: artist, ep_id: e.data?.id || null, template_id: t.data.id, title, body: renderDoc(t.data.body, vars) })
    .select('id')
    .single();
  if (error) return fail(error);
  refresh();
  redirect(`/documentos/${data.id}`);
}

export async function saveDocument(_prev, formData) {
  const { supabase } = await requireProfile(['admin']);
  const id = String(formData.get('id') || '');
  const title = txt(formData.get('title'), 160);
  const body = String(formData.get('body') || '').slice(0, 60000);
  if (bad(id)) return { error: 'Documento não encontrado.' };
  if (!title) return { error: 'Dê um título ao documento.' };
  if (!body.trim()) return { error: 'O texto não pode ficar vazio.' };
  const { data, error } = await supabase.from('documents').update({ title, body }).eq('id', id).eq('status', 'rascunho').select('id');
  if (error) return fail(error);
  if (!data?.length) return { error: 'Só dá para editar enquanto é rascunho.' };
  refresh(id);
  return { ok: true, at: Date.now() };
}

async function setStatus(id, from, to) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(id)) return { error: 'Documento não encontrado.' };
  const { data, error } = await supabase.from('documents').update({ status: to }).eq('id', id).in('status', from).select('id, artist_id, title');
  if (error) return fail(error);
  if (!data?.length) return { error: 'Não foi possível mudar este documento.' };
  if (to === 'enviado') {
    const d = data[0];
    after(() => notify({ to: d.artist_id, cat: 'documentos', title: 'Documento para assinar', body: d.title, url: `/documentos/${d.id}` }));
  }
  refresh(id);
  return { ok: true };
}
export async function sendDocument(id) {
  return setStatus(id, ['rascunho'], 'enviado');
}
export async function cancelDocument(id) {
  return setStatus(id, ['rascunho', 'enviado'], 'cancelado');
}

export async function deleteDocument(id) {
  const { supabase } = await requireProfile(['admin']);
  if (bad(id)) return { error: 'Documento não encontrado.' };
  const { error } = await supabase.from('documents').delete().eq('id', id);
  if (error) return fail(error);
  refresh();
  redirect('/documentos');
}

/* ---------- artista ---------- */
async function tellAdmins(supabase, profile, id, title, verb) {
  const { data: d } = await supabase.from('documents').select('title').eq('id', id).maybeSingle();
  const who = profile.stage_name || profile.name || 'Um artista';
  after(async () => notify({ to: await teamIds({ onlyAdmin: true }), except: profile.id, cat: 'documentos', title, body: `${who} ${verb}: ${d?.title || 'documento'}`, url: `/documentos/${id}` }));
}

export async function signDocument(_prev, formData) {
  const { supabase, profile } = await requireProfile();
  const id = String(formData.get('id') || '');
  if (bad(id)) return { error: 'Documento não encontrado.' };
  if (formData.get('agree') !== 'on') return { error: 'Marque que leu e concorda com o documento.' };
  const h = await headers();
  const ip = (h.get('x-forwarded-for') || '').split(',')[0].trim() || h.get('x-real-ip') || '';
  const { error } = await supabase.rpc('sign_document', { p_doc: id, p_name: txt(formData.get('name'), 120), p_ip: ip });
  if (error) return fail(error);
  await tellAdmins(supabase, profile, id, 'Documento assinado', 'assinou');
  refresh(id);
  return { ok: true, at: Date.now() };
}

export async function declineDocument(_prev, formData) {
  const { supabase, profile } = await requireProfile();
  const id = String(formData.get('id') || '');
  if (bad(id)) return { error: 'Documento não encontrado.' };
  const { error } = await supabase.rpc('decline_document', { p_doc: id, p_reason: txt(formData.get('reason'), 500) });
  if (error) return fail(error);
  await tellAdmins(supabase, profile, id, 'Documento recusado', 'recusou');
  refresh(id);
  return { ok: true, at: Date.now() };
}
