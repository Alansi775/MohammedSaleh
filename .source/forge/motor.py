"""
A 2207-class brushless outrunner, as six parts that come apart.

Dimensions are the ones the class actually has: a 27.8 mm bell over a
22 mm stator stack 7 mm tall, twelve teeth, fourteen magnets, a 5 mm
shaft. They are here so the drawing is right, not so it can be
printed.

Each part is written separately because the teardown takes it apart:
the bell lifts, the magnets stay with it, the windings come off the
stator, and the base and shaft stay put.

    python3 .source/forge/motor.py .source/forge/out
"""

import math, os, sys
from kit import Mesh, rev, prism, sweep, around, orient, write_stl

TAU = 2 * math.pi

R_BELL   = 13.9      # outer radius of the can
H_BELL   = 10.2
T_WALL   = 1.0
R_MAG    = 12.6      # magnets sit inside the wall
N_MAG    = 14
R_STAT   = 11.0      # stator outer radius
N_TOOTH  = 12
H_STACK  = 7.0
N_LAM    = 8         # laminations: the stack is really a stack
R_SHAFT  = 2.5
R_BASE   = 13.6
SCALE    = 1.6       # mm -> teardown world units; shared by every part


# ------------------------------------------------------------ the bell
def bell():
    m = Mesh()
    # the can: outer wall, rolled lip at the bottom, closed top
    prof = [(R_BELL - T_WALL, 0), (R_BELL - T_WALL, H_BELL - 1.6),
            (R_BELL - 2.6, H_BELL - 1.0), (R_BELL - 2.6, H_BELL),
            (R_BELL,     H_BELL), (R_BELL,     H_BELL - 1.0),
            (R_BELL,     0.9),  (R_BELL - .6, 0.0)]
    m += rev(prof + [prof[0]], n=120)

    # the top plate, with the hub it is pressed onto
    m += rev([(R_BELL - 2.6, H_BELL), (6.4, H_BELL),
              (6.4, H_BELL - 1.1), (R_BELL - 2.6, H_BELL - 1.1)], n=120)
    m += rev([(6.4, H_BELL - 1.1), (6.4, H_BELL + 2.0),
              (R_SHAFT + .4, H_BELL + 2.0)], n=96, close_hi=True)
    m += rev([(R_SHAFT + .4, H_BELL + 2.0), (R_SHAFT + .4, H_BELL - 1.1),
              (6.4, H_BELL - 1.1)], n=96)

    # six vent kidneys through the top plate
    for i in range(6):
        a = TAU * i / 6
        poly = []
        for k in range(13):
            t = a - .34 + .68 * k / 12
            poly.append((8.8 * math.cos(t), 8.8 * math.sin(t)))
        for k in range(13):
            t = a + .34 - .68 * k / 12
            poly.append((11.4 * math.cos(t), 11.4 * math.sin(t)))
        m += prism(poly, H_BELL - 1.15, H_BELL + .05, cap=False)

    # the prop mount: four M5 holes on a 16 mm circle
    for i in range(4):
        a = TAU * i / 4 + TAU / 8
        c = (8.0 * math.cos(a), 8.0 * math.sin(a))
        m += rev([(1.5, H_BELL + 1.9), (1.5, H_BELL + 2.1)],
                 n=24).translate(c[0], c[1], 0)
    return orient(m)


def magnets():
    """Fourteen arc magnets, bonded to the inside of the wall."""
    m = Mesh()
    span = TAU / N_MAG * .86
    for i in range(N_MAG):
        a = TAU * i / N_MAG
        m += rev([(R_MAG - 1.9, .9), (R_MAG, .9),
                  (R_MAG, H_BELL - 1.4), (R_MAG - 1.9, H_BELL - 1.4),
                  (R_MAG - 1.9, .9)],
                 n=10, a0=a - span / 2, a1=a + span / 2)
    return orient(m)


# ---------------------------------------------------------- the stator
def tooth_poly(a, r_in, r_out, w_root, w_shoe):
    """One T in plan: a narrow root out to a wide shoe."""
    def p(r, off):
        t = a + off / r
        return (r * math.cos(t), r * math.sin(t))
    return [p(r_in, -w_root / 2), p(r_out - 1.2, -w_root / 2),
            p(r_out - 1.2, -w_shoe / 2), p(r_out, -w_shoe / 2),
            p(r_out, w_shoe / 2), p(r_out - 1.2, w_shoe / 2),
            p(r_out - 1.2, w_root / 2), p(r_in, w_root / 2)]


def stator():
    """Twelve teeth on a yoke, built as a real lamination stack: the
    gaps between the sheets are what make it read as steel rather
    than as a turned block."""
    m = Mesh()
    lam = H_STACK / N_LAM
    for k in range(N_LAM):
        z0 = k * lam
        z1 = z0 + lam * .82          # the rest is the gap
        m += rev([(6.6, z0), (8.2, z0), (8.2, z1), (6.6, z1), (6.6, z0)], n=72)
        for i in range(N_TOOTH):
            m += prism(tooth_poly(TAU * i / N_TOOTH, 7.6, R_STAT, 3.0, 5.2), z0, z1)
    return orient(m)


