'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { notify } from '@/lib/push';
import { redirect } from 'next/navigation';
import { requireProfile } from '@/lib/auth';
import { dbError } from '@/lib/messages';
import { DEFAULT_TASKS, STAGE_LABEL } from '@/lib/projects';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, max) => String(v || '').trim().slice(0, max);
const bad = (id) => !UUID.test(String(id));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MISSING = { error: 'Falta rodar a migração 0013 no Supabase (veja o README).' };
const missing = (e) => ['42P01', 'PGRST205'].includes(e?.code) || /projects|project_tasks/i.test(e?.message || '');
const fail = (e) => (missing(e) ? MISSING : { error: dbError(e) });
const team = () => requireProfile(['admin', 'staff']);

function refresh(id) {
  revalidatePath('/projetos');
  if (id) revalidatePath(`/projetos/${id}`);
}

export async function createProject(_prev, formData) {
  const { supabase } = await team();
  const artist = String(formData.get('artist') || '');
  const ep = String(formData.get('ep') || '');
  const owner = String(formData.get('owner') || '');
  const title = txt(formData.get('title'), 120);
  const due = txt(formData.get('due_date'), 10);
  if (bad(artist)) return { error: 'Escolha o artista.' };
  if (!title) return { error: 'Dê um nome ao projeto.' };
  if (ep && bad(ep)) return { error: 'EP inválido.' };
  if (owner && bad(owner)) return { error: 'Responsável inválido.' };
  if (due && !DAY.test(due)) return { error: 'Prazo inválido.' };
  const { data, error } = await supabase
    .from('projects')
    .insert({ artist_id: artist, ep_id: ep || null, owner_id: owner || null, title, due_date: due || null, notes: txt(formData.get('notes'), 1000) })
    .select('id')
    .single();
  if (error) return fail(error);
  if (formData.get('defaults') === 'on') {
    await supabase.from('project_tasks').insert(DEFAULT_TASKS.map((t) => ({ project_id: data.id, title: t })));
  }
  refresh();
  redirect(`/projetos/${data.id}`);
}

export async function saveProject(_prev, formData) {
  const { supabase } = await team();
  const id = String(formData.get('id') || '');
  const title = txt(formData.get('title'), 120);
  const due = txt(formData.get('due_date'), 10);
  const ep = String(formData.get('ep') || '');
  const owner = String(formData.get('owner') || '');
  if (bad(id)) return { error: 'Projeto não encontrado.' };
  if (!title) return { error: 'Dê um nome ao projeto.' };
  if (due && !DAY.test(due)) return { error: 'Prazo inválido.' };
  if ((ep && bad(ep)) || (owner && bad(owner))) return { error: 'Dados inválidos.' };
  const { error } = await supabase
    .from('projects')
    .update({ title, due_date: due || null, ep_id: ep || null, owner_id: owner || null, notes: txt(formData.get('notes'), 1000) })
    .eq('id', id);
  if (error) return fail(error);
  refresh(id);
  return { ok: true, at: Date.now() };
}

export async function setStage(id, stage) {
  const { supabase } = await team();
  if (bad(id) || !STAGE_LABEL[stage]) return { error: 'Etapa inválida.' };
  const { data, error } = await supabase.from('projects').update({ stage }).eq('id', id).select('artist_id, title');
  if (error) return fail(error);
  if (data?.[0]) after(() => notify({ to: data[0].artist_id, cat: 'projetos', title: 'Projeto avançou', body: `${data[0].title}: agora em ${STAGE_LABEL[stage]}.`, url: `/projetos/${id}` }));
  refresh(id);
  return { ok: true };
}

export async function deleteProject(id) {
  const { supabase } = await team();
  if (bad(id)) return { error: 'Projeto não encontrado.' };
  const { error } = await supabase.from('projects').delete().eq('id', id);
  if (error) return fail(error);
  refresh();
  redirect('/projetos');
}

export async function addTask(projectId, title, due) {
  const { supabase } = await team();
  if (bad(projectId)) return { error: 'Projeto não encontrado.' };
  const t = txt(title, 140);
  if (!t) return { error: 'Escreva a tarefa.' };
  if (due && !DAY.test(due)) return { error: 'Prazo inválido.' };
  const { error } = await supabase.from('project_tasks').insert({ project_id: projectId, title: t, due_date: due || null });
  if (error) return fail(error);
  refresh(projectId);
  return { ok: true };
}

export async function toggleTask(projectId, taskId, done) {
  const { supabase } = await team();
  if (bad(taskId)) return { error: 'Tarefa não encontrada.' };
  const { error } = await supabase.from('project_tasks').update({ done: Boolean(done) }).eq('id', taskId);
  if (error) return fail(error);
  refresh(projectId);
  return { ok: true };
}

export async function deleteTask(projectId, taskId) {
  const { supabase } = await team();
  if (bad(taskId)) return { error: 'Tarefa não encontrada.' };
  const { error } = await supabase.from('project_tasks').delete().eq('id', taskId);
  if (error) return fail(error);
  refresh(projectId);
  return { ok: true };
}
