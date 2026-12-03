/* The marks row, in both themes: that every mask file is actually
 * there, and that the row reads at both ends of the theme.
 *
 * A missing mask does not fail loudly — the element is simply
 * blank, which looks like a gap in the layout and nothing else.
 */
import { chromium } from 'playwright';
import { readFileSync, existsSync, statSync } from 'node:fs';
import np from 'node:path';
const ROOT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', '..');
const TYPE = { '.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json',
  '.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2' };
const b = await chromium.launch();
for (const [theme, hour] of [['light', 9], ['dark', 21]]) {
  const ctx = await b.newContext({ viewport:{width:1440,height:900}, deviceScaleFactor:2 });
  const p = await ctx.newPage();
  await p.addInitScript(h => {
    const R = Date;
    class F extends R { constructor(...a){ super(...(a.length?a:[2026,11,3,h,0,0])); }
      static now(){ return new R(2026,11,3,h,0,0).getTime(); } }
    window.Date = F;
  }, hour);
  await p.route('**/*', async r => {
    const u = new URL(r.request().url());
    if (u.host !== 'local.test') return r.continue();
    const f = np.join(ROOT, decodeURIComponent(u.pathname));
    if (!existsSync(f) || statSync(f).isDirectory()) return r.fulfill({ status:404, body:'no' });
    r.fulfill({ status:200, contentType: TYPE[np.extname(f)] || 'text/plain', body: readFileSync(f) });
  });
  const miss = [];
  p.on('response', r => { if (r.status() >= 400) miss.push(r.status() + ' ' + r.url().split('/').pop()); });
  await p.goto('http://local.test/index.html', { waitUntil:'networkidle' });
  const el = await p.$('.marks');
  if (!el) { console.log(theme, 'NO .marks'); await ctx.close(); continue; }
  await el.scrollIntoViewIfNeeded(); await p.waitForTimeout(700);
  const box = await el.boundingBox();
  await p.screenshot({ path: `${process.argv[2]}/marks-${theme}.png`,
    clip: { x: 0, y: Math.max(0, box.y - 60), width: 1440, height: 260 } });
  console.log(theme, 'ok', miss.length ? 'MISSING: ' + miss.join(', ') : 'nothing 404s');
  await ctx.close();
}
await b.close();
