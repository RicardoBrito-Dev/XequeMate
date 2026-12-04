'use client';

import { useEffect, useState, useTransition } from 'react';
import { PUSH_CATS } from '@/lib/push-cats';
import { removePushSubscription, savePushPrefs, savePushSubscription, sendTestPush } from '@/lib/actions/push';

const b64ToBytes = (s) => {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

// Cartão do perfil: liga os avisos neste aparelho e escolhe quais receber
export default function PushSettings({ publicKey, off: initialOff = [] }) {
  const [state, setState] = useState('loading'); // loading | unsupported | ios-install | denied | off | on | noserver
  const [off, setOff] = useState(initialOff);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();

  useEffect(() => {
    (async () => {
      const ua = navigator.userAgent;
      const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
      if (!publicKey) return setState('noserver');
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        return setState(ios && !standalone() ? 'ios-install' : 'unsupported');
      }
      if (Notification.permission === 'denied') return setState('denied');
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        const sub = await reg.pushManager.getSubscription();
        setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
      } catch {
        setState('unsupported');
      }
    })();
  }, [publicKey]);

  const enable = () =>
    start(async () => {
      setErr('');
      setMsg('');
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') return setState(perm === 'denied' ? 'denied' : 'off');
        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
        const r = await savePushSubscription(sub.toJSON(), navigator.userAgent);
        if (r?.error) return setErr(r.error);
        setState('on');
        setMsg('Avisos ligados neste aparelho.');
      } catch {
        setErr('Não deu para ligar os avisos neste aparelho. Tente de novo.');
      }
    });

  const disable = () =>
    start(async () => {
      setErr('');
      setMsg('');
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await removePushSubscription(sub.endpoint);
          await sub.unsubscribe();
        }
        setState('off');
        setMsg('Avisos desligados neste aparelho.');
      } catch {
        setErr('Não deu para desligar agora. Tente de novo.');
      }
    });

  const toggle = (id, on) => {
    const next = on ? off.filter((c) => c !== id) : [...off, id];
    setOff(next);
    setErr('');
    start(async () => {
      const r = await savePushPrefs(next);
      if (r?.error) {
        setErr(r.error);
        setOff(off);
      }
    });
  };

  const test = () =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await sendTestPush();
      if (r?.error) setErr(r.error);
      else setMsg('Aviso de teste enviado. Se não chegar em alguns segundos, desligue e ligue os avisos de novo.');
    });

  return (
    <section className="card push-card">
      <div className="push-head">
        <div>
          <b>Avisos no celular</b>
          <p className="muted small">Receba um aviso quando algo acontecer no estúdio, sem precisar abrir o app.</p>
        </div>
        {state === 'off' ? (
          <button type="button" className="btn pri sm" onClick={enable} disabled={pending}>
            Ativar avisos neste aparelho
          </button>
        ) : null}
        {state === 'on' ? (
          <div className="row-actions">
            <button type="button" className="btn sm" onClick={test} disabled={pending}>
              Enviar teste
            </button>
            <button type="button" className="btn sm ghost" onClick={disable} disabled={pending}>
              Desligar
            </button>
          </div>
        ) : null}
      </div>

      {state === 'ios-install' ? (
        <p className="muted small">No iPhone, os avisos só funcionam com o app instalado: toque em Compartilhar e depois em “Adicionar à Tela de Início”, abra o app por lá e volte aqui.</p>
      ) : null}
      {state === 'unsupported' ? <p className="muted small">Este navegador não tem suporte a avisos. Tente pelo Chrome (Android) ou pelo app instalado (iPhone).</p> : null}
      {state === 'denied' ? <p className="muted small">Os avisos estão bloqueados para este site. Libere nas configurações do navegador (ou do app) e volte aqui.</p> : null}
      {state === 'noserver' ? <p className="muted small">Os avisos ainda não foram ligados no servidor. Peça ao admin para configurar as chaves (veja o README).</p> : null}

      {state === 'on' || state === 'off' ? (
        <div className="push-cats">
          {PUSH_CATS.map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={!off.includes(c.id)} disabled={pending} onChange={(e) => toggle(c.id, e.target.checked)} />
              <span>
                {c.label} <small className="muted">· {c.hint}</small>
              </span>
            </label>
          ))}
        </div>
      ) : null}

      {msg ? <p className="note ok">{msg}</p> : null}
      {err ? <p className="err">{err}</p> : null}
    </section>
  );
}
