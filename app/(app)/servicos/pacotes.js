'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import Icon from '@/components/icon';
import ModalButton from '@/components/modal';
import { deletePacote, savePacote, setPacoteActive } from '@/lib/actions/pacotes';

function Form({ k, onClose }) {
  const [state, action, pending] = useActionState(savePacote, null);
  useEffect(() => {
    if (state?.ok) onClose();
  }, [state, onClose]);
  return (
    <form action={action} className="form">
      <input type="hidden" name="id" value={k?.id || ''} />
      <div className="field full">
        <label htmlFor="pk-name">Nome</label>
        <input id="pk-name" name="name" defaultValue={k?.name || ''} placeholder="Ex.: EP 4 faixas" maxLength={60} required autoFocus />
      </div>
      <div className="field">
        <label htmlFor="pk-price">Preço (R$)</label>
        <input id="pk-price" name="price" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={k ? Number(k.price) : ''} required />
      </div>
      <div className="field">
        <label htmlFor="pk-hours">Horas de gravação (opcional)</label>
        <input id="pk-hours" name="hours" type="number" min="1" max="500" step="1" inputMode="numeric" defaultValue={k?.hours ?? ''} placeholder="Ex.: 10" />
      </div>
      <p className="muted small full">Com horas: depois que o pagamento é confirmado, viram crédito e você usa nas sessões do artista. Sem horas: é um pacote fechado (ex.: mix + master).</p>
      <div className="field full">
        <label htmlFor="pk-desc">Descrição (opcional)</label>
        <input id="pk-desc" name="description" defaultValue={k?.description || ''} placeholder="O que está incluso" maxLength={400} />
      </div>
      <div className="field full">
        <label htmlFor="pk-active">Situação</label>
        <select id="pk-active" name="active" defaultValue={String(k?.active ?? true)}>
          <option value="true">Ativo (artistas podem comprar)</option>
          <option value="false">Pausado</option>
        </select>
      </div>
      {state?.error ? <p className="err full">{state.error}</p> : null}
      <div className="mact full">
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn pri" disabled={pending}>
          {pending ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </form>
  );
}

export function PacoteModal({ k, children, className = 'btn pri' }) {
  return (
    <ModalButton label={children} title={k ? 'Editar pacote' : 'Novo pacote'} className={className}>
      {(close) => <Form k={k} onClose={close} />}
    </ModalButton>
  );
}

export function PacoteRow({ k, price }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState('');
  const run = (fn) =>
    start(async () => {
      const r = await fn();
      setErr(r?.error || '');
      setAsk(false);
    });
  return (
    <li className={`svc-card ${k.active ? '' : 'paused'}`}>
      <div className="svc-main">
        <b>{k.name}</b>
        {k.description ? <span className="muted small">{k.description}</span> : null}
        {!k.active ? <span className="pill">pausado</span> : null}
      </div>
      <div className="svc-price">
        <b className="mono">{price}</b>
        <span className="muted small">{k.hours ? `${k.hours}h de gravação` : 'pacote fechado'}</span>
      </div>
      <div className="svc-act">
        <PacoteModal k={k} className="btn sm">
          <Icon name="edit" size={14} />
          Editar
        </PacoteModal>
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(() => setPacoteActive(k.id, !k.active))}>
          {k.active ? 'Pausar' : 'Ativar'}
        </button>
        <button type="button" className="btn ghost sm bad" disabled={pending} onClick={() => setAsk(true)} aria-label={`Excluir ${k.name}`}>
          <Icon name="trash" size={14} />
        </button>
      </div>
      {ask ? (
        <div className="confirm">
          <span>Excluir “{k.name}”? Compras já feitas continuam valendo. Para só tirar de venda, prefira Pausar.</span>
          <div className="row-actions">
            <button type="button" className="btn ghost sm" onClick={() => setAsk(false)}>
              Voltar
            </button>
            <button type="button" className="btn bad sm" disabled={pending} onClick={() => run(() => deletePacote(k.id))}>
              Sim, excluir
            </button>
          </div>
        </div>
      ) : null}
      {err ? <p className="err">{err}</p> : null}
    </li>
  );
}
