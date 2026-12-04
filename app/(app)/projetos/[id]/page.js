import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageTop from '@/components/page-top';
import { requireProfile, isTeam } from '@/lib/auth';
import { STAGE_LABEL } from '@/lib/projects';
import { fmtDay, todaySP } from '@/lib/dates';
import { Detail } from './detail';

export const metadata = { title: 'Projeto' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nameOf = (p) => p?.stage_name || p?.name || '';

export default async function ProjetoPage({ params }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile } = await requireProfile();
  const team = isTeam(profile);

  const { data: p } = await supabase
    .from('projects')
    .select('*, artist:profiles!projects_artist_id_fkey(id, name, stage_name, color), owner:profiles!projects_owner_id_fkey(id, name, stage_name), ep:eps(id, title)')
    .eq('id', id)
    .maybeSingle();
  if (!p) notFound();

  const [{ data: tasks }, staff, eps] = await Promise.all([
    supabase.from('project_tasks').select('id, title, done, due_date').eq('project_id', id).order('created_at'),
    team ? supabase.from('profiles').select('id, name, stage_name').in('role', ['admin', 'staff']).eq('active', true).order('name') : { data: [] },
    team ? supabase.from('eps').select('id, title').eq('artist_id', p.artist_id).order('created_at', { ascending: false }) : { data: [] },
  ]);
  const today = todaySP();
  const late = p.stage !== 'concluido' && p.due_date && p.due_date < today;

  return (
    <>
      <Link href="/projetos" className="linkbtn back">
        ← Todos os projetos
      </Link>
      <PageTop title={p.title} subtitle={`${nameOf(p.artist)}${p.owner ? ` · responsável ${nameOf(p.owner)}` : ''}`}>
        <span className={`pill ${p.stage === 'concluido' ? 'ok' : ''}`}>{STAGE_LABEL[p.stage]}</span>
        {p.due_date ? <span className={`pill ${late ? 'bad' : ''}`}>{late ? 'Atrasado · ' : 'Prazo '}{fmtDay(p.due_date)}</span> : null}
      </PageTop>
      {p.ep ? (
        <p className="muted small">
          Ligado ao EP <Link href={`/eps/${p.ep.id}`}>{p.ep.title}</Link>
        </p>
      ) : null}
      <Detail p={p} tasks={tasks || []} team={team} staff={staff.data || []} eps={eps.data || []} today={today} />
    </>
  );
}
