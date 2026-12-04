import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageTop from '@/components/page-top';
import { requireProfile } from '@/lib/auth';
import { DOC_STATUS } from '@/lib/docs';
import { Editor, PrintButton, SignBox } from './controls';

export const metadata = { title: 'Documento' };

const stamp = (ts) => (ts ? new Date(ts).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '');

export default async function DocumentoPage({ params }) {
  const { id } = await params;
  const { supabase, profile } = await requireProfile(['admin', 'artist']);
  const admin = profile.role === 'admin';
  const { data: d } = await supabase
    .from('documents')
    .select('*, artist:profiles!documents_artist_id_fkey(id, name, stage_name, email)')
    .eq('id', id)
    .maybeSingle();
  if (!d) notFound();
  const [label, tone] = DOC_STATUS[d.status] || [d.status, ''];

  return (
    <>
      <div className="no-print">
        <Link href="/documentos" className="linkbtn">
          ← Voltar para Documentos
        </Link>
      </div>
      <PageTop title={d.title} subtitle={admin ? `Para ${d.artist?.stage_name || d.artist?.name}` : 'Leia com atenção antes de assinar'}>
        <span className={`pill ${tone}`}>{label}</span>
        {d.status === 'assinado' ? <PrintButton /> : null}
      </PageTop>

      {admin && d.status === 'rascunho' ? (
        <Editor d={d} />
      ) : (
        <article className="paper">
          <h2 className="paper-t">{d.title}</h2>
          <div className="paper-b">{d.body}</div>
          {d.status === 'assinado' ? (
            <footer className="sig">
              <div className="sig-name">{d.signed_name}</div>
              <div className="muted small">
                Aceito eletronicamente em {stamp(d.signed_at)}
                {d.signed_ip ? ` · endereço ${d.signed_ip}` : ''}
              </div>
              <div className="muted small mono">Impressão digital do texto (SHA-256): {d.body_hash}</div>
            </footer>
          ) : null}
        </article>
      )}

      {d.status === 'recusado' ? (
        <div className="note warn no-print">Documento recusado{d.declined_reason ? `: “${d.declined_reason}”` : '.'}</div>
      ) : null}
      {d.status === 'cancelado' ? <div className="note no-print">Este documento foi cancelado e não vale mais.</div> : null}

      {admin && d.status === 'enviado' ? <Editor d={d} sentOnly /> : null}
      {!admin && d.status === 'enviado' ? <SignBox id={d.id} defaultName={profile.name} /> : null}
      {admin && d.status === 'assinado' ? <p className="muted small no-print">Documento assinado: o texto fica travado. Para mudar algo, crie um novo documento.</p> : null}
    </>
  );
}
