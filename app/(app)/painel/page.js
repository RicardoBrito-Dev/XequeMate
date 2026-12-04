import Link from 'next/link';
import PageTop from '@/components/page-top';
import Icon from '@/components/icon';
import { requireProfile } from '@/lib/auth';
import { BOOKING_SELECT, EVENT_SELECT, guestify } from '@/lib/queries';
import { approveBooking, rejectBooking } from '@/lib/actions/agenda';
import { approveChange, rejectChange } from '@/lib/actions/alteracoes';
import { DOW, MESF, addDays, brl, daysBetween, dowIndex, fmtDay, hrs, monthEnd, monthStart, parseDay, todaySP, weekOffset, weekStart } from '@/lib/dates';

export const metadata = { title: 'Painel' };

export default async function PainelPage() {
  const { supabase, profile } = await requireProfile();
  const today = todaySP();
  const d = parseDay(today);
  const dateLine = `${DOW[dowIndex(today)]}, ${d.getUTCDate()} de ${MESF[d.getUTCMonth()]}`;

  if (profile.role === 'artist') return <ArtistPanel supabase={supabase} profile={profile} today={today} dateLine={dateLine} />;
  return <TeamPanel supabase={supabase} profile={profile} today={today} dateLine={dateLine} />;
}

function SessionRow({ b, showArtist }) {
  const week = weekOffset(todaySP(), b.date);
  return (
    <Link href={`/agenda?semana=${week}&sessao=${b.id}`} className="row link-row">
      <span className="dot" style={{ '--c': b.artist?.color || '#6fcf9f' }} />
      <div className="grow">
        <b>
          {showArtist ? `${b.artist?.stage_name || b.artist?.name} · ` : ''}
          {b.service_name}
        </b>
        <span>{b.status === 'pendente' ? 'Aguardando aprovação' : b.note || (b.engineer ? `Técnico: ${b.engineer.name}` : 'Estúdio')}</span>
      </div>
      <div className="when">
        <b>{b.date === todaySP() ? 'Hoje' : fmtDay(b.date)}</b>
        {hrs(b.start_hour, b.duration)}
      </div>
    </Link>
  );
}

function EventRow({ e, showArtist, today }) {
  return (
    <Link href="/agenda/artistas" className="row link-row">
      <span className="dot" style={{ '--c': e.artist?.color || '#6fcf9f' }} />
      <div className="grow">
        <b>{e.title}</b>
        <span>
          {showArtist ? `${e.artist?.stage_name || e.artist?.name} · ` : ''}
          {e.kind}
          {e.place ? ` · ${e.place}` : ''}
          {e.status === 'a confirmar' ? ' · a confirmar' : ''}
        </span>
      </div>
      <div className="when">
        <b>{e.date === today ? 'Hoje' : fmtDay(e.date)}</b>
        {e.time ? String(e.time).slice(0, 5) : ''}
        {e.fee ? (
          <>
            <br />
            <span className="fee">{brl(e.fee)}</span>
          </>
        ) : null}
      </div>
    </Link>
  );
}

const FREE_BYTES = 10 * 1024 ** 3; // plano grátis do R2: 10 GB
function fmtBytes(b) {
  return b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} GB` : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`;
}

// Quanto do armazenamento de áudio (R2) já foi usado
async function StorageNote({ supabase }) {
  let res = await supabase.from('track_versions').select('size_bytes, preview_size').limit(50000);
  if (res.error) res = await supabase.from('track_versions').select('size_bytes').limit(50000);
  if (res.error) return null;
  const bytes = (res.data || []).reduce((s, v) => s + Number(v.size_bytes || 0) + Number(v.preview_size || 0), 0);
  const pct = (bytes / FREE_BYTES) * 100;
  const warn = pct >= 80;
  return (
    <div className={`note storage ${warn ? 'warn' : ''}`}>
      <div className="storage-row">
        <span>
          Armazenamento de áudio: <b>{fmtBytes(bytes)}</b> de {fmtBytes(FREE_BYTES)} grátis no R2
        </span>
        <span className="mono muted">{Math.min(999, Math.round(pct))}%</span>
      </div>
      <div className="meter">
        <i style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      {warn ? <span className="small">Perto do limite grátis. O excedente custa cerca de US$ 0,015 por GB ao mês. Apague versões antigas que não precisa mais.</span> : null}
    </div>
  );
}

