import Link from 'next/link';
import PageTop from '@/components/page-top';
import { requireProfile } from '@/lib/auth';
import { BOOKING_SELECT } from '@/lib/queries';
import { MESF, brl, fmtDay, monthEnd, monthStart, pad, todaySP } from '@/lib/dates';
import { MonthSelect, PayAction, PixModal } from './controls';

export const metadata = { title: 'Financeiro' };

const PAY_SELECT = `${BOOKING_SELECT}, pay_status, paid_at`;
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

  const [cfgRes, monthRes, pendRes] = await Promise.all([
    supabase.from('settings').select('*').single(),
    supabase.from('bookings').select(PAY_SELECT).eq('status', 'confirmado').gte('date', from).lte('date', to).order('date').order('start_hour'),
    supabase.from('bookings').select(PAY_SELECT).eq('status', 'confirmado').eq('pay_status', 'informado').order('date'),
  ]);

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
  const rows = monthRes.data || [];
  const pending = pendRes.data || [];
  const total = rows.reduce((s, b) => s + Number(b.price), 0);
  const received = rows.filter((b) => b.pay_status === 'pago').reduce((s, b) => s + Number(b.price), 0);
  const toReceive = total - received;
  const hours = rows.reduce((s, b) => s + b.duration, 0);
  const pct = total ? Math.round((received / total) * 100) : 0;

  return (
    <>
      <PageTop title="Financeiro" subtitle="Sessões com pagamento por Pix">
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

      {pending.length ? (
        <section className="card stack">
          <div className="card-h">
            <h2>Pix para confirmar</h2>
            <span className="pill warn">{pending.length}</span>
          </div>
          <ul className="fin-pend">
            {pending.map((b) => (
              <li key={b.id}>
                <div>
                  <b>
                    {nameOf(b.artist)} · {brl(b.price)}
                  </b>
                  <span className="muted small">
                    {b.service_name} · {b.duration}h · {fmtDay(b.date)}
                  </span>
                </div>
                <PayAction id={b.id} status="informado" compact />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="kpis fin-kpis">
        <div className="card kpi">
          <span className="label">Total do mês</span>
          <span className="v">{brl(total)}</span>
          <span className="s">{rows.length} {rows.length === 1 ? 'lançamento' : 'lançamentos'}</span>
        </div>
        <div className="card kpi">
          <span className="label">Recebido</span>
          <span className="v">{brl(received)}</span>
          <span className="s">{pct}% do total</span>
        </div>
        <div className="card kpi hot">
          <span className="label">A receber</span>
          <span className="v">{brl(toReceive)}</span>
          <span className="s">inclui sessões futuras do mês</span>
        </div>
        <div className="card kpi">
          <span className="label">Horas no estúdio</span>
          <span className="v">{hours}h</span>
          <span className="s">sessões confirmadas</span>
        </div>
      </section>

      <section className="card">
        {rows.length ? (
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
                {rows.map((b) => (
                  <tr key={b.id}>
                    <td className="mono c-date">{fmtDay(b.date)}</td>
                    <td className="c-artist">
                      <span className="dot" style={{ background: b.artist?.color || 'var(--accent)' }} />
                      {nameOf(b.artist)}
                    </td>
                    <td className="c-desc">
                      {b.service_name}
                      {b.note ? <span className="muted"> · {b.note}</span> : null}
                    </td>
                    <td className="r mono c-h" data-l="Horas">{b.duration}h</td>
                    <td className="r mono c-v" data-l="Valor">{brl(b.price)}</td>
                    <td className="c-st">
                      <StatusPill b={b} today={today} />
                    </td>
                    <td className="r c-act">
                      <PayAction id={b.id} status={b.pay_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">Nenhuma sessão confirmada neste mês. As sessões confirmadas na agenda aparecem aqui sozinhas.</p>
        )}
      </section>
      <p className="muted small">
        Pacotes, cupons e indicação entram na próxima etapa. Hoje cada sessão confirmada gera a cobrança com o preço do serviço. <Link href="/servicos">Ver serviços e preços</Link>
      </p>
    </>
  );
}
