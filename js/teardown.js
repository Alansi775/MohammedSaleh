/* ===================================================================
   THE TEARDOWN — from a forearm to a quadcopter, on one scroll axis.

   This is not a slideshow of six drawings. It is one world, drawn in
   line art, with a camera flying through it. Stations sit along the
   +X axis: the arm, the signal, the convolution stack, the
   classifier, and the aircraft at the far end. Scrolling moves the
   camera. Nothing here runs on a timer, so scrolling back up flies
   the camera backwards through the same world.

   Three ideas carry the whole file:

     1. project() is the only place 3D becomes 2D. Everything else
        speaks in world coordinates, which is why the parts stay in
        the same places no matter where the camera goes.
     2. A scene is a camera keyframe plus a world anchor. The leader
        line drawn from the words to the drawing is the projection of
        that anchor, so it genuinely points at the part being talked
        about rather than at a guessed screen position.
     3. Depth is a cue, not a trick: lines fade and thin with
        distance, so flying inside something looks like flying
        inside something.
=================================================================== */

import { loadMesh, loadHull, place, edges, Depth, occlude, strokeVisible } from './mesh.js';

const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp  = (a, b, t) => a + (b - a) * t;
const ease  = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;
const easeO = t => 1 - Math.pow(1 - t, 3);
const seg   = (p, from, to) => clamp((p - from) / (to - from));

/* A fixed pseudo-random: the same jitter every frame and every
   reload, so the drawing never shimmers under a re-render. */
const rand = (i, s = 1) => {
  const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/* ============================ THE WORLD =========================
   Stations along +X. Everything is built once, in world space.
================================================================= */
/* Three places, and they are far apart because the camera is never
   asked to see two of them at once. */
const ST = { band: 0, net: 460, air: 1600 };

/* ========================== THE FORGED PARTS ====================
   Everything in this list is a solid model, built in .source/forge
   and reduced to edges offline. They are placed in the same world
   as the hand-drawn lines and seen by the same camera; the only
   difference is that they also occlude, so what is behind them is
   not drawn.

   name / hull: files in models/. A part with no hull is drawn whole
   and blocks nothing, which is right for wires and for anything too
   thin to hide something.
================================================================= */
/* The band stands on its own now. It was drawn on a forearm with a
   hand on the end of it, and neither was good enough to earn the
   lines they cost: a limb is a tube and a hand drawn in outline is
   a hand nobody likes. The object is the object. */
const BAND = { at: [ST.band, 0, 0], scale: 1.25, ry: Math.PI / 2 };
const NETP = { at: [ST.net, 0, 0],     scale: .50 };

const FORGED = [
  { f: 'myo-pods',     hull: 'myo-pods', st: 'band', a: 0, w: 1,   at: BAND },
  { f: 'myo-sensors',  hull: null,       st: 'band', a: 1, w: .9,  at: BAND },
  { f: 'myo-links',    hull: null,       st: 'band', a: 0, w: .75, at: BAND },

  /* The network, and nothing else. It was a stack of feature maps
     and a recurrent row and a head, and all three together were a
     drawing nobody could read. Four layers of units, joined the way
     everyone already draws a network, is understood in a second —
     and then there is somewhere to take the camera. */
  { f: 'nn-rails',    hull: null,       st: 'net', a: 0, w: .4, o: .5, at: NETP },
  { f: 'nn-links',    hull: null,       st: 'net', a: 0, w: .4, o: .28, at: NETP },
  { f: 'nn-litlinks', hull: null,       st: 'net', a: 1, w: .8,  at: NETP },
  { f: 'nn-units',    hull: 'nn-units', st: 'net', a: 0, w: 1,   at: NETP },
  { f: 'nn-lit',      hull: null,       st: 'net', a: 1, w: 1.5, at: NETP }
];

/* The near plane. It used to sit at 24, which was fine while
   everything was a long way off and fatal once the camera went
   inside the network: the frames either side of the lens are three
   or four units away and were all being clipped, so the one scene
   that is supposed to feel enclosed came out looking like a tube
   seen from outside. */
const NEAR = 7;
const FOV  = 1250;

/* ---- small geometry builders. Each returns polylines, where a
   polyline is { p: [[x,y,z], ...], a: accent 0..1, w: weight } */

const ring = (cx, cy, cz, r, n = 48, axis = 'y', a = 0, w = 1) => {
  const p = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r;
    p.push(axis === 'y' ? [cx + c, cy, cz + s]
         : axis === 'x' ? [cx, cy + c, cz + s]
         :                [cx + c, cy + s, cz]);
  }
  return { p, a, w };
};

