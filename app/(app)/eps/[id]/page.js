import { notFound } from 'next/navigation';
import Link from 'next/link';
import { requireProfile, isTeam } from '@/lib/auth';
import { r2Ready, signedGetUrl } from '@/lib/r2';
import Workspace from './workspace';

export const metadata = { title: 'EP' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EpPage({ params }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile } = await requireProfile();

  const [epRes, tracksRes, versRes, comRes, credRes, chkRes, dEp, dTr, prevRes] = await Promise.all([
    supabase.from('eps').select('id, title, kind, status, release_date, notes, cover_key, artist_id, artist:profiles!eps_artist_id_fkey(id, name, stage_name, color, avatar_url)').eq('id', id).maybeSingle(),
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
    supabase.from('track_credits').select('id, track_id, role, name, split, created_at').eq('ep_id', id).order('created_at'),
    supabase.from('ep_checklist').select('item, done').eq('ep_id', id),
    supabase.from('eps').select('upc, label, genre, language, copyright_owner, copyright_year').eq('id', id).maybeSingle(),
    supabase.from('tracks').select('id, isrc, explicit').eq('ep_id', id),
    supabase.from('track_versions').select('id, preview_size').eq('ep_id', id),
  ]);
  // prévias MP3 vêm da migração 0014
  const previewsMissing = Boolean(prevRes.error);
  const previews = Object.fromEntries((prevRes.data || []).filter((v) => v.preview_size > 0).map((v) => [v.id, Number(v.preview_size)]));
  // dados de entrega vêm da migração 0012
  const deliveryMissing = Boolean(dEp.error || dTr.error);
  const trackData = Object.fromEntries((dTr.data || []).map((t) => [t.id, t]));
  // créditos e checklist vêm da migração 0008: sem ela, o resto da página continua funcionando
  const extrasMissing = Boolean(credRes.error || chkRes.error);

  if (epRes.error && ['42P01', '42703', 'PGRST205', 'PGRST200'].includes(epRes.error.code)) {
    return (
      <div className="note warn">
        Falta uma etapa no Supabase: rode no <b>SQL Editor</b> os arquivos mais novos da pasta <code>supabase/migrations</code> (<code>0003</code> a <code>0005</code>) e recarregue.
      </div>
    );
  }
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
        credits={credRes.data || []}
        checklist={chkRes.data || []}
        extrasMissing={extrasMissing}
        previews={previews}
        previewsMissing={previewsMissing}
        delivery={{ data: dEp.data || {}, trackData, missing: deliveryMissing }}
        me={{ id: profile.id, role: profile.role }}
        team={isTeam(profile)}
        r2={r2Ready()}
        coverUrl={epRes.data.cover_key && r2Ready() ? signedGetUrl(epRes.data.cover_key, { stable: true }) : ''}
      />
    </>
  );
}
