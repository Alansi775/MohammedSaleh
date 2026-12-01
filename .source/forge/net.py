"""
The network, as a place to fly through.

Four layers of neurons, laid out the way everybody already draws a
network: a column per layer, every unit joined to every unit in the
one after it. Nothing clever. The point is that a visitor should
know what they are looking at in the first second, and then be
taken through it.

The layers stand in the y–z plane and the signal runs along +x, so
a camera travelling input -> hidden -> output passes through the
plane of each layer in turn with its units going by on either side.
That is the whole reason the geometry is this and not a stack of
feature maps: you cannot fly through a wall, and a wall is what a
stack of maps is.

The units are solid, so they occlude. The connections are lines,
because that is what a connection is.

    python3 .source/forge/net.py out
"""

import math, os, sys
from kit import Mesh, rev, orient, write_stl, write_hull, write_edges, write_balls

TAU = 2 * math.pi

# how many units in each layer
LAYERS = [8, 12, 12, 6]
DX  = 520.0      # between one layer and the next
DY  = 62.0       # between one unit and the unit below it
R   = 26.0       # a unit

# one unit per layer is lit the whole way through: something to
# follow once the camera is inside and the rest is rushing past
LIT = [3, 4, 8, 2]


def pos(li, i):
    return (li * DX, (i - (LAYERS[li] - 1) / 2) * DY, 0.0)


def ball(c, r, n=18, rings=9):
    """A unit. A sphere reads as a neuron with no explanation."""
    prof = []
    for k in range(rings + 1):
        a = -math.pi / 2 + math.pi * k / rings
        prof.append((math.cos(a) * r, math.sin(a) * r))
    m = rev(prof, n=n)
    return m.map(lambda p: (p[0] + c[0], p[1] + c[1], p[2] + c[2]))


def units():
    m = Mesh()
    for li, n in enumerate(LAYERS):
        for i in range(n):
            if i == LIT[li]:
                continue
            m += ball(pos(li, i), R)
    return orient(m)


def units_lit():
    """The path, a little larger, so it reads as the one carrying
    something."""
    m = Mesh()
    for li in range(len(LAYERS)):
        m += ball(pos(li, LIT[li]), R * 1.35, n=22, rings=11)
    return orient(m)


def units_hull():
    m = Mesh()
    for li, n in enumerate(LAYERS):
        for i in range(n):
            r = R * 1.35 if i == LIT[li] else R
            m += ball(pos(li, i), r, n=10, rings=5)
    return orient(m)


def links():
    """Every unit to every unit in the next layer. All of them: a
    sample would be a lie about what a dense layer is, and at this
    spacing the full set still reads as lines rather than as grey."""
    out = []
    for li in range(len(LAYERS) - 1):
        for i in range(LAYERS[li]):
            if i == LIT[li]:
                continue
            for j in range(LAYERS[li + 1]):
                if j == LIT[li + 1]:
                    continue
                out.append([pos(li, i), pos(li + 1, j)])
    return out


def links_lit():
    """One path, end to end.

    It used to be the whole fan into and out of every lit unit,
    which is more honest and completely unreadable: a hundred bright
    lines crossing the picture say nothing you can follow. One line
    through the network says the thing the scene is about.
    """
    return [[pos(li, LIT[li]), pos(li + 1, LIT[li + 1])]
            for li in range(len(LAYERS) - 1)]


def rails():
    """One upright at each layer, and nothing else.

    This was a box at first, drawn at the full height of the tallest
    layer in both directions. The network is flat, so the box was
    twice as deep as the thing inside it and the camera spent the
    scene indoors. Then it was the box's two long rails, which swept
    right across the picture from every angle. A layer needs a mark
    saying where it is; it does not need a frame.
    """
    out = []
    for li, n in enumerate(LAYERS):
        x = li * DX
        h = (n - 1) / 2 * DY + R * 2.2
        out.append([(x, -h, 0), (x, h, 0)])
    return out


def ball_list(lit):
    out = []
    for li, n in enumerate(LAYERS):
        for i in range(n):
            if (i == LIT[li]) != lit:
                continue
            out.append((pos(li, i), R * (1.35 if lit else 1.0)))
    return out


PARTS  = {}
HULLS  = {'nn-units': units_hull}
WIRES  = {'nn-links': links, 'nn-litlinks': links_lit, 'nn-rails': rails}
BALLS  = {'nn-units': lambda: ball_list(False), 'nn-lit': lambda: ball_list(True)}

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
        print(f'{name:14s} {n:7d} tris   '
              f'{hi[0]-lo[0]:6.0f} x {hi[1]-lo[1]:5.0f} x {hi[2]-lo[2]:5.0f}')
    for name, fn in HULLS.items():
        n = write_hull(os.path.join(models, name + '-hull.json'), fn(), zup=False)
        print(f'{name + "-hull":19s} {n:6d} tris')
    for name, fn in WIRES.items():
        n = write_edges(os.path.join(models, name + '.json'), fn(), zup=False)
        print(f'{name:14s} {n:7d} edges')
    for name, fn in BALLS.items():
        n = write_balls(os.path.join(models, name + '.json'), fn())
        print(f'{name:14s} {n:7d} units')
