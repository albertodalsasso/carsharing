/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atTime, conflicts, current, dayLabel, dayStart, formatRange, parseTime, upcoming } from './booking.ts';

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

test('orari scritti in vari modi', () => {
  assert.equal(parseTime('8:30'), 510);
  assert.equal(parseTime('08.30'), 510);
  assert.equal(parseTime('830'), 510);
  assert.equal(parseTime('14'), 840);
  assert.equal(parseTime('0:00'), 0);
  assert.equal(parseTime('24:00'), null);
  assert.equal(parseTime('9:75'), null);
  assert.equal(parseTime('ciao'), null);
});

test('giorno + ora nell’ora locale', () => {
  const d = atTime(dayStart(NOW, 1), 510);
  assert.equal(d.getDate(), 3);
  assert.equal(d.getHours(), 8);
  assert.equal(d.getMinutes(), 30);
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
