import { useEffect, useMemo, useState } from 'react';
import { api, ApiError, type Agenda, type Booking, type Draft, type Slot, type Space, type Suggestions } from '../api';
import { BookingDetail, BookingForm, SuggestionList } from '../components/BookingPanel';
import { TimeGrid, type Column } from '../components/TimeGrid';
import { useLoad } from '../hooks';
import { addDays, dayLabel, longDay, rangeLabel, toHM, toMin, weekday, weekStart } from '../time';

type Panel = { mode: 'new'; draft: Draft } | { mode: 'view' | 'edit'; booking: Booking } | { mode: 'moved'; booking: Booking; message: string; suggestions?: Suggestions } | null;

export function Calendar({ today, colorOf, onToast, draft, clearDraft }: { today: string; colorOf: (id: number) => string; onToast: (m: string) => void; draft: Draft | null; clearDraft: () => void }) {
  const [view, setView] = useState<'semana' | 'dia'>('semana');
  const [date, setDate] = useState(draft?.data ?? today);
  const spacesQ = useLoad(() => api<Space[]>('/espacos'), []);
  const [spaceId, setSpaceId] = useState<number | null>(draft?.espaco ?? null);
  const [panel, setPanel] = useState<Panel>(draft ? { mode: 'new', draft } : null);
  useEffect(() => {
    if (spacesQ.data && spaceId === null && spacesQ.data[0]) setSpaceId(spacesQ.data[0].id);
  }, [spacesQ.data, spaceId]);
  useEffect(() => clearDraft(), [clearDraft]);
  const from = view === 'semana' ? weekStart(date) : date;
  const agendaQ = useLoad(() => (view === 'semana' && spaceId === null ? Promise.resolve(null) : api<Agenda>(`/agenda?inicio=${from}&dias=${view === 'semana' ? 7 : 1}${view === 'semana' ? `&espaco=${spaceId}` : ''}`)), [from, view, spaceId]);
  const spaces = spacesQ.data ?? [];
  const agenda = agendaQ.data;

  const columns: Column[] = useMemo(() => {
    if (!agenda) return [];
    if (view === 'semana') {
      const s = agenda.spaces[0];
      if (!s) return [];
      return Array.from({ length: 7 }, (_, i) => {
        const d = addDays(agenda.from, i);
        return { key: d, label: dayLabel(d), date: d, spaceId: s.id, hours: s.hours[weekday(d)], step: s.step, isToday: d === agenda.now.date, sub: s.hours[weekday(d)] ? undefined : 'fechado' };
      });
    }
    return agenda.spaces.map((s) => ({ key: `s${s.id}`, label: s.name, sub: `${s.capacity} lugares`, date: agenda.from, spaceId: s.id, hours: s.hours[weekday(agenda.from)], step: s.step }));
  }, [agenda, view]);
  const [lo, hi] = useMemo(() => {
    const open = columns.filter((c) => c.hours).map((c) => [toMin(c.hours!.open), toMin(c.hours!.close)]);
    if (!open.length) return [8 * 60, 20 * 60];
    return [Math.floor(Math.min(...open.map((x) => x[0])) / 60) * 60, Math.ceil(Math.max(...open.map((x) => x[1])) / 60) * 60];
  }, [columns]);

  const reload = () => {
    agendaQ.reload();
    spacesQ.reload();
  };
  const done = (msg: string) => {
    onToast(msg);
    setPanel(null);
    reload();
  };
  const move = async (b: Booking, col: Column, start: number, end: number, fromSuggestion = false) => {
    if (!fromSuggestion && col.spaceId === b.spaceId && col.date === b.date && toHM(start) === b.start && toHM(end) === b.end) return;
    try {
      await api(`/reservas/${b.id}`, { method: 'PATCH', body: { espaco: col.spaceId, data: col.date, inicio: toHM(start), fim: toHM(end) } });
      onToast(`“${b.title}” agora em ${longDay(col.date)}, ${toHM(start)}–${toHM(end)}.`);
      setPanel(null);
      reload();
    } catch (e) {
      const err = e as ApiError;
      setPanel({ mode: 'moved', booking: b, message: err.message, suggestions: err.details?.sugestoes });
      reload();
    }
  };
  const pickForMove = (b: Booking) => (x: Slot) => {
    const s = spaces.find((sp) => sp.id === x.spaceId)!;
    move(b, { key: '', label: '', date: x.date, spaceId: x.spaceId, hours: s.hours[weekday(x.date)], step: s.step }, toMin(x.start), toMin(x.end), true);
  };
  const step = view === 'semana' ? 7 : 1;
  const space = spaces.find((s) => s.id === spaceId);
  const newDraft = (): Draft => {
    const s = (view === 'semana' ? space : null) ?? spaces[0];
    const h = s?.hours[weekday(date)];
    const base = date === today ? Math.max(h ? toMin(h.open) : 540, Math.ceil((new Date().getHours() * 60 + 30) / 60) * 60) : h ? toMin(h.open) : 540;
    return { espaco: s?.id ?? 0, data: date, inicio: toHM(base), fim: toHM(base + 60) };
  };

  if (spacesQ.data && !spaces.length)
    return (
      <section className="panel empty">
        <h1>Reservas</h1>
        <p>Cadastre os espaços (salas, quadras, auditório) com o horário de funcionamento para começar a reservar.</p>
        <a className="btn" href="#/espacos">
          Cadastrar espaços
        </a>
      </section>
    );
  return (
    <div className={`cal${panel ? ' has-panel' : ''}`}>
      <div className="cal__main">
        <div className="toolbar">
          <div className="seg" role="group" aria-label="Visão">
            <button aria-pressed={view === 'semana'} onClick={() => setView('semana')}>
              Semana
            </button>
            <button aria-pressed={view === 'dia'} onClick={() => setView('dia')}>
              Dia
            </button>
          </div>
          <div className="datenav">
            <button className="icon-btn" aria-label={view === 'semana' ? 'Semana anterior' : 'Dia anterior'} onClick={() => setDate(addDays(date, -step))}>
              ‹
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => setDate(today)}>
              Hoje
            </button>
            <button className="icon-btn" aria-label={view === 'semana' ? 'Próxima semana' : 'Próximo dia'} onClick={() => setDate(addDays(date, step))}>
              ›
            </button>
            <h1 className="cal__title" aria-live="polite">
              {view === 'semana' ? rangeLabel(from, addDays(from, 6)) : longDay(date)}
            </h1>
          </div>
          {view === 'semana' && (
            <select aria-label="Espaço" value={spaceId ?? ''} onChange={(e) => setSpaceId(Number(e.target.value))}>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <span className="grow" />
          <button className="btn" disabled={!spaces.length} onClick={() => setPanel({ mode: 'new', draft: newDraft() })}>
            Nova reserva
          </button>
        </div>
        {view === 'semana' && space && (
          <p className="muted small space-line">
            <i className="swatch" style={{ background: colorOf(space.id) }} /> {space.kindLabel} · até {space.capacity} pessoas{space.resources.length ? ` · ${space.resources.join(', ')}` : ''} · reservas de {space.minMinutes} min a {space.maxMinutes / 60} h{space.bufferMinutes ? ` · ${space.bufferMinutes} min de intervalo entre reservas` : ''}
            {space.requiresCheckin ? ' · exige check-in' : ''}
          </p>
        )}
        <p className="muted small tip-line">Arraste no horário vazio para reservar; arraste uma reserva para mudar de horário{view === 'dia' ? ' ou de espaço' : ' ou de dia'}; puxe a borda de baixo para mudar o fim.</p>
        {agenda && columns.length > 0 && (
          <TimeGrid
            columns={columns}
            bookings={agenda.bookings}
            blocks={agenda.blocks}
            from={lo}
            to={hi}
            now={agenda.now}
            colorOf={colorOf}
            onCreate={(c, s, e) => setPanel({ mode: 'new', draft: { espaco: c.spaceId, data: c.date, inicio: toHM(s), fim: toHM(e) } })}
            onMove={(b, c, s, e) => move(b, c, s, e)}
            onOpen={(b) => setPanel({ mode: 'view', booking: b })}
          />
        )}
      </div>
      {panel && (
        <aside className="cal__panel panel" key={panel.mode === 'new' ? `${panel.draft.espaco}${panel.draft.data}${panel.draft.inicio}${panel.draft.fim}` : `${panel.mode}${panel.booking.id}`}>
          {(panel.mode === 'new' || panel.mode === 'edit') && !spacesQ.data && <p className="muted">Carregando espaços…</p>}
          {panel.mode === 'new' && spacesQ.data && <BookingForm spaces={spaces} draft={panel.draft} onDone={done} onCancel={() => setPanel(null)} />}
          {panel.mode === 'edit' && spacesQ.data && <BookingForm spaces={spaces} draft={{ espaco: panel.booking.spaceId, data: panel.booking.date, inicio: panel.booking.start, fim: panel.booking.end }} editing={panel.booking} onDone={done} onCancel={() => setPanel({ mode: 'view', booking: panel.booking })} />}
          {panel.mode === 'view' && <BookingDetail b={panel.booking} space={spaces.find((s) => s.id === panel.booking.spaceId)} onEdit={() => setPanel({ mode: 'edit', booking: panel.booking })} onChanged={done} onClose={() => setPanel(null)} />}
          {panel.mode === 'moved' && (
            <div className="conflict" role="alert">
              <div className="panel__head">
                <h2>Não deu para mover</h2>
                <button className="btn btn--ghost btn--sm" onClick={() => setPanel(null)}>
                  Fechar
                </button>
              </div>
              <p>
                “{panel.booking.title}” continua em {longDay(panel.booking.date)}, {panel.booking.start}–{panel.booking.end}. {panel.message}
              </p>
              {panel.suggestions && <SuggestionList s={panel.suggestions} onPick={pickForMove(panel.booking)} />}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
