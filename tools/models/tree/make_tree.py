"""Parametric realistic broadleaf tree. Units are metres, origin at the trunk base.

blender -b --factory-startup -P make_tree.py -- --seed 7 --height 8 --crown-width 6 \
    --trunk-radius 0.17 --leaf-color 6E8C30 --out DIR [--name tree] [--no-preview]

  <name>.glb      grown skeleton, bark colour + normal map, folded leaf cards
  <name>-mid.glb  main limbs and a few large leaf cards
  <name>-far.glb  baked billboard: two crossed views and one from above
  <name>.blend    near and mid models, textures packed, for editing by hand
Every texture is made here. Leaf materials are alphaMode MASK.

The two files of the game (public/models) need no Blender render, normal map or billboard,
because the game takes its own pictures for trees far away:

blender -b --factory-startup -P tools/models/tree/make_tree.py -- --game --out public/models
"""
import argparse, json, math, os, random, struct, sys, tempfile, zlib
import bpy, bmesh
import numpy as np
from mathutils import Vector, noise
from mathutils.kdtree import KDTree

p = argparse.ArgumentParser(prog="make_tree.py")
p.add_argument("--seed", type=int, default=7)
p.add_argument("--height", type=float, default=8.0)
p.add_argument("--crown-width", type=float, default=6.0)
p.add_argument("--trunk-radius", type=float, default=0.17)
p.add_argument("--crown-base", type=float, default=0.27, help="fraction of the height")
p.add_argument("--leaf-color", default="6E8C30", help="sRGB hex")
p.add_argument("--bark-color", default="7A6A58", help="sRGB hex")
p.add_argument("--near-tris", type=int, default=8000)
p.add_argument("--mid-tris", type=int, default=800)
p.add_argument("--name", default="tree")
p.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)))
p.add_argument("--no-preview", action="store_true")
p.add_argument("--game", action="store_true", help="only the near and mid model, small WebP textures")
A = p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])

