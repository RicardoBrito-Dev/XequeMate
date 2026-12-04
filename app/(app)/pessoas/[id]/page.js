import Link from 'next/link';
import { notFound } from 'next/navigation';
import ProfileView from '@/components/profile-view';
import { requireProfile } from '@/lib/auth';
import { deletePerson, setHouse } from '@/lib/actions/pessoas';

export const metadata = { title: 'Perfil' };

export default async function PessoaPage({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, profile } = await requireProfile(['admin', 'staff']);

  const { data: p } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
  if (!p) notFound();

  let sessions = [];
  if (p.role === 'artist') {
    const { data } = await supabase.from('bookings').select('id, date, start_hour, duration, status, service_name').eq('artist_id', p.id).order('date').order('start_hour');
    sessions = data || [];
  }

  return (
    <>
      <div>
        <Link href="/pessoas" className="linkbtn">
          ← Voltar para Pessoas
        </Link>
      </div>
      {p.role === 'artist' && profile.role === 'admin' ? (
        <section className="card account">
          <div>
            <b>{p.house === false ? 'Artista de fora' : 'Artista da casa'}</b>
            <p className="muted small">
              {p.house === false ? 'As sessões dele são cobradas normalmente.' : 'As sessões dele ficam com valor zero e não entram no Financeiro.'}
            </p>
          </div>
          <form action={setHouse}>
            <input type="hidden" name="id" value={p.id} />
            <input type="hidden" name="house" value={p.house === false ? 'true' : 'false'} />
            <button className="btn sm">{p.house === false ? 'Marcar como da casa' : 'Marcar como de fora'}</button>
          </form>
        </section>
      ) : null}
      <ProfileView p={p} sessions={sessions} />
      {profile.role === 'admin' && p.id !== profile.id && p.role !== 'admin' ? (
        <section className="card account danger-zone">
          <div>
            <b>Excluir {p.stage_name || p.name}</b>
            <p className="muted small">
              Apaga a conta de acesso, as sessões, os EPs e os arquivos dessa pessoa. Não dá para desfazer. Se só quer bloquear o acesso, use “Desativado” em Pessoas.
            </p>
          </div>
          {sp?.excluir === '1' ? (
            <form action={deletePerson} className="row-actions">
              <input type="hidden" name="id" value={p.id} />
              <input name="confirm" placeholder="Digite EXCLUIR" autoComplete="off" aria-label="Digite EXCLUIR para confirmar" required />
              <button className="btn bad sm">Excluir de vez</button>
              <Link href={`/pessoas/${p.id}`} className="btn ghost sm">
                Voltar
              </Link>
            </form>
          ) : (
            <Link href={`/pessoas/${p.id}?excluir=1`} className="btn bad sm">
              Excluir pessoa
            </Link>
          )}
        </section>
      ) : null}
    </>
  );
}
