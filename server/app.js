/**
 * API da reserva de espaços. A agenda .ics de cada espaço tem link próprio (token) e não pede a chave,
 * para o calendário do celular conseguir assinar.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpError, createHttpServer, createRouter, readJson, sendJson, sendText } from './http.js';

const digest = (s) => createHash('sha256').update(String(s)).digest();

export function createBookingServer({ booking, apiKey = '', staticDir = null, trustProxy = false, demo = false, rateLimit = { limit: 600, windowMs: 60_000 } }) {
  const expected = apiKey ? digest(apiKey) : null;
  const guard = (handler) => async (ctx) => {
    if (expected) {
      const given = ctx.req.headers['x-api-key'];
      if (!given) throw new HttpError(401, 'missing_key', 'Informe a chave de acesso.');
      if (!timingSafeEqual(digest(given), expected)) throw new HttpError(401, 'invalid_key', 'Chave de acesso inválida.');
    }
    return handler(ctx);
  };
  const json = (status, fn) => guard(async (ctx) => sendJson(ctx.res, status, await fn(ctx)));
  const body = (fn) => async (ctx) => fn(ctx, await readJson(ctx.req));
  const calendar = (res, name, text) => sendText(res, 200, text, 'text/calendar; charset=utf-8', { 'Content-Disposition': `attachment; filename="${name}.ics"`, 'Cache-Control': 'no-store' });

  const router = createRouter()
    .get('/api/config', json(200, () => ({ demo, now: booking.clock(), keyRequired: Boolean(expected) })))
    .get('/api/espacos', json(200, ({ query }) => booking.listSpaces({ all: query.get('todos') === '1' })))
    .post('/api/espacos', json(201, body((_, b) => booking.createSpace(b))))
    .get('/api/espacos/:id', json(200, ({ params }) => booking.getSpace(params.id)))
    .patch('/api/espacos/:id', json(200, body(({ params }, b) => booking.updateSpace(params.id, b))))
    .delete('/api/espacos/:id', json(200, ({ params }) => booking.removeSpace(params.id)))
    .get('/api/agenda', json(200, ({ query }) => booking.agenda({ from: query.get('inicio') ?? undefined, days: query.get('dias') ?? 7, space: query.get('espaco') || undefined })))
    .get('/api/ocupacao', json(200, ({ query }) => booking.occupancy(query.get('semana') ?? undefined)))
    .post('/api/busca', json(200, body((_, b) => booking.search(b))))
    .post('/api/reservas', json(201, body((_, b) => booking.create(b))))
    .get('/api/reservas/:id', json(200, ({ params }) => booking.getBooking(params.id)))
    .patch('/api/reservas/:id', json(200, body(({ params }, b) => booking.update(params.id, b))))
    .post('/api/reservas/:id/cancelar', json(200, body(({ params }, b) => booking.cancel(params.id, { scope: b.escopo }))))
    .post('/api/reservas/:id/checkin', json(200, ({ params }) => booking.checkin(params.id)))
    .get('/api/reservas/:id/agenda.ics', guard(({ params, res }) => calendar(res, `reserva-${params.id}`, booking.bookingIcs(params.id))))
    .post('/api/bloqueios', json(201, body((_, b) => booking.createBlock(b))))
    .delete('/api/bloqueios/:id', json(200, ({ params }) => booking.removeBlock(params.id)));

  // /agenda/<token>.ics: assinatura no calendário do celular (o token é o segredo)
  const fallback = async (req, res, url) => {
    const m = /^\/agenda\/([\w-]{16,64})\.ics$/.exec(url.pathname);
    if (!m || req.method !== 'GET') return false;
    try {
      calendar(res, 'agenda', booking.feed(m[1]));
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      sendText(res, 404, 'Agenda não encontrada', 'text/plain; charset=utf-8');
    }
    return true;
  };
  return createHttpServer({ router, staticDir, rateLimit, trustProxy, fallback });
}
