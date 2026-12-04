import Link from 'next/link';
import PageTop from '@/components/page-top';
import Icon from '@/components/icon';
import { requireProfile, isTeam } from '@/lib/auth';
import { STAGES } from '@/lib/projects';
import { todaySP, fmtDay } from '@/lib/dates';
import { NewProject, Mover } from './controls';

export const metadata = { title: 'Projetos' };

const nameOf = (p) => p?.stage_name || p?.name || '—';

export default async function ProjetosPage({ searchParams }) {
  const { supabase, profile } = await requireProfile();
  const team = isTeam(profile);
  const sp = await searchParams;
  const today = todaySP();

  const res = await supabase
    .from('projects')
    .select('id, title, stage, due_date, ep_id, artist_id, artist:profiles!projects_artist_id_fkey(id, name, stage_name, color), owner:profiles!projects_owner_id_fkey(id, name, stage_name)')
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false });

  if (res.error) {
    return (
      <>
        <PageTop title="Projetos" subtitle="Etapas e prazos de cada trabalho" />
        <div className="note warn">
          {team ? (
            <>
              Falta uma etapa no Supabase: rode o arquivo <code>0013_projetos.sql</code> (pasta <code>supabase/migrations</code>) no SQL Editor e recarregue.
            </>
          ) : (
            'Os projetos ainda não foram ativados pelo estúdio.'
          )}
        </div>
      </>
    );
  }

  const taskRes = await supabase.from('project_tasks').select('project_id, done');
  const prog = new Map();
  for (const t of taskRes.data || []) {
    const x = prog.get(t.project_id) || { n: 0, d: 0 };
    x.n += 1;
    if (t.done) x.d += 1;
    prog.set(t.project_id, x);
  }

  let all = res.data || [];
  const artists = [...new Map(all.map((p) => [p.artist_id, p.artist])).entries()].map(([id, a]) => ({ id, label: nameOf(a) })).sort((a, b) => a.label.localeCompare(b.label));
  const filter = team && sp?.a && artists.some((a) => a.id === sp.a) ? sp.a : '';
  if (filter) all = all.filter((p) => p.artist_id === filter);

  let lists = { artists: [], eps: [], staff: [] };
  if (team) {
    const [a, e, s] = await Promise.all([
      supabase.from('profiles').select('id, name, stage_name').eq('role', 'artist').eq('active', true).order('stage_name'),
      supabase.from('eps').select('id, title, artist_id').order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, name, stage_name').in('role', ['admin', 'staff']).eq('active', true).order('name'),
    ]);
    lists = { artists: a.data || [], eps: e.data || [], staff: s.data || [] };
  }

  const open = all.filter((p) => p.stage !== 'concluido').length;
  const late = all.filter((p) => p.stage !== 'concluido' && p.due_date && p.due_date < today).length;

  return (
    <>
      <PageTop title="Projetos" subtitle={`${open} em andamento${late ? ` · ${late} atrasado${late > 1 ? 's' : ''}` : ''}`}>
        {team ? (
          <NewProject artists={lists.artists} eps={lists.eps} staff={lists.staff} me={profile.id}>
            <Icon name="plus" size={16} />
            Novo projeto
          </NewProject>
        ) : null}
      </PageTop>

      {team && artists.length > 1 ? (
        <nav className="seg ptabs pfilter" aria-label="Filtrar por artista">
          <Link href="/projetos" className={!filter ? 'on' : ''}>
            Todos
          </Link>
          {artists.map((a) => (
            <Link key={a.id} href={`/projetos?a=${a.id}`} className={filter === a.id ? 'on' : ''}>
              {a.label}
            </Link>
          ))}
        </nav>
      ) : null}

      {all.length ? (
        <div className="board">
          {STAGES.map(([key, label]) => {
            const col = all.filter((p) => p.stage === key);
            return (
              <section key={key} className={`pcol ${col.length ? '' : 'empty-col'}`} aria-label={label}>
                <header>
                  <b>{label}</b>
                  <span className="mono muted">{col.length}</span>
                </header>
                {col.map((p) => {
                  const g = prog.get(p.id);
                  const isLate = p.stage !== 'concluido' && p.due_date && p.due_date < today;
                  return (
                    <article key={p.id} className="pcard" style={{ '--c': p.artist?.color }}>
                      <Link href={`/projetos/${p.id}`} className="pc-main">
                        <b>{p.title}</b>
                        <span className="pc-art">
                          <span className="dot" style={{ background: p.artist?.color || 'var(--accent)' }} />
                          {nameOf(p.artist)}
                        </span>
                        {g ? (
                          <span className="pc-prog">
                            <span className="prog">
                              <i style={{ width: `${(g.d / g.n) * 100}%` }} />
                            </span>
                            <span className="mono muted small">
                              {g.d}/{g.n}
                            </span>
                          </span>
                        ) : null}
                        <span className="pc-foot">
                          {p.due_date ? <span className={`pill ${isLate ? 'bad' : ''}`}>{isLate ? 'Atrasado · ' : ''}{fmtDay(p.due_date)}</span> : <span className="muted small">sem prazo</span>}
                          {p.owner ? <span className="muted small">{nameOf(p.owner)}</span> : null}
                        </span>
                      </Link>
                      {team ? <Mover id={p.id} stage={p.stage} /> : null}
                    </article>
                  );
                })}
              </section>
            );
          })}
        </div>
      ) : (
        <section className="card">
          <p className="empty">{team ? 'Nenhum projeto ainda. Use “Novo projeto” para acompanhar etapas e prazos de um trabalho.' : 'Quando o estúdio abrir um projeto para você, ele aparece aqui com as etapas e os prazos.'}</p>
        </section>
      )}
    </>
  );
}
