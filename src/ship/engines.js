// Rocket engines built from public figures of real ones, all in code. Metres. The mount is at the origin and the engine hangs toward -Z
// (the exhaust leaves toward -Z, so the push on the ship is toward +Z). Parts are merged by material, fixed ones apart from gimbaled ones.
import { MeshBuilder, Mesh, VertexData, Color3, StandardMaterial, TransformNode, Vector3 } from '../core/babylon.js';
import { applyClass } from '../world/materials.js';
import { createPlume } from './plume.js';

const TAU = Math.PI * 2, RAD = Math.PI / 180;

// exit: nozzle exit diameter. eps: area ratio. length: mount to exit plane. frac: bell length against a 15 degree cone. thetaN/E: wall angle after the throat / at the lip.
export const SPECS = {
  rs25: { name: 'RS-25 (hydrogen / oxygen, staged combustion)', exit: 2.3, eps: 69, length: 4.3, frac: 0.8, thetaN: 33, thetaE: 6, plume: 'hydrolox', gimbal: 0.45 },
  raptor: { name: 'Raptor sea level (methane / oxygen, full flow)', exit: 1.3, eps: 34, length: 3.1, frac: 0.8, thetaN: 32, thetaE: 8, plume: 'methalox', gimbal: 0.4 },
  raptorVac: { name: 'Raptor Vacuum', exit: 2.4, eps: 80, length: 4.6, frac: 0.8, thetaN: 33, thetaE: 7, plume: 'methalox', gimbal: 0.4 },
  merlinVac: { name: 'Merlin 1D Vacuum (kerosene / oxygen, gas generator)', exit: 3.3, eps: 165, length: 5.5, frac: 0.75, thetaN: 35, thetaE: 7, plume: 'kerolox', gimbal: 0.45 },
  rl10: { name: 'RL10B-2 (hydrogen / oxygen, expander)', exit: 2.15, eps: 280, length: 4.15, frac: 0.8, thetaN: 36, thetaE: 6, plume: 'rl10', gimbal: 0.35 },
  ntr: { name: 'NERVA nuclear thermal (hydrogen)', exit: 2.59, eps: 100, length: 6.9, frac: 0.8, thetaN: 33, thetaE: 7, plume: 'nuclear', gimbal: 2.9 },
  ion: { name: 'NEXT gridded ion thruster (xenon)', exit: 0.36, length: 0.44, plume: 'xenon', gimbal: 0.08 },
  rcs: { name: 'RCS quad of R-4D class thrusters (hypergolic)', exit: 0.28, eps: 40, length: 0.42, frac: 0.8, thetaN: 30, thetaE: 8, plume: 'hypergol', gimbal: 0 },
};

/** Radius of the throat that gives this exit diameter and area ratio. */
export const throatRadius = (exit, eps) => exit / 2 / Math.sqrt(eps);

/** Rao's parabolic approximation of a bell, as [x, r] from the throat (x = 0) to the lip: a small arc, then a quadratic Bezier. */
export function bellContour({ rt, eps, frac = 0.8, thetaN = 32, thetaE = 8, n = 24 }) {
  const re = rt * Math.sqrt(eps), L = frac * (re - rt) / Math.tan(15 * RAD), a = 0.382 * rt, tn = Math.tan(thetaN * RAD), te = Math.tan(thetaE * RAD);
  const N = [a * Math.sin(thetaN * RAD), rt + a * (1 - Math.cos(thetaN * RAD))];
  const qx = (re - te * L - (N[1] - tn * N[0])) / (tn - te), Q = [qx, N[1] + tn * (qx - N[0])], out = [];
  for (let i = 0; i < 5; i++) { const t = i / 5 * thetaN * RAD; out.push([a * Math.sin(t), rt + a * (1 - Math.cos(t))]); }
  for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; out.push([u * u * N[0] + 2 * u * t * Q[0] + t * t * L, u * u * N[1] + 2 * u * t * Q[1] + t * t * re]); }
  return out;
}

