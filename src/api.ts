/* eslint-disable @typescript-eslint/no-explicit-any */
export class ApiError extends Error {
  status: number;
  details: any;
  constructor(status: number, message: string, details: any) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const KEY = 'reservas:chave';
export const getKey = () => {
  try {
    return sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};
export const setKey = (k: string) => {
  try {
    sessionStorage.setItem(KEY, k);
  } catch {
    /* sem armazenamento: pede de novo */
  }
};

export async function request(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  const key = getKey();
  if (key) headers['X-Api-Key'] = key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor.', null);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error?.message ?? `Erro ${res.status}`, data?.error?.details ?? null);
  }
  return res;
}
export const api = async <T,>(path: string, opts?: { method?: string; body?: unknown }): Promise<T> => (await request(path, opts)).json() as Promise<T>;

export type Hours = { open: string; close: string } | null;
export type Space = { id: number; name: string; kind: string; kindLabel: string; capacity: number; resources: string[]; hours: Hours[]; step: number; minMinutes: number; maxMinutes: number; bufferMinutes: number; requiresCheckin: boolean; active: boolean; feedToken: string };
export type Status = 'confirmada' | 'aguardando check-in' | 'em uso' | 'concluida' | 'liberada' | 'cancelada';
export type Booking = { id: number; spaceId: number; spaceName: string; date: string; start: string; end: string; title: string; person: string; email: string; attendees: number; note: string; seriesId: number | null; status: Status; checkedIn: boolean };
export type Block = { id: number; spaceId: number | null; date: string; start: string; end: string; reason: string };
export type Agenda = { from: string; to: string; now: { date: string; time: string }; spaces: Space[]; bookings: Booking[]; blocks: Block[] };
export type Slot = { spaceId: number; spaceName: string; date: string; start: string; end: string; capacity?: number };
export type Suggestions = { sameDay: Slot[]; sameTimeOtherDays: Slot[]; otherSpaces: Slot[] };
export type Config = { demo: boolean; now: { date: string; min: number }; keyRequired: boolean };
export type Occupancy = { from: string; to: string; spaces: { spaceId: number; name: string; openMinutes: number; bookedMinutes: number; rate: number; bookings: number; noShows: number }[]; byHour: { hour: number; booked: number; open: number; rate: number }[] };
export type SearchResult = { duration: number; attendees: number; resources: string[]; results: { space: Space; slots: { date: string; start: string; end: string }[]; total: number; spare: number }[] };
/** Rascunho de reserva (do arrastar no calendário, de uma sugestão ou da busca). */
export type Draft = { espaco: number; data: string; inicio: string; fim: string; pessoas?: number };
