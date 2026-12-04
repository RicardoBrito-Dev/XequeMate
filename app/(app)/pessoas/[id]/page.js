import Link from 'next/link';
import { notFound } from 'next/navigation';
import ProfileView from '@/components/profile-view';
import { requireProfile } from '@/lib/auth';
import { setHouse } from '@/lib/actions/pessoas';

export const metadata = { title: 'Perfil' };

export default async function PessoaPage({ params }) {
  const { id } = await params;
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
    </>
  );
}