/** Combustion chamber above the throat, as [x, r] with x from -len to 0: a barrel of `ratio` times the throat area that necks down smoothly. */
export function chamberContour({ rt, len, ratio = 2.8, n = 12 }) {
  const rc = rt * Math.sqrt(ratio), out = [];
  for (let i = 0; i <= n; i++) { const t = i / n, u = Math.max(0, (t - 0.45) / 0.55); out.push([(t - 1) * len, rc + (rt - rc) * (u * u * (3 - 2 * u))]); }
  return out;
}

/** Radius of a contour at axial position x. */
export function radiusAt(c, x) {
  if (x <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) if (x <= c[i][0]) { const [x0, r0] = c[i - 1], [x1, r1] = c[i]; return r0 + (r1 - r0) * (x - x0) / (x1 - x0 || 1); }
  return c[c.length - 1][1];
}

/** Turns a [d, r] profile (d = distance aft of the mount) round the Z axis. ribs > 0 gives raised cooling tubes. inward flips the face. */
export function lathe(profile, seg, { inward = false, ribs = 0, depth = 0.012 } = {}) {
  const positions = [], uvs = [], indices = [], normals = [], n = ribs ? ribs * 2 : seg, w = n + 1;
  profile.forEach(([d, r], i) => {
    for (let j = 0; j <= n; j++) { const a = j % n / n * TAU, rr = r * (1 + (ribs && j % 2 ? depth : 0)); positions.push(Math.cos(a) * rr, Math.sin(a) * rr, -d); uvs.push(j / n, i / (profile.length - 1)); }
  });
  for (let i = 0; i < profile.length - 1; i++) for (let j = 0; j < n; j++) {
    const a = i * w + j, b = a + 1, c = a + w, e = c + 1;
    if (inward) indices.push(a, c, b, b, c, e); else indices.push(a, b, c, b, e, c);
  }
  VertexData.ComputeNormals(positions, indices, normals);
  return Object.assign(new VertexData(), { positions, indices, normals, uvs });
}

// ---- materials: shared by all engines of a scene. Names known to materials.js get their class there too. ----
const LOOK = {
  steel: ['#8d8a86', 'steel'], engine: ['#5d5b59', 'steel'], inconel: ['#6e645a', 'steel'], copper: ['#a8643c', 'steel'], niobium: ['#4a4650', 'spacecraft'],
  soot: ['#1b1917', 'matte'], foil: ['#c9973c', 'goldFoil'], hull: ['#d9d7d0', 'aeroPaint'], hullDark: ['#232427', 'composite'], dark: ['#141414', 'rubber'],
};
const cache = new WeakMap();
function material(scene, name, own = false) {
  let m = own ? null : cache.get(scene)?.get(name);
  if (m) return m;
  const [color, cls] = LOOK[name];
  m = new StandardMaterial(name, scene); m.diffuseColor = Color3.FromHexString(color); m.useLogarithmicDepth = true; applyClass(m, cls);
  if (!own) { if (!cache.has(scene)) cache.set(scene, new Map()); cache.get(scene).set(name, m); scene.onDisposeObservable.addOnce(() => cache.delete(scene)); }
  return m;
}

