'use client';

import { useActionState, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Icon from '@/components/icon';
import Avatar from '@/components/avatar';
import {
  addComment,
  addTrack,
  deleteComment,
  deleteEp,
  deleteTrack,
  deleteVersion,
  getPlayUrl,
  getWaveform,
  saveWaveform,
  registerVersion,
  removeCover,
  saveCover,
  startCoverUpload,
  renameTrack,
  reorderTracks,
  setCommentDone,
  setCurrentVersion,
  startUpload,
  updateEp,
} from '@/lib/actions/eps';
import { fmtDay } from '@/lib/dates';

const STATUSES = ['em produção', 'mixagem', 'masterização', 'pronto', 'lançado'];
const PILL = { 'em produção': 'info', mixagem: 'warn', masterização: 'warn', pronto: 'ok', lançado: 'ok' };
const nameOf = (p) => p?.stage_name || p?.name || '';

function fmtTime(s) {
  if (!Number.isFinite(s)) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}
function fmtSize(b) {
  if (!b) return '';
  return b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}
function readDuration(file) {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(file);
    const done = (v) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const t = setTimeout(() => done(null), 6000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      clearTimeout(t);
      done(Number.isFinite(a.duration) ? a.duration : null);
    };
    a.onerror = () => {
      clearTimeout(t);
      done(null);
    };
    a.src = url;
  });
}

