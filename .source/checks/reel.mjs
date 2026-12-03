/* The reel goes round, both ways.
 *
 * The looping is a copy of the set on each side and a silent jump
 * back when the scroller wanders into one. If the jump is wrong the
 * reel does not throw — it quietly stops at an end, or lands on the
 * wrong slide, and nobody notices until they try it.
 */
import { chromium } from 'playwright';
import { readFileSync, existsSync, statSync } from 'node:fs';
import np from 'node:path';
const ROOT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', '..');
const TYPE = { '.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json',
  '.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2' };
const b = await chromium.launch();
const p = await (await b.newContext({ viewport:{width:1440,height:900} })).newPage();
await p.route('**/*', async r => {
  const u = new URL(r.request().url());
  if (/youtube|ytimg/.test(u.host)) return r.abort();
  if (u.host !== 'local.test') return r.continue();
  const f = np.join(ROOT, decodeURIComponent(u.pathname));
  if (!existsSync(f) || statSync(f).isDirectory()) return r.fulfill({ status:404, body:'no' });
  r.fulfill({ status:200, contentType: TYPE[np.extname(f)] || 'text/plain', body: readFileSync(f) });
});
await p.goto('http://local.test/index.html', { waitUntil:'networkidle' });
await p.$eval('#demos', e => e.scrollIntoView({ block:'center' }));
await p.waitForTimeout(900);
const n = await p.$eval('#reel', e => +e.dataset.n);
console.log(`${n} demos, ${await p.$$eval('#reel > li', l => l.length)} slides with the copies`);
const dot = () => p.$$eval('#reelDots button', bs => bs.findIndex(b => b.classList.contains('is-on')));
const seen = [];
for (let i = 0; i < n * 2 + 2; i++) {
  seen.push(await dot());
  await p.click('#reelNext');
  await p.waitForTimeout(650);
}
console.log('forward :', seen.join(' '));
const back = [];
for (let i = 0; i < n + 2; i++) {
  back.push(await dot());
  await p.click('#reelPrev');
  await p.waitForTimeout(650);
}
console.log('backward:', back.join(' '));
const bad = [];
if (new Set(seen).size !== n) bad.push(`forward visited ${new Set(seen).size} of ${n}`);
if (new Set(back).size !== n) bad.push(`backward visited ${new Set(back).size} of ${n}`);
if (seen.includes(-1) || back.includes(-1)) bad.push('lost track of which one is in the middle');
await b.close();
console.log(bad.length ? '\n' + bad.join('\n') : '\nit goes round, both ways');
process.exit(bad.length ? 1 : 0);