/** Collects parts by material. All coordinates are [x, y, d] with d the distance aft of the mount. */
class Kit {
  constructor(scene, detail) { this.scene = scene; this.detail = detail; this.groups = new Map(); }
  seg(n) { return Math.max(6, Math.round(n * this.detail)); }
  push(mat, mesh, fixed) { const key = `${fixed ? 'f' : 'g'}:${mat}`; if (!this.groups.has(key)) this.groups.set(key, []); this.groups.get(key).push(mesh); return mesh; }
  data(mat, vd, fixed) { const m = new Mesh('part', this.scene); vd.applyToMesh(m); return this.push(mat, m, fixed); }
  turn(mat, profile, o = {}) { return this.data(mat, lathe(profile, this.seg(o.seg ?? 32), o), o.fixed); }
  at(mat, m, [x, y, d], fixed) { m.position.set(x, y, -d); return this.push(mat, m, fixed); }
  pipe(mat, points, radius, o = {}) {
    let path = points.map(([x, y, d]) => new Vector3(x, y, -d));
    if (path.length > 2) { const c = [path[0], ...path, path[path.length - 1]], steps = this.seg(5); path = []; for (let i = 1; i < c.length - 2; i++) for (let k = 0; k < steps; k++) path.push(Vector3.CatmullRom(c[i - 1], c[i], c[i + 1], c[i + 2], k / steps)); path.push(c[c.length - 2]); }
    return this.push(mat, MeshBuilder.CreateTube('pipe', { path, radius, tessellation: this.seg(o.sides ?? 8), cap: Mesh.CAP_ALL }, this.scene), o.fixed);
  }
  ball(mat, pos, radius, squash = 1, fixed) { const m = MeshBuilder.CreateSphere('ball', { diameter: radius * 2, segments: this.seg(10) }, this.scene); m.scaling.z = squash; return this.at(mat, m, pos, fixed); }
  /** Cylinder whose axis is Z. r2 is the radius at the aft end. */
  can(mat, pos, r, len, r2 = r, fixed) { const m = MeshBuilder.CreateCylinder('can', { height: len, diameterTop: r2 * 2, diameterBottom: r * 2, tessellation: this.seg(20) }, this.scene); m.rotation.x = -Math.PI / 2; m.convertToFlatShadedMesh(); return this.at(mat, m, pos, fixed); }
  ring(mat, d, radius, thick, fixed) { const m = MeshBuilder.CreateTorus('hoop', { diameter: radius * 2, thickness: thick * 2, tessellation: this.seg(40) }, this.scene); m.rotation.x = Math.PI / 2; return this.at(mat, m, [0, 0, d], fixed); }
  box(mat, pos, w, h, depth, fixed) { return this.at(mat, MeshBuilder.CreateBox('box', { width: w, height: h, depth }, this.scene), pos, fixed); }
  /** Pump with volute, motor/turbine can, flanges and dome, standing along Z. */
  pump(mat, x, y, d, r, len) {
    this.can(mat, [x, y, d], r, len); this.ball(mat, [x, y, d - len / 2], r * 0.92, 0.75);
    this.can('engine', [x, y, d + len * 0.55], r * 1.25, len * 0.22);
    for (const k of [-0.3, 0.05, 0.42]) this.can('steel', [x, y, d + k * len], r * 1.16, len * 0.05);
  }
  merge(root, gimbal, gz) {
    const meshes = [];
    for (const [key, parts] of this.groups) {
      const [g, name] = key.split(':'), m = Mesh.MergeMeshes(parts, true, true);
      m.name = `engine_${name}`; m.material = material(this.scene, name, name === 'niobium'); m.parent = g === 'f' ? root : gimbal; if (g !== 'f') m.position.z = gz; m.isPickable = false; meshes.push(m);
    }
    return meshes;
  }
}

const polar = (a, r, d) => [Math.cos(a) * r, Math.sin(a) * r, d];

/** Chamber, bell (cooled outer wall, sooty inside, lip), manifolds. Returns the throat station and radius lookup. */
function thrustChamber(kit, s, { chamber, top, mat = 'inconel', ext = 1, extMat = 'niobium', ribs = 90, bands = 0, chamberMat = 'copper' }) {
  const rt = throatRadius(s.exit, s.eps), bell = bellContour({ rt, eps: s.eps, frac: s.frac, thetaN: s.thetaN, thetaE: s.thetaE, n: kit.seg(26) });
  const throat = s.length - bell[bell.length - 1][0], head = chamberContour({ rt, len: chamber });
  const wall = [...head.slice(0, -1), ...bell].map(([x, r]) => [throat + x, r]), t = Math.max(0.006, s.exit * 0.006), split = throat + (s.length - throat) * ext;
  const outer = wall.map(([d, r]) => [d, r + t]), cooled = outer.filter(([d]) => d >= throat && d <= split);
  if (ext < 1) cooled.push([split, radiusAt(wall, split) + t]);
  kit.turn(chamberMat, [...outer.filter(([d]) => d < throat), [throat, rt + t * 3]], { seg: 28 });
  kit.turn(mat, cooled, ribs ? { ribs: kit.seg(ribs) } : { seg: 48 });
  if (ext < 1) { kit.turn(extMat, [[split, radiusAt(wall, split) + t], ...outer.filter(([d]) => d > split)], { seg: 56 }); kit.ring('steel', split, radiusAt(wall, split) + t * 1.5, t * 2.2); }
  kit.turn('soot', wall, { inward: true, seg: 48 });
  kit.ring(ext < 1 ? extMat : 'steel', s.length - t, s.exit / 2 + t * 0.5, t * 1.2);
  for (let i = 1; i <= bands; i++) { const d = throat + (split - throat) * (0.12 + 0.86 * i / bands); kit.ring('steel', d, radiusAt(wall, d) + t * 1.6, t * (i === bands ? 3 : 1.4)); }
  kit.ring('engine', throat, rt * 1.7, rt * 0.32); kit.can('steel', [0, 0, top], head[0][1] * 1.35, chamber * 0.14); kit.ball('engine', [0, 0, top - 0.02], head[0][1] * 1.15, 0.7);
  return { rt, throat, t, r: (d) => radiusAt(wall, d) + t };
}

