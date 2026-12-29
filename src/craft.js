// Things people have put into space, at their real heights, tilts and speeds. Where each one is along its orbit is not live data.
import { World } from './quality.js';
import { MeshBuilder, Mesh, TransformNode, Quaternion, Vector3 } from './babylon.js';
import { mat, tint } from './models.js';
import { clock, fromStars } from './clock.js';
import { toWorld } from './turned.js';

const GM = 3.986004418e14, RAD = Math.PI / 180;
export const CRAFT = [
  { name: 'Space Station', h: 408e3, inc: 51.64, node: 40, ph: 10, R: 55, kind: 'iss', facts: 'The ISS is as long as a football field and circles the Earth every 93 minutes, at 27,600 km/h.' },
  { name: 'Tiangong', h: 389e3, inc: 41.5, node: 150, ph: 80, R: 28, kind: 'tiangong', facts: 'China’s space station, home to three people since 2021.' },
  { name: 'Hubble', h: 520e3, inc: 28.5, node: 250, ph: 200, R: 8, kind: 'hubble', facts: 'This telescope has been watching the universe since 1990.' },
  { name: 'Webb telescope', R: 12, kind: 'webb', facts: 'It sits 1.5 million km from Earth, always in line with the Sun, and sees the first galaxies.' },
  ...Array.from({ length: 8 }, (_, i) => ({ name: 'Starlink', h: 550e3, inc: 53, node: 95, ph: 30 + i * 0.35, R: 8, kind: 'sat', minor: true })),
  ...Array.from({ length: 8 }, (_, i) => ({ name: 'GPS satellite', h: 20180e3, inc: 55, node: (i % 6) * 60, ph: i * 77, R: 9, kind: 'sat', minor: true })),
  ...Array.from({ length: 5 }, (_, i) => ({ name: 'TV satellite', h: 35786e3, inc: 0, node: 0, ph: i * 72, R: 12, kind: 'sat', minor: true })),
];

