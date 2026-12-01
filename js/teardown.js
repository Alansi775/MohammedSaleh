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
const ST = { arm: 0, sig: 170, conv: 340, net: 520, head: 740, air: 940 };

const NEAR = 24;      /* the near plane: closer than this, a point is behind us */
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
function buildArm() {
  const g = [];

  /* The limb is a profile swept into ellipse sections: elbow, the
     belly of the flexors, the narrowing at the wrist. A tube of
     equal rings read as a pipe, which is why the first version of
     this did not look like an arm. */
  const PROF = [
    [-64,  9.0,  8.0], [-61, 15.8, 14.0],   /* the cut, closed off */
    [-56, 20.4, 18.0], [-44, 20.8, 18.2], [-32, 19.4, 17.0],
    [-20, 17.4, 15.2], [ -8, 15.4, 13.4], [  4, 13.6, 11.8],
    [ 16, 12.2, 10.5], [ 26, 11.4,  9.6], [ 34, 11.0,  9.2]
  ];
  const at = x => {                       /* the section at any x */
    for (let i = 0; i < PROF.length - 1; i++) {
      const [x0, y0, z0] = PROF[i], [x1, y1, z1] = PROF[i + 1];
      if (x <= x1 || i === PROF.length - 2) {
        const t = clamp((x - x0) / (x1 - x0));
        return [lerp(y0, y1, t), lerp(z0, z1, t)];
      }
    }
  };
  const sect = (x, w) => {
    const [ry, rz] = at(x), p = [];
    for (let j = 0; j <= 44; j++) {
      const a = j / 44 * Math.PI * 2;
      p.push([x, Math.sin(a) * ry, Math.cos(a) * rz]);
    }
    return { p, a: 0, w };
  };
  for (const [x] of PROF) g.push(sect(x, .34));
  /* the long seams: without these it is a stack of hoops */
  for (let j = 0; j < 12; j++) {
    const a = j / 12 * Math.PI * 2, p = [];
    for (let x = -61; x <= 34; x += 5) {
      const [ry, rz] = at(x);
      p.push([x, Math.sin(a) * ry, Math.cos(a) * rz]);
    }
    g.push({ p, a: 0, w: .3 });
  }

  /* ---- the hand. It is here for one reason: nobody reads a
     tapered tube as a forearm, and everybody reads a hand. It is
     drawn open, because the gesture the band is about to catch is
     the moment it stops being open. */
  /* ---- the hand.

     Drawn as outlines in the plane of the palm, not as a set of
     wireframe boxes. Boxes were tried twice and read as a stack of
     crates both times: a hand is a silhouette, and the only thing
     that makes one legible at this size is its edge. The shape is
     flat because a flat open hand is what the band is about to
     catch changing. */
  const HX = 34;
  const hand = [];

  /* a rounded outline in palm coordinates: u along the arm, v
     across it, mapped onto the plane whose normal is +y */
  const shape = (pts, lift, a, w) => hand.push({
    p: pts.map(([u, v]) => [HX + u, lift, v]), a, w
  });
  /* Each corner sweeps its own quadrant. Two of them were sweeping
     the wrong one, which gives an outline that doubles back on
     itself — it still plots as a rounded rectangle and still comes
     out wrong everywhere it is used as a shape. */
  const rrect = (u0, u1, v0, v1, r, n = 7) => {
    const out = [], C = [[u1 - r, v1 - r,  Math.PI / 2],
                         [u1 - r, v0 + r,  0],
                         [u0 + r, v0 + r, -Math.PI / 2],
                         [u0 + r, v1 - r, -Math.PI]];
    C.forEach(([cu, cv, a0]) => {
      for (let i = 0; i <= n; i++) {
        const a = a0 - i / n * Math.PI / 2;
        out.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r]);
      }
    });
    out.push(out[0]);
    return out;
  };
  /* a finger: a tapering outline with a round tip, splayed a
     little away from the middle of the hand */
  const digit = (u0, vc, len, w, splay) => {
    const out = [], n = 9;
    const at = t => [u0 + len * t, vc + splay * len * t];
    const half = t => w / 2 * (1 - .18 * t);
    for (const sgn of [1, -1]) {
      const seq = sgn === 1 ? [0, .35, .72, .9] : [.9, .72, .35, 0];
      for (const t of seq) { const [u, v] = at(t); out.push([u, v + sgn * half(t)]); }
      if (sgn === 1) {                       /* the tip */
        const [u, v] = at(1), h = half(1);
        for (let i = 0; i <= n; i++) {
          const a = Math.PI / 2 - i / n * Math.PI;
          out.push([u + Math.cos(a) * h * 1.15, v + Math.sin(a) * h]);
        }
      }
    }
    out.push(out[0]);
    return out;
  };

  const LIFT = -1;
  shape(rrect(-8, 32, -17, 17, 7), LIFT, 0, .8);              /* palm */
  const DIG = [[12.0, 30, 7.6, .07], [4.0, 34, 8.0, .015],
               [-4.2, 32, 7.8, -.02], [-12.0, 25, 7.0, -.07]];
  for (const [vc, len, w, sp] of DIG) shape(digit(29, vc, len, w, sp), LIFT, 0, .7);
  shape(digit(2, 16, 30, 9.5, .62), LIFT, 0, .7);             /* thumb */
  /* the knuckle line and the two creases: a palm without them is a
     paddle */
  shape([[28, -15], [31, 15]], LIFT, 0, .45);
  shape([[8, -12], [22, 4], [27, 13]], LIFT, 0, .4);
  shape([[6, -4], [20, -12], [28, -14]], LIFT, 0, .4);

  /* the thickness: the same silhouette, offset, with the edge
     between them closed at a few points */
  const flat = hand.length;
  for (let i = 0; i < flat; i++) {
    const l = hand[i];
    hand.push({ p: l.p.map(([x, y, z]) => [x, y - 6, z]), a: 0, w: l.w * .5 });
    if (i < 6) for (const q of [0, Math.floor(l.p.length / 2)])
      hand.push({ p: [l.p[q], [l.p[q][0], l.p[q][1] - 6, l.p[q][2]]], a: 0, w: .4 });
  }

  /* Two turns at the wrist, and both are load-bearing.

     The roll puts the plane of the palm toward the camera: drawn
     flat it is seen edge-on and the silhouette — the whole reason
     for drawing it this way — collapses to a line. The yaw then
     takes the fingers off the axis of the forearm, so they do not
     point down the lens. */
  const HR = -1.05, rc = Math.cos(HR), rs = Math.sin(HR);
  const HS = .50,  hc = Math.cos(HS), hs = Math.sin(HS);
  for (const l of hand) {
    l.p = l.p.map(([x, y, z]) => {
      const y1 = y * rc - z * rs, z1 = y * rs + z * rc;
      return [HX + (x - HX) * hc + z1 * hs, y1, -(x - HX) * hs + z1 * hc];
    });
    g.push(l);
  }

  /* ---- the Myo band: eight rigid pods on a stretch link, not a
     ring of dots. Each pod is a real box bent round the section,
     so the gaps between them survive the perspective. */
  const BX = -18, POD = 8;
  const [BY, BZ] = at(BX);
  for (let j = 0; j < POD; j++) {
    const a = j / POD * Math.PI * 2 - Math.PI / 2;
    const sy = Math.sin(a), cz = Math.cos(a);
    const c  = [BX, sy * (BY + 2.4), cz * (BZ + 2.4)];
    const d  = [0, sy, cz];                       /* out of the skin */
    const t  = [0, cz, -sy];                      /* round the arm   */
    const L = 11, Wd = (2 * Math.PI * ((BY + BZ) / 2)) / POD * .78, Th = 3.2;
    const v = [];
    for (const sd of [-1, 1]) for (const st of [-1, 1]) for (const sl of [-1, 1])
      v.push([c[0] + sl * L / 2,
              c[1] + sd * d[1] * Th / 2 + st * t[1] * Wd / 2,
              c[2] + sd * d[2] * Th / 2 + st * t[2] * Wd / 2]);
    /* v is indexed [depth][tangent][length] — the eight corners */
    const E = [[0,1],[2,3],[4,5],[6,7], [0,2],[1,3],[4,6],[5,7], [0,4],[1,5],[2,6],[3,7]];
    for (const [m, n] of E) g.push({ p: [v[m], v[n]], a: 1, w: 1.15 });
    /* the sensor plate on the inside face of every pod */
    g.push({ p: [v[0], v[1], v[3], v[2], v[0]].map(q =>
      [q[0], q[1] - d[1] * .2, q[2] - d[2] * .2]), a: 1, w: .55 });

    /* the stretch link: a short bridge between the facing edges of
       this pod and the next, which is what gives the band its
       segmented look instead of one continuous hoop */
    const b  = (j + 1) / POD * Math.PI * 2 - Math.PI / 2;
    const sb = Math.sin(b), cb = Math.cos(b);
    const c2 = [BX, sb * (BY + 2.4), cb * (BZ + 2.4)];
    const t2 = [0, cb, -sb];
    for (const sl of [-.3, .3])
      g.push({ p: [[c[0] + sl * L, c[1] - t[1] * Wd / 2, c[2] - t[2] * Wd / 2],
                   [c2[0] + sl * L, c2[1] + t2[1] * Wd / 2, c2[2] + t2[2] * Wd / 2]],
               a: .5, w: .55 });

    /* the lead this channel sends on to the amplifier */
    g.push({ p: [c, [BX + 22 + j * 1.8, c[1] * 1.35, c[2] * 1.35],
                 [BX + 44 + j * 2.4, c[1] * 1.6 + 3, c[2] * 1.6]], a: .5, w: .65 });
  }

  /* The swing. Built along +X the limb points straight away from a
     camera that has to stand back to see all of it, and the hand
     foreshortens into a stack of boxes. Turning the whole station
     brings the hand toward the lens, which is the only reason it
     reads as a hand. */
  const SW = .34, cs = Math.cos(SW), sn = Math.sin(SW);
  for (const l of g) l.p = l.p.map(([x, y, z]) =>
    [ST.arm + (x - ST.arm) * cs + z * sn, y, -(x - ST.arm) * sn + z * cs]);
  return g;
}

