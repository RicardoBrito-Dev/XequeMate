'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/icon';
import { getShare, saveShare } from '@/lib/actions/compartilhar';

export default function ShareButton({ epId }) {
  const [open, setOpen] = useState(false);
  const [share, setShare] = useState(undefined); // undefined = carregando, null = nunca criado
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setErr('');
    getShare(epId).then((r) => {
      if (!alive) return;
      if (r?.error) setErr(r.error);
      setShare(r?.share ?? null);
    });
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      alive = false;
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
    };
  }, [open, epId]);

  const link = share?.token ? `${window.location.origin}/s/${share.token}` : '';
  const change = async (patch) => {
    setBusy(true);
    setErr('');
    const r = await saveShare(epId, { enabled: share?.active ?? true, allowDownload: share?.allow_download ?? false, ...patch });
    setBusy(false);
    if (r?.error) setErr(r.error);
    else setShare(r.share);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr('Não consegui copiar. Selecione o link e copie à mão.');
    }
  };

  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <Icon name="share" size={16} />
        Compartilhar
      </button>
      {open ? (
        <div className="mback">
          <div className="mback-close" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="modal" role="dialog" aria-modal="true" aria-label="Compartilhar o lançamento">
            <h2>Compartilhar</h2>
            <p className="muted small">Quem tiver o link ouve as faixas (versão atual) sem precisar de conta. Não dá para comentar nem mexer em nada.</p>
            {share === undefined && !err ? <p className="muted">Carregando…</p> : null}
            {share === null && !err ? (
              <div className="mact full">
                <button type="button" className="btn pri" disabled={busy} onClick={() => change({ enabled: true })}>
                  {busy ? 'Criando…' : 'Criar link para ouvir'}
                </button>
              </div>
            ) : null}
            {share ? (
              <div className="share-box">
                <div className="share-link">
                  <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link de compartilhamento" disabled={!share.active} />
                  <button type="button" className="btn pri sm" onClick={copy} disabled={!share.active}>
                    {copied ? 'Copiado!' : 'Copiar'}
                  </button>
                </div>
                <label className="check">
                  <input type="checkbox" checked={share.active} disabled={busy} onChange={(e) => change({ enabled: e.target.checked })} />
                  <span>Link ativo</span>
                </label>
                <label className="check">
                  <input type="checkbox" checked={share.allow_download} disabled={busy || !share.active} onChange={(e) => change({ allowDownload: e.target.checked })} />
                  <span>Permitir baixar os arquivos</span>
                </label>
                <div className="share-foot">
                  <a className="btn ghost sm" href={link} target="_blank" rel="noreferrer">
                    Ver como visitante
                  </a>
                  <button type="button" className="btn ghost sm" disabled={busy} onClick={() => change({ regenerate: true })} title="O link atual deixa de funcionar">
                    Gerar link novo
                  </button>
                </div>
              </div>
            ) : null}
            {err ? <p className="err">{err}</p> : null}
            <div className="mact full">
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
