/* The theme follows the clock, and the button overrides it only until
 * the clock next turns over. Four cases, at a faked hour, in a real
 * browser — the whole point is what <html data-theme> is at first
 * paint, which is decided by an inline script before any module runs.
 */
import { chromium } from 'playwright';
import { readFileSync, existsSync, statSync } from 'node:fs';
import np from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;
const TYPE = { '.html':'text/html','.css':'text/css','.js':'text/javascript',
  '.json':'application/json','.png':'image/png','.jpg':'image/jpeg',
  '.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2' };

const CASES = [
  { hour: 9,  store: null,                              want: 'light', why: 'morning, nobody has touched it' },
  { hour: 21, store: null,                              want: 'dark',  why: 'night, nobody has touched it' },
  { hour: 9,  store: '"dark"',                          want: 'light', why: 'the old never-expiring value is released' },
  { hour: 9,  store: '{"v":"dark","phase":"light"}',    want: 'dark',  why: 'tapped this morning, still morning' },
  { hour: 21, store: '{"v":"dark","phase":"light"}',    want: 'dark',  why: 'tapped this morning, now night: clock wins' },
  { hour: 21, store: '{"v":"light","phase":"dark"}',    want: 'light', why: 'tapped tonight, still night' },
  { hour: 9,  store: '{"v":"light","phase":"dark"}',    want: 'light', why: 'tapped last night, now morning: clock wins' },
];

const b = await chromium.launch();
let bad = 0;
for (const c of CASES) {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await p.addInitScript(({ hour, store }) => {
    const Real = Date;
    class Faked extends Real {
      constructor(...a) { super(...(a.length ? a : [2026, 11, 3, hour, 0, 0])); }
      static now() { return new Real(2026, 11, 3, hour, 0, 0).getTime(); }
    }
    window.Date = Faked;
    try { store === null ? localStorage.removeItem('ms.theme')
                         : localStorage.setItem('ms.theme', store); } catch (e) {}
  }, c);
  await p.route('**/*', async r => {
    const u = new URL(r.request().url());
    if (u.host !== 'local.test') return r.continue();
    const f = np.join(ROOT, decodeURIComponent(u.pathname));
    if (!existsSync(f) || statSync(f).isDirectory()) return r.fulfill({ status: 404, body: 'no' });
    r.fulfill({ status: 200, contentType: TYPE[np.extname(f)] || 'text/plain', body: readFileSync(f) });
  });
  await p.goto('http://local.test/index.html', { waitUntil: 'domcontentloaded' });
  const paint = await p.evaluate(() => document.documentElement.dataset.theme);
  await p.waitForTimeout(700);                       /* let the modules run */
  const after = await p.evaluate(() => document.documentElement.dataset.theme);

  const ok = paint === c.want && after === c.want;
  if (!ok) bad++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${String(c.hour).padStart(2)}:00  ` +
              `${String(c.store).padEnd(34)} -> ${paint}/${after}  (want ${c.want})  ${c.why}`);
  await ctx.close();
}
await b.close();
console.log(bad ? `\n${bad} case(s) wrong` : '\nthe clock is in charge');
process.exit(bad ? 1 : 0);
