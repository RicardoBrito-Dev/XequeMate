'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import Icon from '@/components/icon';
import ModalButton from '@/components/modal';
import { deleteCupom, saveCupom, saveReferralHours, setCupomActive } from '@/lib/actions/pacotes';

const SCOPE = { sessoes: 'só sessões', pacotes: 'só pacotes', tudo: 'sessões e pacotes' };

function Form({ c, onClose }) {
  const [state, action, pending] = useActionState(saveCupom, null);
  useEffect(() => {
    if (state?.ok) onClose();
  }, [state, onClose]);
  return (
    <form action={action} className="form">
      <input type="hidden" name="id" value={c?.id || ''} />
      <div className="field full">
        <label htmlFor="cp-code">Código</label>
        <input id="cp-code" name="code" defaultValue={c?.code || ''} placeholder="Ex.: BEMVINDO10" maxLength={30} required autoFocus style={{ textTransform: 'uppercase' }} />
      </div>
      <div className="field">
        <label htmlFor="cp-kind">Tipo</label>
        <select id="cp-kind" name="kind" defaultValue={c?.kind || 'percent'}>
          <option value="percent">Porcentagem (%)</option>
          <option value="valor">Valor fixo (R$)</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="cp-amount">Desconto</label>
        <input id="cp-amount" name="amount" type="number" min="0.01" step="0.01" inputMode="decimal" defaultValue={c ? Number(c.amount) : ''} required />
      </div>
      <div className="field">
        <label htmlFor="cp-scope">Vale para</label>
        <select id="cp-scope" name="scope" defaultValue={c?.scope || 'tudo'}>
          <option value="tudo">Sessões e pacotes</option>
          <option value="sessoes">Só sessões</option>
          <option value="pacotes">Só pacotes</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="cp-max">Limite de usos (opcional)</label>
        <input id="cp-max" name="max_uses" type="number" min="1" step="1" inputMode="numeric" defaultValue={c?.max_uses ?? ''} placeholder="Sem limite" />
      </div>
      <div className="field">
        <label htmlFor="cp-until">Vale até (opcional)</label>
        <input id="cp-until" name="valid_until" type="date" defaultValue={c?.valid_until || ''} />
      </div>
      <div className="field">
        <label htmlFor="cp-active">Situação</label>
        <select id="cp-active" name="active" defaultValue={String(c?.active ?? true)}>
          <option value="true">Ativo</option>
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

export function CupomModal({ c, children, className = 'btn sm' }) {
  return (
    <ModalButton label={children} title={c ? 'Editar cupom' : 'Novo cupom'} className={className}>
      {(close) => <Form c={c} onClose={close} />}
    </ModalButton>
  );
}

export function CupomRow({ c, today }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState('');
  const run = (fn) =>
    start(async () => {
      const r = await fn();
      setErr(r?.error || '');
      setAsk(false);
    });
  const expired = c.valid_until && c.valid_until < today;
  const used = c.max_uses ? `${c.uses}/${c.max_uses} usos` : `${c.uses} ${c.uses === 1 ? 'uso' : 'usos'}`;
  const off = !c.active || expired || (c.max_uses && c.uses >= c.max_uses);
  return (
    <li className={`svc-card ${off ? 'paused' : ''}`}>
      <div className="svc-main">
        <b className="mono">{c.code}</b>
        <span className="muted small">
          {SCOPE[c.scope]} · {used}
          {c.valid_until ? ` · até ${c.valid_until.split('-').reverse().join('/')}` : ''}
        </span>
        {expired ? <span className="pill bad">vencido</span> : !c.active ? <span className="pill">pausado</span> : null}
      </div>
      <div className="svc-price">
        <b className="mono">{c.kind === 'percent' ? `${Number(c.amount)}%` : `R$ ${Number(c.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}</b>
        <span className="muted small">de desconto</span>
      </div>
      <div className="svc-act">
        <CupomModal c={c}>
          <Icon name="edit" size={14} />
          Editar
        </CupomModal>
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(() => setCupomActive(c.id, !c.active))}>
          {c.active ? 'Pausar' : 'Ativar'}
        </button>
        <button type="button" className="btn ghost sm bad" disabled={pending} onClick={() => setAsk(true)} aria-label={`Excluir ${c.code}`}>
          <Icon name="trash" size={14} />
        </button>
      </div>
      {ask ? (
        <div className="confirm">
          <span>Excluir o cupom {c.code}? Descontos já dados continuam valendo.</span>
          <div className="row-actions">
            <button type="button" className="btn ghost sm" onClick={() => setAsk(false)}>
              Voltar
            </button>
            <button type="button" className="btn bad sm" disabled={pending} onClick={() => run(() => deleteCupom(c.id))}>
              Sim, excluir
            </button>
          </div>
        </div>
      ) : null}
      {err ? <p className="err">{err}</p> : null}
    </li>
  );
}

export function ReferralHours({ hours }) {
  const [state, action, pending] = useActionState(saveReferralHours, null);
  return (
    <form action={action} className="refhours">
      <div className="rh-text">
        <b>Bônus de indicação</b>
        <span className="muted small">Horas de gravação que quem indica ganha quando o indicado paga pela primeira vez.</span>
      </div>
      <div className="rh-ctl">
        <label className="numbox">
          <input name="hours" type="number" min="0" max="100" step="1" inputMode="numeric" defaultValue={hours ?? 2} aria-label="Horas de bônus de indicação" />
          <span>horas</span>
        </label>
        <button className="btn sm" disabled={pending}>
          {pending ? 'Salvando…' : state?.ok ? 'Salvo ✓' : 'Salvar'}
        </button>
      </div>
      {state?.error ? <p className="err small rh-err">{state.error}</p> : null}
    </form>
  );
}
