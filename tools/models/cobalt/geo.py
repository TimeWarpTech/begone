"""Cobalt body surfaces in metres. Car frame: X = car's left, Y = up, Z = forward.
Origin on the ground midway between the axles.
Band A(s, y): wraps from the front centre (s=0) round the side to the rear centre (s=S).
Top  B(x, z): bonnet, windscreen, roof, rear window and boot lid; meets A along the edge line E.
"""
import numpy as np

# ---- published dimensions (autoentusiastas.com.br 2016/09, LTZ/Elite 2017)
LENGTH, WIDTH, HEIGHT = 4.481, 1.735, 1.508
WHEELBASE, TRACK_F, TRACK_R = 2.620, 1.507, 1.506
TYRE_W, TYRE_R, RIM_R = 0.195, 0.0254*15/2+0.195*0.65, 0.0254*15/2
HUB_F, HUB_R = WHEELBASE/2, -WHEELBASE/2
HUB_Y = 0.309          # loaded radius (static sag, slightly under TYRE_R)
Z_FRONT, Z_REAR = 2.197, 2.197-LENGTH

def pchip(xs, ys):
    """Monotone cubic interpolation, linear past the ends."""
    x = np.asarray(xs, float); y = np.asarray(ys, float)
    if x[0] > x[-1]: x, y = x[::-1], y[::-1]
    h = np.diff(x); d = np.diff(y)/h
    m = np.zeros_like(x); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x)-1):
        if d[i-1]*d[i] > 0:
            a, b = 2*h[i]+h[i-1], h[i]+2*h[i-1]
            m[i] = (a+b)/(a/d[i-1]+b/d[i])
    def f(q):
        q = np.asarray(q, float)
        i = np.clip(np.searchsorted(x, q)-1, 0, len(h)-1)
        t = (q-x[i])/h[i]
        c = ((1+2*t)*(1-t)**2*y[i]+t*(1-t)**2*h[i]*m[i]+t*t*(3-2*t)*y[i+1]+t*t*(t-1)*h[i]*m[i+1])
        return np.where(t < 0, y[0]+m[0]*(q-x[0]), np.where(t > 1, y[-1]+m[-1]*(q-x[-1]), c))
    return f

# ---- side reference photo, 1920x750 crop. Camera 14.65 m from the centre line.
K0, DC, CX, CY, CAMY = 2.28e-3, 14.65, 960., 270., 1.008
def sp(px, py, x):
    k = K0*(DC-x)/(DC-.85)
    return -0.056+(np.asarray(px)-CX)*k, CAMY-(np.asarray(py)-CY)*k
def sproj(P):
    k = K0*(DC-P[..., 0])/(DC-.85)
    return np.stack([CX+(P[..., 2]+.056)/k, CY-(P[..., 1]-CAMY)/k], -1)

# centre-line silhouette (side photo px)
CPX = [(78,218),(90,217),(140,212.5),(200,208),(235,204),(250,199),(280,184.5),(320,163),(360,143),(400,122),(440,104),
 (480,88),(520,79),(560,72),(600,67),(650,63),(700,61),(800,60),(900,62),(1000,67),(1060,74),(1100,82),(1140,97),
 (1180,115),(1220,133),(1280,161),(1320,180),(1360,199),(1400,219),(1440,240),(1462,251),(1480,256),(1505,258),(1530,257),(1560,259.5),
 (1600,264),(1640,270),(1680,277.5),(1720,287),(1760,298),(1800,312),(1820,322),(1840,336),(1849,346)]
_cz, _cy = sp(*np.array(CPX, float).T, 0.)
_cy = np.where(_cy > CAMY, CAMY+(_cy-CAMY)*(HEIGHT-CAMY)/(_cy.max()-CAMY), _cy)
C = pchip(_cz, _cy)
FPX = [(1846,342),(1857,362),(1866,380),(1871,400),(1878,425),(1884,445),(1889,465),(1891,482),(1890.5,500),(1889.5,520),
 (1888.5,545),(1885,565),(1875,582),(1855,593),(1830,600)]
