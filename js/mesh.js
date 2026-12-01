/* ===================================================================
   Edge models.

   A part in the teardown is not drawn by hand any more. It is a real
   mesh — the same STL a 3D printer would be given — reduced offline
   by .source/mesh-to-edges.mjs to the only two kinds of line a
   technical drawing has:

     - hard edges, which are always there, and
     - everything else, kept with the normals of the two faces that
       meet along it, so this module can ask each frame whether it is
       on the silhouette from where the camera happens to be.

   The second kind is why a turned surface reads as round. Draw only
   the hard edges of a motor bell and it is a set of seams; add the
   silhouette and it is a cylinder, from every angle, for free.
=================================================================== */

export async function loadMesh(url) {
  const r = await fetch(url, { cache: 'force-cache' });
  if (!r.ok) throw new Error(`mesh ${url}: ${r.status}`);
  const j = await r.json();
  /* Units are centres and radii, not meshes: a sphere's outline is
     a circle from every angle, so there is nothing a mesh of one
     would tell the renderer that it does not already know. */
  if (j.balls) return { balls: Float32Array.from(j.balls), count: j.balls.length / 4 };
  return {
    src: j.src,
    v: Float32Array.from(j.v),
    e: Uint32Array.from(j.e),
    n: Float32Array.from(j.n),
    h: Uint8Array.from(j.h),
    count: j.h.length
  };
}

/* A placement: where the part sits, how big it is, and how it is
   turned. Kept separate from the mesh so one mesh can appear more
   than once — four motors on an airframe are one file. */
export const place = ({ at = [0, 0, 0], scale = 1, rx = 0, ry = 0, rz = 0 }) => {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  /* rotate X, then Y, then Z, then scale, then translate */
  const m = (x, y, z) => {
    let y1 = y * cx - z * sx, z1 = y * sx + z * cx;
    let x1 = x * cy + z1 * sy;  z1 = -x * sy + z1 * cy;
    const x2 = x1 * cz - y1 * sz, y2 = x1 * sz + y1 * cz;
    return [at[0] + x2 * scale, at[1] + y2 * scale, at[2] + z1 * scale];
  };
  /* normals take the rotation but neither the scale nor the shift */
  const nm = (x, y, z) => {
    let y1 = y * cx - z * sx, z1 = y * sx + z * cx;
    let x1 = x * cy + z1 * sy;  z1 = -x * sy + z1 * cy;
    return [x1 * cz - y1 * sz, x1 * sz + y1 * cz, z1];
  };
  return { m, nm, at, scale };
};

/* Walk a placed mesh and hand each visible edge to `emit` as a pair
   of world points. The caller owns projection, clipping and style —
   this module only decides which edges exist from here.

   `eye` is the camera position in world space. An edge is on the
   silhouette when its two faces disagree about which way they face
   relative to the line of sight, which is the sign test below. */
export function edges(mesh, pl, eye, emit, opts = {}) {
  const { v, e, n, h, count } = mesh;
  const soft = opts.soft !== false;          /* draw silhouettes too */
  for (let i = 0; i < count; i++) {
    const a = e[i * 2] * 3, b = e[i * 2 + 1] * 3;
    const A = pl.m(v[a], v[a + 1], v[a + 2]);
    const B = pl.m(v[b], v[b + 1], v[b + 2]);
    let hard = h[i] === 1;
    if (!hard) {
      if (!soft) continue;
      const k = i * 6;
      const n0 = pl.nm(n[k], n[k + 1], n[k + 2]);
      const n1 = pl.nm(n[k + 3], n[k + 4], n[k + 5]);
      const dx = (A[0] + B[0]) / 2 - eye[0];
      const dy = (A[1] + B[1]) / 2 - eye[1];
      const dz = (A[2] + B[2]) / 2 - eye[2];
      const d0 = n0[0] * dx + n0[1] * dy + n0[2] * dz;
      const d1 = n1[0] * dx + n1[1] * dy + n1[2] * dz;
      if (d0 * d1 > 0) continue;             /* both faces agree: interior */
    }
    emit(A, B, hard);
  }
}


