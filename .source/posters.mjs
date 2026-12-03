/* ===================================================================
   Video posters, made into one set.

   Five recordings from five rooms: a laboratory bench, a lawn at
   night, a factory floor, a dark interface, a desk with two phones
   on it. Different cameras, different light, different white
   balance. Dropped onto the page as they came they are five
   photographs; the page needs one set.

   So each is cut to the same frame and given the same grade — the
   saturation pulled back, the average brightness brought to a common
   level, and a gentle curve so nothing is pure black or pure white.
   The content stays what it is. Only the treatment is shared.

   A portrait recording is cut to its own shape, not centred in a
   landscape box. Centred in a landscape box it is a story — a tall
   picture with two empty columns beside it — and the row reads as
   a phone screenshot gallery. Cut to 9:16 it is simply a narrower
   slide, and the rail carries both shapes at one height.

   The stills are served from this repository, not from YouTube, so
   nothing is requested from anyone else until a visitor presses
   play.

       node .source/posters.mjs <source-dir>
=================================================================== */

import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import np from 'node:path';

const SRC = process.argv[2];
const OUT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', 'assets', 'video');

/* One height for every poster; the width follows the recording.
   That is what lets a rail hold both shapes without either of them
   having to pretend to be the other. */
const H = 720;
const WIDE = Math.round(H * 16 / 9), TALL = Math.round(H * 9 / 16);

/* id on YouTube, the project it belongs to, and whether the
   recording itself is portrait inside a 16:9 thumbnail */
const JOBS = [
  { yt: 'zpQ3U3m-QEg', name: 'emg',    portrait: true  },
  { yt: 'ygoqMg5XZ6c', name: 'drone',  portrait: true  },
  { yt: 'JvQUW6NvBrA', name: 'pcbai',  portrait: true  },
  { yt: '5tWGJeg-cWQ', name: 'yshop',     portrait: false },
  { yt: '37KYB2-55Kk', name: 'noota',     portrait: false },
  { yt: 'SxPO22OO0eE', name: 'smarthome', portrait: false },
  { yt: 'UitvurZKe0U', name: 'minibus',   portrait: false }
];

mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const p = await (await b.newContext()).newPage();
await p.goto('about:blank');

for (const job of JOBS) {
  const file = np.join(SRC, `${job.yt}-maxresdefault.jpg`);
  const data = 'data:image/jpeg;base64,' + readFileSync(file).toString('base64');

  const out = await p.evaluate(async ({ data, portrait, H, WIDE, TALL }) => {
    const W = portrait ? TALL : WIDE;
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = data; });

    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });

    if (portrait) {
      /* YouTube centres a 9:16 recording in a 16:9 thumbnail and
         fills the sides with a blurred copy. Take the recording
         back out of the middle, and keep only that. */
      const vw = Math.round(img.naturalHeight * 9 / 16);
      const vx = Math.round((img.naturalWidth - vw) / 2);
      g.drawImage(img, vx, 0, vw, img.naturalHeight, 0, 0, W, H);
    } else {
      g.drawImage(img, 0, 0, W, H);
    }

    /* ---- the shared grade -------------------------------------
       Saturation back, then the average brightness moved to one
       level for all five by gamma rather than by adding light,
       which would flatten the night shot into fog. */
    const px = g.getImageData(0, 0, W, H), d = px.data;
    const SAT = .74, TARGET = .42;

    let sum = 0;
    for (let i = 0; i < d.length; i += 4)
      sum += (d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722) / 255;
    const mean = sum / (d.length / 4);
    /* Pull toward the common level, do not force it. A dark
       interface is dark on purpose, and dragging its average up to
       meet a daylight photograph turns a deliberate design into
       grey fog. Move part of the way, and never past these bounds. */
    const PULL = .45;
    const raw = Math.log(TARGET) / Math.log(Math.max(.04, Math.min(.96, mean)));
    const gamma = Math.max(.74, Math.min(1.3, 1 + (raw - 1) * PULL));

    for (let i = 0; i < d.length; i += 4) {
      const lum = d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722;
      for (let k = 0; k < 3; k++) {
        let v = (lum + (d[i + k] - lum) * SAT) / 255;
        v = Math.pow(Math.max(0, Math.min(1, v)), gamma);
        v = v + (v - .5) * .10;                     /* a little contrast */
        v = .035 + v * .945;                        /* no pure black, no pure white */
        d[i + k] = Math.max(0, Math.min(255, Math.round(v * 255)));
      }
    }
    g.putImageData(px, 0, 0);
    return { url: c.toDataURL('image/jpeg', .82),
             mean: +mean.toFixed(3), gamma: +gamma.toFixed(2) };
  }, { data, portrait: job.portrait, H, WIDE, TALL });

  const bin = Buffer.from(out.url.split(',')[1], 'base64');
  writeFileSync(np.join(OUT, job.name + '.jpg'), bin);
  console.log(`${job.name.padEnd(9)} ${job.portrait ? '9:16 ' : '16:9 '} ` +
              `was ${out.mean}  gamma ${out.gamma}  ${(bin.length / 1024).toFixed(0)} KB`);
}
await b.close();
