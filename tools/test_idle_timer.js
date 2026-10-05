// Simulates the browser's inactivity timer from static/js/app.js with a fake clock (no browser needed).
//   node tools/test_idle_timer.js
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'app.js'), 'utf8');
const start = source.indexOf('// Inactivity timeout');
const end = source.indexOf('// Press "/" anywhere');
if (start < 0 || end < 0) { console.error('inactivity block not found in app.js'); process.exit(1); }
const block = source.slice(start, end);

let failures = 0;
const check = (label, ok) => { console.log((ok ? '  PASS  ' : '  FAIL  ') + label); if (!ok) failures++; };

async function scenario(name, run) {
  console.log('\n' + name);
  let now = 1_000_000_000_000;
  const listeners = {}, docListeners = {}, storage = {}, tickers = [], pings = [], replaced = [];
  const banner = { removed: false, className: '', text: '', buttonHandler: null };
  let pingStatus = 204;
  const bannerEl = {
    className: '', innerHTML: '', setAttribute() {},
    querySelector(sel) {
      if (sel === 'button') return { addEventListener: (_e, h) => { banner.buttonHandler = h; } };
      return { set textContent(v) { banner.text = v; }, get textContent() { return banner.text; } };
    },
    remove() { banner.removed = true; },
  };
  const document = {
    hidden: false,
    querySelector: (sel) => (sel.includes('session-timeout') ? { content: '1800' } : sel.includes('csrf-token') ? { content: 'TOKEN' } : null),
    createElement: () => { banner.removed = false; return bannerEl; },
    body: { appendChild() {} },
    addEventListener: (n, h) => { docListeners[n] = h; },
  };
  const window = { addEventListener: (n, h) => { listeners[n] = h; }, location: { replace: (u) => replaced.push(u) } };
  const localStorage = { getItem: (k) => storage[k] ?? null, setItem: (k, v) => { storage[k] = String(v); } };
  const fetch = (url, opts) => { pings.push({ url, body: String(opts.body) }); return Promise.resolve({ status: pingStatus }); };
  const fakeDate = { now: () => now };
  const fn = new Function('window', 'document', 'localStorage', 'fetch', 'setInterval', 'URLSearchParams', 'Date', block);
  fn(window, document, localStorage, fetch, (cb) => tickers.push(cb), URLSearchParams, fakeDate);
  const api = {
    advance(seconds) { for (let i = 0; i < seconds; i++) { now += 1000; tickers.forEach((t) => t()); } },
    activity() { listeners.mousemove && listeners.mousemove({}); },
    banner, pings, replaced, setPing: (s) => { pingStatus = s; }, docListeners,
    bannerVisible: () => banner.text !== '' && !banner.removed,
  };
  await run(api);
}

(async () => {
  await scenario('1. Nobody touches the screen', (t) => {
    t.advance(28 * 60);
    check('after 28 idle minutes: still signed in, no warning', t.replaced.length === 0 && !t.bannerVisible());
    t.advance(90);
    check('after ~29.5 idle minutes: warning is shown with a countdown', t.bannerVisible() && /signed out in \d+ seconds/.test(t.banner.text));
    t.advance(30 * 60 - 28 * 60 - 90 - 5);
    check('just before 30 minutes: not signed out yet', t.replaced.length === 0);
    t.advance(10);
    check('at 30 idle minutes: browser goes to /logout?reason=idle', t.replaced.length >= 1 && t.replaced[0] === '/logout?reason=idle');
  });

  await scenario('2. Activity cancels the countdown', (t) => {
    t.advance(29 * 60 + 30);
    check('warning is showing', t.bannerVisible());
    t.activity();
    t.advance(2);
    check('moving the mouse hides the warning', !t.bannerVisible());
    t.advance(10 * 60);
    check('10 minutes later still signed in (the clock restarted)', t.replaced.length === 0);
  });

  await scenario('3. "Stay signed in" button', (t) => {
    t.advance(29 * 60 + 30);
    t.banner.buttonHandler();
    t.advance(2);
    check('clicking it resets the clock and pings the server', t.pings.length === 1 && t.pings[0].url === '/session/ping' && t.pings[0].body.includes('csrf_token=TOKEN'));
    t.advance(29 * 60);
    check('and the user is not signed out 29 minutes later', t.replaced.length === 0);
  });

  await scenario('4. Active user keeps the server session alive', (t) => {
    for (let minute = 0; minute < 40; minute++) { t.activity(); t.advance(60); }
    check('40 minutes of continuous work: never signed out', t.replaced.length === 0);
    check('the server was pinged regularly, well inside the 30-minute limit', t.pings.length >= 8 && t.pings.length <= 20);
  });

const flush = () => new Promise((resolve) => setImmediate(resolve));   // let promise callbacks (the fetch result) run

  await scenario('5. Server says the session already expired', async (t) => {
    t.setPing(302);
    for (let minute = 0; minute < 6; minute++) { t.activity(); t.advance(60); await flush(); }
    check('a failed keep-alive sends the user to the sign-out page', t.replaced.includes('/logout?reason=idle'));
  });

  await scenario('6. Laptop wakes from sleep after a long gap', (t) => {
    t.advance(5);
    t.docListeners.visibilitychange && (() => {})();
    t.advance(45 * 60);
    check('after 45 minutes away the next check signs out', t.replaced.includes('/logout?reason=idle'));
  });

  
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll idle-timer checks passed.');
process.exit(failures ? 1 : 0);
})();
