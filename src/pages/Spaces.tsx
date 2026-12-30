import { useState, type FormEvent } from 'react';
import { api, ApiError, type Booking, type Occupancy, type Space } from '../api';
import { Field } from '../components/Field';
import { useLoad, useSubmit } from '../hooks';
import { WEEKDAYS } from '../time';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const pct = (x: number) => `${Math.round(x * 100)}%`;

function SpaceForm({ editing, onDone, onCancel }: { editing: Space | null; onDone: (m: string) => void; onCancel?: () => void }) {
  const [v, setV] = useState({
    nome: editing?.name ?? '',
    tipo: editing?.kind ?? 'sala',
    capacidade: String(editing?.capacity ?? 6),
    recursos: editing?.resources.join(', ') ?? '',
    passo: String(editing?.step ?? 30),
    minimo: String(editing?.minMinutes ?? 30),
    maximo: String(editing?.maxMinutes ?? 240),
    intervalo: String(editing?.bufferMinutes ?? 0),
    exigeCheckin: editing?.requiresCheckin ?? false,
  });
  const [hours, setHours] = useState<string[]>(editing ? editing.hours.map((h) => (h ? `${h.open}-${h.close}` : '')) : ['', '08:00-18:00', '08:00-18:00', '08:00-18:00', '08:00-18:00', '08:00-18:00', '']);
  const { errors, busy, run } = useSubmit();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { ...v, horarios: hours };
    const ok = editing ? await run(() => api(`/espacos/${editing.id}`, { method: 'PATCH', body })) : await run(() => api('/espacos', { method: 'POST', body }));
    if (ok) onDone(editing ? 'Espaço atualizado.' : `Espaço “${v.nome}” criado.`);
  };
  return (
    <form className="panel form" onSubmit={submit} noValidate>
      <div className="panel__head">
        <h2>{editing ? `Editar ${editing.name}` : 'Novo espaço'}</h2>
        {onCancel && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
      <div className="grid4">
        <Field label="Nome" error={errors.nome} className="span2">
          {(p) => <input {...p} value={v.nome} onChange={set('nome')} placeholder="ex.: Sala Azul" />}
        </Field>
        <Field label="Tipo" error={errors.tipo}>
          {(p) => (
            <select {...p} value={v.tipo} onChange={set('tipo')}>
              <option value="sala">Sala de reunião</option>
              <option value="quadra">Quadra</option>
              <option value="auditorio">Auditório</option>
              <option value="estudio">Estúdio</option>
              <option value="laboratorio">Laboratório</option>
              <option value="outro">Outro</option>
            </select>
          )}
        </Field>
        <Field label="Capacidade" error={errors.capacidade}>
          {(p) => <input {...p} type="number" min={1} value={v.capacidade} onChange={set('capacidade')} />}
        </Field>
        <Field label="Recursos" error={errors.recursos} hint="separados por vírgula" className="span4">
          {(p) => <input {...p} value={v.recursos} onChange={set('recursos')} placeholder="projetor, tv, videoconferência" />}
        </Field>
        <Field label="Horários começam a cada" error={errors.passo}>
          {(p) => (
            <select {...p} value={v.passo} onChange={set('passo')}>
              <option value="15">15 min</option>
              <option value="30">30 min</option>
              <option value="60">1 h</option>
            </select>
          )}
        </Field>
        <Field label="Reserva mínima (min)" error={errors.minimo}>
          {(p) => <input {...p} type="number" value={v.minimo} onChange={set('minimo')} />}
        </Field>
        <Field label="Reserva máxima (min)" error={errors.maximo}>
          {(p) => <input {...p} type="number" value={v.maximo} onChange={set('maximo')} />}
        </Field>
        <Field label="Intervalo entre reservas (min)" error={errors.intervalo} hint="limpeza, troca de turma">
          {(p) => <input {...p} type="number" min={0} value={v.intervalo} onChange={set('intervalo')} />}
        </Field>
      </div>
      <fieldset className="hours">
        <legend>Funcionamento</legend>
        {errors.horarios && <p className="error">{errors.horarios}</p>}
        {ORDER.map((d) => (
          <Field key={d} label={WEEKDAYS[d]} error={errors[`horarios.${d}`]}>
            {(p) => <input {...p} value={hours[d]} onChange={(e) => setHours(hours.map((h, i) => (i === d ? e.target.value : h)))} placeholder="fechado" />}
          </Field>
        ))}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={v.exigeCheckin} onChange={(e) => setV({ ...v, exigeCheckin: e.target.checked })} /> Exigir check-in (sem check-in até 15 min depois do início, o horário é liberado)
      </label>
      <button className="btn" disabled={busy}>
        {editing ? 'Salvar' : 'Criar espaço'}
      </button>
    </form>
  );
}

