'use client';

import { useActionState, useEffect, useState } from 'react';
import Icon from '@/components/icon';
import { createEp } from '@/lib/actions/eps';

export default function NewEp({ team, artists }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(createEp, null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
    };
  }, [open]);

  return (
    <>
      <button type="button" className="btn pri" onClick={() => setOpen(true)}>
        <Icon name="plus" size={16} />
        Novo EP
      </button>
      {open ? (
        <div className="mback">
          <div className="mback-close" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="modal" role="dialog" aria-modal="true" aria-label="Novo lançamento">
            <h2>Novo lançamento</h2>
            <form action={action} className="form">
              {team ? (
                <div className="field full">
                  <label htmlFor="ep-artist">Artista</label>
                  <select id="ep-artist" name="artist_id" required defaultValue="">
                    <option value="" disabled>
                      Escolha o artista
                    </option>
                    {artists.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.stage_name || a.name}
                        {a.role !== 'artist' ? ' (equipe)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className="field full">
                <label htmlFor="ep-title">Nome</label>
                <input id="ep-title" name="title" placeholder="Ex.: Noite Longa" maxLength={120} required autoFocus />
              </div>
              <div className="field full">
                <label htmlFor="ep-kind">Tipo</label>
                <select id="ep-kind" name="kind" defaultValue="EP">
                  <option>EP</option>
                  <option>Single</option>
                  <option>Álbum</option>
                  <option>Mixtape</option>
                </select>
              </div>
              {state?.error ? <p className="err full">{state.error}</p> : null}
              <div className="mact full">
                <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
                  Cancelar
                </button>
                <button className="btn pri" disabled={pending}>
                  {pending ? 'Criando…' : 'Criar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