// Admin: o que está esperando uma decisão ou cobrança (some quando não há nada)
async function AttentionNote({ supabase, today }) {
  const head = (q) => q.then((r) => r, () => ({ count: 0, data: null, error: true }));
  const [pix, pixPack, unpaid, docs, late] = await Promise.all([
    head(supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('pay_status', 'informado')),
    head(supabase.from('purchases').select('id', { count: 'exact', head: true }).eq('pay_status', 'informado')),
    head(supabase.from('bookings').select('price').eq('status', 'confirmado').eq('pay_status', 'aberto').lt('date', today).gt('price', 0).limit(1000)),
    head(supabase.from('documents').select('id', { count: 'exact', head: true }).eq('status', 'enviado')),
    head(supabase.from('projects').select('id', { count: 'exact', head: true }).neq('stage', 'concluido').lt('due_date', today)),
  ]);
  const n = (r) => (r?.error ? 0 : r?.count || 0);
  const unpaidRows = unpaid?.error ? [] : unpaid?.data || [];
  const unpaidSum = unpaidRows.reduce((t, b) => t + Number(b.price), 0);
  const items = [
    { n: n(pix) + n(pixPack), href: '/financeiro', text: 'Pix informado para você conferir', tone: 'warn' },
    { n: unpaidRows.length, href: '/financeiro', text: `sessões já feitas sem pagamento (${brl(unpaidSum)})`, tone: 'warn' },
    { n: n(docs), href: '/documentos', text: 'documentos esperando assinatura' },
    { n: n(late), href: '/projetos', text: 'projetos com prazo vencido', tone: 'warn' },
  ].filter((i) => i.n > 0);
  if (!items.length) return null;
  return (
    <section className="card attention">
      <div className="card-h">
        <h2>Precisa de atenção</h2>
      </div>
      <ul className="attn-list">
        {items.map((i) => (
          <li key={i.text}>
            <Link href={i.href}>
              <span className={`pill ${i.tone || ''}`}>{i.n}</span>
              <span>{i.text}</span>
              <Icon name="right" size={16} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function TeamPanel({ supabase, profile, today, dateLine }) {
  const admin = profile.role === 'admin';
  const ms = monthStart(today);
  const me = monthEnd(today);
  const ws = weekStart(today);
  const we = addDays(ws, 6);

  const [{ data: cfg }, { data: month }, { data: pendingRaw }, { data: upcomingRaw }, { count: artistCount }, { data: shows }] = await Promise.all([
    supabase.from('settings').select('open_hour, close_hour').single(),
    supabase.from('bookings').select('date, duration, price, status, engineer_id').gte('date', ms).lte('date', me).eq('status', 'confirmado'),
    supabase.from('bookings').select(BOOKING_SELECT).eq('status', 'pendente').gte('date', today).order('date').order('start_hour').limit(8),
    supabase.from('bookings').select(BOOKING_SELECT).neq('status', 'cancelado').gte('date', today).order('date').order('start_hour').limit(8),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'artist').eq('active', true),
    supabase.from('events').select(EVENT_SELECT).eq('kind', 'Show').gte('date', today).order('date').order('time', { nullsFirst: true }).limit(6),
  ]);

  const pending = (pendingRaw || []).map(guestify);
  const upcoming = (upcomingRaw || []).map(guestify);

  // Pedidos de alteração de horário feitos pelos artistas (some se a migração 0016 ainda não rodou)
  const reqRes = await supabase
    .from('booking_requests')
    .select('id, new_date, new_start, new_duration, note, booking:bookings!booking_requests_booking_id_fkey(date, start_hour, duration, service_name), artist:profiles!booking_requests_artist_id_fkey(name, stage_name)')
    .eq('status', 'pendente')
    .order('created_at')
    .limit(10)
    .then((r) => r, () => ({ data: [] }));
  const changes = reqRes.error ? [] : reqRes.data || [];

  const rows = month || [];
  const revenue = rows.filter((b) => b.date <= today).reduce((s, b) => s + Number(b.price), 0);
  const booked = rows.reduce((s, b) => s + Number(b.price), 0);
  const weekRows = rows.filter((b) => b.date >= ws && b.date <= we);
  const weekHours = weekRows.reduce((s, b) => s + b.duration, 0);
  const capacity = 7 * ((cfg?.close_hour ?? 23) - (cfg?.open_hour ?? 9));
  const occ = capacity ? Math.round((weekHours / capacity) * 100) : 0;
  const todayRows = (upcoming || []).filter((b) => b.date === today);
  const mine = rows.filter((b) => b.engineer_id === profile.id && b.date >= today).length;
  const firstName = (profile.name || '').split(' ')[0];

  return (
    <>
      <PageTop title={admin ? 'Painel do estúdio' : `Fala, ${firstName}`} subtitle={dateLine}>
        <Link href="/agenda?novo=1" className="btn pri">
          <Icon name="plus" size={16} />
          Nova sessão
        </Link>
      </PageTop>

      {admin ? <AttentionNote supabase={supabase} today={today} /> : null}
      {admin ? <StorageNote supabase={supabase} /> : null}

      <section className="kpis">
        {admin ? (
          <div className="card kpi">
            <span className="label">Faturado em {MESF[parseDay(today).getUTCMonth()]}</span>
            <span className="v">{brl(revenue)}</span>
            <span className="s">{brl(booked)} com as sessões já marcadas no mês</span>
          </div>
        ) : (
          <div className="card kpi">
            <span className="label">Sessões hoje</span>
            <span className="v">{todayRows.length}</span>
            <span className="s">{todayRows.reduce((s, b) => s + b.duration, 0)}h de estúdio</span>
          </div>
        )}
        <div className="card kpi">
          <span className="label">Ocupação da semana</span>
          <span className="v">{occ}%</span>
          <div className="meter">
            <i style={{ width: `${Math.min(occ, 100)}%` }} />
          </div>
          <span className="s">
            {weekHours}h de {capacity}h
          </span>
        </div>
        <div className={`card kpi ${(pending || []).length ? 'hot' : ''}`}>
          <span className="label">Aguardando aprovação</span>
          <span className="v">{(pending || []).length}</span>
          <span className="s">pedidos de horário</span>
        </div>
        <div className="card kpi">
          <span className="label">{admin ? 'Artistas ativos' : 'Comigo este mês'}</span>
          <span className="v">{admin ? artistCount ?? 0 : mine}</span>
          <span className="s">{admin ? 'com acesso ao app' : 'sessões confirmadas'}</span>
        </div>
      </section>

      {changes.length ? (
        <section className="card stack">
          <div className="card-h">
            <h2>Pedidos de alteração</h2>
            <span className="pill warn">{changes.length}</span>
          </div>
          <ul className="slot-list">
            {changes.map((c) => (
              <li key={c.id}>
                <div>
                  <b>{c.artist?.stage_name || c.artist?.name || 'Artista'}</b>
                  <span className="muted small">
                    {c.booking ? `${fmtDay(c.booking.date)} · ${hrs(c.booking.start_hour, c.booking.duration)}` : 'Sessão'} → {fmtDay(c.new_date)} · {hrs(c.new_start, c.new_duration)}
                    {c.note ? ` · ${c.note}` : ''}
                  </span>
                </div>
                <div className="row-actions">
                  <form action={approveChange}>
                    <input type="hidden" name="request_id" value={c.id} />
                    <input type="hidden" name="back" value="/painel" />
                    <button className="btn ok sm">Aprovar</button>
                  </form>
                  <form action={rejectChange}>
                    <input type="hidden" name="request_id" value={c.id} />
                    <input type="hidden" name="back" value="/painel" />
                    <button className="btn ghost sm">Recusar</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="two">
        <div className="card">
          <div className="card-h">
            <h2>Pedidos de horário</h2>
            {(pending || []).length ? <span className="pill warn">{pending.length}</span> : null}
          </div>
          <div className="list">
            {(pending || []).length ? (
              pending.map((b) => (
                <div key={b.id} className="row">
                  <span className="dot" style={{ '--c': b.artist?.color }} />
                  <div className="grow">
                    <b>{b.artist?.stage_name || b.artist?.name}</b>
                    <span>
                      {b.service_name} · {fmtDay(b.date)}, {hrs(b.start_hour, b.duration)}
                    </span>
                  </div>
                  <form action={approveBooking}>
                    <input type="hidden" name="id" value={b.id} />
                    <input type="hidden" name="back" value="/painel" />
                    <button className="btn sm ok">Aprovar</button>
                  </form>
                  <form action={rejectBooking}>
                    <input type="hidden" name="id" value={b.id} />
                    <input type="hidden" name="back" value="/painel" />
                    <button className="btn sm bad" aria-label={`Recusar pedido de ${b.artist?.stage_name || ''}`}>
                      Recusar
                    </button>
                  </form>
                </div>
              ))
            ) : (
              <p className="empty">Nenhum pedido esperando. Os pedidos dos artistas aparecem aqui.</p>
            )}
          </div>
        </div>
        <div className="card">
          <div className="card-h">
            <h2>Próximas sessões</h2>
            <Link href="/agenda" className="linkbtn">
              Ver agenda
            </Link>
          </div>
          <div className="list">
            {(upcoming || []).length ? upcoming.map((b) => <SessionRow key={b.id} b={b} showArtist />) : <p className="empty">Nenhuma sessão marcada.</p>}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-h">
          <h2>Próximos shows dos artistas</h2>
          <Link href="/agenda/artistas" className="linkbtn">
            Ver agenda dos artistas
          </Link>
        </div>
        <div className="list">
          {(shows || []).length ? shows.map((e) => <EventRow key={e.id} e={e} showArtist today={today} />) : <p className="empty">Nenhum show marcado.</p>}
        </div>
      </section>
    </>
  );
}

async function ArtistPanel({ supabase, profile, today, dateLine }) {
  const ms = monthStart(today);
  const [{ data: upcoming }, { data: month }, { data: events }, { count: toSign }] = await Promise.all([
    supabase.from('bookings').select(BOOKING_SELECT).eq('artist_id', profile.id).neq('status', 'cancelado').gte('date', today).order('date').order('start_hour').limit(8),
    supabase.from('bookings').select('duration, price, date').eq('artist_id', profile.id).eq('status', 'confirmado').gte('date', ms).lte('date', monthEnd(today)),
    supabase.from('events').select(EVENT_SELECT).eq('artist_id', profile.id).gte('date', today).order('date').order('time', { nullsFirst: true }).limit(5),
    supabase.from('documents').select('id', { count: 'exact', head: true }).eq('artist_id', profile.id).eq('status', 'enviado'),
  ]);
  const list = upcoming || [];
  const next = list[0];
  const diff = next ? daysBetween(today, next.date) : 0;
  const hoursMonth = (month || []).reduce((s, b) => s + b.duration, 0);
  const pending = list.filter((b) => b.status === 'pendente').length;

  return (
    <>
      <PageTop title={`Fala, ${profile.stage_name || profile.name}`} subtitle={dateLine}>
        <Link href="/agenda?novo=1" className="btn pri">
          <Icon name="plus" size={16} />
          Pedir horário
        </Link>
      </PageTop>

      {toSign ? (
        <Link href="/documentos" className="note">
          Você tem {toSign} {toSign === 1 ? 'documento' : 'documentos'} para ler e assinar →
        </Link>
      ) : null}

      <section className="kpis">
        <div className="card kpi span2">
          <span className="label">Próxima sessão</span>
          {next ? (
            <>
              <span className="v">{diff === 0 ? 'Hoje' : diff === 1 ? 'Amanhã' : `Em ${diff} dias`}</span>
              <span className="s">
                {fmtDay(next.date)} · {hrs(next.start_hour, next.duration)} · {next.service_name}
                {next.status === 'pendente' ? ' · aguardando aprovação' : ''}
              </span>
            </>
          ) : (
            <>
              <span className="v">—</span>
              <span className="s">Nenhuma sessão marcada. Peça um horário na agenda.</span>
            </>
          )}
        </div>
        <div className="card kpi">
          <span className="label">Horas em {MESF[parseDay(today).getUTCMonth()]}</span>
          <span className="v">{hoursMonth}h</span>
          <span className="s">confirmadas no estúdio</span>
        </div>
        <div className={`card kpi ${pending ? 'hot' : ''}`}>
          <span className="label">Pedidos em análise</span>
          <span className="v">{pending}</span>
          <span className="s">aguardando o estúdio</span>
        </div>
      </section>

      <section className="card">
        <div className="card-h">
          <h2>Minhas próximas sessões</h2>
          <Link href="/agenda" className="linkbtn">
            Ver agenda
          </Link>
        </div>
        <div className="list">{list.length ? list.map((b) => <SessionRow key={b.id} b={b} />) : <p className="empty">Nenhuma sessão marcada.</p>}</div>
      </section>

      <section className="card">
        <div className="card-h">
          <h2>Minha agenda</h2>
          <Link href="/agenda/artistas" className="linkbtn">
            Abrir agenda
          </Link>
        </div>
        <div className="list">
          {(events || []).length ? events.map((e) => <EventRow key={e.id} e={e} today={today} />) : <p className="empty">Nada marcado. Adicione shows e compromissos na sua agenda.</p>}
        </div>
      </section>
    </>
  );
}
