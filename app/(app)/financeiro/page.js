import Link from 'next/link';
import PageTop from '@/components/page-top';
import { requireProfile } from '@/lib/auth';
import { BOOKING_SELECT, guestify } from '@/lib/queries';
import { MESF, brl, fmtDay, monthEnd, monthStart, pad, todaySP } from '@/lib/dates';
import { ChargeModal, MonthSelect, PayAction, PixModal, PurchaseAction, UsePackage } from './controls';
import { CupomModal, CupomRow, ReferralHours } from './cupons';
import Icon from '@/components/icon';

export const metadata = { title: 'Financeiro' };

const PAY_SELECT = `${BOOKING_SELECT}, pay_status, paid_at, discount, package_purchase_id`;
const PUR_SELECT = '*, artist:profiles(id, name, stage_name, color)';
const net = (b) => Math.max(0, Number(b.price) - Number(b.discount || 0));
const nameOf = (p) => p?.stage_name || p?.name || '—';

function monthOptions(today) {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  const out = [];
  for (let k = -12; k <= 3; k += 1) {
    const d = new Date(Date.UTC(y, m + k, 1));
    out.push([`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`, `${MESF[d.getUTCMonth()]} ${d.getUTCFullYear()}`]);
  }
  return out;
}

function StatusPill({ b, today }) {
  if (b.pay_status === 'pacote') return <span className="pill ok">Pacote</span>;
  if (b.pay_status === 'pago') return <span className="pill ok">Pago</span>;
  if (b.pay_status === 'informado') return <span className="pill warn">Aguardando confirmação</span>;
  return <span className="pill bad">{b.date > today ? 'Agendado' : 'Em aberto'}</span>;
}

