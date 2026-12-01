/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocate, computeSettlement, findOdometerGaps, suggestTransfers } from './settlement.ts';

const bal = (r: ReturnType<typeof computeSettlement>, id: string) =>
  r.members.find((m) => m.userId === id)!.balanceCents;

test('spese divise in proporzione ai km', () => {
  // Anna 300 km, Bruno 100 km; Anna paga 100 € di carburante
  const r = computeSettlement(
    ['anna', 'bruno'],
    [
      { carId: 'panda', userId: 'anna', startKm: 1000, endKm: 1300 },
      { carId: 'panda', userId: 'bruno', startKm: 1300, endKm: 1400 },
    ],
    [{ carId: 'panda', paidBy: 'anna', amount: 100 }],
  );
  assert.equal(bal(r, 'anna'), 2500); // pagato 100, quota 75
  assert.equal(bal(r, 'bruno'), -2500); // quota 25
  assert.deepEqual(r.transfers, [{ from: 'bruno', to: 'anna', amountCents: 2500 }]);
  assert.equal(r.cars[0].costPerKm, 0.25);
});

test('più auto con costi/km diversi', () => {
  const r = computeSettlement(
    ['a', 'b', 'c'],
    [
      { carId: 'x', userId: 'a', startKm: 0, endKm: 100 },
      { carId: 'x', userId: 'b', startKm: 100, endKm: 200 },
      { carId: 'y', userId: 'c', startKm: 0, endKm: 50 },
    ],
    [
      { carId: 'x', paidBy: 'c', amount: 40 },
      { carId: 'y', paidBy: 'a', amount: 30 },
    ],
  );
  // auto x: 40 € divisi 20/20 tra a e b; auto y: 30 € tutti a c
  assert.equal(bal(r, 'a'), 3000 - 2000);
  assert.equal(bal(r, 'b'), -2000);
  assert.equal(bal(r, 'c'), 4000 - 3000);
});

test('i viaggi aperti non contano', () => {
  const r = computeSettlement(
    ['a', 'b'],
    [
      { carId: 'x', userId: 'a', startKm: 0, endKm: 100 },
      { carId: 'x', userId: 'b', startKm: 100, endKm: null },
    ],
    [{ carId: 'x', paidBy: 'b', amount: 10 }],
  );
  assert.equal(bal(r, 'a'), -1000);
  assert.equal(bal(r, 'b'), 1000);
});

test('auto senza km: spesa divisa in parti uguali', () => {
  const r = computeSettlement(['a', 'b', 'c'], [], [{ carId: 'x', paidBy: 'a', amount: 100 }]);
  assert.equal(r.cars[0].equalSplitFallback, true);
  assert.equal(r.members.reduce((s, m) => s + m.balanceCents, 0), 0);
  assert.equal(bal(r, 'a'), 10000 - 3334);
});

test('i rimborsi azzerano il saldo', () => {
  const r = computeSettlement(
    ['anna', 'bruno'],
    [
      { carId: 'p', userId: 'anna', startKm: 0, endKm: 300 },
      { carId: 'p', userId: 'bruno', startKm: 300, endKm: 400 },
    ],
    [{ carId: 'p', paidBy: 'anna', amount: 100 }],
    [{ fromUser: 'bruno', toUser: 'anna', amount: 25 }],
  );
  assert.equal(bal(r, 'anna'), 0);
  assert.equal(bal(r, 'bruno'), 0);
  assert.deepEqual(r.transfers, []);
});

test('somma dei saldi sempre zero con arrotondamenti', () => {
  const r = computeSettlement(
    ['a', 'b', 'c'],
    [
      { carId: 'x', userId: 'a', startKm: 0, endKm: 7 },
      { carId: 'x', userId: 'b', startKm: 7, endKm: 18 },
      { carId: 'x', userId: 'c', startKm: 18, endKm: 31 },
    ],
    [
      { carId: 'x', paidBy: 'a', amount: 33.33 },
      { carId: 'x', paidBy: 'b', amount: 0.01 },
    ],
  );
  assert.equal(r.members.reduce((s, m) => s + m.balanceCents, 0), 0);
});

test('allocate rispetta il totale', () => {
  const out = allocate(100, { a: 1, b: 1, c: 1 });
  assert.equal(out.a + out.b + out.c, 100);
});

test('trasferimenti minimi', () => {
  const t = suggestTransfers([
    { userId: 'a', balanceCents: 5000 },
    { userId: 'b', balanceCents: -3000 },
    { userId: 'c', balanceCents: -2000 },
  ]);
  assert.deepEqual(t, [
    { from: 'b', to: 'a', amountCents: 3000 },
    { from: 'c', to: 'a', amountCents: 2000 },
  ]);
});

test('buchi nelle letture del contachilometri', () => {
  const gaps = findOdometerGaps([
    { startKm: 1000, endKm: 1100 },
    { startKm: 1150, endKm: 1200 },
    { startKm: 1200, endKm: null },
  ]);
  assert.deepEqual(gaps, [{ fromKm: 1100, toKm: 1150 }]);
});
