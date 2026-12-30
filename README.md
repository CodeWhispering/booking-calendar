![Reserva de espaços com calendário de arrastar](.github/banner.png)

# Reserva de espaços com calendário de arrastar

[![Testes](https://github.com/CodeWhispering/booking-calendar/actions/workflows/testes.yml/badge.svg)](https://github.com/CodeWhispering/booking-calendar/actions/workflows/testes.yml)

Reserva de salas de reunião, quadras, auditório e estúdio, com o que estes sistemas costumam ter:

- **calendário semanal** de um espaço e **visão do dia** com todos os espaços lado a lado:
  - arraste no vazio para reservar;
  - arraste a reserva para outro horário, outro dia ou outro espaço;
  - puxe a borda para mudar o fim;
- **reservas que se repetem** (toda semana ou a cada N semanas, em vários dias). Se alguma data estiver ocupada, você vê quais e pode criar só as livres;
- **quando não cabe, sugestões**: outros horários no mesmo dia, o mesmo horário em outro espaço do mesmo tipo (com lugares e recursos suficientes) ou em outro dia;
- **intervalo de limpeza** entre reservas, horário de funcionamento por dia da semana, duração mínima e máxima, passo de 15/30/60 min;
- **check-in**: sem check-in até 15 min depois do início, o horário é liberado para outra pessoa;
- **bloqueios** (manutenção, feriado). Se houver reservas no horário, elas aparecem antes de qualquer cancelamento;
- **encontrar horário**: “8 pessoas, com projetor, 1 h, amanhã à tarde”;
- **ocupação da semana** por espaço e por hora do dia;
- **agenda .ics** de cada reserva e um **link de assinatura** por espaço para o Google Agenda, Outlook ou iPhone.

O front é **React + TypeScript** (Vite), com a grade de horários e o arrastar feitos no projeto (Pointer Events, sem biblioteca de calendário). O back é **Node.js** com SQLite embutido (`node:sqlite`), sem dependências de servidor.

![Semana da Sala Grande: reservas concluídas, uma liberada por falta de check-in e as próximas](screenshots/desktop.png)

> **As capturas usam dados inventados.** O `npm run demo` cria 5 espaços e as reservas desta semana e da próxima com as mesmas funções da API. Conflitos, intervalos e check-in seguem as regras reais. A tela mostra uma faixa avisando que são dados de demonstração. Com `npm start`, o app começa vazio.

| Arrastando uma reserva | Não cabe: motivo e sugestões |
|---|---|
| ![Arrastando](screenshots/arrastando.png) | ![Conflito](screenshots/conflito.png) |

| Nova reserva que se repete | Dia com todos os espaços e um bloqueio |
|---|---|
| ![Nova reserva](screenshots/nova.png) | ![Dia](screenshots/dia.png) |

| Encontrar horário | Espaços e ocupação |
|---|---|
| ![Buscar](screenshots/buscar.png) | ![Espaços](screenshots/espacos.png) |

![Celular](screenshots/mobile.png)

## Diferenças em relação aos sistemas de agendamento anteriores

O **scheduling-system** e o **appointment-book** agendam **atendimentos** (cliente, profissional, serviço). Este projeto reserva **espaços** e foca na grade:

| | Agendamento de atendimento | Este projeto |
|---|---|---|
| O que se reserva | Horário de um profissional | Sala, quadra, auditório: capacidade e recursos |
| Tela | Lista de horários livres | Calendário de semana e de dia, com arrastar para criar, mover e redimensionar |
| Repetição | — | Semanal, a cada N semanas, em vários dias, até uma data ou N vezes |
| Conflito | Próximos horários livres | Outros horários, outro espaço adequado ou outro dia, clicáveis |
| Não comparecimento | Marcado à mão | Check-in com liberação automática do horário |
| Agenda | `.ics` de um agendamento | Também um link de assinatura por espaço |

## As regras

| Regra | Como funciona |
|---|---|
| **Cabe ou não cabe** | Funcionamento do dia, passo (09:00, 09:30…), duração mínima e máxima, capacidade, até 120 dias à frente, não pode começar no passado. Uma reserva que começou há menos de um passo ainda pode ser criada (“começar agora”). |
| **Intervalo de limpeza** | Vale dos dois lados. Com 15 min de intervalo, depois de uma reunião até 10:00 a próxima começa às 10:15 (ou 10:30, se o passo for de 30). A mensagem diz que faltou o intervalo, e não “horário ocupado”. |
| **Conflito com sugestões** | A API responde `409` com o motivo e três listas: os 4 horários livres mais próximos no mesmo dia; outros espaços **do mesmo tipo**, que caibam as pessoas e tenham os recursos pedidos, no mesmo horário; o mesmo horário nos próximos dias. |
| **Repetição** | As datas são geradas (a cada N semanas, nos dias escolhidos, até a data ou N vezes; no máximo 60) e **cada uma** é conferida. Se alguma não cabe, nada é criado e a lista volta com o motivo de cada data. Com `pularConflitos`, só as livres são criadas, na mesma série. |
| **Mover** | Arrastar chama a mesma conferência, ignorando a própria reserva (dá para deslizar 30 min sobre si mesma). Se não cabe, a reserva fica onde estava e as sugestões aparecem. O que já aconteceu ou está em uso não se move. |
| **Série** | Cancelar “esta” ou “esta e as próximas”. Título e responsável podem valer para as próximas da série. O que já aconteceu fica no histórico. |
| **Check-in** | Em espaços que exigem, abre 10 min antes e vai até 15 min depois do início. Sem check-in, a reserva fica como “ninguém apareceu” e **para de ocupar o horário**: outra pessoa pode reservar. A ocupação mostra quantas foram assim. |
| **Bloqueio** | De um espaço ou de todos. Se já há reservas no horário, a API lista quem seria afetado (`409`). Só com confirmação bloqueia e cancela. |
| **Horário local** | Datas e horas são do local (`FUSO`); “agora” é calculado nesse fuso, mesmo com o servidor em UTC. No `.ics`, os horários vão em UTC, o texto é escapado (`;` `,` quebras de linha) e as linhas são dobradas em 75 bytes sem partir caracteres acentuados (RFC 5545). |
| **Assinatura da agenda** | Cada espaço tem um link `/agenda/<token>.ics` com as reservas de 7 dias atrás a 90 dias à frente. O token é o segredo: o link não pede a chave da API, para o calendário do celular conseguir atualizar sozinho. |

## Como rodar

> **No Windows:** dois cliques em `iniciar.bat` instalam as dependências (só na primeira vez) e abrem o projeto com os dados de demonstração.

Requer **Node.js 22.13 ou mais novo**. Funciona no Windows, macOS e Linux.

```bash
npm install
npm run build && npm run demo  # demonstração em http://127.0.0.1:3064
cp .env.example .env           # para uso real
npm run dev                    # API na porta 3064 + Vite em http://localhost:5173
npm run build && npm start     # http://127.0.0.1:3064
```

Os dados ficam em `data/reservas.db`, que está no `.gitignore`. Se `HOST` não for local, **`API_KEY` é obrigatória** (o servidor não sobe sem ela).

Não há contas de usuário: quem tem a chave reserva e informa o responsável. Para uso aberto a muita gente, o próximo passo é login com permissões, o que ficou fora deste projeto.

## API

Todas as rotas de `/api` pedem `X-Api-Key` quando `API_KEY` está definida.

| Método | Rota | O que faz |
|---|---|---|
| GET · POST · PATCH · DELETE | `/api/espacos[/:id]` | Espaços: `{ nome, tipo, capacidade, recursos, horarios: [7 × "08:00-22:00" ou ""], passo, minimo, maximo, intervalo, exigeCheckin, ativo }` |
| GET | `/api/agenda?inicio=&dias=7&espaco=` | Reservas, bloqueios, horários e “agora” do período |
| POST | `/api/reservas` | `{ espaco, data, inicio, fim, titulo, responsavel, email?, pessoas, observacao?, recursos?, repetir?: { intervalo, dias, ate \| vezes }, pularConflitos? }` |
| GET · PATCH | `/api/reservas/:id` | Ver / mover ou editar (`escopo: "serie"` para título e responsável) |
| POST | `/api/reservas/:id/cancelar` | `{ escopo: "esta" \| "seguintes" }` |
| POST | `/api/reservas/:id/checkin` | Check-in na janela permitida |
| GET | `/api/reservas/:id/agenda.ics` | Arquivo para a agenda |
| POST · DELETE | `/api/bloqueios[/:id]` | `{ espaco?, data, inicio, fim, motivo, cancelarReservas? }` |
| POST | `/api/busca` | `{ data, dias, duracao, pessoas, recursos, depois?, antes? }` |
| GET | `/api/ocupacao?semana=` | Ocupação por espaço e por hora do dia |
| GET | `/agenda/:token.ics` | Assinatura da agenda do espaço (sem chave) |

## Estrutura

```
server/
  calendar.js  datas como texto, minutos do dia, "agora" no fuso do local
  booking.js   espaços, conferência do horário, sugestões, repetição, check-in, bloqueios, busca, ocupação, .ics
  app.js       rotas da API e o link de assinatura
scripts/
  demo.mjs     demonstração com reservas inventadas (ou --vazio)
src/
  components/TimeGrid.tsx      grade de horários com arrastar (criar, mover, redimensionar)
  components/BookingPanel.tsx  formulário, repetição, conflito com sugestões e detalhes
  pages/                       agenda, encontrar horário, espaços
```

## Testes

```bash
npm test
```

São 25 testes:

- **regras**, com relógio controlado:
  - validação dos espaços;
  - funcionamento, passo, duração, passado, antecedência e capacidade;
  - intervalo de limpeza e sugestões;
  - outro espaço só se couber e tiver os recursos;
  - bloqueio que lista os afetados;
  - repetição (datas, conflitos, pular os conflitos, cancelar as próximas);
  - mover;
  - check-in e liberação;
  - busca;
  - `.ics` com UTC, escape e dobra de linha;
- **API**: chave, 409 com sugestões, agenda, mover, `.ics` e assinatura, busca e ocupação;
- **interface React** com Testing Library:
  - chave;
  - reserva e sugestão de outro espaço;
  - abrir pelo teclado e cancelar;
  - repetição criando só as datas livres;
  - encontrar horário levando ao formulário;
  - cadastro de espaço.

O arrastar é conferido nas capturas (Playwright com o mouse de verdade), não nos testes de unidade.

## Licença

MIT
