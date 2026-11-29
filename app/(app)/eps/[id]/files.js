'use client';

import { useState } from 'react';
import Icon from '@/components/icon';
import { getPlayUrl } from '@/lib/actions/eps';
import { fmtDay } from '@/lib/dates';

const nameOf = (p) => p?.stage_name || p?.name || '';
function fmtSize(b) {
  if (!b) return '';
  return b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

export default function Files({ tracks, versions, r2 }) {
  const [err, setErr] = useState('');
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
  if (!rows.length) return <p className="empty">Os arquivos de áudio enviados aparecem aqui.</p>;
  return (
    <section className="card stack">
      <div className="card-h">
        <h2>Arquivos</h2>
        <span className="muted small">Todas as versões enviadas, de todas as faixas</span>
      </div>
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
