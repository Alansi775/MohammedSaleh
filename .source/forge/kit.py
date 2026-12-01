"""
A very small solid-modelling kit.

Enough to build the parts the teardown needs — surfaces of
revolution, extrusions, swept wire, circular patterns — and to write
them out as STL, which is the format the edge extractor already
takes. Nothing here knows about the website.

The one piece of real machinery is `orient()`. Everything downstream
decides what to draw from the angle between two adjacent faces, so
the triangles of a part have to wind consistently or every seam reads
as a crease. Rather than being careful about winding in twenty
places, each part is built carelessly and then walked once: adjacent
faces are forced to agree, and the whole shell is flipped if its
signed volume came out negative.
"""

import math, struct
from collections import defaultdict


class Mesh:
    def __init__(self, tris=None):
        self.t = list(tris or [])

    def __iadd__(self, other):
        self.t += other.t if isinstance(other, Mesh) else other
        return self

    def __add__(self, other):
        return Mesh(self.t + (other.t if isinstance(other, Mesh) else other))

    def quad(self, a, b, c, d):
        self.t.append((a, b, c))
        self.t.append((a, c, d))

    def map(self, f):
        return Mesh([tuple(f(p) for p in tri) for tri in self.t])

    def translate(self, dx=0, dy=0, dz=0):
        return self.map(lambda p: (p[0] + dx, p[1] + dy, p[2] + dz))

    def scale(self, s):
        return self.map(lambda p: (p[0] * s, p[1] * s, p[2] * s))

    def rotz(self, a):
        c, s = math.cos(a), math.sin(a)
        return self.map(lambda p: (p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]))

    def rotx(self, a):
        c, s = math.cos(a), math.sin(a)
        return self.map(lambda p: (p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c))

    def bbox(self):
        lo = [min(p[k] for t in self.t for p in t) for k in range(3)]
        hi = [max(p[k] for t in self.t for p in t) for k in range(3)]
        return lo, hi


# ----------------------------------------------------------- primitives

def rev(profile, n=96, close_lo=False, close_hi=False, a0=0.0, a1=2 * math.pi):
    """Sweep a (r, z) profile around the z axis.

    `close_lo` / `close_hi` cap the ends against the axis, which is
    how a disc or a solid boss is made.
    """
    m = Mesh()
    full = abs((a1 - a0) - 2 * math.pi) < 1e-9
    steps = n if full else max(2, n)
    for i in range(steps):
        t0 = a0 + (a1 - a0) * i / steps
        t1 = a0 + (a1 - a0) * (i + 1) / steps
        c0, s0, c1, s1 = math.cos(t0), math.sin(t0), math.cos(t1), math.sin(t1)
        P = lambda r, z, c, s: (r * c, r * s, z)
        for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
            m.quad(P(r0, z0, c0, s0), P(r1, z1, c0, s0),
                   P(r1, z1, c1, s1), P(r0, z0, c1, s1))
        if close_lo:
            r, z = profile[0]
            m.t.append(((0, 0, z), P(r, z, c0, s0), P(r, z, c1, s1)))
        if close_hi:
            r, z = profile[-1]
            m.t.append(((0, 0, z), P(r, z, c0, s0), P(r, z, c1, s1)))
    return m


def prism(poly, z0, z1, cap=True):
    """Extrude a closed 2D polygon [(x, y), ...] between two heights."""
    m = Mesh()
    k = len(poly)
    for i in range(k):
        x0, y0 = poly[i]
        x1, y1 = poly[(i + 1) % k]
        m.quad((x0, y0, z0), (x1, y1, z0), (x1, y1, z1), (x0, y0, z1))
    if cap:
        cx = sum(p[0] for p in poly) / k
        cy = sum(p[1] for p in poly) / k
        for i in range(k):
            x0, y0 = poly[i]
            x1, y1 = poly[(i + 1) % k]
            m.t.append(((cx, cy, z0), (x1, y1, z0), (x0, y0, z0)))
            m.t.append(((cx, cy, z1), (x0, y0, z1), (x1, y1, z1)))
    return m