_fz, _fy = sp(*np.array(FPX, float).T, 0.); Zf = pchip(_fy, _fz)
RPX = [(80,216),(77.5,226),(78,242),(74.5,265),(69,290),(66,318),(65.5,345),(61,375),(50,405),
 (43,420),(40,440),(39,475),(42,505),(50,533),(62,553),(80,566),(100,575),(130,582)]
_rz, _ry = sp(*np.array(RPX, float).T, 0.); Zr = pchip(_ry, _rz)

_W = pchip([.20,.26,.31,.355,.39,.45,.52,.60,.70,.80,.90,.97,1.02,1.10,1.20,1.30,1.40,1.50],
           [.785,.822,.838,.8435,.845,.8465,.8505,.8575,.862,.858,.845,.830,.814,.783,.738,.685,.622,.55])
_TL = pchip([-2.3,-1.8,-1.3,-.6,.4,1.2,1.7,2.2],[.955,.985,1,1,1,1,.985,.95])      # plan taper, lower body
_TU = pchip([-2.3,-1.7,-1.2,-.7,-.1,.5,1.1],[.90,.905,.94,.98,1,.985,.96])          # plan taper, greenhouse
ARCH_R = 0.368
def W(z, y):
    w = _W(y); u = np.clip((y-.95)/.35, 0, 1); u = u*u*(3-2*u)
    w = w*(_TL(z)*(1-u)+_TU(z)*u)
    for hz in (HUB_F, HUB_R):                       # wheel-arch flare
        r = np.hypot(z-hz, y-HUB_Y)
        w = w+.0055*np.exp(-((r-ARCH_R-.01)/.055)**2)*np.clip((.95-y)/.2, 0, 1)
    return w

ZCF, ZCR = 1.05, -1.25
NF, NR = pchip([.2,.45,.7,.9],[3.9,3.9,3.6,3.3]), pchip([.2,.5,.8,1.1],[3.8,3.8,3.5,3.3])
def _table(w, L, n):
    phi = np.concatenate([np.linspace(0, .5, 4000)**2*2, 1-np.linspace(.5, 0, 4000)[1:]**2*2])*np.pi/2
    r = (np.cos(phi)**n+np.sin(phi)**n)**(-1/n)
    p = np.stack([w*r*np.cos(phi), L*r*np.sin(phi)], -1)
    return np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))], phi
_sf, _pf = _table(.86, Z_FRONT-ZCF, 3.7); _sr, _pr = _table(.86, ZCR-Z_REAR, 3.5)
S1 = _sf[-1]; S2 = S1+ZCF-ZCR; S = S2+_sr[-1]

def _plan(s, y, ry=None, rx=None, ye=None):
    s, y = np.broadcast_arrays(np.asarray(s, float), np.asarray(y, float))
    ins = 0.
    if ye is not None:
        t = np.clip((y-(ye-ry))/ry, 0, 1.2)*.95
        ins = np.where(t < .985, rx*(1-np.sqrt(np.clip(1-t*t, 0, 1))), rx*(1-.17+(t-.985)*4))
    z = ZCF-(s-S1); a = np.ones_like(z)
    # front
    phi = np.interp(S1-s, _sf, _pf); n = NF(y)
    r = (np.cos(phi)**n+np.sin(phi)**n)**(-1/n)
    f = s < S1; z = np.where(f, ZCF+(Zf(y)-ins*.6-ZCF)*r*np.sin(phi), z); a = np.where(f, r*np.cos(phi), a)
    phi = np.interp(s-S2, _sr, _pr); n = NR(y)
    r = (np.cos(phi)**n+np.sin(phi)**n)**(-1/n)
    b = s > S2; z = np.where(b, ZCR+(Zr(y)+ins*.0-ZCR)*r*np.sin(phi), z); a = np.where(b, r*np.cos(phi), a)
    z = z-np.where(f, .11, 0)*a*a*np.sin(np.pi/2*np.clip((S1-s)/.6, 0, 1))**2+np.where(b, .09, 0)*a*a*np.sin(np.pi/2*np.clip((s-S2)/.6, 0, 1))**2   # plan bow of the bumpers
    return np.stack([(W(z, y)-ins)*a, y, z], -1)

_sd = np.linspace(0, S, 3000)
def s_from_z(z, y):
    zz = _plan(_sd, np.full_like(_sd, y))[:, 2]
    return float(np.interp(-z, -zz, _sd))
