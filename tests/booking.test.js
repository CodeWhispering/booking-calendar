import { beforeEach, describe, expect, it } from 'vitest';
import { createBooking } from '../server/booking.js';
import { nowIn } from '../server/calendar.js';

process.emitWarning = () => {};
let clock;
let b;
// quinta-feira, 17/12/2026, 10:00 em São Paulo
const at = (date, hm) => (clock = Date.parse(`${date}T${hm}:00-03:00`));
const fail = (fn) => {
  try {
    fn();
  } catch (e) {
    return { status: e.status, details: e.details ?? {}, message: e.message };
  }
  throw new Error('deveria ter falhado');
};
const WEEK = ['', '08:00-20:00', '08:00-20:00', '08:00-20:00', '08:00-20:00', '08:00-20:00', '09:00-13:00'];
let sala, grande, quadra;
const book = (over = {}) => b.create({ espaco: sala, data: '2026-12-18', inicio: '09:00', fim: '10:00', titulo: 'Reunião', responsavel: 'Ana', pessoas: 3, ...over });

beforeEach(() => {
  at('2026-12-17', '10:00');
  b = createBooking(':memory:', { now: () => clock });
  sala = b.createSpace({ nome: 'Sala Azul', tipo: 'sala', capacidade: 6, recursos: 'TV, quadro', horarios: WEEK, passo: 30, intervalo: 15 }).id;
  grande = b.createSpace({ nome: 'Sala Grande', tipo: 'sala', capacidade: 20, recursos: ['projetor', 'tv'], horarios: WEEK, exigeCheckin: true }).id;
  quadra = b.createSpace({ nome: 'Quadra', tipo: 'quadra', capacidade: 4, horarios: Array(7).fill('07:00-22:00'), passo: 60, minimo: 60, maximo: 120 }).id;
});

describe('espaços', () => {
  it('valida horário, passo e limites; recursos ficam em minúsculas sem repetir', () => {
    expect(b.getSpace(sala).resources).toEqual(['tv', 'quadro']);
    const e = fail(() => b.createSpace({ nome: '', tipo: 'nave', capacidade: 0, horarios: ['', '9h-18h', '08:15-12:00', '', '', '', ''], passo: 30 }));
    expect(Object.keys(e.details).sort()).toEqual(['capacidade', 'horarios.1', 'horarios.2', 'nome', 'tipo']);
    expect(fail(() => b.createSpace({ nome: 'X', tipo: 'sala', capacidade: 2, horarios: Array(7).fill('') })).details).toHaveProperty('horarios');
    expect(fail(() => b.createSpace({ nome: 'X', tipo: 'sala', capacidade: 2, horarios: WEEK, passo: 30, minimo: 45 })).details).toHaveProperty('minimo');
  });

  it('não exclui espaço com reservas (desativa)', () => {
    book();
    expect(fail(() => b.removeSpace(sala)).status).toBe(409);
    b.updateSpace(sala, { ativo: false });
    expect(b.listSpaces().map((s) => s.id)).not.toContain(sala);
    expect(fail(() => book({ inicio: '15:00', fim: '16:00' })).message).toMatch(/desativado/);
  });
});

