'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Avatar from '@/components/avatar';

const nameOf = (p) => p?.stage_name || p?.name || '';
function fmtTime(s) {
  if (!Number.isFinite(s)) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

// Forma de onda clicável. Sem comentários/onPick, vira só o player (usado na página pública).
export default function Wave({ peaks, cur, total, disabled, onSeek, comments = [], onPick = () => {} }) {
  const box = useRef(null);
  const cv = useRef(null);
  const [hover, setHover] = useState(null); // 0..1
  const [w, setW] = useState(600);
  const H = 84;

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setW(Math.max(120, Math.floor(el.clientWidth))));
    ro.observe(el);
    setW(Math.max(120, Math.floor(el.clientWidth)));
    return () => ro.disconnect();
  }, []);

  const frac = total ? Math.min(1, cur / total) : 0;
  const fake = useMemo(() => Array.from({ length: 120 }, (_, i) => 22 + Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23)) * 40), []);

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = H * dpr;
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, H);
    const css = getComputedStyle(c);
    const on = css.getPropertyValue('--accent').trim() || '#6fcf9f';
    const off = css.getPropertyValue('--muted').trim() || '#7fa08f';
    const data = peaks || fake;
    const bar = 3;
    const gap = 2;
    const count = Math.max(10, Math.floor(w / (bar + gap)));
    const mid = H / 2;
    for (let i = 0; i < count; i += 1) {
      const v = data[Math.min(data.length - 1, Math.floor((i / count) * data.length))] / 100;
      const h = Math.max(3, v * (H - 6));
      const x = i * (bar + gap);
      const played = (i + 0.5) / count <= frac;
      g.globalAlpha = !peaks ? 0.25 : played ? 1 : 0.4;
      g.fillStyle = played && peaks ? on : off;
      g.beginPath();
      g.roundRect(x, mid - h / 2, bar, h, 1.5);
      g.fill();
    }
  }, [peaks, fake, w, frac]);

  const at = (e) => {
    const r = box.current.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  const down = (e) => {
    if (disabled || !total) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onSeek(at(e) * total);
  };
  const move = (e) => {
    setHover(at(e));
    if (!disabled && total && e.buttons === 1) onSeek(at(e) * total);
  };
  const key = (e) => {
    if (disabled || !total) return;
    if (e.key === 'ArrowRight') onSeek(Math.min(total, cur + 5));
    else if (e.key === 'ArrowLeft') onSeek(Math.max(0, cur - 5));
    else return;
    e.preventDefault();
  };

  return (
    <div className={`wave ${disabled ? 'off' : ''}`} ref={box} style={{ height: H + (comments.length ? 30 : 0) }}>
      <div
        className="wave-hit"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="Posição da música"
        aria-valuemin={0}
        aria-valuemax={Math.round(total || 0)}
        aria-valuenow={Math.round(cur)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
        onKeyDown={key}
        style={{ height: H }}
      >
        <canvas ref={cv} style={{ width: w, height: H }} />
        {total ? <i className="wave-head" style={{ left: `${frac * 100}%` }} /> : null}
        {hover !== null && total && !disabled ? (
          <>
            <i className="wave-hover" style={{ left: `${hover * 100}%` }} />
            <span className="wave-tip" style={{ left: `${Math.min(94, Math.max(6, hover * 100))}%` }}>
              {fmtTime(hover * total)}
            </span>
          </>
        ) : null}
      </div>
      {total
        ? comments.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`wave-c ${c.done ? 'done' : ''}`}
              style={{ left: `${Math.min(98, Math.max(2, (c.time_sec / total) * 100))}%`, top: H + 4 }}
              title={`${fmtTime(c.time_sec)} · ${nameOf(c.author)}: ${c.body}`}
              onClick={() => onPick(c)}
            >
              <Avatar p={c.author} size="xs" />
            </button>
          ))
        : null}
    </div>
  );
}

