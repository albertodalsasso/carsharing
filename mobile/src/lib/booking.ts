/**
 * Logica pura delle prenotazioni (senza React né Supabase, così è testabile).
 * Gli orari si inseriscono e si mostrano nell'ora locale del telefono.
 */

export interface BookingLike {
  id: string;
  car_id: string;
  user_id: string;
  starts_at: string;
  ends_at: string;
  /** assente nei dati salvati prima dell'approvazione: vale come approvata */
  status?: 'pending' | 'approved' | 'rejected';
  approval_deadline?: string | null;
  created_by?: string;
  approved_by?: string[];
}

export type EffectiveStatus = 'pending' | 'approved' | 'rejected';

/**
 * Stato da mostrare: una prenotazione in attesa è approvata per tacito assenso
 * quando passa la scadenza senza rifiuti. Senza scadenza (non ancora arrivata al
 * server) resta in attesa.
 */
export function effectiveStatus(b: BookingLike, now: Date): EffectiveStatus {
  if (!b.status) return 'approved';
  if (b.status !== 'pending') return b.status;
  return b.approval_deadline && new Date(b.approval_deadline) <= now ? 'approved' : 'pending';
}

/** Prenotazioni che occupano l'auto: tutte tranne le rifiutate */
export const active = <T extends BookingLike>(list: T[]): T[] => list.filter((b) => b.status !== 'rejected');

/** Chi deve approvare: i partecipanti tranne chi ha prenotato e il destinatario */
export function approvers(b: Pick<BookingLike, 'created_by' | 'user_id'>, memberIds: string[]): string[] {
  return memberIds.filter((id) => id !== b.created_by && id !== b.user_id);
}

/** Chi deve ancora rispondere (approvazioni esplicite escluse) */
export function waitingFor(b: BookingLike, memberIds: string[]): string[] {
  const done = new Set(b.approved_by ?? []);
  return approvers(b, memberIds).filter((id) => !done.has(id));
}

/** true se `userId` può ancora approvare o rifiutare la prenotazione */
export function canRespond(b: BookingLike & { pending?: boolean }, userId: string, memberIds: string[], now: Date): boolean {
  return !b.pending && effectiveStatus(b, now) === 'pending' && approvers(b, memberIds).includes(userId);
}

/** Mezzanotte locale del giorno `offset` giorni dopo `now` */
export function dayStart(now: Date, offset = 0): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
}

export const overlaps = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) => aStart < bEnd && bStart < aEnd;

/** Prenotazioni dell'auto che si sovrappongono all'intervallo (esclusa `exceptId`; le rifiutate non contano) */
export function conflicts<T extends BookingLike>(list: T[], carId: string, start: Date, end: Date, exceptId?: string): T[] {
  return active(list).filter(
    (b) => b.car_id === carId && b.id !== exceptId && overlaps(start, end, new Date(b.starts_at), new Date(b.ends_at)),
  );
}

/** Prenotazioni non ancora finite, dalla più vicina */
export function upcoming<T extends BookingLike>(list: T[], now: Date): T[] {
  return list
    .filter((b) => new Date(b.ends_at) > now)
    .sort((a, b) => (a.starts_at < b.starts_at ? -1 : a.starts_at > b.starts_at ? 1 : 0));
}

/** Prenotazione in corso adesso sull'auto, se c'è (le rifiutate non contano) */
export function current<T extends BookingLike>(list: T[], carId: string, now: Date): T | undefined {
  return active(list).find((b) => b.car_id === carId && new Date(b.starts_at) <= now && now < new Date(b.ends_at));
}

/** Prenotazione in corso sull'auto, altrimenti la prossima non rifiutata */
export function currentOrNext<T extends BookingLike>(list: T[], carId: string, now: Date): T | undefined {
  return current(list, carId, now) ?? upcoming(active(list), now).find((b) => b.car_id === carId);
}

/** "tra 3 h", "tra 25 min": tempo che manca a `iso` */
export function timeLeft(iso: string, now: Date): string {
  const min = Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / 60_000));
  if (min < 60) return `tra ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `tra ${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  return `tra ${Math.round(h / 24)} giorni`;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** "oggi", "domani", "dopodomani" o "sab 6 dic" */
export function dayLabel(d: Date, now: Date): string {
  const diff = Math.round((dayStart(d).getTime() - dayStart(now).getTime()) / 86_400_000);
  if (diff === 0) return 'oggi';
  if (diff === 1) return 'domani';
  if (diff === 2) return 'dopodomani';
  if (diff === -1) return 'ieri';
  return d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
}

/** "oggi 14:00–18:00" oppure "oggi 18:00 → domani 09:00" */
export function formatRange(startIso: string, endIso: string, now: Date): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  const sameDay = dayStart(s).getTime() === dayStart(e).getTime();
  return sameDay
    ? `${dayLabel(s, now)} ${hhmm(s)}–${hhmm(e)}`
    : `${dayLabel(s, now)} ${hhmm(s)} → ${dayLabel(e, now)} ${hhmm(e)}`;
}

export { hhmm };