/* ------------------------- the network -------------------------
   Layers of units in a lattice, far enough apart that the camera
   can fly between them. One chain is lit all the way through: it
   is what the eye follows once it is inside and everything else
   is rushing past.
================================================================= */
const NET = [{ n: 4, m: 4 }, { n: 5, m: 5 }, { n: 5, m: 5 }, { n: 4, m: 4 }, { n: 3, m: 2 }];
const NET_GAP = 108, NET_SP = 14;
const unit = (li, i, j) => {
  const L = NET[li];
  return [ST.net + li * NET_GAP,
          (i - (L.n - 1) / 2) * NET_SP,
          (j - (L.m - 1) / 2) * NET_SP];
};

function buildNet() {
  const g = [];
  /* the lit chain, chosen once and deterministically */
  const lit = NET.map((L, li) => [Math.floor(rand(li, 2) * L.n), Math.floor(rand(li, 5) * L.m)]);
  const isLit = (li, i, j) => lit[li][0] === i && lit[li][1] === j;

  NET.forEach((L, li) => {
    for (let i = 0; i < L.n; i++) for (let j = 0; j < L.m; j++) {
      const u = unit(li, i, j), on = isLit(li, i, j);
      g.push(ring(u[0], u[1], u[2], on ? 4.4 : 2.6, on ? 26 : 14, 'x', on ? 1 : .14, on ? 1.5 : .7));
      if (on) g.push(ring(u[0], u[1], u[2], 7.6, 30, 'x', .55, .5));
    }
  });

  /* Edges, sampled. Drawing all of them is not more honest — it is
     a grey rectangle, and the layer structure disappears. */
  for (let li = 0; li < NET.length - 1; li++) {
    const A = NET[li], B = NET[li + 1];
    for (let i = 0; i < A.n; i++) for (let j = 0; j < A.m; j++) {
      const u = unit(li, i, j);
      for (let k = 0; k < 3; k++) {
        const bi = Math.floor(rand(i * 7 + j * 13 + k, li + 1) * B.n);
        const bj = Math.floor(rand(i * 11 + j * 3 + k, li + 4) * B.m);
        const v = unit(li + 1, bi, bj);
        const hot = isLit(li, i, j) && isLit(li + 1, bi, bj);
        g.push({ p: [u, v], a: hot ? 1 : .04, w: hot ? 1 : .28 });
      }
    }
    /* the lit chain always has its own edge, sampled or not */
    g.push({ p: [unit(li, lit[li][0], lit[li][1]),
                 unit(li + 1, lit[li + 1][0], lit[li + 1][1])], a: 1, w: 1.2 });
  }
  return g;
}

