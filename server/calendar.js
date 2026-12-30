// Datas 'AAAA-MM-DD' como texto e horários em minutos desde a meia-noite, no fuso do local.

const pad = (n) => String(n).padStart(2, '0');

export function isDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
export function addDays(date, delta) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
/** 0 = domingo … 6 = sábado */
export const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
/** Segunda-feira da semana da data (a semana começa na segunda). */
export const weekStart = (date) => addDays(date, -((weekday(date) + 6) % 7));
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** "09:30" → 570; "24:00" vale como fim do dia. */
export function parseTime(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min)) return null;
  return h * 60 + min;
}
export const formatTime = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** Data e minuto de agora no fuso informado (o servidor pode estar em UTC). */
export function nowIn(timeZone, ms = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, min: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Intervalos [a, b) se cruzam? */
export const overlaps = (a1, b1, a2, b2) => a1 < b2 && a2 < b1;
