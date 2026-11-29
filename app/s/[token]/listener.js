'use client';

import { useRef, useState } from 'react';
import Icon from '@/components/icon';
import Wave from '@/components/wave';

function fmt(s) {
  if (!Number.isFinite(s)) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export default function Listener({ tracks }) {
  const audio = useRef(null);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(tracks[0]?.duration || 0);
  const [err, setErr] = useState('');
  const t = tracks[i];
  const total = dur || t.duration || 0;

  const pick = (n, play = true) => {
    setErr('');
    setI(n);
    setCur(0);
    setDur(tracks[n].duration || 0);
    if (play) {
      // troca o arquivo e toca assim que carregar
      requestAnimationFrame(() => audio.current?.play().catch(() => setErr('Não consegui tocar. Toque no play.')));
    }
  };
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setErr('Não consegui tocar este arquivo.'));
    else a.pause();
  };
  const seek = (s) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, Math.min(s, a.duration || s));
    setCur(a.currentTime);
  };

  return (
    <>
      <div className="pub-player">
        <audio
          ref={audio}
          src={t.url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => (i < tracks.length - 1 ? pick(i + 1) : setPlaying(false))}
          onTimeUpdate={(e) => setCur(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDur(e.currentTarget.duration)}
          onError={() => setErr('Não consegui carregar este áudio.')}
        />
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
        {err ? <p className="err">{err}</p> : null}
      </div>

      <ol className="pub-list">
        {tracks.map((x, n) => (
          <li key={x.id} className={n === i ? 'on' : ''}>
            <button type="button" className="pub-row" onClick={() => (n === i ? toggle() : pick(n))}>
              <span className="pub-n">{n === i && playing ? <Icon name="pause" size={14} /> : String(n + 1).padStart(2, '0')}</span>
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
