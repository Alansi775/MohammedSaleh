/* The reel's clock runs on its own.
 *
 * The bug this catches: the turn only started once the pointer
 * touched the rail, because what told the clock the section was on
 * screen was an observer, and an observer that has not fired yet
 * leaves a stale answer behind. Nothing errored; the marks simply
 * sat still, and it looked like a design that had no countdown.
 *
 * So: load, scroll the section into view, touch nothing, and watch
 * the mark fill and the rail move on by itself.
 */
let last = 0;
import { chromium } from 'playwright';
import { readFileSync, existsSync, statSync } from 'node:fs';
import np from 'node:path';
const ROOT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', '..');
const TYPE = { '.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json',
  '.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2' };
const b = await chromium.launch();
const p = await (await b.newContext({ viewport:{width:1440,height:900} })).newPage();
p.on('console', m => { if (m.type()==='error') console.log('console:', m.text()); });
await p.route('**/*', async r => {
  const u = new URL(r.request().url());
  if (!/local\.test/.test(u.host)) return r.abort();
  const f = np.join(ROOT, decodeURIComponent(u.pathname));
  if (!existsSync(f) || statSync(f).isDirectory()) return r.fulfill({ status:404, body:'no' });
  r.fulfill({ status:200, contentType: TYPE[np.extname(f)] || 'text/plain', body: readFileSync(f) });
});
await p.goto('http://local.test/index.html', { waitUntil:'networkidle' });
await p.evaluate(()=> document.querySelector('#demos').scrollIntoView());
const read = () => p.evaluate(() => {
  const d = document.querySelector('#reelDots button.is-on');
  return { i: [...d.parentNode.children].indexOf(d), p: +d.firstElementChild.style.getPropertyValue('--p') };
});
const seen = [];
for (const ms of [600, 3000, 6000, 9000]) {
  await p.waitForTimeout(ms - last); last = ms;
  const r = await read();
  seen.push(r);
  console.log(`  ${String(ms).padStart(5)}ms  slide ${r.i}  filled ${(r.p * 100).toFixed(0)}%`);
}
await b.close();

const bad = [];
if (!(seen[1].p > seen[0].p && seen[2].p > seen[1].p))
  bad.push('the mark does not fill on its own');
if (seen[3].i === seen[0].i) bad.push('the turn ended and the rail did not move on');
console.log(bad.length ? '\n' + bad.join('\n') : '\nthe clock runs untouched, and the rail moves on by itself');
process.exit(bad.length ? 1 : 0);