function BlockForm({ spaces, today, onDone }: { spaces: Space[]; today: string; onDone: (m: string) => void }) {
  const [v, setV] = useState({ espaco: '', data: today, inicio: '08:00', fim: '18:00', motivo: '' });
  const [affected, setAffected] = useState<{ message: string; list: Booking[] } | null>(null);
  const { errors, busy, setErrors } = useSubmit();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const send = async (confirm: boolean) => {
    setAffected(null);
    setErrors({});
    try {
      const r = await api<{ cancelled: number }>('/bloqueios', { method: 'POST', body: { ...v, espaco: v.espaco || null, cancelarReservas: confirm } });
      onDone(r.cancelled ? `Horário bloqueado; ${r.cancelled} reserva(s) cancelada(s).` : 'Horário bloqueado.');
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409) setAffected({ message: err.message, list: err.details?.reservas ?? [] });
      else setErrors(err.details ?? { geral: err.message });
    }
  };
  return (
    <form
      className="panel form"
      onSubmit={(e) => {
        e.preventDefault();
        send(false);
      }}
      noValidate
    >
      <h2>Bloquear horário</h2>
      <p className="muted small">Manutenção, feriado, evento: o horário some da reserva. Se já houver reservas, elas aparecem aqui antes de qualquer cancelamento.</p>
      <div className="grid4">
        <Field label="Onde" error={errors.espaco}>
          {(p) => (
            <select {...p} value={v.espaco} onChange={set('espaco')}>
              <option value="">Todos os espaços</option>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Data" error={errors.data}>
          {(p) => <input {...p} type="date" value={v.data} onChange={set('data')} />}
        </Field>
        <Field label="Das" error={errors.inicio}>
          {(p) => <input {...p} type="time" value={v.inicio} onChange={set('inicio')} />}
        </Field>
        <Field label="Às" error={errors.fim}>
          {(p) => <input {...p} type="time" value={v.fim} onChange={set('fim')} />}
        </Field>
        <Field label="Motivo" error={errors.motivo} className="span4">
          {(p) => <input {...p} value={v.motivo} onChange={set('motivo')} placeholder="ex.: Manutenção do ar-condicionado" />}
        </Field>
      </div>
      {affected && (
        <div className="conflict" role="alert">
          <p>{affected.message}</p>
          <ul className="small">
            {affected.list.map((b) => (
              <li key={b.id}>
                {b.spaceName}, {b.start}–{b.end}: {b.title} ({b.person})
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn--sm danger-btn" onClick={() => send(true)}>
            Bloquear e cancelar essas reservas
          </button>
        </div>
      )}
      <button className="btn" disabled={busy}>
        Bloquear
      </button>
    </form>
  );
}

export function Spaces({ today, colorOf, onToast }: { today: string; colorOf: (id: number) => string; onToast: (m: string) => void }) {
  const { data, reload } = useLoad(() => Promise.all([api<Space[]>('/espacos?todos=1'), api<Occupancy>('/ocupacao')]), []);
  const [editing, setEditing] = useState<Space | null>(null);
  if (!data) return <p className="muted">Carregando…</p>;
  const [spaces, occ] = data;
  const done = (m: string) => {
    onToast(m);
    setEditing(null);
    reload();
  };
  const feedUrl = (s: Space) => `${window.location.origin}/agenda/${s.feedToken}.ics`;
  const copy = async (s: Space) => {
    try {
      await navigator.clipboard.writeText(feedUrl(s));
      onToast('Link da agenda copiado. Cole em “assinar calendário” no Google Agenda, Outlook ou iPhone.');
    } catch {
      onToast(feedUrl(s));
    }
  };
  const toggle = async (s: Space) => {
    await api(`/espacos/${s.id}`, { method: 'PATCH', body: { ativo: !s.active } });
    done(s.active ? 'Espaço desativado: não aceita novas reservas.' : 'Espaço reativado.');
  };
  const maxRate = Math.max(0.01, ...occ.byHour.map((h) => h.rate));
  return (
    <>
      <div className="page-head">
        <h1>Espaços</h1>
      </div>
      {spaces.length > 0 && (
        <section className="panel">
          <div className="panel__head">
            <h2>Ocupação desta semana</h2>
            <span className="muted small">horas reservadas ÷ horas abertas</span>
          </div>
          <ul className="occ">
            {occ.spaces.map((o) => (
              <li key={o.spaceId}>
                <span className="occ__name">
                  <i className="swatch" style={{ background: colorOf(o.spaceId) }} />
                  {o.name}
                </span>
                <span className="occ__track" aria-hidden="true">
                  <span style={{ width: pct(Math.min(1, o.rate)), ['--c' as string]: colorOf(o.spaceId) }} />
                </span>
                <span className="occ__val">
                  <strong>{pct(o.rate)}</strong> · {o.bookings} reserva(s){o.noShows ? ` · ${o.noShows} sem check-in` : ''}
                </span>
              </li>
            ))}
          </ul>
          {occ.byHour.length > 0 && (
            <div className="byhour">
              <h3 className="small">Por hora do dia (todos os espaços)</h3>
              <div className="byhour__row" role="img" aria-label={`Ocupação por hora: ${occ.byHour.map((h) => `${h.hour}h ${pct(h.rate)}`).join(', ')}`}>
                {occ.byHour.map((h) => (
                  <span key={h.hour} className="byhour__cell" title={`${h.hour}h: ${pct(h.rate)}`}>
                    <i style={{ height: `${Math.max(2, (h.rate / maxRate) * 100)}%` }} />
                    <small>{h.hour}</small>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
      <div className="spaces">
        {spaces.map((s) => (
          <article key={s.id} className={`panel space${s.active ? '' : ' is-off'}`}>
            <div className="panel__head">
              <h2>
                <i className="swatch" style={{ background: colorOf(s.id) }} /> {s.name}
              </h2>
              <span className="muted small">{s.kindLabel}</span>
            </div>
            <p className="small">
              Até <strong>{s.capacity}</strong> pessoas · reservas de {s.minMinutes} min a {s.maxMinutes / 60} h, a cada {s.step} min
              {s.bufferMinutes ? ` · ${s.bufferMinutes} min de intervalo` : ''}
              {s.requiresCheckin ? ' · exige check-in' : ''}
            </p>
            {s.resources.length > 0 && (
              <p className="tags">
                {s.resources.map((r) => (
                  <span key={r} className="tag">
                    {r}
                  </span>
                ))}
              </p>
            )}
            <p className="small muted">
              {[1, 2, 3, 4, 5, 6, 0]
                .map((d) => `${WEEKDAYS[d].slice(0, 3)} ${s.hours[d] ? `${s.hours[d]!.open}–${s.hours[d]!.close}` : 'fechado'}`)
                .join(' · ')}
            </p>
            <div className="actions">
              <button className="btn btn--ghost btn--sm" onClick={() => setEditing(s)}>
                Editar
              </button>
              <button className="btn btn--ghost btn--sm" onClick={() => copy(s)}>
                Copiar link da agenda (.ics)
              </button>
              <button className="link-btn" onClick={() => toggle(s)}>
                {s.active ? 'Desativar' : 'Reativar'}
              </button>
            </div>
          </article>
        ))}
      </div>
      <SpaceForm key={editing?.id ?? 'novo'} editing={editing} onDone={done} onCancel={editing ? () => setEditing(null) : undefined} />
      {spaces.length > 0 && <BlockForm spaces={spaces.filter((s) => s.active)} today={today} onDone={done} />}
    </>
  );
}
