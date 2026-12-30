import { useState, type FormEvent } from 'react';
import { api, ApiError, request, type Booking, type Draft, type Slot, type Space, type Suggestions } from '../api';
import { dateBR, duration, longDay, toHM, toMin, WD_SHORT, weekday } from '../time';
import { Field } from './Field';

type Conflict = { message: string; suggestions?: Suggestions; series?: { ocorrencias: { date: string; mensagem: string }[]; livres: number; total: number } };

/** Horários possíveis no dia, pelo passo e pelo funcionamento do espaço. */
function timesFor(space: Space | undefined, date: string, edge: 'start' | 'end') {
  const h = space?.hours[weekday(date)];
  if (!space || !h) return [];
  const out: string[] = [];
  for (let m = toMin(h.open) + (edge === 'end' ? space.step : 0); m <= toMin(h.close) - (edge === 'start' ? space.step : 0); m += space.step) out.push(toHM(m));
  return out;
}

export function SuggestionList({ s, onPick }: { s: Suggestions; onPick: (slot: Slot) => void }) {
  const groups: [string, Slot[]][] = [
    ['Outros horários neste dia', s.sameDay],
    ['Mesmo horário em outro espaço', s.otherSpaces],
    ['Mesmo horário em outro dia', s.sameTimeOtherDays],
  ];
  if (!groups.some(([, x]) => x.length)) return <p className="muted small">Nenhuma alternativa livre por perto.</p>;
  return (
    <div className="sugg">
      {groups.map(([title, slots]) =>
        slots.length ? (
          <div key={title}>
            <h4>{title}</h4>
            <div className="sugg__list">
              {slots.map((x) => (
                <button key={`${x.spaceId}-${x.date}-${x.start}`} type="button" className="chip" onClick={() => onPick(x)}>
                  {title.startsWith('Mesmo horário em outro espaço') ? `${x.spaceName} (${x.capacity} lugares)` : title.endsWith('dia') && !title.startsWith('Outros') ? `${WD_SHORT[weekday(x.date)]} ${dateBR(x.date).slice(0, 5)}` : `${x.start}–${x.end}`}
                </button>
              ))}
            </div>
          </div>
        ) : null,
      )}
    </div>
  );
}

