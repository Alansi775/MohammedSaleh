#!/usr/bin/env node
/* ===================================================================
   STL / OBJ  ->  a compact edge model the teardown can draw.

   This is authoring, not a build step: it is run by hand when a part
   is added, and the JSON it writes is committed. The site still has
   no build.

   What it keeps is what a technical line drawing keeps:

     - hard edges: a boundary, or a crease where the two faces meet
       at more than `--angle` degrees. These are drawn always.
     - every other edge is kept only with the normals of its two
       faces, so the renderer can decide each frame whether it is on
       the silhouette. That is what makes a turned surface read as
       round from any angle instead of showing a fixed set of seams.

   Usage:
     node .source/mesh-to-edges.mjs in.stl models/motor.json \
          [--size 100] [--angle 24] [--zup] [--max-edges 24000]
=================================================================== */

import fs from 'fs';

const [, , IN, OUT, ...rest] = process.argv;
if (!IN || !OUT) {
  console.error('usage: mesh-to-edges.mjs <in.stl|in.obj> <out.json> [--size N] [--angle D] [--zup] [--max-edges N]');
  process.exit(1);
}
const flag = (name, d) => {
  const i = rest.indexOf('--' + name);
  return i < 0 ? d : (rest[i + 1] !== undefined && !rest[i + 1].startsWith('--') ? +rest[i + 1] : true);
};
const SIZE  = +flag('size', 100);
/* `--raw k` keeps the part in its own coordinates, scaled by k and
   not re-centred. Parts of one assembly must share a frame: fitting
   each to a box of its own would put the magnets and the bell at the
   same size and destroy the fit between them. */
const RAW   = flag('raw', false);
const ANGLE = +flag('angle', 24);
const ZUP   = !!flag('zup', false);
const MAXE  = +flag('max-edges', 24000);

/* ----------------------------------------------------------- read */
function readSTL(buf) {
  const ascii = buf.slice(0, 256).toString('latin1').trim().toLowerCase().startsWith('solid') &&
                buf.slice(0, 1024).toString('latin1').includes('facet');
  const tri = [];
  if (ascii) {
    const nums = buf.toString('latin1').match(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g) || [];
    for (let i = 0; i + 2 < nums.length; i += 3) {
      const p = nums.slice(i, i + 3).map(l => l.trim().split(/\s+/).slice(1).map(Number));
      tri.push(p);
    }
  } else {
    const n = buf.readUInt32LE(80);
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50;
      const v = k => [buf.readFloatLE(o + 12 + k * 12),
                      buf.readFloatLE(o + 16 + k * 12),
                      buf.readFloatLE(o + 20 + k * 12)];
      tri.push([v(0), v(1), v(2)]);
    }
  }
  return tri;
}

function readOBJ(text) {
  const V = [], tri = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('v ')) V.push(line.trim().split(/\s+/).slice(1, 4).map(Number));
    else if (line.startsWith('f ')) {
      const idx = line.trim().split(/\s+/).slice(1)
        .map(t => { const i = +t.split('/')[0]; return i > 0 ? i - 1 : V.length + i; });
      /* a face of any size becomes a fan of triangles */
      for (let k = 1; k + 1 < idx.length; k++) tri.push([V[idx[0]], V[idx[k]], V[idx[k + 1]]]);
    }
  }
  return tri;
}

const raw = fs.readFileSync(IN);
let tris = IN.toLowerCase().endsWith('.obj') ? readOBJ(raw.toString('utf8')) : readSTL(raw);
if (!tris.length) { console.error('no triangles found in ' + IN); process.exit(1); }

/* ------------------------------------------- orient, centre, scale */
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (const t of tris) for (const p of t) for (let k = 0; k < 3; k++) {
  if (p[k] < lo[k]) lo[k] = p[k];
  if (p[k] > hi[k]) hi[k] = p[k];
}
const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
const mid = RAW ? [0, 0, 0] : [0, 1, 2].map(k => (lo[k] + hi[k]) / 2);
const S = RAW ? +RAW : SIZE / span;
const place = p => {
  /* print files are almost always Z-up; the world here is Y-up */
  const q = [(p[0] - mid[0]) * S, (p[1] - mid[1]) * S, (p[2] - mid[2]) * S];
  return ZUP ? [q[0], q[2], -q[1]] : q;
};
tris = tris.map(t => t.map(place));

