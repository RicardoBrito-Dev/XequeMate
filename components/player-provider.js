'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Icon from './icon';
import { getPlayUrl } from '@/lib/actions/eps';

// Player único do app: toca uma fila de faixas e continua tocando ao trocar de tela.
const Ctx = createContext(null);
export const usePlayer = () => useContext(Ctx);

function fmt(s) {
  if (!Number.isFinite(s)) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export default function PlayerProvider({ children, bare = false }) {
  const audio = useRef(null);
  const urls = useRef({});
  const token = useRef(0);
  const pendingAt = useRef(0);
  const queue = useRef({ items: [], index: -1 });
  const [item, setItem] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const urlFor = useCallback(async (versionId) => {
    const hit = urls.current[versionId];
    if (hit && Date.now() - hit.at < 50 * 60 * 1000) return hit.url;
    const r = await getPlayUrl(versionId);
    if (!r?.url) throw new Error(r?.error || 'Não consegui carregar o áudio.');
    urls.current[versionId] = { url: r.url, at: Date.now() };
    return r.url;
  }, []);

  const play = useCallback(
    async (items, index, at = 0) => {
      const it = items[index];
      if (!it) return;
      const mine = ++token.current;
      queue.current = { items, index };
      setItem(it);
      setTime(at);
      setDur(it.duration || 0);
      setErr('');
      setLoading(true);
      try {
        const url = it.url || (await urlFor(it.versionId)); // it.url: link já assinado (página pública)
        if (mine !== token.current) return;
        const a = audio.current;
        pendingAt.current = at;
        a.src = url;
        await a.play();
        const nx = items[index + 1];
        if (nx && !nx.url) urlFor(nx.versionId).catch(() => {});
      } catch (e) {
        if (mine === token.current && e?.name !== 'AbortError') setErr(e?.name === 'NotAllowedError' ? 'Toque no play para começar.' : e?.message || 'Não consegui tocar este arquivo.');
      } finally {
        if (mine === token.current) setLoading(false);
      }
    },
    [urlFor]
  );

  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    if (!a.src || err) {
      const { items, index } = queue.current;
      if (items[index]) play(items, index, a.currentTime || 0);
      return;
    }
    if (a.paused) a.play().catch(() => setErr('Não consegui tocar este arquivo.'));
    else a.pause();
  }, [play, err]);

  const seek = useCallback((t) => {
    const a = audio.current;
    if (!a || !a.src) return;
    a.currentTime = Math.max(0, Math.min(t, a.duration || t));
    setTime(a.currentTime);
  }, []);

  const next = useCallback(() => {
    const { items, index } = queue.current;
    if (index < items.length - 1) play(items, index + 1);
    else setPlaying(false);
  }, [play]);

  const prev = useCallback(() => {
    const { items, index } = queue.current;
    const a = audio.current;
    if (a && a.currentTime > 3) seek(0);
    else if (index > 0) play(items, index - 1);
    else seek(0);
  }, [play, seek]);

  const close = useCallback(() => {
    token.current += 1;
    const a = audio.current;
    if (a) {
      a.pause();
      a.removeAttribute('src');
      a.load();
    }
    queue.current = { items: [], index: -1 };
    setItem(null);
    setPlaying(false);
    setLoading(false);
    setErr('');
  }, []);

  // Barra do celular / tela bloqueada / teclas de mídia
  useEffect(() => {
    document.body.classList.toggle('has-player', Boolean(item));
    return () => document.body.classList.remove('has-player');
  }, [item]);
  useEffect(() => {
    if (!item || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({ title: item.title, artist: item.epTitle, album: 'Xeque Mate' });
      navigator.mediaSession.setActionHandler('play', toggle);
      navigator.mediaSession.setActionHandler('pause', toggle);
      navigator.mediaSession.setActionHandler('nexttrack', next);
      navigator.mediaSession.setActionHandler('previoustrack', prev);
    } catch {}
  }, [item, toggle, next, prev]);

  const value = useMemo(() => ({ item, playing, time, dur, loading, err, play, toggle, seek, next, prev, close }), [item, playing, time, dur, loading, err, play, toggle, seek, next, prev, close]);
  const pct = dur ? Math.min(100, (time / dur) * 100) : 0;

  return (
    <Ctx.Provider value={value}>
      {children}
      <audio
        ref={audio}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={next}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const a = e.currentTarget;
          if (Number.isFinite(a.duration)) setDur(a.duration);
          if (pendingAt.current > 0) {
            a.currentTime = pendingAt.current;
            pendingAt.current = 0;
          }
        }}
        onError={() => audio.current?.src && setErr('Não consegui carregar este áudio.')}
      />
      {item ? (
        <div className={`miniplayer ${bare ? 'bare' : ''}`} role="region" aria-label="Player">
          <div
            className="mp-prog"
            role="slider"
            tabIndex={0}
            aria-label="Posição da música"
            aria-valuemin={0}
            aria-valuemax={Math.round(dur || 0)}
            aria-valuenow={Math.round(time)}
            onPointerDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              seek(((e.clientX - r.left) / r.width) * (dur || 0));
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') seek(time + 5);
              if (e.key === 'ArrowLeft') seek(time - 5);
            }}
          >
            <i style={{ width: `${pct}%` }} />
          </div>
          <div className="mp-main">
            {item.epId ? (
              <Link href={`/eps/${item.epId}`} className="mp-info" title="Abrir o lançamento">
                <b>{item.title}</b>
                <span>{err || item.epTitle}</span>
              </Link>
            ) : (
              <div className="mp-info">
                <b>{item.title}</b>
                <span>{err || item.epTitle}</span>
              </div>
            )}
            <div className="mp-ctl">
              <button type="button" className="mp-b" onClick={prev} aria-label="Faixa anterior">
                <Icon name="prev" size={18} />
              </button>
              <button type="button" className="mp-b play" onClick={toggle} aria-label={playing ? 'Pausar' : 'Tocar'}>
                {loading ? <span className="mp-spin" aria-hidden="true" /> : <Icon name={playing ? 'pause' : 'play'} size={20} />}
              </button>
              <button type="button" className="mp-b" onClick={next} aria-label="Próxima faixa" disabled={queue.current.index >= queue.current.items.length - 1}>
                <Icon name="next" size={18} />
              </button>
            </div>
            <span className="mp-time mono">
              {fmt(time)} / {fmt(dur)}
            </span>
            <button type="button" className="mp-b" onClick={close} aria-label="Fechar o player">
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>
      ) : null}
    </Ctx.Provider>
  );
}
