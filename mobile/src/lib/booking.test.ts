/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canRespond, conflicts, current, currentOrNext, dayLabel, effectiveStatus, formatRange, timeLeft, upcoming, waitingFor } from './booking.ts';

// Martedì 2 dicembre 2026, 10:00 ora locale
const NOW = new Date(2026, 11, 2, 10, 0);
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).toISOString();
const b = (id: string, start: string, end: string, car = 'c1', user = 'u1') => ({
  id,
  car_id: car,
  user_id: user,
  starts_at: start,
  ends_at: end,
});

test('sovrapposizioni: gli estremi che si toccano non sono un conflitto', () => {
  const list = [b('a', at(2, 14), at(2, 18)), b('x', at(2, 14), at(2, 18), 'altra-auto')];
  const s = (h: number) => new Date(at(2, h));
  assert.deepEqual(conflicts(list, 'c1', s(18), s(20)), []);
  assert.deepEqual(conflicts(list, 'c1', s(12), s(14)), []);
  assert.deepEqual(conflicts(list, 'c1', s(17), s(19)).map((x) => x.id), ['a']);
  assert.deepEqual(conflicts(list, 'c1', s(15), s(16)).map((x) => x.id), ['a']);
  // modificando la prenotazione stessa non c'è conflitto con sé stessa
  assert.deepEqual(conflicts(list, 'c1', s(15), s(16), 'a'), []);
});

test('prenotazioni future ordinate e prenotazione in corso', () => {
  const list = [b('dopo', at(4, 9), at(4, 12)), b('finita', at(1, 9), at(1, 12)), b('ora', at(2, 9), at(2, 11))];
  assert.deepEqual(upcoming(list, NOW).map((x) => x.id), ['ora', 'dopo']);
  assert.equal(current(list, 'c1', NOW)?.id, 'ora');
  assert.equal(current(list, 'c1', new Date(at(2, 11))), undefined);
});

test('etichette leggibili', () => {
  assert.equal(dayLabel(new Date(at(2, 9)), NOW), 'oggi');
  assert.equal(dayLabel(new Date(at(3, 9)), NOW), 'domani');
  assert.equal(formatRange(at(2, 14), at(2, 18, 30), NOW), 'oggi 14:00–18:30');
  assert.equal(formatRange(at(2, 18), at(3, 9), NOW), 'oggi 18:00 → domani 09:00');
});

// ---------------------------------------------------------------------------
// Approvazione e tacito assenso
// ---------------------------------------------------------------------------
const members = ['io', 'anna', 'bruno'];
const req = (over: Record<string, unknown> = {}) => ({
  ...b('p', at(3, 9), at(3, 12), 'c1', 'io'),
  created_by: 'io',
  status: 'pending' as const,
  approval_deadline: at(2, 18),
  approved_by: [] as string[],
  ...over,
});

test('tacito assenso: in attesa fino alla scadenza, poi approvata', () => {
  assert.equal(effectiveStatus(req(), NOW), 'pending');
  assert.equal(effectiveStatus(req(), new Date(at(2, 18))), 'approved');
  assert.equal(effectiveStatus(req({ status: 'rejected' }), new Date(at(2, 19))), 'rejected');
  // Non ancora arrivata al server: niente scadenza, resta in attesa
  assert.equal(effectiveStatus(req({ approval_deadline: null }), new Date(at(5, 0))), 'pending');
  // Dati salvati prima dell'approvazione: senza stato vale come approvata
  assert.equal(effectiveStatus(b('x', at(3, 9), at(3, 12)), NOW), 'approved');
});

test('approvano gli altri: non chi prenota né il destinatario', () => {
  assert.deepEqual(waitingFor(req(), members), ['anna', 'bruno']);
  assert.deepEqual(waitingFor(req({ user_id: 'anna' }), members), ['bruno']);
  assert.deepEqual(waitingFor(req({ approved_by: ['anna'] }), members), ['bruno']);
  assert.equal(canRespond(req(), 'anna', members, NOW), true);
  assert.equal(canRespond(req(), 'io', members, NOW), false);
  assert.equal(canRespond(req(), 'anna', members, new Date(at(2, 18))), false); // scaduta
  assert.equal(canRespond(req({ pending: true }), 'anna', members, NOW), false); // non ancora inviata
  assert.equal(canRespond(req({ status: 'rejected' }), 'anna', members, NOW), false);
});

test('una prenotazione rifiutata non occupa l’auto', () => {
  const list = [req({ status: 'rejected' })];
  assert.deepEqual(conflicts(list, 'c1', new Date(at(3, 10)), new Date(at(3, 11))), []);
  assert.equal(current(list, 'c1', new Date(at(3, 10))), undefined);
  assert.equal(currentOrNext(list, 'c1', NOW), undefined);
  assert.equal(currentOrNext([...list, req({ id: 'ok', starts_at: at(4, 9), ends_at: at(4, 10) })], 'c1', NOW)?.id, 'ok');
  assert.equal(conflicts([req()], 'c1', new Date(at(3, 10)), new Date(at(3, 11))).length, 1); // in attesa sì
});

test('tempo rimanente', () => {
  assert.equal(timeLeft(at(2, 10, 25), NOW), 'tra 25 min');
  assert.equal(timeLeft(at(2, 13, 30), NOW), 'tra 3 h 30 min');
  assert.equal(timeLeft(at(5, 10), NOW), 'tra 3 giorni');
});
