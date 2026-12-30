/**
 * Regras e banco da reserva de espaços: espaços com horário e recursos, reservas (avulsas ou que se
 * repetem), bloqueios, conflitos com sugestão, check-in com liberação automática, busca e agenda .ics.
 */
import { randomBytes } from 'node:crypto';
import { addDays, daysBetween, formatTime, isDate, nowIn, overlaps, parseTime, weekStart, weekday } from './calendar.js';
import { openDatabase, transaction } from './db.js';
import { HttpError } from './http.js';

const MIGRATIONS = [
  `CREATE TABLE spaces (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     kind TEXT NOT NULL,
     capacity INTEGER NOT NULL,
     resources TEXT NOT NULL DEFAULT '[]',
     hours TEXT NOT NULL,
     step INTEGER NOT NULL DEFAULT 30,
     min_minutes INTEGER NOT NULL DEFAULT 30,
     max_minutes INTEGER NOT NULL DEFAULT 240,
     buffer_minutes INTEGER NOT NULL DEFAULT 0,
     requires_checkin INTEGER NOT NULL DEFAULT 0,
     active INTEGER NOT NULL DEFAULT 1,
     feed_token TEXT NOT NULL,
     position INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE series (
     id INTEGER PRIMARY KEY,
     rule TEXT NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE bookings (
     id INTEGER PRIMARY KEY,
     space_id INTEGER NOT NULL REFERENCES spaces(id),
     date TEXT NOT NULL,
     start_min INTEGER NOT NULL,
     end_min INTEGER NOT NULL,
     title TEXT NOT NULL,
     person TEXT NOT NULL,
     email TEXT NOT NULL DEFAULT '',
     attendees INTEGER NOT NULL DEFAULT 1,
     note TEXT NOT NULL DEFAULT '',
     series_id INTEGER REFERENCES series(id),
     status TEXT NOT NULL DEFAULT 'confirmada' CHECK (status IN ('confirmada','cancelada')),
     checked_in_at INTEGER,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX bookings_space_date ON bookings (space_id, date);
   CREATE INDEX bookings_series ON bookings (series_id, date);
   CREATE TABLE blocks (
     id INTEGER PRIMARY KEY,
     space_id INTEGER REFERENCES spaces(id),
     date TEXT NOT NULL,
     start_min INTEGER NOT NULL,
     end_min INTEGER NOT NULL,
     reason TEXT NOT NULL
   );
   CREATE INDEX blocks_date ON blocks (date);`,
];

export const KINDS = { sala: 'Sala de reunião', quadra: 'Quadra', auditorio: 'Auditório', estudio: 'Estúdio', laboratorio: 'Laboratório', outro: 'Outro' };
export const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const CHECKIN_BEFORE = 10;
const CHECKIN_AFTER = 15;
const MAX_OCCURRENCES = 60;

