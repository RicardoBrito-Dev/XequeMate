'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import Icon from '@/components/icon';
import ModalButton from '@/components/modal';
import { createDocument, deleteTemplate, saveTemplate } from '@/lib/actions/documentos';
import { DOC_VARS } from '@/lib/docs';

function NewForm({ templates, artists, eps, onClose }) {
  const [state, action, pending] = useActionState(createDocument, null);
  const [artist, setArtist] = useState('');
  const list = eps.filter((e) => e.artist_id === artist);
  if (!templates.length) return <p className="muted">Crie um modelo primeiro, na aba Modelos.</p>;
  if (!artists.length) return <p className="muted">Convide um artista primeiro, em Pessoas.</p>;
  return (
    <form action={action} className="form">
      <div className="field full">
        <label htmlFor="nd-t">Modelo</label>
        <select id="nd-t" name="template" required defaultValue={templates[0].id}>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="nd-a">Artista</label>
        <select id="nd-a" name="artist" required value={artist} onChange={(e) => setArtist(e.target.value)}>
          <option value="">Escolher…</option>
          {artists.map((a) => (
            <option key={a.id} value={a.id}>
              {a.stage_name || a.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="nd-e">EP / projeto (opcional)</label>
        <select id="nd-e" name="ep" disabled={!list.length} defaultValue="">
          <option value="">{list.length ? 'Nenhum' : artist ? 'Sem EPs' : 'Escolha o artista'}</option>
          {list.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
            </option>
          ))}
        </select>
      </div>
      <div className="field full">
        <label htmlFor="nd-v">Valor (opcional)</label>
        <input id="nd-v" name="valor" maxLength={80} placeholder="Ex.: R$ 4.900,00 em até 2x no Pix" />
      </div>
      <div className="field full">
        <label htmlFor="nd-o">Observações (opcional)</label>
        <textarea id="nd-o" name="observacoes" rows={3} maxLength={1500} placeholder="Algo específico deste acordo" />
      </div>
      <p className="muted small full">O documento nasce como rascunho. Você revisa o texto e só depois envia para o artista assinar.</p>
      {state?.error ? <p className="err full">{state.error}</p> : null}
      <div className="mact full">
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn pri" disabled={pending}>
          {pending ? 'Criando…' : 'Criar rascunho'}
        </button>
      </div>
    </form>
  );
}

export function NewDoc({ templates, artists, eps, children }) {
  return (
    <ModalButton label={children} title="Novo documento" className="btn pri">
      {(close) => <NewForm templates={templates} artists={artists} eps={eps} onClose={close} />}
    </ModalButton>
  );
}

function TemplateForm({ t, onClose }) {
  const [state, action, pending] = useActionState(saveTemplate, null);
  useEffect(() => {
    if (state?.ok) onClose();
  }, [state, onClose]);
  return (
    <form action={action} className="form">
      <input type="hidden" name="id" value={t?.id || ''} />
      <div className="field full">
        <label htmlFor="tp-n">Nome do modelo</label>
        <input id="tp-n" name="name" defaultValue={t?.name || ''} maxLength={80} required autoFocus />
      </div>
      <div className="field full">
        <label htmlFor="tp-b">Texto</label>
        <textarea id="tp-b" name="body" rows={14} defaultValue={t?.body || ''} required className="doc-ta" />
      </div>
      <p className="muted small full">
        Variáveis: {DOC_VARS.map(([k]) => `{{${k}}}`).join('  ')}
      </p>
      <div className="field full">
        <label htmlFor="tp-a">Situação</label>
        <select id="tp-a" name="active" defaultValue={String(t?.active ?? true)}>
          <option value="true">Ativo</option>
          <option value="false">Pausado (não aparece ao criar documento)</option>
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

export function TemplateModal({ t, children, className = 'btn pri' }) {
  return (
    <ModalButton label={children} title={t ? 'Editar modelo' : 'Novo modelo'} className={className}>
      {(close) => <TemplateForm t={t} onClose={close} />}
    </ModalButton>
  );
}

export function TemplateRow({ t }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState('');
  return (
    <li className={`svc-card ${t.active ? '' : 'paused'}`}>
      <div className="svc-main">
        <b>{t.name}</b>
        <span className="muted small">{t.body.replace(/\s+/g, ' ').slice(0, 110)}…</span>
        {!t.active ? <span className="pill">pausado</span> : null}
      </div>
      <div className="svc-price" />
      <div className="svc-act">
        <TemplateModal t={t} className="btn sm">
          <Icon name="edit" size={14} />
          Editar
        </TemplateModal>
        <button type="button" className="btn ghost sm bad" disabled={pending} onClick={() => setAsk(true)} aria-label={`Excluir ${t.name}`}>
          <Icon name="trash" size={14} />
        </button>
      </div>
      {ask ? (
        <div className="confirm">
          <span>Excluir o modelo “{t.name}”? Documentos já criados continuam como estão.</span>
          <div className="row-actions">
            <button type="button" className="btn ghost sm" onClick={() => setAsk(false)}>
              Voltar
            </button>
            <button
              type="button"
              className="btn bad sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await deleteTemplate(t.id);
                  setErr(r?.error || '');
                  setAsk(false);
                })
              }
            >
              Sim, excluir
            </button>
          </div>
        </div>
      ) : null}
      {err ? <p className="err">{err}</p> : null}
    </li>
  );
}
