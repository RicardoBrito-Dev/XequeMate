'use client';

import { useActionState, useState, useTransition } from 'react';
import ModalButton from '@/components/modal';
import { createProject, setStage } from '@/lib/actions/projetos';
import { STAGES } from '@/lib/projects';

const nameOf = (p) => p?.stage_name || p?.name || '';

function Form({ artists, eps, staff, me, onClose }) {
  const [state, action, pending] = useActionState(createProject, null);
  const [artist, setArtist] = useState('');
  const list = eps.filter((e) => e.artist_id === artist);
  if (!artists.length) return <p className="muted">Convide um artista primeiro, em Pessoas.</p>;
  return (
    <form action={action} className="form">
      <div className="field full">
        <label htmlFor="np-t">Nome do projeto</label>
        <input id="np-t" name="title" maxLength={120} placeholder="Ex.: EP Verão 2027" required autoFocus />
      </div>
      <div className="field">
        <label htmlFor="np-a">Artista</label>
        <select id="np-a" name="artist" required value={artist} onChange={(e) => setArtist(e.target.value)}>
          <option value="">Escolher…</option>
          {artists.map((a) => (
            <option key={a.id} value={a.id}>
              {nameOf(a)}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="np-e">EP ligado (opcional)</label>
        <select id="np-e" name="ep" disabled={!list.length} defaultValue="">
          <option value="">{list.length ? 'Nenhum' : artist ? 'Sem EPs' : 'Escolha o artista'}</option>
          {list.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="np-d">Prazo final (opcional)</label>
        <input id="np-d" name="due_date" type="date" />
      </div>
      <div className="field">
        <label htmlFor="np-o">Responsável</label>
        <select id="np-o" name="owner" defaultValue={staff.some((s) => s.id === me) ? me : ''}>
          <option value="">Ninguém</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {nameOf(s)}
            </option>
          ))}
        </select>
      </div>
      <div className="field full">
        <label htmlFor="np-n">Observações (opcional)</label>
        <textarea id="np-n" name="notes" rows={3} maxLength={1000} />
      </div>
      <label className="check full">
        <input type="checkbox" name="defaults" defaultChecked /> Criar a lista de tarefas padrão (briefing, gravação, edição, mix, master e entrega)
      </label>
      {state?.error ? <p className="err full">{state.error}</p> : null}
      <div className="mact full">
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn pri" disabled={pending}>
          {pending ? 'Criando…' : 'Criar projeto'}
        </button>
      </div>
    </form>
  );
}

export function NewProject({ artists, eps, staff, me, children }) {
  return (
    <ModalButton label={children} title="Novo projeto" className="btn pri">
      {(close) => <Form artists={artists} eps={eps} staff={staff} me={me} onClose={close} />}
    </ModalButton>
  );
}

// Passa o projeto para a etapa anterior / seguinte
export function Mover({ id, stage }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const i = STAGES.findIndex(([k]) => k === stage);
  const go = (to) =>
    start(async () => {
      const r = await setStage(id, STAGES[to][0]);
      setErr(r?.error || '');
    });
  return (
    <div className="pc-move">
      <button type="button" className="btn ghost sm" disabled={pending || i <= 0} onClick={() => go(i - 1)} aria-label="Voltar etapa">
        ←
      </button>
      <button type="button" className="btn ghost sm" disabled={pending || i >= STAGES.length - 1} onClick={() => go(i + 1)} aria-label="Avançar etapa">
        {i < STAGES.length - 2 ? `${STAGES[i + 1][1]} →` : 'Concluir →'}
      </button>
      {err ? <span className="err small">{err}</span> : null}
    </div>
  );
}
