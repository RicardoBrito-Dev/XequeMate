import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageTop from '@/components/page-top';
import { requireProfile } from '@/lib/auth';
import { PrintButton } from '../../../../documentos/[id]/controls';
import { fmtLong, hrs } from '@/lib/dates';

export const metadata = { title: 'Recibo' };

const money = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (ts) => (ts ? new Date(ts).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) : '');

export default async function ReciboPage({ params }) {
  const { kind, id } = await params;
  const { supabase } = await requireProfile(['admin']);
  if (!['sessao', 'pacote'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const { data: cfg } = await supabase.from('settings').select('pix_name').eq('id', true).maybeSingle();
  let r = null;
  if (kind === 'sessao') {
    const { data: b } = await supabase
      .from('bookings')
      .select('id, date, start_hour, duration, service_name, price, discount, pay_status, paid_at, guest_name, artist:profiles!bookings_artist_id_fkey(name, stage_name)')
      .eq('id', id)
      .maybeSingle();
    if (b) {
      r = {
        who: b.artist?.stage_name || b.artist?.name || b.guest_name || 'Cliente',
        what: `${b.service_name} · ${fmtLong(b.date)} · ${hrs(b.start_hour, b.duration)}`,
        total: Math.max(0, Number(b.price) - Number(b.discount || 0)),
        paid: b.pay_status === 'pago',
        paidAt: b.paid_at,
        id: b.id,
      };
    }
  } else {
    const { data: p } = await supabase
      .from('purchases')
      .select('id, name, price, discount, pay_status, paid_at, artist:profiles(name, stage_name)')
      .eq('id', id)
      .maybeSingle();
    if (p) {
      r = {
        who: p.artist?.stage_name || p.artist?.name || 'Cliente',
        what: `Pacote ${p.name}`,
        total: Math.max(0, Number(p.price) - Number(p.discount || 0)),
        paid: p.pay_status === 'pago',
        paidAt: p.paid_at,
        id: p.id,
      };
    }
  }
  if (!r) notFound();

  const issuer = cfg?.pix_name || 'Xeque Mate';
  const paidDay = day(r.paidAt);

  return (
    <>
      <div className="no-print">
        <Link href="/financeiro" className="linkbtn">
          ← Voltar para o Financeiro
        </Link>
      </div>
      <PageTop title="Recibo" subtitle={`Nº ${r.id.slice(0, 8).toUpperCase()}`}>{r.paid ? <PrintButton /> : null}</PageTop>
      {r.paid ? (
        <article className="paper">
          <h2 className="paper-t">Recibo de pagamento</h2>
          <div className="paper-b">
            {`Recebemos de ${r.who} a quantia de ${money(r.total)}, referente a:\n\n${r.what}\n\nPagamento recebido via Pix${paidDay ? ` em ${fmtLong(paidDay)} de ${paidDay.slice(0, 4)}` : ''}.`}
          </div>
          <footer className="sig">
            <div className="sig-name">{issuer}</div>
            <div className="muted small">Recibo nº {r.id.slice(0, 8).toUpperCase()}. Este recibo comprova o pagamento e não substitui nota fiscal.</div>
          </footer>
        </article>
      ) : (
        <div className="note warn">Esse pagamento ainda não foi marcado como pago. Marque como pago no Financeiro para emitir o recibo.</div>
      )}
    </>
  );
}
