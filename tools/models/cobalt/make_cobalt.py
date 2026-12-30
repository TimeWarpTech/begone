"""Builds cobalt.glb / cobalt-mid.glb / cobalt-far.glb.
blender -b --factory-startup -P make_cobalt.py -- <out dir> [paint hex]
"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
from geo import *
ARG = sys.argv[sys.argv.index('--')+1:]
OUT = ARG[0]; PAINT = ARG[1] if len(ARG) > 1 else '5b626b'
def lin(h): return tuple(((c/12.92) if c <= .04045 else ((c+.055)/1.055)**2.4) for c in (int(h[i:i+2], 16)/255 for i in (0, 2, 4)))
# name: colour, metallic, roughness, alpha, emission colour, strength
MATS = {
 'Paint': (lin(PAINT), .55, .32, 1, None, 0), 'Glass': ((.012,.016,.018), 0, .04, .62, None, 0), 'GlassOpaque': ((.012,.016,.02), 0, .06, 1, None, 0),
 'Trim': ((.012,.012,.013), 0, .38, 1, None, 0), 'Gap': ((.004,.004,.004), 0, .9, 1, None, 0), 'Chrome': ((.78,.79,.80), 1, .12, 1, None, 0),
 'Grille': ((.006,.006,.007), 0, .6, 1, None, 0), 'Slat': ((.03,.03,.033), 0, .3, 1, None, 0), 'Under': ((.008,.008,.008), 0, .95, 1, None, 0),
 'HeadlightGlass': ((.55,.6,.65), 0, .03, .10, None, 0), 'LampHousing': ((.055,.057,.06), .7, .25, 1, None, 0),
 'Headlight': ((.72,.74,.78), .6, .12, 1, (1,.96,.88), .12), 'DRL': ((.8,.82,.85), .3, .2, 1, (1,1,1), .25), 'Indicator': ((.8,.25,.02), 0, .25, 1, (1,.35,.02), .08),
 'FogLight': ((.85,.86,.85), .2, .12, 1, (1,.9,.7), .15), 'TaillightGlass': ((.15,.002,.007), 0, .08, 1, None, 0),
 'Taillight': ((.55,.008,.018), 0, .14, 1, (1,.01,.02), .18), 'ReverseLight': ((.75,.75,.75), .2, .15, 1, (1,1,1), .05),
 'Plate': ((.62,.63,.64), 0, .5, 1, None, 0), 'Tyre': ((.012,.012,.012), 0, .85, 1, None, 0), 'Rim': ((.55,.56,.57), .9, .28, 1, None, 0),
 'Brake': ((.10,.10,.10), .7, .5, 1, None, 0), 'Interior': ((.022,.020,.019), 0, .85, 1, None, 0), 'Seat': ((.045,.028,.020), 0, .7, 1, None, 0),
}
def material(n):
    m = bpy.data.materials.get(n)
    if m: return m
    c, me, ro, al, ec, es = MATS[n]
    m = bpy.data.materials.new(n); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; I = b.inputs
    I['Base Color'].default_value = (*c, 1); I['Metallic'].default_value = me; I['Roughness'].default_value = ro; I['Alpha'].default_value = al
    if ec: I['Emission Color'].default_value = (*ec, 1); I['Emission Strength'].default_value = es
    if n == 'Paint': I['Coat Weight'].default_value = 1.; I['Coat Roughness'].default_value = .04
    if al < 1:
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
    m.use_backface_culling = al == 1
    m.diffuse_color = (*c, al)
    return m

class Soup:
    def __init__(s): s.t = []; s.n = []; s.m = []
    def tri(s, p, n, m):
        p = np.asarray(p, float); n = np.asarray(n, float)
        g = np.cross(p[1]-p[0], p[2]-p[0]); a = np.linalg.norm(g)
        if a < 1e-8: return
        if n.ndim == 1: n = np.array([n]*3)
        if g@n.sum(0) < 0: p = p[[0,2,1]]; n = n[[0,2,1]]
        s.t.append(p); s.n.append(n); s.m.append(m)
    def quad(s, a, b, c, d, n, m):
        n = np.asarray(n, float)
        if n.ndim == 1: n = np.array([n]*4)
        s.tri([a,b,c], n[[0,1,2]], m); s.tri([a,c,d], n[[0,2,3]], m)
    def flatquad(s, a, b, c, d, m, out):
        g = np.cross(np.subtract(b, a), np.subtract(d, a)); l = np.linalg.norm(g)
        if l < 1e-10: g = np.cross(np.subtract(c, a), np.subtract(d, a)); l = max(np.linalg.norm(g), 1e-12)
        g = g/l; g = g*np.sign(g@np.asarray(out) or 1); s.quad(a, b, c, d, g, m)
    def mirror(s):
        for p, n, m in list(zip(s.t, s.n, s.m)):
            s.t.append((p*[-1,1,1])[[0,2,1]]); s.n.append((n*[-1,1,1])[[0,2,1]]); s.m.append(m)
        return s
    def add(s, o, off=(0,0,0)):
        for p, n, m in zip(o.t, o.n, o.m): s.t.append(p+np.array(off)); s.n.append(n); s.m.append(m)
    def box(s, c, sz, m, taper=1., tilt=0.):
        c = np.array(c, float); h = np.array(sz, float)/2; ca, sa = np.cos(tilt), np.sin(tilt)
        v = {}
        for i in (-1,1):
            for j in (-1,1):
                for k in (-1,1):
                    f = taper if j > 0 else 1; q = np.array([i*h[0]*f, j*h[1], k*h[2]*f]); v[i,j,k] = c+[q[0], q[1]*ca+q[2]*sa, q[2]*ca-q[1]*sa]
        for ax in range(3):
            for sg in (-1,1):
                o = [x for x in range(3) if x != ax]; q = []
                for a, b in ((-1,-1),(1,-1),(1,1),(-1,1)):
                    k = [0]*3; k[ax] = sg; k[o[0]] = a; k[o[1]] = b; q.append(v[tuple(k)])
                s.flatquad(*q, m, np.mean(q, 0)-c)
    def lathe(s, prof, seg, m, side=1, phase=0.):
        """profile (radius, x) revolved about X"""
        prof = np.array(prof, float); a = np.linspace(0, 2*np.pi, seg+1)+phase
        d = np.diff(prof, axis=0); en = np.stack([d[:,1], -d[:,0]], -1); en /= np.linalg.norm(en, axis=1, keepdims=True)+1e-12
        if s.flip: en = -en
        vn = np.zeros_like(prof); 
        for i in range(len(prof)):
            l = en[max(i-1,0)]; r = en[min(i,len(en)-1)]; vn[i] = l+r if l@r > .55 else 0
        P = lambda i, t: np.array([prof[i,1]*side, prof[i,0]*np.cos(t), prof[i,0]*np.sin(t)])
        N = lambda q, t: np.array([q[1]*side, q[0]*np.cos(t), q[0]*np.sin(t)])/max(np.linalg.norm(q),1e-9)
        for i in range(len(prof)-1):
            n0 = vn[i] if vn[i].any() else en[i]; n1 = vn[i+1] if vn[i+1].any() else en[i]
            for t0, t1 in zip(a[:-1], a[1:]): s.quad(P(i,t0), P(i,t1), P(i+1,t1), P(i+1,t0), [N(n0,t0),N(n0,t1),N(n1,t1),N(n1,t0)], m)
    flip = False
    def obj(s, name, pivot=(0,0,0), parent=None):
        T = np.array(s.t)-np.array(pivot); N = np.array(s.n); N = N/np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-9)
        cv = lambda v: np.stack([v[...,0], -v[...,2], v[...,1]], -1)
        T, N = cv(T).reshape(-1,3), cv(N).reshape(-1,3)
        key, idx, inv = np.unique(np.round(T, 5), axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1,3)
        good = (inv[:,0] != inv[:,1]) & (inv[:,1] != inv[:,2]) & (inv[:,0] != inv[:,2])
        srt = np.sort(inv, 1); _, first = np.unique(np.c_[srt, np.array([hash(m)%9973 for m in s.m]), np.sign(np.linalg.det(np.eye(3)))*np.ones(len(inv), int)*0+[int(x) for x in (N.reshape(-1,3,3).sum(1)@[.31,.52,.79] > 0)]], axis=0, return_index=True)
        keep = np.zeros(len(inv), bool); keep[first] = True; good &= keep
        me = bpy.data.meshes.new(name); me.from_pydata(T[idx].tolist(), [], inv[good].tolist())
        names = sorted(set(s.m)); [me.materials.append(material(n)) for n in names]
        me.polygons.foreach_set('material_index', [names.index(m) for m, g in zip(s.m, good) if g])
        me.polygons.foreach_set('use_smooth', [True]*int(good.sum()))
        assert len(me.polygons) == good.sum()
        me.normals_split_custom_set(N.reshape(-1,3,3)[good].reshape(-1,3).tolist())
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
        o.location = (pivot[0], -pivot[2], pivot[1])
        if parent: o.parent = parent
        return o

# ------------------------------------------------------------------ 2D helpers
def inpoly(p, poly):
    x, y = p[:,0], p[:,1]; r = np.zeros(len(p), bool); q = np.asarray(poly)
    for (x0,y0),(x1,y1) in zip(q, np.roll(q, -1, 0)):
        c = (y0 > y) != (y1 > y)
        with np.errstate(divide='ignore', invalid='ignore'): r ^= c & (x < (x1-x0)*(y-y0)/(y1-y0)+x0)
    return r
def resample(p, seg, closed):
    p = [np.asarray(q, float) for q in p]; o = []
    for a, b in zip(p, p[1:]+(p[:1] if closed else [])):
        n = max(1, int(np.ceil(np.linalg.norm(b-a)/seg))); o += [a+(b-a)*i/n for i in range(n)]
    if not closed: o.append(p[-1])
    return np.array(o)
def smooth(p, closed=True, it=1):
    p = np.array(p, float)
    for _ in range(it):
        q = np.roll(p, -1, 0) if closed else p[1:]; a = p if closed else p[:-1]
        r = np.stack([a*.75+q*.25, a*.25+q*.75], 1).reshape(-1,2)
        p = r if closed else np.r_[p[:1], r[1:-1], p[-1:]]
    return p
def rounded(p, r):
    """closed polygon with corners cut by a three-point fillet"""
    p = np.asarray(p, float); o = []
    for i in range(len(p)):
        a, b, c = p[i-1], p[i], p[(i+1)%len(p)]; la, lc = np.linalg.norm(a-b), np.linalg.norm(c-b); ra, rc = min(r, .42*la), min(r, .42*lc)
        q0, q1 = b+(a-b)/la*ra, b+(c-b)/lc*rc; cs = (a-b)@(c-b)/la/lc
        if cs < -.985: o.append(b)
        else: o += [q0, .25*q0+.5*b+.25*q1, q1]
    return np.array(o)
def area(p): p = np.asarray(p); q = np.roll(p, -1, 0); return .5*np.sum(p[:,0]*q[:,1]-q[:,0]*p[:,1])
def offs(p, d, closed=True):
    """miter offset; closed: positive d shrinks"""
    p = np.asarray(p, float); n = len(p); o = []
    sg = 1 if not closed or area(p) > 0 else -1
    for i in range(n):
        a = p[i-1] if closed or i > 0 else None; b = p[(i+1)%n] if closed or i < n-1 else None
        e = [v/max(np.linalg.norm(v), 1e-9) for v in ([p[i]-a] if a is not None else [])+([b-p[i]] if b is not None else [])]
        nn = [np.array([-v[1], v[0]]) for v in e]; m = sum(nn); m = m/max(np.linalg.norm(m), 1e-9)
        o.append(p[i]+sg*d*m/max(m@nn[0], .45))
    return np.array(o)
def offc(P, d):
    """offset that keeps points of the centre line on the centre line"""
    P = np.asarray(P, float); q = offs(P, d); q[P[:,0] < 1e-6, 0] = 0; q[P[:,0] > S-1e-6, 0] = S
    return q
def strip(p, w): p = np.asarray(p, float); return np.r_[offs(p, w/2, False), offs(p, -w/2, False)[::-1]]

def build(F, NF_, outer, holes, regions, grid, seg, soup, keepclear=.018, exact=None, fixed=(), base='Paint'):
    """Constrained triangulation in parameter space.
    regions: (polygon, material, depth, seg or None); the first that contains a triangle wins."""
    pts, edges = [], []
    def loop(p):
        b = len(pts); pts.extend(p); n = len(p); edges.extend((b+i, b+(i+1)%n) for i in range(n))
    loop(outer)
    for h in holes: loop(h)
    for r in regions: loop(resample(r[0], r[3] or seg, True))
    c = np.array(pts); e = np.array(edges); a, d = c[e[:,0]], c[e[:,1]]-c[e[:,0]]
    def clear(g, r):
        g = np.asarray(g, float).reshape(-1, 2); g = g[inpoly(g, outer)]
        t = np.clip(((g[:,None]-a)*d).sum(-1)/np.maximum((d*d).sum(-1), 1e-12), 0, 1)
        return g[np.linalg.norm(g[:,None]-(a+t[...,None]*d), axis=-1).min(1) > r]
    g = clear(grid, keepclear); fx_ = clear(fixed, .007)
    if len(fx_) and len(g): g = g[np.linalg.norm(g[:,None]-fx_, axis=-1).min(1) > .03]
    g = np.r_[g, fx_]
    v, _, f, *_ = delaunay_2d_cdt([Vector(q) for q in np.r_[c, g].tolist()], edges, [], 0, 1e-5)
    v = np.array([tuple(q) for q in v]); f = np.array([t for t in f])
    cen = v[f].mean(1); ok = inpoly(cen, outer)
    for h in holes: ok &= ~inpoly(cen, h)
    f, cen = f[ok], cen[ok]
    lab = np.full(len(f), -1)
    for i in range(len(regions)-1, -1, -1): lab[inpoly(cen, regions[i][0])] = i
    P = F(v[:,0], v[:,1]); N = NF_(v[:,0], v[:,1])
    if exact is not None:
        for q, p3, n3 in exact:
            i = np.linalg.norm(v-q, axis=1).argmin()
            if np.linalg.norm(v[i]-q) < 1e-4: P[i] = p3; N[i] = n3
    dep = np.array([regions[i][2] if i >= 0 else 0. for i in lab]); E = {}
    for k, tr in enumerate(f):
        soup.tri(P[tr]-N[tr]*dep[k], N[tr], regions[lab[k]][1] if lab[k] >= 0 else base)
        for i in range(3): E.setdefault(tuple(sorted((tr[i], tr[(i+1)%3]))), []).append(k)
    def wall(i, j, d0, d1, m, toward):
        q = [P[i]-N[i]*d0, P[j]-N[j]*d0, P[j]-N[j]*d1, P[i]-N[i]*d1]; soup.flatquad(*q, m, toward-(P[i]+P[j])/2)
    for (i, j), ks in E.items():
        if len(ks) == 2 and abs(dep[ks[0]]-dep[ks[1]]) > 1e-6:
            lo, hi = sorted(ks, key=lambda k: dep[k]); wall(i, j, dep[lo], dep[hi], 'Trim' if regions[lab[hi]][1] in ('Glass','Trim') else 'Grille', P[f[hi]].mean(0))
    return v, f, lab, P, N, E, cen

# ------------------------------------------------------------------ features, measured on the photos (metres)
def sid(px, py):
    x = .83
    for _ in range(6):
        z, y = sp(px, py, x); s = s_from_z(float(z), float(y)); x = float(A(s, min(float(y), float(ytop(s))))[0])
    return (s, float(y))
SD = lambda l: np.array([sid(*p) for p in l])
zs = lambda z, y: (s_from_z(z, y), y)
fx = lambda x, y: (s_from_x(x, y) if x > 0 else 0., y)
rx = lambda x, y: (s_from_x(x, y, True) if x > 0 else S, y)
yt = lambda s: float(ytop(s))
DLO = SD([(457,236),(450,227),(456,215),(480,192),(522,167),(560,143),(600,123),(640,112),(700,106.5),(800,104.5),(920,106),(1000,110.5),(1060,119),(1120,136),(1180,160),(1230,186),(1270,212),(1296,238),(1312,268),(1100,262),(900,254),(680,245)])
W1 = rounded(SD([(461,230),(468,214),(486,196),(517,175),(517,233)]), .022)
W2 = rounded(SD([(533,234),(533,168),(566,147),(604,129),(642,118.5),(702,113),(800,111),(838,112),(848,120),(853,150),(858,247)]), .022)
W3 = rounded(SD([(942,250),(926,140),(923,122),(934,116),(1000,117.5),(1058,126),(1116,142),(1174,166),(1222,191),(1240,204),(1244,263)]), .022)
FDOOR = [(1362,259),(1371,282),(1376.5,320),(1379,370),(1378,430),(1374,480),(1366,530),(1360,570),(1357,590)]
DTOP = [(1362,259),(1340,235),(1300,208),(1260,185),(1220,162),(1180,142),(1140,127),(1080,109),(1000,97),(900,88),(800,85.5),(700,88),(640,93),(600,100),(560,116),(520,137),(480,163),(440,195),(420,218),(411,240),(409,262),(413,288),(422,302),(460,352),(500,398),(540,443),(580,487),(610,525),(628,547),(650,568),(690,579),(800,581),(1000,583),(1357,590)]
MID = [(893,190),(901,255),(913,320),(919,380),(919,440),(915,500),(911,550),(909,581)]
LAMP = np.array([zs(1.452,.893), zs(1.60,.852), zs(1.72,.778), zs(1.845,.732), zs(1.975,.700), fx(.58,.683), fx(.515,.700), fx(.449,.770), fx(.505,.803)])
def lamptop():
    a = LAMP[-1][0]; b = zs(1.50, .88)[0]
    return [(s, yt(s)-.007) for s in np.linspace(a, b, 8)]
LAMP = np.r_[LAMP[:-1], lamptop()]
SLIT = np.array([(0,.803), fx(.25,.803), fx(.44,.797), fx(.47,.785), fx(.40,.766), fx(.2,.764), (0,.764)])
FRAME = np.array([(0,.709), fx(.2,.709), fx(.40,.709), fx(.432,.700), fx(.462,.668), fx(.44,.640), fx(.36,.587), fx(.28,.556), fx(.12,.538), (0,.536)])
INTAKE = np.array([(0,.449), fx(.2,.450), fx(.49,.459), fx(.455,.415), fx(.40,.355), fx(.33,.322), fx(.2,.316), (0,.315)])
FOG = np.array([zs(1.862,.462), fx(.69,.456), fx(.615,.448), fx(.575,.395), fx(.525,.322), fx(.65,.318), zs(1.80,.325)])
TLO = np.array([zs(-1.884,.985), zs(-1.92,1.012), zs(-1.965,1.034), rx(.575,1.044), rx(.549,1.004), rx(.529,.845), zs(-2.018,.775), zs(-1.955,.875)])
TLI = np.array([rx(.541,1.004), rx(.33,.991), rx(.325,.972), rx(.39,.876), rx(.42,.861), rx(.521,.848)])
STRIPR = np.array([rx(.482,.742), rx(.445,.668), rx(.42,.657), (S,.657), (S,.742)])
RECESS = np.array([rx(.44,.603), rx(.31,.420), rx(.27,.404), (S,.404), (S,.603)])
PLATE_W, PLATE_H = .400, .130

def pline(p, soup, w, h, m, base=0., F=A, closed=False, seg=.09, Nf=None):
    """raised trim strip following the surface"""
    p = resample(p, seg, closed); a, b = offs(p, w/2, closed), offs(p, -w/2, closed); a2, b2 = offs(p, w*.3, closed), offs(p, -w*.3, closed)
    Nf = Nf or NA; R = []
    for q, d in ((a, base), (a2, base+h), (b2, base+h), (b, base)):
        if F is A: q = np.c_[np.clip(q[:,0], 0, S), q[:,1]]
        P, N = F(q[:,0], q[:,1]), Nf(q[:,0], q[:,1]); R.append((P+N*d, N))
    n = len(p)
    for i in range(n if closed else n-1):
        j = (i+1)%n
        for k in range(3):
            (P0,N0),(P1,_) = R[k], R[k+1]; q = [P0[i],P0[j],P1[j],P1[i]]
            soup.flatquad(*q, m, N0[i]+(0 if k == 1 else .0))
def NA(s, y):
    n = nrm(A, s, y); P = A(s, y); n = n*np.sign((n*(P-np.array([0,.55,0])*1.-np.stack([0*P[...,0],0*P[...,0],np.clip(P[...,2],-1.2,1.0)],-1))).sum(-1, keepdims=True)); 
    n = n*np.array([1,1,1]); n[...,0] = np.where((np.asarray(s) < 1e-6)|(np.asarray(s) > S-1e-6), 0, n[...,0]); return n/np.linalg.norm(n, axis=-1, keepdims=True)
def NB(x, z):
    ex = np.interp(z, EZ, EX); x = np.minimum(x, ex*.985); n = nrm(B, x, np.clip(z, EZ[0]+.004, EZ[-1]-.004)); n = n*np.sign(n[...,1:2]); n[...,0] = np.where(np.asarray(x) < 1e-6, 0, n[...,0])
    n = n/np.linalg.norm(n, axis=-1, keepdims=True)
    # the height field is steep where E closes in front and behind: use the centre-line slope there
    k = np.clip(np.maximum((-1.98-z)/.10, (z-1.92)/.12), 0, 1)[...,None]; dz = (C(z+.02)-C(z-.02))/.04
    e = np.stack([np.where(x < 1e-6, 0, .30*x), np.ones_like(dz), -dz], -1); e = e/np.linalg.norm(e, axis=-1, keepdims=True); n = n*(1-k)+e*k
    return n/np.linalg.norm(n, axis=-1, keepdims=True)

def archpts(hz, n, R=ARCH_R):
    yb = lambda z: float(ybot(s_from_z(z, .3))); o = []
    a = np.linspace(np.pi+.32, -.32, n); P = [(hz+R*np.cos(t), HUB_Y+R*np.sin(t)) for t in a]
    return [p for p in P if p[1] > yb(p[0])+.004]

STAT = {}
def shell(level):
    """body half; level 0 near, 1 mid"""
    near = level == 0; so = Soup()
    seg = .075 if near else .16
    na = 19 if near else 11
    # outer outline of band A: bottom (with the arches cut out) then the edge line E back to the front
    bot = []; arcs = []
    F_, R_ = archpts(HUB_F, na), archpts(HUB_R, na)
    def run(s0, s1, d): return [(s, float(ybot(s))) for s in np.linspace(s0, s1, max(2, int(np.ceil((s1-s0)/d))+1))]
    sF = [(s_from_z(z, y), y) for z, y in F_[::-1]] if F_[0][0] < F_[-1][0] else [(s_from_z(z, y), y) for z, y in F_]
    sR = [(s_from_z(z, y), y) for z, y in R_[::-1]] if R_[0][0] < R_[-1][0] else [(s_from_z(z, y), y) for z, y in R_]
    d = .11 if near else .4
    outer = run(0, sF[0][0], d)+sF+run(sF[-1][0], sR[0][0], .3 if near else 1.)+sR+run(sR[-1][0], S, d)
    if near:
        dens = np.unique(np.round(np.r_[np.linspace(0, .5, 7), np.linspace(.5, 1.7, 20), np.linspace(1.7, s_from_z(.35,1.4), 7), np.linspace(s_from_z(.35,1.4), s_from_z(-1.2,1.35), 14), np.linspace(s_from_z(-1.2,1.35), S-.6, 18), np.linspace(S-.6, S, 8)], 4))
    else: dens = np.array([0, .3, .5, .65, .85, 1.1, s_from_z(1.33,.95), s_from_z(1.12,1.03), s_from_z(.75,1.2), s_from_z(.35,1.42), s_from_z(0,1.46), s_from_z(-.6,1.46), s_from_z(-1.15,1.38), s_from_z(-1.5,1.2), s_from_z(-1.75,1.08), S-.95, S-.75, S-.6, S-.3, S])
    dens[0], dens[-1] = 0., S
    top = [(s, yt(s)) for s in dens]; step = .06 if near else .25
    YS = (.342,.42,.50,.60,.70,.80,.90,.985,1.06,1.15,1.25,1.34) if near else (.36,.50,.66,.85,1.0,1.2)
    cl = lambda s: [(s, y) for y in YS if float(ybot(s))+.02 < y < yt(s)-.05]+([(s, yt(s)-.027)] if near else [])
    outer[-1] = (S, outer[-1][1]); outer = np.array(outer+cl(S)+top[::-1]+cl(0.)[::-1])
    TA = np.array(top); PA = A(TA[:,0], TA[:,1]); NN = NA(TA[:,0], TA[:,1])+NB(PA[:,0], PA[:,2]); NN /= np.linalg.norm(NN, axis=1, keepdims=True)
    exA = [(q, p, n) for q, p, n in zip(TA, PA, NN)]; exB = [(p[[0,2]], p, n) for p, n in zip(PA, NN)]
    # grid
    gs = np.r_[np.linspace(.04, .5, 6), np.linspace(.56, 1.75, 20), np.arange(1.88, S2, .19), np.linspace(S2+.05, S-.55, 10), np.linspace(S-.44, S-.10, 4)] if near else np.r_[.15, .3, .5, .7, .95, 1.2, 1.5, np.arange(1.8, S2, .38), S-1.45, S-1.2, S-.95, S-.75, S-.5, S-.25]
    g = []
    for i, s in enumerate(gs):
        yb_, t = float(ybot(s)), yt(s); ry = float(RY(s))
        if near: ys = [y for y in YS if yb_+.03 < y < t-max(ry, .03)-.035]
        else: ys = [y for y in YS if yb_+.05 < y < t-ry*1.2]+[]
        g += [(s, y) for y in ys if y > yb_+.02]
    fix = [(s, yt(s)-max(float(RY(s)), .03)*k) for s in dens[1:-1] for k in ((.32,.66,1.) if float(RY(s)) > .045 else (.9,))] if near else [(s, yt(s)-max(float(RY(s)), .03)*k) for s in dens[1:-1] for k in (.45, 1.1)]
    # regions
    R = []
    if near:
        G = lambda p, w=.0045, s=.12: R.append((strip(resample(p, s, False), w), 'Gap', 0, None))
        G(np.r_[SD(FDOOR)]); G(SD(DTOP), s=.10); G(SD(MID)); G(SD([(1363,259),(1385,250),(1401,238)]))
        G([zs(-2.02,.772), sid(124,383), sid(140,391), sid(220,397), sid(240,410), sid(270,438), sid(296,455)])
        G([rx(.526,.843), rx(.505,.79), rx(.482,.742)]); G([rx(.545,1.012), rx(.553,1.06), (S-.0-(S-s_from_x(.556,1.09,True)), yt(s_from_x(.556,1.09,True))-.002)])
        t = np.linspace(.50, s_from_z(1.16, .99), 16); R.append((np.array([(s, yt(s)-.0005) for s in t]+[(s, yt(s)-.0052) for s in t[::-1]]), 'Gap', 0, .2))
        cz, cy = sid(319,339); a = np.linspace(0, 2*np.pi, 19)[:-1]
        R.append((np.c_[cz+.078*np.cos(a), cy+.079*np.sin(a)], 'Paint', 0, .2)); R.append((np.c_[cz+.082*np.cos(a), cy+.083*np.sin(a)], 'Gap', 0, .2))
        G([zs(1.70,.766), zs(1.69,.71), zs(1.665,.655), zs(1.655,.44+.2)], .004)
        for W_ in (W1, W2, W3): R.append((W_, 'Glass', .009, .12))
        R.append((DLO, 'Trim', .005, .12))
        for h in ((525,323), (985,333)):
            c = np.array(sid(*h)); a = np.linspace(0, 2*np.pi, 15)[:-1]; r = lambda e: np.sign(e)*np.abs(e)**.7
            R.append((c+np.c_[.092*r(np.cos(a)), .040*r(np.sin(a))+.006*r(np.cos(a))], 'Paint', .016, .2))
        R.append((LAMP, 'HeadlightGlass', 0, .08)); R.append((offs(LAMP, -.004), 'Gap', 0, .08))
        R.append((SLIT, 'Grille', .03, .08)); R.append((offc(FRAME, .010), 'Grille', .045, .07)); R.append((INTAKE, 'Grille', .05, .08))
        R.append((FOG, 'Trim', .03, .08))
        band = lambda P, a, b, m: (R.append((offs(P, b), 'TaillightGlass', 0, .07)), R.append((offs(P, a), m, 0, .07)))
        rvo = np.array([zs(-2.022,.862), rx(.541,.888), rx(.538,.856), zs(-2.005,.822)]); rvi = np.array([rx(.516,.893), rx(.415,.893), rx(.405,.874), rx(.513,.860)])
        R.append((rvo, 'ReverseLight', 0, .1)); R.append((rvi, 'ReverseLight', 0, .1))
        cut = lambda P, y0: np.array([(s, max(y, y0)) for s, y in P])
        band(np.array([zs(-1.895,.982), zs(-1.965,1.010), rx(.572,1.012), rx(.553,.990), rx(.541,.905), zs(-2.02,.888), zs(-1.96,.93)]), .004, .024, 'Taillight')
        band(np.array([rx(.533,.988), rx(.345,.974), rx(.395,.904), rx(.522,.905)]), .003, .021, 'Taillight')
        R.append((TLI, 'TaillightGlass', 0, .08)); R.append((TLO, 'TaillightGlass', 0, .08))
        R.append((offs(TLI, -.004), 'Gap', 0, .1)); R.append((offs(TLO, -.004), 'Gap', 0, .1))
        R.append((STRIPR, 'Trim', .008, .09)); R.append((offc(STRIPR, -.005), 'Gap', 0, .09)); R.append((RECESS, 'Paint', .035, .08))
    else:
        s3 = lambda P, idx: np.asarray(P)[idx]
        R.append((s3(DLO, [0,2,4,6,8,10,12,14,16,18]), 'GlassOpaque', 0, .6)); R.append((s3(LAMP, [0,3,6,7,9,14]), 'LampHousing', 0, .3))
        R.append((s3(SLIT, [0,2,4,6]), 'Grille', 0, .5)); R.append((s3(FRAME, [0,2,4,7,9]), 'Grille', 0, .5)); R.append((s3(INTAKE, [0,2,5,7]), 'Grille', 0, .5))
        R.append((s3(FOG, [0,2,4,6]), 'Trim', 0, .5)); R.append((s3(TLO, [0,3,5,6]), 'Taillight', 0, .5)); R.append((s3(TLI, [0,1,3,5]), 'Taillight', 0, .5)); R.append((STRIPR[[0,1,3,4]], 'Trim', 0, .5))
    v, f, lab, P, N, E, cen = build(A, NA, outer, [], R, g, seg, so, .016 if near else .035, exA, fix)
    STAT['A'] = len(so.t); paintlike = [i for i in range(len(f)) if (lab[i] < 0 or R[lab[i]][1] in ('Paint','Trim','Gap'))]
    if near:
        inner = Soup()
        sl = np.linspace(s_from_z(1.0,.93), s_from_z(-1.72,.93), 14); lo = [(s, .93) for s in np.linspace(sl[0], sl[-1], 5)]
        build(lambda s, y: A(s, y)-NA(s, y)*.02, lambda s, y: -NA(s, y), np.array(lo+[(s, yt(s)-.004) for s in sl[::-1]]), [resample(w, .16, True) for w in (W1, W2, W3)], [], [(s, yt(s)-.05) for s in sl[2:-2:2]], .2, inner, .02, base='Interior')
        # headlamp housing behind the lens
        li = [i for i, r in enumerate(R) if r[1] == 'HeadlightGlass'][0]; T = [k for k in range(len(f)) if lab[k] == li]; cnt = {}
        for k in T:
            so.tri(P[f[k]]-N[f[k]]*.045, N[f[k]], 'LampHousing')
            for i in range(3): e = (f[k][i], f[k][(i+1)%3]); cnt.setdefault(tuple(sorted(e)), []).append(k)
        for (i, j), ks in cnt.items():
            if len(ks) == 1: so.flatquad(P[i], P[j], P[j]-N[j]*.045, P[i]-N[i]*.045, 'Trim', P[f[ks[0]]].mean(0)-(P[i]+P[j])/2)
        def bowl(s, y, r, m, base, bulge=.35, seg=12, ring=True, dirn=None):
            p, n = A(s, y), NA(np.array(s), np.array(y)); n = n if dirn is None else np.array(dirn)/np.linalg.norm(dirn); c = p-NA(np.array(s), np.array(y))*base
            u = np.cross([0,1,0], n); u /= np.linalg.norm(u); w = np.cross(n, u)
            cs = [c+r*(u*np.cos(t)+w*np.sin(t)) for t in np.linspace(0, 2*np.pi, seg+1)]
            for a, b in zip(cs, cs[1:]):
                na_, nb = (a-c)/r*.6+n, (b-c)/r*.6+n; so.tri([a, b, c+n*r*bulge], [na_, nb, n], m)
                if ring: so.flatquad(a, b, c+(b-c)*1.22+n*.014, c+(a-c)*1.22+n*.014, 'Chrome', n)
        bowl(*fx(.605,.752), .043, 'Headlight', .034, dirn=(.25,0,1)); bowl(*fx(.510,.752), .030, 'Headlight', .034, dirn=(.15,0,1)); bowl(*zs(1.80,.790), .022, 'Indicator', .034, ring=False, dirn=(.7,0,1))
        t = np.linspace(LAMP[7][0]+.09, LAMP[-1][0]-.03, 9); pline([(s, yt(s)-.024) for s in t], so, .013, .006, 'DRL', -.030)
        pline([fx(.655,.795), fx(.665,.755), fx(.625,.700)], so, .012, .006, 'Chrome', -.032)
        # chrome
        pline(smooth(FRAME[1:-1], False)[:0].tolist()+FRAME.tolist(), so, .021, .008, 'Chrome', -.003, seg=.07)
        pline([(0,.757), fx(.2,.757), fx(.38,.758), fx(.43,.763), fx(.475,.785)], so, .015, .008, 'Chrome', 0, seg=.08)
        def span(poly, y):
            q = np.asarray(poly); xs = [a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]) for a, b in zip(q, np.roll(q, -1, 0)) if (a[1] > y) != (b[1] > y)]; return max(xs)
        for y in (.680, .652, .624, .596, .568): e = span(FRAME, y)-.012; pline([(s, y) for s in np.linspace(0, e, 5)], so, .009, .007, 'Slat', -.030, seg=.2)
        pline([(s, .784) for s in np.linspace(0, span(SLIT, .784)-.02, 5)], so, .008, .006, 'Slat', -.022, seg=.2)
        pline([(s, .384) for s in np.linspace(0, span(INTAKE, .384)-.005, 5)], so, .017, .012, 'Slat', -.034, seg=.2)
        for x in (.21, .35): pline([fx(x, .325), fx(x+.012, .448)], so, .010, .010, 'Slat', -.040, seg=.2)
        pline([FOG[0]+[0,-.004], FOG[6]+[0,.006]], so, .012, .010, 'Chrome', 0, seg=.2); pline([FOG[6]+[0,.006], FOG[5]+[0,.006], FOG[4]+[.0,.006]], so, .012, .010, 'Chrome', 0, seg=.07)
        bowl(*fx(.700,.390), .038, 'FogLight', .008, dirn=(.45,0,1))
        belt = SD([(457,239),(680,247.5),(900,256),(1100,264.5),(1296,272)]); pline(belt, so, .013, .005, 'Chrome', 0, seg=.18)
        pline(SD([(645,565.5),(903,570)]), so, .016, .005, 'Chrome', 0, seg=.3); pline(SD([(914,570.3),(1354,576)]), so, .016, .005, 'Chrome', 0, seg=.3)
        for h in ((525,323), (985,333)):   # door handles
            c = np.array(sid(*h)); pline([c+[-.094,.006], c+[-.05,.014], c+[.05,.012], c+[.094,-.002]], so, .032, .016, 'Paint', -.004, seg=.2)
        STAT['innerA'] = len(inner.t); so.add(inner)
        # mirror: housing lofted along X
        def ring(x, cy, cz, hy, hz, n=10, k=.55): 
            a = np.linspace(0, 2*np.pi, n+1)[:-1]; r = lambda e: np.sign(e)*np.abs(e)**k
            return np.stack([np.full(n, x), cy+hy*r(np.sin(a)), cz+hz*r(np.cos(a))], -1)
        MR = [ring(.838,1.020,.72,.022,.055), ring(.868,1.046,.70,.055,.088), ring(.93,1.054,.69,.062,.092), ring(.980,1.052,.68,.052,.074), ring(1.0025,1.048,.672,.026,.038)]
        cm = np.array([.90,1.045,.69])
        for a, b in zip(MR, MR[1:]):
            for i in range(10):
                j = (i+1)%10; q = [a[i],a[j],b[j],b[i]]; nn = [(p-cm)*[1.0,1.3,1.1] for p in q]
                back = np.mean(q, 0)[2] < .60; so.quad(*q, [n/np.linalg.norm(n) for n in nn], 'Trim' if np.mean(q,0)[1] < 1.0 else 'Paint')
        for r_ in (MR[0], MR[-1]):
            for i in range(1, 9): so.tri([r_[0], r_[i], r_[i+1]], [np.sign(r_[0][0]-.9), 0, 0], 'Trim' if r_ is MR[0] else 'Paint')
        so.flatquad([.872,1.006,.603],[.965,1.008,.594],[.965,1.102,.594],[.872,1.094,.603], 'Chrome', [0,0,-1])
        so.box((.825,1.002,.72), (.09,.022,.07), 'Trim')
    else: so.box((.915,1.052,.712), (.17,.115,.12), 'Paint', .8)
    STAT['A+trim'] = len(so.t)
    # ---- top surface
    pe = PA[:, [0,2]]; outB = np.r_[pe, [[0, pe[-1,1]]]] if pe[-1,0] > 1e-6 else pe
    zz = np.linspace(pe[0,1], pe[-1,1], 40 if near else 2)[1:-1]
    zf = np.r_[np.linspace(pe[0,1], 1.25, 8), np.linspace(1.15, .4, 6), np.linspace(.2, -1.0, 7), np.linspace(-1.2, -1.75, 6), np.linspace(-1.86, pe[-1,1], 6)][1:-1] if near else np.array([2.0,1.7,1.16,.38,-.45,-1.2,-1.78])
    ctr = [(0., z) for z in zf[::-1]]; outB = np.r_[pe, ctr]
    ex = lambda z: np.interp(z, EZ, EX)
    U = np.linspace(0, 1, 7 if near else 4)
    ws = np.array([(.945*u*ex(1.14-.15*u*u), 1.14-.15*u*u) for u in U]+[(.945*ex(z), z) for z in ((.85,.7,.55,.45) if near else ())]+[(.93*u*ex(.375-.05*u*u), .375-.05*u*u) for u in U[::-1]])
    rs = np.array([(.93*u*ex(-1.215+.03*u*u), -1.215+.03*u*u) for u in U]+[(.93*ex(z), z) for z in ((-1.3,-1.45,-1.58) if near else ())]+[(.88*u*ex(-1.775+.11*u*u), -1.775+.11*u*u) for u in U[::-1]])
    RB = []
    if near:
        i_ = lambda P, d: offc(P, d)
        RB.append((i_(ws, .028), 'Glass', .004, .13)); RB.append((ws, 'Trim', .002, .13)); RB.append((i_(rs, .022), 'Glass', .004, .13)); RB.append((rs, 'Trim', .002, .13))
        RB.append((np.array([(.93*u*ex(1.15-.15*u*u), 1.146-.15*u*u) for u in U]+[(.93*u*ex(1.2-.15*u*u), 1.205-.13*u*u) for u in U[::-1]]), 'Trim', .012, .13))
        RB.append((strip([(.965*ex(z), z) for z in np.linspace(.33, -1.12, 8)], .006), 'Gap', 0, .3))
        RB.append((strip([(.60,-1.665),(.592,-1.78),(.575,-1.92),(PA[np.abs(PA[:,0]-.556+(PA[:,2] > 0)*9).argmin()][0], PA[np.abs(PA[:,0]-.556+(PA[:,2] > 0)*9).argmin()][2]+.004)], .0045), 'Gap', 0, .2))
        gb = [(u*ex(z), z) for z in np.r_[np.linspace(2.09, 1.3, 9), np.linspace(1.05, .45, 5), np.linspace(.28, -1.12, 8), np.linspace(-1.3, -1.7, 4), np.linspace(-1.83, -2.16, 5)] for u in ((.17,.34,.5,.62,.74,.85,.94) if z > 1.25 or z < -1.8 else (.25,.5,.72,.88))]
    else:
        RB.append((ws, 'GlassOpaque', 0, .8)); RB.append((rs, 'GlassOpaque', 0, .8)); gb = [(u*ex(z), z) for z in (1.95,1.75,1.5,1.3,.1,-.3,-.7,-1.0,-1.9,-2.05) for u in (.35,.65,.9)]
    v, f, lab, P, N, E, cen = build(B, NB, outB, [], RB, gb, .14 if near else .4, so, .022 if near else .12, exB)
    if near:
        T_ = lambda zs_, f_: [(f_*ex(z), z) for z in zs_]
        for za, zb in ((.36, -1.20),):
            zz = np.linspace(za, zb, 6)
            for z0, z1 in zip(zz, zz[1:]):
                for u0, u1 in ((0,.4),(.4,.75),(.75,1.)):
                    X_ = np.array([u0*ex(z0), u1*ex(z0), u1*ex(z1), u0*ex(z1)]); Z_ = np.array([z0,z0,z1,z1]); n_ = NB(X_, Z_); so.quad(*(B(X_, Z_)-n_*.022), -n_, 'Interior')
        for zz in (np.linspace(1.0,.36,5), np.linspace(-1.20,-1.68,4)):
            for z0, z1 in zip(zz, zz[1:]):
                X_ = np.array([.90*ex(z0), ex(z0), ex(z1), .90*ex(z1)]); Z_ = np.array([z0,z0,z1,z1]); n_ = NB(X_, Z_); so.quad(*(B(X_, Z_)-n_*.022), -n_, 'Interior')
    STAT['A+B'] = len(so.t)
    # ---- wheel wells and floor
    for pts in (sF, sR):
        q = A(np.array([p[0] for p in pts]), np.array([p[1] for p in pts])); xi = .52; i_ = q*[0,1,1]+[xi,0,0]; c = i_.mean(0)
        for a, b, e, g_ in zip(q, q[1:], i_[1:], i_): so.flatquad(a, b, e, g_, 'Under', [0, c[1]-(a[1]+b[1])/2-.05, c[2]-(a[2]+b[2])/2])
        for a, b in zip(i_, i_[1:]): so.tri([a, b, [xi, .24, c[2]]], [1,0,0], 'Under')
    zF, zR = [(A(*p[0])[2], A(*p[-1])[2]) for p in (sF, sR)]
    B_ = [p for p in outer if abs(p[1]-float(ybot(p[0]))) < 1e-6]; B3 = A(np.array([p[0] for p in B_]), np.array([p[1] for p in B_])); o = []
    for i, p in enumerate(B3):
        o.append(p)
        if i+1 < len(B3):
            q = B3[i+1]
            for z0, z1 in (zF, zR):
                if p[2] >= z0-.06 and q[2] <= z1+.06 and p[2]-q[2] > .4: o += [np.array([.52,.24,p[2]]), np.array([.52,.24,q[2]])]
    for a, b in zip(o, o[1:]): so.quad(a, b, [0,b[1]-.004,b[2]], [0,a[1]-.004,a[2]], [0,-1,0], 'Under')
    STAT['half'] = len(so.t); print('STAT', STAT); return so

def plates(so, near):
    for z, y, sgn in ((2.1985, .437, 1), (Z_REAR+(.0085 if near else -.002), .497, -1)):
        w, h = PLATE_W/2, PLATE_H/2; q = [np.array([a*w, y+b*h, z]) for a, b in ((-1,-1),(1,-1),(1,1),(-1,1))]
        so.flatquad(*q, 'Plate', [0,0,sgn])
        if near:
            for a, b in zip(q, q[1:]+q[:1]): so.flatquad(a, b, b-[0,0,sgn*.012], a-[0,0,sgn*.012], 'Trim', (a+b)/2-[0,y,z])
def cabin(so):
    so.quad([-.70,.30,1.05],[.70,.30,1.05],[.70,.30,-1.5],[-.70,.30,-1.5], [0,1,0], 'Interior')
    so.box((0,.86,.93), (1.44,.20,.34), 'Interior', .94); so.box((0,.62,.98), (1.40,.36,.20), 'Interior'); so.box((.36,.985,.83), (.36,.07,.14), 'Interior', .8)
    so.box((0,.50,.15), (.20,.30,1.3), 'Interior', .85); so.box((0,.945,-1.50), (1.30,.03,.50), 'Interior')
    for sx in (.36, -.36):
        so.box((sx,.50,.12), (.50,.20,.52), 'Seat', .94); so.box((sx,.86,-.20), (.48,.62,.13), 'Seat', .80, -.22); so.box((sx,1.245,-.275), (.25,.17,.085), 'Seat', .82, -.12)
        so.box((sx,1.12,-1.29), (.24,.15,.08), 'Seat', .82, -.25)
    so.box((0,.50,-.80), (1.26,.22,.50), 'Seat', .97); so.box((0,.80,-1.14), (1.26,.56,.14), 'Seat', .95, -.35)
    for sx in (.76, -.76): so.box((sx,.72,-.15), (.05,.50,2.2), 'Interior')
    c = np.array([.36,.985,.60]); ax = np.array([0,.42,-.91]); u = np.array([1,0,0]); w = np.cross(ax, u); pt = lambda t, r: c+r*(u*np.cos(t)+w*np.sin(t))
    T = np.linspace(0, 2*np.pi, 15)
    for a, b in zip(T, T[1:]):
        for (r0,h0),(r1,h1) in (((.168,0),(.182,.014)),((.182,.014),(.196,0)),((.196,0),(.182,-.014)),((.182,-.014),(.168,0))):
            q = [pt(a,r0)+ax*h0, pt(b,r0)+ax*h0, pt(b,r1)+ax*h1, pt(a,r1)+ax*h1]; so.flatquad(*q, 'Interior', np.mean(q,0)-pt((a+b)/2,.182))
    so.box(c-ax*.02, (.34,.05,.03), 'Interior', 1, .43)
    so.box((0,1.34,.36), (.24,.06,.02), 'Interior')
def extras(so):
    yb = float(B(0., .234)[1]); b = np.array([0, yb, .234]); so.box(b+[0,.008,-.005], (.034,.022,.07), 'Trim', .5)
    d = np.array([0, .70, -.72]); tip = b+[0,.015,-.01]+d*.33; r = [np.array([np.cos(t), .7*np.sin(t), .7*np.sin(t)])for t in (0, 2.094, 4.189)]
    for i in range(3): a, c = r[i], r[(i+1)%3]; so.flatquad(b+[0,.015,-.01]+a*.0032, b+[0,.015,-.01]+c*.0032, tip+c*.0012, tip+a*.0012, 'Trim', a+c)
    for x0, x1 in ((.58,.03), (-.10,-.56)):   # wipers
        z0 = 1.12-.15*(x0/.72)**2; z1 = 1.075-.15*(x1/.72)**2; f = lambda x, z: B(x, z); xs = np.linspace(x0, x1, 5); zz = np.linspace(z0, z1, 5); P = B(xs, zz); N = NB(np.abs(xs), zz)*np.stack([np.sign(xs), 1+0*xs, 1+0*xs], -1)
        for i in range(4):
            a, c = P[i], P[i+1]; e = np.array([0,.4,-.9])*.011; k0, k1 = N[i]*.016, N[i+1]*.016
            so.flatquad(a+k0-e, c+k1-e, c+k1+e, a+k0+e, 'Trim', N[i]); so.flatquad(a+k0-e, c+k1-e, c, a, 'Trim', [0,.3,1])

# ------------------------------------------------------------------ wheels (local, axle = X, outside = +side)
def wheel(side, level):
    so = Soup(); so.flip = False; w = TYRE_W/2; R = TYRE_R; r = RIM_R
    if level == 0:
        n = 24
        tyre = [(r+.012,-.090),(R-.008,-w+.014),(R,-w+.032),(R,w-.032),(R-.008,w-.014),(R-.045,w),(r+.012,.090)]
        so.lathe(tyre[::-1], n, 'Tyre', side)
        so.lathe([(r-.012,-.05),(r-.012,.060),(r+.001,.088),(r+.013,.091)][::1], n, 'Rim', side); 
        so.lathe([(.168,.012),(.0,.012)], 14, 'Brake', side); so.lathe([(r-.012,-.03),(.0,-.03)], 12, 'Under', side)
        X = lambda rr: np.interp(rr, [.0,.05,.10,.15,.186], [.058,.060,.066,.074,.078])
        for k in range(5):
            for sg in (-1, 1):
                pth = [(.036, 18), (.075, 13.5), (.118, 17), (.150, 20.5), (.1905, 16.6)]; wd = [.026,.025,.027,.031,.033]; c = []
                for rr, an in pth: t = np.radians(72*k+18*0+sg*an); c.append((rr*np.cos(t), rr*np.sin(t), X(rr)))
                c = np.array(c); d = np.gradient(c[:,:2], axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); pn = np.stack([-d[:,1], d[:,0]], -1)
                rows = []
                for i in range(len(c)):
                    h = wd[i]/2; row = []
                    for a, x in ((-1.25,-.034),(-1.,-.004),(-.35 if sg > 0 else .0,.003),(1.,-.004),(1.25,-.034)): q = c[i,:2]+pn[i]*h*a; row.append(np.array([(c[i,2]+x)*side, q[0], q[1]]))
                    rows.append(row)
                for i in range(len(c)-1):
                    for j in range(4):
                        q = [rows[i][j], rows[i+1][j], rows[i+1][j+1], rows[i][j+1]]; m = (c[i]+c[i+1])/2; so.flatquad(*q, 'Rim', np.mean(q,0)-[(m[2]-.03)*side, m[0], m[1]])
        so.lathe([(.062,.052),(.034,.062)][::-1], 14, 'Rim', side); so.lathe([(.031,.060),(.029,.070),(.0,.073)][::-1], 12, 'Chrome', side)
        for k in range(4):
            t = np.radians(45+90*k); c = np.array([.0635*side, .050*np.cos(t), .050*np.sin(t)]); h = [c+.0095*np.array([0,np.cos(a),np.sin(a)]) for a in np.linspace(0,2*np.pi,7)]
            for a, b in zip(h, h[1:]): so.tri([a+[.010*side,0,0], b+[.010*side,0,0], c+[.012*side,0,0]], [side,0,0], 'Chrome'); so.flatquad(a-[.004*side,0,0], b-[.004*side,0,0], b+[.010*side,0,0], a+[.010*side,0,0], 'Trim', (a+b)/2-c)
    elif level == 1:
        n = 20; so.lathe([(r,-w),(R-.02,-w),(R,-w+.03),(R,w-.03),(R-.02,w),(r,.088)][::-1], n, 'Tyre', side) if 0 else so.lathe([(R,-w+.01),(R,w-.03),(R-.02,w),(r,.088)][::-1], n, 'Tyre', side)
        T = np.linspace(0, 2*np.pi, n+1); p = lambda t, rr, x: np.array([x*side, rr*np.cos(t), rr*np.sin(t)])
        for a, b in zip(T, T[1:]): so.tri([p(a,r,.080), p(b,r,.080), [.05*side,0,0]], [side,0,0], 'Brake')
        for k in range(5):
            for sg in (-1,1):
                t = np.radians(72*k+sg*17); so.tri([p(t-.13,r,.084), p(t+.13,r,.084), [.066*side,0,0]], [side,0,0], 'Rim')
    else:
        n = 7; T = np.linspace(0, 2*np.pi, n+1)+.22; p = lambda t, rr, x: np.array([x*side, rr*np.cos(t), rr*np.sin(t)])
        q = [p(t, R*1.02, w) for t in T[:-1]]
        for i in range(1, n-1): so.tri([q[0], q[i], q[i+1]], [side,0,0], 'Tyre')
        for a, b in zip(T, T[1:]):
            if np.cos((a+b)/2) < .1: so.quad(p(a,R*1.02,-w), p(b,R*1.02,-w), p(b,R*1.02,w), p(a,R*1.02,w), [p(a,1,0),p(b,1,0),p(b,1,0),p(a,1,0)], 'Tyre')
        q = [p(t, r*.95, w+.004) for t in np.linspace(0, 2*np.pi, 6)[:-1]+.3]
        for i in range(1, 4): so.tri([q[0], q[i], q[i+1]], [side,0,0], 'Rim')
    return so
HUBS = {'wheel_FL': (TRACK_F/2, HUB_F, 1), 'wheel_FR': (-TRACK_F/2, HUB_F, -1), 'wheel_RL': (TRACK_R/2, HUB_R, 1), 'wheel_RR': (-TRACK_R/2, HUB_R, -1)}

def far():
    so = Soup()
    sl = [0, .55, 1.0, s_from_z(1.12,1.03), s_from_z(.36,1.42), s_from_z(-.45,1.46), s_from_z(-1.15,1.40), s_from_z(-1.74,1.08), S-.75, S]
    mid = [.66,.66,.72,1.0,.985,1.01,1.035,1.05,.80,.80]; low = [.48]*10
    rows = [A(np.array(sl), np.array([float(ybot(s)) for s in sl])), A(np.array(sl), np.array(low)), A(np.array(sl), np.array(mid)), A(np.array(sl), np.array([yt(s) for s in sl]))]; Ns = [NA(np.array(sl), np.array(y)) for y in ([.35]*10, low, mid, [yt(s)-.03 for s in sl])]
    for j in range(3):
        for i in range(9):
            m = 'GlassOpaque' if j == 2 and 3 <= i <= 6 else 'Paint'
            if j == 2 and i == 0: m = 'Grille'
            if j == 2 and i == 1: m = 'Headlight'
            if j == 2 and i == 7: m = 'Taillight'
            so.quad(rows[j][i], rows[j][i+1], rows[j+1][i+1], rows[j+1][i], [Ns[j][i],Ns[j][i+1],Ns[j+1][i+1],Ns[j+1][i]], m)
    T = rows[3]
    for i in range(9):
        z0, z1 = T[i][2], T[i+1][2]; a, b = np.array([0, float(C(z0)), z0]), np.array([0, float(C(z1)), z1])
        if i == 0: a = T[0]
        if i == 8: b = T[9]
        nn = [NB(np.array(max(p[0]-.02,0)), np.array(p[2])) for p in (T[i],T[i+1],b,a)]; so.quad(T[i], T[i+1], b, a, nn, 'GlassOpaque' if i in (3,6) else 'Paint')
    return so.mirror()

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def export(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False, export_normals=True, export_texcoords=False, export_animations=False, export_materials='EXPORT')
def count(): 
    bpy.context.view_layer.update(); return {o.name: len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'}
if __name__ == '__main__':
    for lv, name in ((0,'cobalt'), (1,'cobalt-mid'), (2,'cobalt-far')):
        reset(); root = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(root)
        if lv < 2:
            so = shell(lv).mirror(); plates(so, lv == 0)
            if lv == 0: cabin(so); extras(so)
        else: so = far()
        so.obj('body', parent=root)
        for n, (x, z, sd) in HUBS.items():
            w = wheel(sd, lv); hub = (x, TYRE_R, z); q = Soup(); q.add(w, hub); q.obj(n, hub, root)
        export(os.path.join(OUT, name+'.glb'))
        if lv == 0: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'cobalt.blend'), compress=True)
        c = count(); V = np.array([o.matrix_world@v.co for o in bpy.data.objects if o.type == 'MESH' for v in o.data.vertices]); print('TRIS', name, sum(c.values()), c); print('BBOX', V.min(0).round(4), V.max(0).round(4))
