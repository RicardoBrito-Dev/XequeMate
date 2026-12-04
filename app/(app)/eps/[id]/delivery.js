'use client';

import { useState, useTransition } from 'react';
import Icon from '@/components/icon';
import ExportCsv from '../../relatorios/export';
import { getPlayUrl } from '@/lib/actions/eps';
import { saveEpDelivery, saveTrackDelivery } from '@/lib/actions/entrega';
import { fmtIsrc, isValidIsrc, isValidUpc, normalizeIsrc, normalizeUpc } from '@/lib/delivery';
import { fmtDay } from '@/lib/dates';

const mmss = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '—');

function EpData({ ep, data, locked }) {
  const [f, setF] = useState({
    upc: data.upc || '',
    label: data.label || '',
    genre: data.genre || '',
    language: data.language || 'Português',
    copyright_owner: data.copyright_owner || '',
    copyright_year: data.copyright_year ?? new Date().getFullYear(),
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const set = (k) => (e) => {
    setF({ ...f, [k]: e.target.value });
    setMsg('');
  };
  const upcOk = !f.upc || isValidUpc(normalizeUpc(f.upc));
  const save = (e) => {
    e.preventDefault();
    start(async () => {
      const r = await saveEpDelivery(ep.id, f);
      setErr(r?.error || '');
      setMsg(r?.ok ? 'Salvo ✓' : '');
    });
  };
  return (
    <form onSubmit={save} className="card form">
      <div className="card-h full">
        <h2>Dados do lançamento</h2>
        <span className="muted small">O que o distribuidor pede</span>
      </div>
      <div className="field">
        <label htmlFor="dl-upc">UPC / código de barras</label>
        <input id="dl-upc" value={f.upc} onChange={set('upc')} inputMode="numeric" placeholder="12 ou 13 números" maxLength={20} disabled={locked} aria-invalid={!upcOk} />
        {!upcOk ? <span className="err small">Dígito verificador não confere.</span> : null}
      </div>
      <div className="field">
        <label htmlFor="dl-label">Selo / gravadora</label>
        <input id="dl-label" value={f.label} onChange={set('label')} placeholder="Ex.: Xeque Mate Records" maxLength={80} disabled={locked} />
      </div>
      <div className="field">
        <label htmlFor="dl-genre">Gênero principal</label>
        <input id="dl-genre" value={f.genre} onChange={set('genre')} placeholder="Ex.: Trap" maxLength={60} disabled={locked} />
      </div>
      <div className="field">
        <label htmlFor="dl-lang">Idioma das letras</label>
        <input id="dl-lang" value={f.language} onChange={set('language')} maxLength={40} disabled={locked} />
      </div>
      <div className="field">
        <label htmlFor="dl-co">Titular do copyright (℗ / ©)</label>
        <input id="dl-co" value={f.copyright_owner} onChange={set('copyright_owner')} placeholder="Nome do artista ou selo" maxLength={80} disabled={locked} />
      </div>
      <div className="field">
        <label htmlFor="dl-cy">Ano do copyright</label>
        <input id="dl-cy" value={f.copyright_year} onChange={set('copyright_year')} inputMode="numeric" maxLength={4} disabled={locked} />
      </div>
      {err ? <p className="err full">{err}</p> : null}
      <div className="mact full">
        <button className="btn pri" disabled={pending || locked}>
          {pending ? 'Salvando…' : msg || 'Salvar dados'}
        </button>
      </div>
    </form>
  );
}

function TrackRow({ ep, t, d, ver, r2 }) {
  const [isrc, setIsrc] = useState(fmtIsrc(d.isrc || ''));
  const [explicit, setExplicit] = useState(Boolean(d.explicit));
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const norm = normalizeIsrc(isrc);
  const bad = norm && !isValidIsrc(norm);
  const dirty = norm !== (d.isrc || '') || explicit !== Boolean(d.explicit);
  const save = () =>
    start(async () => {
      const r = await saveTrackDelivery(ep.id, t.id, isrc, explicit);
      setErr(r?.error || '');
      setSaved(Boolean(r?.ok));
      if (r?.ok) setIsrc(fmtIsrc(isrc));
    });
  const get = async () => {
    const r = await getPlayUrl(ver.id, true);
    if (r?.url) window.location.href = r.url;
    else setErr(r?.error || 'Não consegui gerar o link.');
  };
  return (
    <li className="dl-track">
      <div className="dl-t">
        <b>
          {t.position + 1}. {t.title}
        </b>
        <span className="muted small">
          {ver ? `${ver.file_name} · ${mmss(ver.duration_sec)}` : 'Sem áudio enviado'}
        </span>
      </div>
      <div className="dl-isrc">
        <input
          value={isrc}
          onChange={(e) => {
            setIsrc(e.target.value.toUpperCase());
            setSaved(false);
          }}
          placeholder="BR-XXX-AA-NNNNN"
          maxLength={20}
          aria-label={`ISRC de ${t.title}`}
          aria-invalid={Boolean(bad)}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={explicit}
            onChange={(e) => {
              setExplicit(e.target.checked);
              setSaved(false);
            }}
          />{' '}
          Explícita
        </label>
        <button type="button" className="btn sm" disabled={pending || !dirty || bad} onClick={save}>
          {pending ? 'Salvando…' : saved && !dirty ? 'Salvo ✓' : 'Salvar'}
        </button>
        {ver ? (
          <button type="button" className="btn ghost sm" disabled={!r2} onClick={get}>
            <Icon name="download" size={14} />
            Master
          </button>
        ) : null}
      </div>
      {bad ? <p className="err small dl-err">Formato: 2 letras, 3 letras/números, 2 números (ano) e 5 números.</p> : null}
      {err ? <p className="err small dl-err">{err}</p> : null}
    </li>
  );
}

// Lista do que ainda falta para mandar ao distribuidor
export function deliveryChecks({ ep, tracks, versions, credits, data, trackData }) {
  const cur = (t) => versions.find((v) => v.id === t.current_version_id) || versions.filter((v) => v.track_id === t.id).slice(-1)[0];
  const n = tracks.length;
  const count = (fn) => tracks.filter(fn).length;
  return [
    { ok: n > 0 && count((t) => cur(t)) === n, label: 'Áudio final em todas as faixas', detail: n ? `${count((t) => cur(t))}/${n}` : 'nenhuma faixa' },
    { ok: n > 0 && count((t) => isValidIsrc(trackData[t.id]?.isrc || '')) === n, label: 'ISRC em todas as faixas', detail: `${count((t) => trackData[t.id]?.isrc)}/${n}` },
    { ok: isValidUpc(data.upc || ''), label: 'UPC do lançamento', detail: data.upc ? '' : 'falta' },
    { ok: Boolean(ep.cover_key), label: 'Capa enviada', detail: '' },
    { ok: Boolean(ep.release_date), label: 'Data de lançamento', detail: ep.release_date ? fmtDay(ep.release_date) : 'falta' },
    { ok: n > 0 && count((t) => credits.some((c) => c.track_id === t.id)) === n, label: 'Créditos em todas as faixas', detail: `${count((t) => credits.some((c) => c.track_id === t.id))}/${n}` },
    { ok: Boolean(data.genre), label: 'Gênero', detail: '' },
    { ok: Boolean(data.copyright_owner), label: 'Titular do copyright', detail: '' },
  ];
}

export default function Delivery({ ep, tracks, versions, credits, data, trackData, r2, coverUrl, missing, locked }) {
  const checks = deliveryChecks({ ep, tracks, versions, credits, data, trackData });
  const okN = checks.filter((c) => c.ok).length;
  const cur = (t) => versions.find((v) => v.id === t.current_version_id) || versions.filter((v) => v.track_id === t.id).slice(-1)[0];
  const csv = [
    ['Faixa', 'Título', 'ISRC', 'Explícita', 'Duração (s)', 'Arquivo', 'Compositores e produtores', 'UPC', 'Selo', 'Gênero', 'Idioma', 'Copyright', 'Lançamento'],
    ...tracks.map((t) => [
      t.position + 1,
      t.title,
      fmtIsrc(trackData[t.id]?.isrc || ''),
      trackData[t.id]?.explicit ? 'Sim' : 'Não',
      Math.round(cur(t)?.duration_sec || 0) || '',
      cur(t)?.file_name || '',
      credits.filter((c) => c.track_id === t.id).map((c) => `${c.name} (${c.role}${c.split !== null ? ` ${Number(c.split)}%` : ''})`).join('; '),
      data.upc || '',
      data.label || '',
      data.genre || '',
      data.language || '',
      data.copyright_owner ? `℗ © ${data.copyright_year || ''} ${data.copyright_owner}` : '',
      ep.release_date || '',
    ]),
  ];
  if (missing) {
    return (
      <div className="note warn">
        Para usar a aba Entrega, rode a migração <code>0012_entrega_isrc.sql</code> no Supabase e recarregue.
      </div>
    );
  }
  return (
    <div className="stack">
      <section className="card stack">
        <div className="card-h">
          <h2>Pronto para enviar ao distribuidor?</h2>
          <span className="mono muted">
            {okN}/{checks.length}
          </span>
        </div>
        <div className="prog big">
          <i style={{ width: `${(okN / checks.length) * 100}%` }} />
        </div>
        <ul className="dl-checks">
          {checks.map((c) => (
            <li key={c.label} className={c.ok ? 'on' : ''}>
              <span className="box">{c.ok ? <Icon name="check" size={14} /> : null}</span>
              <span>{c.label}</span>
              {c.detail ? <span className="muted small">{c.detail}</span> : null}
            </li>
          ))}
        </ul>
        <div className="row-actions">
          <ExportCsv rows={csv} name={`entrega-${ep.title.replace(/[^\w]+/g, '-').toLowerCase()}.csv`} />
          {coverUrl ? (
            <a className="btn" href={coverUrl} download>
              <Icon name="download" size={14} />
              Capa
            </a>
          ) : null}
        </div>
        <p className="muted small">O CSV reúne os metadados de todas as faixas para colar no formulário do distribuidor. O ISRC costuma ser gerado pelo próprio distribuidor ou por quem registra o selo: cadastre aqui depois de recebê-lo.</p>
      </section>

      <EpData ep={ep} data={data} locked={locked} />

      <section className="card stack">
        <div className="card-h">
          <h2>Faixas</h2>
          <span className="muted small">ISRC, conteúdo explícito e arquivo final (versão atual)</span>
        </div>
        {tracks.length ? (
          <ul className="dl-tracks">
            {tracks.map((t) => (
              <TrackRow key={t.id} ep={ep} t={t} d={trackData[t.id] || {}} ver={cur(t)} r2={r2} />
            ))}
          </ul>
        ) : (
          <p className="empty">Adicione as faixas do EP para cadastrar o ISRC de cada uma.</p>
        )}
      </section>
    </div>
  );
}
