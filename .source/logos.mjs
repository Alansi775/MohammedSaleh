/* ===================================================================
   Logos in, one shape out.

   The marks come from seven different places: a WordPress upload, a
   shop theme, an inline SVG lifted out of a page, a brand file. They
   are different sizes, different aspect ratios, different colours,
   and several carry a background. Put side by side as they are, they
   look like a classified ads page.

   So none of them is used as a picture. Each is reduced to a shape —
   alpha only, trimmed to its own ink, written white — and the page
   paints that shape in whatever colour it wants. One colour, one
   optical weight, and no logo bringing its own background with it.

   Alpha comes from the file where the file has it, and from darkness
   where it does not: a mark screenshotted off a white page is black
   ink on white, and the ink is the shape.

   Run by hand when a logo changes. The result is committed.

       node .source/logos.mjs <source-dir>
=================================================================== */

import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import np from 'node:path';

const SRC = process.argv[2];
const OUT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', 'assets', 'logos');
const H   = 128;                     /* exported height; shown at a quarter of it */

/* file, output name, and whether the file's own alpha is the shape */
const JOBS = [
  { file: 'meta.svg',          name: 'meta',         alpha: true  },
  { file: 'iotrocop.svg',      name: 'iotrocop',     alpha: true  },
  { file: 'luma.png',          name: 'luma',         alpha: true  },
  { file: 'msgone-mark.png',   name: 'msgone',       alpha: false },
  { file: 'ytubio.png',        name: 'ytubio',       alpha: true  },
  { file: 'almutlaq.png',      name: 'almutlaq',     alpha: true  },
  { file: 'labcihazlari.png',  name: 'labcihazlari', alpha: true  }
  /* okatanarge.com is a parked domain: no site, no mark, and a link
     to a hosting company's placeholder page helps nobody. */
];

const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };

mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const p = await (await b.newContext()).newPage();
await p.goto('about:blank');

for (const job of JOBS) {
  const file = np.join(SRC, job.file);
  const data = `data:${MIME[np.extname(job.file)]};base64,` +
               readFileSync(file).toString('base64');

  const out = await p.evaluate(async ({ data, alpha, H }) => {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = data; });

    /* draw big, so the trim is accurate and the downscale is clean */
    const w0 = img.naturalWidth || 1200, h0 = img.naturalHeight || 400;
    const s = Math.min(1600 / w0, 600 / h0, 4);
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!alpha) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(img, 0, 0, c.width, c.height);

    const px = g.getImageData(0, 0, c.width, c.height);
    const d = px.data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let i = 0, n = d.length; i < n; i += 4) {
      /* the shape is the file's alpha, or the ink on the page */
      const a = alpha ? d[i + 3]
                      : 255 - (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114);
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = a < 10 ? 0 : a;
      if (d[i + 3] > 24) {
        const q = i / 4, x = q % c.width, y = (q / c.width) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return null;
    g.putImageData(px, 0, 0);

    const tw = x1 - x0 + 1, th = y1 - y0 + 1;
    const o = document.createElement('canvas');
    o.height = H; o.width = Math.max(1, Math.round(tw * H / th));
    const og = o.getContext('2d');
    og.imageSmoothingQuality = 'high';
    og.drawImage(c, x0, y0, tw, th, 0, 0, o.width, o.height);
    return { url: o.toDataURL('image/png'), w: o.width, h: o.height, ratio: +(tw / th).toFixed(2) };
  }, { data, alpha: job.alpha, H });

  if (!out) { console.log(`${job.name.padEnd(14)} nothing to trim`); continue; }
  const png = Buffer.from(out.url.split(',')[1], 'base64');
  writeFileSync(np.join(OUT, job.name + '.png'), png);
  console.log(`${job.name.padEnd(14)} ${String(out.w).padStart(4)}x${out.h}  ` +
              `ratio ${out.ratio}  ${(png.length / 1024).toFixed(1)} KB`);
}
await b.close();
