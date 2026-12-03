/* What the reel looks like, at both ends of the theme. */
import { chromium } from 'playwright';
import { readFileSync, existsSync, statSync } from 'node:fs';
import np from 'node:path';
const ROOT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', '..');
const TYPE = { '.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json',
  '.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2' };
const b = await chromium.launch();
for (const [theme, hour] of [['light',9],['dark',21]]) {
  const ctx = await b.newContext({ viewport:{width:1440,height:900}, deviceScaleFactor:2 });
  const p = await ctx.newPage();
  await p.addInitScript(h => { const R=Date; class F extends R{ constructor(...a){super(...(a.length?a:[2026,11,3,h,0,0]));} static now(){return new R(2026,11,3,h,0,0).getTime();} } window.Date=F; }, hour);
  await p.route('**/*', async r => {
    const u = new URL(r.request().url());
    if (u.host !== 'local.test') return r.continue();
    const f = np.join(ROOT, decodeURIComponent(u.pathname));
    if (!existsSync(f) || statSync(f).isDirectory()) return r.fulfill({ status:404, body:'no' });
    r.fulfill({ status:200, contentType: TYPE[np.extname(f)] || 'text/plain', body: readFileSync(f) });
  });
  await p.goto('http://local.test/index.html', { waitUntil:'networkidle' });
  await p.waitForSelector('#demos');
  await p.$eval('#demos', e => e.scrollIntoView({ block:'start' }));
  await p.waitForTimeout(1400);
  await p.screenshot({ path: `${process.argv[2]}/reel-${theme}.png` });
  console.log(theme, 'ok');
  await ctx.close();
}
await b.close();