def s_from_x(x, y, rear=False):
    p = _plan(_sd, np.full_like(_sd, y)); m = _sd > S2-.0 if rear else _sd < S1
    q, xx = _sd[m], p[m, 0]
    if rear: q, xx = q[::-1], xx[::-1]
    return float(np.interp(x, xx, q))

# edge line E: (px, py) in the side photo, guessed half-width there
EPX = [(1836,350,.62),(1800,343,.70),(1760,337,.74),(1700,328,.77),(1640,319,.79),(1600,314,.79),(1560,308,.79),(1535,297,.78),(1512,280,.77),(1490,266,.76),
 (1465,261,.76),(1440,256,.75),(1400,238,.73),(1360,216,.71),(1300,183,.68),(1240,152,.65),(1200,132,.63),(1140,104,.60),(1080,88,.58),(1000,78,.57),
 (900,73,.57),(800,72,.57),(700,73,.57),(600,79,.56),(540,88,.56),(480,103,.57),(440,118,.58),(400,135,.59),(360,154,.61),(320,176,.63),(280,197,.66),
 (250,211,.68),(230,217,.69),(200,222,.70),(150,228,.68)]
_es, _ey = [0., .30, .52], [.822, .8215, .819]
for px, py, x in EPX:
    z, y = sp(px, py, x); _es.append(s_from_z(z, y)); _ey.append(float(y))
_es += [S-.62, S-.40, S]; _ey += [1.101, 1.121, 1.130]
_o = np.argsort(_es); _es = np.array(_es)[_o]; _ey = np.array(_ey)[_o]
ytop = pchip(_es, _ey)
_zs = lambda z, y: s_from_z(z, y)
_k = [0, .5, _zs(1.9,.84), _zs(1.4,.9), _zs(1.05,1.0), _zs(.8,1.1), _zs(.3,1.4), _zs(-.9,1.4), _zs(-1.3,1.2), _zs(-1.6,1.1), S-.6, S-.3, S]
RX = pchip(_k, [.0, .015, .035, .035, .035, .040, .050, .050, .055, .075, .085, .03, 0])
RY = pchip(_k, [.02, .03, .05, .055, .055, .060, .065, .065, .085, .11, .10, .04, .02])

def A(s, y):
    ye = ytop(s)
    return _plan(s, y, RY(s), RX(s), ye)
def ybot(s): return _yb(s)
_yb = pchip([0, .5, _zs(1.95,.3), _zs(1.68,.3), _zs(.9,.3), _zs(-.9,.3), _zs(-1.65,.3), _zs(-1.95,.3), S-.6, S],
            [.215, .212, .205, .228, .244, .244, .262, .275, .282, .285])
_E = A(np.linspace(0, S, 6000), ytop(np.linspace(0, S, 6000)))
_iz = np.argsort(_E[:, 2]); EZ, EX, EY = _E[_iz, 2], _E[_iz, 0], _E[_iz, 1]
PB = pchip([-2.2,-1.6,-1.2,-.6,.3,.9,1.2,1.8,2.1],[3.,2.8,2.4,2.2,2.2,2.3,2.4,2.4,2.2])
SW = pchip([-2.2,-1.75,-1.5,-1.0,-.3,.2,.6,1.0,1.3,1.6,2.1],[0,-.10,-.10,-.05,0,.04,.08,.13,.13,.03,0])
def B(x, z):
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
    ex = np.maximum(np.interp(z, EZ, EX), 1e-4); ey = np.interp(z, EZ, EY)
    u = np.clip(np.abs(x)/ex, 0, 1)
    c = C(np.clip(z+SW(z)*u*u, EZ[0], EZ[-1]))
    y = ey+(c-ey)*(1-u**PB(z))
    # bonnet power bulge creases
    g = np.clip((z-1.1)/.2, 0, 1)*np.clip((2.05-z)/.3, 0, 1)
    y = y+.005*g*(1/(1+np.exp((np.abs(x)-(.46+.1*(1.2-z)))/.012)))
    return np.stack([x, y, z], -1)
def nrm(F, a, b, h=2e-3):
    d1 = F(a+h, b)-F(a-h, b); d2 = F(a, b+h)-F(a, b-h)
    n = np.cross(d1, d2); return n/np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-12)
