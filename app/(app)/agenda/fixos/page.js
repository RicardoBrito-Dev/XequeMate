import PageTop from '@/components/page-top';
import AgendaTabs from '@/components/agenda-tabs';
import { requireProfile, isTeam } from '@/lib/auth';
import { saveSlot, deleteSlot } from '@/lib/actions/fixos';
import { brl, pad } from '@/lib/dates';

export const metadata = { title: 'Horários fixos' };

const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

export default async function FixosPage() {
  const { supabase, profile } = await requireProfile();
  const team = isTeam(profile);

  const slotsQ = supabase.from('recurring_slots').select('id, artist_id, service_id, weekday, start_hour, duration, note, engineer_id, artist:profiles!recurring_slots_artist_id_fkey(id, name, stage_name), service:services(name)').order('weekday').order('start_hour');
  const none = Promise.resolve({ data: [] });
  const [slotsRes, cfgRes, artists, services, staff] = await Promise.all([
    slotsQ,
    supabase.from('settings').select('open_hour, close_hour').single(),
    team ? supabase.from('profiles').select('id, name, stage_name').eq('role', 'artist').eq('active', true).order('stage_name') : none,
    team ? supabase.from('services').select('id, name, price_per_hour, unit').eq('active', true).order('sort') : none,
    team ? supabase.from('profiles').select('id, name').in('role', ['admin', 'staff']).eq('active', true).order('name') : none,
  ]);

  const missing = slotsRes.error && /recurring_slots|schema cache|relation/i.test(slotsRes.error.message || '');
  const slots = slotsRes.data || [];
  const H0 = cfgRes.data?.open_hour ?? 9;
  const H1 = cfgRes.data?.close_hour ?? 23;
  const hours = Array.from({ length: H1 - H0 }, (_, i) => H0 + i);
  const svc = (services.data || []).filter((s) => !s.unit || s.unit === 'hora');
  const nameOf = (a) => a?.stage_name || a?.name || 'Artista';

  return (
    <>
      <PageTop title="Horários fixos" subtitle={team ? 'Dia e hora que se repetem toda semana. As sessões são criadas sozinhas para as próximas 4 semanas.' : 'Os seus dias e horas fixos no estúdio.'} />
      <div className="toolbar">
        <AgendaTabs active="fixos" team={team} />
      </div>

      {missing ? (
        <div className="note warn">
          Falta uma etapa no Supabase: rode o arquivo <code>0016_horarios_fixos_casa.sql</code> no SQL Editor e recarregue esta página.
        </div>
      ) : (
        <>
          <section className="card stack">
            <div className="card-h">
              <h2>{team ? 'Horários fixos cadastrados' : 'Meus horários fixos'}</h2>
            </div>
            {slots.length ? (
              <ul className="slot-list">
                {slots.map((s) => (
                  <li key={s.id}>
                    <div>
                      <b>
                        {DIAS[s.weekday]} · {pad(s.start_hour)}:00–{pad(s.start_hour + s.duration)}:00
                      </b>
                      <span className="muted small">
                        {team ? `${nameOf(s.artist)} · ` : ''}
                        {s.service?.name}
                        {s.note ? ` · ${s.note}` : ''}
                      </span>
                    </div>
                    {team ? (
                      <form action={deleteSlot}>
                        <input type="hidden" name="id" value={s.id} />
                        <button className="btn bad sm" title="Remove o horário e cancela as próximas sessões dele">
                          Remover
                        </button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">{team ? 'Nenhum horário fixo ainda.' : 'Você ainda não tem horário fixo. Fale com o estúdio para combinar.'}</p>
            )}
          </section>

          {team ? (
            <section className="card stack">
              <div className="card-h">
                <h2>Novo horário fixo</h2>
              </div>
              <form action={saveSlot} className="form">
                <div className="field full">
                  <label htmlFor="fx-artist">Artista</label>
                  <select id="fx-artist" name="artist_id" required defaultValue="">
                    <option value="" disabled>
                      Escolha o artista
                    </option>
                    {(artists.data || []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {nameOf(a)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fx-service">Serviço</label>
                  <select id="fx-service" name="service_id" required>
                    {svc.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {brl(s.price_per_hour)}/h
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fx-day">Dia da semana</label>
                  <select id="fx-day" name="weekday" defaultValue="0">
                    {DIAS.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fx-start">Início</label>
                  <select id="fx-start" name="start_hour" defaultValue={String(Math.min(Math.max(14, H0), H1 - 1))}>
                    {hours.map((h) => (
                      <option key={h} value={h}>
                        {pad(h)}:00
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fx-dur">Duração</label>
                  <select id="fx-dur" name="duration" defaultValue="2">
                    {[1, 2, 3, 4, 5, 6, 8].map((h) => (
                      <option key={h} value={h}>
                        {h} hora{h > 1 ? 's' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field full">
                  <label htmlFor="fx-eng">Técnico responsável</label>
                  <select id="fx-eng" name="engineer_id" defaultValue="">
                    <option value="">A definir</option>
                    {(staff.data || []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field full">
                  <label htmlFor="fx-note">Observação (opcional)</label>
                  <input id="fx-note" name="note" maxLength={300} placeholder="Ex.: ensaio da banda" />
                </div>
                <div className="mact full">
                  <button className="btn pri">Salvar horário fixo</button>
                </div>
              </form>
              <p className="muted small">Se o estúdio já estiver ocupado em algum dia, esse dia fica de fora. Cada sessão criada pode ser reagendada ou cancelada sozinha na Agenda.</p>
            </section>
          ) : null}
        </>
      )}
    </>
  );
}
