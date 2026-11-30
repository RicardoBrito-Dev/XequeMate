'use client';

import { useMemo, useState } from 'react';
import Icon from '@/components/icon';
import Wave from '@/components/wave';
import { usePlayer } from '@/components/player-provider';

function fmt(s) {
  if (!Number.isFinite(s)) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

// Mesmo player do app: a barra fixa embaixo toca a fila e avança sozinha
export default function Listener({ tracks, epTitle }) {
  const P = usePlayer();
  const items = useMemo(
    () => tracks.map((t) => ({ trackId: t.id, versionId: t.id, title: t.title, epId: null, epTitle, duration: t.duration, url: t.url })),
    [tracks, epTitle]
  );
  const [sel, setSel] = useState(0);
  const activeIdx = P?.item ? items.findIndex((x) => x.trackId === P.item.trackId) : -1;
  const active = activeIdx >= 0;
  const i = active ? activeIdx : sel;
  const t = tracks[i];
  const cur = active ? P.time : 0;
  const playing = active && P.playing;
  const total = (active && P.dur) || t.duration || 0;

  const pick = (n) => {
    setSel(n);
    if (n === activeIdx) P.toggle();
    else P.play(items, n);
  };
  const toggle = () => (active ? P.toggle() : P.play(items, i));
  const seek = (s) => (active ? P.seek(s) : P.play(items, i, s));

  return (
    <>
      <div className="pub-player">
        <div className="player">
          <button type="button" className="pbtn" onClick={toggle} aria-label={playing ? 'Pausar' : 'Tocar'}>
            <Icon name={playing ? 'pause' : 'play'} size={22} />
          </button>
          <div className="pbar">
            <div className="ptime">
              <span className="now">{fmt(cur)}</span>
              <span>{fmt(total)}</span>
            </div>
            <Wave peaks={t.peaks} cur={cur} total={total} disabled={false} onSeek={seek} />
          </div>
        </div>
        {P?.err && active ? <p className="err">{P.err}</p> : null}
      </div>

      <ol className="pub-list">
        {tracks.map((x, n) => (
          <li key={x.id} className={n === i ? 'on' : ''}>
            <button type="button" className="pub-row" onClick={() => pick(n)}>
              <span className="pub-n">{n === activeIdx && playing ? <Icon name="pause" size={14} /> : String(n + 1).padStart(2, '0')}</span>
              <span className="pub-t">{x.title}</span>
              <span className="pub-d mono">{x.duration ? fmt(x.duration) : ''}</span>
            </button>
            {x.download ? (
              <a className="btn ghost sm" href={x.download} aria-label={`Baixar ${x.title}`} download>
                <Icon name="download" size={14} />
              </a>
            ) : null}
          </li>
        ))}
      </ol>
    </>
  );
}
