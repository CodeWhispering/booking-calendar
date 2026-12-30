// Servidor para os testes de interface: banco em memória, um espaço aberto todos os dias e chave de acesso.
process.emitWarning = () => {};
const { createBooking } = await import('../../server/booking.js');
const { createBookingServer } = await import('../../server/app.js');

const booking = createBooking(':memory:');
const all = Array(7).fill('07:00-23:00');
booking.createSpace({ nome: 'Sala Azul', tipo: 'sala', capacidade: 6, recursos: ['tv'], horarios: all, passo: 30, minimo: 30, maximo: 240 });
booking.createSpace({ nome: 'Sala Verde', tipo: 'sala', capacidade: 10, recursos: ['tv', 'projetor'], horarios: all, passo: 30, minimo: 30, maximo: 240 });
const server = createBookingServer({ booking, apiKey: 'chave-da-interface-2', rateLimit: { limit: 100_000, windowMs: 60_000 } });
server.listen(0, '127.0.0.1', () => console.log(`PORT=${server.address().port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