const box = (cx, cy, cz, w_, h_, d_, a = 0, w = 1) => {
  const X = w_ / 2, Y = h_ / 2, Z = d_ / 2;
  const v = [[-X,-Y,-Z],[X,-Y,-Z],[X,-Y,Z],[-X,-Y,Z],
             [-X, Y,-Z],[X, Y,-Z],[X, Y,Z],[-X, Y,Z]]
            .map(([x,y,z]) => [cx+x, cy+y, cz+z]);
  const e = [[0,1,2,3,0],[4,5,6,7,4],[0,4],[1,5],[2,6],[3,7]];
  return e.map(ix => ({ p: ix.map(i => v[i]), a, w }));
};

/* A flat plate, drawn as its outline plus a thickness skirt. The
   slabs of the convolution stack are all this shape. */
const plate = (cx, cy, cz, w_, d_, th, a = 0, w = 1) => {
  const X = w_ / 2, Z = d_ / 2;
  const corner = [[-X,-Z],[X,-Z],[X,Z],[-X,Z],[-X,-Z]];
  const o = corner.map(([x,z]) => [cx+x, cy+th/2, cz+z]);
  const u = corner.map(([x,z]) => [cx+x, cy-th/2, cz+z]);
  const out = [{ p: o, a, w }, { p: u, a, w: w * .7 }];
  for (let i = 0; i < 4; i++) out.push({ p: [o[i], u[i]], a, w: w * .7 });
  return out;
};

/* ---------------------------- the arm --------------------------
   A forearm as a run of ellipse sections, with eight electrodes
   around one band of it and a lead leaving each. */
/* --------------------------- the drone -------------------------
   Built around its own station so it can be exploded by a single
   scalar: every polyline carries an `ex` vector, the direction it
   travels when the aircraft comes apart.
================================================================= */
function buildDrone() {
  const g = [];
  const X = ST.air;
  const push = (arr, ex) => { for (const l of arr) { l.ex = ex; g.push(l); } };

  push(plate(X, 0, 0, 34, 34, 5, .25, 1.5), [0, -30, 0]);          /* body */
  push(plate(X, 3.6, 0, 20, 20, 1.6, .9, .9), [0, -14, 0]);      /* the board on it */

  const ARM = 46;
  for (let i = 0; i < 4; i++) {
    const a  = Math.PI / 4 + i * Math.PI / 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    push([{ p: [[X + dx*13, 0, dz*13], [X + dx*ARM, 0, dz*ARM]], a: .2, w: 1.6 },
          { p: [[X + dx*13, -3, dz*13], [X + dx*ARM, -3, dz*ARM]], a: .2, w: 1 }],
         [dx * 34, 0, dz * 34]);

    const mx = X + dx * ARM, mz = dz * ARM;
    const m = [];
    for (const yy of [0, 5.2]) m.push(ring(mx, yy, mz, 6, 30, 'y', .2, yy === 5.2 ? 1 : .6));
    for (let s = 0; s < 6; s++) {
      const t = s / 6 * Math.PI * 2;
      m.push({ p: [[mx + Math.cos(t)*6, 0, mz + Math.sin(t)*6],
                   [mx + Math.cos(t)*6, 5.2, mz + Math.sin(t)*6]], a: .2, w: .4 });
    }
    m.push(ring(mx, 5.4, mz, 2.6, 20, 'y', 1, 1.1));
    push(m, [dx * 50, 22, dz * 50]);
    g.push({ prop: true, x: mx, y: 8.6, z: mz, i, ex: [dx * 54, 46, dz * 54] });
  }
  return g;
}