/** Nova reserva (do arrastar, da busca ou do botão) e edição. Conflito mostra o motivo e alternativas clicáveis. */
export function BookingForm({ spaces, draft, editing, onDone, onCancel }: { spaces: Space[]; draft: Draft; editing?: Booking; onDone: (msg: string) => void; onCancel: () => void }) {
  const [v, setV] = useState({
    espaco: String(editing?.spaceId ?? draft.espaco),
    data: editing?.date ?? draft.data,
    inicio: editing?.start ?? draft.inicio,
    fim: editing?.end ?? draft.fim,
    titulo: editing?.title ?? '',
    responsavel: editing?.person ?? '',
    email: editing?.email ?? '',
    pessoas: String(editing?.attendees ?? draft.pessoas ?? 1),
    observacao: editing?.note ?? '',
  });
  const [repeat, setRepeat] = useState(false);
  const [rule, setRule] = useState<{ intervalo: string; dias: number[] | null; fim: string; vezes: string; ate: string }>({ intervalo: '1', dias: null, fim: 'vezes', vezes: '8', ate: '' });
  // enquanto ninguém escolhe os dias, repete no dia da semana da data escolhida
  const days = rule.dias ?? [weekday(v.data)];
  const [scopeSeries, setScopeSeries] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [busy, setBusy] = useState(false);
  const space = spaces.find((s) => String(s.id) === v.espaco);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const starts = timesFor(space, v.data, 'start');
  const ends = timesFor(space, v.data, 'end').filter((x) => toMin(x) > toMin(v.inicio));

  const send = async (skip = false) => {
    setBusy(true);
    setErrors({});
    setConflict(null);
    try {
      if (editing) {
        await api(`/reservas/${editing.id}`, { method: 'PATCH', body: { ...v, escopo: scopeSeries ? 'serie' : undefined } });
        onDone('Reserva atualizada.');
      } else {
        const body = { ...v, ...(repeat ? { repetir: { intervalo: rule.intervalo, dias: days, ...(rule.fim === 'ate' ? { ate: rule.ate } : { vezes: rule.vezes }) }, pularConflitos: skip } : {}) };
        const r = await api<{ created: Booking[]; skipped: { date: string }[] }>('/reservas', { method: 'POST', body });
        onDone(r.created.length > 1 ? `${r.created.length} reservas criadas${r.skipped.length ? `; ${r.skipped.length} data(s) pulada(s)` : ''}.` : `Reservado: ${space?.name}, ${longDay(v.data)}, ${v.inicio}–${v.fim}.`);
      }
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409 && err.details?.ocorrencias) setConflict({ message: err.message, series: err.details });
      else if (err.status === 409) setConflict({ message: err.message, suggestions: err.details?.sugestoes });
      else setErrors(err.details ?? { geral: err.message });
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };
  const pick = (x: Slot) => {
    setV({ ...v, espaco: String(x.spaceId), data: x.date, inicio: x.start, fim: x.end });
    setConflict(null);
  };
  const toggleDay = (d: number) => setRule({ ...rule, dias: days.includes(d) ? days.filter((x) => x !== d) : [...days, d] });

  return (
    <form className="form" onSubmit={submit} noValidate aria-label={editing ? 'Editar reserva' : 'Nova reserva'}>
      <div className="panel__head">
        <h2>{editing ? 'Editar reserva' : 'Nova reserva'}</h2>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>
          Fechar
        </button>
      </div>
      {errors.geral && <p className="error">{errors.geral}</p>}
      {conflict && (
        <div className="conflict" role="alert">
          <p>
            <strong>Não deu:</strong> {conflict.message}
          </p>
          {conflict.suggestions && <SuggestionList s={conflict.suggestions} onPick={pick} />}
          {conflict.series && (
            <>
              <ul className="small">
                {conflict.series.ocorrencias.map((o) => (
                  <li key={o.date}>
                    {dateBR(o.date)}: {o.mensagem}
                  </li>
                ))}
              </ul>
              {conflict.series.livres > 0 && (
                <button type="button" className="btn btn--sm" onClick={() => send(true)}>
                  Reservar só as {conflict.series.livres} datas livres
                </button>
              )}
            </>
          )}
        </div>
      )}
      <Field label="Espaço" error={errors.espaco}>
        {(p) => (
          <select {...p} value={v.espaco} onChange={set('espaco')}>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · até {s.capacity} pessoas
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid3">
        <Field label="Data" error={errors.data}>
          {(p) => <input {...p} type="date" value={v.data} onChange={set('data')} />}
        </Field>
        <Field label="Início" error={errors.inicio}>
          {(p) => (
            <select {...p} value={v.inicio} onChange={(e) => setV({ ...v, inicio: e.target.value, fim: toMin(v.fim) > toMin(e.target.value) ? v.fim : toHM(toMin(e.target.value) + (space?.minMinutes ?? 60)) })}>
              {!starts.includes(v.inicio) && <option value={v.inicio}>{v.inicio}</option>}
              {starts.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Fim" error={errors.fim} hint={toMin(v.fim) > toMin(v.inicio) ? duration(v.inicio, v.fim) : undefined}>
          {(p) => (
            <select {...p} value={v.fim} onChange={set('fim')}>
              {!ends.includes(v.fim) && <option value={v.fim}>{v.fim}</option>}
              {ends.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {space && !space.hours[weekday(v.data)] && <p className="hint">{space.name} não abre neste dia da semana.</p>}
      <Field label="Título" error={errors.titulo}>
        {(p) => <input {...p} value={v.titulo} onChange={set('titulo')} placeholder="ex.: Reunião de planejamento" maxLength={80} />}
      </Field>
      <div className="grid3">
        <Field label="Responsável" error={errors.responsavel} className="span2">
          {(p) => <input {...p} value={v.responsavel} onChange={set('responsavel')} autoComplete="name" />}
        </Field>
        <Field label="Pessoas" error={errors.pessoas}>
          {(p) => <input {...p} type="number" min={1} max={space?.capacity} value={v.pessoas} onChange={set('pessoas')} />}
        </Field>
      </div>
      <Field label="E-mail" error={errors.email} hint="opcional">
        {(p) => <input {...p} type="email" value={v.email} onChange={set('email')} autoComplete="email" />}
      </Field>
      {!editing ? (
        <fieldset className="repeat">
          <label className="check">
            <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /> Repetir toda semana
          </label>
          {repeat && (
            <>
              <div className="days" role="group" aria-label="Dias da semana">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <button key={d} type="button" className="day-toggle" aria-pressed={days.includes(d)} onClick={() => toggleDay(d)}>
                    {WD_SHORT[d]}
                  </button>
                ))}
              </div>
              {errors['repetir.dias'] && <span className="error">{errors['repetir.dias']}</span>}
              <div className="grid3">
                <Field label="A cada" error={errors['repetir.intervalo']}>
                  {(p) => (
                    <select {...p} value={rule.intervalo} onChange={(e) => setRule({ ...rule, intervalo: e.target.value })}>
                      <option value="1">1 sem.</option>
                      <option value="2">2 sem.</option>
                      <option value="3">3 sem.</option>
                      <option value="4">4 sem.</option>
                    </select>
                  )}
                </Field>
                <Field label="Termina" error={undefined}>
                  {(p) => (
                    <select {...p} value={rule.fim} onChange={(e) => setRule({ ...rule, fim: e.target.value })}>
                      <option value="vezes">após N vezes</option>
                      <option value="ate">numa data</option>
                    </select>
                  )}
                </Field>
                {rule.fim === 'vezes' ? (
                  <Field label="Vezes" error={errors['repetir.vezes']}>
                    {(p) => <input {...p} type="number" min={2} max={60} value={rule.vezes} onChange={(e) => setRule({ ...rule, vezes: e.target.value })} />}
                  </Field>
                ) : (
                  <Field label="Até" error={errors['repetir.ate']}>
                    {(p) => <input {...p} type="date" value={rule.ate} onChange={(e) => setRule({ ...rule, ate: e.target.value })} />}
                  </Field>
                )}
              </div>
            </>
          )}
        </fieldset>
      ) : (
        editing.seriesId && (
          <label className="check">
            <input type="checkbox" checked={scopeSeries} onChange={(e) => setScopeSeries(e.target.checked)} /> aplicar título e responsável às próximas da série
          </label>
        )
      )}
      <Field label="Observação" error={errors.observacao}>
        {(p) => <textarea {...p} rows={2} value={v.observacao} onChange={set('observacao')} maxLength={500} />}
      </Field>
      <button className="btn" disabled={busy}>
        {busy ? 'Salvando…' : editing ? 'Salvar' : 'Reservar'}
      </button>
    </form>
  );
}

const STATUS_LABEL: Record<string, string> = { confirmada: 'Confirmada', 'aguardando check-in': 'Aguardando check-in', 'em uso': 'Em uso (check-in feito)', concluida: 'Concluída', liberada: 'Ninguém fez check-in: horário liberado', cancelada: 'Cancelada' };

/** Detalhes, check-in, .ics e cancelamento. */
export function BookingDetail({ b, space, onEdit, onChanged, onClose }: { b: Booking; space?: Space; onEdit: () => void; onChanged: (msg: string) => void; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const editable = ['confirmada', 'aguardando check-in'].includes(b.status);
  const act = async (fn: () => Promise<string>) => {
    setError(null);
    try {
      onChanged(await fn());
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const cancel = (scope: 'esta' | 'seguintes') =>
    act(async () => {
      const r = await api<{ cancelled: number }>(`/reservas/${b.id}/cancelar`, { method: 'POST', body: { escopo: scope } });
      return r.cancelled > 1 ? `${r.cancelled} reservas canceladas.` : 'Reserva cancelada.';
    });
  const ics = async () => {
    const blob = await (await request(`/reservas/${b.id}/agenda.ics`)).blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `reserva-${b.id}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <section className="detail" aria-label={`Reserva ${b.title}`}>
      <div className="panel__head">
        <h2>{b.title}</h2>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
          Fechar
        </button>
      </div>
      <p className={`status is-${b.status.replace(/ /g, '-')}`}>{STATUS_LABEL[b.status]}</p>
      <dl className="facts">
        <dt>Onde</dt>
        <dd>{b.spaceName}</dd>
        <dt>Quando</dt>
        <dd>
          {longDay(b.date)}, {b.start}–{b.end} ({duration(b.start, b.end)})
        </dd>
        <dt>Responsável</dt>
        <dd>
          {b.person}
          {b.email && <span className="muted"> · {b.email}</span>}
        </dd>
        <dt>Pessoas</dt>
        <dd>
          {b.attendees}
          {space && <span className="muted"> de {space.capacity} lugares</span>}
        </dd>
        {b.seriesId && (
          <>
            <dt>Repetição</dt>
            <dd>faz parte de uma série semanal</dd>
          </>
        )}
        {b.note && (
          <>
            <dt>Observação</dt>
            <dd>{b.note}</dd>
          </>
        )}
      </dl>
      {error && <p className="error">{error}</p>}
      {space?.requiresCheckin && editable && <p className="hint">Este espaço exige check-in: de 10 min antes até 15 min depois do início. Sem check-in, o horário é liberado para outras pessoas.</p>}
      <div className="actions">
        {b.status === 'aguardando check-in' && (
          <button type="button" className="btn" onClick={() => act(async () => (await api(`/reservas/${b.id}/checkin`, { method: 'POST' }), 'Check-in feito.'))}>
            Fazer check-in
          </button>
        )}
        {editable && (
          <button type="button" className="btn btn--ghost" onClick={onEdit}>
            Editar
          </button>
        )}
        <button type="button" className="btn btn--ghost" onClick={ics}>
          Adicionar à agenda (.ics)
        </button>
        {editable && (
          <button type="button" className="btn btn--ghost danger" onClick={() => window.confirm('Cancelar esta reserva?') && cancel('esta')}>
            Cancelar
          </button>
        )}
        {editable && b.seriesId && (
          <button type="button" className="btn btn--ghost danger" onClick={() => window.confirm('Cancelar esta e as próximas da série?') && cancel('seguintes')}>
            Cancelar esta e as próximas
          </button>
        )}
      </div>
    </section>
  );
}