/** Gimbal bearing, thrust cone and two actuators at right angles. */
function mount(kit, s, size, to) {
  kit.can('engine', [0, 0, 0.04 * size], size * 0.3, 0.08 * size, size * 0.3, true); kit.ball('steel', [0, 0, s.gimbal * 0.55], size * 0.13);
  kit.can('engine', [0, 0, s.gimbal], size * 0.14, s.gimbal * 0.7, size * 0.26);
  for (const a of [0, Math.PI / 2]) {
    const top = polar(a, size * 0.75, 0.04), bot = polar(a, to.r * 1.15, to.d), mid = top.map((v, i) => (v + bot[i]) / 2);
    kit.pipe('steel', [top, mid], size * 0.035); kit.pipe('dark', [mid, bot], size * 0.055); kit.ball('engine', bot, size * 0.07); kit.ball('engine', top, size * 0.07, 1, true);
  }
}

/** Thin lines and clamps that make an engine look plumbed. */
function harness(kit, noz, from, to, count, size, mats = ['steel', 'dark', 'copper']) {
  for (let i = 0; i < count; i++) {
    const a = (i + 0.5) / count * TAU, b = a + (i % 2 ? 0.5 : -0.4), mid = (from + to) / 2;
    const r = (d, k) => Math.max(noz.r(d), size * 0.4) + size * k;
    kit.pipe(mats[i % mats.length], [polar(a, size * 0.45, from), polar((a + b) / 2, r(mid, 0.1 + 0.05 * (i % 3)), mid), polar(b, noz.r(to) + size * 0.02, to)], size * (0.018 + 0.008 * (i % 3)), { sides: 6 });
  }
}

