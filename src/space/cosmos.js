// Everything outside the solar system: real stars and galaxies at their real distances, and farther out galaxies without end.
// Places are counted in light years from the Sun, along the axes of the stars (x to the spring point, y to the north pole of the sky).
import { Effect, Mesh, MeshBuilder, ReflectionProbe, RenderTargetTexture, Vector3, VertexData } from '../core/babylon.ts';
import { HEAD, shader } from '../world/shaders.js';
import { Q } from '../core/quality.ts';
import { rng } from '../core/noise.ts';
import { ARRIVAL, HOLE_LIST, invent, UNIVERSES } from './universes.js';
import { StarField } from './galaxyStars.js';
import { GALAXY_GLSL, galaxyShift, lightTime, starShift } from './redshift.js';

/** From inside, the glow of a galaxy is spread over the whole sky and faint; from outside it is all in one place. `x`: distance from its middle, 1 at the edge. */
const within = (x, least) => { const k = Math.min(1, Math.max(0, (x - 0.3) / 1.4)); return least + (1 - least) * k * k * (3 - 2 * k); };
const ONE = new Vector3(1, 1, 1);
export const LY = 9.4607304725808e15, EDGE = 46.5e9; // the farthest light can have come from, in light years
/** The fastest the warp drive goes. Even so the edge of what can be seen is more than half an hour away. */
export const WARP_MAX = 2e7 * LY;
const PX = 0.0011, BOX = 600e6, REAL = 420e6, GEN = 5000, F = (x) => (Number.isInteger(x) ? x + '.' : String(x));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), sky = (ra, de, d) => { const k = Math.PI / 180, c = Math.cos(de * k); return [c * Math.cos(ra * k) * d, Math.sin(de * k) * d, c * Math.sin(ra * k) * d]; };
/** Mass of the black hole in the middle, in Suns, where it was measured. */
const HOLES = { 'Milky Way': 4.3e6, 'Andromeda Galaxy': 1.4e8, 'Messier 87': 6.5e9, 'Sombrero Galaxy': 6.6e8, "Bode's Galaxy": 7e7, 'Centaurus A': 5.5e7, 'Messier 32': 2.5e6, 'NGC 205': 0, 'NGC 4889': 2.1e10, 'NGC 4258': 4e7, 'NGC 1275': 8e8, 'NGC 1068': 8.6e6 };
const KIND = ['elliptical', 'lens-shaped', 'spiral', 'barred spiral', 'spiral', 'barred spiral', 'irregular'];
/** Warmth of a star from its colour (Ballesteros). */
const heat = (ci) => 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62));
const tint = (ci) => { const w = Math.min(1, Math.max(0, (ci + 0.3) / 1.9)); return w < 0.4 ? [0.68 + w * 0.8, 0.8 + w * 0.45, 1] : [1, 0.98 - (w - 0.4) * 0.55, 1 - (w - 0.4) * 1.05]; };
/** Magnitudes a galaxy [kind, index, place, data] loses to the stretching of its light over `d` light years. */
const lost = (q, d) => galaxyShift(d, q[3].t, q[0] === 'gen' ? 0 : Math.hypot(...q[2])).dm;
const count = (x) => (x < 100 ? Number(x.toPrecision(2)).toString() : Math.round(Number(x.toPrecision(3))).toLocaleString('en'));
export const lightYears = (d) => (d >= 1e9 ? `${count(d / 1e9)} billion light years` : d >= 1e6 ? `${count(d / 1e6)} million light years` : `${count(d)} light years`);

/** A star from its brightness M and colour: size, warmth, light and what to say about it. `own`: the Sun. */
function glow(M, ci, at, start, own) {
  const dwarf = !own && M > 9, T = dwarf ? Math.max(2300, 3850 - (M - 9) * 125) : Math.min(38000, Math.max(2400, heat(ci))), x = Math.log10(T), bc = dwarf ? -1.2 - (M - 9) * 0.4 : T < 4800 ? -0.35 - 4.2 * ((4800 - T) / 2400) ** 1.6 : T > 7500 ? -0.05 - 9.5 * (x - 3.875) ** 1.25 : -0.08, L = 10 ** (-0.4 * (M + bc - 4.75)), R = own ? 1 : Math.sqrt(L) * (5772 / T) ** 2, clear = starShift(at, at).rgb; // up close the dust of the way from home is gone
  return { R: R * 6.957e8, p: at, M, def: { type: 'sun', lum: L, T, tint: tint(ci).map((v, k) => v * clear[k]) }, facts: own ? start : `${start}. ${Math.round(T / 100) * 100 - 270} °C hot, ${R < 0.95 ? `${count(R)} times` : R < 1.05 ? 'about' : `${count(R)} times`} as wide as the Sun and ${L < 0.01 ? 'much fainter' : L < 0.95 ? `with ${count(L)} times its light` : `${count(L)} times as bright`}` };
}

const VS = (attr, vary, body) => `precision highp float; attribute vec3 position; attribute vec2 uv; ${attr} uniform mat4 viewProjection, uTurn; uniform vec3 uCam, uAt; uniform float uGain; varying vec3 vW; varying float vFD; varying vec2 vU; varying vec3 vC; ${vary}
void main(){ vW = vec3(0.); vFD = 1.; vU = uv; ${body} }`;
// Puts a corner at a direction from the eye. Everything out here is behind all the rest.
const OUT = (d) => `vec3 q = uCam + (uTurn * vec4(${d}, 0.)).xyz * 9.; gl_Position = viewProjection * vec4(q, 1.); gl_Position.z = gl_Position.w * .9999;`;
Effect.ShadersStore.nearstarsVertexShader = VS('attribute vec4 color;', 'uniform vec3 uTone;', `vec3 v = position - uAt; float d = max(length(v), 1e-6), m = color.a + 5. * log2(d / 32.6156) / 3.321928; vec3 p = v / d, x = normalize(cross(p, abs(p.y) < .9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.))), y = cross(x, p);
  float k = min(9., 3. * pow(10., -.2 * (m - 1.))) * smoothstep(.03, .06, d) * uGain, s = ${PX} * (.75 + .22 * clamp(3. - m, 0., 8.)); if (k < .012) s = 0.; vU = uv * 3.; vC = color.rgb * k * uTone; ${OUT('p + (x * uv.x + y * uv.y) * s * 3.')}`);
