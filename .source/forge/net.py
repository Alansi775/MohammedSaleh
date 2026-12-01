"""
The network, as a solid.

The point of building it this way is that the camera has to be able
to fly through it. A diagram of a network is a picture you look at;
a stack of plates with real thickness and real gaps is a place, and
you can put the lens between two of them.

It runs along +x, the way the signal does:

    three convolution blocks  ->  the recurrent row  ->  the head

A block is a stack of feature maps standing upright, each a thin
plate, spaced far enough apart to fly between. Later blocks hold
more maps and smaller ones: the trade the architecture makes, drawn.
The kernel sits between two blocks with its lines of sight running
to the one cell it produces.

Numbers are provisional — the shape of the real model, not its
weights. They live in ARCH and nowhere else, so correcting them is
one edit.

    python3 .source/forge/net.py out
"""

import math, os, sys
from kit import (Mesh, rev, orient, write_stl, write_hull, write_edges,
                 rrect, loft, frame, strip)

TAU = 2 * math.pi

# maps, map width (across), map height (up)
ARCH = [
    {'x':   0, 'n': 10, 'w': 104, 'h': 78, 'gap': 7.0, 'cols': 4, 'rows': 3},
    {'x': 230, 'n': 14, 'w':  80, 'h': 60, 'gap': 6.0, 'cols': 4, 'rows': 3},
    {'x': 430, 'n': 18, 'w':  58, 'h': 44, 'gap': 5.0, 'cols': 3, 'rows': 2},
]
LSTM_X, LSTM_N = 650, 5
HEAD_X, N_OUT  = 840, 6

U = (0, 0, 1)      # across
V = (0, 1, 0)      # up
W = (1, 0, 0)      # along the network


def plate(x, w, h, t, r=6.0, n=4):
    f = frame(U, V, W, (x, 0, 0))
    o = rrect(w, h, r, n)
    return loft(f(o, 0), f(o, t))


def fmap(x, w, h, t, cols, rows, n=3):
    """A feature map: a frame with a grid of cells in it.

    Drawn as a solid plate the stack is a wall, and a camera put
    inside it sees the back of the nearest sheet and nothing else.
    Cut the cells and the same stack becomes a place you can fly
    through — which is also closer to what a feature map is.
    """
    m = Mesh()
    f = frame(U, V, W, (x, 0, 0))
    bar = 3.2
    O = rrect(w, h, 6.0, n)
    I = rrect(w - bar * 2, h - bar * 2, 4.0, n)
    O0, O1, I0, I1 = f(O, 0), f(O, t), f(I, 0), f(I, t)
    m += strip(O0, O1)          # outside
    m += strip(I1, I0)          # inside
    m += strip(I0, O0)          # front face
    m += strip(O1, I1)          # back face
    # the mullions: what turns one window into a grid of cells
    iw, ih = w - bar * 2, h - bar * 2
    for c in range(1, cols):
        u = -iw / 2 + iw * c / cols
        r = [(u - 1.1, -ih / 2), (u + 1.1, -ih / 2), (u + 1.1, ih / 2), (u - 1.1, ih / 2)]
        m += loft(f(r, 0), f(r, t))
    for q in range(1, rows):
        v = -ih / 2 + ih * q / rows
        r = [(-iw / 2, v - 1.1), (iw / 2, v - 1.1), (iw / 2, v + 1.1), (-iw / 2, v + 1.1)]
        m += loft(f(r, 0), f(r, t))
    return m


def maps(n=3):
    """Every feature map in every block, as a frame of its own."""
    m = Mesh()
    for b in ARCH:
        for i in range(b['n']):
            x = b['x'] + i * (2.2 + b['gap'])
            m += fmap(x, b['w'], b['h'], 2.2, b['cols'], b['rows'], n)
    return orient(m)


def maps_hull():
    return maps(n=1)


def kernels():
    """The kernel, and the single cell it lands on, once per join."""
    m = Mesh()
    for k in range(len(ARCH) - 1):
        a, b = ARCH[k], ARCH[k + 1]
        xa = a['x'] + (a['n'] - 1) * (1.8 + a['gap'])
        m += plate(xa + 6, 26, 26, 14, r=3.0, n=3)          # the kernel
        m += plate(b['x'] - 8, 9, 9, 6, r=1.5, n=2)         # where it lands
    return orient(m)


