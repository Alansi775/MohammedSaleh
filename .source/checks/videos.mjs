/* Every project that declares a video: the still is there, the
 * button renders, and pressing it puts a player in the same box.
 *
 * The failure this catches is silent. A missing still leaves a
 * coloured rectangle with a play badge on it, which looks like a
 * design choice until someone clicks it.
 */
import { chromium } from 'playwright';
import { readFileSync, existsSync, statSync } from 'node:fs';
import np from 'node:path';
const ROOT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', '..');
const TYPE = { '.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json',
  '.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2' };
const b = await chromium.launch();
const p = await (await b.newContext({ viewport:{width:1440,height:1000}, deviceScaleFactor:2 })).newPage();
const bad = [];
let played = false;        /* after this, reaching YouTube is the point */
p.on('response', r => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url().split('/').pop()}`); });
await p.route('**/*', async r => {
  const u = new URL(r.request().url());
  /* nothing may reach YouTube before a click */
  if (/youtube|ytimg|googlevideo/.test(u.host)) {
    if (!played) bad.push('called out to ' + u.host + ' before anyone pressed play');
    return r.abort();
  }
  if (u.host !== 'local.test') return r.continue();
  const f = np.join(ROOT, decodeURIComponent(u.pathname));
  if (!existsSync(f) || statSync(f).isDirectory()) return r.fulfill({ status:404, body:'no' });
  r.fulfill({ status:200, contentType: TYPE[np.extname(f)] || 'text/plain', body: readFileSync(f) });
});
await p.goto('http://local.test/index.html', { waitUntil:'networkidle' });
await p.waitForTimeout(900);

/* Bring each one into view first: a still that has not been
   reached yet is not a still that is missing. */
for (const el of await p.$$('.vid')) { await el.scrollIntoViewIfNeeded(); await p.waitForTimeout(150); }
await p.waitForTimeout(500);

const vids = await p.$$eval('.vid', els => els.map(e => ({
  yt: e.dataset.yt,
  loaded: !!(e.querySelector('img')?.naturalWidth),
  src: e.querySelector('img')?.getAttribute('src')
})));
console.log(`${vids.length} demos`);
for (const v of vids) {
  if (!v.loaded) bad.push(`still missing: ${v.src}`);
  console.log(`  ${v.loaded ? 'ok  ' : 'FAIL'} ${v.yt}  ${v.src}`);
}

/* and the swap */
const first = await p.$('.vid');
await first.scrollIntoViewIfNeeded();
played = true;
await first.click();
await p.waitForTimeout(400);
const became = await p.$$eval('iframe.vid--on', f => f.length);
if (became !== 1) bad.push('pressing play did not put a player in the box');
else console.log('  ok   pressing play swaps in the player');

await b.close();
console.log(bad.length ? '\n' + bad.join('\n') : '\nstills all present, nothing called out early');
process.exit(bad.length ? 1 : 0);
