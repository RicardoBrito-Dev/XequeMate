'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/icon';
import { savePix, setPayment } from '@/lib/actions/financeiro';
import { setPurchasePayment, quitarComPacote } from '@/lib/actions/pacotes';

export function MonthSelect({ value, options }) {
  const router = useRouter();
  const i = options.findIndex(([v]) => v === value);
  const go = (v) => router.push(`/financeiro?mes=${v}`);
  return (
    <div className="monthbar" role="group" aria-label="Mês">
      <button type="button" className="mb-arrow" aria-label="Mês anterior" disabled={i <= 0} onClick={() => go(options[i - 1][0])}>
        <Icon name="left" size={16} />
      </button>
      <label className="mb-label">
        <span>{options[i]?.[1] || value}</span>
        <select value={value} onChange={(e) => go(e.target.value)} aria-label="Escolher o mês">
          {options.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="mb-arrow" aria-label="Próximo mês" disabled={i < 0 || i >= options.length - 1} onClick={() => go(options[i + 1][0])}>
        <Icon name="right" size={16} />
      </button>
    </div>
  );
}

export function PayAction({ id, status, compact = false }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const go = (to) =>
    start(async () => {
      const r = await setPayment(id, to);
      setErr(r?.error || '');
    });
  return (
    <span className="payact">
      {status === 'pago' ? (
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => go('aberto')}>
          Desfazer
        </button>
      ) : (
        <button type="button" className={compact ? 'btn sm ok' : 'btn sm'} disabled={pending} onClick={() => go('pago')}>
          {status === 'informado' ? 'Confirmar recebimento' : 'Marcar pago'}
        </button>
      )}
      {err ? <span className="err small">{err}</span> : null}
    </span>
  );
}

export function PixModal({ cfg, children, className = 'btn' }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(savePix, null);
  useEffect(() => {
    if (state?.ok) setOpen(false);
  }, [state]);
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
          <div className="modal" role="dialog" aria-modal="true" aria-label="Configurar Pix">
            <h2>Configurar Pix</h2>
            <p className="muted small">Os artistas veem o QR Code e o “copia e cola” com o valor de cada sessão. O dinheiro vai direto para a sua conta; você confirma o recebimento aqui no Financeiro.</p>
            <form action={action} className="form">
              <div className="field full">
                <label htmlFor="px-key">Chave Pix</label>
                <input id="px-key" name="pix_key" defaultValue={cfg?.pix_key || ''} placeholder="CPF/CNPJ, e-mail, +5511999999999 ou chave aleatória" maxLength={90} required autoFocus />
              </div>
              <div className="field">
                <label htmlFor="px-name">Nome de quem recebe</label>
                <input id="px-name" name="pix_name" defaultValue={cfg?.pix_name || ''} placeholder="Xeque Mate Studio" maxLength={25} required />
              </div>
              <div className="field">
                <label htmlFor="px-city">Cidade</label>
                <input id="px-city" name="pix_city" defaultValue={cfg?.pix_city || ''} placeholder="São Paulo" maxLength={15} required />
              </div>
              {state?.error ? <p className="err full">{state.error}</p> : null}
              <div className="mact full">
                <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
                  Cancelar
                </button>
                <button className="btn pri" disabled={pending}>
                  {pending ? 'Salvando…' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}

// Confirma / desfaz o pagamento de um pacote
export function PurchaseAction({ id, status, compact = false }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const go = (to) =>
    start(async () => {
      const r = await setPurchasePayment(id, to);
      setErr(r?.error || '');
    });
  return (
    <span className="payact">
      {status === 'pago' ? (
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => go('aberto')}>
          Desfazer
        </button>
      ) : (
        <button type="button" className={compact ? 'btn sm ok' : 'btn sm'} disabled={pending} onClick={() => go('pago')}>
          {status === 'informado' ? 'Confirmar recebimento' : 'Marcar pago'}
        </button>
      )}
      {err ? <span className="err small">{err}</span> : null}
    </span>
  );
}

// Quita a sessão com horas de um pacote já pago
export function UsePackage({ bookingId, options }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(options[0]?.id || '');
  if (!options.length) return null;
  return (
    <span className="usepkg">
      {options.length > 1 ? (
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Qual pacote usar">
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      ) : null}
      <button
        type="button"
        className="btn ghost sm"
        disabled={pending}
        title={options.find((o) => o.id === pick)?.label}
        onClick={() =>
          start(async () => {
            const r = await quitarComPacote(bookingId, pick);
            setErr(r?.error || '');
          })
        }
      >
        Usar pacote
      </button>
      {err ? <span className="err small">{err}</span> : null}
    </span>
  );
}
