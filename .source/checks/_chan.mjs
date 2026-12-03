import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await (await b.newContext({ viewport:{width:1400,height:1000} })).newPage();
await p.goto('https://www.youtube.com/@mohamedsaleh-77/videos', { waitUntil:'networkidle', timeout:45000 });
await p.waitForTimeout(2500);
for (let i = 0; i < 5; i++) { await p.mouse.wheel(0, 3000); await p.waitForTimeout(900); }
const vids = await p.evaluate(() => {
  const seen = new Map();
  for (const a of document.querySelectorAll('a[href*="/watch?v="], a[href*="/shorts/"]')) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/[?&]v=([\w-]{11})|\/shorts\/([\w-]{11})/);
    if (!m) continue;
    const id = m[1] || m[2];
    const card = a.closest('ytd-rich-item-renderer, ytd-grid-video-renderer, ytm-shorts-lockup-view-model') || a.parentElement;
    const txt = (card ? card.innerText : a.innerText || '').replace(/\s+/g, ' ').trim();
    if (!seen.has(id) || txt.length > seen.get(id).length) seen.set(id, txt);
  }
  return [...seen].map(([id, t]) => ({ id, t: t.slice(0, 150) }));
});
console.log(`${vids.length} videos\n`);
for (const v of vids) console.log(`${v.id}  ${v.t}`);
await b.close();
