import PageTop from '@/components/page-top';
import { requireProfile } from '@/lib/auth';
import { brl, fmtDay, hrs, todaySP } from '@/lib/dates';
import { pixPayload } from '@/lib/pix';
import PixPay from './pay';
import { BuyPackage, CancelPurchase, ReferralCard } from './loja';

export const metadata = { title: 'Pagamentos' };

export default async function PagamentosPage() {
  const { supabase, profile } = await requireProfile();
  const today = todaySP();
  let [{ data: cfg }, res, pkRes, purRes, meRes] = await Promise.all([
    supabase.from('settings').select('*').single(),
    supabase
      .from('bookings')
      .select('id, date, start_hour, duration, price, service_name, pay_status, discount')
      .eq('artist_id', profile.id)
      .eq('status', 'confirmado')
      .order('date', { ascending: false })
      .limit(100),
    supabase.from('packages').select('id, name, description, price, hours').eq('active', true).order('sort').order('name'),
    supabase.from('purchases').select('id, name, price, discount, hours_total, hours_used, pay_status, source, created_at').eq('artist_id', profile.id).order('created_at', { ascending: false }),
    supabase.from('profiles').select('referral_code, referred_by').eq('id', profile.id).single(),
  ]);
  const hasPacotes = !pkRes.error && !purRes.error;
  const packages = hasPacotes ? pkRes.data || [] : [];
  const purchases = hasPacotes ? purRes.data || [] : [];
  const net = (x) => Math.max(0, Number(x.price) - Number(x.discount || 0));

  if (res.error && /discount/.test(res.error.message || '')) {
    res = await supabase
      .from('bookings')
      .select('id, date, start_hour, duration, price, service_name, pay_status')
      .eq('artist_id', profile.id)
      .eq('status', 'confirmado')
      .order('date', { ascending: false })
      .limit(100);
  }
  if (res.error) {
    return (
      <>
        <PageTop title="Pagamentos" subtitle="Suas sessões e o Pix do estúdio" />
        <div className="note warn">Os pagamentos ainda não foram ativados pelo estúdio. Volte mais tarde.</div>
      </>
    );
  }

  const rows = res.data || [];
  const open = rows.filter((b) => b.pay_status === 'aberto' || b.pay_status === 'informado');
  const openPur = purchases.filter((p) => p.source === 'compra' && p.pay_status !== 'pago');
  const due = open.reduce((s, b) => s + net(b), 0) + openPur.reduce((s, p) => s + net(p), 0);
  const hoursLeft = purchases.filter((p) => p.pay_status === 'pago' && p.hours_total).reduce((s, p) => s + p.hours_total - p.hours_used, 0);
  const earned = purchases.filter((p) => p.source === 'indicacao').reduce((s, p) => s + (p.hours_total || 0), 0);
  const hasPix = Boolean(cfg?.pix_key);

  return (
    <>
      <PageTop title="Pagamentos" subtitle="Suas sessões e o Pix do estúdio" />
      <section className="kpis fin-kpis two">
        <div className="card kpi hot">
          <span className="label">Em aberto</span>
          <span className="v">{brl(due)}</span>
          <span className="s">{open.length + openPur.length} {open.length + openPur.length === 1 ? 'cobrança' : 'cobranças'}</span>
        </div>
        <div className="card kpi">
          <span className="label">{hoursLeft ? 'Horas em pacote' : 'Pago'}</span>
          <span className="v">{hoursLeft ? `${hoursLeft}h` : brl(rows.filter((b) => b.pay_status === 'pago').reduce((s, b) => s + net(b), 0) + purchases.filter((p) => p.source === 'compra' && p.pay_status === 'pago').reduce((s, p) => s + net(p), 0))}</span>
          <span className="s">{hoursLeft ? 'de gravação nos seus pacotes' : 'já quitado'}</span>
        </div>
      </section>
      {!hasPix ? <div className="note warn">O estúdio ainda não cadastrou a chave Pix. Assim que cadastrar, o botão de pagar aparece aqui.</div> : null}
      <section className="card stack">
        <div className="card-h">
          <h2>Sessões</h2>
        </div>
        {rows.length ? (
          <ul className="pay-list">
            {rows.map((b) => (
              <li key={b.id}>
                <div className="pay-main">
                  <b>{b.service_name}</b>
                  <span className="muted small">
                    {fmtDay(b.date)} · {hrs(b.start_hour, b.duration)}
                  </span>
                </div>
                <b className="mono">
                  {Number(b.discount) > 0 ? <s className="muted small">{brl(b.price)}</s> : null} {b.pay_status === 'pacote' ? 'no pacote' : brl(net(b))}
                </b>
                <div className="pay-act">
                  {b.pay_status === 'pago' ? <span className="pill ok">Pago</span> : null}
                  {b.pay_status === 'pacote' ? <span className="pill ok">Pago com pacote</span> : null}
                  {b.pay_status === 'informado' ? <span className="pill warn">Aguardando confirmação</span> : null}
                  {b.pay_status === 'aberto' && hasPix ? (
                    <PixPay
                      id={b.id}
                      amount={brl(net(b))}
                      coupon={hasPacotes && Number(b.discount) === 0}
                      payload={net(b) > 0 ? pixPayload({ key: cfg.pix_key, name: cfg.pix_name, city: cfg.pix_city, amount: net(b), txid: `XM${b.id.replace(/-/g, '').slice(0, 20)}` }) : ''}
                    />
                  ) : null}
                  {b.pay_status === 'aberto' && !hasPix ? <span className="pill bad">{b.date > today ? 'Agendado' : 'Em aberto'}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Quando uma sessão sua for confirmada, ela aparece aqui para você pagar por Pix.</p>
        )}
      </section>
      {hasPacotes ? (
        <>
          {purchases.length ? (
            <section className="card stack">
              <div className="card-h">
                <h2>Meus pacotes</h2>
              </div>
              <ul className="pay-list">
                {purchases.map((p) => (
                  <li key={p.id}>
                    <div className="pay-main">
                      <b>{p.name}</b>
                      <span className="muted small">
                        {p.hours_total ? `${p.hours_total - p.hours_used}h restantes de ${p.hours_total}h` : 'pacote fechado'}
                        {p.source === 'indicacao' ? ' · bônus de indicação' : ''}
                        {Number(p.discount) > 0 ? ` · desconto ${brl(p.discount)}` : ''}
                      </span>
                    </div>
                    <b className="mono">{p.source === 'indicacao' ? 'bônus' : brl(net(p))}</b>
                    <div className="pay-act">
                      {p.pay_status === 'pago' ? <span className="pill ok">{p.source === 'indicacao' ? 'Ganho' : 'Pago'}</span> : null}
                      {p.pay_status === 'informado' ? <span className="pill warn">Aguardando confirmação</span> : null}
                      {p.pay_status === 'aberto' && hasPix ? (
                        <>
                          <PixPay
                            id={p.id}
                            kind="purchase"
                            amount={brl(net(p))}
                            payload={net(p) > 0 ? pixPayload({ key: cfg.pix_key, name: cfg.pix_name, city: cfg.pix_city, amount: net(p), txid: `XMP${p.id.replace(/-/g, '').slice(0, 20)}` }) : ''}
                          />
                          <CancelPurchase id={p.id} />
                        </>
                      ) : null}
                      {p.pay_status === 'aberto' && !hasPix ? <span className="pill bad">Em aberto</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {packages.length ? (
            <section className="card stack">
              <div className="card-h">
                <h2>Pacotes à venda</h2>
              </div>
              <ul className="svc-cards">
                {packages.map((k) => (
                  <li key={k.id} className="svc-card">
                    <div className="svc-main">
                      <b>{k.name}</b>
                      {k.description ? <span className="muted small">{k.description}</span> : null}
                    </div>
                    <div className="svc-price">
                      <b className="mono">{brl(k.price)}</b>
                      <span className="muted small">{k.hours ? `${k.hours}h de gravação` : 'pacote fechado'}</span>
                    </div>
                    <div className="svc-act">
                      <BuyPackage id={k.id} name={k.name} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {meRes.data?.referral_code ? (
            <ReferralCard code={meRes.data.referral_code} hasReferrer={Boolean(meRes.data.referred_by)} bonus={cfg?.referral_hours} earned={earned} />
          ) : null}
        </>
      ) : null}
    </>
  );
}