def winding_turns():
    """Copper on every tooth, as the turns themselves rather than as
    a meshed wire.

    Meshing the wire and asking for its silhouette costs tens of
    thousands of edges and arrives at the same picture a draughtsman
    draws, which is the loops. So the loops are the part.
    """
    TURNS, SEG = 7, 30
    lines = []
    for i in range(N_TOOTH):
        a = TAU * i / N_TOOTH
        for t in range(TURNS):
            r = 8.5 + 1.55 * (t + .5) / TURNS
            line = []
            for s in range(SEG + 1):
                u = TAU * s / SEG
                cx, cy = math.cos(u), math.sin(u)
                k = 2.3                      # a rounded rectangle, not a circle
                sx = math.copysign(abs(cx) ** (1 / k), cx)
                sy = math.copysign(abs(cy) ** (1 / k), cy)
                off = sx * 2.5
                z = H_STACK / 2 + sy * (H_STACK / 2 + .9)
                ang = a + off / r
                line.append((r * math.cos(ang), r * math.sin(ang), z))
            lines.append(line)
    return lines


# ------------------------------------------------------- base and shaft
def base():
    m = Mesh()
    # the mounting plate, its bearing tower, and the four ears
    m += rev([(R_BASE, -3.4), (R_BASE, -1.0), (10.6, -1.0),
              (10.6, -3.4), (R_BASE, -3.4)], n=120)
    m += rev([(0, -3.4), (10.6, -3.4), (10.6, -2.6), (0, -2.6)], n=120)
    m += rev([(6.2, -2.6), (6.2, H_STACK + 1.2), (4.2, H_STACK + 1.2),
              (4.2, -2.6)], n=96)
    for i in range(4):
        a = TAU * i / 4 + TAU / 8
        c = (8.0 * math.cos(a), 8.0 * math.sin(a))
        m += rev([(1.6, -3.5), (1.6, -2.5)], n=20).translate(c[0], c[1], 0)
    # the circlip groove near the top of the tower
    m += rev([(4.2, H_STACK + .2), (3.7, H_STACK + .2),
              (3.7, H_STACK + .7), (4.2, H_STACK + .7)], n=96)
    return orient(m)


def shaft():
    return orient(rev([(0, -4.2), (R_SHAFT, -4.2), (R_SHAFT, H_BELL + 1.2),
                       (R_SHAFT - .35, H_BELL + 1.9), (0, H_BELL + 1.9)],
                      n=72, close_lo=True, close_hi=True))


def screws():
    """Four prop screws, so the exploded view has something to
    explode."""
    m = Mesh()
    for i in range(4):
        a = TAU * i / 4 + TAU / 8
        c = (8.0 * math.cos(a), 8.0 * math.sin(a))
        s = rev([(0, 0), (2.4, 0), (2.4, 1.6), (1.45, 1.6),
                 (1.45, -4.2), (0, -4.2)], n=24, close_lo=True, close_hi=True)
        m += s.translate(c[0], c[1], H_BELL + 2.1)
    return orient(m)


# --------------------------------------------------------- occluders
# Blunt versions of each part, for the depth buffer only. They are
# written by hand rather than decimated because the shapes are known
# and a can is a can.
def hulls():
    cyl = lambda r, z0, z1, n=24: rev([(0, z0), (r, z0), (r, z1), (0, z1), (0, z0)], n=n)
    ring = lambda r0, r1, z0, z1, n=24: rev(
        [(r0, z0), (r1, z0), (r1, z1), (r0, z1), (r0, z0)], n=n)
    out = {
        'motor-bell':     orient(cyl(R_BELL, 0, H_BELL + 2.0)),
        'motor-magnets':  orient(ring(R_MAG - 1.9, R_MAG, .9, H_BELL - 1.4)),
        'motor-stator':   orient(cyl(R_STAT, 0, H_STACK)),
        'motor-windings': orient(ring(8.3, 10.3, -1.1, H_STACK + 1.1)),
        'motor-base':     orient(cyl(R_BASE, -3.4, -1.0) + cyl(6.2, -3.4, H_STACK + 1.2)),
        'motor-shaft':    orient(cyl(R_SHAFT, -4.2, H_BELL + 1.9, n=16)),
    }
    sc = Mesh()
    for i in range(4):
        a = TAU * i / 4 + TAU / 8
        sc += cyl(2.4, H_BELL - 2.1, H_BELL + 4.2, n=12).translate(
            8.0 * math.cos(a), 8.0 * math.sin(a), 0)
    out['motor-screws'] = orient(sc)
    return out


PARTS = {
    'motor-bell':     bell,
    'motor-magnets':  magnets,
    'motor-stator':   stator,
    'motor-base':     base,
    'motor-shaft':    shaft,
    'motor-screws':   screws,
}

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out, exist_ok=True)
    for name, fn in PARTS.items():
        m = fn()
        n = write_stl(os.path.join(out, name + '.stl'), m)
        lo, hi = m.bbox()
        print(f'{name:16s} {n:7d} tris   '
              f'{hi[0]-lo[0]:5.1f} x {hi[1]-lo[1]:5.1f} x {hi[2]-lo[2]:5.1f} mm')
    # the windings skip the mesh entirely and are written as lines
    from kit import write_edges
    models = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(
        os.path.abspath(__file__)))), 'models')
    os.makedirs(models, exist_ok=True)
    n = write_edges(os.path.join(models, 'motor-windings.json'),
                    winding_turns(), scale=SCALE, zup=True)
    print(f'motor-windings   {n:7d} edges  (written straight to models/)')

    from kit import write_hull
    for name, m in hulls().items():
        n = write_hull(os.path.join(models, name + '-hull.json'), m,
                       scale=SCALE, zup=True)
        print(f'{name + "-hull":21s} {n:5d} tris')