/* The propeller is the one thing not made of lines: each blade is
   a word, thrown out along the rotor and spun by whatever the
   scroll says the aircraft is doing. */
const BLADES = ['GESTURE', 'FLIGHT'];

/* ============================== SCENES ==========================
   at:    where on the runway this scene's words are fully present
   cam:   the camera at that moment
   look:  the world point the leader line is drawn to
================================================================= */
const SCENES = [
  /* Four beats, and no more. There were eight: a limb, a hand, a
     window of signal, a convolution stack, a recurrent row, a head,
     and the aircraft twice. Every one of them was true and the
     whole was tiring — and a section that tires you is taking more
     from the page than it gives it.

     at:   where on the runway this scene's words are fully present
     eye:  where the camera stands
     look: what it is pointing at
     tip:  where the leader line lands, when that is not the same
     roll: the tilt of the horizon, the only angle set by hand
     ox:   how far right of centre the subject is framed */
  /* Looking roughly along the band's own axis. From the side it is
     four rounded plates in a row; from here it is a ring of eight,
     which is the only thing about it worth a scene. */
  { at: .130, eye: [ST.band - 300, 150, -125], look: [ST.band + 10, 0, 0], roll: .05, zoom: 1, ox: .18 },
  { at: .400, eye: [ST.net - 180, 230, -1080], look: [ST.net + 390, 0, 0], roll: -.04, zoom: 1, ox: .19,
    tip: [ST.net, 120, 0] },
  { at: .660, eye: [ST.net + 330,  14,  -26], look: [ST.net + 980, 2, 8], roll: -.04, zoom: 1, ox: .13,
    tip: [ST.net + 520, 100, 0] },
  { at: .900, eye: [ST.air + 56, 108, -182], look: [ST.air, 2, 0],        roll: 0,   zoom: 1.05, ox: .15 }
];

/* The detours between them. Zero at both ends, so every scene is
   still arrived at exactly as written. */
const BEND = [
  { roll: -.34, lift: 110, side:  90 },
  { roll:  .30, lift: -60, side: -70 },
  { roll: -.40, lift: 170, side: 110 }
];

