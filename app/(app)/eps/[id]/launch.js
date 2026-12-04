'use client';

import Icon from '@/components/icon';
import { setChecklist } from '@/lib/actions/lancamento';

// auto: o item se marca sozinho quando o site já sabe a resposta
export const ITEMS = [
  { key: 'gravacao', label: 'Todas as faixas gravadas' },
  { key: 'mix', label: 'Mixagem aprovada' },
  { key: 'master', label: 'Masterização aprovada' },
  { key: 'capa', label: 'Capa finalizada', auto: (c) => c.hasCover, hint: 'Marca sozinho quando o EP tem capa' },
  { key: 'creditos', label: 'Créditos preenchidos', auto: (c) => c.tracks > 0 && c.tracksWithCredits >= c.tracks, hint: 'Marca sozinho quando toda faixa tem crédito' },
  { key: 'splits', label: 'Divisão dos direitos combinada' },
  { key: 'isrc', label: 'ISRC e código de barras (UPC) cadastrados', auto: (c) => c.hasIsrcUpc, hint: 'Marca sozinho quando a aba Entrega tem UPC e ISRC de todas as faixas' },
  { key: 'distribuidora', label: 'Enviado à distribuidora' },
  { key: 'data', label: 'Data de lançamento definida', auto: (c) => c.hasDate, hint: 'Marca sozinho quando o EP tem data' },
  { key: 'divulgacao', label: 'Plano de divulgação pronto' },
];

export function launchProgress(ctx, checklist) {
  const done = new Set(checklist.filter((x) => x.done).map((x) => x.item));
  return ITEMS.filter((i) => (i.auto ? i.auto(ctx) : done.has(i.key))).length;
}

export default function Launch({ ep, ctx, checklist, run, missing }) {
  const done = new Set(checklist.filter((x) => x.done).map((x) => x.item));
  const isDone = (i) => (i.auto ? i.auto(ctx) : done.has(i.key));
  const n = ITEMS.filter(isDone).length;
  return (
    <section className="card stack">
      <div className="card-h">
        <h2>Checklist de lançamento</h2>
        <span className="mono muted">
          {n}/{ITEMS.length}
        </span>
      </div>
      <div className="prog big">
        <i style={{ width: `${(n / ITEMS.length) * 100}%` }} />
      </div>
      {missing ? <div className="note warn">Para marcar os itens manuais, rode a migração <code>0008_creditos_lancamento.sql</code> no Supabase e recarregue.</div> : null}
      <ul className="check-list">
        {ITEMS.map((i) => {
          const on = isDone(i);
          return (
            <li key={i.key} className={on ? 'on' : ''}>
              <button type="button" className="ck" disabled={Boolean(i.auto) || missing} aria-pressed={on} onClick={() => run(() => setChecklist(ep.id, i.key, !on))}>
                <span className="box">{on ? <Icon name="check" size={14} /> : null}</span>
                <span className="lbl">{i.label}</span>
                {i.auto ? <span className="muted small">{i.hint}</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
