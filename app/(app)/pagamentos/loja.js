'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { buyPackage, cancelPurchase, informarIndicacao } from '@/lib/actions/pacotes';

export function BuyPackage({ id, name }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button type="button" className="btn sm" onClick={() => setOpen(true)}>
        Comprar
      </button>
    );
  }
  return (
    <span className="couponbox">
      <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CUPOM (opcional)" maxLength={30} aria-label={`Cupom para ${name}`} />
      <button
        type="button"
        className="btn pri sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await buyPackage(id, code);
            setErr(r?.error || '');
            if (r?.ok) setOpen(false);
          })
        }
      >
        {pending ? 'Pedindo…' : 'Confirmar pedido'}
      </button>
      <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>
        Voltar
      </button>
      {err ? <span className="err small">{err}</span> : null}
    </span>
  );
}

export function CancelPurchase({ id }) {
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="pay-free">
      <button
        type="button"
        className="btn ghost sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await cancelPurchase(id);
            setErr(r?.error || '');
          })
        }
      >
        Cancelar pedido
      </button>
      {err ? <span className="err small">{err}</span> : null}
    </span>
  );
}

export function ReferralCard({ code, hasReferrer, bonus, earned }) {
  const [copied, setCopied] = useState(false);
  const [state, action, pending] = useActionState(informarIndicacao, null);
  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      /* o código fica visível para copiar à mão */
    }
  };
  return (
    <section className="card stack">
      <div className="card-h">
        <h2>Indique um amigo</h2>
      </div>
      <p className="muted small">
        Passe o seu código para outro artista. Quando ele fizer o primeiro pagamento no estúdio, você ganha {bonus ? `${bonus}h` : 'horas'} de gravação.
        {earned ? ` Você já ganhou ${earned}h.` : ''}
      </p>
      <div className="refcode">
        <b className="mono">{code}</b>
        <button type="button" className="btn sm" onClick={copy}>
          {copied ? 'Copiado!' : 'Copiar código'}
        </button>
      </div>
      {!hasReferrer && !state?.ok ? (
        <form action={action} className="couponbox">
          <input name="code" placeholder="Código de quem te indicou" maxLength={20} aria-label="Código de quem te indicou" />
          <button className="btn sm" disabled={pending}>
            {pending ? 'Salvando…' : 'Usar código'}
          </button>
          {state?.error ? <span className="err small">{state.error}</span> : null}
        </form>
      ) : (
        <p className="muted small">{hasReferrer || state?.ok ? 'Você foi indicado por um amigo: ele ganha as horas quando você pagar pela primeira vez.' : ''}</p>
      )}
    </section>
  );
}