/* -------------------------- the signal -------------------------
   Eight traces running along +X, and a window frame around the
   slice the network is given. Inside the frame the traces are also
   drawn as the grid of cells the convolution actually sees. */
function buildSignal() {
  const g = [];
  const x0 = ST.sig - 46, x1 = ST.sig + 74, N = 150;
  const W0 = ST.sig + 14, W1 = ST.sig + 62;
  for (let ch = 0; ch < 8; ch++) {
    const y = (3.5 - ch) * 9;
    const p = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, x = lerp(x0, x1, t);
      /* a burst in the middle: this is the contraction */
      const env = Math.exp(-Math.pow((t - .62) * 4.4, 2)) * .85 + .14;
      const v = (rand(i, ch + 1) - .5) * 2;
      p.push([x, y + v * env * 6.2, 0]);
    }
    g.push({ p, a: 0, w: .55 });
    /* the leads arriving from the arm */
    g.push({ p: [[x0 - 52, y * 1.9, 14], [x0 - 12, y, 0], [x0, y, 0]], a: .4, w: .5 });
  }
  /* the window */
  const Y = 38;
  g.push({ p: [[W0,-Y,-6],[W1,-Y,-6],[W1,Y,-6],[W0,Y,-6],[W0,-Y,-6]], a: 1, w: 1.15 });
  g.push({ p: [[W0,-Y, 6],[W1,-Y, 6],[W1,Y, 6],[W0,Y, 6],[W0,-Y, 6]], a: .5, w: .7 });
  for (const yy of [-Y, Y]) {
    g.push({ p: [[W0, yy, -6], [W0, yy, 6]], a: .5, w: .7 });
    g.push({ p: [[W1, yy, -6], [W1, yy, 6]], a: .5, w: .7 });
  }
  /* the window, read out as cells */
  for (let ch = 0; ch < 8; ch++) {
    const y = (3.5 - ch) * 9;
    for (let i = 0; i < 14; i++) {
      const x = lerp(W0 + 1.6, W1 - 4.2, i / 13);
      g.push({ p: [[x, y-3.2, 0],[x+2.6, y-3.2, 0],[x+2.6, y+3.2, 0],
                   [x, y+3.2, 0],[x, y-3.2, 0]],
               a: rand(i, ch) > .62 ? 1 : .22, w: .6 });
    }
  }
  return g;
}

