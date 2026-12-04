'use client';

import { useState } from 'react';
import Icon from '@/components/icon';
import { getPlayUrl } from '@/lib/actions/eps';
import { PREVIEW_MAX, buildPreviewFromStorage, needsPreview } from '@/lib/mp3';
import { fmtDay } from '@/lib/dates';

const nameOf = (p) => p?.stage_name || p?.name || '';
function fmtSize(b) {
  if (!b) return '';
  return b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

export default function Files({ tracks, versions, r2, previews = {}, previewsMissing = false }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null); // versão em conversão
  const [pct, setPct] = useState(0);
  const rows = tracks.flatMap((t) =>
    versions
      .filter((v) => v.track_id === t.id)
      .sort((a, b) => a.number - b.number)
      .map((v) => ({ t, v }))
  );
  const get = async (id) => {
    setErr('');
    const r = await getPlayUrl(id, true);
    if (r?.url) window.location.href = r.url;
    else setErr(r?.error || 'Não consegui gerar o link.');
  };
  const todo = rows.filter(({ v }) => !previews[v.id] && needsPreview(v.file_name, v.size_bytes) && (!v.size_bytes || v.size_bytes <= PREVIEW_MAX));
  const build = async (id) => {
    setBusy(id);
    setPct(0);
    try {
      const u = (await getPlayUrl(id, true))?.url;
      if (!u) throw new Error('Não consegui gerar o link do áudio.');
      await buildPreviewFromStorage(id, u, setPct);
    } catch (e) {
      setErr(e?.message || 'Não consegui gerar a prévia.');
      return false;
    } finally {
      setBusy(null);
    }
    return true;
  };
  const buildAll = async () => {
    setErr('');
    for (const { v } of todo) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await build(v.id))) break;
    }
  };
  if (!rows.length) return <p className="empty">Os arquivos de áudio enviados aparecem aqui.</p>;
  return (
    <section className="card stack">
      <div className="card-h">
        <h2>Arquivos</h2>
        <span className="muted small">Todas as versões enviadas, de todas as faixas</span>
      </div>
      {!previewsMissing && todo.length ? (
        <div className="note">
          {todo.length} {todo.length === 1 ? 'arquivo ainda não tem' : 'arquivos ainda não têm'} prévia em MP3 (toca mais rápido no celular).{' '}
          <button type="button" className="btn sm" disabled={Boolean(busy) || !r2} onClick={buildAll}>
            {busy ? `Convertendo… ${Math.round(pct * 100)}%` : 'Gerar prévias'}
          </button>
        </div>
      ) : null}
      {previewsMissing ? <div className="note warn">Para criar prévias em MP3, rode a migração <code>0014_previa_mp3.sql</code> no Supabase e recarregue.</div> : null}
      {err ? <p className="err">{err}</p> : null}
      <ul className="file-list">
        {rows.map(({ t, v }) => (
          <li key={v.id}>
            <div className="grow">
              <b>
                {t.title} <span className="muted">· v{v.number}{v.label ? ` · ${v.label}` : ''}</span>
                {t.current_version_id === v.id ? <i className="star" title="Versão atual"> ★</i> : null}
              </b>
              <span className="muted small">
                {v.file_name}
                {v.size_bytes ? ` · ${fmtSize(v.size_bytes)}` : ''} · {fmtDay(v.created_at.slice(0, 10))}
                {v.author ? ` · ${nameOf(v.author)}` : ''}
                {previews[v.id] ? ` · prévia MP3 ${fmtSize(previews[v.id])}` : ''}
              </span>
            </div>
            <button type="button" className="btn sm" disabled={!r2} onClick={() => get(v.id)}>
              <Icon name="download" size={14} />
              Baixar
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
