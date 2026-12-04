'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/icon';
import ModalButton from '@/components/modal';
import { pixPayload } from '@/lib/pix';
const cents = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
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

// Cobrança avulsa: o admin gera o QR / copia e cola de um valor para mostrar ou mandar a quem vai pagar
// `target` ({ kind: 'booking' | 'purchase', id }) liga a cobrança a uma linha: o valor já vem preenchido e
// depois de receber dá para marcar como pago ali mesmo.
export function ChargeModal({ cfg, className = 'btn pri', children, amount = '', who = '', target = null, title = 'Gerar cobrança Pix' }) {
  return (
    <ModalButton label={children} title={title} className={className}>
      {(close) => <ChargeForm cfg={cfg} close={close} presetAmount={amount} presetWho={who} target={target} />}
    </ModalButton>
  );
}

function ChargeForm({ cfg, close, presetAmount, presetWho, target }) {
  const [amount, setAmount] = useState(presetAmount);
  const [who, setWho] = useState(presetWho);
  const [paying, startPay] = useTransition();
  const markPaid = () =>
    startPay(async () => {
      const r = target.kind === 'purchase' ? await setPurchasePayment(target.id, 'pago') : await setPayment(target.id, 'pago');
      if (r?.error) setErr(r.error);
      else close();
    });
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');

  const value = Math.round(Number(String(amount).replace(/\./g, '').replace(',', '.')) * 100) / 100;
  const ok = Number.isFinite(value) && value > 0 && value < 1000000;
  const payload = ok && cfg?.pix_key ? pixPayload({ key: cfg.pix_key, name: cfg.pix_name, city: cfg.pix_city, amount: value }) : '';

  useEffect(() => {
    if (!payload) {
      setQr('');
      return;
    }
    let live = true;
    import('qrcode')
      .then((m) => (m.default || m).toDataURL(payload, { margin: 1, width: 260, errorCorrectionLevel: 'M' }))
      .then((u) => live && setQr(u))
      .catch(() => live && setErr('Não consegui desenhar o QR Code. Use o copia e cola.'));
    return () => {
      live = false;
    };
  }, [payload]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr('Não consegui copiar. Selecione o código e copie à mão.');
    }
  };
  const text = `Pix para ${cfg?.pix_name || 'o estúdio'}${who ? ` (${who})` : ''}: ${cents(value)}\n\nCopia e cola:\n${payload}`;

  if (!cfg?.pix_key) return <p className="muted small">Cadastre a chave Pix primeiro (botão Configurar Pix).</p>;
  return (
    <div className="form">
      <div className="field">
        <label htmlFor="ch-val">Valor (R$)</label>
        <input id="ch-val" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus={!presetAmount} readOnly={Boolean(target)} />
      </div>
      <div className="field">
        <label htmlFor="ch-who">Para quem (opcional)</label>
        <input id="ch-who" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Nome do artista" maxLength={60} />
      </div>
      {payload ? (
        <div className="pixbox full">
          <div className="pix-qr">{qr ? <img src={qr} alt="QR Code do Pix" width="200" height="200" /> : <span className="muted small">Gerando QR Code…</span>}</div>
          <div className="pix-info">
            <b>{cents(value)}</b>
            <span className="muted small">Mostre o QR na tela ou mande o copia e cola. Quando o dinheiro cair na sua conta, é só conferir.</span>
            <textarea readOnly rows={3} value={payload} onFocus={(e) => e.target.select()} aria-label="Pix copia e cola" />
            <div className="row-actions">
              <button type="button" className="btn sm" onClick={copy}>
                {copied ? 'Copiado!' : 'Copiar código'}
              </button>
              {target ? (
                <button type="button" className="btn sm ok" disabled={paying} onClick={markPaid}>
                  {paying ? 'Salvando…' : 'Já recebi, marcar pago'}
                </button>
              ) : null}
              <a className="btn sm" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
                Mandar no WhatsApp
              </a>
            </div>
          </div>
        </div>
      ) : null}
      {err ? <p className="err full">{err}</p> : null}
      <div className="mact full">
        <button type="button" className="btn ghost" onClick={close}>
          Fechar
        </button>
      </div>
    </div>
  );
}
