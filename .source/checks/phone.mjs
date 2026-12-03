/* The page on a phone, where most of it is read.
 *
 * Three things that were wrong and are easy to get wrong again:
 * a slide wider than the screen (which loses its rounded corners
 * and its neighbours, the two things that made it a card), the row
 * of marks wrapping into a ragged two-then-three-then-two, and the
 * drawing composed for a desk running off both edges.
 */
import { chromium, devices } from 'playwright';
import { readFileSync, existsSync, statSync } from 'node:fs';
import np from 'node:path';
const ROOT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', '..');
const TYPE = { '.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json',
  '.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2' };
const b = await chromium.launch();
const p = await (await b.newContext({ ...devices['iPhone 14 Pro'] })).newPage();
await p.route('**/*', async r => {
  const u = new URL(r.request().url());
  if (!/local\.test/.test(u.host)) return r.abort();
  const f = np.join(ROOT, decodeURIComponent(u.pathname));
  if (!existsSync(f) || statSync(f).isDirectory()) return r.fulfill({ status:404, body:'no' });
  r.fulfill({ status:200, contentType: TYPE[np.extname(f)] || 'text/plain', body: readFileSync(f) });
});
await p.goto('http://local.test/index.html', { waitUntil:'networkidle' });
const bad = [];
const W = await p.evaluate(() => innerWidth);

const wide = await p.$$eval('.reel .vid', (els, W) =>
  els.map(e => Math.round(e.getBoundingClientRect().width)).filter(w => w > W - 8), W);
console.log(`screen ${W}px — ${wide.length ? 'FAIL' : 'ok  '} slides fit`);
if (wide.length) bad.push(`${wide.length} slide(s) wider than the screen: ${wide.join(', ')}`);

/* two columns, every mark in a cell of its own */
const cols = await p.$eval('.orgs', e =>
  getComputedStyle(e).gridTemplateColumns.split(' ').length);
console.log(`  ${cols === 2 ? 'ok  ' : 'FAIL'} the marks stand in two columns (${cols})`);
if (cols !== 2) bad.push('the row of marks is not in a grid on a phone, so it wraps ragged');

/* and the drawing inside its frame */
const td = await p.$('.td');
await p.evaluate(() => { const e = document.querySelector('.td');
  scrollTo(0, e.getBoundingClientRect().top + scrollY + e.offsetHeight * .8); });
await p.waitForTimeout(600);
const edge = await p.evaluate(() => {
  const c = document.querySelector('.td canvas');
  const g = c.getContext('2d');
  const d = g.getImageData(0, 0, c.width, c.height).data;
  /* ink in the leftmost and rightmost column of the frame means the
     drawing is being cut off by the screen rather than framed by it */
  let hit = 0;
  for (let y = 0; y < c.height; y++)
    for (const x of [0, 1, c.width - 2, c.width - 1]) {
      const i = (y * c.width + x) * 4;
      if (d[i + 3] > 12 && Math.abs(d[i] - d[i + 2]) + d[i + 1] > 40) hit++;
    }
  return hit;
});
console.log(`  ${edge < 20 ? 'ok  ' : 'FAIL'} the drawing keeps off the edges (${edge} px of ink)`);
if (edge >= 20) bad.push('the drawing runs off the side of the screen');

await b.close();
console.log(bad.length ? '\n' + bad.join('\n') : '\nthe phone is served the same page, at its own size');
process.exit(bad.length ? 1 : 0);
