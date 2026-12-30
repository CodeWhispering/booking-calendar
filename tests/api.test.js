import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBookingServer } from '../server/app.js';
import { createBooking } from '../server/booking.js';

process.emitWarning = () => {};
const KEY = 'chave-de-teste-' + 'z'.repeat(12);
let server, base, booking;
const call = (path, { method = 'GET', body, key = KEY } = {}) =>
  fetch(base + '/api' + path, { method, headers: { ...(key ? { 'X-Api-Key': key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }));

beforeAll(async () => {
  booking = createBooking(':memory:', { now: () => Date.parse('2026-12-17T10:00:00-03:00') });
  server = createBookingServer({ booking, apiKey: KEY, rateLimit: { limit: 10_000, windowMs: 60_000 } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

describe('API', () => {
  let space;
  it('chave de acesso e validação por campo', async () => {
    expect((await call('/espacos', { key: '' })).status).toBe(401);
    expect((await call('/config')).data).toMatchObject({ demo: false, now: { date: '2026-12-17', min: 600 }, keyRequired: true });
    const bad = await call('/espacos', { method: 'POST', body: { nome: 'Sala' } });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.data.error.details).sort()).toEqual(['capacidade', 'horarios', 'tipo']);
    space = (await call('/espacos', { method: 'POST', body: { nome: 'Sala', tipo: 'sala', capacidade: 8, horarios: ['', '08:00-18:00', '08:00-18:00', '08:00-18:00', '08:00-18:00', '08:00-18:00', ''] } })).data;
    expect(space.hours[1]).toEqual({ open: '08:00', close: '18:00' });
  });

  it('409 traz o motivo e as sugestões; a agenda da semana traz reservas e horários', async () => {
    const body = { espaco: space.id, data: '2026-12-18', inicio: '09:00', fim: '10:00', titulo: 'Daily', responsavel: 'Ana' };
    expect((await call('/reservas', { method: 'POST', body })).status).toBe(201);
    const again = await call('/reservas', { method: 'POST', body });
    expect(again.status).toBe(409);
    expect(again.data.error).toMatchObject({ code: 'slot_unavailable', details: { motivo: 'conflito', sugestoes: { sameDay: expect.any(Array) } } });
    const ag = (await call(`/agenda?inicio=2026-12-14&dias=7&espaco=${space.id}`)).data;
    expect(ag).toMatchObject({ from: '2026-12-14', to: '2026-12-20', now: { date: '2026-12-17', time: '10:00' } });
    expect(ag.bookings.map((x) => x.title)).toEqual(['Daily']);
  });

  it('mover, cancelar e .ics (a assinatura usa o token, sem a chave)', async () => {
    const id = (await call(`/agenda?inicio=2026-12-18&dias=1`)).data.bookings[0].id;
    expect((await call(`/reservas/${id}`, { method: 'PATCH', body: { inicio: '11:00', fim: '12:00' } })).data.start).toBe('11:00');
    const ics = await fetch(`${base}/api/reservas/${id}/agenda.ics`, { headers: { 'X-Api-Key': KEY } });
    expect(ics.headers.get('content-type')).toContain('text/calendar');
    expect(await ics.text()).toContain('DTSTART:20261218T140000Z');
    const feed = await fetch(`${base}/agenda/${space.feedToken}.ics`);
    expect(feed.status).toBe(200);
    expect(await feed.text()).toContain('SUMMARY:Daily');
    expect((await fetch(`${base}/agenda/${'x'.repeat(24)}.ics`)).status).toBe(404);
    expect((await call(`/reservas/${id}/cancelar`, { method: 'POST', body: {} })).data).toEqual({ cancelled: 1 });
    expect((await call(`/agenda?inicio=2026-12-18&dias=1`)).data.bookings).toHaveLength(0);
  });

  it('busca e ocupação', async () => {
    const r = (await call('/busca', { method: 'POST', body: { data: '2026-12-18', duracao: 120, pessoas: 4, depois: '16:00' } })).data;
    expect(r.results[0].slots.map((s) => s.start)).toEqual(['16:00']);
    expect((await call('/busca', { method: 'POST', body: { duracao: 5 } })).status).toBe(422);
    const o = (await call('/ocupacao?semana=2026-12-17')).data;
    expect(o.spaces[0]).toMatchObject({ name: 'Sala', openMinutes: 5 * 600 });
  });
});
