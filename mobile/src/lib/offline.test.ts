/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPending,
  classifyResponse,
  discardOp,
  markFailed,
  pruneSynced,
  retryOp,
  uuid,
  type PendingOp,
  type Tables,
} from './offline.ts';

const G = 'g1';
const empty = (): Tables => ({ trips: [], expenses: [], settlements: [], cars: [] });
let n = 0;
const op = (p: Partial<PendingOp> & Pick<PendingOp, 'table' | 'kind' | 'rowId'>): PendingOp => ({
  id: `op${++n}`,
  userId: 'u1',
  groupId: G,
  createdAt: new Date(2026, 0, 1, 0, 0, n).toISOString(),
  status: 'pending',
  ...p,
});

test('viaggio avviato e chiuso offline: compare chiuso e segnato in attesa', () => {
  const ops = [
    op({ table: 'trips', kind: 'insert', rowId: 't1', values: { car_id: 'c1', user_id: 'u1', start_km: 100 } }),
    op({ table: 'trips', kind: 'update', rowId: 't1', values: { end_km: 150, ended_at: 'x' } }),
  ];
  const out = applyPending(empty(), ops, G);
  assert.equal(out.trips.length, 1);
  assert.equal(out.trips[0].end_km, 150);
  assert.equal(out.trips[0].pending, true);
  assert.equal(out.trips[0].created_by, 'u1');
});

test('le operazioni rifiutate o di altri gruppi non vengono applicate', () => {
  const ops = [
    op({ table: 'expenses', kind: 'insert', rowId: 'e1', values: { amount: 10 }, status: 'failed' }),
    op({ table: 'expenses', kind: 'insert', rowId: 'e2', values: { amount: 5 }, groupId: 'altro' }),
  ];
  assert.equal(applyPending(empty(), ops, G).expenses.length, 0);
});

test('insert già inviato e già presente dal server: nessun duplicato', () => {
  const tables: Tables = { ...empty(), expenses: [{ id: 'e1', amount: 10 }] };
  const ops = [op({ table: 'expenses', kind: 'insert', rowId: 'e1', values: { amount: 10 }, status: 'synced', syncedAt: 'a' })];
  const out = applyPending(tables, ops, G);
  assert.equal(out.expenses.length, 1);
  assert.equal(out.expenses[0].pending, false);
});

test('cancellazione offline toglie la riga', () => {
  const tables = { ...empty(), settlements: [{ id: 's1' }, { id: 's2' }] };
  const out = applyPending(tables, [op({ table: 'settlements', kind: 'delete', rowId: 's1' })], G);
  assert.deepEqual(out.settlements.map((r) => r.id), ['s2']);
});

test('errore di rete o 5xx → riprova; errore del database → rifiutata', () => {
  assert.deepEqual(classifyResponse(0, { message: 'TypeError: Network request failed' }), { kind: 'retry' });
  assert.deepEqual(classifyResponse(503, { message: 'x' }), { kind: 'retry' });
  assert.deepEqual(classifyResponse(201, null), { kind: 'ok' });
  const r = classifyResponse(409, { code: '23505', message: 'duplicate key value violates unique constraint "trips_one_open_per_car"' });
  assert.equal(r.kind, 'rejected');
  assert.match((r as { message: string }).message, /già un viaggio in corso/);
});

test('se un insert è rifiutato, anche le operazioni successive sulla stessa riga falliscono', () => {
  const a = op({ table: 'trips', kind: 'insert', rowId: 't1' });
  const b = op({ table: 'expenses', kind: 'insert', rowId: 'e1' });
  const c = op({ table: 'trips', kind: 'update', rowId: 't1' });
  const out = markFailed([a, b, c], a.id, 'no');
  assert.deepEqual(out.map((o) => o.status), ['failed', 'pending', 'failed']);
  const retried = retryOp(out, a.id);
  assert.deepEqual(retried.map((o) => o.status), ['pending', 'pending', 'pending']);
  const discarded = discardOp(out, a.id);
  assert.deepEqual(discarded.map((o) => o.rowId), ['e1']);
});

test('le operazioni inviate vengono tolte dopo un aggiornamento successivo', () => {
  const a = op({ table: 'cars', kind: 'insert', rowId: 'c1', status: 'synced', syncedAt: '2026-01-01T10:00:00.000Z' });
  const b = op({ table: 'cars', kind: 'insert', rowId: 'c2', status: 'synced', syncedAt: '2026-01-01T10:05:00.000Z' });
  const c = op({ table: 'cars', kind: 'insert', rowId: 'c3' });
  assert.deepEqual(pruneSynced([a, b, c], '2026-01-01T10:01:00.000Z').map((o) => o.rowId), ['c2', 'c3']);
});

test('uuid nel formato v4', () => {
  assert.match(uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
