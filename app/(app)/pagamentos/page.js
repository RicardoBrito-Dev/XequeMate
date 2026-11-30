import PageTop from '@/components/page-top';
import { requireProfile } from '@/lib/auth';
import { brl, fmtDay, hrs, todaySP } from '@/lib/dates';
import { pixPayload } from '@/lib/pix';
import PixPay from './pay';

export const metadata = { title: 'Pagamentos' };

export default async function PagamentosPage() {
  const { supabase, profile } = await requireProfile();
  const today = todaySP();
  const [{ data: cfg }, res] = await Promise.all([
    supabase.from('settings').select('*').single(),
    supabase
      .from('bookings')
      .select('id, date, start_hour, duration, price, service_name, pay_status')
      .eq('artist_id', profile.id)
      .eq('status', 'confirmado')
      .order('date', { ascending: false })
      .limit(100),
  ]);

  if (res.error) {
    return (
      <>
        <PageTop title="Pagamentos" subtitle="Suas sessões e o Pix do estúdio" />
        <div className="note warn">Os pagamentos ainda não foram ativados pelo estúdio. Volte mais tarde.</div>
      </>
    );
  }

  const rows = res.data || [];
  const open = rows.filter((b) => b.pay_status !== 'pago');
  const due = open.reduce((s, b) => s + Number(b.price), 0);
  const hasPix = Boolean(cfg?.pix_key);

  return (
    <>
      <PageTop title="Pagamentos" subtitle="Suas sessões e o Pix do estúdio" />
      <section className="kpis fin-kpis two">
        <div className="card kpi hot">
          <span className="label">Em aberto</span>
          <span className="v">{brl(due)}</span>
          <span className="s">{open.length} {open.length === 1 ? 'sessão' : 'sessões'}</span>
        </div>
        <div className="card kpi">
          <span className="label">Pago</span>
          <span className="v">{brl(rows.filter((b) => b.pay_status === 'pago').reduce((s, b) => s + Number(b.price), 0))}</span>
          <span className="s">sessões já quitadas</span>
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
                <b className="mono">{brl(b.price)}</b>
                <div className="pay-act">
                  {b.pay_status === 'pago' ? <span className="pill ok">Pago</span> : null}
                  {b.pay_status === 'informado' ? <span className="pill warn">Aguardando confirmação</span> : null}
                  {b.pay_status === 'aberto' && hasPix ? (
                    <PixPay
                      id={b.id}
                      amount={brl(b.price)}
                      payload={pixPayload({ key: cfg.pix_key, name: cfg.pix_name, city: cfg.pix_city, amount: Number(b.price), txid: `XM${b.id.replace(/-/g, '').slice(0, 20)}` })}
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
    </>
  );
}
