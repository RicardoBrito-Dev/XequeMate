import Link from 'next/link';
import PageTop from '@/components/page-top';
import Avatar from '@/components/avatar';
import InviteModal from './invite-modal';
import { requireProfile, ROLE_LABEL } from '@/lib/auth';
import Icon from '@/components/icon';
import { todaySP } from '@/lib/dates';
import { updateAccess } from '@/lib/actions/pessoas';

export const metadata = { title: 'Pessoas' };

export default async function PessoasPage({ searchParams }) {
  const { supabase, profile } = await requireProfile(['admin', 'staff']);
  const admin = profile.role === 'admin';
  const sp = await searchParams;
  const tab = sp?.aba === 'equipe' ? 'equipe' : 'artistas';
  const today = todaySP();

  const [{ data }, bk, ep] = await Promise.all([
    supabase.from('profiles').select('*').order('created_at'),
    supabase.from('bookings').select('artist_id, duration').eq('status', 'confirmado').lte('date', today),
    supabase.from('eps').select('artist_id'),
  ]);
  const people = data || [];
  const team = people.filter((p) => p.role !== 'artist');
  const artists = people.filter((p) => p.role === 'artist');
  const stats = new Map();
  for (const b of bk.data || []) {
    const x = stats.get(b.artist_id) || { n: 0, h: 0, p: 0 };
    x.n += 1;
    x.h += b.duration;
    stats.set(b.artist_id, x);
  }
  for (const e of ep.data || []) {
    const x = stats.get(e.artist_id) || { n: 0, h: 0, p: 0 };
    x.p += 1;
    stats.set(e.artist_id, x);
  }
  const nActive = artists.filter((a) => a.active).length;

  return (
    <>
      <PageTop title={tab === 'equipe' ? 'Equipe' : 'Artistas'} subtitle={tab === 'equipe' ? `${team.filter((t) => t.active).length} pessoas na equipe` : `${nActive} ${nActive === 1 ? 'artista' : 'artistas'} com perfil no estúdio`}>
        {admin ? (
          <InviteModal>
            <Icon name="plus" size={16} />
            Adicionar pessoa
          </InviteModal>
        ) : null}
      </PageTop>

      <nav className="seg ptabs" aria-label="Pessoas">
        <Link href="/pessoas" className={tab === 'artistas' ? 'on' : ''}>
          Artistas
        </Link>
        <Link href="/pessoas?aba=equipe" className={tab === 'equipe' ? 'on' : ''}>
          Equipe do estúdio
        </Link>
      </nav>

      {tab === 'artistas' ? (
        <section className="stack">
          {artists.length ? (
            <div className="artist-grid">
              {artists.map((a) => {
                const st = stats.get(a.id) || { n: 0, h: 0, p: 0 };
                return (
                  <Link key={a.id} href={`/pessoas/${a.id}`} className={`acard ${a.active ? '' : 'off'}`} style={{ '--c': a.color }}>
                    <div className="bn" />
                    <Avatar p={a} />
                    <div className="bd">
                      <h3>{a.stage_name || a.name}</h3>
                      <span className="muted small">
                        {a.name}
                        {a.city ? ` · ${a.city}` : ''}
                      </span>
                      {a.genres?.length ? (
                        <div className="chips">
                          {a.genres.map((g) => (
                            <span key={g} className="chip">
                              {g}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {!a.active ? <span className="pill bad">Desativado</span> : null}
                    </div>
                    <div className="astats">
                      <span>
                        <b>{st.n}</b> {st.n === 1 ? 'sessão' : 'sessões'}
                      </span>
                      <span>
                        <b>{st.h}h</b> estúdio
                      </span>
                      <span>
                        <b>{st.p}</b> {st.p === 1 ? 'projeto' : 'projetos'}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="card">
              <p className="empty">Nenhum artista ainda. {admin ? 'Use “Adicionar pessoa” para convidar o primeiro.' : ''}</p>
            </div>
          )}
        </section>
      ) : (
      <section className="stack">
        <div className="card">
          <div className="list">
            {(admin ? people : team).map((p) => (
              <div key={p.id} className={`row wrap ${p.active ? '' : 'off'}`}>
                <Avatar p={p} size="sm" />
                <div className="grow">
                  <b>{p.role === 'artist' ? p.stage_name || p.name : p.name}</b>
                  <span>
                    {p.role === 'artist' ? 'Artista' : p.title || ROLE_LABEL[p.role]}
                    {admin && p.email ? ` · ${p.email}` : ''}
                  </span>
                </div>
                {admin && p.id !== profile.id ? (
                  <form action={updateAccess} className="inline-form">
                    <input type="hidden" name="id" value={p.id} />
                    <select name="role" defaultValue={p.role} aria-label={`Tipo de acesso de ${p.name}`}>
                      <option value="artist">Artista</option>
                      <option value="staff">Equipe</option>
                      <option value="admin">Admin</option>
                    </select>
                    <select name="active" defaultValue={String(p.active)} aria-label={`Situação de ${p.name}`}>
                      <option value="true">Ativo</option>
                      <option value="false">Desativado</option>
                    </select>
                    <button className="btn sm">Salvar</button>
                  </form>
                ) : (
                  <span className="pill info">{p.id === profile.id ? 'Você' : ROLE_LABEL[p.role]}</span>
                )}
              </div>
            ))}
          </div>
        </div>
        {admin ? <p className="hint">Desativar bloqueia o acesso na hora, sem apagar o histórico da pessoa.</p> : null}
      </section>
      )}
    </>
  );
}