/* ----------------------- the convolution -----------------------
   Six slabs. Each is shorter in time and deeper in channels than
   the one before it: the shape of the tensor, drawn. A kernel box
   sits on the first slab with its lines of sight running to the
   single cell it produces on the second. */
function buildConv() {
  const g = [];
  const BL = 6;
  const wOf = b => lerp(118, 34, b / (BL - 1));
  const dOf = b => lerp(52, 76, b / (BL - 1));
  for (let b = 0; b < BL; b++) {
    const z = -b * 58, w_ = wOf(b), d_ = dOf(b), y = b * 4;
    g.push(...plate(ST.conv, y, z, w_, d_, 3.2, b === 1 ? .55 : .18, .85));
    const rows = 5 + b;
    for (let r = 0; r < rows; r++) {
      const rz = lerp(z - d_/2 + 4, z + d_/2 - 4, r / (rows - 1));
      g.push({ p: [[ST.conv - w_/2 + 3, y + 1.8, rz], [ST.conv + w_/2 - 3, y + 1.8, rz]],
               a: rand(r, b) > .7 ? .9 : .14, w: .5 });
    }
    if (b < BL - 1) {
      const nw = wOf(b + 1), nd = dOf(b + 1);
      for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1]])
        g.push({ p: [[ST.conv + sx*w_/2, y, z + sz*d_/2],
                     [ST.conv + sx*nw/2, y + 4, z - 58 + sz*nd/2]], a: .06, w: .3 });
    }
  }
  /* the kernel, and the one cell it lands on */
  const kx = ST.conv - 30, kz = -8;
  g.push(...box(kx, 5.5, kz, 15, 7, 15, 1, 1.4));
  for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1]])
    g.push({ p: [[kx + sx*7.5, 2, kz + sz*7.5], [ST.conv - 10, 5.6, -58]], a: 1, w: .55 });
  g.push(...box(ST.conv - 10, 5.6, -58, 5, 3, 5, 1, 1.3));
  return g;
}

