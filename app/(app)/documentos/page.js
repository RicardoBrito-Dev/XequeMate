import Link from 'next/link';
import PageTop from '@/components/page-top';
import Icon from '@/components/icon';
import { requireProfile } from '@/lib/auth';
import { DOC_STATUS } from '@/lib/docs';
import { NewDoc, TemplateModal, TemplateRow } from './admin';

export const metadata = { title: 'Documentos' };

const when = (ts) => (ts ? new Date(ts).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
const nameOf = (p) => p?.stage_name || p?.name || '—';

function Status({ s }) {
  const [label, tone] = DOC_STATUS[s] || [s, ''];
  return <span className={`pill ${tone}`}>{label}</span>;
}

export default async function DocumentosPage({ searchParams }) {
  const { supabase, profile } = await requireProfile(['admin', 'artist']);
  const admin = profile.role === 'admin';
  const sp = await searchParams;
  const tab = admin && sp?.aba === 'modelos' ? 'modelos' : 'docs';

  const docsRes = await supabase
    .from('documents')
    .select('id, title, status, created_at, sent_at, signed_at, artist:profiles!documents_artist_id_fkey(id, name, stage_name, color)')
    .order('created_at', { ascending: false })
    .limit(300);

  if (docsRes.error) {
    return (
      <>
        <PageTop title="Documentos" subtitle="Contratos e termos" />
        <div className="note warn">
          {admin ? (
            <>
              Falta uma etapa no Supabase: rode o arquivo <code>0011_documentos.sql</code> (pasta <code>supabase/migrations</code>) no SQL Editor e recarregue.
            </>
          ) : (
            'Os documentos ainda não foram ativados pelo estúdio.'
          )}
        </div>
      </>
    );
  }
  const docs = docsRes.data || [];

  let templates = [];
  let artists = [];
  let eps = [];
  if (admin) {
    const [t, a, e] = await Promise.all([
      supabase.from('doc_templates').select('*').order('sort').order('name'),
      supabase.from('profiles').select('id, name, stage_name').eq('role', 'artist').eq('active', true).order('stage_name'),
      supabase.from('eps').select('id, title, artist_id').order('created_at', { ascending: false }),
    ]);
    templates = t.data || [];
    artists = a.data || [];
    eps = e.data || [];
  }
  const waiting = docs.filter((d) => d.status === 'enviado');

  return (
    <>
      <PageTop title="Documentos" subtitle={admin ? 'Contratos e termos com aceite no aplicativo' : 'Contratos e termos do estúdio'}>
        {admin ? (
          <NewDoc templates={templates.filter((t) => t.active)} artists={artists} eps={eps}>
            <Icon name="plus" size={16} />
            Novo documento
          </NewDoc>
        ) : null}
      </PageTop>

      {admin ? (
        <nav className="seg ptabs" aria-label="Documentos">
          <Link href="/documentos" className={tab === 'docs' ? 'on' : ''}>
            Documentos
          </Link>
          <Link href="/documentos?aba=modelos" className={tab === 'modelos' ? 'on' : ''}>
            Modelos
          </Link>
        </nav>
      ) : null}

      {tab === 'docs' ? (
        <>
          {!admin && waiting.length ? (
            <div className="note">
              Você tem {waiting.length} {waiting.length === 1 ? 'documento' : 'documentos'} para ler e assinar.
            </div>
          ) : null}
          <section className="card stack">
            {docs.length ? (
              <ul className="doc-list">
                {docs.map((d) => (
                  <li key={d.id}>
                    <Link href={`/documentos/${d.id}`} className="doc-row">
                      <span className="doc-ic">
                        <Icon name="documentos" size={18} />
                      </span>
                      <span className="doc-main">
                        <b>{d.title}</b>
                        <span className="muted small">
                          {admin ? `${nameOf(d.artist)} · ` : ''}
                          {d.status === 'assinado' ? `assinado em ${when(d.signed_at)}` : d.status === 'enviado' ? `enviado em ${when(d.sent_at)}` : `criado em ${when(d.created_at)}`}
                        </span>
                      </span>
                      <Status s={d.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">{admin ? 'Nenhum documento ainda. Use “Novo documento” para gerar um contrato a partir de um modelo.' : 'Nenhum documento por aqui. Quando o estúdio enviar um contrato, ele aparece nesta lista.'}</p>
            )}
          </section>
        </>
      ) : (
        <section className="card stack">
          <div className="card-h">
            <h2>Modelos</h2>
            <TemplateModal className="btn sm">
              <Icon name="plus" size={14} />
              Novo modelo
            </TemplateModal>
          </div>
          <p className="muted small">Os modelos são textos gerais. Peça a um advogado para revisar antes de usar com clientes. Use variáveis entre chaves duplas, como {'{{nome}}'}, e o app preenche na hora de criar o documento.</p>
          <ul className="svc-cards">
            {templates.map((t) => (
              <TemplateRow key={t.id} t={t} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
