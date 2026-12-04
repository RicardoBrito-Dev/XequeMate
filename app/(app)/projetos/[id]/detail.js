'use client';

import { useActionState, useState, useTransition } from 'react';
import Icon from '@/components/icon';
import { addTask, deleteProject, deleteTask, saveProject, setStage, toggleTask } from '@/lib/actions/projetos';
import { STAGES } from '@/lib/projects';
import { fmtDay } from '@/lib/dates';

const nameOf = (p) => p?.stage_name || p?.name || '';

export function Detail({ p, tasks, team, staff, eps, today }) {
  const [state, action, pending] = useActionState(saveProject, null);
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [ask, setAsk] = useState(false);
  const run = (fn) =>
    start(async () => {
      const r = await fn();
      setErr(r?.error || '');
    });
  const done = tasks.filter((t) => t.done).length;
  const idx = STAGES.findIndex(([k]) => k === p.stage);

  return (
    <div className="stack">
      <nav className="stepper" aria-label="Etapas do projeto">
        {STAGES.map(([k, label], i) => (
          <button
            key={k}
            type="button"
            className={`${i < idx ? 'past' : ''} ${i === idx ? 'now' : ''}`}
            disabled={!team || busy || i === idx}
            aria-current={i === idx ? 'step' : undefined}
            onClick={() => run(() => setStage(p.id, k))}
          >
            <span className="n">{i + 1}</span>
            {label}
          </button>
        ))}
      </nav>
      {err ? <p className="err">{err}</p> : null}

      <section className="card stack">
        <div className="card-h">
          <h2>Tarefas</h2>
          <span className="mono muted">
            {done}/{tasks.length}
          </span>
        </div>
        {tasks.length ? (
          <>
            <div className="prog big">
              <i style={{ width: `${(done / tasks.length) * 100}%` }} />
            </div>
            <ul className="check-list">
              {tasks.map((t) => (
                <li key={t.id} className={t.done ? 'on' : ''}>
                  <button type="button" className="ck" disabled={!team || busy} aria-pressed={t.done} onClick={() => run(() => toggleTask(p.id, t.id, !t.done))}>
                    <span className="box">{t.done ? <Icon name="check" size={14} /> : null}</span>
                    <span className="lbl">{t.title}</span>
                    {t.due_date ? <span className={`small ${!t.done && t.due_date < today ? 'err' : 'muted'}`}>{fmtDay(t.due_date)}</span> : null}
                  </button>
                  {team ? (
                    <button type="button" className="iconbtn" aria-label={`Remover ${t.title}`} disabled={busy} onClick={() => run(() => deleteTask(p.id, t.id))}>
                      <Icon name="trash" size={14} />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="empty">{team ? 'Nenhuma tarefa ainda. Adicione abaixo.' : 'O estúdio ainda não adicionou tarefas.'}</p>
        )}
        {team ? (
          <form
            className="taskadd"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim()) return;
              const [t, d] = [title, due];
              setTitle('');
              setDue('');
              run(() => addTask(p.id, t, d));
            }}
          >
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nova tarefa" maxLength={140} aria-label="Nova tarefa" />
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Prazo da tarefa" />
            <button className="btn sm" disabled={busy || !title.trim()}>
              Adicionar
            </button>
          </form>
        ) : null}
      </section>

      {team ? (
        <form action={action} className="card form">
          <input type="hidden" name="id" value={p.id} />
          <div className="card-h full">
            <h2>Detalhes</h2>
          </div>
          <div className="field full">
            <label htmlFor="pj-t">Nome</label>
            <input id="pj-t" name="title" defaultValue={p.title} maxLength={120} required />
          </div>
          <div className="field">
            <label htmlFor="pj-d">Prazo final</label>
            <input id="pj-d" name="due_date" type="date" defaultValue={p.due_date || ''} />
          </div>
          <div className="field">
            <label htmlFor="pj-o">Responsável</label>
            <select id="pj-o" name="owner" defaultValue={p.owner_id || ''}>
              <option value="">Ninguém</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {nameOf(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="field full">
            <label htmlFor="pj-e">EP ligado</label>
            <select id="pj-e" name="ep" defaultValue={p.ep_id || ''}>
              <option value="">Nenhum</option>
              {eps.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          </div>
          <div className="field full">
            <label htmlFor="pj-n">Observações</label>
            <textarea id="pj-n" name="notes" rows={4} maxLength={1000} defaultValue={p.notes} />
          </div>
          {state?.error ? <p className="err full">{state.error}</p> : null}
          <div className="mact full">
            <button type="button" className="btn ghost bad" onClick={() => setAsk(true)}>
              Excluir projeto
            </button>
            <button className="btn pri" disabled={pending}>
              {pending ? 'Salvando…' : state?.ok ? 'Salvo ✓' : 'Salvar'}
            </button>
          </div>
          {ask ? (
            <div className="confirm full">
              <span>Excluir este projeto e as tarefas dele? Não dá para desfazer.</span>
              <div className="row-actions">
                <button type="button" className="btn ghost sm" onClick={() => setAsk(false)}>
                  Voltar
                </button>
                <button type="button" className="btn bad sm" disabled={busy} onClick={() => run(() => deleteProject(p.id))}>
                  Sim, excluir
                </button>
              </div>
            </div>
          ) : null}
        </form>
      ) : p.notes ? (
        <section className="card stack">
          <h2 className="h-card">Observações do estúdio</h2>
          <p style={{ whiteSpace: 'pre-wrap' }}>{p.notes}</p>
        </section>
      ) : null}
    </div>
  );
}
