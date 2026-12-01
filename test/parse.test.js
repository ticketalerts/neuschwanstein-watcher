const test = require('node:test');
const assert = require('node:assert');
const { parseSlots } = require('../watch.js');

const slot = (starts, n) => ({ dayTimeLabel: starts.slice(11, 16), starts, overallAvailability: n });
const day = (...s) => [{ heading: 'Big Ben Tour', timeSlots: s }];

test('every slot with tickets left, in UTC; sold-out slots as soldout 0', () => {
  const r = parseSlots(day(slot('2027-01-18T10:45:00', 0), slot('2027-01-18T14:45:00', 1)), '2027-01-18');
  assert.deepStrictEqual(r.events.map(e => [e.id, e.status, e.availableTickets, e.startDate, e.castle, e.lang]), [
    [12027011810451, 'soldout', 0, '2027-01-18T10:45:00.000Z', 'N', 'en'],
    [12027011814451, 'available', 1, '2027-01-18T14:45:00.000Z', 'N', 'en'],
  ]);
  assert.strictEqual(r.note, undefined);
});

test('summer time is BST', () => {
  assert.strictEqual(parseSlots(day(slot('2027-07-01T09:45:00', 3)), '2027-07-01').events[0].startDate, '2027-07-01T08:45:00.000Z');
});

test('sold out, no tours, and not on sale yet', () => {
  assert.strictEqual(parseSlots(day(slot('2026-12-05T10:45:00', 0)), '2026-12-05').note, 'sold out');
  assert.deepStrictEqual(parseSlots([], '2026-12-25', '2027-02-27'), { events: [], note: 'no tours' });
  assert.deepStrictEqual(parseSlots([], '2027-03-15', '2027-02-27'), { events: [], notOnSale: true, note: 'not on sale yet' });
});

test('promo-code-only days: slots with tickets left become code, public days stay available', async () => {
  const { markCodeOnly, publicSale } = require('../watch.js');
  // Trimmed from the shop's slot pages of 1 Dec 2026 (15 Dec 9:45 public, 4 Mar 9:45 promo code only).
  const both = '<h2>Use Code</h2><p>Some or all of the items for this event require you to enter a promotional code.</p>';
  const pub = both + '<label class="visually-hidden">Quantity selection for ticket type BIG BEN TOUR: ADULT</label>', code = both;
  assert.strictEqual(publicSale(pub), true);
  assert.strictEqual(publicSale(code), false);
  const day = () => parseSlots([{ timeSlots: [slot('2027-03-04T09:45:00', 16), slot('2027-03-04T10:45:00', 0)].map(t => ({ ...t, fullUrl: 'https://shop/x' })) }], '2027-03-04');
  const real = global.fetch;
  try {
    global.fetch = async () => ({ ok: true, text: async () => code });
    const r = await markCodeOnly(day());
    assert.deepStrictEqual(r.events.map(e => e.status), ['code', 'soldout']);
    assert.strictEqual(r.note, 'promo code only');
    global.fetch = async () => ({ ok: true, text: async () => pub });
    assert.deepStrictEqual((await markCodeOnly(day())).events.map(e => e.status), ['available', 'soldout']);
  } finally { global.fetch = real; }
});
