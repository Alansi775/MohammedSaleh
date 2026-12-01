"""
The Myo armband, from the photographs of the real one.

Eight tapered pods in a ring, each with three stainless sensor plates
on the face that touches the skin, joined end to end by flat spring
links that dip inward between the pods. The taper, the three plates
and the V of the links are the three things that make it read as
this band and not as a bracelet; everything else is a rounded box.

Millimetres. The arm runs along +z.

    python3 .source/forge/myo.py out
"""

import math, os, sys
from kit import (Mesh, rev, prism, sweep, orient, write_stl, write_hull,
                 rrect, loft, frame)

TAU = 2 * math.pi

N_POD   = 8
R_IN    = 30.0     # the skin side of a pod, from the axis of the arm
R_OUT   = 42.0     # its outer face
POD_L   = 38.0     # along the arm
POD_W_O = 31.0     # across, at the outer face
POD_W_I = 22.0     # across, at the skin: the pods taper
POD_L_I = 33.0


def pod_rings(a):
    """The two outlines of one pod, placed on the ring."""
    rad = (math.cos(a), math.sin(a), 0)
    tan = (-math.sin(a), math.cos(a), 0)
    ax  = (0, 0, 1)
    outer = frame(tan, ax, rad, (rad[0] * R_OUT, rad[1] * R_OUT, 0))
    inner = frame(tan, ax, rad, (rad[0] * R_IN,  rad[1] * R_IN,  0))
    return (outer(rrect(POD_W_O, POD_L, 5.0)),
            inner(rrect(POD_W_I, POD_L_I, 4.0)),
            rad, tan)


def pods():
    m = Mesh()
    for i in range(N_POD):
        A, B, _, _ = pod_rings(TAU * i / N_POD)
        m += loft(A, B)
    return orient(m)


def sensors():
    """Three plates on every skin-side face: a wide one at each end
    and a narrow bar between them. They are what the drawing is
    about, so they are raised rather than drawn on."""
    m = Mesh()
    PLATES = [(16.0, 11.0, 11.5), (16.0, 3.4, 0.0), (16.0, 9.0, -11.0)]
    for i in range(N_POD):
        a = TAU * i / N_POD
        rad = (math.cos(a), math.sin(a), 0)
        tan = (-math.sin(a), math.cos(a), 0)
        ax  = (0, 0, 1)
        for w, h, z in PLATES:
            o = (rad[0] * (R_IN - .1), rad[1] * (R_IN - .1), 0)
            f = frame(tan, ax, rad, o)
            face = rrect(w, h, 1.6)
            face = [(u, v + z) for u, v in face]
            m += loft(f(face, 0.2), f(face, -0.9))
    return orient(m)


def links():
    """The flat spring between neighbours: out of the end of one pod,
    down and inward to a low point between them, and up into the
    next. Drawn at both ends of the band, as the real one is."""
    m = Mesh()
    for end in (1, -1):
        z0 = end * (POD_L / 2 - 1.2)
        for i in range(N_POD):
            a0 = TAU * i / N_POD
            a1 = TAU * (i + 1) / N_POD
            path = []
            for s in range(29):
                t = s / 28
                a = a0 + (a1 - a0) * t
                # The link arches between the ends of two pods and
                # plunges into a narrow V halfway across. It stays
                # out near the surface: drawn on a smaller radius it
                # disappears behind the pods, which is the one thing
                # it must not do.
                dip = math.sin(math.pi * t) ** 1.6
                r = R_OUT - 0.6 - dip * 3.0
                z = z0 - end * dip * 10.5
                path.append((r * math.cos(a), r * math.sin(a), z))
            m += sweep(path, 1.15, sides=4, closed=False)
    return orient(m)


def hulls():
    """The pods block; the plates and the links are thin enough to
    draw whole, and small enough that occluding them costs more than
    it saves."""
    out = {}
    m = Mesh()
    for i in range(N_POD):
        A, B, _, _ = pod_rings(TAU * i / N_POD)
        m += loft(A, B)
    out['myo-pods'] = orient(m)
    out['myo-sensors'] = orient(Mesh())
    out['myo-links'] = orient(Mesh())
    return out


PARTS = {'myo-pods': pods, 'myo-sensors': sensors, 'myo-links': links}

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out, exist_ok=True)
    models = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(
        os.path.abspath(__file__)))), 'models')
    os.makedirs(models, exist_ok=True)
    for name, fn in PARTS.items():
        m = fn()
        n = write_stl(os.path.join(out, name + '.stl'), m)
        lo, hi = m.bbox()
        print(f'{name:14s} {n:6d} tris   '
              f'{hi[0]-lo[0]:5.1f} x {hi[1]-lo[1]:5.1f} x {hi[2]-lo[2]:5.1f} mm')
    for name, m in hulls().items():
        if not m.t:
            continue
        n = write_hull(os.path.join(models, name + '-hull.json'), m, scale=1.0, zup=False)
        print(f'{name + "-hull":19s} {n:5d} tris')
