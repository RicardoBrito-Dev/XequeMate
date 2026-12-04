import { createClient } from '@/lib/supabase/server';
import { getJson, peaksKey, previewKey, r2Ready, signedGetUrl } from '@/lib/r2';
import { fmtDay } from '@/lib/dates';
import PlayerProvider from '@/components/player-provider';
import Listener from './listener';

export const metadata = { title: 'Ouvir', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

function Unavailable() {
  return (
    <main className="pub">
      <div className="pub-card pub-empty">
        <span className="pub-king" aria-hidden="true">♚</span>
        <h1>Link indisponível</h1>
        <p>Este link foi pausado ou trocado. Peça um novo para quem enviou.</p>
      </div>
    </main>
  );
}

export default async function SharePage({ params }) {
  const { token } = await params;
  if (!/^[0-9a-f]{20,80}$/i.test(token)) return <Unavailable />;

  const supabase = await createClient();
  const { data: ep } = await supabase.rpc('share_view', { p_token: token });
  if (!ep || !r2Ready()) return <Unavailable />;

  const tracks = await Promise.all(
    (ep.tracks || []).map(async (t) => {
      const peaks = await getJson(peaksKey(t.key));
      const base = `${t.title} v${t.number}`.replace(/[^\w\- ]+/g, '').trim() || 'faixa';
      const e = (String(t.file_name).split('.').pop() || 'wav').toLowerCase();
      return {
        id: t.id,
        title: t.title,
        duration: t.duration,
        peaks: Array.isArray(peaks) ? peaks : null,
        url: signedGetUrl(t.preview > 0 ? previewKey(t.key) : t.key, { expires: 10800 }),
        download: ep.allow_download ? signedGetUrl(t.key, { expires: 10800, download: `${base}.${e}` }) : '',
      };
    })
  );
  const cover = ep.cover_key ? signedGetUrl(ep.cover_key, { stable: true }) : '';

  return (
    <PlayerProvider bare>
    <main className="pub">
      <div className="pub-card">
        <header className="pub-head">
          <div className="pub-cover" style={cover ? undefined : { background: 'linear-gradient(160deg, var(--brand), var(--bg))' }}>
            {cover ? <img src={cover} alt="" /> : <span>{ep.title}</span>}
          </div>
          <div>
            <div className="ep-kind">
              {ep.kind} · {ep.status}
              {ep.release_date ? ` · lançamento ${fmtDay(ep.release_date)}` : ''}
            </div>
            <h1>{ep.title}</h1>
            <p className="muted">{ep.artist}</p>
            {ep.notes ? <p className="pub-notes">{ep.notes}</p> : null}
          </div>
        </header>
        {tracks.length ? <Listener tracks={tracks} epTitle={ep.title} /> : <p className="empty">Ainda não há faixas com áudio neste lançamento.</p>}
        <footer className="pub-foot">
          ♚ Xeque Mate Studio
        </footer>
      </div>
    </main>
    </PlayerProvider>
  );
}