A.out = os.path.abspath(A.out)             # Blender resolves relative paths its own way
rng = random.Random(A.seed)
OFF = Vector((A.seed * 13.7 % 97, A.seed * 7.3 % 89, A.seed * 3.1 % 83))
H, R = A.height, A.crown_width / 2
Z0 = H * A.crown_base
CC = Vector((0, 0, Z0 + (H - Z0) * .47))
RZ = (H - Z0) / 2
UP = Vector((0, 0, 1))
TMP = tempfile.mkdtemp(prefix="tree")
CUTOFF = .38


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def rgb(h):
    return np.array([int(h.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def rand_dir():
    return Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()


# ================================================================ textures
def write_png(name, a):
    """a: rows top to bottom, 0..1, sRGB. Keeps the RGB under transparent pixels."""
    a = (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)
    h, w, ch = a.shape
    raw = b"".join(b"\0" + a[y].tobytes() for y in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    path = os.path.join(TMP, name + ".png")
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6 if ch == 4 else 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
    return path


def fft_noise(n, fu, fv, seed, power=2.0):
    """Tileable noise with its energy around fu cycles across and fv along."""
    g = np.random.default_rng(seed)
    ky = np.fft.fftfreq(n)[:, None] * n
    kx = np.fft.fftfreq(n)[None, :] * n
    k = np.sqrt((kx / fu) ** 2 + (ky / fv) ** 2)
    f = np.fft.fft2(g.standard_normal((n, n))) * k / (1 + k ** (power + 1))
    x = np.real(np.fft.ifft2(f))
    return x / x.std()


def bark_textures(n=512):
    s = A.seed * 101
    big = fft_noise(n, 7, 1.6, s + 1, 2.6)
    mid = fft_noise(n, 16, 5, s + 2, 2.2)
    fine = fft_noise(n, 60, 45, s + 3, 1.6)
    plates = smooth(.0, .85, np.abs(big + .25 * mid))         # deep upright fissures
    cross = smooth(.0, .16, np.abs(fft_noise(n, 5, 14, s + 4, 2.4)))
    h = plates * (.72 + .28 * cross) + .10 * mid * plates + .05 * fine
    tone = fft_noise(n, 3, 2, s + 5, 2.5)
    base = rgb(A.bark_color)
    c = base * (.40 + .72 * np.clip(h, 0, 1.2))[..., None]
    c = c * (1 + .06 * tone + .05 * fine)[..., None]
    moss = (smooth(.6, 2.2, tone) * .30)[..., None]
    c = c * (1 - moss) + np.array([.36, .38, .24]) * c.mean(-1, keepdims=True) * 2.2 * moss
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 3.2
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 3.2
    nm = np.stack([-dx, dy, np.ones_like(h)], -1)              # rows go down, +Y is up
    nm /= np.linalg.norm(nm, axis=-1, keepdims=True)
    return write_png("bark", c), write_png("bark-n", nm * .5 + .5)


def shrink(a, k):
    h, w, ch = a.shape
    al = a[..., 3:]
    b = np.concatenate([a[..., :3] * al, al], -1).reshape(h // k, k, w // k, k, ch).mean((1, 3))
    b[..., :3] /= np.maximum(b[..., 3:], 1e-6)
    return b


def bleed(a, steps=20):
    """Push leaf colour into the empty pixels so mipmaps get no halo."""
    c, m = a[..., :3] * (a[..., 3:] > .02), (a[..., 3] > .02).astype(float)
    mean = c.sum((0, 1)) / max(1, m.sum())
    for _ in range(steps):
        cs, ms = np.zeros_like(c), np.zeros_like(m)
        for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
            cs += np.roll(c * m[..., None], d, ax)
            ms += np.roll(m, d, ax)
        new = (m == 0) & (ms > 0)
        c[new] = cs[new] / ms[new][:, None]
        m[new] = 1
    c[m == 0] = mean
    return np.concatenate([c, a[..., 3:]], -1)


def leaf_texture(name, size, twigs, length, seed):
    """A spray of ovate leaves on forked twigs. Root of the spray at bottom centre."""
    g = random.Random(seed)
    n = size * 2
    img = np.zeros((n, n, 4))
    yy, xx = np.mgrid[0:n, 0:n]
    X, Y = (xx + .5) / n - .5, 1 - (yy + .5) / n              # x -0.5..0.5, y 0 at bottom
    green = rgb(A.leaf_color)
    bark = rgb(A.bark_color) * .62

    def twig(a, b, w):
        d = b - a
        t = np.clip(((X - a.x) * d.x + (Y - a.y) * d.y) / d.length_squared, 0, 1)
        dist = np.hypot(X - a.x - t * d.x, Y - a.y - t * d.y)
        img[dist < w * (1 - .55 * t)] = (*bark, 1)

    def leaf(base, ang, L):
        W = L * g.uniform(.25, .32)
        ca, sa = math.cos(ang), math.sin(ang)
        r = L * 1.15
        x0, x1 = (int((base.x + .5 + s * r) * n) for s in (-1, 1))
        y0, y1 = (int((1 - base.y + s * r) * n) for s in (-1, 1))
        sl = np.s_[max(0, y0):max(0, y1), max(0, x0):max(0, x1)]
        x, y = X[sl] - base.x, Y[sl] - base.y
        if x.size == 0:
            return
        u = (x * ca + y * sa) / L
        v = (-x * sa + y * ca) / W + .22 * np.sin(u * 3.1) * g.choice((-1, 1))
        uu = np.clip(u, 0, 1)
        hw = np.sin(np.pi * uu ** .72) ** .85 * (1 - .22 * uu) * (1 + .035 * np.sin(uu * 75))
        blade = (u > .0) & (u < 1) & (np.abs(v) < hw)
        px = img[sl]
        near = (u > -.05) & (u < 1.05) & (np.abs(v + .16) < hw + .20) & ~blade
        px[near, :3] *= .66                                    # contact shadow on what is below
        px[(u > -.14) & (u < .05) & (np.abs(v) < .07)] = (*(green * .8), 1)
        tint = g.uniform(.72, 1.20)
        warm = g.uniform(-.06, .12)
        c = green * tint * np.array([1 + warm * 1.3, 1 + warm * .3, 1 - warm])
        k = np.where(v > 0, 1.07, .90) * (1 - .14 * np.abs(v)) * (.88 + .18 * uu)
        side = np.abs(((u - .42 * np.abs(v) * W / L * 2.2) * 8.5) % 1 - .5)
        k = k * (1 + .17 * smooth(.40, .5, side))              # side veins
        rib = 1 - smooth(.03, .09, np.abs(v))
        col = c * k[..., None]
        col = col * (1 - .4 * rib[..., None]) + (c * 1.45 + .03) * .4 * rib[..., None]
        px[blade, :3] = col[blade]
        px[blade, 3] = 1

    stem = [Vector((0, 0)), Vector((g.uniform(-.03, .03), .30)), Vector((g.uniform(-.05, .05), .62)),
            Vector((g.uniform(-.06, .06), .84))]
    lines = [(stem[i], stem[i + 1], .008 - .002 * i, i == 2) for i in range(3)]
    for i in range(twigs):
        t = .12 + .62 * i / max(1, twigs - 1)
        j = 0 if t < .30 else 1 if t < .62 else 2
        a = stem[j].lerp(stem[j + 1], clamp((t - stem[j].y) / (stem[j + 1].y - stem[j].y)))
        sgn = 1 if i % 2 else -1
        ang = math.pi / 2 - sgn * g.uniform(.65, 1.15)
        ln = (.37 - .22 * abs(t - .35)) * g.uniform(.85, 1.1)
        b = a + Vector((math.cos(ang), math.sin(ang))) * ln
        lim = .5 - length * .75
        b.x, b.y = clamp(b.x, -lim, lim), clamp(b.y, length * .4, 1 - length)
        lines.append((a, b, .005, True))
    spots = []
    for a, b, w, ends in lines:
        twig(a, b, w)
        d = b - a
        ang = math.atan2(d.y, d.x)
        cnt = max(2, round(d.length / (length * .36)))
        for q in range(cnt):
            t = (q + .7) / cnt
            if a.y + d.y * t > .07:
                spots.append((a + d * t, ang + (1 if q % 2 else -1) * g.uniform(.55, 1.15)))
        if ends:
            spots.append((b, ang + g.uniform(-.2, .2)))
    g.shuffle(spots)
    for base, ang in spots:
        L = length * g.uniform(.72, 1.1)
        for _ in range(12):                                    # stay inside the card
            e = base + Vector((math.cos(ang), math.sin(ang))) * L
            if abs(e.x) < .485 and .01 < e.y < .985:
                break
            L *= .9
        leaf(base, ang, L)
    return write_png(name, bleed(shrink(img, 2)))


# ================================================================ skeleton
class Tree:
    pass


def grow():
    """Space colonisation: twigs compete for light inside the crown volume."""
    pts, par = [Vector((0, 0, 0))], [-1]
    z = 0.0
    for dz in (.10, .15, .22):
        z += dz
        pts.append(Vector((0, 0, z)))
        par.append(len(pts) - 2)
    step = H * .028
    while z < Z0 * .92:
        z += step
        q = OFF + Vector((0, 0, z * .55))
        k = clamp((z - .4) / 1.5) * H * .016
        pts.append(Vector((noise.noise(q) * k * 2, noise.noise(q + Vector((9, 3, 0))) * k * 2, z)))
        par.append(len(pts) - 2)
    trunk_n = len(pts)

    att = []
    while len(att) < 850:
        d = rand_dir()
        lump = 1 + .34 * noise.noise(d * 1.5 + OFF)
        r = rng.random() ** .42 * lump
        a = CC + Vector((d.x * R * .86 * r, d.y * R * .86 * r, d.z * RZ * .90 * r))
        a.z -= .10 * RZ * (a.xy.length / R) ** 2              # outer limbs hang a little
        if a.z > Z0 * .98:
            att.append(a)
    kill, reach = H * .043, H * .24
    kids = {}
    for _ in range(140):
        kd = KDTree(len(pts) - trunk_n + 1)
        for i in range(trunk_n - 1, len(pts)):
            kd.insert(pts[i], i)
        kd.balance()
        pull, left = {}, []
        for a in att:
            co, i, dist = kd.find(a)
            if dist < kill:
                continue
            left.append(a)
            if dist < reach or len(pts) < trunk_n + 6:
                pull.setdefault(i, Vector())
                pull[i] += (a - co).normalized()
        att, before = left, len(pts)
        for i, d in pull.items():
            along = (pts[i] - pts[par[i]]).normalized()
            d = (d.normalized() + along * .45 + UP * .10 + rand_dir() * .22).normalized()
            q = pts[i] + d * step
            if any((q - pts[c]).length < step * .45 for c in kids.get(i, ())) or len(kids.get(i, ())) > 2:
                continue
            kids.setdefault(i, []).append(len(pts))
            pts.append(q)
            par.append(i)
        if len(pts) == before:
            break

    t = Tree()
    n = len(pts)
    t.kids = [[] for _ in range(n)]
    for i in range(1, n):
        t.kids[par[i]].append(i)
    raw = [0.0] * n
    for i in range(n - 1, -1, -1):                             # pipe model
        raw[i] = sum(raw[c] ** 2.35 for c in t.kids[i]) ** (1 / 2.35) if t.kids[i] else 1.0
        raw[i] *= 1.012
    tip = A.trunk_radius * .03
    k = math.log(A.trunk_radius / tip) / math.log(raw[0])
    t.rad = [tip * v ** k for v in raw]
    main = [max(c, key=lambda q: raw[q]) if c else -1 for c in t.kids]
    for _ in range(2):                                         # take the grid jitter out
        new = [q.copy() for q in pts]
        for i in range(trunk_n, n):
            if main[i] >= 0:
                new[i] = pts[i] * .5 + (pts[par[i]] + pts[main[i]]) * .25
        pts = new
    t.pts, t.par = pts, par
    t.chains = []
    stack = [(0, -1)]
    while stack:
        i, frm = stack.pop()
        chain = [frm] if frm >= 0 else []
        while i >= 0:
            chain.append(i)
            stack += [(c, i) for c in t.kids[i] if c != main[i]]
            i = main[i]
        t.chains.append(chain)
    t.chains.sort(key=lambda c: -t.rad[c[1]] if c[0] else -9)
    return t


# ================================================================ mesh parts
class Geo:
    def __init__(self):
        self.v, self.n, self.uv, self.c, self.f = [], [], [], [], []

    def add(self, vs, ns, uvs, cs, faces):
        o = len(self.v)
        self.v += vs; self.n += ns; self.uv += uvs; self.c += cs
        self.f += [tuple(o + i for i in q) for q in faces]

    def tris(self):
        return sum(len(q) - 2 for q in self.f)


def depth(q):
    """0 in the middle of the crown, 1 at its surface."""
    d = q - CC
    return clamp(math.sqrt((d.x / R) ** 2 + (d.y / R) ** 2 + (d.z / RZ) ** 2))


def simplify(pts, rad, tol):
    keep = {0, len(pts) - 1}

    def rec(a, b):
        if b - a < 2:
            return
        ab = pts[b] - pts[a]
        best, bi = 0, a
        for i in range(a + 1, b):
            t = clamp((pts[i] - pts[a]).dot(ab) / max(1e-9, ab.length_squared))
            e = (pts[i] - pts[a] - ab * t).length + abs(rad[i] - rad[a] - (rad[b] - rad[a]) * t) * 1.5
            if e > best:
                best, bi = e, i
        if best > tol:
            keep.add(bi)
            rec(a, bi)
            rec(bi, b)
    rec(0, len(pts) - 1)
    return sorted(keep)


def wood(t, budget, coarse):
    """As many limbs, thickest first, as the triangle budget allows."""
    def build(rmin):
        g = Geo()
        for ci, ch in enumerate(t.chains):
            if ci and t.rad[ch[1]] < rmin:
                break
            ps, rs = [t.pts[i] for i in ch], [t.rad[i] for i in ch]
            if ci:
                rs[0] = min(rs[1] * 1.30, rs[0] * .92)
            r0 = rs[1]
            if coarse:
                sides, tol = (6 if ci == 0 else 3), .10 if ci else .05
            else:
                sides = 14 if ci == 0 else 8 if r0 > .05 else 6 if r0 > .028 else 4 if r0 > .013 else 3
                tol = .012 + .012 * (r0 < .03) + .02 * (r0 < .013)
            idx = simplify(ps, rs, tol)
            if ci == 0 and not coarse:
                idx = sorted(set(idx) | {0, 1, 2, 3} | set(i for i in range(len(ps)) if rs[i] > .06))
            tube(g, [ps[i] for i in idx], [rs[i] for i in idx], sides, ci == 0)
        return g
    lo, hi = 0.0, A.trunk_radius
    for _ in range(14):
        m = (lo + hi) / 2
        if build(m).tris() > budget:
            lo = m
        else:
            hi = m
    return build(hi)


def tube(g, pts, rads, sides, trunk):
    d0 = UP if trunk else (pts[1] - pts[0]).normalized()
    x = d0.orthogonal().normalized()
    vs, ns, uvs, cs, faces = [], [], [], [], []
    reps = max(1, round(math.tau * rads[min(1, len(rads) - 1)] / .55))
    v = rng.random()
    phase = rng.uniform(0, math.tau)
    m = sides + 1
    for i, (c, r) in enumerate(zip(pts, rads)):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(0, i - 1)]).normalized() if i or not trunk else UP
        x = (x - d * x.dot(d)).normalized()
        y = d.cross(x)
        if i:
            v += (c - pts[i - 1]).length * reps / (math.tau * max(.008, (r + rads[i - 1]) / 2)) * .8
        for k in range(m):
            a = math.tau * (k % sides) / sides
            o = x * math.cos(a) + y * math.sin(a)
            q = r
            if trunk:
                fl = math.exp(-c.z / .17)
                q *= 1 + fl * (.55 + .32 * math.cos(a * 5 + phase) + .16 * math.cos(a * 3 - phase))
                q *= 1 + .13 * noise.noise(o * 1.3 + Vector((0, 0, c.z * 1.1)) + OFF)
            pos = c + o * q
            vs.append(pos)
            ns.append((o + UP * (.35 * math.exp(-c.z / .17) if trunk else 0)).normalized())
            uvs.append((reps * k / sides, v))
            ao = .42 + .58 * depth(pos) if pos.z > Z0 else 1 - .25 * clamp((pos.z - Z0 * .5) / (Z0 * .5))
            if trunk:
                ao *= .62 + .38 * clamp(pos.z / .25)
            cs.append((ao, ao, ao, 1))
    for i in range(len(pts) - 1):
        for k in range(sides):
            a = i * m + k
            faces.append((a, a + 1, a + m + 1, a + m))
    g.add(vs, ns, uvs, cs, faces)


def leaf_cards(t, count, size, folded, rmax, fold=.17):
    """Cards sit on real twigs, face outwards and take the crown's own normals."""
    g = Geo()
    where = [i for i in range(1, len(t.pts)) if t.rad[i] < rmax and t.pts[i].z > Z0 * .9 and depth(t.pts[i]) > .50]
    tips = [i for i in where if not t.kids[i]]
    rng.shuffle(tips)
    order = tips[:count]
    while len(order) < count:
        rng.shuffle(where)
        order += where[:count - len(order)]
    for i in order:
        q, back = t.pts[i], t.pts[t.par[i]]
        q = q.lerp(back, rng.random() * .8)
        out = q - (CC - UP * RZ * .35)
        out = Vector((out.x / R, out.y / R, out.z / RZ)).normalized()
        d = ((t.pts[i] - back).normalized() * .55 + out * .55 + rand_dir() * .75 + UP * .05).normalized()
        L = size * rng.uniform(.75, 1.2)
        face = out + UP * .55 + rand_dir() * (.65 if folded else .35)
        face = (face - d * face.dot(d)).normalized()
        s = d.cross(face) * L * .5
        base = q - d * L * .06
        droop = UP * -.10 * L
        drop = face * (-fold * L if folded else 0)
        xs = (0, .5, 1) if folded else (0, 1)
        uvx = [1 - u for u in xs] if rng.random() < .5 else xs
        vs, ns, uvs, cs = [], [], [], []
        warm, lum = rng.uniform(-.05, .07), rng.uniform(.88, 1.10)
        for row in (0, 1):
            for u, ux in zip(xs, uvx):
                e = u * 2 - 1
                pos = base + d * L * row + s * e + drop * abs(e) + droop * row
                vs.append(pos)
                ns.append((out * .85 + face * .55 + s.normalized() * e * (.35 if folded else 0)).normalized())
                uvs.append((ux, row))
                k = lum * (.46 + .54 * depth(pos) ** 1.5) * (.86 + .14 * clamp((pos.z - Z0) / (H - Z0)))
                cs.append((clamp(k * (1 + warm)), clamp(k), clamp(k * (1 - warm)), 1))
        w = len(xs)
        # d x face runs to the card's right, so this winding faces outwards
        g.add(vs, ns, uvs, cs, [(j, j + 1, j + w + 1, j + w) for j in range(w - 1)])
    return g


def extents(vs):
    return [min(q[i] for q in vs) for i in range(3)], [max(q[i] for q in vs) for i in range(3)]


def fit(vs):
    """Stretch the last few percent so the crown has exactly the asked size."""
    a, b = extents(vs)
    lo = (-R, -R, max(a[2], Z0 * .85))
    hi = (R, R, H)
    for q in vs:
        for i in range(3):
            q[i] = lo[i] + (q[i] - a[i]) / (b[i] - a[i]) * (hi[i] - lo[i])


# ================================================================ scene and files
def load_image(path, colour=True, jpeg=0):
    im = bpy.data.images.load(path)
    if jpeg:
        im.pixels[0]                           # force the lazy load before renaming
        jpg = path[:-4] + ".jpg"
        im.file_format = "JPEG"
        im.filepath_raw = jpg
        im.save(quality=jpeg)
        im = bpy.data.images.load(jpg)
    im.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    return im


def principled(m):
    m.use_nodes = True
    return next(q for q in m.node_tree.nodes if q.type == "BSDF_PRINCIPLED")


def material(name, image, normal=None, alpha=False, single_sided=False):
    m = bpy.data.materials.new(name)
    b = principled(m)
    nt = m.node_tree
    b.inputs["Roughness"].default_value = .75 if alpha else .95
    b.inputs["Metallic"].default_value = 0
    tx = nt.nodes.new("ShaderNodeTexImage")
    tx.image = image
    nt.links.new(tx.outputs["Color"], b.inputs["Base Color"])
    if alpha:
        nt.links.new(tx.outputs["Alpha"], b.inputs["Alpha"])
    if normal:
        tn, nm = nt.nodes.new("ShaderNodeTexImage"), nt.nodes.new("ShaderNodeNormalMap")
        tn.image = normal
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    m.use_backface_culling = single_sided or not alpha
    return m


def make_object(name, parts):
    v, f, n, uv, c, mi = [], [], [], [], [], []
    for k, (g, _) in enumerate(parts):
        o = len(v)
        v += g.v; n += g.n; uv += g.uv; c += g.c
        f += [tuple(o + i for i in q) for q in g.f]
        mi += [k] * len(g.f)
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(q) for q in v], [], f)
    loops = np.zeros(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", loops)
    layer = me.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", np.array(uv, np.float32)[loops].ravel())
    col = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    col.data.foreach_set("color", np.array(c, np.float32).ravel())
    me.color_attributes.active_color = col
    for _, m in parts:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", mi)
    me.polygons.foreach_set("use_smooth", [True] * len(f))
    me.normals_split_custom_set_from_vertices([tuple(q) for q in n])
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def export(ob, path):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                              export_normals=True, export_texcoords=True, export_vertex_color="ACTIVE",
                              export_animations=False, export_image_format="WEBP" if A.game else "AUTO",
                              export_image_quality=82)
    # Blender writes BLEND for a linked alpha; the game wants a depth-writing cut-out.
    with open(path, "rb") as f:
        d = f.read()
    n = struct.unpack("<I", d[12:16])[0]
    j, rest = json.loads(d[20:20 + n]), d[20 + n:]
    for m in j["materials"]:
        if m.get("alphaMode") == "BLEND":
            m["alphaMode"], m["alphaCutoff"] = "MASK", CUTOFF
    t = json.dumps(j, separators=(",", ":")).encode()
    t += b" " * (-len(t) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sIIII", b"glTF", 2, 20 + len(t) + len(rest), len(t), 0x4E4F534A) + t + rest)
    prim = [q for m in j["meshes"] for q in m["primitives"]]
    pos = [j["accessors"][q["attributes"]["POSITION"]] for q in prim]
    print("GLB", os.path.basename(path), os.path.getsize(path), "bytes; tris",
          [j["accessors"][q["indices"]]["count"] // 3 for q in prim], "attrs", sorted(prim[0]["attributes"]),
          "min", [round(min(a["min"][i] for a in pos), 2) for i in range(3)],
          "max", [round(max(a["max"][i] for a in pos), 2) for i in range(3)],
          "mats", [(m["name"], m.get("alphaMode"), m.get("doubleSided", False)) for m in j["materials"]],
          "images", [(i["mimeType"], j["bufferViews"][i["bufferView"]]["byteLength"]) for i in j["images"]])


def cycles(sc, samples):
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.transparent_max_bounces = 48
    sc.view_settings.view_transform = "Standard"
    if "cycles" not in bpy.context.preferences.addons:
        return
    pr = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            pr.compute_device_type = kind
            pr.refresh_devices()
        except Exception:
            continue
        if any(d.type == kind for d in pr.devices):
            for d in pr.devices:
                d.use = d.type == kind
            sc.cycles.device = "GPU"
            return


def world(sc, colour, strength):
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    bg = next(q for q in sc.world.node_tree.nodes if q.type == "BACKGROUND")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (*colour, 1), strength


def camera(sc, loc, aim, lens=50, ortho=None):
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    cam.location = loc
    d = Vector(aim) - Vector(loc)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler() if abs(d.normalized().z) < .999 else (0, 0, 0)
    cam.data.lens = lens
    if ortho:
        cam.data.type, cam.data.ortho_scale = "ORTHO", ortho
    sc.camera = cam


def bake_far(near, lo, hi):
    """Photograph the near model in even light: side, side, above -> one 512 atlas."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=near)
    cycles(sc, 48)
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    world(sc, (1, 1, 1), 1.6)
    half = max(-lo[0], -lo[1], hi[0], hi[1]) * 1.01
    top = hi[2] * 1.005
    atlas = np.zeros((512, 512, 4))
    # location, aim, metres w, h, atlas cell x, y, w, h (rows from the top)
    views = [((0, -30, top / 2), (0, 0, top / 2), half * 2, top, 0, 0, 256, 352),
             ((30, 0, top / 2), (0, 0, top / 2), half * 2, top, 256, 0, 256, 352),
             ((0, 0, 40), (0, 0, 0), half * 2, half * 2, 0, 352, 160, 160)]
    for i, (loc, aim, w, h, cx, cy, cw, ch) in enumerate(views):
        k = 720 / max(w, h)
        sc.render.resolution_x, sc.render.resolution_y = round(w * k), round(h * k)
        camera(sc, loc, aim, ortho=max(w, h))
        sc.render.filepath = os.path.join(TMP, "view%d.png" % i)
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(sc.render.filepath)
        im.scale(cw, ch)
        a = np.array(im.pixels[:], np.float64).reshape(ch, cw, 4)[::-1]
        a = np.clip(a, 0, 1)
        a[..., 3] = np.clip(a[..., 3] * 1.25, 0, 1)            # thin edges survive the cut-out
        a[[0, -1] if i == 2 else [0], :, 3] = 0
        a[:, [0, -1], 3] = 0
        atlas[cy:cy + ch, cx:cx + cw] = bleed(a, 14)
    path = write_png("far", atlas)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    g = Geo()
    zt = Z0 + (H - Z0) * .45
    v1 = 1 - 352 / 512
    quads = [([(-half, 0, 0), (half, 0, 0), (half, 0, top), (-half, 0, top)], (0, v1, .5, 1), (0, -1, 0)),
             ([(0, -half, 0), (0, half, 0), (0, half, top), (0, -half, top)], (.5, v1, 1, 1), (1, 0, 0)),
             ([(-half, -half, zt), (half, -half, zt), (half, half, zt), (-half, half, zt)],
              (0, 0, 160 / 512, 160 / 512), (0, 0, 1))]
    for q, (u0, w0, u1, w1), nrm in quads:
        uv = [(u0, w0), (u1, w0), (u1, w1), (u0, w1)]
        for sgn in (1, -1) if nrm[2] == 0 else (1,):           # own back faces: no flipped light
            n = (Vector(nrm) * sgn * .55 + UP * .8).normalized() if nrm[2] == 0 else UP
            g.add([Vector(c) for c in q], [n] * 4, uv, [(1, 1, 1, 1)] * 4,
                  [(0, 1, 2, 3) if sgn > 0 else (3, 2, 1, 0)])
    return make_object(A.name + "-far", [(g, material("tree-billboard", load_image(path), alpha=True,
                                                      single_sided=True))])


def preview(files, path):
    """Renders the exported files, not the scene, with a 1.75 m figure for scale."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    cycles(sc, 160)
    w = A.crown_width

    def put(f, x, rot=0.0):
        old = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=f)
        e = bpy.data.objects.new("h", None)
        sc.collection.objects.link(e)
        for o in set(bpy.data.objects) - old:
            if o is not e and o.parent is None:
                o.parent = e
        e.location, e.rotation_euler = (x, 0, 0), (0, 0, rot)
        return set(bpy.data.objects) - old - {e}
    put(files[0], -w * 1.12)
    put(files[1], 0)
    far = put(files[2], w * 1.12, .5)
    bpy.context.view_layer.update()
    for o in far:                                              # Cycles has no backface culling
        if o.type != "MESH":
            continue
        o.visible_shadow = False
        bm = bmesh.new()
        bm.from_mesh(o.data)
        mw = o.matrix_world
        eye = Vector((0, -w * 4.6, 1.9))
        away = [f for f in bm.faces
                if (mw.to_3x3() @ f.normal).dot(eye - mw @ f.calc_center_median()) <= 0]
        bmesh.ops.delete(bm, geom=away, context="FACES")
        bm.to_mesh(o.data)

    def flat(name, c):
        m = bpy.data.materials.new(name)
        b = principled(m)
        b.inputs["Base Color"].default_value, b.inputs["Roughness"].default_value = (*c, 1), 1
        return m
    bpy.ops.mesh.primitive_plane_add(size=900)
    bpy.context.object.data.materials.append(flat("ground", (.115, .135, .06)))
    person = flat("person", (.10, .13, .22))
    px = -w * .56
    bpy.ops.mesh.primitive_cylinder_add(radius=.19, depth=1.48, location=(px, -1.5, .74))
    bpy.context.object.data.materials.append(person)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.13, location=(px, -1.5, 1.62))
    bpy.context.object.data.materials.append(person)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle, sun.data.color = 4.2, .01, (1, .94, .84)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
    sc.collection.objects.link(sun)
    world(sc, (.42, .60, .88), .95)
    sc.render.resolution_x, sc.render.resolution_y = 1800, 900
    camera(sc, (0, -w * 4.6, 1.9), (0, 0, H * .47))
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    sc.render.resolution_x, sc.render.resolution_y = 1100, 1100
    camera(sc, (-w * 1.12 + 2.2, -5.2, 1.7), (-w * 1.12, 0, H * .42), 28)
    sc.render.filepath = path.replace("preview", "preview-close")
    bpy.ops.render.render(write_still=True)


# ================================================================ build
bpy.ops.wm.read_factory_settings(use_empty=True)
os.makedirs(A.out, exist_ok=True)
FILES = [os.path.join(A.out, A.name + s + ".glb") for s in ("", "-mid", "-far")]
SIZE = H * .088                                                # near card length

tree = grow()
state = rng.getstate()
probe = leaf_cards(tree, 700, SIZE, True, A.trunk_radius * .14)
lo, hi = extents(probe.v)                                      # fit the asked size closely
sx = A.crown_width / max(hi[0] - lo[0], hi[1] - lo[1])
sz = (H - Z0) / (hi[2] - Z0)
for q in tree.pts:
    k = clamp(q.z / Z0)
    q.x, q.y = q.x * (1 + (sx - 1) * k), q.y * (1 + (sx - 1) * k)
    if q.z > Z0:
        q.z = Z0 + (q.z - Z0) * sz
rng.setstate(state)

bark, bark_n = bark_textures()
leaf = leaf_texture("leaves", 512, 7, .17, A.seed + 5)
leaf_mid = leaf_texture("leaves-mid", 256, 12, .095, A.seed + 6)
M_BARK = material("tree-bark", load_image(bark, jpeg=82), None if A.game else load_image(bark_n, False, jpeg=85))
M_LEAF = material("tree-leaves", load_image(leaf), alpha=True)

gw = wood(tree, int(A.near_tris * .36), False)
gl = leaf_cards(tree, (A.near_tris - gw.tris()) // 4, SIZE, True, A.trunk_radius * .14)
fit(gl.v)
near = make_object(A.name, [(gw, M_BARK), (gl, M_LEAF)])
export(near, FILES[0])
lo, hi = extents(gw.v + gl.v)
print("skeleton nodes", len(tree.pts), "chains", len(tree.chains))

small = bpy.data.images.load(bark)
small.scale(128, 128)
small.filepath_raw, small.file_format = os.path.join(TMP, "bark-mid.png"), "PNG"
small.save()
gw = wood(tree, int(A.mid_tris * .2), True)
# deeply folded: a flat card seen from the side would be a streak
gl = leaf_cards(tree, (A.mid_tris - gw.tris()) // 4, SIZE * 2.15, True, A.trunk_radius * .14, .42)
fit(gl.v)
mid = make_object(A.name + "-mid", [(gw, material("tree-bark-mid", load_image(small.filepath_raw, jpeg=80))),
                                    (gl, material("tree-leaves-mid", load_image(leaf_mid), alpha=True))])
export(mid, FILES[1])
if A.game:
    sys.exit()
mid.location.x = A.crown_width * 1.2
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(A.out, A.name + ".blend"), copy=True, compress=True)
export(bake_far(FILES[0], lo, hi), FILES[2])
if not A.no_preview:
    preview(FILES, os.path.join(A.out, "preview.png"))