Effect.ShadersStore.nearstarsFragmentShader = HEAD + `varying vec2 vU; varying vec3 vC; void main(){ float g = exp(-dot(vU, vU) * .5) - .0111; if (g <= 0.) discard; gl_FragColor = vec4(vC * g, 1.); gl_FragDepthEXT = .99998; }`;

// A galaxy far away: the ellipse you see of its disc, with arms when it is large enough.
Effect.ShadersStore.galaxiesVertexShader = VS('attribute vec3 normal; attribute vec4 color;', 'varying vec4 vK; uniform vec4 uWrap; uniform float uGlitch; uniform vec3 uTone;' + GALAXY_GLSL, `vec3 v = position - uAt; if (uWrap.x > 0.) v = mod(v + uWrap.x * .5, uWrap.x) - uWrap.x * .5; float d = max(length(v), 1e-7), R = color.r * .001; vec3 p = v / d;
  vec4 rs = redshift(d, uWrap.x > 0. ? 0. : length(position), color.g); // invented galaxies were measured nowhere
  float ang = R * 1.3 / d * rs.w, s = max(ang, ${PX * 2}), face = dot(normal, p), t = color.g; vec3 a = cross(normal, p); a = length(a) < .02 ? normalize(cross(p, vec3(.3,.9,.1))) : normalize(a); vec3 b = cross(p, a);
  float thin = s > ang ? 1. : t < .5 ? color.a : max(.17, abs(face)), k = pow(ang / s, .6) * uGain * 1.5 * (1. - smoothstep(.55, 1.3, ang)); // the one you are in is drawn star by star instead
  if (uWrap.x > 0.) k *= smoothstep(uWrap.x * .5, uWrap.x * .36, d) * smoothstep(${F(REAL * 0.6 / 1e6)}, ${F(REAL / 1e6)}, length(v + uWrap.yzw)); if (k < .004) s = 0.;
  vK = vec4(t, color.b, clamp((ang / ${PX} - 5.) / 12., 0., 1.), sign(face)); vC = mix(mix(vec3(.62,.74,1.1), vec3(1.05,.86,.66), t < 1.5 ? 1. : t < 3.5 ? .55 : .15), vec3(.1,1.,.3), uGlitch) * k * rs.xyz * uTone; ${OUT('p + (a * uv.x + b * uv.y * thin) * s * 1.15')}`);
Effect.ShadersStore.galaxiesFragmentShader = HEAD + `varying vec2 vU; varying vec3 vC; varying vec4 vK;
void main(){ float r = length(vU); if (r > 1.) discard; float core = exp(-r * r * 60.) + .35 * exp(-r * 9.), g = exp(-r * 3.6) * smoothstep(1., .55, r); vec3 c = vC;
  if (vK.z > 0. && vK.x > 1.5) { vec2 p = vU; float a = atan(p.y * vK.w, p.x) + vK.y * 6.28, arms = .5 + .5 * cos(2. * a - log(r + .04) * 6.), n = fbm(vec3(p * 6., vK.y * 40.)); if (vK.x > 5.5) arms = smoothstep(.35, .65, n); float bar = vK.x == 3. || vK.x == 5. ? exp(-pow(abs(dot(p, vec2(cos(vK.y * 6.28), sin(vK.y * 6.28)))) * 14., 2.)) * smoothstep(.34, .2, r) : 0.;
    g = mix(g, g * (.25 + 2.1 * arms * arms * (.35 + n)) + bar * .35, vK.z); c = mix(c, c * mix(vec3(.75,.9,1.35), vec3(1.25,.95,.65), exp(-r * 5.)), vK.z); }
  gl_FragColor = vec4(c * (g + core * (vK.x > 5.5 ? .15 : 1.)), 1.); gl_FragDepthEXT = .99997; }`;

// The galaxy you are in or close to, made of clouds of stars you can fly through.
Effect.ShadersStore.starcloudVertexShader = VS('attribute vec4 color;', 'uniform vec3 uX, uN, uZ, uTone; varying vec4 vP;', `vec3 v = uX * position.x + uN * position.y + uZ * position.z - uAt; float d = max(length(v), 1e-7), z = color.a, a = z / d, s = max(a, ${PX}); vec3 p = v / d, x = normalize(cross(p, abs(p.y) < .9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.))), y = cross(x, p);
  float point = step(z, .004), k = point > .5 ? min(2.4, .0002 / (d * d) + .5 / (1. + d)) : pow(a / s, 1.4) * smoothstep(.4, 1.6, d / z); if (point > .5) s = ${PX} * .9; else s = min(s, .5); vC = color.rgb * k * uGain * uTone; vU = uv * 2.6; vP = vec4(p + (x * uv.x + y * uv.y) * s * 1.6, d); ${OUT('vP.xyz')}`);
Effect.ShadersStore.starcloudFragmentShader = HEAD + `varying vec2 vU; varying vec3 vC; varying vec4 vP; uniform vec3 uN, uAt; uniform float uDust;
// Dust lies in a thin layer in the disc. How much of it is between the eye and this cloud: the sum along the way, in closed form.
float layer(float h){ return sign(h) * .0065 * (1. - exp(-abs(h) / .0065)); }
void main(){ float g = exp(-dot(vU, vU) * .6) - .017; if (g <= 0.) discard; vec3 r = normalize(vP.xyz); float e = dot(uAt, uN), s = dot(r, uN); s = abs(s) < .0004 ? .0004 : s; float n = uDust > 0. ? .6 * vn(r * 6. + 3.) + .4 * vn(r * 19.) : 0., t = uDust * (.45 + 1.1 * n) * abs(layer(e + s * vP.w) - layer(e)) / abs(s);
  gl_FragColor = vec4(vC * g * exp(-t * vec3(.76, .92, 1.21)), 1.); gl_FragDepthEXT = .99996; }`;