/* ------------------------ the classifier -----------------------
   The last tensor flattened into a column, fanned into six, one of
   which is allowed to win. */
function buildHead() {
  const g = [];
  const col = 26, x = ST.head;
  for (let i = 0; i < col; i++) {
    const y = (i - (col - 1) / 2) * 3.4;
    g.push(ring(x, y, 0, 1.15, 12, 'x', rand(i, 9) > .72 ? .9 : .2, .8));
  }
  const OUT = 6;
  for (let o = 0; o < OUT; o++) {
    const oy = (o - (OUT - 1) / 2) * 15, win = o === 2;
    for (let i = 0; i < col; i += 2)
      g.push({ p: [[x + 1.6, (i - (col - 1) / 2) * 3.4, 0], [x + 62, oy, 0]],
               a: win ? .75 : .1, w: win ? .5 : .3 });
    g.push(ring(x + 66, oy, 0, win ? 5.2 : 3, 26, 'x', win ? 1 : .22, win ? 1.5 : .8));
    if (win) g.push(ring(x + 66, oy, 0, 9.5, 32, 'x', .6, .6));
    const h = win ? 34 : 4 + rand(o, 3) * 7;
    g.push({ p: [[x+86, oy-2.5, 0],[x+86+h, oy-2.5, 0],[x+86+h, oy+2.5, 0],
                 [x+86, oy+2.5, 0],[x+86, oy-2.5, 0]],
             a: win ? 1 : .18, w: win ? 1.1 : .6 });
  }
  return g;
}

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
    for (const yy of [0, 2.6, 5.2]) m.push(ring(mx, yy, mz, 6, 30, 'y', .2, yy === 5.2 ? 1 : .6));
    for (let s = 0; s < 12; s++) {
      const t = s / 12 * Math.PI * 2;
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
  /* at:   where on the runway this scene's words are fully present
     eye:  where the camera stands
     look: what it is pointing at
     tip:  where the leader line lands, when that is not the same
           point the camera is aimed at
     roll: the tilt of the horizon, the only angle set by hand
     ox:   how far right of centre the subject is framed, so the
           column of words on the left has room that is really empty

     The spacing of `at` is the pacing. The opening two are far
     apart on purpose: the aircraft coming apart is the moment the
     section is spent on, and it was over too quickly when every
     scene got an equal share of the runway. */
  { at: .090, eye: [ST.air - 46, 128, -196], look: [ST.air, 0, 0],  roll: 0,   zoom: 1,    ox: .16 },
  { at: .225, eye: [ST.arm + 16,  40, -225], look: [ST.arm + 28, -4, -14], roll: .04, zoom: .94, ox: .17,
    tip: [ST.arm - 12, 19, -8] },
  { at: .350, eye: [ST.sig + 38,  16, -300], look: [ST.sig + 38, 0, 0], roll: .03, zoom: 1, ox: .19 },
  { at: .465, eye: [ST.conv - 160, 140, 190], look: [ST.conv + 4, 10, -140], roll: -.05, zoom: .95, ox: .19,
    tip: [ST.conv - 30, 9, -8] },
  /* the network, whole: far enough out that the layers read as
     layers before the camera is allowed inside them */
  { at: .590, eye: [ST.net - 170, 165, -400], look: [ST.net + 215, 2, 8], roll: -.05, zoom: 1.02, ox: .22,
    tip: [ST.net + NET_GAP * 2, 10, 0] },
  /* inside, on the lattice axis, between the second and third
     layer — units pass the lens on both sides */
  { at: .715, eye: [ST.net + NET_GAP * 1.35, 7, -9], look: [ST.net + NET_GAP * 4.6, 2, 2],
    roll: .14, zoom: 1.15, ox: .15, tip: [ST.net + NET_GAP * 3, 6, 4] },
  { at: .840, eye: [ST.head + 96, 22, -230], look: [ST.head + 52, 0, 0], roll: 0, zoom: .95, ox: .20 },
  { at: .940, eye: [ST.air + 56, 108, -182], look: [ST.air, 2, 0],  roll: 0,   zoom: 1.05, ox: .15 }
];

