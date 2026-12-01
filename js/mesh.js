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