def sweep(path, radius, sides=8, closed=True):
    """Run a round wire of `radius` along a 3-D path.

    The frame is carried along the path rather than recomputed from
    scratch at each point, so the tube does not spin about its own
    axis where the path curves.
    """
    pts = list(path)
    n = len(pts)
    if n < 2:
        return Mesh()

    def norm(v):
        L = math.dist(v, (0, 0, 0)) or 1.0
        return (v[0] / L, v[1] / L, v[2] / L)

    def cross(a, b):
        return (a[1] * b[2] - a[2] * b[1],
                a[2] * b[0] - a[0] * b[2],
                a[0] * b[1] - a[1] * b[0])

    tang = []
    for i in range(n):
        a = pts[(i - 1) % n] if closed else pts[max(i - 1, 0)]
        b = pts[(i + 1) % n] if closed else pts[min(i + 1, n - 1)]
        tang.append(norm((b[0] - a[0], b[1] - a[1], b[2] - a[2])))

    seed = (0, 0, 1)
    if abs(tang[0][2]) > .9:
        seed = (1, 0, 0)
    u = norm(cross(tang[0], seed))
    rings = []
    for i in range(n):
        if i:
            u = norm(cross(tang[i], cross(u, tang[i]))) if abs(
                u[0] * tang[i][0] + u[1] * tang[i][1] + u[2] * tang[i][2]) < .999 else u
        v = norm(cross(tang[i], u))
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            ca, sa = math.cos(a) * radius, math.sin(a) * radius
            ring.append((pts[i][0] + u[0] * ca + v[0] * sa,
                         pts[i][1] + u[1] * ca + v[1] * sa,
                         pts[i][2] + u[2] * ca + v[2] * sa))
        rings.append(ring)

    m = Mesh()
    last = n if closed else n - 1
    for i in range(last):
        A, B = rings[i], rings[(i + 1) % n]
        for k in range(sides):
            k2 = (k + 1) % sides
            m.quad(A[k], A[k2], B[k2], B[k])
    if not closed:
        for ring, flip in ((rings[0], False), (rings[-1], True)):
            c = tuple(sum(p[k] for p in ring) / sides for k in range(3))
            for k in range(sides):
                a, b = ring[k], ring[(k + 1) % sides]
                m.t.append((c, b, a) if flip else (c, a, b))
    return m


def around(m, count, r=0.0, a0=0.0):
    """Repeat a part evenly around the z axis."""
    out = Mesh()
    for i in range(count):
        a = a0 + 2 * math.pi * i / count
        out += m.translate(r, 0, 0).rotz(a)
    return out


# ------------------------------------------------------------- orient

