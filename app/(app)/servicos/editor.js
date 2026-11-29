'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import Icon from '@/components/icon';
import { deleteServico, saveServico, setServicoActive } from '@/lib/actions/servicos';

const UNIT_LABEL = { hora: 'por hora', fixo: 'valor fixo', faixa: 'por faixa' };

function Form({ s, categories, onClose }) {
  const [state, action, pending] = useActionState(saveServico, null);
  useEffect(() => {
    if (state?.ok) onClose();
  }, [state, onClose]);
  return (
    <form action={action} className="form">
      <input type="hidden" name="id" value={s?.id || ''} />
      <div className="field full">
        <label htmlFor="sv-name">Nome</label>
        <input id="sv-name" name="name" defaultValue={s?.name || ''} placeholder="Ex.: Mixagem" maxLength={60} required autoFocus />
      </div>
      <div className="field">
        <label htmlFor="sv-price">Preço (R$)</label>
        <input id="sv-price" name="price" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={s ? Number(s.price_per_hour) : ''} placeholder="0" required />
      </div>
      <div className="field">
        <label htmlFor="sv-unit">Cobrança</label>
        <select id="sv-unit" name="unit" defaultValue={s?.unit || 'hora'}>
          <option value="hora">Por hora (aparece na agenda)</option>
          <option value="fixo">Valor fixo (pacote)</option>
          <option value="faixa">Por faixa</option>
        </select>
      </div>
      <div className="field full">
        <label htmlFor="sv-cat">Categoria (opcional)</label>
        <input id="sv-cat" name="category" list="sv-cats" defaultValue={s?.category || ''} placeholder="Ex.: Estúdio, Pós-produção, Pacotes" maxLength={40} />
        <datalist id="sv-cats">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
      <div className="field full">
        <label htmlFor="sv-desc">Descrição (opcional)</label>
        <input id="sv-desc" name="description" defaultValue={s?.description || ''} placeholder="O que está incluso" maxLength={400} />
      </div>
      <div className="field full">
        <label htmlFor="sv-active">Situação</label>
        <select id="sv-active" name="active" defaultValue={String(s?.active ?? true)}>
          <option value="true">Ativo</option>
          <option value="false">Pausado (some da agenda e da lista dos artistas)</option>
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

export function ServicoModal({ s, categories, children, className = 'btn pri' }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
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
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open ? (
        <div className="mback">
          <div className="mback-close" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="modal" role="dialog" aria-modal="true" aria-label={s ? 'Editar serviço' : 'Novo serviço'}>
            <h2>{s ? 'Editar serviço' : 'Novo serviço'}</h2>
            <Form s={s} categories={categories} onClose={() => setOpen(false)} />
          </div>
        </div>
      ) : null}
    </>
  );
}

export function Row({ s, price, categories }) {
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
    <li className={`svc-card ${s.active ? '' : 'paused'}`}>
      <div className="svc-main">
        <b>{s.name}</b>
        {s.description ? <span className="muted small">{s.description}</span> : null}
        {!s.active ? <span className="pill">pausado</span> : null}
      </div>
      <div className="svc-price">
        <b className="mono">{price}</b>
        <span className="muted small">{UNIT_LABEL[s.unit] || 'por hora'}</span>
      </div>
      <div className="svc-act">
        <ServicoModal s={s} categories={categories} className="btn sm">
          <Icon name="edit" size={14} />
          Editar
        </ServicoModal>
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(() => setServicoActive(s.id, !s.active))}>
          {s.active ? 'Pausar' : 'Ativar'}
        </button>
        <button type="button" className="btn ghost sm bad" disabled={pending} onClick={() => setAsk(true)} aria-label={`Excluir ${s.name}`}>
          <Icon name="trash" size={14} />
        </button>
      </div>
      {ask ? (
        <div className="confirm">
          <span>Excluir “{s.name}”? As sessões antigas continuam, só ficam sem o nome do serviço. Se for só tirar de uso, prefira Pausar.</span>
          <div className="row-actions">
            <button type="button" className="btn ghost sm" onClick={() => setAsk(false)}>
              Voltar
            </button>
            <button type="button" className="btn bad sm" disabled={pending} onClick={() => run(() => deleteServico(s.id))}>
              Sim, excluir
            </button>
          </div>
        </div>
      ) : null}
      {err ? <p className="err">{err}</p> : null}
    </li>
  );
}
