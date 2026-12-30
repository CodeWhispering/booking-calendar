/**
 * Inicia o app. Variáveis em .env (veja .env.example e o README).
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const emitWarning = process.emitWarning;
process.emitWarning = (w, ...a) => (String(w).includes('SQLite') ? undefined : emitWarning.call(process, w, ...a));
const { loadEnvFile } = await import('./http.js');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
await loadEnvFile(resolve(root, '.env'));
const { createBooking } = await import('./booking.js');
const { createBookingServer } = await import('./app.js');

const env = process.env;
const fail = (m) => {
  console.error(m);
  process.exit(1);
};
const port = Number(env.PORT || 3064);
const host = env.HOST || '127.0.0.1';
const apiKey = (env.API_KEY ?? '').trim();
if (apiKey && apiKey.length < 16) fail('API_KEY precisa ter pelo menos 16 caracteres.');
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !apiKey) fail('HOST não é local: defina API_KEY (16+ caracteres). A agenda ficaria aberta a qualquer um.');
const booking = createBooking(resolve(root, env.DATABASE_FILE || 'data/reservas.db'), { timeZone: env.FUSO || 'America/Sao_Paulo' });
const dist = resolve(root, 'dist');
const server = createBookingServer({ booking, apiKey, trustProxy: env.TRUST_PROXY === 'true', staticDir: env.SERVE_STATIC === 'false' ? null : existsSync(dist) ? dist : null });
server.listen(port, host, () => {
  console.log(`Reservas em http://${host}:${port}`);
  process.send?.({ ready: true, port });
});
const stop = () => server.close(() => (booking.close(), process.exit(0)));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
