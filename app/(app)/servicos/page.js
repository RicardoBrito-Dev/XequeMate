import PageTop from '@/components/page-top';
import Icon from '@/components/icon';
import { requireProfile } from '@/lib/auth';
import { brl } from '@/lib/dates';
import { Row, ServicoModal } from './editor';
import { PacoteModal, PacoteRow } from './pacotes';

export const metadata = { title: 'Serviços' };

export default async function ServicosPage() {
  const { supabase, profile } = await requireProfile();
  const admin = profile.role === 'admin';
  const { data, error } = await supabase.from('services').select('*').order('sort').order('name');
  const all = (data || []).filter((s) => admin || s.active);
  const missing = all.length && all.every((s) => s.unit === undefined);

  const groups = new Map();
  for (const s of all) {
    const k = s.category || 'Serviços';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const pk = await supabase.from('packages').select('*').order('sort').order('name');
  const packages = pk.error ? null : (pk.data || []).filter((k) => admin || k.active);
  const categories = [...new Set(all.map((s) => s.category).filter(Boolean))];

  return (
    <>
      <PageTop title="Serviços" subtitle={admin ? 'O que o estúdio vende e quanto cobra' : 'Tabela de preços do estúdio'}>
        {admin ? (
          <>
            {packages ? (
              <PacoteModal className="btn">
                <Icon name="plus" size={16} />
                Novo pacote
              </PacoteModal>
            ) : null}
            <ServicoModal categories={categories}>
              <Icon name="plus" size={16} />
              Novo serviço
            </ServicoModal>
          </>
        ) : null}
      </PageTop>

      {error ? <p className="err">Não consegui carregar os serviços.</p> : null}
      {admin && missing ? (
        <p className="note warn">Para usar categorias, descrição e cobrança por pacote ou por faixa, rode a migração 0006 no Supabase (passo a passo no README).</p>
      ) : null}

      {[...groups.entries()].map(([cat, list]) => (
        <section key={cat} className="card stack">
          <div className="card-h">
            <h2>{cat}</h2>
            <span className="muted small">{list.length === 1 ? '1 serviço' : `${list.length} serviços`}</span>
          </div>
          <ul className="svc-cards">
            {list.map((s) =>
              admin ? <Row key={s.id} s={s} price={brl(s.price_per_hour)} categories={categories} /> : (
                <li key={s.id} className="svc-card">
                  <div className="svc-main">
                    <b>{s.name}</b>
                    {s.description ? <span className="muted small">{s.description}</span> : null}
                  </div>
                  <div className="svc-price">
                    <b className="mono">{brl(s.price_per_hour)}</b>
                    <span className="muted small">{{ fixo: 'valor fixo', faixa: 'por faixa' }[s.unit] || 'por hora'}</span>
                  </div>
                </li>
              )
            )}
          </ul>
        </section>
      ))}
      {admin && packages === null ? <p className="note warn">Para vender pacotes, rode a migração 0010 no Supabase (passo a passo no README).</p> : null}
      {packages?.length ? (
        <section className="card stack">
          <div className="card-h">
            <h2>Pacotes</h2>
            <span className="muted small">{admin ? 'O artista compra em Pagamentos' : 'Compre em Pagamentos'}</span>
          </div>
          <ul className="svc-cards">
            {packages.map((k) =>
              admin ? <PacoteRow key={k.id} k={k} price={brl(k.price)} /> : (
                <li key={k.id} className="svc-card">
                  <div className="svc-main">
                    <b>{k.name}</b>
                    {k.description ? <span className="muted small">{k.description}</span> : null}
                  </div>
                  <div className="svc-price">
                    <b className="mono">{brl(k.price)}</b>
                    <span className="muted small">{k.hours ? `${k.hours}h de gravação` : 'pacote fechado'}</span>
                  </div>
                </li>
              )
            )}
          </ul>
        </section>
      ) : null}
      {!all.length && !packages?.length && !error ? <p className="empty">Nenhum serviço cadastrado ainda.</p> : null}
    </>
  );
}
