import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import {
  classifyResponse,
  discardOp,
  markFailed,
  pruneSynced,
  retryOp,
  uuid,
  type OfflineTable,
  type OpKind,
  type PendingOp,
  type SendResult,
} from './offline';
import { supabase } from './supabase';

/**
 * Coda delle modifiche, salvata sul telefono (localStorage di expo-sqlite).
 * Tutte le scritture dell'app passano da qui: funzionano anche senza rete.
 */

const STORAGE_KEY = 'outbox:v1';
const RETRY_MS = 15_000;

interface State {
  ops: PendingOp[];
  /** false dopo un errore di rete, true dopo una risposta del server */
  online: boolean;
}

let state: State = { ops: load(), online: true };
const listeners = new Set<() => void>();
let flushing = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function load(): PendingOp[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as PendingOp[];
  } catch {
    return [];
  }
}

function setState(next: Partial<State>) {
  state = { ...state, ...next };
  if (next.ops) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.ops));
    } catch {
      // spazio esaurito o storage non disponibile: la coda resta in memoria
    }
  }
  listeners.forEach((l) => l());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getState = (): State => state;

export function useOutbox(): State {
  return useSyncExternalStore(subscribe, getState);
}

/** Da chiamare quando una richiesta al server riesce o fallisce per la rete */
export function setOnline(online: boolean) {
  if (state.online !== online) setState({ online });
  if (online && state.ops.some((o) => o.status === 'pending')) void flush();
}

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

// ---------------------------------------------------------------------------
// Accodamento
// ---------------------------------------------------------------------------

interface EnqueueInput {
  groupId: string;
  table: OfflineTable;
  kind: OpKind;
  rowId?: string;
  values?: Record<string, unknown>;
}

/** Aggiunge un'operazione in coda e prova a inviarla. Restituisce l'id della riga. */
export async function enqueue(input: EnqueueInput): Promise<string> {
  const userId = await currentUserId();
  if (!userId) throw new Error('Sessione scaduta: accedi di nuovo.');
  const rowId = input.rowId ?? uuid();
  const op: PendingOp = {
    id: uuid(),
    userId,
    groupId: input.groupId,
    table: input.table,
    kind: input.kind,
    rowId,
    values: input.values,
    createdAt: new Date().toISOString(),
    status: 'pending',
  };
  setState({ ops: [...state.ops, op] });
  void flush();
  return rowId;
}

export const insertRow = (groupId: string, table: OfflineTable, values: Record<string, unknown>) =>
  enqueue({ groupId, table, kind: 'insert', values });

export const updateRow = (groupId: string, table: OfflineTable, rowId: string, values: Record<string, unknown>) =>
  enqueue({ groupId, table, kind: 'update', rowId, values });

/** Elimina una riga. Se la riga non è ancora arrivata al server, scarta semplicemente la sua creazione. */
export async function deleteRow(groupId: string, table: OfflineTable, rowId: string) {
  const pendingInsert = state.ops.find((o) => o.rowId === rowId && o.kind === 'insert' && o.status !== 'synced');
  if (pendingInsert) {
    setState({ ops: discardOp(state.ops, pendingInsert.id) });
    return;
  }
  await enqueue({ groupId, table, kind: 'delete', rowId });
}

export function retry(opId: string) {
  setState({ ops: retryOp(state.ops, opId) });
  void flush();
}

export function discard(opId: string) {
  setState({ ops: discardOp(state.ops, opId) });
}

/** Dopo un aggiornamento dal server iniziato a `fetchStartedAt`, toglie le operazioni già incluse. */
export function prune(fetchStartedAt: string) {
  const next = pruneSynced(state.ops, fetchStartedAt);
  if (next.length !== state.ops.length) setState({ ops: next });
}

/** Operazioni dell'utente non ancora arrivate al server (in attesa o rifiutate) */
export const unsentCount = (userId: string) => state.ops.filter((o) => o.userId === userId && o.status !== 'synced').length;

/** All'uscita dall'account: dimentica la coda di quell'utente */
export function clearUser(userId: string) {
  setState({ ops: state.ops.filter((o) => o.userId !== userId) });
}

/** Dopo l'eliminazione di un gruppo: le sue operazioni in coda non hanno più senso */
export function clearGroup(groupId: string) {
  setState({ ops: state.ops.filter((o) => o.groupId !== groupId) });
}

// ---------------------------------------------------------------------------
// Invio
// ---------------------------------------------------------------------------

async function send(op: PendingOp): Promise<SendResult> {
  const table = supabase.from(op.table);
  if (op.kind === 'insert') {
    const { error, status } = await table.insert({ ...op.values, id: op.rowId });
    // Già inserita (risposta persa in un tentativo precedente): va bene così
    if (error?.code === '23505' && error.message.includes('_pkey')) return { kind: 'ok' };
    return classifyResponse(status, error);
  }
  if (op.kind === 'update') {
    const { data, error, status } = await table.update(op.values!).eq('id', op.rowId).select('id');
    const res = classifyResponse(status, error);
    if (res.kind === 'ok' && (!data || data.length === 0)) {
      return { kind: 'rejected', message: 'Il dato non esiste più oppure non hai i permessi per modificarlo.' };
    }
    return res;
  }
  const { error, status } = await table.delete().eq('id', op.rowId);
  return classifyResponse(status, error);
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void flush();
  }, RETRY_MS);
}

/** Invia in ordine le operazioni in attesa dell'utente collegato. */
export async function flush(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    const userId = await currentUserId();
    if (!userId) return;
    for (;;) {
      const op = state.ops.find((o) => o.status === 'pending' && o.userId === userId);
      if (!op) break;
      let res: SendResult;
      try {
        res = await send(op);
      } catch {
        res = { kind: 'retry' };
      }
      if (res.kind === 'retry') {
        setState({ online: false });
        scheduleRetry();
        break;
      }
      if (res.kind === 'ok') {
        setState({
          online: true,
          ops: state.ops.map((o) => (o.id === op.id ? { ...o, status: 'synced', syncedAt: new Date().toISOString() } : o)),
        });
      } else {
        setState({ online: true, ops: markFailed(state.ops, op.id, res.message) });
      }
    }
  } finally {
    flushing = false;
  }
}

// Riprova quando l'app torna in primo piano
AppState.addEventListener('change', (s) => {
  if (s === 'active') void flush();
});
