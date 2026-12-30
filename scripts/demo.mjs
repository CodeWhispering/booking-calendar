/**
 * Demonstração: banco em memória com espaços e reservas INVENTADOS para esta semana e a próxima,
 * criados pelas mesmas funções da API (conflitos, intervalos e check-in são os reais).
 * A tela mostra uma faixa avisando que são dados de demonstração.
 *
 *   npm run build && npm run demo            # http://127.0.0.1:3064
 *   node scripts/demo.mjs --porta 4000 --vazio
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.emitWarning = () => {};
const { createBooking } = await import('../server/booking.js');
const { createBookingServer } = await import('../server/app.js');
const { addDays, nowIn, weekStart } = await import('../server/calendar.js');

const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--porta') + 1]) || 3064;
const empty = args.includes('--vazio');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// o relógio volta para a segunda-feira para criar a semana inteira (e fazer os check-ins na hora certa)
let fake = null;
const b = createBooking(':memory:', { now: () => fake ?? Date.now() });
const at = (date, hm) => Date.parse(`${date}T${hm}:00-03:00`);

if (!empty) {
  const today = nowIn('America/Sao_Paulo').date;
  const mon = weekStart(today);
  const wk = ['', '08:00-21:00', '08:00-21:00', '08:00-21:00', '08:00-21:00', '08:00-21:00', ''];
  const azul = b.createSpace({ nome: 'Sala Azul', tipo: 'sala', capacidade: 6, recursos: ['tv', 'quadro branco'], horarios: wk, passo: 30, intervalo: 0 }).id;
  const grande = b.createSpace({ nome: 'Sala Grande', tipo: 'sala', capacidade: 16, recursos: ['projetor', 'tv', 'videoconferência', 'quadro branco'], horarios: wk, passo: 30, intervalo: 10, exigeCheckin: true }).id;
  const auditorio = b.createSpace({ nome: 'Auditório', tipo: 'auditorio', capacidade: 80, recursos: ['projetor', 'som', 'microfone'], horarios: ['', '08:00-22:00', '08:00-22:00', '08:00-22:00', '08:00-22:00', '08:00-22:00', '09:00-13:00'], passo: 60, minimo: 60, maximo: 480, intervalo: 30 }).id;
  const estudio = b.createSpace({ nome: 'Estúdio de gravação', tipo: 'estudio', capacidade: 3, recursos: ['microfone', 'isolamento acústico'], horarios: wk, passo: 30, minimo: 60, intervalo: 30, exigeCheckin: true }).id;
  const quadra = b.createSpace({ nome: 'Quadra de tênis', tipo: 'quadra', capacidade: 4, recursos: ['iluminação'], horarios: Array(7).fill('07:00-22:00'), passo: 60, minimo: 60, maximo: 120 }).id;

  fake = at(mon, '06:00');
  const add = (espaco, day, inicio, fim, titulo, responsavel, pessoas = 2, extra = {}) => {
    try {
      return b.create({ espaco, data: addDays(mon, day), inicio, fim, titulo, responsavel, pessoas, ...extra }).created;
    } catch {
      return [];
    }
  };
  add(azul, 0, '09:00', '09:30', 'Daily do time de produto', 'Marina', 6, { repetir: { dias: [1, 2, 3, 4, 5], vezes: 10 } });
  add(grande, 0, '10:00', '11:30', 'Planejamento da semana', 'Rafael', 12, { repetir: { dias: [1], vezes: 4 } });
  add(quadra, 1, '19:00', '20:00', 'Aula de tênis', 'Clube', 4, { repetir: { dias: [2, 4], vezes: 6 } });
  add(quadra, 5, '08:00', '10:00', 'Jogo de duplas', 'Paulo', 4);
  add(quadra, 6, '09:00', '10:00', 'Treino livre', 'Bianca', 2);
  add(auditorio, 3, '14:00', '17:00', 'Treinamento de integração', 'RH', 45);
  add(auditorio, 8, '09:00', '12:00', 'Encontro de fornecedores', 'Compras', 60);
  add(estudio, 1, '14:00', '16:00', 'Gravação do podcast', 'Lia', 3);
  add(estudio, 3, '10:00', '11:30', 'Locução do vídeo institucional', 'Tiago', 2);
  add(estudio, 7, '15:00', '17:00', 'Gravação do podcast', 'Lia', 3);
  add(grande, 1, '14:00', '15:00', 'Entrevista com candidato', 'Joana', 3);
  add(grande, 2, '15:00', '17:00', 'Revisão do orçamento', 'Diretoria', 8);
  add(grande, 3, '09:00', '10:00', 'Apresentação para cliente', 'Rafael', 10);
  add(grande, 4, '16:00', '17:00', 'Retrospectiva', 'Marina', 9);
  add(azul, 1, '11:00', '12:00', 'Conversa 1:1', 'Marina', 2);
  add(azul, 2, '13:30', '15:00', 'Desenho da nova tela', 'Caio', 4);
  add(azul, 3, '16:00', '17:30', 'Atendimento a fornecedor', 'Compras', 3);
  add(azul, 4, '10:00', '11:00', 'Conversa 1:1', 'Rafael', 2);
  add(grande, 8, '10:00', '12:00', 'Workshop de segurança', 'TI', 14);
  add(azul, 9, '14:00', '15:30', 'Entrevista técnica', 'Joana', 3);
  b.createBlock({ espaco: auditorio, data: addDays(mon, 4), inicio: '08:00', fim: '12:00', motivo: 'Manutenção do ar-condicionado' });

  // check-ins do que já passou: alguns não apareceram e o horário foi liberado
  const real = Date.now();
  const past = b.db.prepare('SELECT b.id, b.date, b.start_min, s.requires_checkin FROM bookings b JOIN spaces s ON s.id = b.space_id WHERE s.requires_checkin = 1').all();
  past.forEach((r, i) => {
    const t = at(r.date, `${String(Math.floor(r.start_min / 60)).padStart(2, '0')}:${String(r.start_min % 60).padStart(2, '0')}`);
    if (t + 5 * 60_000 > real || i % 4 === 3) return; // um em cada quatro: ninguém apareceu
    fake = t + 5 * 60_000;
    b.checkin(r.id);
  });
  fake = null;
}

const dist = resolve(root, 'dist');
const server = createBookingServer({ booking: b, demo: !empty, staticDir: existsSync(dist) ? dist : null });
server.listen(port, '127.0.0.1', () => {
  console.log(`Demonstração em http://127.0.0.1:${port}${empty ? ' (vazia)' : ' (dados inventados)'}`);
  process.send?.({ ready: true, port });
});
const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