export default function Workspace({ ep, tracks: serverTracks, versions, comments, me, team, r2, coverUrl }) {
  const [tracks, setTracks] = useState(serverTracks);
  const [selId, setSelId] = useState(serverTracks[0]?.id || null);
  const [verPick, setVerPick] = useState({}); // faixa -> versão escolhida
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [, startTransition] = useTransition();

  // Mantém a lista igual à do servidor (depois de salvar, subir arquivo, etc.)
  useEffect(() => setTracks(serverTracks), [serverTracks]);

  const track = tracks.find((t) => t.id === selId) || tracks[0] || null;
  const versOf = useCallback((tid) => versions.filter((v) => v.track_id === tid).sort((a, b) => a.number - b.number), [versions]);
  const trackVers = track ? versOf(track.id) : [];
  const ver = track ? trackVers.find((v) => v.id === verPick[track.id]) || trackVers.find((v) => v.id === track.current_version_id) || trackVers[trackVers.length - 1] || null : null;

  const run = (fn) =>
    startTransition(async () => {
      setErr('');
      try {
        const r = await fn();
        if (r?.error) setErr(r.error);
      } catch {
        setErr('Não foi possível concluir. Confira a conexão e tente de novo.');
      }
    });

  // ---------- ordem das faixas (arrastar e soltar) ----------
  const dragId = useRef(null);
  const [over, setOver] = useState(null);
  const persistOrder = (list) => run(() => reorderTracks(ep.id, list.map((t) => t.id)));
  const moveTo = (fromId, toId) => {
    if (!fromId || fromId === toId) return;
    const list = [...tracks];
    const from = list.findIndex((t) => t.id === fromId);
    const to = list.findIndex((t) => t.id === toId);
    if (from < 0 || to < 0) return;
    const [m] = list.splice(from, 1);
    list.splice(to, 0, m);
    setTracks(list);
    persistOrder(list);
  };
  const moveBy = (id, dir) => {
    const i = tracks.findIndex((t) => t.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= tracks.length) return;
    const list = [...tracks];
    [list[i], list[j]] = [list[j], list[i]];
    setTracks(list);
    persistOrder(list);
  };

  const [newTitle, setNewTitle] = useState('');
  const submitTrack = (e) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setNewTitle('');
    run(async () => {
      const r = await addTrack(ep.id, title);
      if (r?.id) setSelId(r.id);
      return r;
    });
  };

  // Arrastar ou escolher vários áudios: cada arquivo vira uma faixa, com o nome do arquivo
  const [queue, setQueue] = useState([]);
  const [dropOver, setDropOver] = useState(false);
  const patchQ = (i, v) => setQueue((q) => q.map((x, k) => (k === i ? { ...x, ...v } : x)));
  async function addFiles(fileList) {
    setErr('');
    const all = [...(fileList || [])].sort((a, b) => a.name.localeCompare(b.name, 'pt', { numeric: true }));
    const good = all.filter((f) => AUDIO_RE.test(f.name) && f.size > 0 && f.size <= MAX_AUDIO);
    const bad = all.filter((f) => !good.includes(f));
    if (bad.length) setErr(`Ignorei ${bad.length} arquivo${bad.length > 1 ? 's' : ''} que não ${bad.length > 1 ? 'são' : 'é'} áudio (ou passa de 600 MB): ${bad.slice(0, 3).map((f) => f.name).join(', ')}${bad.length > 3 ? '…' : ''}`);
    if (!good.length) return;
    setQueue(good.map((f) => ({ name: f.name, phase: 'Na fila', pct: 0, error: '' })));
    let first = null;
    for (let i = 0; i < good.length; i += 1) {
      const f = good[i];
      try {
        patchQ(i, { phase: 'Criando faixa…' });
        const t = await addTrack(ep.id, titleFromFile(f.name));
        if (t?.error) throw new Error(t.error);
        first = first || t.id;
        await sendAudio(t.id, f, {}, (phase, pct) => patchQ(i, { phase, pct }));
        patchQ(i, { phase: 'Pronto', pct: 100 });
      } catch (e) {
        patchQ(i, { phase: '', error: e.message || 'Falhou' });
      }
    }
    if (first) setSelId(first);
    setTimeout(() => setQueue((q) => q.filter((x) => x.error)), 2500);
  }

  const totalDur = tracks.reduce((s, t) => {
    const v = versOf(t.id).find((x) => x.id === t.current_version_id);
    return s + (v?.duration_sec || 0);
  }, 0);

  return (
    <>
      <header className="top ep-head">
        <div className="ep-id">
          <CoverBox ep={ep} coverUrl={coverUrl} r2={r2} run={run} setErr={setErr} />
          <div>
          <div className="ep-kind">
            {ep.kind} · {team ? `${nameOf(ep.artist)} · ` : ''}
            {tracks.length} faixa{tracks.length === 1 ? '' : 's'}
            {totalDur ? ` · ${fmtTime(totalDur)}` : ''}
          </div>
          <h1>{ep.title}</h1>
          <p>
            <span className={`pill ${PILL[ep.status] || 'info'}`}>{ep.status}</span>
            {ep.release_date ? <span className="muted"> · lança {fmtDay(ep.release_date)}</span> : null}
          </p>
          </div>
        </div>
        <div className="top-actions">
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            <Icon name="edit" size={16} />
            Editar
          </button>
        </div>
      </header>

      {!r2 ? (
        <div className="note warn">
          O armazenamento de áudio ainda não está ligado: faltam as chaves do R2 na Vercel (<code>R2_ACCOUNT_ID</code>, <code>R2_ACCESS_KEY_ID</code>, <code>R2_SECRET_ACCESS_KEY</code> e <code>R2_BUCKET</code>). As faixas e os comentários já funcionam; o envio e a reprodução do áudio entram depois disso.
        </div>
      ) : null}
      {err ? (
        <p className="err" role="alert">
          {err}
        </p>
      ) : null}

      <div className="ep-ws">
        <section className="card tl">
          <div className="card-h">
            <h2>Faixas</h2>
            <span className="muted small">Arraste as faixas para ordenar</span>
          </div>
          <div className="tracklist">
            {tracks.length ? (
              tracks.map((t, i) => {
                const vs = versOf(t.id);
                const cur = vs.find((v) => v.id === t.current_version_id);
                return (
                  <div
                    key={t.id}
                    className={`trow ${t.id === track?.id ? 'on' : ''} ${over === t.id ? 'over' : ''}`}
                    draggable
                    onDragStart={(e) => {
                      dragId.current = t.id;
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', t.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOver(t.id);
                    }}
                    onDragLeave={() => setOver((o) => (o === t.id ? null : o))}
                    onDrop={(e) => {
                      e.preventDefault();
                      setOver(null);
                      moveTo(dragId.current, t.id);
                      dragId.current = null;
                    }}
                    onDragEnd={() => setOver(null)}
                    onClick={() => setSelId(t.id)}
                  >
                    <span className="grip" aria-hidden="true">
                      <Icon name="grip" size={16} />
                    </span>
                    <span className="num">{i + 1}</span>
                    <div className="grow">
                      <b>{t.title}</b>
                      <span>
                        {vs.length ? `v${cur?.number || vs[vs.length - 1].number}` : 'sem áudio'}
                        {cur?.duration_sec ? ` · ${fmtTime(cur.duration_sec)}` : ''}
                      </span>
                    </div>
                    <span className="ord">
                      <button type="button" aria-label="Subir" disabled={i === 0} onClick={(e) => (e.stopPropagation(), moveBy(t.id, -1))}>
                        <Icon name="up" size={14} />
                      </button>
                      <button type="button" aria-label="Descer" disabled={i === tracks.length - 1} onClick={(e) => (e.stopPropagation(), moveBy(t.id, 1))}>
                        <Icon name="down" size={14} />
                      </button>
                    </span>
                  </div>
                );
              })
            ) : (
              <p className="empty">Nenhuma faixa ainda. Adicione a primeira abaixo.</p>
            )}
          </div>
          <label
            className={`quick ${dropOver ? 'over' : ''} ${!r2 ? 'off' : ''}`}
            onDragOver={(e) => {
              if (!r2 || !e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              setDropOver(true);
            }}
            onDragLeave={() => setDropOver(false)}
            onDrop={(e) => {
              setDropOver(false);
              if (!r2 || !e.dataTransfer.files?.length) return;
              e.preventDefault();
              addFiles(e.dataTransfer.files);
            }}
          >
            <Icon name="upload" size={22} />
            <b>Arraste os áudios aqui</b>
            <span>{r2 ? 'ou clique para escolher. Cada arquivo vira uma faixa, com o nome do arquivo.' : 'Disponível quando o armazenamento (R2) estiver ligado.'}</span>
            <input
              type="file"
              multiple
              accept="audio/*,.wav,.mp3,.m4a,.aac,.flac,.ogg,.aif,.aiff,.wma"
              disabled={!r2 || queue.some((q) => q.phase && q.phase !== 'Pronto')}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          {queue.length ? (
            <ul className="qlist">
              {queue.map((q, i) => (
                <li key={i} className={q.error ? 'bad' : q.phase === 'Pronto' ? 'ok' : ''}>
                  <span className="qn">{q.name}</span>
                  <span className="qs">{q.error ? q.error : q.phase === 'Enviando…' ? `${q.pct}%` : q.phase}</span>
                  {q.phase === 'Enviando…' ? (
                    <div className="prog">
                      <i style={{ width: `${q.pct}%` }} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <form className="addtrack" onSubmit={submitTrack}>
            <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Ou crie uma faixa só com o nome" maxLength={120} aria-label="Nome da nova faixa" />
            <button className="btn pri sm" disabled={!newTitle.trim()}>
              <Icon name="plus" size={14} />
              Adicionar
            </button>
          </form>
        </section>

        {track ? (
          <TrackPanel
            key={track.id}
            ep={ep}
            track={track}
            versions={trackVers}
            ver={ver}
            pickVersion={(id) => setVerPick((p) => ({ ...p, [track.id]: id }))}
            comments={comments}
            me={me}
            team={team}
            r2={r2}
            run={run}
            setErr={setErr}
            onDeleted={() => setSelId(null)}
          />
        ) : (
          <section className="card">
            <p className="empty">Adicione uma faixa para enviar o áudio, criar versões e receber comentários.</p>
          </section>
        )}
      </div>

      {editing ? <EditEp ep={ep} onClose={() => setEditing(false)} /> : null}
    </>
  );
}

// ---------------------------------------------------------------- envio de áudio

const AUDIO_RE = /\.(wav|mp3|m4a|aac|flac|ogg|aif|aiff|wma)$/i;
const MAX_AUDIO = 600 * 1024 * 1024;

// "01 - minha_musica (mix final).wav" -> "Minha musica (mix final)"
function titleFromFile(name) {
  let t = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
  t = t.replace(/^\s*\d{1,2}\s*[-._)]\s*/, '').replace(/\s+/g, ' ').trim();
  if (!t) t = name.replace(/\.[^.]+$/, '');
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 120);
}

const PEAK_MAX = 150 * 1024 * 1024;

// Resume o áudio em ~240 picos (0 a 100) para desenhar a forma de onda
async function peaksFromBuffer(ab) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  try {
    const buf = await ctx.decodeAudioData(ab);
    const n = 240;
    const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const a = Math.floor((i * buf.length) / n);
      const b = Math.floor(((i + 1) * buf.length) / n);
      const step = Math.max(1, Math.floor((b - a) / 500));
      let m = 0;
      for (const d of chans) for (let j = a; j < b; j += step) m = Math.max(m, Math.abs(d[j]));
      out.push(m);
    }
    const mx = Math.max(...out) || 1;
    return out.map((v) => Math.round(Math.pow(v / mx, 0.85) * 100));
  } finally {
    ctx.close?.();
  }
}

// Envia o arquivo direto ao R2 e registra como nova versão da faixa
async function sendAudio(trackId, file, { label = '', notes = '' } = {}, onPhase = () => {}) {
  onPhase('Preparando…', 0);
  const s = await startUpload(trackId, file.name, file.size);
  if (s.error) throw new Error(s.error);
  const duration = await readDuration(file);
  await new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', s.url);
    x.upload.onprogress = (e) => e.lengthComputable && onPhase('Enviando…', Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`O armazenamento recusou o envio (código ${x.status}). Confira a regra de acesso (CORS) do bucket.`)));
    x.onerror = () => reject(new Error('Falha no envio. Confira a internet e a regra de acesso (CORS) do bucket no R2.'));
    x.send(file);
  });
  onPhase('Salvando…', 100);
  const r = await registerVersion({ trackId, key: s.key, fileName: file.name, size: file.size, mime: file.type, duration, label, notes });
  if (r.error) throw new Error(r.error);
  if (file.size <= PEAK_MAX) {
    try {
      onPhase('Gerando a onda…', 100);
      await saveWaveform(r.id, await peaksFromBuffer(await file.arrayBuffer()));
    } catch {
      /* sem onda: o player gera depois */
    }
  }
  return r.id;
}