/* Between two scenes the camera does not take the short way. These
   are the detours — the climb over the stack, the bank that turns
   the frame over on the way inside it. Each is zero at both ends,
   so every scene is still arrived at exactly as written. */
const BEND = [
  { roll: -.44, lift:  54, side:  80 },
  { roll:  .26, lift: -34, side: -56 },
  { roll: -.36, lift:  74, side:  64 },
  { roll:  .30, lift:  60, side: -70 },
  { roll:  .66, lift: -26, side:  34 },
  { roll: -.52, lift:  64, side:  86 },
  { roll:  .34, lift:  92, side: -64 }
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
  const WORLD = [...tag(buildArm(), 'arm'), ...tag(buildSignal(), 'sig'),
                 ...tag(buildConv(), 'conv'), ...tag(buildNet(), 'net'),
                 ...tag(buildHead(), 'head'), ...tag(buildDrone(), 'air')];

  /* which station each scene is standing in */
  const AT_ST = ['air', 'arm', 'sig', 'conv', 'net', 'net', 'head', 'air'];

  function stations(t) {
    const v = { arm: 0, sig: 0, conv: 0, net: 0, head: 0, air: 0 };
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
         off — otherwise every scene is a close-up of one corner. */
      zoom:  lerp(A.zoom, B.zoom, e) * lerp(1, .88, bump) * (W < 860 ? .62 : 1),
      ox:    lerp(A.ox, B.ox, e) * (W < 860 ? 0 : 1)
    };
  }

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
    const exp  = ease(clamp(seg(t, SCENES[0].at + .018, SCENES[1].at - .030)
                          - seg(t, SCENES[6].at + .01, SCENES[7].at - .02)));
    const spin = Math.pow(seg(t, SCENES[7].at - .06, 1), 2) * 30 + t * 1.4;

    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const vis = stations(t);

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
        /* near things are brighter and heavier; far things recede */
        const fade  = clamp(kk / .5) * clamp(2.6 - kk * .40, .45, 1);
        const alpha = (l.a > .5 ? 1 : .34 + l.a * 1.1) * fade * present * sv;
        if (alpha < .012) continue;
        ctx.strokeStyle = l.a > .5 ? ACC : DIM;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = Math.max(.45, l.w * clamp(kk * 1.4, .5, 2.6));
        ctx.beginPath(); ctx.moveTo(s[0].x, s[0].y); ctx.lineTo(s[1].x, s[1].y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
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
