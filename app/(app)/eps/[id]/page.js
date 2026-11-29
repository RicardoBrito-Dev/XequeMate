import { notFound } from 'next/navigation';
import Link from 'next/link';
import { requireProfile, isTeam } from '@/lib/auth';
import { r2Ready } from '@/lib/r2';
import Workspace from './workspace';

export const metadata = { title: 'EP' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EpPage({ params }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile } = await requireProfile();

  const [epRes, tracksRes, versRes, comRes] = await Promise.all([
    supabase.from('eps').select('id, title, kind, status, release_date, notes, artist_id, artist:profiles!eps_artist_id_fkey(id, name, stage_name, color, avatar_url)').eq('id', id).maybeSingle(),
    supabase.from('tracks').select('id, title, position, current_version_id').eq('ep_id', id).order('position'),
    supabase
      .from('track_versions')
      .select('id, track_id, number, label, file_name, size_bytes, duration_sec, notes, created_at, author:profiles!track_versions_created_by_fkey(name, stage_name)')
      .eq('ep_id', id)
      .order('number'),
    supabase
      .from('track_comments')
      .select('id, version_id, author_id, time_sec, body, done, created_at, author:profiles!track_comments_author_id_fkey(id, name, stage_name, color, avatar_url)')
      .eq('ep_id', id)
      .order('created_at'),
  ]);

  if (!epRes.data) notFound();

  return (
    <>
      <Link href="/eps" className="linkbtn back">
        ← Todos os lançamentos
      </Link>
      <Workspace
        ep={epRes.data}
        tracks={tracksRes.data || []}
        versions={versRes.data || []}
        comments={comRes.data || []}
        me={{ id: profile.id, role: profile.role }}
        team={isTeam(profile)}
        r2={r2Ready()}
      />
    </>
  );
}
