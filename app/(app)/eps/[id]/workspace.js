'use client';

import { useActionState, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Icon from '@/components/icon';
import Avatar from '@/components/avatar';
import Wave from '@/components/wave';
import { usePlayer } from '@/components/player-provider';
import ShareButton from './share';
import Credits from './credits';
import Launch, { ITEMS, launchProgress } from './launch';
import Files from './files';
import Delivery, { deliveryChecks } from './delivery';
import { decodeAudio, needsPreview, uploadPreview } from '@/lib/mp3';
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

export default function Workspace({ ep, tracks: serverTracks, versions, comments, credits = [], checklist = [], extrasMissing = false, delivery = { data: {}, trackData: {}, missing: true }, previews = {}, previewsMissing = true, me, team, r2, coverUrl }) {
  const [tracks, setTracks] = useState(serverTracks);
  const [selId, setSelId] = useState(null); // null = lista de faixas
  const [tab, setTab] = useState('faixas');
  const pickRef = useRef(null);
  const nameRef = useRef(null);
  const [verPick, setVerPick] = useState({}); // faixa -> versão escolhida
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [, startTransition] = useTransition();
  const P = usePlayer();

  // Mantém a lista igual à do servidor (depois de salvar, subir arquivo, etc.)
  useEffect(() => setTracks(serverTracks), [serverTracks]);

  const track = tracks.find((t) => t.id === selId) || null;
  const versOf = useCallback((tid) => versions.filter((v) => v.track_id === tid).sort((a, b) => a.number - b.number), [versions]);
  // Fila do player: uma entrada por faixa com áudio (versão atual), na ordem do EP
  const queueItems = tracks.flatMap((t) => {
    const vs = versOf(t.id);
    const v = vs.find((x) => x.id === t.current_version_id) || vs[vs.length - 1];
    return v ? [{ trackId: t.id, versionId: v.id, title: t.title, epId: ep.id, epTitle: ep.title, duration: v.duration_sec }] : [];
  });
  const playTrack = (t) => {
    if (!P || !r2) return;
    const idx = queueItems.findIndex((q) => q.trackId === t.id);
    if (idx < 0) return;
    if (P.item?.trackId === t.id) P.toggle();
    else P.play(queueItems, idx);
  };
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
    for (let i = 0; i < good.length; i += 1) {
      const f = good[i];
      try {
        patchQ(i, { phase: 'Criando faixa…' });
        const t = await addTrack(ep.id, titleFromFile(f.name));
        if (t?.error) throw new Error(t.error);
        await sendAudio(t.id, f, {}, (phase, pct) => patchQ(i, { phase, pct }));
        patchQ(i, { phase: 'Pronto', pct: 100 });
      } catch (e) {
        patchQ(i, { phase: '', error: e.message || 'Falhou' });
      }
    }
    setTimeout(() => setQueue((q) => q.filter((x) => x.error)), 2500);
  }

  const ctx = {
    hasCover: Boolean(ep.cover_key),
    hasDate: Boolean(ep.release_date),
    tracks: tracks.length,
    tracksWithCredits: tracks.filter((t) => credits.some((c) => c.track_id === t.id)).length,
    hasIsrcUpc: !delivery.missing && tracks.length > 0 && Boolean(delivery.data.upc) && tracks.every((t) => delivery.trackData[t.id]?.isrc),
  };
  const deliveryDone = delivery.missing ? 0 : deliveryChecks({ ep, tracks, versions, credits, data: delivery.data, trackData: delivery.trackData }).filter((c) => c.ok).length;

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
          <button
            type="button"
            className="btn pri"
            onClick={() => {
              setTab('faixas');
              setSelId(null);
              if (r2) pickRef.current?.click();
              else setTimeout(() => nameRef.current?.focus(), 50);
            }}
          >
            <Icon name="plus" size={16} />
            Adicionar faixa
          </button>
          <ShareButton epId={ep.id} />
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

      {ep.notes ? <blockquote className="ep-notes">{ep.notes}</blockquote> : null}

      <nav className="eptabs" role="tablist" aria-label="Seções do lançamento">
        {[
          ['faixas', 'Faixas', String(tracks.length)],
          ['arquivos', 'Arquivos', String(versions.length)],
          ['creditos', 'Créditos', `${ctx.tracksWithCredits}/${tracks.length}`],
          ['entrega', 'Entrega', delivery.missing ? '—' : `${deliveryDone}/8`],
          ['lancamento', 'Lançamento', `${launchProgress(ctx, checklist)}/${ITEMS.length}`],
        ].map(([k, label, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {label} <small>{n}</small>
          </button>
        ))}
      </nav>

      <input
        ref={pickRef}
        type="file"
        multiple
        hidden
        accept="audio/*,.wav,.mp3,.m4a,.aac,.flac,.ogg,.aif,.aiff,.wma"
        disabled={!r2}
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {tab === 'arquivos' ? <Files tracks={tracks} versions={versions} r2={r2} previews={previews} previewsMissing={previewsMissing} /> : null}
      {tab === 'creditos' ? <Credits ep={ep} tracks={tracks} credits={credits} run={run} missing={extrasMissing} /> : null}
      {tab === 'entrega' ? (
        <Delivery ep={ep} tracks={tracks} versions={versions} credits={credits} data={delivery.data} trackData={delivery.trackData} r2={r2} coverUrl={coverUrl} missing={delivery.missing} locked={false} />
      ) : null}
      {tab === 'lancamento' ? <Launch ep={ep} ctx={ctx} checklist={checklist} run={run} missing={extrasMissing} /> : null}

      {tab === 'faixas' && track ? (
        <>
          <button type="button" className="linkbtn back" onClick={() => setSelId(null)}>
            ← Faixas
          </button>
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
            queueItems={queueItems}
          />
        </>
      ) : null}

      {tab === 'faixas' && !track ? (
        <>
          <div className="eplist">
            {tracks.length ? (
              tracks.map((t, i) => {
                const vs = versOf(t.id);
                const cur = vs.find((v) => v.id === t.current_version_id) || vs[vs.length - 1];
                const nCom = cur ? comments.filter((c) => c.version_id === cur.id).length : 0;
                return (
                  <div
                    key={t.id}
                    className={`eprow ${over === t.id ? 'over' : ''} ${P?.item?.trackId === t.id ? 'playing' : ''}`}
                    draggable
                    onDragStart={(e) => {
                      dragId.current = t.id;
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', t.id);
                    }}
                    onDragOver={(e) => {
                      if (!dragId.current) return;
                      e.preventDefault();
                      setOver(t.id);
                    }}
                    onDragLeave={() => setOver((o) => (o === t.id ? null : o))}
                    onDrop={(e) => {
                      if (!dragId.current) return;
                      e.preventDefault();
                      setOver(null);
                      moveTo(dragId.current, t.id);
                      dragId.current = null;
                    }}
                    onDragEnd={() => {
                      setOver(null);
                      dragId.current = null;
                    }}
                    onClick={() => setSelId(t.id)}
                  >
                    <button
                      type="button"
                      className="grip"
                      aria-label={`Mudar a ordem de ${t.title}: use as setas para cima e para baixo`}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp') (e.preventDefault(), moveBy(t.id, -1));
                        if (e.key === 'ArrowDown') (e.preventDefault(), moveBy(t.id, 1));
                      }}
                    >
                      <Icon name="grip" size={16} />
                    </button>
                    <span className="num">{String(i + 1).padStart(2, '0')}</span>
                    <div className="grow">
                      <b>{t.title}</b>
                      <span>
                        {cur ? `v${cur.number}${cur.label ? ` · ${cur.label}` : ''}${vs.length > 1 ? ` · ${vs.length} versões` : ''}` : 'sem áudio ainda'}
                      </span>
                    </div>
                    {nCom ? (
                      <span className="ccount" title={`${nCom} comentário${nCom > 1 ? 's' : ''}`}>
                        <Icon name="chat" size={14} /> {nCom}
                      </span>
                    ) : null}
                    <span className="dur mono">{cur?.duration_sec ? fmtTime(cur.duration_sec) : ''}</span>
                    {cur ? (
                      <button
                        type="button"
                        className={`rowplay ${P?.item?.trackId === t.id ? 'on' : ''}`}
                        disabled={!r2}
                        aria-label={P?.item?.trackId === t.id && P.playing ? `Pausar ${t.title}` : `Tocar ${t.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          playTrack(t);
                        }}
                      >
                        <Icon name={P?.item?.trackId === t.id && P.playing ? 'pause' : 'play'} size={16} />
                      </button>
                    ) : (
                      <span className="rowplay none" />
                    )}
                  </div>
                );
              })
            ) : (
              <p className="empty">Nenhuma faixa ainda. Arraste os áudios aqui embaixo ou use “Adicionar faixa”.</p>
            )}
          </div>
          {tracks.length ? <p className="muted small hint">Arraste pela alça ⠿ para mudar a ordem. No teclado, foque na alça e use ↑ ↓.</p> : null}

          <button
            type="button"
            className={`quick ${dropOver ? 'over' : ''} ${!r2 ? 'off' : ''}`}
            onClick={() => r2 && pickRef.current?.click()}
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
          </button>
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
            <input ref={nameRef} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Ou crie uma faixa só com o nome" maxLength={120} aria-label="Nome da nova faixa" />
            <button className="btn pri sm" disabled={!newTitle.trim()}>
              <Icon name="plus" size={14} />
              Adicionar
            </button>
          </form>
        </>
      ) : null}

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
  return peaksFromAudioBuffer(await decodeAudio(ab));
}

function peaksFromAudioBuffer(buf) {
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
      onPhase('Analisando o áudio…', 100);
      const buf = await decodeAudio(await file.arrayBuffer());
      await saveWaveform(r.id, peaksFromAudioBuffer(buf));
      if (needsPreview(file.name, file.size)) {
        try {
          onPhase('Criando a prévia MP3…', 100);
          await uploadPreview(r.id, buf);
        } catch (e) {
          console.error('[prévia]', e?.message);
        }
      }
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

// ---------------------------------------------------------------- faixa

function TrackPanel({ ep, track, versions, ver, pickVersion, comments, me, team, r2, run, setErr, onDeleted, queueItems }) {
  const P = usePlayer();
  const active = Boolean(ver && P?.item?.versionId === ver.id);
  const cur = active ? P.time : 0;
  const playing = active && P.playing;
  const dur = active && P.dur ? P.dur : ver?.duration_sec || 0;
  const loadingUrl = active && P.loading;
  const [peaks, setPeaks] = useState(null);
  const wf = useRef({});
  const [rename, setRename] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'faixa' | 'versao'
  const [up, setUp] = useState(null); // envio em andamento
  const [showUp, setShowUp] = useState(false);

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
      if (!p && (!ver.size_bytes || ver.size_bytes <= PEAK_MAX)) {
        try {
          const u = (await getPlayUrl(ver.id))?.url;
          const res = u ? await fetch(u) : null;
          if (res?.ok) {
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
  }, [ver?.id, r2]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tocar usa o player do app (fica na barra de baixo e continua ao trocar de tela)
  const playFrom = (at = 0) => {
    if (!P || !ver) return;
    const item = { trackId: track.id, versionId: ver.id, title: track.title, epId: ep.id, epTitle: ep.title, duration: ver.duration_sec };
    const base = queueItems || [];
    const items = base.some((q) => q.trackId === track.id) ? base.map((q) => (q.trackId === track.id ? item : q)) : [...base, item];
    P.play(items, items.findIndex((q) => q.trackId === track.id), at);
  };
  const toggle = () => (active ? P.toggle() : playFrom(0));
  const seek = (t, play = false) => {
    if (!active) return playFrom(t);
    P.seek(t);
    if (play && !P.playing) P.toggle();
    return undefined;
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
    const t = withTime && active ? cur : null;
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

  const total = dur;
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
            <button type="button" className="pbtn" onClick={toggle} disabled={!r2} aria-label={playing ? 'Pausar' : 'Tocar'}>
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
                disabled={!r2}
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
            <input value={body} onChange={(e) => setBody(e.target.value)} placeholder={withTime && active ? `Comentar em ${fmtTime(cur)}…` : 'Escreva um comentário…'} maxLength={500} aria-label="Comentário" />
            <button className="btn pri sm" disabled={!body.trim()}>
              Comentar
            </button>
            <label className="chk small muted">
              <input type="checkbox" checked={withTime} onChange={(e) => setWithTime(e.target.checked)} disabled={!active} />
              Marcar o momento da música
            </label>
          </form>
          {verComments.length ? (
            <ul className="clist">
              {verComments.map((c) => (
                <li key={c.id} className={c.done ? 'done' : ''}>
                  {c.time_sec !== null ? (
                    <button type="button" className="tchip" onClick={() => seek(c.time_sec, true)} disabled={!r2} title="Ir para este momento">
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