/* ===================================================================
   Hidden lines.

   A wireframe with every edge drawn is not a drawing of a part, it
   is a drawing of a cloud: the far wall of the bell reads as hard as
   the near one and the eye cannot tell which is which. What makes a
   line drawing look solid is that most of its lines are missing.

   So each part also ships a blunt version of itself — a can for a
   can — and those are rasterised into a depth buffer before any line
   is drawn. An edge is then walked in short steps and only the runs
   that win the depth test are stroked.

   The buffer is deliberately coarse. It is deciding whether a line
   is inside a solid, and being a pixel or two generous about that
   costs nothing and halves the work.
=================================================================== */

export function Depth(w, h, step = 2) {
  const W = Math.max(1, Math.ceil(w / step)), H = Math.max(1, Math.ceil(h / step));
  const buf = new Float32Array(W * H);
  return {
    W, H, step, buf,
    clear() { buf.fill(0); },        /* 0 = nothing here; we store 1/z */

    /* One triangle, already projected: {x, y, z} in CSS pixels. */
    tri(a, b, c) {
      if (a.z <= 0 || b.z <= 0 || c.z <= 0) return;
      const ax = a.x / step, ay = a.y / step;
      const bx = b.x / step, by = b.y / step;
      const cx = c.x / step, cy = c.y / step;
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (!area) return;
      const inv = 1 / area;
      let x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
      let x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
      let y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
      let y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
      if (x1 < x0 || y1 < y0) return;
      /* a cap, so one triangle that blows up near the lens cannot
         stall the whole frame */
      if ((x1 - x0) * (y1 - y0) > W * H) { x0 = 0; x1 = W - 1; y0 = 0; y1 = H - 1; }
      const ia = 1 / a.z, ib = 1 / b.z, ic = 1 / c.z;
      for (let y = y0; y <= y1; y++) {
        const py = y + .5;
        for (let x = x0; x <= x1; x++) {
          const px = x + .5;
          const w0 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * inv;
          const w1 = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) * inv;
          if (w0 < -.002 || w1 < -.002 || w0 + w1 > 1.002) continue;
          const iz = ia + (ic - ia) * w0 + (ib - ia) * w1;
          const i = y * W + x;
          if (iz > buf[i]) buf[i] = iz;
        }
      }
    },

    /* `z` is in front of whatever is already there. The bias is
       relative, because a part a long way off needs more slack than
       one under the lens. */
    front(sx, sy, z) {
      const x = (sx / step) | 0, y = (sy / step) | 0;
      if (x < 0 || y < 0 || x >= W || y >= H) return true;
      return (1 / z) * 1.004 >= buf[y * W + x];
    }
  };
}

/* Rasterise a part's occluder. `project` turns a world point into
   {x, y, z}; points behind the lens drop the triangle, which is
   acceptable for something whose only job is to block. */
export function occlude(hull, pl, depth, project) {
  const { v, f } = hull;
  for (let i = 0; i < f.length; i += 3) {
    const P = [];
    for (let k = 0; k < 3; k++) {
      const j = f[i + k] * 3;
      P.push(project(pl.m(v[j], v[j + 1], v[j + 2])));
    }
    depth.tri(P[0], P[1], P[2]);
  }
}

export async function loadHull(url) {
  const r = await fetch(url, { cache: 'force-cache' });
  if (!r.ok) throw new Error(`hull ${url}: ${r.status}`);
  const j = await r.json();
  return { v: Float32Array.from(j.v), f: Uint32Array.from(j.f) };
}

/* Stroke an edge as the runs of it that are actually visible. One
   test at the midpoint would flicker on anything that crosses a
   silhouette, which is most of them. */
export function strokeVisible(ctx, a, b, depth) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const n = Math.min(24, Math.max(2, Math.round(Math.hypot(dx, dy) / 7)));
  let run = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a.x + dx * t, y = a.y + dy * t;
    const z = 1 / ((1 / a.z) + ((1 / b.z) - (1 / a.z)) * t);
    const ok = depth.front(x, y, z);
    if (ok && !run) run = [x, y];
    else if (!ok && run) {
      ctx.beginPath(); ctx.moveTo(run[0], run[1]); ctx.lineTo(x, y); ctx.stroke();
      run = null;
    }
  }
  if (run) {
    ctx.beginPath(); ctx.moveTo(run[0], run[1]); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
}