def sight():
    """The lines from the corners of a kernel to the cell it makes,
    and the long run of the signal down the middle of the stack."""
    lines = []
    for k in range(len(ARCH) - 1):
        a, b = ARCH[k], ARCH[k + 1]
        xa = a['x'] + (a['n'] - 1) * (1.8 + a['gap']) + 13
        for sz, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            lines.append([(xa, sy * 13, sz * 13), (b['x'] - 5, 0, 0)])
    return lines


def cells():
    """The recurrent row: the same cell, five times, because that is
    what recurrence is."""
    m = Mesh()
    for i in range(LSTM_N):
        x = LSTM_X + i * 34
        m += plate(x, 46, 46, 22, r=7.0, n=4)
        for g in (-14, 0, 14):                               # three gates
            f = frame(U, V, W, (x + 22, 0, 0))
            o = rrect(7, 26, 2.0, 2)
            o = [(u + g, v) for u, v in o]
            m += loft(f(o, 0.0), f(o, 3.0))
    return orient(m)


def cells_hull():
    m = Mesh()
    for i in range(LSTM_N):
        m += plate(LSTM_X + i * 34, 46, 46, 22, r=7.0, n=1)
    return orient(m)


def recur():
    """The loop back: each cell hands the next one its own state."""
    lines = []
    for i in range(LSTM_N - 1):
        x0 = LSTM_X + i * 34 + 22
        x1 = LSTM_X + (i + 1) * 34
        line = []
        for s in range(21):
            t = s / 20
            line.append((x0 + (x1 - x0) * t,
                         26 + math.sin(math.pi * t) * 17,
                         0))
        lines.append(line)
    return lines


def head():
    """The last state flattened into a column, and six outputs, one
    of which is allowed to be bigger than the rest."""
    m = Mesh()
    COL = 18
    for i in range(COL):
        y = (i - (COL - 1) / 2) * 7.4
        m += rev([(0, HEAD_X), (3.4, HEAD_X), (3.4, HEAD_X + 4), (0, HEAD_X + 4)],
                 n=20).map(lambda p: (p[2], p[1] + y, p[0]))
    for o in range(N_OUT):
        y = (o - (N_OUT - 1) / 2) * 26
        win = o == 2
        r = 11.0 if win else 7.0
        m += rev([(0, HEAD_X + 150), (r, HEAD_X + 150),
                  (r, HEAD_X + 150 + (9 if win else 5)),
                  (0, HEAD_X + 150 + (9 if win else 5))],
                 n=28).map(lambda p: (p[2], p[1] + y, p[0]))
    return orient(m)


def head_wires():
    lines = []
    COL = 18
    for i in range(COL):
        y = (i - (COL - 1) / 2) * 7.4
        for o in range(N_OUT):
            oy = (o - (N_OUT - 1) / 2) * 26
            if (i + o) % 3:                   # a sample, not the whole sheet
                continue
            lines.append([(HEAD_X + 4, y, 0), (HEAD_X + 150, oy, 0)])
    return lines


def feed():
    """What carries one stage into the next, drawn as four rails so
    the eye has something to follow between the blocks."""
    lines = []
    stops = [b['x'] + (b['n'] - 1) * (1.8 + b['gap']) for b in ARCH]
    runs = [(stops[-1] + 6, LSTM_X),
            (LSTM_X + (LSTM_N - 1) * 34 + 22, HEAD_X)]
    for x0, x1 in runs:
        for sz, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            lines.append([(x0, sy * 20, sz * 20), (x1, sy * 20, sz * 20)])
    return lines


PARTS = {'net-maps': maps, 'net-kernels': kernels,
         'net-cells': cells, 'net-head': head}
HULLS = {'net-maps': maps_hull, 'net-cells': cells_hull,
         'net-head': head}
WIRES = {'net-sight': sight, 'net-recur': recur,
         'net-headwires': head_wires, 'net-feed': feed}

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
        print(f'{name:16s} {n:7d} tris   '
              f'{hi[0]-lo[0]:6.0f} x {hi[1]-lo[1]:5.0f} x {hi[2]-lo[2]:5.0f}')
    for name, fn in HULLS.items():
        n = write_hull(os.path.join(models, name + '-hull.json'), fn(), zup=False)
        print(f'{name + "-hull":21s} {n:6d} tris')
    for name, fn in WIRES.items():
        n = write_edges(os.path.join(models, name + '.json'), fn(), zup=False)
        print(f'{name:16s} {n:7d} edges')