const BUILD = {
  rs25(kit, s) {
    const top = 0.55, noz = thrustChamber(kit, s, { chamber: s.length - 3.02 - top, top, ribs: 100, bands: 9 });
    mount(kit, s, 1, { r: noz.r(2), d: 2 });
    // Powerhead: hot gas manifold, fuel and oxidiser preburners above their high pressure turbopumps, low pressure pumps further out.
    kit.ball('inconel', [0, 0, top + 0.1], 0.4, 0.75);
    for (const [side, r] of [[1, 0.25], [-1, 0.22]]) {
      kit.ball('inconel', [side * 0.55, 0, top + 0.02], r * 0.8); kit.pump('engine', side * 0.56, 0, top + 0.6, r, 0.72);
      kit.pipe('inconel', [[side * 0.2, 0, top], [side * 0.45, 0, top + 0.05], [side * 0.56, 0, top + 0.2]], 0.14);
      kit.pump('steel', -side * 0.1, side * 0.82, 0.75, 0.15, 0.42);
      kit.pipe('steel', [[-side * 0.1, side * 0.82, 0.95], [side * 0.35, side * 0.75, 1.55], [side * 0.62, side * 0.3, 1.45], [side * 0.56, 0, top + 0.95]], 0.095);
      kit.pipe('hull', [[-side * 0.1, side * 0.82, 0.55], [-side * 0.4, side * 0.95, 0.2], [-side * 0.5, side * 0.9, 0]], 0.13);
    }
    // Downcomers that carry hydrogen to the aft manifold.
    for (const a of [0.8, 2.35, 4.6]) kit.pipe('steel', [0.9, 1.5, 2.1, 2.8, 3.5, s.length - 0.08].map((d) => polar(a, noz.r(d) + 0.07, d)), 0.05);
    kit.ring('hull', 1.55, noz.r(1.55) + 0.05, 0.06); kit.box('hull', [0.05, -0.72, 0.8], 0.42, 0.2, 0.55);
    harness(kit, noz, 0.5, 1.9, 14, 0.8);
    return noz;
  },
  raptor(kit, s, vac) {
    const top = 0.55, bellLen = bellContour({ rt: throatRadius(s.exit, s.eps), eps: s.eps, frac: s.frac, thetaN: s.thetaN, thetaE: s.thetaE }).at(-1)[0];
    const noz = thrustChamber(kit, s, { chamber: s.length - bellLen - top, top, ribs: 80, bands: vac ? 7 : 1, mat: 'inconel' });
    mount(kit, s, 0.65, { r: noz.r(noz.throat + 0.25), d: noz.throat + 0.25 });
    // Full flow: an oxidiser powerhead in line on top, the fuel pump and preburner beside the chamber.
    kit.pump('engine', 0, 0, 0.5, 0.21, 0.34); kit.pump('inconel', 0.46, 0, 0.72, 0.17, 0.55); kit.ball('copper', [0.46, 0, 0.34], 0.19);
    kit.pipe('inconel', [[0.46, 0, 0.35], [0.4, 0.12, 0.18], [0.15, 0.05, 0.4]], 0.1);
    kit.pipe('steel', [[0.46, 0, 1.05], [0.42, 0.28, noz.throat], [noz.r(noz.throat + 0.4) + 0.05, 0.12, noz.throat + 0.4]], 0.075);
    kit.pipe('hull', [[0.62, 0, 0.6], [0.7, -0.2, 0.35], [0.45, -0.3, 0]], 0.085); kit.pipe('steel', [[-0.18, 0, 0.55], [-0.45, -0.1, 0.35], [-0.42, -0.2, 0]], 0.095);
    kit.ring('steel', top + 0.12, 0.27, 0.05); kit.ring('engine', noz.throat + 0.45, noz.r(noz.throat + 0.45) + 0.045, 0.06); kit.ring('steel', s.length - 0.12, noz.r(s.length - 0.12) + 0.035, 0.045);
    for (const [a, b] of [[2.2, 2.6], [3.7, 4.4], [5.3, 5]]) kit.pipe('copper', [polar(a, 0.22, 0.45), polar((a + b) / 2, 0.42, noz.throat - 0.15), polar(b, noz.r(noz.throat + 0.45) + 0.05, noz.throat + 0.45)], 0.045);
    harness(kit, noz, 0.35, noz.throat + 0.45, 20, 0.6);
    return noz;
  },
  raptorVac(kit, s) { return BUILD.raptor(kit, s, true); },
  merlinVac(kit, s) {
    const noz = thrustChamber(kit, s, { chamber: 0.55, top: 0.6, ext: 0.28, ribs: 70, bands: 1 });
    // The extension is one thin niobium sheet with a few stiffeners.
    for (const k of [0.55, 0.985]) { const d = noz.throat + (s.length - noz.throat) * k; kit.ring('niobium', d, noz.r(d) + 0.012, 0.022); }
    mount(kit, s, 0.7, { r: noz.r(noz.throat + 0.5), d: noz.throat + 0.5 });
    // One turbopump on the side, its gas generator, and the turbine exhaust duct down to the bell.
    kit.pump('engine', 0.44, 0, 0.78, 0.18, 0.65); kit.ball('inconel', [0.44, 0.27, 0.55], 0.13);
    const d = noz.throat + (s.length - noz.throat) * 0.28;
    kit.pipe('inconel', [[0.44, 0, 1.15], [0.62, -0.2, noz.throat + 0.1], [noz.r(d) + 0.14, -0.1, d - 0.3], [noz.r(d) + 0.04, 0, d]], 0.13, { sides: 12 });
    kit.ring('inconel', d, noz.r(d) + 0.05, 0.07);
    kit.pipe('hull', [[0.6, 0, 0.7], [0.5, -0.35, 0.3], [0.3, -0.4, 0]], 0.1); kit.pipe('steel', [[0.44, 0, 0.4], [0.25, 0.3, 0.2], [0.05, 0.1, 0.45]], 0.09);
    harness(kit, noz, 0.35, noz.throat + 0.4, 14, 0.55);
    return noz;
  },
  rl10(kit, s) {
    const noz = thrustChamber(kit, s, { chamber: 0.38, top: 0.5, ext: 0.38, extMat: 'hullDark', ribs: 72, bands: 2, mat: 'steel', chamberMat: 'steel' });
    for (const k of [0.62, 0.99]) { const d = noz.throat + (s.length - noz.throat) * k; kit.ring('hullDark', d, noz.r(d) + 0.008, 0.015); }
    mount(kit, s, 0.55, { r: noz.r(noz.throat + 0.35), d: noz.throat + 0.35 });
    // Expander cycle: hydrogen warmed in the wall drives the turbine; two pumps on one gearbox beside the chamber.
    kit.pump('steel', 0.34, 0.05, 0.62, 0.11, 0.34); kit.pump('steel', 0.2, -0.3, 0.6, 0.095, 0.3); kit.box('engine', [0.27, -0.13, 0.52], 0.2, 0.3, 0.14);
    for (const [d, th] of [[noz.throat - 0.08, 0.035], [noz.throat + 0.12, 0.028], [noz.throat + (s.length - noz.throat) * 0.36, 0.045]]) kit.ring('steel', d, noz.r(d) + 0.09, th);
    kit.pipe('steel', [[0.34, 0.05, 0.85], [0.45, 0.25, noz.throat], [0.2, 0.5, noz.throat + 0.1], [-0.3, 0.3, 0.5], [0, 0.1, 0.35]], 0.05);
    for (const [x, y] of [[0.4, 0.3], [-0.35, -0.3]]) kit.pipe('hull', [[x * 0.5, y * 0.5, 0.55], [x, y, 0.25], [x, y, 0]], 0.065);
    // Screws and rails that lower the extension into place.
    for (const a of [0.9, 3, 5.1]) kit.pipe('steel', [polar(a, noz.r(noz.throat) + 0.3, 0.45), polar(a, noz.r(noz.throat + 1.1) + 0.05, noz.throat + 1.1)], 0.018);
    harness(kit, noz, 0.3, noz.throat + 0.6, 12, 0.4);
    return noz;
  },
  ntr(kit, s) {
    const noz = thrustChamber(kit, s, { chamber: 0.4, top: 3, ribs: 80, bands: 6, mat: 'steel', chamberMat: 'engine' });
    // Thrust structure, two turbopumps, internal shield, reactor pressure vessel and the control drum drives on top of it.
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; kit.pipe('steel', [polar(a, 1.05, 0), polar(a + TAU / 12, 0.62, 1.35), polar(a + TAU / 6, 1.05, 0)], 0.04, { fixed: true }); }
    for (const x of [-0.45, 0.45]) { kit.pump('engine', x, 0, 0.85, 0.2, 0.65); kit.pipe('hull', [[x, 0, 0.45], [x * 1.6, 0, 0.2], [x * 1.4, 0, 0]], 0.12); kit.pipe('steel', [[x, 0, 1.25], [x * 1.9, x, 2.4], [x * 1.75, x * 0.5, 3.6], [x * 0.9, 0, noz.throat + 0.5]], 0.08); }
    kit.can('hullDark', [0, 0, 1.72], 0.6, 0.45, 0.68); kit.can('foil', [0, 0, 2.7], 0.68, 1.45); kit.ball('engine', [0, 0, 1.99], 0.67, 0.45); kit.ball('engine', [0, 0, 3.42], 0.67, 0.5);
    for (const d of [2.0, 2.7, 3.4]) kit.ring('steel', d, 0.7, 0.045);
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; kit.pipe('steel', [polar(a, 0.52, 1.45), polar(a, 0.52, 2.0)], 0.04); }
    for (const a of [1.2, 4.3]) kit.ball('foil', polar(a, 0.85, 1.2), 0.3); // helium / hydrogen bottles
    harness(kit, noz, 1.2, noz.throat + 0.4, 10, 1.1);
    return noz;
  },
  ion(kit, s) {
    const R = s.exit / 2;
    kit.turn('steel', [[0.08, R * 0.7], [0.16, R * 1.45], [0.4, R * 1.45], [s.length, R * 1.15], [s.length, R * 1.02]], { seg: 36 });
    kit.can('engine', [0, 0, 0.09], R * 0.75, 0.03); kit.can('hullDark', [0, 0, s.length - 0.012], R * 1.01, 0.012);
    for (let i = 1; i <= 5; i++) for (let j = 0; j < i * 6; j++) { const [x, y] = polar(j / (i * 6) * TAU, R * 0.18 * i, 0); kit.box('soot', [x, y, s.length - 0.004], 0.01, 0.01, 0.004); }
    kit.ring('steel', s.length, R * 1.08, 0.012);
    kit.pipe('engine', [[R * 1.6, 0, 0.22], [R * 1.6, 0, s.length - 0.02], [R * 1.25, 0, s.length + 0.02]], 0.028); // neutraliser cathode
    for (let i = 0; i < 4; i++) { const a = (i + 0.5) * TAU / 4; kit.pipe('steel', [polar(a, R * 1.3, 0), polar(a, R * 1.48, 0.24)], 0.008, { fixed: true }); }
    kit.can('foil', [0, 0, 0.012], R * 1.45, 0.024, R * 1.45, true);
    kit.pipe('copper', [[0.05, 0.05, 0.1], [R * 1.55, R * 0.7, 0.2], [R * 1.6, 0, 0.25]], 0.006);
    return null;
  },
  rcs(kit, s) {
    kit.box('hull', [0, 0, 0.1], 0.3, 0.3, 0.2, true); kit.box('foil', [0, 0, 0.012], 0.46, 0.46, 0.024, true); kit.can('engine', [0, 0, 0.22], 0.1, 0.05, 0.06, true);
    const bell = bellContour({ rt: throatRadius(s.exit, s.eps), eps: s.eps, frac: s.frac, thetaN: s.thetaN, thetaE: s.thetaE, n: kit.seg(12) }), L = bell.at(-1)[0];
    for (const [dx, dy] of QUAD) {
      // Built along Z, then turned outward.
      const turn = (vd, mat) => { const m = kit.data(mat, vd, true); m.rotationQuaternion = null; m.rotation.set(dy * Math.PI / 2, -dx * Math.PI / 2, 0); m.position.set(dx * 0.16, dy * 0.16, -0.12); };
      const wall = bell.map(([x, r]) => [x + 0.07, r]);
      turn(lathe(wall.map(([d, r]) => [d, r + 0.004]), kit.seg(20)), 'niobium'); turn(lathe(wall, kit.seg(20), { inward: true }), 'soot');
      turn(lathe([[0, 0.045], [0.05, 0.045], [0.07, bell[0][1] + 0.005]], kit.seg(12)), 'steel');
      kit.pipe('copper', [[-dy * 0.06, dx * 0.06, 0.2], [dx * 0.17 - dy * 0.06, dy * 0.17 + dx * 0.06, 0.19], [dx * 0.19, dy * 0.19, 0.13]], 0.01, { fixed: true, sides: 6 });
    }
    return { exitAt: 0.16 + 0.07 + L };
  },
};
const QUAD = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// ---- plumes ----
// core: colour near the nozzle, tail: far colour, len: reach (8 = normal), diamonds: shock cell strength, alpha: brightness. Drawn by plume.js.
export const PLUMES = {
  hydrolox: { core: [0.78, 0.9, 1], tail: [0.16, 0.34, 1], len: 8, alpha: 1.15, diamonds: 1, shock: [0.75, 0.7, 1] },
  rl10: { core: [0.65, 0.75, 1], tail: [0.25, 0.3, 0.85], len: 6, alpha: 0.45, diamonds: 0.4, shock: [0.8, 0.75, 0.95] },
  methalox: { core: [0.85, 0.75, 1], tail: [0.3, 0.3, 1], len: 10, alpha: 1.25, diamonds: 1, shock: [1, 0.65, 0.85] },
  kerolox: { core: [1, 0.82, 0.55], tail: [1, 0.35, 0.08], len: 9, alpha: 1.2, diamonds: 0.6, shock: [1, 0.95, 0.75] },
  nuclear: { core: [0.85, 0.7, 0.95], tail: [0.45, 0.3, 0.75], len: 7, alpha: 0.55, diamonds: 0.4, shock: [1, 0.8, 0.9] },
  xenon: { core: [0.35, 0.6, 1], tail: [0.1, 0.25, 0.9], len: 7, alpha: 0.7, diamonds: 0, shock: [0.5, 0.7, 1] },
  hypergol: { core: [1, 0.9, 0.75], tail: [0.8, 0.45, 0.35], len: 4, alpha: 0.6, diamonds: 0.2, shock: [1, 0.85, 0.7] },
};