// The glow of the galaxy you are in, painted before into a small picture of the whole sky.
Effect.ShadersStore.galaxyglowVertexShader = `precision highp float; attribute vec3 position; uniform mat4 world, viewProjection; varying vec3 vW; varying float vFD; void main(){ vec4 w = world * vec4(position, 1.); vW = w.xyz; vFD = 1.; gl_Position = viewProjection * w; }`;
Effect.ShadersStore.galaxyglowFragmentShader = HEAD + `uniform samplerCube uSky; uniform float uGain; void main(){ vec3 d = normalize(vW - uCam); gl_FragColor = vec4(textureCube(uSky, d * vec3(1., -1., 1.)).rgb * uGain, 1.); gl_FragDepthEXT = .99996; }`;

const quads = (n) => { const uv = new Float32Array(n * 8), idx = new Uint32Array(n * 6); for (let i = 0; i < n; i++) { uv.set([-1, -1, 1, -1, -1, 1, 1, 1], i * 8); idx.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6); } return { uv, idx }; };
const four = (a, w, n) => { const o = new Float32Array(n * w * 4); for (let i = 0; i < n; i++) for (let q = 0; q < 4; q++) for (let k = 0; k < w; k++) o[(i * 4 + q) * w + k] = a[i * w + k]; return o; };