const invalid = (details, message = 'Confira os campos destacados.') => new HttpError(422, 'validation_failed', message, details);
const notFound = (what) => new HttpError(404, 'not_found', `${what} não encontrado.`);
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function createBooking(file, { now = () => Date.now(), timeZone = 'America/Sao_Paulo', maxDaysAhead = 120 } = {}) {
  const db = openDatabase(file, MIGRATIONS);
  const q = (sql) => db.prepare(sql);
  const clock = () => nowIn(timeZone, now());

  // ------------------------------------------------------------------ espaços
  const parseHours = (rows) => (Array.isArray(rows) ? rows : JSON.parse(rows));
  function shapeSpace(s) {
    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      kindLabel: KINDS[s.kind] ?? s.kind,
      capacity: s.capacity,
      resources: JSON.parse(s.resources),
      hours: parseHours(s.hours).map((h) => (h ? { open: formatTime(h[0]), close: formatTime(h[1]) } : null)),
      step: s.step,
      minMinutes: s.min_minutes,
      maxMinutes: s.max_minutes,
      bufferMinutes: s.buffer_minutes,
      requiresCheckin: Boolean(s.requires_checkin),
      active: Boolean(s.active),
      feedToken: s.feed_token,
    };
  }
  const rawSpace = (id) => {
    const s = q('SELECT * FROM spaces WHERE id = ?').get(Number(id));
    if (!s) throw notFound('Espaço');
    return s;
  };
  const hoursOf = (s, date) => parseHours(s.hours)[weekday(date)];

  function parseSpace(input, cur = null) {
    const d = {};
    const name = text(input.nome ?? cur?.name, 60);
    if (!name) d.nome = 'Dê um nome ao espaço.';
    const kind = input.tipo ?? cur?.kind;
    if (!KINDS[kind]) d.tipo = 'Escolha o tipo.';
    const capacity = Number(input.capacidade ?? cur?.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 5000) d.capacidade = 'Capacidade de 1 a 5000 pessoas.';
    const resources = input.recursos !== undefined ? [...new Set((Array.isArray(input.recursos) ? input.recursos : String(input.recursos).split(',')).map((r) => text(r, 30).toLowerCase()).filter(Boolean))].slice(0, 12) : cur ? JSON.parse(cur.resources) : [];
    const step = Number(input.passo ?? cur?.step ?? 30);
    if (![15, 30, 60].includes(step)) d.passo = 'Use 15, 30 ou 60 minutos.';
    const min = Number(input.minimo ?? cur?.min_minutes ?? step);
    const max = Number(input.maximo ?? cur?.max_minutes ?? 240);
    if (!Number.isInteger(min) || min < step || min % step) d.minimo = `Mínimo a partir de ${step} min, em múltiplos de ${step}.`;
    if (!Number.isInteger(max) || max < min || max > 24 * 60 || max % step) d.maximo = 'Máximo maior que o mínimo, em múltiplos do passo, até 24 h.';
    const buffer = Number(input.intervalo ?? cur?.buffer_minutes ?? 0);
    if (!Number.isInteger(buffer) || buffer < 0 || buffer > 120) d.intervalo = 'Intervalo de 0 a 120 min.';
    let hours = cur ? parseHours(cur.hours) : null;
    if (input.horarios !== undefined) {
      if (!Array.isArray(input.horarios) || input.horarios.length !== 7) d.horarios = 'Informe o horário dos 7 dias.';
      else {
        hours = input.horarios.map((h, i) => {
          const raw = typeof h === 'string' ? h.trim() : h ? `${h.abre ?? h.open}-${h.fecha ?? h.close}` : '';
          if (!raw) return null;
          const [a, b] = raw.split('-').map(parseTime);
          if (a === null || b === null || b <= a) {
            d[`horarios.${i}`] = `Horário de ${WEEKDAYS[i]} inválido (ex.: 08:00-22:00).`;
            return null;
          }
          if (Number.isInteger(step) && (a % step || b % step)) d[`horarios.${i}`] = `Use horários em múltiplos de ${step} min.`;
          return [a, b];
        });
        if (!hours.some(Boolean) && !Object.keys(d).some((k) => k.startsWith('horarios'))) d.horarios = 'Abra o espaço em pelo menos um dia.';
      }
    } else if (!cur) d.horarios = 'Informe o horário de funcionamento.';
    const requiresCheckin = input.exigeCheckin === undefined ? Boolean(cur?.requires_checkin) : Boolean(input.exigeCheckin);
    const active = input.ativo === undefined ? (cur ? Boolean(cur.active) : true) : Boolean(input.ativo);
    if (Object.keys(d).length) throw invalid(d);
    return { name, kind, capacity, resources, step, min, max, buffer, hours, requiresCheckin, active };
  }
  const listSpaces = ({ all = false } = {}) => q(`SELECT * FROM spaces ${all ? '' : 'WHERE active = 1'} ORDER BY position, id`).all().map(shapeSpace);
  function createSpace(input) {
    const v = parseSpace(input);
    const pos = q('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM spaces').get().p;
    const id = q('INSERT INTO spaces (name, kind, capacity, resources, hours, step, min_minutes, max_minutes, buffer_minutes, requires_checkin, active, feed_token, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(v.name, v.kind, v.capacity, JSON.stringify(v.resources), JSON.stringify(v.hours), v.step, v.min, v.max, v.buffer, v.requiresCheckin ? 1 : 0, v.active ? 1 : 0, randomBytes(18).toString('base64url'), pos).lastInsertRowid;
    return shapeSpace(rawSpace(id));
  }
  function updateSpace(id, input) {
    const cur = rawSpace(id);
    const v = parseSpace(input, cur);
    q('UPDATE spaces SET name = ?, kind = ?, capacity = ?, resources = ?, hours = ?, step = ?, min_minutes = ?, max_minutes = ?, buffer_minutes = ?, requires_checkin = ?, active = ? WHERE id = ?').run(v.name, v.kind, v.capacity, JSON.stringify(v.resources), JSON.stringify(v.hours), v.step, v.min, v.max, v.buffer, v.requiresCheckin ? 1 : 0, v.active ? 1 : 0, cur.id);
    return shapeSpace(rawSpace(cur.id));
  }
  function removeSpace(id) {
    const s = rawSpace(id);
    if (q('SELECT 1 FROM bookings WHERE space_id = ? LIMIT 1').get(s.id)) throw new HttpError(409, 'conflict', 'Este espaço tem reservas. Desative em vez de excluir, para manter o histórico.');
    q('DELETE FROM blocks WHERE space_id = ?').run(s.id);
    q('DELETE FROM spaces WHERE id = ?').run(s.id);
    return { ok: true };
  }

  // ------------------------------------------------------------------ situação de uma reserva
  /** Passou da tolerância do check-in sem ninguém aparecer? */
  const missedCheckin = (b, space, t) => Boolean(space.requires_checkin) && !b.checked_in_at && (b.date < t.date || (b.date === t.date && t.min > b.start_min + CHECKIN_AFTER));
  /** Reserva que ainda ocupa o espaço (cancelada e "ninguém apareceu" liberam o horário). */
  const blocking = (b, space, t) => b.status === 'confirmada' && !missedCheckin(b, space, t);
  function statusOf(b, space, t) {
    if (b.status === 'cancelada') return 'cancelada';
    if (missedCheckin(b, space, t)) return 'liberada';
    const started = b.date < t.date || (b.date === t.date && t.min >= b.start_min);
    const ended = b.date < t.date || (b.date === t.date && t.min >= b.end_min);
    if (ended) return 'concluida';
    if (space.requires_checkin && !b.checked_in_at) return started || (b.date === t.date && t.min >= b.start_min - CHECKIN_BEFORE) ? 'aguardando check-in' : 'confirmada';
    return started ? 'em uso' : 'confirmada';
  }
  function shapeBooking(b, space = rawSpace(b.space_id), t = clock()) {
    return {
      id: b.id,
      spaceId: b.space_id,
      spaceName: space.name,
      date: b.date,
      start: formatTime(b.start_min),
      end: formatTime(b.end_min),
      title: b.title,
      person: b.person,
      email: b.email,
      attendees: b.attendees,
      note: b.note,
      seriesId: b.series_id,
      status: statusOf(b, space, t),
      checkedIn: Boolean(b.checked_in_at),
    };
  }
  const rawBooking = (id) => {
    const b = q('SELECT * FROM bookings WHERE id = ?').get(Number(id));
    if (!b) throw notFound('Reserva');
    return b;
  };

  // ------------------------------------------------------------------ conflitos e horários livres
  /**
   * Motivo pelo qual o horário não serve, ou null se serve. O intervalo de limpeza do espaço vale dos
   * dois lados: a reserva nova não pode começar antes do fim + intervalo da anterior, nem terminar
   * depois do início − intervalo da seguinte.
   */
  function problem(space, date, start, end, { ignore = [], t = clock(), checkPast = true } = {}) {
    if (!space.active) return { code: 'inativo', message: 'Este espaço está desativado.' };
    const h = hoursOf(space, date);
    if (!h) return { code: 'fechado', message: `${space.name} não abre ${weekday(date) === 0 || weekday(date) === 6 ? 'no' : 'na'} ${WEEKDAYS[weekday(date)]}.` };
    if (start < h[0] || end > h[1]) return { code: 'fechado', message: `${space.name} funciona das ${formatTime(h[0])} às ${formatTime(h[1])} neste dia.` };
    if (start % space.step || end % space.step) return { code: 'passo', message: `Os horários começam e terminam em múltiplos de ${space.step} min.` };
    const len = end - start;
    if (len < space.min_minutes || len > space.max_minutes) return { code: 'duracao', message: `Reservas de ${space.min_minutes} min a ${space.max_minutes / 60} h neste espaço.` };
    if (checkPast) {
      if (date < t.date || (date === t.date && start < t.min - space.step)) return { code: 'passado', message: 'Esse horário já passou.' };
      if (daysBetween(t.date, date) > maxDaysAhead) return { code: 'antecedencia', message: `Reservas até ${maxDaysAhead} dias à frente.` };
    }
    for (const bl of q('SELECT * FROM blocks WHERE date = ? AND (space_id IS NULL OR space_id = ?)').all(date, space.id)) {
      if (overlaps(start, end, bl.start_min, bl.end_min)) return { code: 'bloqueio', message: `Bloqueado das ${formatTime(bl.start_min)} às ${formatTime(bl.end_min)}: ${bl.reason}.` };
    }
    const buf = space.buffer_minutes;
    for (const b of q('SELECT * FROM bookings WHERE space_id = ? AND date = ? AND status = ?').all(space.id, date, 'confirmada')) {
      if (ignore.includes(b.id) || !blocking(b, space, t)) continue;
      if (overlaps(start, end + buf, b.start_min, b.end_min + buf)) {
        const near = !overlaps(start, end, b.start_min, b.end_min);
        return { code: 'conflito', message: near ? `Precisa de ${buf} min de intervalo depois de “${b.title}” (${formatTime(b.start_min)}–${formatTime(b.end_min)}).` : `Já reservado das ${formatTime(b.start_min)} às ${formatTime(b.end_min)}: “${b.title}”.`, bookingId: b.id };
      }
    }
    return null;
  }

  /** Inícios livres no dia para a duração pedida. */
  function freeStarts(space, date, duration, opts = {}) {
    const h = hoursOf(space, date);
    if (!h) return [];
    const out = [];
    for (let s = h[0]; s + duration <= h[1]; s += space.step) if (!problem(space, date, s, s + duration, opts)) out.push(s);
    return out;
  }

  /** Alternativas para um pedido que não cabe: outros horários no mesmo espaço e outros espaços do mesmo tipo no mesmo horário. */
  function suggestions(space, date, start, end, { attendees = 1, resources = [], ignore = [] } = {}) {
    const t = clock();
    const len = end - start;
    const sameDay = freeStarts(space, date, len, { ignore, t })
      .sort((a, b) => Math.abs(a - start) - Math.abs(b - start) || a - b)
      .slice(0, 4)
      .sort((a, b) => a - b)
      .map((s) => ({ spaceId: space.id, spaceName: space.name, date, start: formatTime(s), end: formatTime(s + len) }));
    const sameTimeOtherDays = [];
    for (let i = 1; i <= 14 && sameTimeOtherDays.length < 2; i++) {
      const d = addDays(date, i);
      if (!problem(space, d, start, end, { t })) sameTimeOtherDays.push({ spaceId: space.id, spaceName: space.name, date: d, start: formatTime(start), end: formatTime(end) });
    }
    const otherSpaces = q('SELECT * FROM spaces WHERE active = 1 AND id <> ? AND kind = ? ORDER BY capacity').all(space.id, space.kind)
      .filter((s) => s.capacity >= attendees && resources.every((r) => JSON.parse(s.resources).includes(r)))
      .filter((s) => s.min_minutes <= len && s.max_minutes >= len && !problem(s, date, start, end, { t }))
      .slice(0, 3)
      .map((s) => ({ spaceId: s.id, spaceName: s.name, capacity: s.capacity, date, start: formatTime(start), end: formatTime(end) }));
    return { sameDay, sameTimeOtherDays, otherSpaces };
  }

  // ------------------------------------------------------------------ reservas
  /** Datas da repetição semanal: a cada N semanas, nos dias escolhidos, até a data ou N vezes. */
  function occurrences(first, rule) {
    const days = [...new Set(rule.days)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const out = [];
    const monday = weekStart(first);
    for (let w = 0; out.length < (rule.count ?? MAX_OCCURRENCES) && w < 53 * 2; w += rule.interval) {
      for (const wd of days) {
        const d = addDays(monday, w * 7 + ((wd + 6) % 7));
        if (d < first) continue;
        if (rule.until && d > rule.until) return out;
        out.push(d);
        if (out.length >= (rule.count ?? MAX_OCCURRENCES)) return out;
      }
    }
    return out;
  }

  function parseBookingFields(input, cur = null) {
    const d = {};
    const space = q('SELECT * FROM spaces WHERE id = ?').get(Number(input.espaco ?? cur?.space_id));
    if (!space) d.espaco = 'Escolha o espaço.';
    const date = input.data ?? cur?.date;
    if (!isDate(date)) d.data = 'Data inválida.';
    const start = input.inicio !== undefined ? parseTime(input.inicio) : cur?.start_min;
    const end = input.fim !== undefined ? parseTime(input.fim) : cur?.end_min;
    if (start === null || start === undefined) d.inicio = 'Horário inválido (ex.: 09:30).';
    if (end === null || end === undefined) d.fim = 'Horário inválido (ex.: 10:30).';
    else if (start !== null && start !== undefined && end <= start) d.fim = 'O fim precisa ser depois do início.';
    const title = text(input.titulo ?? cur?.title, 80);
    if (!title) d.titulo = 'Dê um título (ex.: Reunião de planejamento).';
    const person = text(input.responsavel ?? cur?.person, 60);
    if (!person) d.responsavel = 'Quem é o responsável pela reserva?';
    const email = text(input.email ?? cur?.email, 120).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) d.email = 'E-mail inválido.';
    const attendees = Number(input.pessoas ?? cur?.attendees ?? 1);
    if (!Number.isInteger(attendees) || attendees < 1) d.pessoas = 'Informe quantas pessoas.';
    else if (space && attendees > space.capacity) d.pessoas = `${space.name} comporta até ${space.capacity} pessoas.`;
    const note = text(input.observacao ?? cur?.note, 500);
    if (Object.keys(d).length) throw invalid(d);
    return { space, date, start, end, title, person, email, attendees, note };
  }

  function parseRule(input, first) {
    const r = input.repetir;
    if (!r) return null;
    const d = {};
    const interval = Number(r.intervalo ?? 1);
    if (!Number.isInteger(interval) || interval < 1 || interval > 4) d['repetir.intervalo'] = 'A cada 1 a 4 semanas.';
    const days = (Array.isArray(r.dias) && r.dias.length ? r.dias : [weekday(first)]).map(Number);
    if (days.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) d['repetir.dias'] = 'Dias da semana inválidos.';
    let until = null;
    let count = null;
    if (r.ate) {
      if (!isDate(r.ate) || r.ate < first) d['repetir.ate'] = 'A repetição termina depois da primeira data.';
      else if (daysBetween(first, r.ate) > 366) d['repetir.ate'] = 'Repetição de até 1 ano.';
      else until = r.ate;
    } else if (r.vezes) {
      count = Number(r.vezes);
      if (!Number.isInteger(count) || count < 2 || count > MAX_OCCURRENCES) d['repetir.vezes'] = `De 2 a ${MAX_OCCURRENCES} vezes.`;
    } else d['repetir.ate'] = 'Diga até quando repete (data ou número de vezes).';
    if (Object.keys(d).length) throw invalid(d);
    return { interval, days, until, count };
  }

  const insert = q('INSERT INTO bookings (space_id, date, start_min, end_min, title, person, email, attendees, note, series_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');

  /**
   * Nova reserva. Se não cabe, responde 409 com o motivo e sugestões. Com `repetir`, confere cada data:
   * se alguma não cabe, devolve a lista (409) e o usuário escolhe criar só as livres (`pularConflitos`).
   */
  function create(input) {
    const v = parseBookingFields(input);
    const rule = parseRule(input, v.date);
    const t = clock();
    const needs = Array.isArray(input.recursos) ? input.recursos.map((r) => String(r).toLowerCase()) : [];
    return transaction(db, () => {
      if (!rule) {
        const p = problem(v.space, v.date, v.start, v.end, { t });
        if (p) throw new HttpError(409, 'slot_unavailable', p.message, { motivo: p.code, sugestoes: suggestions(v.space, v.date, v.start, v.end, { attendees: v.attendees, resources: needs }) });
        const id = insert.run(v.space.id, v.date, v.start, v.end, v.title, v.person, v.email, v.attendees, v.note, null, now()).lastInsertRowid;
        return { created: [shapeBooking(rawBooking(id), v.space, t)], skipped: [] };
      }
      const dates = occurrences(v.date, rule);
      const checked = dates.map((date) => ({ date, problem: problem(v.space, date, v.start, v.end, { t }) }));
      const bad = checked.filter((c) => c.problem);
      if (bad.length && !input.pularConflitos) {
        throw new HttpError(409, 'series_conflicts', `${bad.length} de ${dates.length} datas não estão livres.`, {
          ocorrencias: bad.map((c) => ({ date: c.date, motivo: c.problem.code, mensagem: c.problem.message })),
          livres: dates.length - bad.length,
          total: dates.length,
        });
      }
      const good = checked.filter((c) => !c.problem);
      if (!good.length) throw new HttpError(409, 'series_conflicts', 'Nenhuma das datas está livre.', { ocorrencias: [], livres: 0, total: dates.length });
      const seriesId = q('INSERT INTO series (rule, created_at) VALUES (?, ?)').run(JSON.stringify(rule), now()).lastInsertRowid;
      const created = good.map((c) => shapeBooking(rawBooking(insert.run(v.space.id, c.date, v.start, v.end, v.title, v.person, v.email, v.attendees, v.note, seriesId, now()).lastInsertRowid), v.space, t));
      return { created, skipped: bad.map((c) => ({ date: c.date, mensagem: c.problem.message })) };
    });
  }

  /** Mudar uma reserva (arrastar no calendário cai aqui). Título e responsável podem valer para a série inteira. */
  function update(id, input) {
    const cur = rawBooking(id);
    if (cur.status === 'cancelada') throw new HttpError(409, 'conflict', 'Esta reserva foi cancelada.');
    const t = clock();
    const curSpace = rawSpace(cur.space_id);
    if (statusOf(cur, curSpace, t) === 'concluida' || cur.date < t.date) throw new HttpError(409, 'conflict', 'Reservas que já aconteceram não podem ser alteradas.');
    const v = parseBookingFields(input, cur);
    const moved = v.space.id !== cur.space_id || v.date !== cur.date || v.start !== cur.start_min || v.end !== cur.end_min;
    return transaction(db, () => {
      if (moved) {
        const p = problem(v.space, v.date, v.start, v.end, { ignore: [cur.id], t });
        if (p) throw new HttpError(409, 'slot_unavailable', p.message, { motivo: p.code, sugestoes: suggestions(v.space, v.date, v.start, v.end, { attendees: v.attendees, ignore: [cur.id] }) });
      }
      q('UPDATE bookings SET space_id = ?, date = ?, start_min = ?, end_min = ?, title = ?, person = ?, email = ?, attendees = ?, note = ? WHERE id = ?').run(v.space.id, v.date, v.start, v.end, v.title, v.person, v.email, v.attendees, v.note, cur.id);
      if (input.escopo === 'serie' && cur.series_id) {
        q("UPDATE bookings SET title = ?, person = ?, email = ?, note = ? WHERE series_id = ? AND date >= ? AND status = 'confirmada'").run(v.title, v.person, v.email, v.note, cur.series_id, t.date);
      }
      return shapeBooking(rawBooking(cur.id));
    });
  }

  /** Cancelar esta ou esta e as próximas da série. As que já aconteceram ficam no histórico. */
  function cancel(id, { scope = 'esta' } = {}) {
    const b = rawBooking(id);
    const t = clock();
    if (b.status === 'cancelada') return { cancelled: 0 };
    if (b.date < t.date || (b.date === t.date && b.end_min <= t.min)) throw new HttpError(409, 'conflict', 'Esta reserva já aconteceu.');
    if (scope === 'seguintes' && b.series_id) {
      const r = q("UPDATE bookings SET status = 'cancelada' WHERE series_id = ? AND date >= ? AND status = 'confirmada'").run(b.series_id, b.date);
      return { cancelled: Number(r.changes) };
    }
    q("UPDATE bookings SET status = 'cancelada' WHERE id = ?").run(b.id);
    return { cancelled: 1 };
  }

  /** Check-in: de 10 min antes até 15 min depois do início. Sem check-in, o horário é liberado. */
  function checkin(id) {
    const b = rawBooking(id);
    const s = rawSpace(b.space_id);
    const t = clock();
    if (!s.requires_checkin) throw new HttpError(409, 'conflict', 'Este espaço não usa check-in.');
    if (b.status === 'cancelada') throw new HttpError(409, 'conflict', 'Esta reserva foi cancelada.');
    if (b.checked_in_at) return shapeBooking(b, s, t);
    if (b.date !== t.date || t.min < b.start_min - CHECKIN_BEFORE) throw new HttpError(409, 'too_early', `O check-in abre ${CHECKIN_BEFORE} min antes do início (${formatTime(b.start_min - CHECKIN_BEFORE)}).`);
    if (t.min > b.start_min + CHECKIN_AFTER) throw new HttpError(409, 'too_late', 'Passou o tempo do check-in: o horário foi liberado.');
    q('UPDATE bookings SET checked_in_at = ? WHERE id = ?').run(now(), b.id);
    return shapeBooking(rawBooking(b.id), s, t);
  }

  // ------------------------------------------------------------------ bloqueios
  function createBlock(input) {
    const d = {};
    const spaceId = input.espaco ? Number(input.espaco) : null;
    if (spaceId) rawSpace(spaceId);
    if (!isDate(input.data)) d.data = 'Data inválida.';
    const start = parseTime(input.inicio ?? '00:00');
    const end = parseTime(input.fim ?? '24:00');
    if (start === null) d.inicio = 'Horário inválido.';
    if (end === null || (start !== null && end <= start)) d.fim = 'O fim precisa ser depois do início.';
    const reason = text(input.motivo, 80);
    if (!reason) d.motivo = 'Diga o motivo (ex.: manutenção, feriado).';
    if (Object.keys(d).length) throw invalid(d);
    const t = clock();
    const affected = q(`SELECT * FROM bookings WHERE date = ? AND status = 'confirmada' ${spaceId ? 'AND space_id = ?' : ''}`).all(...(spaceId ? [input.data, spaceId] : [input.data])).filter((b) => overlaps(start, end, b.start_min, b.end_min));
    if (affected.length && !input.cancelarReservas) {
      throw new HttpError(409, 'bookings_affected', `${affected.length} reserva(s) neste horário. Confirme para bloquear e cancelar essas reservas.`, { reservas: affected.map((b) => shapeBooking(b, undefined, t)) });
    }
    return transaction(db, () => {
      for (const b of affected) q("UPDATE bookings SET status = 'cancelada' WHERE id = ?").run(b.id);
      const id = q('INSERT INTO blocks (space_id, date, start_min, end_min, reason) VALUES (?, ?, ?, ?, ?)').run(spaceId, input.data, start, end, reason).lastInsertRowid;
      return { id: Number(id), spaceId, date: input.data, start: formatTime(start), end: formatTime(end), reason, cancelled: affected.length };
    });
  }
  const removeBlock = (id) => (q('DELETE FROM blocks WHERE id = ?').run(Number(id)), { ok: true });

  // ------------------------------------------------------------------ agenda, busca e ocupação
  function agenda({ from, days = 7, space } = {}) {
    const t = clock();
    const start = isDate(from) ? from : weekStart(t.date);
    const n = Math.min(14, Math.max(1, Number(days) || 7));
    const end = addDays(start, n - 1);
    const spaces = space ? [rawSpace(space)] : q('SELECT * FROM spaces WHERE active = 1 ORDER BY position, id').all();
    const ids = spaces.map((s) => s.id);
    const byId = new Map(spaces.map((s) => [s.id, s]));
    const bookings = ids.length ? q(`SELECT * FROM bookings WHERE space_id IN (${ids.join(',')}) AND date BETWEEN ? AND ? AND status = 'confirmada' ORDER BY date, start_min`).all(start, end).map((b) => shapeBooking(b, byId.get(b.space_id), t)) : [];
    const blocks = q(`SELECT * FROM blocks WHERE date BETWEEN ? AND ? ${ids.length ? `AND (space_id IS NULL OR space_id IN (${ids.join(',')}))` : ''}`).all(start, end).map((b) => ({ id: b.id, spaceId: b.space_id, date: b.date, start: formatTime(b.start_min), end: formatTime(b.end_min), reason: b.reason }));
    return { from: start, to: end, now: { date: t.date, time: formatTime(t.min) }, spaces: spaces.map(shapeSpace), bookings, blocks };
  }

  /** "Preciso de um lugar para 8 pessoas, com projetor, 1 h, amanhã à tarde." */
  function search(input) {
    const d = {};
    const from = input.data ?? clock().date;
    if (!isDate(from)) d.data = 'Data inválida.';
    const days = Math.min(7, Math.max(1, Number(input.dias) || 1));
    const duration = Number(input.duracao ?? 60);
    if (!Number.isInteger(duration) || duration < 15 || duration > 24 * 60) d.duracao = 'Duração de 15 min a 24 h.';
    const attendees = Number(input.pessoas ?? 1);
    if (!Number.isInteger(attendees) || attendees < 1) d.pessoas = 'Informe quantas pessoas.';
    const after = input.depois ? parseTime(input.depois) : 0;
    const before = input.antes ? parseTime(input.antes) : 24 * 60;
    if (after === null) d.depois = 'Horário inválido.';
    if (before === null || (after !== null && before <= after)) d.antes = 'Precisa ser depois do “a partir de”.';
    const needs = (Array.isArray(input.recursos) ? input.recursos : String(input.recursos ?? '').split(',')).map((r) => text(r, 30).toLowerCase()).filter(Boolean);
    if (Object.keys(d).length) throw invalid(d);
    const t = clock();
    const out = [];
    for (const s of q('SELECT * FROM spaces WHERE active = 1 ORDER BY capacity, id').all()) {
      if (s.capacity < attendees || !needs.every((r) => JSON.parse(s.resources).includes(r)) || duration < s.min_minutes || duration > s.max_minutes || duration % s.step) continue;
      const slots = [];
      for (let i = 0; i < days; i++) {
        const date = addDays(from, i);
        for (const st of freeStarts(s, date, duration, { t })) if (st >= after && st + duration <= before && (date > t.date || st >= t.min)) slots.push({ date, start: formatTime(st), end: formatTime(st + duration) });
      }
      if (slots.length) out.push({ space: shapeSpace(s), slots: slots.slice(0, 24), total: slots.length, spare: s.capacity - attendees });
    }
    return { duration, attendees, resources: needs, results: out };
  }

  /** Ocupação da semana: horas reservadas ÷ horas abertas, e quantas reservas ninguém usou. */
  function occupancy(from) {
    const t = clock();
    const start = isDate(from) ? weekStart(from) : weekStart(t.date);
    const end = addDays(start, 6);
    const rows = q('SELECT * FROM spaces WHERE active = 1 ORDER BY position, id').all().map((s) => {
      let open = 0;
      for (let i = 0; i < 7; i++) {
        const h = hoursOf(s, addDays(start, i));
        if (h) open += h[1] - h[0];
      }
      const bs = q("SELECT * FROM bookings WHERE space_id = ? AND date BETWEEN ? AND ? AND status = 'confirmada'").all(s.id, start, end);
      const used = bs.filter((b) => blocking(b, s, t));
      const booked = used.reduce((a, b) => a + b.end_min - b.start_min, 0);
      const noShows = bs.filter((b) => missedCheckin(b, s, t)).length;
      return { spaceId: s.id, name: s.name, openMinutes: open, bookedMinutes: booked, rate: open ? booked / open : 0, bookings: used.length, noShows };
    });
    // por hora do dia, somando os espaços: onde está o aperto
    const byHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, booked: 0, open: 0 }));
    for (const s of q('SELECT * FROM spaces WHERE active = 1').all()) {
      for (let i = 0; i < 7; i++) {
        const date = addDays(start, i);
        const h = hoursOf(s, date);
        if (!h) continue;
        for (let m = h[0]; m < h[1]; m += 60) byHour[Math.floor(m / 60)].open += Math.min(60, h[1] - m);
        for (const b of q("SELECT * FROM bookings WHERE space_id = ? AND date = ? AND status = 'confirmada'").all(s.id, date)) {
          if (!blocking(b, s, t)) continue;
          for (let m = b.start_min; m < b.end_min; m += 15) byHour[Math.floor(m / 60)].booked += Math.min(15, b.end_min - m);
        }
      }
    }
    return { from: start, to: end, spaces: rows, byHour: byHour.filter((x) => x.open > 0).map((x) => ({ ...x, rate: x.booked / x.open })) };
  }

  // ------------------------------------------------------------------ agenda .ics
  /** Diferença do fuso em ms para um instante (ex.: −3 h em São Paulo). */
  function offsetAt(ms) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(ms).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms;
  }
  const toUtc = (date, min) => {
    const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), Math.floor(min / 60), min % 60);
    return guess - offsetAt(guess - offsetAt(guess));
  };
  const icsTime = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  /** Linhas de até 75 octetos (RFC 5545), sem quebrar um caractere UTF-8 no meio. */
  function fold(line) {
    const out = [];
    let cur = '';
    let size = 0;
    for (const ch of line) {
      const n = Buffer.byteLength(ch);
      if (size + n > (out.length ? 74 : 75)) {
        out.push(cur);
        cur = '';
        size = 0;
      }
      cur += ch;
      size += n;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  function ics(bookings, name) {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//reserva-de-espacos//PT-BR', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(name)}`];
    for (const b of bookings) {
      lines.push('BEGIN:VEVENT', `UID:reserva-${b.id}@reserva-de-espacos`, `DTSTAMP:${icsTime(b.created_at)}`, `DTSTART:${icsTime(toUtc(b.date, b.start_min))}`, `DTEND:${icsTime(toUtc(b.date, b.end_min))}`, `SUMMARY:${esc(b.title)}`, `LOCATION:${esc(b.space_name)}`, `DESCRIPTION:${esc(`Responsável: ${b.person}${b.note ? `\n${b.note}` : ''}`)}`, `STATUS:${b.status === 'cancelada' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
  }
  function bookingIcs(id) {
    const b = q('SELECT b.*, s.name AS space_name FROM bookings b JOIN spaces s ON s.id = b.space_id WHERE b.id = ?').get(Number(id));
    if (!b) throw notFound('Reserva');
    return ics([b], b.title);
  }
  /** Agenda do espaço para assinar no calendário do celular: link com token próprio, próximos 90 dias. */
  function feed(token) {
    const s = q('SELECT * FROM spaces WHERE feed_token = ?').get(String(token ?? ''));
    if (!s) throw notFound('Agenda');
    const t = clock();
    const rows = q("SELECT b.*, s.name AS space_name FROM bookings b JOIN spaces s ON s.id = b.space_id WHERE b.space_id = ? AND b.date BETWEEN ? AND ? AND b.status = 'confirmada' ORDER BY b.date, b.start_min").all(s.id, addDays(t.date, -7), addDays(t.date, 90));
    return ics(rows, s.name);
  }

  return {
    db,
    clock,
    listSpaces,
    getSpace: (id) => shapeSpace(rawSpace(id)),
    createSpace,
    updateSpace,
    removeSpace,
    getBooking: (id) => shapeBooking(rawBooking(id)),
    create,
    update,
    cancel,
    checkin,
    suggestions: (spaceId, date, start, end, opts) => suggestions(rawSpace(spaceId), date, parseTime(start), parseTime(end), opts),
    occurrences,
    createBlock,
    removeBlock,
    agenda,
    search,
    occupancy,
    bookingIcs,
    feed,
    close: () => db.close(),
  };
}