export class Craft {
  constructor(scene, earth) {
    const paint = mat(scene, 'craft', '#ffffff', { spec: 0.4 }), cache = {};
    const box = (w, h, d, x, y, z, c) => { const m = MeshBuilder.CreateBox('k', { width: w, height: h, depth: d }, scene); m.position.set(x, y, z); return tint(m, c); };
    const can = (l, d, x, y, z, c, ax = 'z') => { const m = MeshBuilder.CreateCylinder('k', { height: l, diameter: d, tessellation: 14 }, scene); if (ax === 'z') m.rotation.x = Math.PI / 2; if (ax === 'x') m.rotation.z = Math.PI / 2; m.position.set(x, y, z); return tint(m, c); };
    const parts = {
      iss: () => [can(50, 4.4, 0, 0, 0, '#dfe1e4'), can(12, 4.4, 0, -4, 12, '#d2d5d9', 'y'), can(22, 4.4, 0, 0, 22, '#e8e6e0', 'x'), box(108, 3, 3, 0, 4.5, 4, '#b9bec6'), ...[-49, -35, 35, 49].flatMap((x) => [box(11, 0.4, 34, x, 4.5, 23, '#24407a'), box(11, 0.4, 34, x, 4.5, -15, '#24407a'), box(0.6, 0.6, 72, x, 4.8, 4, '#c9a24a')]), box(8, 0.5, 20, -15, 4, -10, '#f2f2f2'), box(8, 0.5, 20, 15, 4, -10, '#f2f2f2')],
      tiangong: () => [can(17, 4.2, 0, 0, 0, '#e8e8e6'), can(36, 4.2, 0, 0, 9, '#dcdcda', 'x'), box(5, 0.3, 26, -22, 0, 9, '#2c4c86'), box(5, 0.3, 26, 22, 0, 9, '#2c4c86'), box(26, 0.3, 4, 0, 1, -7, '#2c4c86')],
      hubble: () => [can(13, 4.2, 0, 0, 0, '#cfd4da'), can(1, 4.4, 0, 0, 6.6, '#2a2d33'), box(2.6, 0.2, 12, -5, 0, 0, '#35528c'), box(2.6, 0.2, 12, 5, 0, 0, '#35528c'), can(10, 0.2, 0, 0, 0, '#8a8f96', 'x')],
      webb: () => [...Array.from({ length: 19 }, (_, i) => i).filter((i) => i).map((i) => { const r = i < 7 ? 1.35 : i % 2 ? 2.7 : 2.34, a = (i < 7 ? i * 60 : (i - 7) * 30 + 30) * RAD; const m = MeshBuilder.CreateCylinder('k', { height: 0.15, diameter: 1.48, tessellation: 6 }, scene); m.rotation.x = Math.PI / 2; m.position.set(Math.cos(a) * r, Math.sin(a) * r + 3.4, 0); return tint(m, '#e9b63c'); }), box(14, 0.12, 21, 0, 0, 0, '#c9a9c9'), box(14.4, 0.1, 21.4, 0, -0.5, 0, '#e8dfe8'), box(3, 1.4, 3, 0, -1.4, 0, '#8d929a')],
      sat: () => [box(2.4, 2.4, 3, 0, 0, 0, '#c9a24a'), box(9, 0.15, 2.2, -6, 0, 0, '#2b4a86'), box(9, 0.15, 2.2, 6, 0, 0, '#2b4a86'), can(0.4, 2.2, 0, 0, 1.8, '#eeeeee')],
      lander: () => [box(4.2, 1.6, 4.2, 0, 1.9, 0, '#c99a3a'), box(2.9, 2.4, 2.9, 0, 3.9, 0, '#b9bcc0'), ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([a, b]) => { const m = can(3.2, 0.16, a * 2.6, 1.3, b * 2.6, '#b8a468', 'y'); m.rotation.set(-b * 0.5, 0, a * 0.5); return [m, can(0.15, 0.95, a * 3.3, 0.08, b * 3.3, '#b8a468', 'y')]; }), can(2.6, 0.06, 7, 1.3, 2, '#dddddd', 'y'), box(1.5, 0.9, 0.03, 7.8, 2.1, 2, '#e9e4da'), box(1.5, 0.12, 0.04, 7.8, 2.3, 2, '#b8323a'), box(1.5, 0.12, 0.04, 7.8, 1.9, 2, '#b8323a'), box(0.6, 0.45, 0.04, 7.35, 2.3, 2.01, '#2c3f78')],
      rover: () => [box(2, 0.6, 2.7, 0, 1.1, 0, '#e4dfd4'), can(1.1, 0.14, 0.5, 1.9, 1.1, '#cfcac0', 'y'), box(0.6, 0.35, 0.35, 0.5, 2.5, 1.1, '#f1eee6'), box(0.7, 0.5, 0.9, 0, 1.4, -1.6, '#56514a'), ...[-1.2, 1.2].flatMap((x) => [-1.1, 0, 1.1].map((z) => can(0.35, 0.55, x, 0.28, z, '#2b2a29', 'x')))],
    };
    const make = (kind) => { cache[kind] ??= (() => { const m = Mesh.MergeMeshes(parts[kind](), true, true); m.convertToFlatShadedMesh(); m.material = paint; m.isPickable = false; m.setEnabled(false); return m; })(); const n = new TransformNode(kind, scene); n.rotationQuaternion = new Quaternion(); const i = cache[kind].createInstance('craft'); i.parent = n; i.isPickable = false; n.setEnabled(false); return n; };
    this.earth = earth; this.list = CRAFT.map((d) => ({ ...d, def: { type: 'craft' }, craft: true, landable: false, pos: Vector3.Zero(), move: Vector3.Zero(), node: make(d.kind) }));
    this.sites = []; this.make = make; this.place();
  }
  /** A famous landing site on the ground. */
  site(name, kind, body, dir, facts) { this.sites.push({ name, body, dir, facts, node: this.make(kind), get pos() { return body.pos.add(toWorld(body, dir).scale(body.ground(dir).r)); } }); }
  place() {
    const t = clock.days * 86400, E = this.earth;
    for (const c of this.list) {
      const was = c.pos; if (c.kind === 'webb') { c.pos = E.pos.add(E.pos.normalizeToNew().scale(1.5e9)); c.move = c.pos.subtract(was); continue; }
      const a = 6371000 + c.h, u = c.ph * RAD + (Math.sqrt(GM / a ** 3) * t) % (2 * Math.PI), N = c.node_ ??= CRAFT[this.list.indexOf(c)].node * RAD, i = c.inc * RAD, cu = Math.cos(u), su = Math.sin(u);
      c.pos = E.pos.add(new Vector3(...fromStars([Math.cos(N) * cu - Math.sin(N) * su * Math.cos(i), su * Math.sin(i), Math.sin(N) * cu + Math.cos(N) * su * Math.cos(i)])).scale(a)); c.move = c.pos.subtract(was);
    }
  }
  update(focus, on, look) {
    for (const c of this.list) { const at = c.pos.subtract(focus), d = at.length(), show = on && World.craft && d < 60000; c.node.setEnabled(show); if (!show) continue; const up = c.pos.subtract(this.earth.pos).normalize(); c.node.position = at; c.node.rotationQuaternion = look(Vector3.Cross(up, new Vector3(0.1, 1, 0.05)), up); }
    for (const s of this.sites) { const at = s.pos.subtract(focus), show = on && at.length() < 6000; s.node.setEnabled(show); if (show) { s.node.position = at; const n = s.body.ground(s.dir).n; s.node.rotationQuaternion = look(Vector3.Cross(n, new Vector3(0.2, 1, 0.1)), n); } }
  }
}