def orient(m, eps=1e-5):
    """Make every triangle in a shell agree with its neighbours, then
    turn the whole thing outward."""
    q = 1.0 / eps
    key = lambda p: (round(p[0] * q), round(p[1] * q), round(p[2] * q))
    tris = [tuple(key(p) for p in t) for t in m.t]

    edge = defaultdict(list)
    for i, t in enumerate(tris):
        for k in range(3):
            a, b = t[k], t[(k + 1) % 3]
            edge[(a, b) if a < b else (b, a)].append((i, a, b))

    flipped = [False] * len(tris)
    seen = [False] * len(tris)
    for start in range(len(tris)):
        if seen[start]:
            continue
        seen[start] = True
        stack = [start]
        while stack:
            i = stack.pop()
            t = tris[i]
            for k in range(3):
                a, b = t[k], t[(k + 1) % 3]
                if flipped[i]:
                    a, b = b, a
                for (j, ja, jb) in edge[(a, b) if a < b else (b, a)]:
                    if j == i or seen[j]:
                        continue
                    seen[j] = True
                    ja2, jb2 = (ja, jb)
                    # neighbours agree when they traverse the shared
                    # edge in opposite directions
                    flipped[j] = (ja2, jb2) == (a, b)
                    stack.append(j)

    out = []
    for i, t in enumerate(m.t):
        out.append((t[0], t[2], t[1]) if flipped[i] else t)

    vol = 0.0
    for a, b, c in out:
        vol += (a[0] * (b[1] * c[2] - b[2] * c[1])
                - a[1] * (b[0] * c[2] - b[2] * c[0])
                + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6.0
    if vol < 0:
        out = [(t[0], t[2], t[1]) for t in out]
    return Mesh(out)


# ---------------------------------------------------------------- stl

def write_stl(path, m):
    data = bytearray(b'\0' * 80)
    data += struct.pack('<I', len(m.t))
    for a, b, c in m.t:
        u = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
        w = (c[0] - a[0], c[1] - a[1], c[2] - a[2])
        n = (u[1] * w[2] - u[2] * w[1],
             u[2] * w[0] - u[0] * w[2],
             u[0] * w[1] - u[1] * w[0])
        L = math.hypot(*n) or 1.0
        data += struct.pack('<12fH', n[0] / L, n[1] / L, n[2] / L,
                            *a, *b, *c, 0)
    with open(path, 'wb') as f:
        f.write(bytes(data))
    return len(m.t)


# --------------------------------------------------------- wire parts

def write_edges(path, polylines, scale=1.0, zup=True, accent=True):
    """Write a part that is nothing but lines, straight to the format
    the site loads.

    A coil is the case this exists for. Meshing the wire and then
    extracting its silhouette costs tens of thousands of edges and
    looks no different from what a draughtsman does, which is to draw
    the turns as loops. So the turns are the part.
    """
    import json
    verts, index, E = [], {}, []
    q = 1e4

    def vid(p):
        x, y, z = (p[0] * scale, p[1] * scale, p[2] * scale)
        if zup:
            x, y, z = x, z, -y
        k = (round(x * q), round(y * q), round(z * q))
        i = index.get(k)
        if i is None:
            i = len(verts) // 3
            index[k] = i
            verts.extend((round(x, 3), round(y, 3), round(z, 3)))
        return i

    for line in polylines:
        ids = [vid(p) for p in line]
        for a, b in zip(ids, ids[1:]):
            if a != b:
                E.extend((a, b))

    n = [0.0] * (len(E) // 2 * 6)
    h = [1] * (len(E) // 2)
    with open(path, 'w') as f:
        json.dump({'src': path.split('/')[-1], 'size': 0, 'angle': 0,
                   'v': verts, 'e': E, 'n': n, 'h': h}, f)
    return len(E) // 2


def write_hull(path, m, scale=1.0, zup=True):
    """A coarse solid for the depth buffer.

    The renderer needs something to hide lines behind, and the part
    itself is far more geometry than that job needs: a twenty-four
    sided can occludes exactly as well as a hundred-and-twenty sided
    one. So each part ships a second, blunt version of itself, used
    for nothing but blocking.
    """
    import json
    verts, index, F = [], {}, []
    q = 1e3

    def vid(p):
        x, y, z = (p[0] * scale, p[1] * scale, p[2] * scale)
        if zup:
            x, y, z = x, z, -y
        k = (round(x * q), round(y * q), round(z * q))
        i = index.get(k)
        if i is None:
            i = len(verts) // 3
            index[k] = i
            verts.extend((round(x, 2), round(y, 2), round(z, 2)))
        return i

    for a, b, c in m.t:
        F.extend((vid(a), vid(b), vid(c)))
    with open(path, 'w') as f:
        json.dump({'v': verts, 'f': F}, f)
    return len(F) // 3


def rrect(w, h, r, n=5):
    """A rounded rectangle in (u, v), traced once round, clockwise.

    Each corner has to sweep its own quadrant. Getting two of them
    wrong gives an outline that doubles back on itself, which still
    looks like a rounded rectangle when the points are plotted and
    is not orientable when they are lofted: consecutive fan
    triangles come out with opposite normals and every edge of the
    part then reads as a crease.
    """
    out = []
    r = min(r, w / 2, h / 2)
    cs = [( w / 2 - r,  h / 2 - r,  math.pi / 2),   # top right: 90 -> 0
          ( w / 2 - r, -h / 2 + r,  0),             # bottom right: 0 -> -90
          (-w / 2 + r, -h / 2 + r, -math.pi / 2),   # bottom left
          (-w / 2 + r,  h / 2 - r, -math.pi)]       # top left
    for cu, cv, a0 in cs:
        for i in range(n + 1):
            a = a0 - i * (math.pi / 2) / n
            out.append((cu + math.cos(a) * r, cv + math.sin(a) * r))
    return out


def loft(A, B):
    """Skin between two closed rings of equal length, and cap both."""
    m = Mesh()
    k = len(A)
    for i in range(k):
        j = (i + 1) % k
        m.quad(A[i], A[j], B[j], B[i])
    for ring, flip in ((A, False), (B, True)):
        c = tuple(sum(p[d] for p in ring) / k for d in range(3))
        for i in range(k):
            a, b = ring[i], ring[(i + 1) % k]
            m.t.append((c, b, a) if flip else (c, a, b))
    return m


def frame(u, v, w, o=(0, 0, 0)):
    """Map a 2-D outline into 3-D on the basis (u, v), offset along w."""
    def f(pts, d=0.0):
        return [(o[0] + u[0] * a + v[0] * b + w[0] * d,
                 o[1] + u[1] * a + v[1] * b + w[1] * d,
                 o[2] + u[2] * a + v[2] * b + w[2] * d) for a, b in pts]
    return f


def strip(A, B):
    """A quad band between two closed rings of equal length.

    Unlike loft() this adds no caps, which is what a part with a
    hole in it needs: a frame is four bands — outside, inside, front
    and back — and a centroid fan would close the hole.
    """
    m = Mesh()
    k = len(A)
    for i in range(k):
        j = (i + 1) % k
        m.quad(A[i], A[j], B[j], B[i])
    return m


def write_balls(path, items, scale=1.0, zup=False):
    """Units, as centres and radii rather than as meshes.

    A sphere's outline is a circle from every angle, so meshing one
    to recover that circle is three hundred edges spent on something
    the renderer can draw exactly in one call. The mesh is still
    wanted for the depth buffer — that is what the hull is for.
    """
    import json
    out = []
    for (x, y, z), r in items:
        x, y, z = x * scale, y * scale, z * scale
        if zup:
            x, y, z = x, z, -y
        out.extend((round(x, 2), round(y, 2), round(z, 2), round(r * scale, 2)))
    with open(path, 'w') as f:
        json.dump({'balls': out}, f)
    return len(out) // 4
