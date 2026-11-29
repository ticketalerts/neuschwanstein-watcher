const test = require('node:test');
const assert = require('node:assert');
const { parseSlots } = require('../watch.js');

const slot = (starts, n) => ({ dayTimeLabel: starts.slice(11, 16), starts, overallAvailability: n });
const day = (...s) => [{ heading: 'Big Ben Tour', timeSlots: s }];

test('keeps slots with tickets left, in UTC, and skips sold-out ones', () => {
  const r = parseSlots(day(slot('2027-01-18T10:45:00', 0), slot('2027-01-18T14:45:00', 1), slot('2027-01-18T16:45:00', 9)), '2027-01-18');
  assert.deepStrictEqual(r.events.map(e => [e.id, e.availableTickets, e.startDate, e.castle, e.lang]), [
    [1202701181445 * 10 + 1, 1, '2027-01-18T14:45:00.000Z', 'N', 'en'],
    [1202701181645 * 10 + 1, 9, '2027-01-18T16:45:00.000Z', 'N', 'en'],
  ]);
  assert.strictEqual(r.note, undefined);
});

test('summer time is BST', () => {
  assert.strictEqual(parseSlots(day(slot('2027-07-01T09:45:00', 3)), '2027-07-01').events[0].startDate, '2027-07-01T08:45:00.000Z');
});

test('all sold out vs no tours at all', () => {
  assert.deepStrictEqual(parseSlots(day(slot('2026-12-05T10:45:00', 0)), '2026-12-05'), { events: [], note: 'sold out' });
  assert.strictEqual(parseSlots([], '2026-12-25').note, 'no tours (closed or not on sale yet)');
});