// ---------------------------------------------------------------- capa

// Corta a imagem em quadrado e reduz (fica leve e igual para todos os EPs)
async function squareJpeg(file, size = 1200) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const out = Math.min(size, s);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  canvas.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, out, out);
  bmp.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('Não consegui preparar a imagem.');
  return blob;
}

function CoverBox({ ep, coverUrl, r2, run, setErr }) {
  const [busy, setBusy] = useState('');
  const fileRef = useRef(null);

  async function pick(file) {
    if (!file) return;
    setErr('');
    try {
      if (!file.type.startsWith('image/')) throw new Error('Escolha uma imagem (JPG, PNG ou WEBP).');
      setBusy('Preparando…');
      let blob;
      try {
        blob = await squareJpeg(file);
      } catch {
        throw new Error('Não consegui abrir esta imagem. Use JPG, PNG ou WEBP.');
      }
      const s = await startCoverUpload(ep.id, blob.size);
      if (s.error) throw new Error(s.error);
      setBusy('Enviando…');
      const res = await fetch(s.url, { method: 'PUT', body: blob }).catch(() => null);
      if (!res || !res.ok) throw new Error('Falha no envio da capa. Confira a regra de acesso (CORS) do bucket no R2.');
      setBusy('Salvando…');
      const r = await saveCover(ep.id, s.key);
      if (r.error) throw new Error(r.error);
    } catch (e) {
      setErr(e.message || 'Não foi possível enviar a capa.');
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="cover-box">
      <div className="cover-big" style={{ '--c': ep.artist?.color || '#1f5c43' }}>
        {coverUrl ? <img src={coverUrl} alt={`Capa de ${ep.title}`} /> : <span aria-hidden="true">{ep.title.slice(0, 1).toUpperCase()}</span>}
        {busy ? <div className="cover-busy">{busy}</div> : null}
      </div>
      <div className="cover-act">
        <label className={`btn ghost sm ${!r2 || busy ? 'disabled' : ''}`} title={r2 ? '' : 'Falta ligar o armazenamento (R2)'}>
          <Icon name="upload" size={14} />
          {coverUrl ? 'Trocar capa' : 'Adicionar capa'}
          <input ref={fileRef} type="file" accept="image/*" disabled={!r2 || Boolean(busy)} onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        {coverUrl ? (
          <button type="button" className="btn ghost sm bad" disabled={Boolean(busy)} onClick={() => run(() => removeCover(ep.id))}>
            Remover
          </button>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- onda

function Wave({ peaks, cur, total, disabled, onSeek, comments, onPick }) {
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
    <div className={`wave ${disabled ? 'off' : ''}`} ref={box} style={{ height: H + 30 }}>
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

// ---------------------------------------------------------------- faixa

function TrackPanel({ ep, track, versions, ver, pickVersion, comments, me, team, r2, run, setErr, onDeleted }) {
  const audioRef = useRef(null);
  const urls = useRef({});
  const [src, setSrc] = useState('');
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(ver?.duration_sec || 0);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [peaks, setPeaks] = useState(null);
  const wf = useRef({});
  const [rename, setRename] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'faixa' | 'versao'
  const [up, setUp] = useState(null); // envio em andamento
  const [showUp, setShowUp] = useState(false);

  // Carrega o link do áudio da versão escolhida
  useEffect(() => {
    let alive = true;
    setPlaying(false);
    setCur(0);
    setDur(ver?.duration_sec || 0);
    setSrc('');
    if (!ver || !r2) return undefined;
    const hit = urls.current[ver.id];
    if (hit && Date.now() - hit.at < 50 * 60 * 1000) {
      setSrc(hit.url);
      return undefined;
    }
    setLoadingUrl(true);
    getPlayUrl(ver.id).then((r) => {
      if (!alive) return;
      setLoadingUrl(false);
      if (r?.url) {
        urls.current[ver.id] = { url: r.url, at: Date.now() };
        setSrc(r.url);
      } else if (r?.error) setErr(r.error);
    });
    return () => {
      alive = false;
    };
  }, [ver?.id, r2]); // eslint-disable-line react-hooks/exhaustive-deps

  // Forma de onda: lê a guardada; se não existir, gera a partir do áudio e guarda
  useEffect(() => {
    let alive = true;
    setPeaks(null);
    if (!ver || !r2) return undefined;
    if (wf.current[ver.id]) {
      setPeaks(wf.current[ver.id]);
      return undefined;
    }
    (async () => {
      let p = null;
      try {
        p = (await getWaveform(ver.id))?.peaks;
      } catch (e) {
        console.error('[onda] getWaveform', e?.message);
      }
      if (!p && src && (!ver.size_bytes || ver.size_bytes <= PEAK_MAX)) {
        try {
          const res = await fetch(src);
          if (res.ok) {
            p = await peaksFromBuffer(await res.arrayBuffer());
            saveWaveform(ver.id, p).catch(() => {});
          }
        } catch (e) {
          console.error('[onda] gerar', e?.message);
        }
      }
      if (p && alive) {
        wf.current[ver.id] = p;
        setPeaks(p);
      }
    })();
    return () => {
      alive = false;
    };
  }, [ver?.id, r2, src]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    const a = audioRef.current;
    if (!a || !src) return;
    if (a.paused) a.play().catch(() => setErr('Não consegui tocar este arquivo no navegador. Baixe para ouvir.'));
    else a.pause();
  };
  const seek = (t, play = false) => {
    const a = audioRef.current;
    if (!a || !src) return;
    a.currentTime = Math.max(0, Math.min(t, a.duration || t));
    setCur(a.currentTime);
    if (play) a.play().catch(() => {});
  };

  const verComments = useMemo(
    () =>
      comments
        .filter((c) => ver && c.version_id === ver.id)
        .sort((a, b) => (a.time_sec === null) - (b.time_sec === null) || (a.time_sec ?? 0) - (b.time_sec ?? 0) || a.created_at.localeCompare(b.created_at)),
    [comments, ver]
  );

  // ---- comentar
  const [body, setBody] = useState('');
  const [withTime, setWithTime] = useState(true);
  const submitComment = (e) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || !ver) return;
    const t = withTime && src ? cur : null;
    setBody('');
    run(() => addComment(ep.id, ver.id, t, text));
  };

  // ---- upload
  const fileRef = useRef(null);
  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');
  async function upload(file) {
    if (!file) return;
    setErr('');
    try {
      const id = await sendAudio(track.id, file, { label, notes }, (phase, pct) => setUp({ phase, pct, name: file.name }));
      setLabel('');
      setNotes('');
      setShowUp(false);
      pickVersion(id);
    } catch (e) {
      setErr(e.message || 'Não foi possível enviar o arquivo.');
    } finally {
      setUp(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const download = async () => {
    if (!ver) return;
    const r = await getPlayUrl(ver.id, true);
    if (r?.url) window.location.href = r.url;
    else if (r?.error) setErr(r.error);
  };

  const total = dur || ver?.duration_sec || 0;
  const isCurrent = ver && track.current_version_id === ver.id;

  return (
    <section className="card tp">
      <div className="tp-head">
        {rename !== null ? (
          <form
            className="rename"
            onSubmit={(e) => {
              e.preventDefault();
              const v = rename.trim();
              setRename(null);
              if (v && v !== track.title) run(() => renameTrack(ep.id, track.id, v));
            }}
          >
            <input value={rename} onChange={(e) => setRename(e.target.value)} maxLength={120} autoFocus aria-label="Nome da faixa" />
            <button className="btn pri sm">Salvar</button>
            <button type="button" className="btn ghost sm" onClick={() => setRename(null)}>
              Cancelar
            </button>
          </form>
        ) : (
          <>
            <h2>{track.title}</h2>
            <div className="tp-actions">
              <button type="button" className="btn ghost sm" onClick={() => setRename(track.title)}>
                <Icon name="edit" size={14} />
                Renomear
              </button>
              <button type="button" className="btn ghost sm bad" onClick={() => setConfirm('faixa')}>
                <Icon name="trash" size={14} />
                Excluir
              </button>
            </div>
          </>
        )}
      </div>

      {confirm === 'faixa' ? (
        <div className="confirm">
          <span>Excluir a faixa “{track.title}” com todas as versões e comentários?</span>
          <div className="row-actions">
            <button type="button" className="btn ghost sm" onClick={() => setConfirm(null)}>
              Voltar
            </button>
            <button
              type="button"
              className="btn bad sm"
              onClick={() => {
                setConfirm(null);
                run(async () => {
                  const r = await deleteTrack(ep.id, track.id);
                  if (r?.ok) onDeleted();
                  return r;
                });
              }}
            >
              Sim, excluir
            </button>
          </div>
        </div>
      ) : null}

      {versions.length ? (
        <>
          <div className="vchips" role="tablist" aria-label="Versões">
            {versions.map((v) => (
              <button key={v.id} type="button" role="tab" aria-selected={ver?.id === v.id} className={`vchip ${ver?.id === v.id ? 'on' : ''}`} onClick={() => pickVersion(v.id)}>
                v{v.number}
                {v.label ? ` · ${v.label}` : ''}
                {track.current_version_id === v.id ? <i title="Versão atual">★</i> : null}
              </button>
            ))}
          </div>

          <div className="player">
            <audio
              ref={audioRef}
              src={src || undefined}
              preload="metadata"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onTimeUpdate={(e) => setCur(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDur(e.currentTarget.duration)}
            />
            <button type="button" className="pbtn" onClick={toggle} disabled={!src} aria-label={playing ? 'Pausar' : 'Tocar'}>
              <Icon name={playing ? 'pause' : 'play'} size={22} />
            </button>
            <div className="pbar">
              <div className="ptime">
                <span className="now">{fmtTime(cur)}</span>
                <span>{loadingUrl ? 'Carregando…' : !r2 ? 'Áudio desligado' : fmtTime(total)}</span>
              </div>
              <Wave
                peaks={peaks}
                cur={cur}
                total={total}
                disabled={!src}
                onSeek={(t) => seek(t)}
                comments={verComments.filter((c) => c.time_sec !== null)}
                onPick={(c) => seek(c.time_sec, true)}
              />
            </div>
          </div>

          <div className="vmeta">
            <span>
              <b>v{ver.number}</b>
              {isCurrent ? ' · versão atual' : ''}
              {ver.label ? ` · ${ver.label}` : ''}
            </span>
            <span className="muted small">
              {ver.file_name}
              {ver.size_bytes ? ` · ${fmtSize(ver.size_bytes)}` : ''} · enviada em {fmtDay(ver.created_at.slice(0, 10))}
              {ver.author ? ` por ${nameOf(ver.author)}` : ''}
            </span>
            {ver.notes ? <span className="small">{ver.notes}</span> : null}
            <div className="vact">
              <button type="button" className="btn sm" onClick={download} disabled={!r2}>
                <Icon name="download" size={14} />
                Baixar
              </button>
              {!isCurrent ? (
                <button type="button" className="btn sm" onClick={() => run(() => setCurrentVersion(ep.id, track.id, ver.id))}>
                  <Icon name="check" size={14} />
                  Definir como atual
                </button>
              ) : null}
              <button type="button" className="btn ghost sm bad" onClick={() => setConfirm('versao')}>
                <Icon name="trash" size={14} />
                Excluir versão
              </button>
            </div>
            {confirm === 'versao' ? (
              <div className="confirm">
                <span>Excluir a v{ver.number}? O arquivo e os comentários dela serão apagados.</span>
                <div className="row-actions">
                  <button type="button" className="btn ghost sm" onClick={() => setConfirm(null)}>
                    Voltar
                  </button>
                  <button
                    type="button"
                    className="btn bad sm"
                    onClick={() => {
                      setConfirm(null);
                      run(() => deleteVersion(ep.id, ver.id));
                    }}
                  >
                    Sim, excluir
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : (
        <p className="empty">Esta faixa ainda não tem áudio. Envie a primeira versão.</p>
      )}

      {/* ---- enviar versão ---- */}
      {up ? (
        <div className="upbox">
          <div className="uptxt">
            <b>{up.phase}</b>
            <span className="muted small">{up.name}</span>
          </div>
          <div className="prog">
            <i style={{ width: `${up.pct}%` }} />
          </div>
          <span className="mono small">{up.pct}%</span>
        </div>
      ) : showUp ? (
        <div className="upbox col">
          <div className="form">
            <div className="field">
              <label htmlFor="v-label">Nome da versão (opcional)</label>
              <input id="v-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex.: Mix 2, Master final" maxLength={60} />
            </div>
            <div className="field">
              <label htmlFor="v-notes">O que mudou (opcional)</label>
              <input id="v-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: voz mais alta, menos grave" maxLength={300} />
            </div>
          </div>
          <label className="drop">
            <Icon name="upload" size={20} />
            <span>Escolher o arquivo de áudio (WAV, MP3, FLAC, M4A… até 600 MB)</span>
            <input ref={fileRef} type="file" accept="audio/*,.wav,.mp3,.m4a,.aac,.flac,.ogg,.aif,.aiff,.wma" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
          <button type="button" className="btn ghost sm" onClick={() => setShowUp(false)}>
            Cancelar
          </button>
        </div>
      ) : (
        <button type="button" className="btn" onClick={() => setShowUp(true)} disabled={!r2}>
          <Icon name="upload" size={16} />
          {versions.length ? `Enviar nova versão (v${versions[versions.length - 1].number + 1})` : 'Enviar áudio'}
        </button>
      )}

      {/* ---- comentários ---- */}
      {ver ? (
        <div className="comments">
          <h3>Comentários da v{ver.number}</h3>
          <form className="cform" onSubmit={submitComment}>
            <input value={body} onChange={(e) => setBody(e.target.value)} placeholder={withTime && src ? `Comentar em ${fmtTime(cur)}…` : 'Escreva um comentário…'} maxLength={500} aria-label="Comentário" />
            <button className="btn pri sm" disabled={!body.trim()}>
              Comentar
            </button>
            <label className="chk small muted">
              <input type="checkbox" checked={withTime} onChange={(e) => setWithTime(e.target.checked)} disabled={!src} />
              Marcar o momento da música
            </label>
          </form>
          {verComments.length ? (
            <ul className="clist">
              {verComments.map((c) => (
                <li key={c.id} className={c.done ? 'done' : ''}>
                  {c.time_sec !== null ? (
                    <button type="button" className="tchip" onClick={() => seek(c.time_sec, true)} disabled={!src} title="Ir para este momento">
                      {fmtTime(c.time_sec)}
                    </button>
                  ) : (
                    <span className="tchip gen">geral</span>
                  )}
                  <div className="cbody">
                    <div className="cwho">
                      <Avatar p={c.author} size="sm" />
                      <b>{nameOf(c.author)}</b>
                      <span className="muted small">{fmtDay(c.created_at.slice(0, 10))}</span>
                    </div>
                    <p>{c.body}</p>
                  </div>
                  <div className="cact">
                    <button type="button" className={`icbtn ${c.done ? 'on' : ''}`} onClick={() => run(() => setCommentDone(ep.id, c.id, !c.done))} aria-label={c.done ? 'Reabrir' : 'Marcar como resolvido'} title={c.done ? 'Reabrir' : 'Resolvido'}>
                      <Icon name="check" size={15} />
                    </button>
                    {c.author_id === me.id || team ? (
                      <button type="button" className="icbtn" onClick={() => run(() => deleteComment(ep.id, c.id))} aria-label="Apagar comentário" title="Apagar">
                        <Icon name="trash" size={15} />
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty small">Nenhum comentário nesta versão. Toque a música e comente no momento exato.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- editar EP

function EditEp({ ep, onClose }) {
  const [state, action, pending] = useActionState(updateEp, null);
  const [delState, delAction, delPending] = useActionState(deleteEp, null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (state?.ok) onClose();
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
    };
  }, [onClose]);

  return (
    <div className="mback">
      <div className="mback-close" onClick={onClose} aria-hidden="true" />
      <div className="modal" role="dialog" aria-modal="true" aria-label="Editar lançamento">
        <h2>Editar lançamento</h2>
        <form action={action} className="form">
          <input type="hidden" name="id" value={ep.id} />
          <div className="field full">
            <label htmlFor="e-title">Nome</label>
            <input id="e-title" name="title" defaultValue={ep.title} maxLength={120} required />
          </div>
          <div className="field">
            <label htmlFor="e-kind">Tipo</label>
            <select id="e-kind" name="kind" defaultValue={ep.kind}>
              {['EP', 'Single', 'Álbum', 'Mixtape'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="e-status">Situação</label>
            <select id="e-status" name="status" defaultValue={ep.status}>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="field full">
            <label htmlFor="e-date">Data de lançamento (opcional)</label>
            <input id="e-date" type="date" name="release_date" defaultValue={ep.release_date || ''} />
          </div>
          <div className="field full">
            <label htmlFor="e-notes">Anotações</label>
            <textarea id="e-notes" name="notes" defaultValue={ep.notes || ''} maxLength={500} rows={3} />
          </div>
          {state?.error ? <p className="err full">{state.error}</p> : null}
          <div className="mact full">
            <button type="button" className="btn bad" onClick={() => setConfirm(true)}>
              Excluir EP
            </button>
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn pri" disabled={pending}>
              {pending ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
        {confirm ? (
          <form action={delAction} className="confirm">
            <input type="hidden" name="id" value={ep.id} />
            <span>Excluir “{ep.title}” com todas as faixas, versões e comentários? Não dá para desfazer.</span>
            {delState?.error ? <p className="err">{delState.error}</p> : null}
            <div className="row-actions">
              <button type="button" className="btn ghost sm" onClick={() => setConfirm(false)}>
                Voltar
              </button>
              <button className="btn bad sm" disabled={delPending}>
                {delPending ? 'Excluindo…' : 'Sim, excluir tudo'}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
