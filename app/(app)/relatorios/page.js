import Link from 'next/link';
import PageTop from '@/components/page-top';
import { requireProfile } from '@/lib/auth';
import { MESF, MES, brl, dowIndex, monthEnd, pad, todaySP, DOW } from '@/lib/dates';
import ExportCsv from './export';

export const metadata = { title: 'Relatórios' };

const nameOf = (p) => p?.stage_name || p?.name || '—';
const net = (b) => Math.max(0, Number(b.price) - Number(b.discount || 0));
const PERIODS = [
  [3, '3 meses'],
  [6, '6 meses'],
  [12, '12 meses'],
];
const spDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function Bars({ list, fmt, max }) {
  return (
    <ul className="rank">
      {list.map((r) => (
        <li key={r.key}>
          <div className="rk-top">
            <span className="rk-name">
              {r.color ? <span className="dot" style={{ background: r.color }} /> : null}
              {r.label}
            </span>
            <b className="mono">{fmt(r)}</b>
          </div>
          <div className="rk-bar">
            <i style={{ width: `${max ? Math.max(2, (r.v / max) * 100) : 0}%` }} />
          </div>
          {r.sub ? <span className="muted small">{r.sub}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export default async function RelatoriosPage({ searchParams }) {
  const { supabase } = await requireProfile(['admin']);
  const sp = await searchParams;
  const n = [3, 6, 12].includes(Number(sp?.p)) ? Number(sp.p) : 6;
  const today = todaySP();
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  const months = [];
  for (let k = n - 1; k >= 0; k -= 1) {
    const d = new Date(Date.UTC(y, m - k, 1));
    months.push({ key: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`, label: MES[d.getUTCMonth()], full: `${MESF[d.getUTCMonth()]} ${d.getUTCFullYear()}` });
  }
  const from = `${months[0].key}-01`;
  const to = monthEnd(today);

  const SESS = 'id, date, start_hour, duration, status, price, service_name, artist_id, guest_name, pay_status, discount, coupon:coupons(code), artist:profiles!bookings_artist_id_fkey(id, name, stage_name, color)';
  const SESS_OLD = 'id, date, start_hour, duration, status, price, service_name, artist_id, pay_status, artist:profiles!bookings_artist_id_fkey(id, name, stage_name, color)';
  const range = (q) => q.gte('date', from).lte('date', to).in('status', ['confirmado', 'cancelado']).order('date').limit(5000);
  let sRes = await range(supabase.from('bookings').select(SESS));
  let legacy = false;
  if (sRes.error) {
    legacy = true;
    sRes = await range(supabase.from('bookings').select(SESS_OLD));
  }
  const pRes = legacy
    ? { data: [] }
    : await supabase
        .from('purchases')
        .select('id, name, price, discount, hours_total, pay_status, source, created_at, artist_id, coupon:coupons(code), artist:profiles(id, name, stage_name, color)')
        .gte('created_at', `${from}T00:00:00-03:00`)
        .lte('created_at', `${to}T23:59:59-03:00`)
        .limit(5000);

  if (sRes.error) {
    return (
      <>
        <PageTop title="Relatórios" subtitle="Faturamento, horas e desempenho do estúdio" />
        <p className="err">Não consegui carregar os dados. Tente de novo em instantes.</p>
      </>
    );
  }

  const all = sRes.data || [];
  const sessions = all.filter((b) => b.status === 'confirmado').map((b) => (!b.artist && b.guest_name ? { ...b, artist: { name: b.guest_name }, artist_id: `g:${b.guest_name.toLowerCase()}` } : b));
  const cancelled = all.length - sessions.length;
  const buys = (pRes.data || []).filter((p) => p.source === 'compra');
  const bonus = (pRes.data || []).filter((p) => p.source === 'indicacao');

  // lançamentos de dinheiro: sessões (menos as pagas com pacote) + pacotes comprados
  const money = [
    ...sessions.filter((b) => b.pay_status !== 'pacote').map((b) => ({ month: b.date.slice(0, 7), v: net(b), paid: b.pay_status === 'pago' })),
    ...buys.map((p) => ({ month: spDay(p.created_at).slice(0, 7), v: net(p), paid: p.pay_status === 'pago' })),
  ];
  const total = money.reduce((s, x) => s + x.v, 0);
  const received = money.filter((x) => x.paid).reduce((s, x) => s + x.v, 0);
  const hours = sessions.reduce((s, b) => s + b.duration, 0);

  const perMonth = months.map((mo) => {
    const rows = money.filter((x) => x.month === mo.key);
    const v = rows.reduce((s, x) => s + x.v, 0);
    const paid = rows.filter((x) => x.paid).reduce((s, x) => s + x.v, 0);
    const h = sessions.filter((b) => b.date.startsWith(mo.key)).reduce((s, b) => s + b.duration, 0);
    return { ...mo, v, paid, h };
  });
  const maxMonth = Math.max(1, ...perMonth.map((x) => x.v));

  // por artista
  const art = new Map();
  const slot = (a, id) => {
    if (!art.has(id)) art.set(id, { key: id, label: nameOf(a), color: a?.color, v: 0, h: 0, n: 0 });
    return art.get(id);
  };
  for (const b of sessions) {
    const x = slot(b.artist, b.artist_id);
    x.h += b.duration;
    x.n += 1;
    if (b.pay_status !== 'pacote') x.v += net(b);
  }
  for (const p of buys) slot(p.artist, p.artist_id).v += net(p);
  const artists = [...art.values()].sort((a, b) => b.v - a.v || b.h - a.h);
  const topArtists = artists.slice(0, 8).map((a) => ({ ...a, sub: `${a.n} ${a.n === 1 ? 'sessão' : 'sessões'} · ${a.h}h` }));

  // por serviço
  const svc = new Map();
  for (const b of sessions) {
    const x = svc.get(b.service_name) || { key: b.service_name, label: b.service_name || '—', v: 0, h: 0, n: 0 };
    x.h += b.duration;
    x.n += 1;
    if (b.pay_status !== 'pacote') x.v += net(b);
    svc.set(b.service_name, x);
  }
  const services = [...svc.values()].sort((a, b) => b.h - a.h).map((s) => ({ ...s, sub: `${s.n} ${s.n === 1 ? 'sessão' : 'sessões'} · ${brl(s.v)}` }));

  // dias da semana
  const dow = DOW.map((label, i) => ({ key: label, label, v: sessions.filter((b) => dowIndex(b.date) === i).reduce((s, b) => s + b.duration, 0) }));

  // pacotes e cupons
  const discountSessions = sessions.reduce((s, b) => s + Number(b.discount || 0), 0);
  const discountBuys = buys.reduce((s, p) => s + Number(p.discount || 0), 0);
  const coup = new Map();
  for (const x of [...sessions, ...buys]) {
    const code = x.coupon?.code;
    if (!code) continue;
    const c = coup.get(code) || { code, uses: 0, off: 0 };
    c.uses += 1;
    c.off += Number(x.discount || 0);
    coup.set(code, c);
  }
  const coupons = [...coup.values()].sort((a, b) => b.uses - a.uses).slice(0, 5);
  const pkg = new Map();
  for (const p of buys) {
    const c = pkg.get(p.name) || { name: p.name, n: 0, v: 0 };
    c.n += 1;
    c.v += net(p);
    pkg.set(p.name, c);
  }
  const packages = [...pkg.values()].sort((a, b) => b.n - a.n);
  const packHours = sessions.filter((b) => b.pay_status === 'pacote').reduce((s, b) => s + b.duration, 0);

  const csv = [
    ['Tipo', 'Data', 'Artista', 'Descrição', 'Horas', 'Valor cheio', 'Desconto', 'Valor final', 'Cupom', 'Situação'],
    ...sessions.map((b) => ['Sessão', b.date, nameOf(b.artist), b.service_name, b.duration, Number(b.price), Number(b.discount || 0), b.pay_status === 'pacote' ? 0 : net(b), b.coupon?.code || '', b.pay_status]),
    ...buys.map((p) => ['Pacote', spDay(p.created_at), nameOf(p.artist), p.name, p.hours_total || '', Number(p.price), Number(p.discount || 0), net(p), p.coupon?.code || '', p.pay_status]),
  ];

  const avg = sessions.length ? total / sessions.length : 0;
  const cancelRate = pctOf(cancelled, all.length);

  return (
    <>
      <PageTop title="Relatórios" subtitle={`${months[0].full} a ${months[months.length - 1].full}`}>
        <ExportCsv rows={csv} name={`xeque-mate-${months[0].key}_a_${months[months.length - 1].key}.csv`} />
      </PageTop>

      <nav className="seg ptabs" aria-label="Período">
        {PERIODS.map(([v, label]) => (
          <Link key={v} href={`/relatorios?p=${v}`} className={n === v ? 'on' : ''}>
            {label}
          </Link>
        ))}
      </nav>

      {legacy ? <div className="note warn">Para ver descontos, cupons e pacotes nos relatórios, rode a migração 0010 no Supabase.</div> : null}

      <section className="kpis fin-kpis">
        <div className="card kpi">
          <span className="label">Faturamento</span>
          <span className="v">{brl(total)}</span>
          <span className="s">{pctOf(received, total)}% já recebido</span>
        </div>
        <div className="card kpi">
          <span className="label">Horas no estúdio</span>
          <span className="v">{hours}h</span>
          <span className="s">{sessions.length} {sessions.length === 1 ? 'sessão' : 'sessões'}</span>
        </div>
        <div className="card kpi">
          <span className="label">Ticket médio</span>
          <span className="v">{brl(avg)}</span>
          <span className="s">por sessão</span>
        </div>
        <div className="card kpi">
          <span className="label">Cancelamentos</span>
          <span className="v">{cancelRate}%</span>
          <span className="s">{cancelled} de {all.length} pedidos</span>
        </div>
      </section>

      <section className="card stack">
        <div className="card-h">
          <h2>Faturamento por mês</h2>
          <span className="rlegend">
            <i className="k1" /> recebido <i className="k2" /> a receber
          </span>
        </div>
        <div className="rchart" role="img" aria-label="Gráfico de faturamento por mês">
          {perMonth.map((x) => (
            <div key={x.key} className="rcol" title={`${x.full}: ${brl(x.v)} · ${x.h}h`}>
              <span className="rv mono">{x.v ? brl(x.v) : ''}</span>
              <div className="rplot">
                <div className="rbar" style={{ height: `${(x.v / maxMonth) * 100}%` }}>
                  <i className="k2" style={{ flex: x.v - x.paid }} />
                  <i className="k1" style={{ flex: x.paid }} />
                </div>
              </div>
              <span className="rl">{x.label}</span>
              <span className="rh muted small">{x.h}h</span>
            </div>
          ))}
        </div>
      </section>

      <div className="rgrid">
        <section className="card stack">
          <div className="card-h">
            <h2>Artistas</h2>
            <span className="muted small">por faturamento</span>
          </div>
          {topArtists.length ? <Bars list={topArtists} max={Math.max(...topArtists.map((a) => a.v), 1)} fmt={(r) => brl(r.v)} /> : <p className="empty">Sem sessões no período.</p>}
        </section>
        <section className="card stack">
          <div className="card-h">
            <h2>Serviços</h2>
            <span className="muted small">por horas</span>
          </div>
          {services.length ? <Bars list={services} max={Math.max(...services.map((a) => a.h), 1)} fmt={(r) => `${r.h}h`} /> : <p className="empty">Sem sessões no período.</p>}
        </section>
        <section className="card stack">
          <div className="card-h">
            <h2>Dias da semana</h2>
            <span className="muted small">horas de estúdio</span>
          </div>
          <Bars list={dow} max={Math.max(...dow.map((a) => a.v), 1)} fmt={(r) => `${r.v}h`} />
        </section>
        <section className="card stack">
          <div className="card-h">
            <h2>Pacotes, cupons e indicação</h2>
          </div>
          <dl className="rstats">
            <div>
              <dt>Pacotes vendidos</dt>
              <dd>
                {buys.length} · {brl(buys.reduce((s, p) => s + net(p), 0))}
              </dd>
            </div>
            <div>
              <dt>Horas pagas com pacote</dt>
              <dd>{packHours}h</dd>
            </div>
            <div>
              <dt>Descontos dados</dt>
              <dd>{brl(discountSessions + discountBuys)}</dd>
            </div>
            <div>
              <dt>Bônus de indicação</dt>
              <dd>
                {bonus.length} {bonus.length === 1 ? 'vez' : 'vezes'} · {bonus.reduce((s, p) => s + (p.hours_total || 0), 0)}h
              </dd>
            </div>
          </dl>
          {packages.length ? (
            <p className="muted small">Mais vendidos: {packages.slice(0, 3).map((p) => `${p.name} (${p.n})`).join(', ')}.</p>
          ) : null}
          {coupons.length ? (
            <p className="muted small">Cupons mais usados: {coupons.map((c) => `${c.code} (${c.uses}×, ${brl(c.off)})`).join(', ')}.</p>
          ) : null}
        </section>
      </div>
      <p className="muted small">
        Valores consideram sessões confirmadas e pacotes comprados no período. Sessões pagas com pacote não somam de novo. Detalhe e cobrança em <Link href="/financeiro">Financeiro</Link>.
      </p>
    </>
  );
}
