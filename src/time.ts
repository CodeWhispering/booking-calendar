const pad = (n: number) => String(n).padStart(2, '0');
export const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
export const toHM = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
export const weekStart = (date: string) => addDays(date, -((weekday(date) + 6) % 7));
export const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const WD_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const dateBR = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const dayLabel = (d: string) => `${WD_SHORT[weekday(d)].replace(/^./, (c) => c.toUpperCase())} ${Number(d.slice(8))}`;
export const longDay = (d: string) => `${WEEKDAYS[weekday(d)]}, ${Number(d.slice(8))} de ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
export const rangeLabel = (a: string, b: string) => (a.slice(5, 7) === b.slice(5, 7) ? `${Number(a.slice(8))} a ${Number(b.slice(8))} de ${MONTHS[Number(a.slice(5, 7)) - 1]} de ${a.slice(0, 4)}` : `${Number(a.slice(8))} ${MONTHS[Number(a.slice(5, 7)) - 1]} a ${Number(b.slice(8))} ${MONTHS[Number(b.slice(5, 7)) - 1]} de ${b.slice(0, 4)}`);
export const duration = (a: string, b: string) => {
  const m = toMin(b) - toMin(a);
  return m % 60 ? (m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`) : `${m / 60} h`;
};
/** Cor de cada espaço pela posição (paleta categórica validada; nunca reciclada por ordem de tela). */
export const SPACE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
