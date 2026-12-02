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
}

/** "8:30", "08.30", "830" → minuti dalla mezzanotte; null se non valido */
export function parseTime(s: string): number | null {
  const m = s.trim().match(/^(\d{1,2})(?:[:.,]?(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] == null ? 0 : Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Mezzanotte locale del giorno `offset` giorni dopo `now` */
export function dayStart(now: Date, offset = 0): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
}

/** Giorno (mezzanotte locale) + minuti → istante */
export function atTime(day: Date, minutes: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60);
}

export const overlaps = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) => aStart < bEnd && bStart < aEnd;

/** Prenotazioni dell'auto che si sovrappongono all'intervallo (esclusa `exceptId`) */
export function conflicts<T extends BookingLike>(list: T[], carId: string, start: Date, end: Date, exceptId?: string): T[] {
  return list.filter(
    (b) => b.car_id === carId && b.id !== exceptId && overlaps(start, end, new Date(b.starts_at), new Date(b.ends_at)),
  );
}

/** Prenotazioni non ancora finite, dalla più vicina */
export function upcoming<T extends BookingLike>(list: T[], now: Date): T[] {
  return list
    .filter((b) => new Date(b.ends_at) > now)
    .sort((a, b) => (a.starts_at < b.starts_at ? -1 : a.starts_at > b.starts_at ? 1 : 0));
}

/** Prenotazione in corso adesso sull'auto, se c'è */
export function current<T extends BookingLike>(list: T[], carId: string, now: Date): T | undefined {
  return list.find((b) => b.car_id === carId && new Date(b.starts_at) <= now && now < new Date(b.ends_at));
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
