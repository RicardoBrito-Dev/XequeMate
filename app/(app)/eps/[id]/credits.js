'use client';

import { useState } from 'react';
import Icon from '@/components/icon';
import { addCredit, deleteCredit } from '@/lib/actions/lancamento';

export const ROLES = ['Artista principal', 'Participação', 'Compositor', 'Letrista', 'Produtor', 'Beatmaker', 'Engenheiro de gravação', 'Engenheiro de mixagem', 'Masterização', 'Arranjo', 'Instrumentista'];

function TrackCredits({ ep, track, list, run, disabled }) {
  const [role, setRole] = useState('');
  const [name, setName] = useState('');
  const [split, setSplit] = useState('');
  const total = list.reduce((s, c) => s + (Number(c.split) || 0), 0);
  const hasSplit = list.some((c) => c.split !== null);
  const submit = (e) => {
    e.preventDefault();
    if (!role.trim() || !name.trim()) return;
    const [r, n, s] = [role, name, split];
    setName('');
    setSplit('');
    run(() => addCredit(ep.id, track.id, r, n, s));
  };
  return (
    <section className="card cred">
      <div className="card-h">
        <h2>{track.title}</h2>
        <span className="muted small">{list.length ? `${list.length} crédito${list.length > 1 ? 's' : ''}` : 'sem créditos'}</span>
      </div>
      {list.length ? (
        <ul className="cred-list">
          {list.map((c) => (
            <li key={c.id}>
              <span className="cred-role">{c.role}</span>
              <b>{c.name}</b>
              <span className="mono muted">{c.split !== null ? `${Number(c.split).toLocaleString('pt-BR')}%` : ''}</span>
              <button type="button" className="iconbtn" aria-label={`Remover ${c.name}`} disabled={disabled} onClick={() => run(() => deleteCredit(ep.id, c.id))}>
                <Icon name="trash" size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {hasSplit && Math.abs(total - 100) > 0.01 ? <p className="note warn small">As divisões somam {total.toLocaleString('pt-BR')}%. O ideal é fechar em 100%.</p> : null}
      <form className="cred-form" onSubmit={submit}>
        <input list="cred-roles" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Função" maxLength={40} aria-label="Função" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome" maxLength={80} aria-label="Nome" />
        <input value={split} onChange={(e) => setSplit(e.target.value)} placeholder="%" inputMode="decimal" aria-label="Divisão em %" className="cred-pct" />
        <button className="btn pri sm" disabled={disabled || !role.trim() || !name.trim()}>
          <Icon name="plus" size={14} />
          Adicionar
        </button>
      </form>
    </section>
  );
}

export default function Credits({ ep, tracks, credits, run, missing }) {
  if (missing) return <div className="note warn">Para usar os créditos, rode a migração <code>0008_creditos_lancamento.sql</code> no SQL Editor do Supabase e recarregue.</div>;
  if (!tracks.length) return <p className="empty">Adicione as faixas para preencher os créditos.</p>;
  return (
    <div className="stack">
      <datalist id="cred-roles">
        {ROLES.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <p className="muted small">Quem fez o quê em cada faixa. A divisão (%) é opcional e serve para combinar os direitos.</p>
      {tracks.map((t) => (
        <TrackCredits key={t.id} ep={ep} track={t} list={credits.filter((c) => c.track_id === t.id)} run={run} />
      ))}
    </div>
  );
}
