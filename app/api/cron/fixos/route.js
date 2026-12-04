import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

// Chamada todo dia pela Vercel (vercel.json): cria as sessões dos horários fixos das próximas semanas
export async function GET(request) {
  const secret = String(process.env.CRON_SECRET || '').trim();
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'não autorizado' }, { status: 401 });
  }
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: 'sem chave de serviço' }, { status: 500 });
  const { data, error } = await admin.rpc('generate_recurring', { p_weeks: 4 });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ criadas: data });
}
