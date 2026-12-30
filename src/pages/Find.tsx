import { useState, type FormEvent } from 'react';
import { api, type Draft, type SearchResult, type Space } from '../api';
import { Field } from '../components/Field';
import { useLoad, useSubmit } from '../hooks';
import { dayLabel } from '../time';

/** “Preciso de um lugar para 8 pessoas, com projetor, por 1 h, amanhã à tarde.” */
export function Find({ today, onPick }: { today: string; onPick: (d: Draft) => void }) {
  const spaces = useLoad(() => api<Space[]>('/espacos'), []);
  const [v, setV] = useState({ data: today, dias: '1', duracao: '60', pessoas: '2', depois: '', antes: '' });
  const [needs, setNeeds] = useState<string[]>([]);
  const [result, setResult] = useState<SearchResult | null>(null);
  const { errors, busy, run } = useSubmit();
  const allResources = [...new Set((spaces.data ?? []).flatMap((s) => s.resources))].sort();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run(() => api<SearchResult>('/busca', { method: 'POST', body: { ...v, recursos: needs, depois: v.depois || undefined, antes: v.antes || undefined } }));
    if (r) setResult(r);
  };
  return (
    <>
      <div className="page-head">
        <h1>Encontrar horário</h1>
      </div>
      <form className="panel form" onSubmit={submit} noValidate>
        <div className="grid4">
          <Field label="A partir de" error={errors.data}>
            {(p) => <input {...p} type="date" value={v.data} onChange={set('data')} />}
          </Field>
          <Field label="Procurar em" error={errors.dias}>
            {(p) => (
              <select {...p} value={v.dias} onChange={set('dias')}>
                <option value="1">só esse dia</option>
                <option value="3">3 dias</option>
                <option value="7">7 dias</option>
              </select>
            )}
          </Field>
          <Field label="Duração" error={errors.duracao}>
            {(p) => (
              <select {...p} value={v.duracao} onChange={set('duracao')}>
                {[30, 60, 90, 120, 180, 240].map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Pessoas" error={errors.pessoas}>
            {(p) => <input {...p} type="number" min={1} value={v.pessoas} onChange={set('pessoas')} />}
          </Field>
          <Field label="Depois das" error={errors.depois} hint="opcional">
            {(p) => <input {...p} type="time" step={1800} value={v.depois} onChange={set('depois')} />}
          </Field>
          <Field label="Antes das" error={errors.antes} hint="opcional">
            {(p) => <input {...p} type="time" step={1800} value={v.antes} onChange={set('antes')} />}
          </Field>
        </div>
        {allResources.length > 0 && (
          <div className="needs" role="group" aria-label="Precisa de">
            <span className="small">Precisa de:</span>
            {allResources.map((r) => (
              <button key={r} type="button" className="day-toggle" aria-pressed={needs.includes(r)} onClick={() => setNeeds(needs.includes(r) ? needs.filter((x) => x !== r) : [...needs, r])}>
                {r}
              </button>
            ))}
          </div>
        )}
        <button className="btn" disabled={busy}>
          Procurar
        </button>
      </form>
      {result && (
        <section className="results" aria-live="polite">
          {!result.results.length ? (
            <p className="panel muted">Nenhum espaço livre com esses critérios. Tente outro dia, menos tempo ou menos recursos.</p>
          ) : (
            result.results.map((r) => (
              <article key={r.space.id} className="panel">
                <div className="panel__head">
                  <h2>{r.space.name}</h2>
                  <span className="muted small">
                    {r.space.capacity} lugares{r.spare > 0 ? ` (sobram ${r.spare})` : ''}
                    {r.space.resources.length ? ` · ${r.space.resources.join(', ')}` : ''}
                  </span>
                </div>
                <div className="sugg__list">
                  {r.slots.map((s) => (
                    <button key={`${s.date}${s.start}`} type="button" className="chip" onClick={() => onPick({ espaco: r.space.id, data: s.date, inicio: s.start, fim: s.end, pessoas: result.attendees })} aria-label={`Reservar ${r.space.name}, ${dayLabel(s.date)}, ${s.start} às ${s.end}`}>
                      {v.dias !== '1' && <span className="muted">{dayLabel(s.date)} </span>}
                      {s.start}
                    </button>
                  ))}
                  {r.total > r.slots.length && <span className="muted small">+{r.total - r.slots.length} horários</span>}
                </div>
              </article>
            ))
          )}
        </section>
      )}
    </>
  );
}