export default async function FinanceiroPage({ searchParams }) {
  const { supabase } = await requireProfile(['admin']);
  const today = todaySP();
  const sp = await searchParams;
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp?.mes || '') ? sp.mes : today.slice(0, 7);
  const from = monthStart(`${mes}-01`);
  const to = monthEnd(from);

  const nextDay = `${to}T23:59:59-03:00`;
  let [cfgRes, monthRes, pendRes, purRes, pendPurRes, creditRes, couponRes] = await Promise.all([
    supabase.from('settings').select('*').single(),
    supabase.from('bookings').select(PAY_SELECT).eq('status', 'confirmado').gt('price', 0).gte('date', from).lte('date', to).order('date').order('start_hour'),
    supabase.from('bookings').select(PAY_SELECT).eq('status', 'confirmado').eq('pay_status', 'informado').order('date'),
    supabase.from('purchases').select(PUR_SELECT).eq('source', 'compra').gte('created_at', `${from}T00:00:00-03:00`).lte('created_at', nextDay).order('created_at'),
    supabase.from('purchases').select(PUR_SELECT).eq('source', 'compra').eq('pay_status', 'informado').order('created_at'),
    supabase.from('purchases').select('id, artist_id, name, hours_total, hours_used').eq('pay_status', 'pago').not('hours_total', 'is', null),
    supabase.from('coupons').select('*').order('created_at', { ascending: false }),
  ]);
  const hasPacotes = !purRes.error && !couponRes.error;

  if (monthRes.error && /discount|package_purchase_id/.test(monthRes.error.message || '')) {
    // migração 0010 ainda não rodou: usa só as colunas antigas
    const base = `${BOOKING_SELECT}, pay_status, paid_at`;
    [monthRes, pendRes] = await Promise.all([
      supabase.from('bookings').select(base).eq('status', 'confirmado').gt('price', 0).gte('date', from).lte('date', to).order('date').order('start_hour'),
      supabase.from('bookings').select(base).eq('status', 'confirmado').eq('pay_status', 'informado').order('date'),
    ]);
  }
  if (monthRes.error) {
    return (
      <>
        <PageTop title="Financeiro" subtitle="Sessões e pagamentos por Pix" />
        <div className="note warn">
          Falta uma etapa no Supabase: abra o <b>SQL Editor</b>, rode o arquivo <code>0009_financeiro_pix.sql</code> (pasta <code>supabase/migrations</code>, depois dos anteriores) e recarregue esta página.
        </div>
      </>
    );
  }

  const cfg = cfgRes.data || {};
  const rows = (monthRes.data || []).map(guestify);
  const pending = (pendRes.data || []).map(guestify);
  const purchases = hasPacotes ? purRes.data || [] : [];
  const pendPur = hasPacotes ? pendPurRes.data || [] : [];
  const coupons = hasPacotes ? couponRes.data || [] : [];
  // horas de pacote ainda disponíveis, por artista
  const credits = new Map();
  for (const c of hasPacotes ? creditRes.data || [] : []) {
    const left = c.hours_total - c.hours_used;
    if (left <= 0) continue;
    if (!credits.has(c.artist_id)) credits.set(c.artist_id, []);
    credits.get(c.artist_id).push({ id: c.id, left, label: `${c.name} (${left}h)` });
  }
  const billable = rows.filter((b) => b.pay_status !== 'pacote');
  const total = billable.reduce((s, b) => s + net(b), 0) + purchases.reduce((s, p) => s + net(p), 0);
  const received =
    billable.filter((b) => b.pay_status === 'pago').reduce((s, b) => s + net(b), 0) +
    purchases.filter((p) => p.pay_status === 'pago').reduce((s, p) => s + net(p), 0);
  const lines = [
    ...rows.map((b) => ({ kind: 'b', key: `b${b.id}`, date: b.date, b })),
    ...purchases.map((p) => ({ kind: 'p', key: `p${p.id}`, date: (p.created_at || '').slice(0, 10), p })),
  ].sort((x, y) => x.date.localeCompare(y.date));
  const toReceive = total - received;
  const pixCfg = { pix_key: cfg.pix_key, pix_name: cfg.pix_name, pix_city: cfg.pix_city };
  const money = (v) => Number(v).toFixed(2).replace('.', ',');
  const hours = rows.reduce((s, b) => s + b.duration, 0);
  const pct = total ? Math.round((received / total) * 100) : 0;

  return (
    <>
      <PageTop title="Financeiro" subtitle="Sessões com pagamento por Pix">
        <ChargeModal cfg={cfg}>Gerar cobrança Pix</ChargeModal>
        <PixModal cfg={cfg}>Configurar Pix</PixModal>
        <MonthSelect value={mes} options={monthOptions(today)} />
      </PageTop>

      {!cfg.pix_key ? (
        <section className="card fin-banner">
          <span>Cadastre a chave Pix do estúdio para os artistas pagarem pelo app.</span>
          <PixModal cfg={cfg} className="btn pri">
            Cadastrar chave
          </PixModal>
        </section>
      ) : null}

      {pending.length + pendPur.length ? (
        <section className="card stack">
          <div className="card-h">
            <h2>Pix para confirmar</h2>
            <span className="pill warn">{pending.length + pendPur.length}</span>
          </div>
          <ul className="fin-pend">
            {pending.map((b) => (
              <li key={b.id}>
                <div>
                  <b>
                    {nameOf(b.artist)} · {brl(net(b))}
                  </b>
                  <span className="muted small">
                    {b.service_name} · {b.duration}h · {fmtDay(b.date)}
                  </span>
                </div>
                <PayAction id={b.id} status="informado" compact />
              </li>
            ))}
            {pendPur.map((p) => (
              <li key={p.id}>
                <div>
                  <b>
                    {nameOf(p.artist)} · {brl(net(p))}
                  </b>
                  <span className="muted small">Pacote {p.name}</span>
                </div>
                <PurchaseAction id={p.id} status="informado" compact />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="kpis fin-kpis">
        <div className="card kpi">
          <span className="label">Total do mês</span>
          <span className="v">{brl(total)}</span>
          <span className="s">{lines.length} {lines.length === 1 ? 'lançamento' : 'lançamentos'}</span>
        </div>
        <div className="card kpi">
          <span className="label">Recebido</span>
          <span className="v">{brl(received)}</span>
          <span className="s">{pct}% do total</span>
        </div>
        <div className="card kpi hot">
          <span className="label">A receber</span>
          <span className="v">{brl(toReceive)}</span>
          <span className="s">sessões futuras e pacotes em aberto</span>
        </div>
        <div className="card kpi">
          <span className="label">Horas no estúdio</span>
          <span className="v">{hours}h</span>
          <span className="s">sessões confirmadas</span>
        </div>
      </section>

      <section className="card">
        {lines.length ? (
          <div className="tscroll">
            <table className="fin">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Artista</th>
                  <th>Descrição</th>
                  <th className="r">Horas</th>
                  <th className="r">Valor</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) =>
                  l.kind === 'p' ? (
                    <tr key={l.key}>
                      <td className="mono c-date">{fmtDay(l.date)}</td>
                      <td className="c-artist">
                        <span className="dot" style={{ background: l.p.artist?.color || 'var(--accent)' }} />
                        {nameOf(l.p.artist)}
                      </td>
                      <td className="c-desc">
                        Pacote {l.p.name}
                        {Number(l.p.discount) > 0 ? <span className="muted"> · desconto {brl(l.p.discount)}</span> : null}
                      </td>
                      <td className="r mono c-h" data-l="Horas">{l.p.hours_total ? `${l.p.hours_total}h` : '—'}</td>
                      <td className="r mono c-v" data-l="Valor">{brl(net(l.p))}</td>
                      <td className="c-st">
                        {l.p.pay_status === 'pago' ? <span className="pill ok">Pago</span> : l.p.pay_status === 'informado' ? <span className="pill warn">Aguardando confirmação</span> : <span className="pill bad">Em aberto</span>}
                      </td>
                      <td className="r c-act">
                        {l.p.pay_status !== 'pago' && net(l.p) > 0 ? (
                          <ChargeModal cfg={pixCfg} className="btn sm pri" title="Cobrar com Pix" amount={money(net(l.p))} who={nameOf(l.p.artist)} target={{ kind: 'purchase', id: l.p.id }}>
                            Cobrar
                          </ChargeModal>
                        ) : null}
                        {l.p.pay_status === 'pago' ? (
                          <Link href={`/financeiro/recibo/pacote/${l.p.id}`} className="btn ghost sm">
                            Recibo
                          </Link>
                        ) : null}
                        <PurchaseAction id={l.p.id} status={l.p.pay_status} />
                      </td>
                    </tr>
                  ) : (
                    <tr key={l.key}>
                      <td className="mono c-date">{fmtDay(l.b.date)}</td>
                      <td className="c-artist">
                        <span className="dot" style={{ background: l.b.artist?.color || 'var(--accent)' }} />
                        {nameOf(l.b.artist)}
                      </td>
                      <td className="c-desc">
                        {l.b.service_name}
                        {l.b.note ? <span className="muted"> · {l.b.note}</span> : null}
                        {Number(l.b.discount) > 0 ? <span className="muted"> · desconto {brl(l.b.discount)}</span> : null}
                      </td>
                      <td className="r mono c-h" data-l="Horas">{l.b.duration}h</td>
                      <td className="r mono c-v" data-l="Valor">{l.b.pay_status === 'pacote' ? 'no pacote' : brl(net(l.b))}</td>
                      <td className="c-st">
                        <StatusPill b={l.b} today={today} />
                      </td>
                      <td className="r c-act">
                        {l.b.pay_status === 'pacote' ? (
                          <PayAction id={l.b.id} status="pago" />
                        ) : (
                          <>
                            {l.b.pay_status !== 'pago' && net(l.b) > 0 ? (
                              <ChargeModal cfg={pixCfg} className="btn sm pri" title="Cobrar com Pix" amount={money(net(l.b))} who={nameOf(l.b.artist)} target={{ kind: 'booking', id: l.b.id }}>
                                Cobrar
                              </ChargeModal>
                            ) : null}
                            {l.b.pay_status === 'pago' ? (
                              <Link href={`/financeiro/recibo/sessao/${l.b.id}`} className="btn ghost sm">
                                Recibo
                              </Link>
                            ) : null}
                            <PayAction id={l.b.id} status={l.b.pay_status} />
                            <UsePackage bookingId={l.b.id} options={(credits.get(l.b.artist?.id) || []).filter((c) => c.left >= l.b.duration)} />
                          </>
                        )}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">Nenhuma sessão confirmada neste mês. As sessões confirmadas na agenda aparecem aqui sozinhas.</p>
        )}
      </section>
      {hasPacotes ? (
        <section className="card stack">
          <div className="card-h">
            <h2>Cupons</h2>
            <CupomModal className="btn sm">
              <Icon name="plus" size={14} />
              Novo cupom
            </CupomModal>
          </div>
          {coupons.length ? (
            <ul className="svc-cards">
              {coupons.map((c) => (
                <CupomRow key={c.id} c={c} today={today} />
              ))}
            </ul>
          ) : (
            <p className="empty">Nenhum cupom ainda. Crie um código de desconto para sessões ou pacotes.</p>
          )}
          <ReferralHours hours={cfg.referral_hours} />
        </section>
      ) : (
        <div className="note warn">
          Para ativar <b>pacotes, cupons e indicação</b>, rode a migração <code>0010_pacotes_cupons_indicacao.sql</code> no Supabase (passo a passo no README).
        </div>
      )}
      <p className="muted small">
        Pacotes e preços ficam em <Link href="/servicos">Serviços</Link>. Sessões pagas com pacote não somam de novo: o valor entra quando o pacote é pago.
      </p>
    </>
  );
}
