import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Block, Booking, Hours } from '../api';
import { toHM, toMin } from '../time';

export type Column = { key: string; label: string; sub?: string; date: string; spaceId: number; hours: Hours; step: number; isToday?: boolean };
type Drag = { kind: 'create' | 'move' | 'resize'; col: string; start: number; end: number; booking?: Booking; offset?: number; moved: boolean; locked?: boolean; x0: number; y0: number };

const HOUR = 56; // px por hora
const LOCKED: Booking['status'][] = ['concluida', 'liberada', 'cancelada', 'em uso'];
const STATUS_TEXT: Record<string, string> = { 'aguardando check-in': 'aguardando check-in', liberada: 'ninguém apareceu, liberada', 'em uso': 'em uso', concluida: 'concluída' };

/**
 * Grade de horários: colunas (dias de um espaço, ou espaços de um dia) por horas.
 * Arrastar no vazio cria; arrastar a reserva move (inclusive para outra coluna); a alça de baixo muda o fim.
 * Tudo encaixa no passo do espaço. Pelo teclado, cada reserva é um botão que abre os detalhes.
 */
export function TimeGrid({ columns, bookings, blocks, from, to, now, colorOf, onCreate, onMove, onOpen }: {
  columns: Column[];
  bookings: Booking[];
  blocks: Block[];
  from: number;
  to: number;
  now: { date: string; time: string };
  colorOf: (spaceId: number) => string;
  onCreate: (col: Column, start: number, end: number) => void;
  onMove: (b: Booking, col: Column, start: number, end: number) => void;
  onOpen: (b: Booking) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const colOf = (key: string) => columns.find((c) => c.key === key)!;
  const y = (min: number) => ((min - from) / 60) * HOUR;
  const height = ((to - from) / 60) * HOUR;
  const keyOf = (b: { date: string; spaceId: number | null }) => columns.find((c) => c.date === b.date && (b.spaceId === null || c.spaceId === b.spaceId))?.key;
  const rawMin = (clientY: number, offset = 0) => from + ((clientY - body.current!.getBoundingClientRect().top - offset) / HOUR) * 60;
  const pointerMin = (clientY: number, col: Column, offset = 0) => Math.round(rawMin(clientY, offset) / col.step) * col.step;
  const columnAt = (clientX: number, clientY: number) => {
    const el = document.elementFromPoint?.(clientX, clientY)?.closest('[data-col]') as HTMLElement | null;
    return el ? colOf(el.dataset.col!) : null;
  };
  const open = (c: Column) => (c.hours ? [toMin(c.hours.open), toMin(c.hours.close)] : [0, 0]);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current!;
      const moved = d.moved || Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) > 4;
      if (d.kind === 'create') {
        const col = colOf(d.col);
        const m = pointerMin(e.clientY, col);
        const anchor = d.start;
        setDrag({ ...d, moved, end: Math.max(m, anchor + col.step) });
      } else if (d.kind === 'resize') {
        const col = colOf(d.col);
        setDrag({ ...d, moved, end: Math.max(d.start + col.step, pointerMin(e.clientY, col)) });
      } else {
        const col = columnAt(e.clientX, e.clientY) ?? colOf(d.col);
        const len = d.end - d.start;
        const s = pointerMin(e.clientY, col, d.offset);
        setDrag({ ...d, moved, col: col.key, start: s, end: s + len });
      }
    };
    const up = () => {
      const d = dragRef.current!;
      setDrag(null);
      const col = colOf(d.col);
      if (d.kind === 'create') {
        if (!d.moved) onCreate(col, d.start, d.start + Math.max(col.step, 60));
        else onCreate(col, d.start, d.end);
      } else if (!d.moved || d.locked) onOpen(d.booking!);
      else onMove(d.booking!, col, d.start, d.end);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setDrag(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', esc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag !== null]);

  const startCreate = (e: RPointerEvent, col: Column) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.bk')) return;
    const [o, c] = open(col);
    const s = Math.floor(rawMin(e.clientY) / col.step) * col.step;
    if (s < o || s >= c) return;
    e.preventDefault();
    setDrag({ kind: 'create', col: col.key, start: s, end: s + col.step, moved: false, x0: e.clientX, y0: e.clientY });
  };
  const startMove = (e: RPointerEvent, b: Booking, kind: 'move' | 'resize') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const col = keyOf(b)!;
    if (LOCKED.includes(b.status)) {
      // reserva que já aconteceu (ou em uso) não se move: o clique só abre os detalhes
      if (kind === 'move') setDrag({ kind: 'move', col, start: toMin(b.start), end: toMin(b.end), booking: b, offset: 0, moved: false, locked: true, x0: e.clientX, y0: e.clientY });
      return;
    }
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).closest('.bk')!.getBoundingClientRect();
    setDrag({ kind, col, start: toMin(b.start), end: toMin(b.end), booking: b, offset: e.clientY - box.top, moved: false, x0: e.clientX, y0: e.clientY });
  };

  const hours: number[] = [];
  for (let h = Math.ceil(from / 60); h * 60 < to; h++) hours.push(h);
  const nowMin = toMin(now.time);
  const ghost = drag && (drag.moved || drag.kind === 'create') && !drag.locked ? drag : null;
  return (
    <div className="tg" style={{ ['--cols' as string]: columns.length }}>
      <div className="tg__head" aria-hidden="true">
        <span />
        {columns.map((c) => (
          <span key={c.key} className={`tg__col-head${c.isToday ? ' is-today' : ''}`}>
            <strong>{c.label}</strong>
            {c.sub && <small>{c.sub}</small>}
          </span>
        ))}
      </div>
      <div className="tg__scroll">
        <div className="tg__body" style={{ height }}>
          <div className="tg__hours" aria-hidden="true">
            {hours.map((h) => (
              <span key={h} style={{ top: y(h * 60) }}>
                {String(h).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          <div className="tg__cols" ref={body}>
            {columns.map((c) => {
              const [o, cl] = open(c);
              const colBookings = bookings.filter((b) => keyOf(b) === c.key && !(drag?.booking?.id === b.id && ghost));
              return (
                <div key={c.key} data-col={c.key} className={`tg__col${c.isToday ? ' is-today' : ''}`} onPointerDown={(e) => startCreate(e, c)} role="group" aria-label={`${c.label}${c.sub ? ` ${c.sub}` : ''}`}>
                  {hours.map((h) => (
                    <i key={h} className="tg__line" style={{ top: y(h * 60) }} />
                  ))}
                  {/* fora do horário de funcionamento */}
                  {!c.hours ? <div className="tg__closed" style={{ top: 0, height }} title="Fechado" /> : (
                    <>
                      {o > from && <div className="tg__closed" style={{ top: 0, height: y(o) }} />}
                      {cl < to && <div className="tg__closed" style={{ top: y(cl), height: height - y(cl) }} />}
                    </>
                  )}
                  {blocks
                    .filter((bl) => bl.date === c.date && (bl.spaceId === null || bl.spaceId === c.spaceId))
                    .map((bl) => (
                      <div key={bl.id} className="tg__block" style={{ top: y(Math.max(from, toMin(bl.start))), height: y(Math.min(to, toMin(bl.end))) - y(Math.max(from, toMin(bl.start))) }}>
                        <span>{bl.reason}</span>
                      </div>
                    ))}
                  {c.date === now.date && nowMin >= from && nowMin <= to && <i className="tg__now" style={{ top: y(nowMin) }} aria-hidden="true" />}
                  {colBookings.map((b) => {
                    const top = y(toMin(b.start));
                    const h = y(toMin(b.end)) - top;
                    const locked = LOCKED.includes(b.status);
                    return (
                      <div key={b.id} className={`bk is-${b.status.replace(/ /g, '-')}${h < 34 ? ' bk--short' : ''}`} style={{ top, height: h, ['--c' as string]: colorOf(b.spaceId) }} onPointerDown={(e) => startMove(e, b, 'move')}>
                        <button type="button" className="bk__btn" onClick={(e) => e.detail === 0 && onOpen(b)} aria-label={`${b.title}, ${b.start} às ${b.end}, ${b.spaceName}, ${b.person}${STATUS_TEXT[b.status] ? `, ${STATUS_TEXT[b.status]}` : ''}`}>
                          <span className="bk__time">
                            {b.start}–{b.end}
                          </span>
                          <span className="bk__title">{b.title}</span>
                          {h > 44 && <span className="bk__who">{b.person}</span>}
                          {STATUS_TEXT[b.status] && h > 30 && <span className="bk__status">{STATUS_TEXT[b.status]}</span>}
                        </button>
                        {!locked && <span className="bk__resize" onPointerDown={(e) => startMove(e, b, 'resize')} aria-hidden="true" />}
                      </div>
                    );
                  })}
                  {ghost && ghost.col === c.key && (
                    <div className={`bk bk--ghost${ghost.kind === 'create' ? ' is-new' : ''}`} style={{ top: y(ghost.start), height: y(ghost.end) - y(ghost.start), ['--c' as string]: colorOf(c.spaceId) }} aria-hidden="true">
                      <span className="bk__time">
                        {toHM(ghost.start)}–{toHM(ghost.end)}
                      </span>
                      {ghost.booking && <span className="bk__title">{ghost.booking.title}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
