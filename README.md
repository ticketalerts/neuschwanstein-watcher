# Ticket watcher for Big Ben Tour Ticket Alerts

Checks the official [UK Parliament ticket shop](https://tickets.parliament.uk/) for Big Ben tour tickets that come
back (returns or a new month going on sale) on the dates people are waiting for, and reports what it sees to
[bigbenticketalerts.com](https://bigbenticketalerts.com), which emails the people waiting.

- `watch.js` reads, for each wanted date, the same public calendar data the shop's own date picker loads
  (tickets left per time slot), one request a second. Every 3 minutes; runs chain themselves
  (about 50 minutes each). Set the repository variable `WATCHER_PAUSED` to `true` to stop.
- `bing-fetch.mjs` passes Bing Webmaster numbers to the site's dashboard at the start of each run.

Needs the repository secret `WATCHER_TOKEN` (shared with the site) and the variable `SITE_URL`.
Independent; not affiliated with UK Parliament or See Tickets.