describe('regras do horário', () => {
  it('funcionamento, passo, duração, passado, antecedência e capacidade', () => {
    expect(fail(() => book({ data: '2026-12-20' })).message).toMatch(/não abre no domingo/);
    expect(fail(() => book({ data: '2026-12-19', inicio: '12:00', fim: '14:00' })).message).toMatch(/09:00 às 13:00/);
    expect(fail(() => book({ inicio: '09:10', fim: '10:00' })).message).toMatch(/múltiplos de 30/);
    expect(fail(() => b.create({ espaco: quadra, data: '2026-12-18', inicio: '08:00', fim: '11:00', titulo: 'Jogo', responsavel: 'Rui' })).message).toMatch(/60 min a 2 h/);
    expect(fail(() => book({ data: '2026-12-17', inicio: '08:00', fim: '09:00' })).message).toMatch(/já passou/);
    expect(book({ data: '2026-12-17', inicio: '09:30', fim: '10:30' }).created).toHaveLength(1); // começou há pouco: ainda vale
    expect(fail(() => book({ data: '2027-06-01' })).message).toMatch(/120 dias/);
    expect(fail(() => book({ pessoas: 7 })).details.pessoas).toMatch(/até 6/);
    expect(fail(() => book({ titulo: '', responsavel: '', inicio: '10:00', fim: '09:00' })).details).toMatchObject({ titulo: expect.any(String), responsavel: expect.any(String), fim: expect.any(String) });
  });

  it('conflito respeita o intervalo de limpeza e sugere alternativas', () => {
    book();
    const e = fail(() => book({ inicio: '10:00', fim: '11:00', titulo: 'Outra' }));
    expect(e.status).toBe(409);
    expect(e.message).toMatch(/15 min de intervalo depois de “Reunião”/);
    expect(e.details.sugestoes.sameDay.map((s) => s.start)).toEqual(['10:30', '11:00', '11:30', '12:00']);
    expect(e.details.sugestoes.otherSpaces).toEqual([expect.objectContaining({ spaceName: 'Sala Grande', start: '10:00' })]);
    expect(e.details.sugestoes.sameTimeOtherDays[0]).toMatchObject({ date: '2026-12-19', start: '10:00' });
    expect(book({ inicio: '10:30', fim: '11:30' }).created).toHaveLength(1);
  });

  it('outro espaço só é sugerido se couber as pessoas e tiver os recursos pedidos', () => {
    b.create({ espaco: grande, data: '2026-12-18', inicio: '14:00', fim: '15:00', titulo: 'Cliente', responsavel: 'Rui', pessoas: 12 });
    const e = fail(() => b.create({ espaco: grande, data: '2026-12-18', inicio: '14:00', fim: '15:00', titulo: 'Outra', responsavel: 'Rui', pessoas: 10, recursos: ['projetor'] }));
    expect(e.details.sugestoes.otherSpaces).toEqual([]); // a Sala Azul tem 6 lugares e não tem projetor
  });

  it('bloqueio tira o horário e avisa quem seria cancelado', () => {
    book();
    const e = fail(() => b.createBlock({ espaco: sala, data: '2026-12-18', inicio: '08:00', fim: '12:00', motivo: 'Pintura' }));
    expect(e.status).toBe(409);
    expect(e.details.reservas).toHaveLength(1);
    expect(b.createBlock({ espaco: sala, data: '2026-12-18', inicio: '08:00', fim: '12:00', motivo: 'Pintura', cancelarReservas: true }).cancelled).toBe(1);
    expect(fail(() => book({ inicio: '11:00', fim: '12:00' })).message).toMatch(/Pintura/);
    // bloqueio sem espaço vale para todos
    b.createBlock({ data: '2026-12-21', motivo: 'Feriado interno' });
    expect(fail(() => b.create({ espaco: quadra, data: '2026-12-21', inicio: '10:00', fim: '11:00', titulo: 'Jogo', responsavel: 'Rui' })).message).toMatch(/Feriado interno/);
  });
});

describe('repetição semanal', () => {
  it('a cada N semanas, nos dias escolhidos, até a data ou N vezes', () => {
    expect(b.occurrences('2026-12-17', { interval: 2, days: [4], count: 3 })).toEqual(['2026-12-17', '2026-12-31', '2027-01-14']);
    expect(b.occurrences('2026-12-17', { interval: 1, days: [1, 4], until: '2026-12-29' })).toEqual(['2026-12-17', '2026-12-21', '2026-12-24', '2026-12-28']);
  });

  it('com datas ocupadas, lista os conflitos; com pularConflitos, cria só as livres', () => {
    book({ data: '2026-12-28', inicio: '14:00', fim: '15:00', titulo: 'Já marcada' });
    const input = { data: '2026-12-21', inicio: '14:00', fim: '15:00', titulo: 'Semanal', repetir: { dias: [1], vezes: 3 } };
    const e = fail(() => book(input));
    expect(e).toMatchObject({ status: 409, details: { livres: 2, total: 3, ocorrencias: [expect.objectContaining({ date: '2026-12-28' })] } });
    const r = book({ ...input, pularConflitos: true });
    expect(r.created.map((x) => x.date)).toEqual(['2026-12-21', '2027-01-04']);
    expect(r.skipped).toEqual([expect.objectContaining({ date: '2026-12-28' })]);
    expect(new Set(r.created.map((x) => x.seriesId)).size).toBe(1);
  });

  it('cancelar esta e as próximas; título vale para a série', () => {
    const r = book({ data: '2026-12-21', inicio: '14:00', fim: '15:00', titulo: 'Semanal', repetir: { dias: [1, 3], vezes: 4 } });
    b.update(r.created[0].id, { titulo: 'Semanal do time', escopo: 'serie' });
    expect(b.getBooking(r.created[3].id).title).toBe('Semanal do time');
    expect(b.cancel(r.created[1].id, { scope: 'seguintes' })).toEqual({ cancelled: 3 });
    expect(b.getBooking(r.created[0].id).status).toBe('confirmada');
    expect(fail(() => book({ data: '2026-12-21', repetir: { dias: [1] } })).details).toHaveProperty(['repetir.ate']);
  });
});

