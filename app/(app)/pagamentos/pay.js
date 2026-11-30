'use client';

import { useEffect, useState, useTransition } from 'react';
import { reportPayment } from '@/lib/actions/financeiro';
import { applyCoupon, reportPurchase } from '@/lib/actions/pacotes';

export default function PixPay({ id, payload, amount, kind = 'booking', coupon = false }) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open || qr) return;
    import('qrcode')
      .then((m) => (m.default || m).toDataURL(payload, { margin: 1, width: 260, errorCorrectionLevel: 'M' }))
      .then(setQr)
      .catch(() => setErr('Não consegui desenhar o QR Code. Use o copia e cola.'));
  }, [open, qr, payload]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr('Não consegui copiar. Selecione o código e copie à mão.');
    }
  };

  const report = () =>
    start(async () => {
      const r = await (kind === 'purchase' ? reportPurchase(id) : reportPayment(id));
      setErr(r?.error || '');
    });

  if (!payload) {
    // valor zerado por cupom: não há Pix a pagar, só avisar o estúdio
    return (
      <span className="pay-free">
        <button type="button" className="btn pri sm" disabled={pending} onClick={report}>
          {pending ? 'Avisando…' : 'Avisar o estúdio'}
        </button>
        {err ? <span className="err small">{err}</span> : null}
      </span>
    );
  }
  if (!open) {
    return (
      <span className="pay-open">
        <button type="button" className="btn pri sm" onClick={() => setOpen(true)}>
          Pagar com Pix
        </button>
        {coupon ? <CouponBox id={id} kind={kind} /> : null}
      </span>
    );
  }
  return (
    <div className="pixbox">
      <div className="pix-qr">{qr ? <img src={qr} alt="QR Code do Pix" width="200" height="200" /> : <span className="muted small">Gerando QR Code…</span>}</div>
      <div className="pix-info">
        <b>{amount}</b>
        <span className="muted small">Abra o app do seu banco, escolha Pix e leia o QR Code, ou use o copia e cola.</span>
        <textarea readOnly rows={3} value={payload} onFocus={(e) => e.target.select()} aria-label="Pix copia e cola" />
        <div className="row-actions">
          <button type="button" className="btn sm" onClick={copy}>
            {copied ? 'Copiado!' : 'Copiar código'}
          </button>
          <button
            type="button"
            className="btn pri sm"
            disabled={pending}
            onClick={report}
          >
            {pending ? 'Avisando…' : 'Já paguei'}
          </button>
          <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>
            Fechar
          </button>
        </div>
        {err ? <p className="err small">{err}</p> : null}
      </div>
    </div>
  );
}

// Campo de cupom (sessão ou pacote em aberto)
export function CouponBox({ id, kind }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>
        Tenho um cupom
      </button>
    );
  }
  return (
    <span className="couponbox">
      <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CÓDIGO" maxLength={30} aria-label="Código do cupom" autoFocus />
      <button
        type="button"
        className="btn sm"
        disabled={pending || !code.trim()}
        onClick={() =>
          start(async () => {
            const r = await applyCoupon(id, code);
            setErr(r?.error || '');
            if (r?.ok) setOpen(false);
          })
        }
      >
        {pending ? 'Aplicando…' : 'Aplicar'}
      </button>
      {err ? <span className="err small">{err}</span> : null}
    </span>
  );
}
