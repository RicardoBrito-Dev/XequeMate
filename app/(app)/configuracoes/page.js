import Link from 'next/link';
import PageTop from '@/components/page-top';
import { requireProfile } from '@/lib/auth';
import { saveSettings } from '@/lib/actions/config';
import { pad } from '@/lib/dates';

export const metadata = { title: 'Ajustes' };

export default async function ConfigPage() {
  const { supabase } = await requireProfile(['admin']);
  const { data: cfg } = await supabase.from('settings').select('*').single();
  const hours = Array.from({ length: 25 }, (_, i) => i);

  return (
    <>
      <PageTop title="Ajustes do estúdio" subtitle="Nome do estúdio e horário de funcionamento" />

      <form action={saveSettings} className="card form">
        <h2 className="h-card full">Estúdio</h2>
        <div className="field full">
          <label htmlFor="st-name">Nome do estúdio</label>
          <input id="st-name" name="studio_name" defaultValue={cfg?.studio_name || 'Xeque Mate Studio'} maxLength={80} />
        </div>
        <div className="field">
          <label htmlFor="st-open">Abre às</label>
          <select id="st-open" name="open_hour" defaultValue={String(cfg?.open_hour ?? 9)}>
            {hours.slice(0, 24).map((h) => (
              <option key={h} value={h}>
                {pad(h)}:00
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="st-close">Fecha às</label>
          <select id="st-close" name="close_hour" defaultValue={String(cfg?.close_hour ?? 23)}>
            {hours.slice(1).map((h) => (
              <option key={h} value={h}>
                {pad(h)}:00
              </option>
            ))}
          </select>
        </div>
        <div className="mact full">
          <button className="btn pri">Salvar horário</button>
        </div>
      </form>

      <section className="card stack">
        <div className="card-h">
          <h2>Serviços e preços</h2>
          <Link href="/servicos" className="btn sm">
            Abrir Serviços
          </Link>
        </div>
        <p className="muted small">Os serviços, os preços e a forma de cobrança agora ficam na aba Serviços.</p>
      </section>
    </>
  );
}