describe('mover e check-in', () => {
  it('mover (arrastar) confere o novo horário ignorando a própria reserva', () => {
    const a = book().created[0];
    book({ inicio: '13:00', fim: '14:00', titulo: 'Tarde' });
    expect(b.update(a.id, { inicio: '09:30', fim: '10:30' }).start).toBe('09:30'); // sobrepõe a si mesma: tudo bem
    const e = fail(() => b.update(a.id, { inicio: '12:30', fim: '13:30' }));
    expect(e.status).toBe(409);
    expect(b.update(a.id, { espaco: grande, inicio: '13:00', fim: '14:00' }).spaceName).toBe('Sala Grande');
  });

  it('sem check-in em 15 min, o horário é liberado para outra pessoa', () => {
    const r = b.create({ espaco: grande, data: '2026-12-17', inicio: '11:00', fim: '12:00', titulo: 'Cliente', responsavel: 'Rui' }).created[0];
    expect(fail(() => b.checkin(r.id)).message).toMatch(/abre 10 min antes/);
    at('2026-12-17', '10:52');
    expect(b.getBooking(r.id).status).toBe('aguardando check-in');
    at('2026-12-17', '11:16');
    expect(b.getBooking(r.id).status).toBe('liberada');
    expect(fail(() => b.checkin(r.id)).message).toMatch(/liberado/);
    expect(b.occupancy('2026-12-17').spaces.find((s) => s.spaceId === grande).noShows).toBe(1);
    expect(b.create({ espaco: grande, data: '2026-12-17', inicio: '11:00', fim: '12:00', titulo: 'Quem chegou', responsavel: 'Bia' }).created).toHaveLength(1);
  });

  it('com check-in a reserva fica em uso e depois concluída', () => {
    const r = b.create({ espaco: grande, data: '2026-12-17', inicio: '11:00', fim: '12:00', titulo: 'Cliente', responsavel: 'Rui' }).created[0];
    at('2026-12-17', '11:05');
    expect(b.checkin(r.id).status).toBe('em uso');
    at('2026-12-17', '12:00');
    expect(b.getBooking(r.id).status).toBe('concluida');
    expect(fail(() => b.update(r.id, { titulo: 'x' })).status).toBe(409);
  });
});

describe('busca, ocupação e .ics', () => {
  it('busca filtra por pessoas, recursos, duração e faixa de horário', () => {
    book({ inicio: '14:00', fim: '16:00' });
    const r = b.search({ data: '2026-12-18', duracao: 60, pessoas: 5, recursos: 'tv', depois: '13:00', antes: '17:00' });
    // na Sala Azul, 13:00–14:00 encostaria sem os 15 min de limpeza e 16:00 começaria cedo demais
    expect(r.results.map((x) => x.space.name)).toEqual(['Sala Grande']);
    expect(r.results[0].slots.map((s) => s.start)).toEqual(['13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00']);
    const later = b.search({ data: '2026-12-18', duracao: 60, pessoas: 5, recursos: 'tv', depois: '13:00', antes: '18:00' });
    expect(later.results[0].slots.map((s) => s.start)).toEqual(['16:30', '17:00']);
    expect(b.search({ data: '2026-12-18', pessoas: 10, recursos: ['projetor'] }).results.map((x) => x.space.name)).toEqual(['Sala Grande']);
  });

  it('agenda .ics em UTC, com texto escapado e linhas dobradas', () => {
    const r = book({ titulo: 'Revisão; orçamento, Q1', observacao: 'Trazer\nnotebook' }).created[0];
    const ics = b.bookingIcs(r.id);
    expect(ics).toContain('DTSTART:20261218T120000Z');
    expect(ics).toContain('SUMMARY:Revisão\\; orçamento\\, Q1');
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    const token = b.getSpace(sala).feedToken;
    expect(b.feed(token)).toContain('UID:reserva-');
    expect(fail(() => b.feed('nao-existe')).status).toBe(404);
  });

  it('agora no fuso do local', () => {
    expect(nowIn('America/Sao_Paulo', Date.UTC(2026, 11, 18, 2, 30))).toEqual({ date: '2026-12-17', min: 23 * 60 + 30 });
  });
});
