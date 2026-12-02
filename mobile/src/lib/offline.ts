/**
 * Logica pura del funzionamento offline (senza React né Supabase, così è testabile).
 *
 * Ogni modifica dell'utente diventa un'operazione in coda (`PendingOp`) salvata sul
 * telefono. Le operazioni vengono inviate in ordine appena c'è rete; nel frattempo
 * vengono applicate ai dati locali, così conguaglio e storico le mostrano subito.
 */

export type OfflineTable = 'trips' | 'expenses' | 'settlements' | 'cars' | 'bookings';
export type OpKind = 'insert' | 'update' | 'delete';

export interface PendingOp {
  id: string;
  userId: string;
  groupId: string;
  table: OfflineTable;
  kind: OpKind;
  /** id della riga interessata (per gli insert è generato dall'app) */
  rowId: string;
  values?: Record<string, unknown>;
  createdAt: string;
  /**
   * pending: da inviare · failed: rifiutata dal server ·
   * synced: inviata, resta applicata finché il prossimo aggiornamento dal server non la include
   */
  status: 'pending' | 'failed' | 'synced';
  error?: string;
  syncedAt?: string;
}

export interface Row {
  id: string;
  pending?: boolean;
  [key: string]: unknown;
}

export type Tables = Record<OfflineTable, Row[]>;

const INSERT_DEFAULTS: Record<OfflineTable, Record<string, unknown>> = {
  trips: { end_km: null, ended_at: null, note: null },
  expenses: { description: null, category: 'altro' },
  settlements: { note: null },
  cars: { plate: null, initial_km: 0, archived: false, approval_hours: 24 },
  // Lo stato vero lo decide il server all'arrivo della prenotazione
  bookings: { note: null, status: 'pending', approval_deadline: null, approved_by: [], rejected_by: null, rejected_at: null, rejection_reason: null },
};

/**
 * Applica le operazioni (in attesa o appena inviate) ai dati arrivati dal server.
 * Le operazioni rifiutate non vengono applicate.
 */
export function applyPending<T extends Tables>(tables: T, ops: PendingOp[], groupId: string): T {
  const out = { ...tables } as T;
  for (const op of ops) {
    if (op.groupId !== groupId || op.status === 'failed') continue;
    const rows = out[op.table];
    const pending = op.status === 'pending';
    if (op.kind === 'insert') {
      const row: Row = {
        ...INSERT_DEFAULTS[op.table],
        group_id: groupId,
        created_by: op.userId,
        ...op.values,
        id: op.rowId,
        pending,
      };
      const idx = rows.findIndex((r) => r.id === op.rowId);
      out[op.table] = (idx >= 0 ? rows.map((r, i) => (i === idx ? { ...r, ...row, pending: pending || !!r.pending } : r)) : [row, ...rows]) as T[OfflineTable];
    } else if (op.kind === 'update') {
      out[op.table] = rows.map((r) =>
        r.id === op.rowId ? { ...r, ...op.values, pending: pending || !!r.pending } : r,
      ) as T[OfflineTable];
    } else {
      out[op.table] = rows.filter((r) => r.id !== op.rowId) as T[OfflineTable];
    }
  }
  return out;
}

/**
 * Viaggi aperti (senza km finali) di più auto, con le operazioni in coda già applicate:
 * un viaggio avviato offline risulta aperto, uno chiuso offline non più.
 */
export function openTrips(trips: Row[], ops: PendingOp[]): Row[] {
  return withPending('trips', trips, ops).filter((t) => t.end_km == null);
}

/** Righe di una tabella di più auto, con le operazioni in coda già applicate */
export function withPending(table: OfflineTable, rows: Row[], ops: PendingOp[]): Row[] {
  const groups = new Set([...rows.map((t) => t.group_id as string), ...ops.map((o) => o.groupId)]);
  const out: Row[] = [];
  for (const g of groups) {
    const tables: Tables = { trips: [], expenses: [], settlements: [], cars: [], bookings: [] };
    tables[table] = rows.filter((t) => t.group_id === g);
    out.push(...applyPending(tables, ops, g)[table]);
  }
  return out;
}

/** Esito dell'invio di un'operazione al server */
export type SendResult = { kind: 'ok' } | { kind: 'retry' } | { kind: 'rejected'; message: string };

/** Errori di rete (status 0) o del server (5xx): si riprova. Gli altri sono rifiuti definitivi. */
export function classifyResponse(status: number, error: { code?: string; message: string } | null): SendResult {
  if (!error) return { kind: 'ok' };
  if (status === 0 || status >= 500) return { kind: 'retry' };
  return { kind: 'rejected', message: friendlyError(error.message) };
}

export function friendlyError(message: string): string {
  if (message.includes('trips_one_open_per_car')) return 'C’è già un viaggio in corso su quest’auto.';
  if (message.includes('trips_end_after_start')) return 'I km finali sono inferiori a quelli iniziali.';
  if (message.includes('bookings_no_overlap')) return 'L’auto è già prenotata in quell’orario.';
  if (message.includes('bookings_end_after_start')) return 'La fine della prenotazione è prima dell’inizio.';
  if (message.includes('bookings_rejection_reason_required')) return 'Indica il motivo del rifiuto.';
  if (message.includes('permission denied for table bookings')) return 'Non hai i permessi per modificare questa prenotazione.';
  if (message.includes('row-level security')) return 'Non hai i permessi per questa operazione (forse non condividi più questa auto).';
  return message;
}

/** Segna come rifiutata un'operazione e quelle successive sulla stessa riga, che ne dipendono. */
export function markFailed(ops: PendingOp[], opId: string, message: string): PendingOp[] {
  const failed = ops.find((o) => o.id === opId);
  if (!failed) return ops;
  let after = false;
  return ops.map((o) => {
    if (o.id === opId) {
      after = true;
      return { ...o, status: 'failed', error: message };
    }
    if (after && o.rowId === failed.rowId && o.status === 'pending') {
      return { ...o, status: 'failed', error: 'Dipende da un’operazione non riuscita.' };
    }
    return o;
  });
}

/** Rimette in coda un'operazione rifiutata e quelle che ne dipendevano. */
export function retryOp(ops: PendingOp[], opId: string): PendingOp[] {
  const target = ops.find((o) => o.id === opId);
  if (!target) return ops;
  return ops.map((o) =>
    o.status === 'failed' && o.rowId === target.rowId ? { ...o, status: 'pending', error: undefined } : o,
  );
}

/** Scarta un'operazione non ancora inviata e quelle successive sulla stessa riga. */
export function discardOp(ops: PendingOp[], opId: string): PendingOp[] {
  const target = ops.find((o) => o.id === opId);
  if (!target) return ops;
  const idx = ops.indexOf(target);
  return ops.filter((o, i) => !(o.rowId === target.rowId && i >= idx && o.status !== 'synced'));
}

/** Toglie le operazioni inviate prima di `fetchStartedAt`: i dati del server le includono già. */
export function pruneSynced(ops: PendingOp[], fetchStartedAt: string): PendingOp[] {
  return ops.filter((o) => !(o.status === 'synced' && o.syncedAt! < fetchStartedAt));
}

/** UUID v4 generato sul telefono, per poter riferirsi a una riga prima che arrivi al server. */
export function uuid(): string {
  const hex = '0123456789abcdef';
  let s = '';
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) s += '-';
    else if (i === 14) s += '4';
    else if (i === 19) s += hex[(Math.random() * 4) | 8];
    else s += hex[(Math.random() * 16) | 0];
  }
  return s;
}

/** Data locale in formato YYYY-MM-DD */
export function localIsoDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