export function initTeardown(root) {
  if (!root) return;
  const cv    = root.querySelector('.td__c');
  const ctx   = cv.getContext('2d');
  const cards = [...root.querySelectorAll('.td__s')];
  const bar   = root.querySelector('.td__bar i');
  const lead  = root.querySelector('.td__lead');
  const wrap  = root.querySelector('.td__w');

  /* Every line carries the station it belongs to. Without this the
     camera sees the whole world at once — the arm, a hundred metres
     wide, lying across the aircraft — because nothing in a line
     drawing occludes anything else. A station fades in as its scene
     approaches and out as the camera leaves it, so each stop in the
     flight is its own frame while the geometry stays one world. */
  const tag = (arr, st) => { for (const l of arr) l.st = st; return arr; };
  const WORLD = [...tag(buildDrone(), 'air')];

  /* The forged parts load after the page does. Until they arrive
     the section still draws — the limb, the signal and the
     aircraft are lines and need nothing — and each part joins the
     drawing as it lands. */
  const SOLID = [];
  Promise.all(FORGED.map(async d => {
    const [mesh, hull] = await Promise.all([
      loadMesh(`models/${d.f}.json`),
      d.hull ? loadHull(`models/${d.hull}-hull.json`) : null
    ]);
    SOLID.push({ ...d, mesh, hull, pl: place(d.at) });
    frame();
  })).catch(e => console.warn('teardown models:', e.message));

  /* which station each scene is standing in */
  const AT_ST = ['band', 'net', 'net', 'air'];

  function stations(t) {
    const v = { band: 0, net: 0, air: 0 };
    const HOLD = .024;
    SCENES.forEach((s, i) => {
      const prev = i ? (SCENES[i-1].at + s.at) / 2 : -.2;
      const next = i < SCENES.length - 1 ? (s.at + SCENES[i+1].at) / 2 : 1.4;
      const on = seg(t, prev, s.at - HOLD) * (1 - seg(t, s.at + HOLD, next));
      v[AT_ST[i]] = Math.max(v[AT_ST[i]], easeO(on));
    });
    return v;
  }

  let W = 0, H = 0, DPR = 1, raf = 0;
  /* One depth buffer, rebuilt on resize. Three pixels is plenty:
     it is deciding whether a line is inside a solid, and being a
     little generous about that costs nothing. */
  let depth = Depth(1, 1, 3);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------ the camera ------------------------
     The camera is never aimed by hand. Each scene says where it
     stands and what it looks at; the yaw and pitch that put that
     point in frame are solved for. Hand-written angles were how
     the aircraft ended up off the bottom of the screen, and they
     would have gone wrong again on every change of layout. */
  function cameraAt(t) {
    const last = SCENES.length - 1;
    const u = clamp((t - SCENES[0].at) / (SCENES[last].at - SCENES[0].at)) * last;
    const i = Math.min(Math.floor(u), last - 1);
    const f = clamp(u - i), e = ease(f);
    const A = SCENES[i], B = SCENES[i + 1], b = BEND[i] || { roll: 0, lift: 0, side: 0 };
    const bump = Math.sin(f * Math.PI);

    const eye = [lerp(A.eye[0], B.eye[0], e) + b.side * bump,
                 lerp(A.eye[1], B.eye[1], e) + b.lift * bump,
                 lerp(A.eye[2], B.eye[2], e)];
    const look = [lerp(A.look[0], B.look[0], e),
                  lerp(A.look[1], B.look[1], e),
                  lerp(A.look[2], B.look[2], e)];

    const dx = look[0] - eye[0], dy = look[1] - eye[1], dz = look[2] - eye[2];
    const r = Math.hypot(dx, dz) || 1e-4;
    return {
      x: eye[0], y: eye[1], z: eye[2],
      yaw:   -Math.atan2(dx, dz),
      pitch: -Math.atan2(dy, r),
      roll:  lerp(A.roll, B.roll, e) + b.roll * bump,
      /* A narrow frame has no room beside the drawing, so the
         framing offset collapses and the camera stands further
         off — otherwise every scene is a close-up of one corner.

         How much further is a ratio, not a step. The scenes were
         composed on a frame about 1100 wide; on a phone a third of
         that, so the aircraft takes the same share of the frame it
         takes on a desk. A fixed step is what left it running off
         both edges, because a step cannot tell 860 from 390. */
      zoom:  lerp(A.zoom, B.zoom, e) * lerp(1, .88, bump) * fit(),
      ox:    lerp(A.ox, B.ox, e) * (W < 860 ? 0 : 1)
    };
  }

  const fit = () => Math.min(1, Math.max(.3, (W - 40) / 1100));

  function project(pt, c) {
    const x = pt[0] - c.x, y = pt[1] - c.y, z = pt[2] - c.z;
    const cy = Math.cos(-c.yaw), sy = Math.sin(-c.yaw);
    const x1 = x * cy - z * sy;  let z1 = x * sy + z * cy;
    const cp = Math.cos(-c.pitch), sp = Math.sin(-c.pitch);
    const y1 = y * cp - z1 * sp; z1 = y * sp + z1 * cp;
    const cr = Math.cos(-c.roll), sr = Math.sin(-c.roll);
    const x2 = x1 * cr - y1 * sr, y2 = x1 * sr + y1 * cr;
    const k = FOV * c.zoom / z1;
    /* In Arabic the words move to the right edge, so the whole
       drawing has to move to the left one. Mirroring the framing
       offset is all that takes — the world itself is untouched,
       because a schematic is not a sentence and does not flip. */
    const ox = (c.ox || 0) * (document.documentElement.dir === 'rtl' ? -1 : 1);
    return { x: W * (.5 + ox) + x2 * k, y: H / 2 - y2 * k, k, z: z1 };
  }

  /* One endpoint behind the lens is the common case when flying
     through something. Clip the segment at the near plane instead
     of dropping it, or the drawing tears as the camera passes. */
  function clipped(a, b) {
    if (a.z >= NEAR && b.z >= NEAR) return [a, b];
    if (a.z <  NEAR && b.z <  NEAR) return null;
    const near = a.z >= NEAR ? a : b, far = a.z >= NEAR ? b : a;
    const t = (near.z - NEAR) / (near.z - far.z);
    const m = { x: lerp(near.x, far.x, t), y: lerp(near.y, far.y, t), k: near.k, z: NEAR };
    return a.z >= NEAR ? [a, m] : [m, b];
  }

  /* --------------------------- drawing ------------------------ */
  function draw(t, present, flip) {
    const c = cameraAt(t);
    ctx.clearRect(0, 0, W, H);

    /* The teardown paints its own night. It arrives as a diagonal
       and takes the frame with it — the one moment on the page
       where the colour changes under you. */
    ctx.save();
    if (flip < 1) {
      const cut = -H + easeO(flip) * (W + 2 * H);
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(cut, 0); ctx.lineTo(cut - H, H); ctx.lineTo(0, H);
      ctx.closePath(); ctx.clip();
    }
    ctx.fillStyle = getComputedStyle(root).getPropertyValue('--td-bg').trim() || '#07090c';
    ctx.fillRect(0, 0, W, H);

    const S   = getComputedStyle(root);
    const ACC = S.getPropertyValue('--td-accent').trim() || '#2997ff';
    const DIM = S.getPropertyValue('--td-line').trim()   || 'rgb(220,231,244)';

    /* the aircraft comes apart on the way out of scene 0, and goes
       back together on the way into the last one */
    /* It used to come apart on the way out of the first scene and
       go back together on the way into the last. Doing it twice
       wore the trick out; now the aircraft is only ever whole, and
       the rotors are the only thing that moves. */
    const exp  = 0;
    const spin = Math.pow(seg(t, SCENES[2].at, 1), 2) * 26 + t * 1.6;

    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const vis = stations(t);
    const eye = [c.x, c.y, c.z];
    const pj = q => project(q, c);

    /* Everything solid goes into the depth buffer first, so that
       every line drawn after it — forged or hand-drawn — can be
       asked whether it is actually in front of the metal. */
    depth.clear();
    for (const d of SOLID) {
      if (!d.hull || vis[d.st] < .02) continue;
      occlude(d.hull, d.pl, depth, pj);
    }

    for (const d of SOLID) {
      const sv = vis[d.st];
      if (sv < .02) continue;
      ctx.strokeStyle = d.a > .5 ? ACC : DIM;

      if (d.mesh.balls) { drawBalls(d, c, pj, present * sv); continue; }
      edges(d.mesh, d.pl, eye, (A, B, hard) => {
        const a = pj(A), b = pj(B);
        const s = clipped(a, b);
        if (!s) return;
        const kk = Math.min(Math.max(s[0].k, .04), 3.2);
        /* A line that passes close to the lens becomes a stroke
           across the whole frame, and a handful of those is what
           made the inside of the network look broken rather than
           deep. They fade out before they get there. */
        const nf = clamp((s[0].z - 12) / 54);
        const fade  = clamp(kk / .5) * nf;
        const alpha = (d.a > .5 ? 1 : .78) * (d.o || 1) * fade * present * sv * (hard ? 1 : .8);
        if (alpha < .012) return;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = Math.max(.4, d.w * clamp(kk * 1.2, .45, 2.2));
        strokeVisible(ctx, s[0], s[1], depth);
      });
    }

    for (const l of WORLD) {
      const sv = vis[l.st];
      if (sv < .02) continue;
      if (l.prop) { drawProp(l, c, exp, spin, ACC, DIM, sv); continue; }
      const o = l.ex ? [l.ex[0] * exp, l.ex[1] * exp, l.ex[2] * exp] : null;
      const pts = l.p.map(q => project(o ? [q[0]+o[0], q[1]+o[1], q[2]+o[2]] : q, c));

      for (let i = 0; i < pts.length - 1; i++) {
        const s = clipped(pts[i], pts[i + 1]);
        if (!s) continue;
        const kk = Math.min(Math.max(s[0].k, .04), 3.2);
        /* near things are brighter and heavier; far things recede,
           and anything about to sweep past the lens leaves quietly */
        const fade  = clamp(kk / .5) * clamp((s[0].z - 12) / 54);
        const alpha = (l.a > .5 ? 1 : .34 + l.a * 1.1) * fade * present * sv;
        if (alpha < .012) continue;
        ctx.strokeStyle = l.a > .5 ? ACC : DIM;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = Math.max(.45, l.w * clamp(kk * 1.4, .5, 2.6));
        strokeVisible(ctx, s[0], s[1], depth);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /* A unit is a circle at the projection of its centre, with the
     radius the perspective gives it. Drawing the sphere it stands
     for would cost three hundred edges to arrive at the same
     circle; the hull still goes into the depth buffer, so what is
     behind a unit is still hidden by it. */
  function drawBalls(d, c, pj, present) {
    const b = d.mesh.balls;
    for (let i = 0; i < b.length; i += 4) {
      const q = pj(d.pl.m(b[i], b[i + 1], b[i + 2]));
      if (q.z < NEAR) continue;
      const rw = b[i + 3] * d.pl.scale;
      const r = rw * q.k;
      if (r < .4) continue;
      /* Test the front of the unit, not its centre. The centre is
         inside the sphere its own hull put into the depth buffer,
         so a unit tested there always loses to itself and no unit
         is ever drawn. */
      if (!depth.front(q.x, q.y, q.z - rw)) continue;
      const kk = Math.min(Math.max(q.k, .04), 3.2);
      const alpha = (d.a > .5 ? 1 : .8) * clamp(kk / .5) * clamp((q.z - 12) / 54) * present;
      if (alpha < .012) continue;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(.5, d.w * clamp(kk * 1.2, .5, 2.4));
      ctx.beginPath();
      ctx.arc(q.x, q.y, Math.min(r, Math.max(W, H) * 3), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /* The rotor, written rather than drawn. Each glyph is a point in
     world space, projected like everything else — so a blade
     foreshortens into an ellipse when the camera is low, and the
     letters scatter and fly off with the motor when the aircraft
     comes apart. */
  function drawProp(l, c, exp, spin, ACC, DIM, sv) {
    const base = spin * (l.i % 2 ? -1 : 1) + l.i * 1.1;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let blade = 0; blade < BLADES.length; blade++) {
      const word = BLADES[blade];
      /* Which way round the word goes is decided once per blade,
         from where the blade's tip lands on screen. Deciding it per
         glyph would let a word change direction halfway along
         itself as the rotor turns. */
      const a = base + blade * Math.PI;
      const tip = project([l.x + Math.cos(a) * 30 + l.ex[0] * exp, l.y + l.ex[1] * exp,
                           l.z + Math.sin(a) * 30 + l.ex[2] * exp], c);
      const hub = project([l.x + l.ex[0] * exp, l.y + l.ex[1] * exp, l.z + l.ex[2] * exp], c);
      const back = (tip.z >= NEAR && hub.z >= NEAR) && tip.x < hub.x;
      for (let i = 0; i < word.length; i++) {
        const u = word.length > 1 ? i / (word.length - 1) : 0;
        const ch = back ? word[word.length - 1 - i] : word[i];
        const rr = lerp(9, 30, u) + exp * (26 + rand(i, l.i) * 90);
        const at = t => [l.x + Math.cos(a) * t + l.ex[0] * exp,
                         l.y + l.ex[1] * exp + exp * (rand(i, l.i + 7) - .3) * 44,
                         l.z + Math.sin(a) * t + l.ex[2] * exp];
        const q = project(at(rr), c);
        if (q.z < NEAR) continue;
        /* the glyph's baseline follows the blade. Taking the angle
           from two projected points rather than from `a` is what
           keeps the word lying on the rotor disc when the camera
           is low, instead of standing up off it. */
        const q2 = project(at(rr + 2), c);
        if (q2.z < NEAR) continue;
        const size = Math.min(q.k * 4.6, 44);
        if (size < 2) continue;
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(Math.atan2(q2.y - q.y, q2.x - q.x) + (back ? Math.PI : 0));
        ctx.globalAlpha = clamp(q.k / .45) * (1 - exp * .45) * lerp(.4, 1, u) * sv;
        ctx.fillStyle = u > .72 ? ACC : DIM;
        ctx.font = '600 ' + size.toFixed(1) + 'px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------- the words ------------------------ */
  function words(t) {
    let active = 0;
    SCENES.forEach((s, i) => {
      const span = .046;
      const inn = seg(t, s.at - span, s.at - span * .25);
      const out = i === SCENES.length - 1 ? 0 : seg(t, s.at + span * .6, s.at + span * 1.3);
      const v = inn * (1 - out);
      const card = cards[i];
      if (!card) return;
      card.hidden = v <= .001;
      card.style.setProperty('--in', v.toFixed(3));
      if (v > .5) active = i;
    });
    return active;
  }

  /* The leader line: a path from the edge of the words to the
     projection of this scene's anchor. It is the reason the text
     feels attached to the drawing instead of floating over it. */
  function leader(t, active) {
    if (!lead || !wrap || W < 860) return;
    const c = cameraAt(t);
    const q = project(SCENES[active].tip || SCENES[active].look, c);
    const card = cards[active];
    const vis = card ? parseFloat(card.style.getPropertyValue('--in')) || 0 : 0;
    const r = wrap.getBoundingClientRect(), b = cv.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    const sx = rtl ? r.left - b.left - 16 : r.right - b.left + 16;
    const sy = r.top - b.top + r.height * .34;
    const ok = q.z >= NEAR && isFinite(q.x) &&
               q.x > -W * .5 && q.x < W * 1.5 && q.y > -H * .5 && q.y < H * 1.5 &&
               Math.hypot(q.x - sx, q.y - sy) > 110;
    lead.style.opacity = ok ? (vis * .95).toFixed(3) : '0';
    if (!ok) return;
    const mx = lerp(sx, q.x, .6);
    lead.setAttribute('viewBox', '0 0 ' + Math.round(W) + ' ' + Math.round(H));
    lead.querySelector('path').setAttribute('d',
      'M' + sx.toFixed(1) + ' ' + sy.toFixed(1) +
      ' C' + mx.toFixed(1) + ' ' + sy.toFixed(1) +
      ' ' + mx.toFixed(1) + ' ' + q.y.toFixed(1) +
      ' ' + q.x.toFixed(1) + ' ' + q.y.toFixed(1));
    const dot = lead.querySelector('circle');
    dot.setAttribute('cx', q.x.toFixed(1));
    dot.setAttribute('cy', q.y.toFixed(1));
  }

  function frame() {
    if (!W) return;
    if (still) { draw(.45, 1, 1); cards.forEach(c => { c.hidden = false; c.style.setProperty('--in', 1); }); return; }
    const r = root.getBoundingClientRect();
    const run = r.height - innerHeight;
    const p = clamp(-r.top / (run || 1));
    const flip = easeO(seg(p, 0, .085));
    const present = clamp(seg(p, .02, .095) * 1.2);
    draw(p, present, flip);
    leader(p, words(p));
    if (bar) bar.style.width = (p * 100).toFixed(2) + '%';
  }

  const resize = () => {
    const r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return;
    DPR = Math.min(devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    depth = Depth(W, H, 3);
    frame();
  };
  /* A sticky frame is offscreen at load, so it measures zero and
     the first buffer would be empty. The observer is what makes
     the section correct on arrival rather than on first scroll. */
  new ResizeObserver(resize).observe(cv);
  resize();

  if (still) return;
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; frame(); }); };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', resize);
}
