// The shared watcher for Big Ben Tour Ticket Alerts. It asks the site which dates people are waiting
// for, asks the official UK Parliament ticket shop (the same public calendar data its own date picker
// loads when you pick a day) how many Big Ben tour tickets are left in each time slot, and reports back.
// The site decides who to email.
const SHOP = 'https://tickets.parliament.uk/timeslot/api/showsforday/big-ben-tour?selectedDate=';
const CONFIG = 'https://tickets.parliament.uk/timeslot/api/calendarconfig/big-ben-tour';   // firstDate, lastDate on sale
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
const RUN_MINUTES = Number(process.env.RUN_MINUTES || 0);   // 0 = check once
const INTERVAL_SECONDS = Number(process.env.INTERVAL_SECONDS || 180);
const { WATCHER_TOKEN } = process.env;
const SITE_URL = (process.env.SITE_URL || '').replace(/\/$/, '');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function site(path, body) {
  const r = await fetch(SITE_URL + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${WATCHER_TOKEN}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`site ${path} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

// Epoch ms of a London wall-clock time: 'YYYY-MM-DDTHH:MM:SS' (GMT in winter, BST in summer).
function londonMs(local) {
  for (const off of ['Z', '+01:00']) {
    const ms = Date.parse(local + off);
    if (new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/London' }).replace(' ', 'T').startsWith(local.slice(0, 16))) return ms;
  }
  return Date.parse(local + 'Z');
}

// The shop's answer for one day -> every tour slot, sold out or with tickets left (the site tracks comebacks).
// A day after the last date on sale is 'not on sale yet' (the site keeps it pickable); an empty day before it has no tours.
// Stable id: 1, date, time, 1 (fits a JS number).
function parseSlots(groups, iso, lastOnSale = '9999') {
  const out = [];
  for (const g of Array.isArray(groups) ? groups : []) for (const t of g.timeSlots || []) {
    if (!t.starts || !t.starts.startsWith(iso)) continue;
    const left = Math.max(0, Number(t.overallAvailability) || 0);
    out.push({
      id: Number(`1${iso.replace(/-/g, '')}${t.starts.slice(11, 16).replace(':', '')}1`),
      castle: 'N', lang: 'en', startDate: new Date(londonMs(t.starts.slice(0, 19))).toISOString(),
      status: left ? 'available' : 'soldout', availableTickets: left, url: t.fullUrl,
    });
  }
  if (!out.length && iso > lastOnSale) return { events: [], notOnSale: true, note: 'not on sale yet' };
  return { events: out, ...(out.some(e => e.availableTickets) ? {} : { note: out.length ? 'sold out' : 'no tours' }) };
}

// A month can show up early with tickets left that only MPs and staff can book with a promo code (seen 1 Dec 2026:
// March listed a week before its public release). The slot's own page then lists no ticket types to pick.
const publicSale = html => /Quantity selection for ticket type BIG BEN TOUR/i.test(html);

// Slots with tickets left on a day the public can't book yet become 'code' (the site treats them as not open).
async function markCodeOnly(day) {
  const open = day.events.filter(e => e.status === 'available');
  if (!open[0] || !open[0].url) return day;
  const r = await fetch(open[0].url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`event page answered ${r.status}`);
  if (publicSale(await r.text())) return day;
  for (const e of open) e.status = 'code';
  return { ...day, note: 'promo code only' };
}

async function getJson(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`shop answered ${r.status}`);
  return r.json();
}

async function checkDates(dates) {
  const out = {};
  let errors = 0, lastOnSale;
  try { lastOnSale = String((await getJson(CONFIG)).lastDate || '').slice(0, 10) || undefined; } catch (err) { console.log('sale window unknown:', err.message); }
  for (const iso of dates) {
    try {
      const [y, m, d] = iso.split('-').map(Number);
      out[iso] = parseSlots(await getJson(SHOP + `${y}-${m}-${d}`), iso, lastOnSale);
      if (out[iso].events.some(e => e.status === 'available')) {
        await sleep(1000);
        out[iso] = await markCodeOnly(out[iso]).catch(err => { console.log(iso, 'public sale check failed:', err.message); return out[iso]; });
      }
    } catch (err) { errors++; console.log(iso, 'skipped:', err.message); }
    await sleep(1000);   // be gentle: one request a second, like a person clicking through days
  }
  if (dates.length && errors === dates.length) throw new Error('every date failed to load');
  return out;
}

async function main() {
  if (!SITE_URL || !WATCHER_TOKEN) throw new Error('SITE_URL and WATCHER_TOKEN must be set');
  setTimeout(() => { console.log('watchdog: run went past its time, exiting'); process.exit(0); }, (RUN_MINUTES + 4) * 60000).unref();
  const end = Date.now() + RUN_MINUTES * 60000;
  let ok = 0, failed = 0;
  do {
    try {
      let dates;
      try { ({ dates } = await site('/api/watcher/watchlist')); }
      catch (err) { console.log(new Date().toISOString(), 'site not reachable (not deployed yet?):', err.message); dates = null; }
      if (dates) {
        const result = dates.length ? await checkDates(dates) : {};
        if (!dates.length) console.log(new Date().toISOString(), 'nobody is waiting for a date right now');
        for (const [iso, r] of Object.entries(result)) console.log(new Date().toISOString(), iso, r.events.map(e => `${e.startDate.slice(11, 16)}Z ${e.availableTickets}`).join(' | ') + (r.note ? ` (${r.note})` : ''));
        let r = await site('/api/watcher/report', { results: result });
        console.log(`site: ${r.opened} slot(s) opened, ${r.queued} alert email(s) queued, ${r.sent} sent, ${r.remaining} waiting`);
        for (let i = 0; i < 20 && r.remaining > 0 && r.sent > 0; i++) r = await site('/api/watcher/flush', {});
        ok++;
      }
    } catch (err) { failed++; console.log(new Date().toISOString(), 'check failed:', err.message); }
    if (Date.now() + INTERVAL_SECONDS * 1000 > end) break;
    await sleep(INTERVAL_SECONDS * 1000);
  } while (true);
  if (!ok && failed) process.exit(1);
}

if (require.main === module) main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
module.exports = { parseSlots, londonMs, checkDates, publicSale, markCodeOnly };
