/* One frame, supplied as a screenshot of the player, cut out of the
   player's furniture and given the same grade as the rest. */
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const SRC = process.argv[2], OUT = process.argv[3];
const data = 'data:image/png;base64,' + readFileSync(SRC).toString('base64');
const b = await chromium.launch();
const p = await (await b.newContext()).newPage();
await p.goto('about:blank');
const out = await p.evaluate(async ({ data }) => {
  const img = new Image();
  await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = data; });
  const s = img.naturalWidth / 2940;              /* the shot was measured at this width */
  const c = document.createElement('canvas');
  const H = 720, W = 1280;
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });

  /* the player's own two preview thumbnails sit over the frame; the
     ground behind them is flat black, so they are simply covered */
  const tmp = document.createElement('canvas');
  tmp.width = img.naturalWidth; tmp.height = img.naturalHeight;
  const tg = tmp.getContext('2d', { willReadFrequently: true });
  tg.drawImage(img, 0, 0);
  tg.fillStyle = '#000';
  tg.fillRect(1780 * s, 1540 * s, 140 * s, 150 * s);
  tg.fillRect(2780 * s, 1540 * s, 160 * s, 150 * s);

  /* and the title bar above and the controls below are cropped away */
  const cy = 986 * s, ch = 1360 * s, cw = ch * 16 / 9;
  g.drawImage(tmp, (img.naturalWidth - cw) / 2, cy - ch / 2, cw, ch, 0, 0, W, H);

  const px = g.getImageData(0, 0, W, H), d = px.data;
  const SAT = .74, TARGET = .42, PULL = .45;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4)
    sum += (d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722) / 255;
  const mean = sum / (d.length / 4);
  const raw = Math.log(TARGET) / Math.log(Math.max(.04, Math.min(.96, mean)));
  const gamma = Math.max(.74, Math.min(1.3, 1 + (raw - 1) * PULL));
  for (let i = 0; i < d.length; i += 4) {
    const lum = d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722;
    for (let k = 0; k < 3; k++) {
      let v = (lum + (d[i + k] - lum) * SAT) / 255;
      v = Math.pow(Math.max(0, Math.min(1, v)), gamma);
      v = v + (v - .5) * .10;
      v = .035 + v * .945;
      d[i + k] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }
  g.putImageData(px, 0, 0);
  return { url: c.toDataURL('image/jpeg', .82), mean: +mean.toFixed(3), gamma: +gamma.toFixed(2) };
}, { data });
const bin = Buffer.from(out.url.split(',')[1], 'base64');
writeFileSync(OUT, bin);
console.log(`mean ${out.mean}  gamma ${out.gamma}  ${(bin.length / 1024).toFixed(0)} KB`);
await b.close();