export class Cosmos {
  /** `turn`: a matrix from the axes of the stars to those of the game. `place`: how a spot in light years becomes a place in the game. */
  constructor(scene, place) { Object.assign(this, { scene, place, ready: false, verse: null, holes: [], field: new StarField(), stars: new Map(), things: new Map(), meshes: {} }); }
  async load() {
    const [b, j] = await Promise.all([fetch('/data/cosmos.bin').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('stars')))), fetch('/data/cosmos.json').then((r) => r.json())]), v = new DataView(b), n = this.n = v.getUint32(0, true), g = this.g = v.getUint32(4, true); this.names = j;
    this.sp = new Float32Array(n * 3); this.sM = new Float32Array(n); this.sC = new Float32Array(n); this.sU = new Uint8Array(n); for (let i = 0; i < n; i++) { const o = 8 + i * 16; for (let k = 0; k < 3; k++) this.sp[i * 3 + k] = v.getFloat32(o + k * 4, true); this.sM[i] = v.getInt16(o + 12, true) / 100; this.sC[i] = (v.getUint8(o + 14) - 45) / 90; this.sU[i] = v.getUint8(o + 15); }
    const G = this.gal = []; for (let i = 0; i < g; i++) { const o = 8 + n * 16 + i * 24, f = (k) => v.getFloat32(o + k * 4, true); G.push({ p: [f(0) * 1e6, f(1) * 1e6, f(2) * 1e6], R: f(3) * 1000, n: [0, 1, 2].map((k) => v.getInt8(o + 16 + k) / 127), t: v.getUint8(o + 19), M: v.getInt8(o + 20) / 5, q: v.getUint8(o + 21) / 255, id: v.getInt16(o + 22, true) }); }
    // Our own galaxy: its centre is 26,700 light years away. The disc is 100,000 wide.
    this.milky = { p: sky(266.4168, -29.0078, 26700), R: 52000, n: sky(192.8595, 27.1283, 1), t: 3, M: -21.2, q: 1, id: 0, name: 'Milky Way' };
    this.gen = invent(GEN, BOX); this.holes = HOLE_LIST.map((q, i) => this._hole(q, i));
    this.ready = true;
  }
  /** A star, a galaxy or the Sun as something you can choose and fly to. */
  thing(kind, i, p, g) {
    const key = kind === 'gen' ? `gen${i}:${p.map((v) => Math.round(v / 1e6))}` : kind + i; let t = this.things.get(key); if (t) return t; const self = this;
    if (kind === 'star' || kind === 'sun') t = this._star(kind === 'sun', i);
    else {
      g ??= kind === 'milky' ? this.milky : this.gal[i]; const known = this.names.galaxies[i], own = kind === 'gen', name = g.name ?? (own ? 'Unnamed galaxy' : known?.[0] ?? `${g.id < 0 ? 'IC' : 'NGC'} ${Math.abs(g.id)}`), at = p ?? g.p, d = Math.hypot(...at), ago = d < 5e8 ? d : lightTime(d), mass = HOLES[name] ?? HOLES[`NGC ${g.id}`];
      t = { name, galaxy: g, hole: g.t === 6 || name === 'Triangulum Galaxy' || name === 'Triangulum Pinwheel' ? 0 : mass ?? 10 ** (6.2 + Math.max(0, -g.M - 18) * 0.62 - (g.t > 2.5 ? 1 : g.t > 1.5 ? 0.5 : 0)), sure: !!mass, R: g.R * LY, p: at, def: { type: 'galaxy' }, facts: own && this.verse ? 'A galaxy of an invented universe. Nobody has named it' : kind === 'milky' ? 'Our own galaxy, with a few hundred billion stars. The Sun goes around it once in 230 million years' : own ? `Nobody has named this one. It is invented: no survey gets this far. The real universe has even more galaxies than you see here. ${lightYears(d)} from home` : `${KIND[g.t][0] === 'e' || KIND[g.t][0] === 'i' ? 'An' : 'A'} ${KIND[g.t]} galaxy ${lightYears(d)} away, ${count(g.R * 2 / 1000)},000 light years wide. The light you see at home left it ${ago < 1e6 ? count(ago) : ago < 1e9 ? count(ago / 1e6) + ' million' : count(ago / 1e9) + ' billion'} years ago` };
    }
    Object.assign(t, { key, kind, verse: kind === 'gen' ? this.verse : null, cosmic: true, still: true, landable: false, gravity: 0 }); Object.defineProperty(t, 'pos', { get: () => self.place(t.p) }); this.things.set(key, t); return t;
  }
  /** The Sun, or a star of the catalogue. */
  _star(sun, i) { const at = sun ? [0, 0, 0] : [0, 1, 2].map((k) => this.sp[i * 3 + k]); return { ...glow(sun ? 4.83 : this.sM[i], sun ? 0.65 : this.sC[i], at, sun ? 'Our own star' : this.sU[i] ? 'Too far away to measure well, more than 1,000 light years' : `${lightYears(Math.hypot(...at))} from the Sun`, sun), name: sun ? 'Sun' : this.names.stars[i], verse: null }; }
  /** A star that no catalogue holds, inside the galaxy you are in. */
  _filled(i, j) {
    const f = this.field, q = f.star(i, j), key = `fill:${f.key}:${q.id}`; let t = this.stars.get(key); if (t) return t; const self = this, home = f.key === 'milky0', p = q.v.map((v, k) => v + f.g.p[k]), tone = this.verse?.tone;
    t = { ...glow(q.M, q.ci, p, home ? 'No catalogue lists this star. It is filled in, with as many stars here as were counted' : this.verse ? 'A star of an invented universe' : 'No telescope can list the stars here one by one. This one is filled in from what is known about such galaxies', false), name: 'Unnamed star', key, kind: 'fill', verse: this.verse, cosmic: true, still: true, landable: false, gravity: 0 }; if (tone) t.def.tint = t.def.tint.map((v, k) => v * tone[k]);
    Object.defineProperty(t, 'pos', { get: () => self.place(t.p) }); if (this.stars.size > 300) this.stars.clear(); this.stars.set(key, t); return t;
  }
  /** Fills the galaxy around you with its stars, some at a time. */
  _around(at, near) {
    const f = this.field, g = near && near.inside < 1.25 ? near.galaxy : null; f.into(g ? g.key : null, g && { ...g.galaxy, p: g.p }); if (!g) return; const v = at.map((x, k) => x - g.p[k]), own = g.kind === 'milky', abs = (q) => q.map((x, k) => x + g.p[k]);
    // Whatever an eye can see from home is in the catalogue already, so it is not made up a second time.
    f.step(v, f.parts[0].at ? 1 : 99, own ? { keep: (M, q) => { const p = abs(q), d = Math.hypot(...p), m = M + 5 * Math.log10(d / 32.6156); return d > 30 && (m > 6.5 || m + starShift([0, 0, 0], p, p).dm > 6.5); }, veil: (q) => { const p = abs(q); return starShift(at, p, p); } } : g.galaxy.t > 1.5 && g.galaxy.t < 5.5 && !this.verse ? { veil: this._veil(g.galaxy, v) } : {});
  }
  /** The dust in the disc of another galaxy, taken to lie as it does in ours. */
  _veil(g, v) {
    const m = this.milky, k = m.R / g.R, frame = (n) => { const a = new Vector3(...n).normalize(), b = Vector3.Cross(a, Math.abs(a.y) < 0.9 ? Vector3.UpReadOnly : Vector3.RightReadOnly).normalize(); return [a, b, Vector3.Cross(a, b)].map((q) => [q.x, q.y, q.z]); }, A = frame(g.n), B = frame(m.n), over = (q) => { const o = [...m.p]; A.forEach((a, i) => { const s = (a[0] * q[0] + a[1] * q[1] + a[2] * q[2]) * k; for (let c = 0; c < 3; c++) o[c] += B[i][c] * s; }); return o; }, eye = over(v);
    return (q) => { const p = over(q), s = starShift(eye, p, p); return { dm: s.dm / k, rgb: s.rgb.map((c) => c ** (1 / k)) }; };
  }
  /** The black hole in the middle of a galaxy. Its size follows from its mass. */
  holeOf(g) { if (!g.hole) return null; const key = 'hole' + g.key; let t = this.things.get(key); if (t) return t; const self = this, own = g.kind === 'milky', R = 2953 * g.hole, m = g.hole >= 1e9 ? `${count(g.hole / 1e9)} billion` : `${count(g.hole / 1e6)} million`; t = { mass: g.hole, name: own ? 'Sagittarius A*' : `Black hole of ${/ Galaxy$/.test(g.name) && !/'s /.test(g.name) ? `the ${g.name}` : g.kind === 'gen' ? 'an unnamed galaxy' : g.name}`, R, p: g.p, gravity: 299792458 ** 2 / 2 / R, def: { type: 'hole' }, of: g, key, verse: g.verse, kind: 'hole', cosmic: true, still: true, landable: false, facts: `As heavy as ${g.sure ? '' : 'about '}${m} Suns${g.sure ? '' : ', guessed from the size of its galaxy'}. The glowing ring is hot gas. Past the black edge not even light comes back` }; Object.defineProperty(t, 'pos', { get: () => self.place(t.p) }); this.things.set(key, t); return t; }
  /** One of the black holes that stand alone. */
  _hole([name, ra, de, d, mass, , facts], i) { const self = this, R = 2953 * mass, t = { name, R, mass, p: sky(ra, de, d), gravity: 299792458 ** 2 / 2 / R, def: { type: 'hole' }, key: 'bh' + i, kind: 'hole', verse: null, cosmic: true, still: true, landable: false, facts }; Object.defineProperty(t, 'pos', { get: () => self.place(t.p) }); return t; }
  /** Goes over to an invented universe (one of UNIVERSES), or back to the real one with null. Its galaxies follow other rules; the real stars and galaxies are not there. */
  enter(verse) { if (this.verse === verse) return; this.verse = verse; this.gen = invent(GEN, BOX, verse); this.meshes.gen?.dispose(false, true); delete this.meshes.gen; for (const k of [...this.things.keys()]) if (/^(hole)?gen/.test(k)) this.things.delete(k); this.stars.clear(); this.field.into(null); this.near = null; }
  /** Where you arrive in an invented universe: the finest galaxy around. */
  arrival() { let best = null, bs = Infinity; this.gen.forEach((g, i) => { const p = this._gen(g, ARRIVAL), s = dist(p, ARRIVAL) / g.R * (g.t > 1 && g.t < 6 || this.verse.mix[0] > 0.5 || this.verse.mix[2] < 0.5 ? 1 : 3); if (s < bs) { bs = s; best = [i, p, g]; } }); return this.thing('gen', ...best); }
  /** The universes themselves, as things to choose. Ours is the first. */
  universes() { return this.all ??= [{ name: 'Our universe', facts: 'The one we live in: 13.8 billion years old, and light from up to 46.5 billion light years away has reached us. How much more there is behind that, nobody knows.', verse: null }, ...UNIVERSES.map((v) => ({ name: v.name, facts: v.facts, verse: v }))].map((v, i) => ({ ...v, key: 'verse' + i, kind: 'verse', cosmic: true, still: true, landable: false, gravity: 0, R: 0, def: { type: 'universe' } })); }
  /** What to offer as a destination here. */
  around(at) {
    const l = this.verse ? [] : [this.thing('sun', 0)], add = (t) => { if (t && !l.includes(t)) l.push(t); }, n = this.near; if (n) { add(n.thing); add(n.galaxy); add(this.holeOf(n.galaxy)); if (this.field.key) for (const [, i, j] of this.field.closest(at.map((v, k) => v - this.field.g.p[k]), 3)) add(this._filled(i, j)); }
    if (!this.verse && Math.hypot(...at) < 30000) { const q = []; for (let i = 0; i < this.n; i++) q.push([Math.hypot(this.sp[i * 3] - at[0], this.sp[i * 3 + 1] - at[1], this.sp[i * 3 + 2] - at[2]), i]); q.sort((a, b) => a[0] - b[0]); for (const [, i] of q.slice(0, 3)) add(this.thing('star', i)); }
    const g = []; for (const q of this.galaxies(at)) { const d = Math.max(1, dist(q[2], at)); g.push([q[3].M + 5 * Math.log10(d) + lost(q, d), q]); } g.sort((a, b) => a[0] - b[0]); for (const [, q] of g.slice(0, 5)) add(this.thing(...q)); return l;
  }
  named(name) { const l = this.names; let i = l.stars.indexOf(name); if (i >= 0) return this.thing('star', i); for (const k in l.galaxies) if (l.galaxies[k][0] === name) return this.thing('galaxy', +k); return name === 'Milky Way' ? this.thing('milky', 0) : name === 'Sun' ? this.thing('sun', 0) : null; }
  /** Stars and galaxies people know by name, for the search. */
  famous() { return ['Milky Way', 'Sagittarius A*', ...new Set(Object.values(this.names.galaxies).map((g) => g[0]).filter((n) => !/^(ESO|PGC|UGC)/.test(n))), ...this.names.stars.filter((n) => !/\d/.test(n))]; }
  /** Looks a name up: "sirius", "andromeda", "m 31", "ngc 224". `q` is in small letters without accents. */
  find(q, exact = false) {
    if (!this.ready) return null; const plain = (n) => n.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase(), G = this.names.galaxies; let m;
    if (/^(sagittarius a\*?|sgr a\*?)$/.test(q)) return this.holeOf(this.thing('milky', 0)); if (q === 'milky way') return this.thing('milky', 0); if (q === 'alpha centauri') return this.named('Rigil Kentaurus');
    if ((m = /^(?:m|messier) ?(\d+)$/.exec(q))) { const k = Object.keys(G).find((i) => G[i][1] === +m[1]); return k ? this.thing('galaxy', +k) : null; }
    if ((m = /^(ngc|ic) ?(\d+)$/.exec(q))) { const id = m[1] === 'ic' ? -m[2] : +m[2], k = this.gal.findIndex((g) => g.id === id); return k < 0 ? null : this.thing('galaxy', k); }
    if (exact && q.length < 2) return null; this.plain ??= { s: this.names.stars.map(plain), g: Object.keys(G).map((k) => [+k, plain(G[k][0])]) };
    for (const f of exact ? [(n) => n === q] : [(n) => n.startsWith(q), (n) => n.includes(q)]) { const g = this.plain.g.find((e) => f(e[1])); if (g) return this.thing('galaxy', g[0]); const i = this.plain.s.findIndex(f); if (i >= 0) return this.thing('star', i); }
    return null;
  }
  /** Where a galaxy without a name is, for somebody at `at`. */
  _gen(q, at) { return q.b.map((b, k) => { const w = (((b - at[k]) % BOX) + BOX) % BOX; return at[k] + (w > BOX / 2 ? w - BOX : w); }); }
  /** All galaxies around a place, as [kind, index, place, data]. */
  *galaxies(at) { if (!this.verse) yield ['milky', 0, this.milky.p, this.milky]; if (!this.verse && Math.hypot(...at) < 3e9) for (let i = 0; i < this.g; i++) yield ['galaxy', i, this.gal[i].p, this.gal[i]]; if (Math.hypot(...at) > REAL * 0.3) for (let i = 0; i < GEN; i++) { const p = this._gen(this.gen[i], at); if (Math.hypot(...p) > REAL * 0.8) yield ['gen', i, p, this.gen[i]]; } }
  /** The closest star or middle of a galaxy, and the galaxy you are in or closest to. */
  nearest(at) {
    let best = null, bd = Infinity, home = null, hd = Infinity; const d0 = Math.hypot(...at); if (!this.verse && d0 < 30000) { best = ['sun', 0]; bd = d0; const p = this.sp; let m = Infinity, j = 0; for (let i = 0; i < this.n; i++) { const x = p[i * 3] - at[0], y = p[i * 3 + 1] - at[1], z = p[i * 3 + 2] - at[2], d = x * x + y * y + z * z; if (d < m) { m = d; j = i; } } if (Math.sqrt(m) < bd) { best = ['star', j]; bd = Math.sqrt(m); } }
    for (const q of this.galaxies(at)) { const d = dist(q[2], at); if (d < bd && q[3].t !== 6 && q[3].id !== 598) { bd = d; best = q; } if (d / q[3].R < hd) { hd = d / q[3].R; home = q; } }
    const around = this.thing(...home); this._around(at, { inside: hd, galaxy: around }); let filled = null; if (this.field.key) { const c = this.field.closest(at.map((v, k) => v - around.p[k]))[0]; if (c && c[0] < bd) { bd = c[0]; filled = this._filled(c[1], c[2]); } }
    let hole = null; if (!this.verse) for (const b of this.holes) { const d = dist(b.p, at); if (d < bd) { bd = d; hole = b; } } const t = hole ?? filled ?? this.thing(...best); return { thing: t.galaxy ? this.holeOf(t) : t, d: bd, galaxy: around, inside: hd };
  }
  /** What you look at: the brightest thing close to this direction. `far`: outside the solar system, where galaxies are easier to see. */
  pick(way, at, far) {
    let best = null, bs = 1.4; const dust = (l, p) => starShift(at, p).dm; const see = (p, M, lim, dim) => { const x = p[0] - at[0], y = p[1] - at[1], z = p[2] - at[2], l = Math.hypot(x, y, z), c = (x * way[0] + y * way[1] + z * way[2]) / l; if (!(c > 0.9985) || l < 0.02) return 9; const m = M + 5 * Math.log10(l / 32.6156) + dim(l, p); return m > lim ? 9 : Math.acos(Math.min(1, c)) / 0.035 + Math.max(0, m) * 0.045; };
    if (this.field.key) { const f = this.field, c = f.g.p; f.parts.forEach((q, i) => { for (let j = 0; j < q.n; j++) { const s = see([q.P[j * 3] + c[0], q.P[j * 3 + 1] + c[1], q.P[j * 3 + 2] + c[2]], q.M[j], 6.8, () => q.D[j]?.dm ?? 0); if (s < bs) { bs = s; best = [i, j]; } } }); if (best) best = this._filled(...best); }
    if (!this.verse && Math.hypot(...at) < 30000) for (let i = 0; i < this.n; i++) { const s = see([this.sp[i * 3], this.sp[i * 3 + 1], this.sp[i * 3 + 2]], this.sM[i], 6.8, dust); if (s < bs) { bs = s; best = ['star', i]; } } if (far && !this.verse) { const s = see([0, 0, 0], 4.83, 9, dust); if (s < bs) { bs = s; best = ['sun', 0]; } }
    for (const q of this.galaxies(at)) { const s = see(q[2], q[3].M, far ? 17 : 6, (l) => lost(q, l)); if (s < bs) { bs = s; best = q; } } return best && (best.key ? best : this.thing(...best));
  }
  /** Everything that is drawn now, for a picture of the sky. */
  get drawn() { return Object.values(this.meshes).filter((m) => m.isEnabled()); }
  _mesh(name, n, pos, col, extra, uniforms) {
    const { uv, idx } = quads(n), m = new Mesh(name, this.scene), d = new VertexData(); d.positions = four(pos, 3, n); d.colors = four(col, 4, n); d.uvs = uv; d.indices = idx; if (extra) d.normals = four(extra, 3, n); d.applyToMesh(m); m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.hasVertexAlpha = false; m.alphaIndex = 0;
    m.material = shader(this.scene, name, ['uTurn', 'uAt', 'uGain', ...uniforms], [], { blend: 'add', attributes: ['position', 'uv', 'color', ...(extra ? ['normal'] : [])] }); m.setEnabled(false); return m;
  }
  _field(list, unit) { const n = list.length, P = new Float32Array(n * 3), C = new Float32Array(n * 4), N = new Float32Array(n * 3); list.forEach((q, i) => { (q.b ?? q.p).forEach((v, k) => { P[i * 3 + k] = v / unit; N[i * 3 + k] = q.n[k]; }); C.set([q.R / 1000, q.t, (i * 0.618) % 1, q.q], i * 4); }); return [n, P, C, N]; }
  _cloud(ball) {
    const lite = Q.lite, big = lite ? 900 : 2200, n = big + (lite ? 5000 : 14000), P = new Float32Array(n * 3), C = new Float32Array(n * 4), r = rng(ball ? 5 : 9), gauss = () => (r() + r() + r() + r() - 2) * 0.9;
    for (let i = 0; i < n; i++) {
      const cloud = i < big, mid = ball || i % 7 === 0; let x, y, z, w;
      if (mid) { const q = ball ? r() ** 2.3 * 0.95 : r() ** 1.8 * 0.17, a = r() * 6.283, h = r() * 2 - 1, c = Math.sqrt(1 - h * h); x = c * Math.cos(a) * q; z = c * Math.sin(a) * q; y = h * q * (ball ? 0.8 : 0.7); w = [1, 0.8, 0.56]; } else {
        const q = 0.1 + 0.88 * r() ** 1.25, arm = r() < 0.72, a = (arm ? Math.floor(r() * 2) * Math.PI + Math.log(q + 0.04) * 3 + gauss() * 0.42 : r() * 6.283); x = Math.cos(a) * q; z = Math.sin(a) * q; y = gauss() * 0.014 * (cloud ? 1 : 1.6); w = arm ? (r() < 0.12 ? [1, 0.45, 0.6] : [0.62, 0.78, 1.15]) : [1, 0.86, 0.68]; }
      const k = cloud ? (mid ? 0.075 : 0.05) * Math.exp(-Math.hypot(x, z) * 1.5) * (lite ? 2 : 1) : 0.5 + 2.2 * r() ** 5; P.set([x, y, z], i * 3); C.set([w[0] * k, w[1] * k, w[2] * k, cloud ? (mid ? 0.05 : 0.035) + r() * 0.05 : 0.001], i * 4);
    } const part = (a, b) => this._mesh('starcloud', b - a, P.subarray(a * 3, b * 3), C.subarray(a * 4, b * 4), null, ['uX', 'uN', 'uZ', 'uTone', 'uDust']); return [part(0, big), part(big, n)];
  }
  /** The colour and brightness of the near stars through the dust, seen from `at`. Done again after 200 light years, a part each frame. */
  _redden(at) {
    const j = this.shade, n = this.n + 1; if (j.i >= n) { if (dist(j.at, at) < 200) return; j.at = [...at]; j.i = 0; }
    for (const end = Math.min(n, j.i + 1000); j.i < end; j.i++) { const i = j.i, sun = i === this.n, s = starShift(j.at, sun ? [0, 0, 0] : [this.sp[i * 3], this.sp[i * 3 + 1], this.sp[i * 3 + 2]]); j.C.set([...tint(sun ? 0.65 : this.sC[i]).map((v, k) => v * s.rgb[k]), (sun ? 4.83 : this.sM[i]) + s.dm], i * 4); }
    if (j.i === n) this.meshes.stars.setVerticesData('color', four(j.C, 4, n), true);
  }
  /** Puts the filled-in stars on the screen. Their places are counted from a spot near the eye, so that they stay exact in the farthest galaxy. */
  _drawFill(at, set) {
    const f = this.field, M = this.meshes; if (!f.key || !f.count) { M.fill?.setEnabled(false); return; } const c = f.g.p, v = at.map((x, k) => x - c[k]), MAX = 26000;
    M.fill ??= this._mesh('nearstars', MAX, new Float32Array(MAX * 3), new Float32Array(MAX * 4), null, ['uTone']); const m = M.fill;
    if (this.drawnFill !== f.version) {
      this.drawnFill = f.version; const P = this.fillP ??= new Float32Array(MAX * 12), C = this.fillC ??= new Float32Array(MAX * 16), was = this.fillN ?? 0; this.fillAt = v; let n = 0;
      for (const q of f.parts) for (let j = 0; j < q.n && n < MAX; j++) {
        const x = q.P[j * 3] - v[0], y = q.P[j * 3 + 1] - v[1], z = q.P[j * 3 + 2] - v[2], D = q.D[j], mag = q.M[j] + (D?.dm ?? 0); if (mag + 5 * Math.log10(Math.max(0.1, Math.hypot(x, y, z) - q.r * 0.3) / 32.6156) > (Q.lite ? 5.6 : 6.9)) continue;
        const w = tint(q.C[j]), r = w[0] * (D?.rgb[0] ?? 1), g = w[1] * (D?.rgb[1] ?? 1), b = w[2] * (D?.rgb[2] ?? 1); for (let k = 0; k < 4; k++) { const o = (n * 4 + k) * 3, e = (n * 4 + k) * 4; P[o] = x; P[o + 1] = y; P[o + 2] = z; C[e] = r; C[e + 1] = g; C[e + 2] = b; C[e + 3] = mag; } n++;
      }
      for (let i = n * 16; i < was * 16; i += 4) C[i + 3] = 99; if (!this.fillN) for (let i = n * 16; i < C.length; i += 4) C[i + 3] = 99; this.fillN = n;
      if (!m.live) { m.live = true; m.setVerticesData('position', P, true); m.setVerticesData('color', C, true, 4); } else { m.updateVerticesData('position', P); m.updateVerticesData('color', C); } m.subMeshes[0].indexCount = n * 6;
    }
    set(m, true, new Vector3(v[0] - this.fillAt[0], v[1] - this.fillAt[1], v[2] - this.fillAt[2]), 1);
  }
  /**
   * From inside a galaxy its glow fills the whole sky, cloud over cloud, which is slow to draw. It hardly changes on the way, so it is painted
   * into a small picture and only painted again after a stretch. Returns false while the picture is not ready.
   */
  _glow(m, g, v, cam, gain) {
    const G = this.glow ??= (() => {
      const probe = new ReflectionProbe('galaxyglow', Q.lite ? 96 : 160, this.scene, false, true), box = MeshBuilder.CreateBox('galaxyglow', { size: 90 }, this.scene); probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE; box.isPickable = false; box.alwaysSelectAsActiveMesh = true; box.alphaIndex = 0;
      const q = box.material = shader(this.scene, 'galaxyglow', ['uGain'], ['uSky'], { blend: 'add' }); q.setTexture('uSky', probe.cubeTexture); const G = { probe, box, at: null, wait: 0, age: 0, paint: null };
      // The clouds are there only while the picture is painted, not when the camera looks.
      this.scene.customRenderTargets.push(probe.cubeTexture); this.scene.onBeforeRenderObservable.add(() => { if (G.paint) G.paint.setEnabled(true); }); this.scene.onBeforeCameraRenderObservable.add(() => { if (G.paint) { G.paint.setEnabled(false); G.paint = null; } }); this.meshes.glow = box; box.setEnabled(false); return G;
    })();
    G.age++; const step = g.R * (Math.abs(v[0] * g.n[0] + v[1] * g.n[1] + v[2] * g.n[2]) < g.R * 0.04 ? 0.0012 : 0.005), moved = G.of !== g || !G.at || dist(G.at, v) > step; if (G.of !== g) { G.ok = false; G.age = 99; G.sure = 0; }
    if ((moved && G.age > 5 || G.sure < 4 && G.age > 8 + G.sure * 12) && m.isReady(true)) { G.sure++; // the first pictures can be empty while the graphics card still prepares
      G.of = g; G.at = v; G.age = 0; G.ok = true; G.paint = m; G.probe.renderList = [m]; G.probe.position = cam.clone(); G.probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE; }
    if (!G.ok) return false; G.box.position.copyFrom(cam); G.box.material.setFloat('uGain', gain); G.box.setEnabled(true); return true;
  }
  /**
   * `at`: the eye in light years, `cam`: the eye in the drawn world, `turn`: star axes to game axes, `dim`: how much starlight the air lets through,
   * `deep`: outside the solar system. Returns how much of the painted sky of home is still right here.
   */
  update(at, cam, turn, dim, deep, hidden = false) {
    if (!this.ready) return 1; if (hidden) { for (const k in this.meshes) this.meshes[k].setEnabled(false); return 1; } const M = this.meshes, far = Math.hypot(...at), G = deep ? 0.75 : 0.10, away = Math.min(1, Math.max(0, (dist(at, [0, 0, 0]) - 1500) / 9000)); // near the Sun the painted band of the Milky Way is right
    if (!M.gal) { M.gal = this._mesh('galaxies', ...this._field([...this.gal, this.milky], 1e6), ['uWrap', 'uGlitch', 'uTone']); /* the Magellanic Clouds are in the picture of the Milky Way */ const l = this.gal.map((g, i) => [i, g.M + 5 * Math.log10(Math.hypot(...g.p) / 32.6)]).filter((q) => q[1] < 7 && Math.hypot(...this.gal[q[0]].p) > 2.6e5).map((q) => this.gal[q[0]]); M.few = this._mesh('galaxies', ...this._field(l, 1e6), ['uWrap', 'uGlitch', 'uTone']); }
    const set = (m, on, p, gain) => { m.setEnabled(on); if (!on) return; const q = m.material; m.position.copyFrom(cam); q.setMatrix('uTurn', turn); q.setVector3('uAt', p); q.setFloat('uGain', gain); q.setVector3('uTone', m === M.gal || m === M.few || !this.verse ? ONE : new Vector3(...this.verse.tone)); return q; }, V = (k, f = (v) => v) => new Vector3(f(at[0]) / k, f(at[1]) / k, f(at[2]) / k), glitch = Math.min(1, Math.max(0, (far / EDGE - 0.93) / 0.07));
    for (const [m, on] of [[M.few, !deep && dim > 0.02], [M.gal, deep && far < 3e9 && !this.verse]]) { const q = set(m, on, V(1e6), G * dim); if (q) { q.setVector4('uWrap', { x: 0, y: 0, z: 0, w: 0 }); q.setFloat('uGlitch', glitch); } }
    if (!deep) { M.stars?.setEnabled(false); M.gen?.setEnabled(false); for (const k of ['disc', 'ball', 'discDots', 'ballDots', 'glow', 'fill']) M[k]?.setEnabled(false); return 1; }
    if (!M.stars) { const n = this.n + 1, P = new Float32Array(n * 3), C = new Float32Array(n * 4); P.set(this.sp); for (let i = 0; i < n; i++) C.set([...tint(i < this.n ? this.sC[i] : 0.65), i < this.n ? this.sM[i] : 4.83], i * 4); M.stars = this._mesh('nearstars', n, P, C, null, ['uTone']); this.shade = { at: [0, 0, 0], i: n, C }; }
    if (set(M.stars, far < 60000 && !this.verse, V(1), 1)) this._redden(at);
    if (this.near) this._around(at, { galaxy: this.near.galaxy, inside: dist(at, this.near.galaxy.p) / this.near.galaxy.galaxy.R }); this._drawFill(at, set);
    if (far > REAL * 0.3) { M.gen ??= this._mesh('galaxies', ...this._field(this.gen, 1e6), ['uWrap', 'uGlitch', 'uTone']); const q = set(M.gen, true, V(1e6, (v) => ((v % BOX) + BOX) % BOX), 2); q.setVector4('uWrap', { x: BOX / 1e6, y: at[0] / 1e6, z: at[1] / 1e6, w: at[2] / 1e6 }); q.setFloat('uGlitch', glitch); } else M.gen?.setEnabled(false);
    // The galaxy around you, star cloud by star cloud.
    const n = this.near?.galaxy, own = n?.kind === 'milky', on = !!n && this.near.inside < 9 && (!own || away > 0.01), ball = n?.galaxy.t === 0, kind = ball ? 'ball' : 'disc'; for (const k of ['disc', 'ball', 'discDots', 'ballDots', 'glow']) if (!on || !k.startsWith(kind)) M[k]?.setEnabled(false);
    if (on) {
      if (!M[kind]) [M[kind], M[kind + 'Dots']] = this._cloud(ball); const g = n.galaxy, N = new Vector3(...g.n).normalize(), X = Vector3.Cross(N, Math.abs(N.y) < 0.9 ? Vector3.UpReadOnly : Vector3.RightReadOnly).normalize(), v = at.map((q, k) => q - n.p[k]), gain = (own ? away : 1) * (ball ? 0.3 * within(this.near.inside, 0.03) : 0.42 * within(this.near.inside, 0.12)) * Math.min(1, Math.max(0, (9 - this.near.inside) / 4));
      const put = (m, k) => { const q = set(m, true, new Vector3(...v.map((c) => c / g.R)), k); q.setVector3('uX', X); q.setFloat('uDust', g.t > 1.5 ? (g.t === 6 ? 4 : 12) : 0); q.setVector3('uN', N); q.setVector3('uZ', Vector3.Cross(X, N)); }; put(M[kind + 'Dots'], gain);
      if (this.near.inside > 1.2 || hidden) put(M[kind], gain); else { put(M[kind], 1); const ready = this._glow(M[kind], g, v, cam, gain); if (ready) M[kind].setEnabled(false); else put(M[kind], gain); }
    }
    return 1 - away;
  }
}
