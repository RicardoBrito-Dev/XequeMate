'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { cancelDocument, declineDocument, deleteDocument, saveDocument, sendDocument, signDocument } from '@/lib/actions/documentos';

export function PrintButton() {
  return (
    <button type="button" className="btn no-print" onClick={() => window.print()}>
      Imprimir / salvar PDF
    </button>
  );
}

export function Editor({ d, sentOnly = false }) {
  const [state, action, pending] = useActionState(saveDocument, null);
  const [body, setBody] = useState(d.body);
  const [busy, start] = useTransition();
  const [ask, setAsk] = useState('');
  const [err, setErr] = useState('');
  const left = [...new Set(body.match(/\{\{\s*[a-z_]+\s*\}\}/g) || [])];
  useEffect(() => setErr(state?.error || ''), [state]);
  const run = (fn) =>
    start(async () => {
      const r = await fn();
      setErr(r?.error || '');
      setAsk('');
    });

  return (
    <section className="card stack no-print">
      {!sentOnly ? (
        <form action={action} className="form">
          <input type="hidden" name="id" value={d.id} />
          <div className="field full">
            <label htmlFor="dc-t">Título</label>
            <input id="dc-t" name="title" defaultValue={d.title} maxLength={160} required />
          </div>
          <div className="field full">
            <label htmlFor="dc-b">Texto do documento</label>
            <textarea id="dc-b" name="body" rows={22} value={body} onChange={(e) => setBody(e.target.value)} className="doc-ta" required />
          </div>
          {left.length ? <p className="note warn full">Ainda há variáveis sem preencher: {left.join(', ')}. Troque pelo texto certo antes de enviar.</p> : null}
          <div className="mact full">
            <button className="btn" disabled={pending}>
              {pending ? 'Salvando…' : state?.ok ? 'Salvo ✓' : 'Salvar rascunho'}
            </button>
          </div>
        </form>
      ) : null}
      {err ? <p className="err">{err}</p> : null}
      {ask ? (
        <div className="confirm">
          <span>
            {ask === 'send' ? 'Enviar para o artista assinar? Depois de enviado o texto não pode mais ser editado.' : ask === 'delete' ? 'Excluir este rascunho?' : 'Cancelar este documento? O artista não poderá mais assinar.'}
          </span>
          <div className="row-actions">
            <button type="button" className="btn ghost sm" onClick={() => setAsk('')}>
              Voltar
            </button>
            <button
              type="button"
              className={ask === 'send' ? 'btn pri sm' : 'btn bad sm'}
              disabled={busy}
              onClick={() => run(ask === 'send' ? () => sendDocument(d.id) : ask === 'delete' ? () => deleteDocument(d.id) : () => cancelDocument(d.id))}
            >
              {ask === 'send' ? 'Sim, enviar' : ask === 'delete' ? 'Sim, excluir' : 'Sim, cancelar'}
            </button>
          </div>
        </div>
      ) : (
        <div className="row-actions">
          {!sentOnly ? (
            <button type="button" className="btn pri" disabled={busy || left.length > 0} onClick={() => setAsk('send')}>
              Enviar para assinatura
            </button>
          ) : null}
          <button type="button" className="btn ghost bad" disabled={busy} onClick={() => setAsk(sentOnly ? 'cancel' : 'delete')}>
            {sentOnly ? 'Cancelar documento' : 'Excluir rascunho'}
          </button>
        </div>
      )}
    </section>
  );
}

export function SignBox({ id, defaultName }) {
  const [state, action, pending] = useActionState(signDocument, null);
  const [dec, decAction, decPending] = useActionState(declineDocument, null);
  const [open, setOpen] = useState(false);
  return (
    <section className="card stack no-print">
      <h2 className="h-card">Assinar</h2>
      <p className="muted small">Ao assinar, ficam registrados o seu nome, a data e a hora, o endereço de acesso e a impressão digital do texto. Vale como aceite eletrônico.</p>
      <form action={action} className="form">
        <input type="hidden" name="id" value={id} />
        <div className="field full">
          <label htmlFor="sg-n">Digite seu nome completo</label>
          <input id="sg-n" name="name" defaultValue={defaultName || ''} maxLength={120} required autoComplete="name" />
        </div>
        <label className="check full">
          <input type="checkbox" name="agree" /> Li o documento e concordo com os termos.
        </label>
        {state?.error ? <p className="err full">{state.error}</p> : null}
        <div className="mact full">
          <button type="button" className="btn ghost" onClick={() => setOpen((v) => !v)}>
            Não concordo
          </button>
          <button className="btn pri" disabled={pending}>
            {pending ? 'Assinando…' : 'Assinar documento'}
          </button>
        </div>
      </form>
      {open ? (
        <form action={decAction} className="form">
          <input type="hidden" name="id" value={id} />
          <div className="field full">
            <label htmlFor="sg-r">O que precisa mudar? (opcional)</label>
            <textarea id="sg-r" name="reason" rows={3} maxLength={500} />
          </div>
          {dec?.error ? <p className="err full">{dec.error}</p> : null}
          <div className="mact full">
            <button className="btn bad" disabled={decPending}>
              {decPending ? 'Enviando…' : 'Recusar documento'}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
