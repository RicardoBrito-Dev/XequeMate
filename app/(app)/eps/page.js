import Link from 'next/link';
import PageTop from '@/components/page-top';
import Avatar from '@/components/avatar';
import { requireProfile, isTeam } from '@/lib/auth';
import { fmtDay } from '@/lib/dates';
import { r2Ready, signedGetUrl } from '@/lib/r2';
import NewEp from './new-ep';

export const metadata = { title: 'EPs' };

const STATUS_PILL = { 'em produção': 'info', mixagem: 'warn', masterização: 'warn', pronto: 'ok', lançado: 'ok' };

export default async function EpsPage() {
  const { supabase, profile } = await requireProfile();
  const team = isTeam(profile);

  const [epsRes, artistsRes] = await Promise.all([
    supabase
      .from('eps')
      .select('id, title, kind, status, release_date, cover_key, artist:profiles!eps_artist_id_fkey(id, name, stage_name, color, avatar_url), tracks(id)')
      .order('created_at', { ascending: false }),
    team ? supabase.from('profiles').select('id, name, stage_name, role').eq('active', true).order('stage_name') : Promise.resolve({ data: [] }),
  ]);

  // Tabelas ainda não criadas no Supabase (falta rodar o SQL da etapa 3)
  if (epsRes.error && ['42P01', '42703', 'PGRST205', 'PGRST200'].includes(epsRes.error.code)) {
    return (
      <>
        <PageTop title="EPs" subtitle="Seus lançamentos, faixas e versões." />
        <div className="note warn">
          Falta uma etapa no Supabase: abra o <b>SQL Editor</b>, cole os arquivos <code>0003_eps.sql</code>, <code>0004_donos_podem_ser_equipe.sql</code> e <code>0005_capa_do_ep.sql</code> (pasta <code>supabase/migrations</code>, um de cada vez, só os que faltam) e clique em <b>Run</b>. Depois é só recarregar esta página.
        </div>
      </>
    );
  }

  const eps = epsRes.data || [];
  const listError = artistsRes.error ? `${artistsRes.error.code || ''} ${artistsRes.error.message || ''}`.trim() : '';
  const artists = artistsRes.data || [];

  return (
    <>
      <PageTop title="EPs" subtitle={team ? 'Lançamentos dos artistas: faixas, versões e comentários.' : 'Seus lançamentos: faixas, versões e comentários.'}>
        <NewEp team={team} artists={artists} />
      </PageTop>

      {listError ? <p className="err">Não consegui carregar a lista de pessoas: {listError}</p> : null}

      {eps.length ? (
        <div className="ep-cards">
          {eps.map((e) => (
            <Link key={e.id} href={`/eps/${e.id}`} className="card ep-card" prefetch>
              <div className="ep-cover" style={{ '--c': e.artist?.color || '#1f5c43' }} aria-hidden="true">
                {e.cover_key && r2Ready() ? <img src={signedGetUrl(e.cover_key, { stable: true })} alt="" loading="lazy" decoding="async" /> : <span>{e.title.slice(0, 1).toUpperCase()}</span>}
              </div>
              <div className="ep-info">
                <div className="ep-kind">
                  {e.kind} · {e.tracks?.length || 0} faixa{(e.tracks?.length || 0) === 1 ? '' : 's'}
                </div>
                <h2>{e.title}</h2>
                {team ? (
                  <div className="ep-by">
                    <Avatar p={e.artist} size="sm" />
                    <span>{e.artist?.stage_name || e.artist?.name}</span>
                  </div>
                ) : null}
                <div className="ep-foot">
                  <span className={`pill ${STATUS_PILL[e.status] || 'info'}`}>{e.status}</span>
                  {e.release_date ? <span className="muted small">Lança {fmtDay(e.release_date)}</span> : null}
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card">
          <p className="empty">Nenhum lançamento ainda. Clique em “Novo EP” para começar a montar o primeiro.</p>
        </div>
      )}
    </>
  );
}
