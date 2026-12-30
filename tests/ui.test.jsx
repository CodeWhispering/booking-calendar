// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { spawnTestServer } from './helpers/spawn-server.js';

const nodeFetch = globalThis.fetch;
let server;
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(Date.now() + n * 86_400_000);
const tomorrow = day(1);
beforeAll(async () => {
  server = await spawnTestServer(path.resolve(__dirname, 'helpers/test-server.mjs'));
  globalThis.fetch = (url, opts) => nodeFetch(server.base + url, opts);
  window.confirm = () => true;
});
afterEach(cleanup);
afterAll(async () => {
  globalThis.fetch = nodeFetch;
  await server?.stop();
});
const goTo = (hash) =>
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
const form = () => screen.getByRole('form', { name: 'Nova reserva' });
async function fillNew(user, { data = tomorrow, inicio = '10:00', fim = '11:00', titulo, espaco } = {}) {
  const btn = await screen.findByRole('button', { name: 'Nova reserva' });
  await waitFor(() => expect(btn.disabled).toBe(false));
  await user.click(btn);
  const f = form();
  if (espaco) await user.selectOptions(within(f).getByLabelText('Espaço'), espaco);
  const d = within(f).getByLabelText('Data');
  await user.clear(d);
  await user.type(d, data);
  await user.selectOptions(within(f).getByLabelText('Início'), inicio);
  await user.selectOptions(within(f).getByLabelText('Fim'), fim);
  await user.type(within(f).getByLabelText('Título'), titulo);
  await user.type(within(f).getByLabelText('Responsável'), 'Ana');
  return f;
}

describe('interface (React)', () => {
  it('pede a chave e abre a agenda da semana do primeiro espaço', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(await screen.findByLabelText('Chave de acesso'), 'chave-da-interface-2');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('combobox', { name: 'Espaço' })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Espaço' }).value).toBe('1'));
    expect(screen.queryByText(/Dados de demonstração/)).toBeNull();
  });

  it('reserva, e no conflito aceita a sugestão de outro espaço', async () => {
    const user = userEvent.setup();
    await goTo('#/agenda');
    render(<App />);
    let f = await fillNew(user, { titulo: 'Planejamento' });
    await user.click(within(f).getByRole('button', { name: 'Reservar' }));
    expect(await screen.findByText(/Reservado: Sala Azul/)).toBeTruthy();

    f = await fillNew(user, { titulo: 'Entrevista' });
    await user.click(within(f).getByRole('button', { name: 'Reservar' }));
    const alert = await within(form()).findByRole('alert');
    expect(alert.textContent).toMatch(/Já reservado das 10:00 às 11:00: “Planejamento”/);
    await user.click(within(alert).getByRole('button', { name: 'Sala Verde (10 lugares)' }));
    expect(within(form()).getByLabelText('Espaço').value).toBe('2');
    await user.click(within(form()).getByRole('button', { name: 'Reservar' }));
    expect(await screen.findByText(/Reservado: Sala Verde/)).toBeTruthy();
  });

  it('visão do dia: abre a reserva pelo teclado e cancela', async () => {
    const user = userEvent.setup();
    await goTo('#/agenda');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Dia' }));
    await user.click(screen.getByRole('button', { name: 'Próximo dia' }));
    const item = await screen.findByRole('button', { name: /^Entrevista, 10:00 às 11:00, Sala Verde, Ana/ });
    item.focus();
    await user.keyboard('{Enter}');
    const detail = await screen.findByRole('region', { name: 'Reserva Entrevista' });
    expect(within(detail).getByText('Confirmada')).toBeTruthy();
    await user.click(within(detail).getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByText('Reserva cancelada.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Entrevista, 10:00/ })).toBeNull());
  });

  it('repetição com uma data ocupada: lista o conflito e cria só as livres', async () => {
    const user = userEvent.setup();
    await goTo('#/agenda');
    render(<App />);
    let f = await fillNew(user, { data: day(8), inicio: '15:00', fim: '16:00', titulo: 'Já marcada' });
    await user.click(within(f).getByRole('button', { name: 'Reservar' }));
    await screen.findByText(/Reservado: Sala Azul/);
    f = await fillNew(user, { inicio: '15:00', fim: '16:00', titulo: 'Toda semana' });
    await user.click(within(f).getByLabelText('Repetir toda semana'));
    await user.clear(within(f).getByLabelText('Vezes'));
    await user.type(within(f).getByLabelText('Vezes'), '3');
    await user.click(within(f).getByRole('button', { name: 'Reservar' }));
    const alert = await within(form()).findByRole('alert');
    expect(alert.textContent).toMatch(/1 de 3 datas não estão livres/);
    await user.click(within(alert).getByRole('button', { name: 'Reservar só as 2 datas livres' }));
    expect(await screen.findByText('2 reservas criadas; 1 data(s) pulada(s).')).toBeTruthy();
  });

  it('encontrar horário: filtra por pessoas e leva o horário escolhido para o formulário', async () => {
    const user = userEvent.setup();
    await goTo('#/buscar');
    render(<App />);
    const d = await screen.findByLabelText('A partir de');
    await user.clear(d);
    await user.type(d, tomorrow);
    await user.clear(screen.getByLabelText('Pessoas'));
    await user.type(screen.getByLabelText('Pessoas'), '8');
    await user.type(screen.getByLabelText('Depois das'), '18:00');
    await user.click(screen.getByRole('button', { name: 'Procurar' }));
    expect(await screen.findByRole('heading', { name: 'Sala Verde' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Sala Azul' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Reservar Sala Verde, .* 18:00 às 19:00/ }));
    const f = await screen.findByRole('form', { name: 'Nova reserva' });
    expect(within(f).getByLabelText('Espaço').value).toBe('2');
    expect(within(f).getByLabelText('Início').value).toBe('18:00');
    expect(within(f).getByLabelText('Pessoas').value).toBe('8');
  });

  it('espaços: cria com erro por campo e mostra a ocupação', async () => {
    const user = userEvent.setup();
    await goTo('#/espacos');
    render(<App />);
    await screen.findByRole('heading', { name: 'Ocupação desta semana' });
    await user.type(screen.getByLabelText('Nome'), 'Quadra');
    await user.selectOptions(screen.getByLabelText('Tipo'), 'quadra');
    await user.clear(screen.getByLabelText('segunda'));
    await user.type(screen.getByLabelText('segunda'), '7h às 22h');
    await user.click(screen.getByRole('button', { name: 'Criar espaço' }));
    expect(await screen.findByText(/Horário de segunda inválido/)).toBeTruthy();
    await user.clear(screen.getByLabelText('segunda'));
    await user.type(screen.getByLabelText('segunda'), '07:00-22:00');
    await user.click(screen.getByRole('button', { name: 'Criar espaço' }));
    expect(await screen.findByText('Espaço “Quadra” criado.')).toBeTruthy();
  });
});