/**
 * kind: a key of SPECS. opts: scale (uniform size, 1), detail (segment density, 1; 0.5 is a good far level).
 * Returns { root, gimbal, flame, plumes, meshes, length, exitRadius, setPlume, updatePlume }. Tilt the engine with gimbal.rotation.x / .y (radians).
 * setPlume(throttle 0..1, air pressure in atmospheres, jet): for 'rcs', jet 0..3 (+X, -X, +Y, -Y exhaust) fires one nozzle only.
 */
export function buildEngine(scene, kind, opts = {}) {
  const s = Object.hasOwn(SPECS, kind) ? SPECS[kind] : null; if (!s) throw new Error(`unknown engine kind: ${kind}`);
  const { scale = 1, detail = 1 } = opts, root = new TransformNode(`engine-${kind}`, scene), gimbal = new TransformNode(`gimbal-${kind}`, scene);
  gimbal.parent = root; gimbal.position.z = -s.gimbal; root.scaling.setAll(scale);
  const kit = new Kit(scene, detail), extra = BUILD[kind](kit, s), meshes = kit.merge(root, gimbal, s.gimbal), p = PLUMES[s.plume], r = s.exit / 2;
  const flame = [], plumes = [], jets = kind === 'rcs' ? QUAD : [null];
  jets.forEach((dir, jet) => {
    const q = createPlume(scene, r, p), f = q.mesh;
    f.parent = gimbal; f.metadata = { jet };
    if (dir) { f.rotation.set(dir[1] * Math.PI / 2, -dir[0] * Math.PI / 2, 0); f.position.set(dir[0] * extra.exitAt, dir[1] * extra.exitAt, -0.12); } else f.position.z = s.gimbal - s.length;
    plumes.push(q); flame.push(f); meshes.push(f);
  });
  const glow = meshes.find((m) => m.name === 'engine_niobium')?.material;
  const setPlume = (throttle, pressure = 0, jet = -1) => {
    const air = Math.min(1, Math.max(0, pressure)), t = Math.min(1, Math.max(0, throttle));
    plumes.forEach((q, i) => q.set(jet < 0 || i === jet ? t : 0, air));
    if (glow && kind !== 'rcs') glow.emissiveColor.set(0.32 * t, 0.06 * t, 0.01 * t); // the radiation cooled skirt glows red
  };
  // The game advances the jets by itself before each frame; updatePlume is for when nothing is rendered.
  const updatePlume = (dt) => { for (const q of plumes) q.update(dt); };
  return { root, gimbal, flame, plumes, meshes, length: s.length * scale, exitRadius: r * scale, setPlume, updatePlume };
}
