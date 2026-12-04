'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/icon';

const KEY = 'xm-install-dismissed';
const WAIT = 14 * 24 * 3600 * 1000; // depois de dispensar, só volta a perguntar em 14 dias

const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
function dismissedRecently() {
  try {
    const t = Number(localStorage.getItem(KEY));
    return t && Date.now() - t < WAIT;
  } catch {
    return false;
  }
}

// Convite para instalar o app: botão no Android/Chrome e passo a passo no iPhone
export default function InstallPrompt() {
  const [mode, setMode] = useState(null); // 'native' | 'ios'
  const [evt, setEvt] = useState(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    if (standalone() || dismissedRecently()) return undefined;

    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome/.test(ua);
    let timer;
    if (ios && safari) timer = setTimeout(() => setMode('ios'), 4000);

    const onPrompt = (e) => {
      e.preventDefault();
      setEvt(e);
      setMode('native');
    };
    const onInstalled = () => setMode(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* sem armazenamento: o convite volta na próxima visita */
    }
    setMode(null);
  };
  const install = async () => {
    if (!evt) return;
    evt.prompt();
    try {
      await evt.userChoice;
    } catch {
      /* ignorado */
    }
    setEvt(null);
    setMode(null);
  };

  if (!mode) return null;
  return (
    <aside className="install" role="dialog" aria-label="Instalar o app">
      <img src="/icon-192.png" alt="" width={44} height={44} />
      <div className="install-t">
        <b>Instale o Xeque Mate no celular</b>
        {mode === 'ios' ? (
          <span className="muted small">
            Toque em <Icon name="share" size={14} /> <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.
          </span>
        ) : (
          <span className="muted small">Abre em tela cheia, direto do ícone, sem abrir o navegador.</span>
        )}
      </div>
      <div className="install-a">
        {mode === 'native' ? (
          <button type="button" className="btn pri sm" onClick={install}>
            Instalar
          </button>
        ) : null}
        <button type="button" className="btn ghost sm" onClick={dismiss}>
          {mode === 'ios' ? 'Entendi' : 'Agora não'}
        </button>
      </div>
    </aside>
  );
}