/* ------------------------------------------------------------ weld */
const QUANT = 1e4 / (RAW ? span * S : SIZE);          /* ~0.1 % of the part, in its own units */
const key = p => p.map(v => Math.round(v * QUANT)).join(',');
const index = new Map(), V = [];
const vid = p => {
  const k = key(p);
  let i = index.get(k);
  if (i === undefined) { i = V.length / 3; index.set(k, i); V.push(p[0], p[1], p[2]); }
  return i;
};

const faces = [];
for (const t of tris) {
  const a = vid(t[0]), b = vid(t[1]), c = vid(t[2]);
  if (a === b || b === c || a === c) continue;        /* degenerate after welding */
  const u = [t[1][0]-t[0][0], t[1][1]-t[0][1], t[1][2]-t[0][2]];
  const w = [t[2][0]-t[0][0], t[2][1]-t[0][1], t[2][2]-t[0][2]];
  let n = [u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]];
  const L = Math.hypot(...n) || 1;
  n = n.map(v => v / L);
  faces.push({ i: [a, b, c], n });
}

/* ------------------------------------------------------------ edges */
const em = new Map();
for (const f of faces) {
  for (let k = 0; k < 3; k++) {
    const a = f.i[k], b = f.i[(k + 1) % 3];
    const kk = a < b ? a + '_' + b : b + '_' + a;
    let e = em.get(kk);
    if (!e) { e = { a: Math.min(a, b), b: Math.max(a, b), f: [] }; em.set(kk, e); }
    e.f.push(f.n);
  }
}

const COS = Math.cos(ANGLE * Math.PI / 180);
const out = [];
for (const e of em.values()) {
  const n0 = e.f[0], n1 = e.f[1] || e.f[0];
  const d = n0[0]*n1[0] + n0[1]*n1[1] + n0[2]*n1[2];
  const hard = e.f.length !== 2 || d < COS;
  /* An edge between two faces that are nearly coplanar can never be
     a silhouette either, so it is not worth shipping at all. */
  if (!hard && d > .9995) continue;
  out.push({ a: e.a, b: e.b, n0, n1, hard });
}

/* Keep the drawing readable and the file small: hard edges first,
   then the longest of the rest, which are the ones that carry a
   silhouette. */
const len = e => Math.hypot(V[e.a*3]-V[e.b*3], V[e.a*3+1]-V[e.b*3+1], V[e.a*3+2]-V[e.b*3+2]);
out.sort((p, q) => (q.hard - p.hard) || (len(q) - len(p)));
const kept = out.slice(0, MAXE);

/* --------------------------------------------- compact, and write */
const used = new Map(), v = [];
const remap = i => {
  let j = used.get(i);
  if (j === undefined) { j = v.length / 3; used.set(i, j); v.push(V[i*3], V[i*3+1], V[i*3+2]); }
  return j;
};
const r3 = x => Math.round(x * 1e3) / 1e3;
const r2 = x => Math.round(x * 1e2) / 1e2;
const E = [], N = [], H = [];
for (const e of kept) {
  E.push(remap(e.a), remap(e.b));
  N.push(r2(e.n0[0]), r2(e.n0[1]), r2(e.n0[2]), r2(e.n1[0]), r2(e.n1[1]), r2(e.n1[2]));
  H.push(e.hard ? 1 : 0);
}

fs.mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({
  src: IN.replace(/^.*\//, ''), size: RAW ? span * S : SIZE, angle: ANGLE,
  v: v.map(r3), e: E, n: N, h: H
}));

const hard = kept.filter(e => e.hard).length;
console.log(`${IN} -> ${OUT}
  triangles ${tris.length}   welded verts ${V.length / 3}
  edges kept ${kept.length} of ${out.length}   hard ${hard}   silhouette-only ${kept.length - hard}
  file ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
