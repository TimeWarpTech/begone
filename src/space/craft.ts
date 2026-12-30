// Things people have put into space, at their real heights, tilts and speeds. The stations and all satellites are where they really are now (satellites.js); without internet they circle on a rough path.

import { Mesh, MeshBuilder, Quaternion, type Scene, TransformNode, Vector3 } from '#core/babylon.ts';
import { clock, fromStars } from '#core/clock.ts';
import { World } from '#core/quality.ts';
import type { CelestialBody } from '#types/body.ts';
import { mat, tint } from '#world/models.ts';
import { toLocal, toWorld } from '#world/turned.ts';
import { type Sat, Satellites, STATIONS } from './satellites.ts';

type CraftKind = 'iss' | 'tiangong' | 'hubble' | 'webb' | 'sat' | 'stage' | 'lander' | 'rover';
/** A thing in space. The stations have a rough path: height, tilt, where it crosses the equator (`node`) and where it is on it (`ph`). */
type CraftDef = {
  name: string;
  id?: number;
  h?: number;
  inc?: number;
  node?: number;
  ph?: number;
  R: number;
  kind: CraftKind;
  facts?: string;
  /** Stands for whatever real satellite is close to you. */
  minor?: boolean;
};
export type SpaceCraft = Omit<CraftDef, 'node'> & {
  def: { type: 'craft' };
  craft: true;
  landable: false;
  pos: Vector3;
  /** How far it went since the last frame. */
  move: Vector3;
  node: TransformNode;
  node_?: number;
  sat?: Sat | null;
  from?: Sat | null;
  /** The shapes a `minor` one has had. */
  nodes?: Partial<Record<CraftKind, TransformNode>>;
};
type Site = {
  name: string;
  body: CelestialBody;
  dir: Vector3;
  facts: string;
  node: TransformNode;
  readonly pos: Vector3;
};

const GM = 3.986004418e14,
  RAD = Math.PI / 180;
export const CRAFT: CraftDef[] = [
  {
    name: 'Space Station',
    id: 25544,
    h: 408e3,
    inc: 51.64,
    node: 40,
    ph: 10,
    R: 55,
    kind: 'iss',
    facts: 'The ISS is as long as a football field and circles the Earth every 93 minutes, at 27,600 km/h.',
  },
  {
    name: 'Tiangong',
    id: 48274,
    h: 389e3,
    inc: 41.5,
    node: 150,
    ph: 80,
    R: 28,
    kind: 'tiangong',
    facts: 'China’s space station, home to three people since 2021.',
  },
  {
    name: 'Hubble',
    id: 20580,
    h: 520e3,
    inc: 28.5,
    node: 250,
    ph: 200,
    R: 8,
    kind: 'hubble',
    facts: 'This telescope has been watching the universe since 1990.',
  },
  {
    name: 'Webb telescope',
    R: 12,
    kind: 'webb',
    facts: 'It sits 1.5 million km from Earth, always in line with the Sun, and sees the first galaxies.',
  },
  ...Array.from({ length: 6 }, (): CraftDef => ({ name: '', kind: 'sat', R: 9, minor: true })), // these take the place of whatever real satellites are close to you
];

export class Craft {
  declare earth: CelestialBody;
  declare list: SpaceCraft[];
  declare sats: Satellites;
  declare near: SpaceCraft[];
  declare sites: Site[];
  declare make: (kind: CraftKind) => TransformNode;
  declare look_?: number;

  constructor(scene: Scene, earth: CelestialBody) {
    const paint = mat(scene, 'craft', '#ffffff', { spec: 0.4 }),
      cache: Partial<Record<CraftKind, Mesh>> = {};
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string): Mesh => {
      const m = MeshBuilder.CreateBox('k', { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      return tint(m, c);
    };
    const can = (l: number, d: number, x: number, y: number, z: number, c: string, ax = 'z'): Mesh => {
      const m = MeshBuilder.CreateCylinder('k', { height: l, diameter: d, tessellation: 14 }, scene);
      if (ax === 'z') m.rotation.x = Math.PI / 2;
      if (ax === 'x') m.rotation.z = Math.PI / 2;
      m.position.set(x, y, z);
      return tint(m, c);
    };
    const parts: Record<CraftKind, () => Mesh[]> = {
      iss: () => [
        can(50, 4.4, 0, 0, 0, '#dfe1e4'),
        can(12, 4.4, 0, -4, 12, '#d2d5d9', 'y'),
        can(22, 4.4, 0, 0, 22, '#e8e6e0', 'x'),
        box(108, 3, 3, 0, 4.5, 4, '#b9bec6'),
        ...[-49, -35, 35, 49].flatMap((x) => [
          box(11, 0.4, 34, x, 4.5, 23, '#24407a'),
          box(11, 0.4, 34, x, 4.5, -15, '#24407a'),
          box(0.6, 0.6, 72, x, 4.8, 4, '#c9a24a'),
        ]),
        box(8, 0.5, 20, -15, 4, -10, '#f2f2f2'),
        box(8, 0.5, 20, 15, 4, -10, '#f2f2f2'),
      ],
      tiangong: () => [
        can(17, 4.2, 0, 0, 0, '#e8e8e6'),
        can(36, 4.2, 0, 0, 9, '#dcdcda', 'x'),
        box(5, 0.3, 26, -22, 0, 9, '#2c4c86'),
        box(5, 0.3, 26, 22, 0, 9, '#2c4c86'),
        box(26, 0.3, 4, 0, 1, -7, '#2c4c86'),
      ],
      hubble: () => [
        can(13, 4.2, 0, 0, 0, '#cfd4da'),
        can(1, 4.4, 0, 0, 6.6, '#2a2d33'),
        box(2.6, 0.2, 12, -5, 0, 0, '#35528c'),
        box(2.6, 0.2, 12, 5, 0, 0, '#35528c'),
        can(10, 0.2, 0, 0, 0, '#8a8f96', 'x'),
      ],
      webb: () => [
        ...Array.from({ length: 19 }, (_, i) => i)
          .filter((i) => i)
          .map((i) => {
            const r = i < 7 ? 1.35 : i % 2 ? 2.7 : 2.34,
              a = (i < 7 ? i * 60 : (i - 7) * 30 + 30) * RAD;
            const m = MeshBuilder.CreateCylinder('k', { height: 0.15, diameter: 1.48, tessellation: 6 }, scene);
            m.rotation.x = Math.PI / 2;
            m.position.set(Math.cos(a) * r, Math.sin(a) * r + 3.4, 0);
            return tint(m, '#e9b63c');
          }),
        box(14, 0.12, 21, 0, 0, 0, '#c9a9c9'),
        box(14.4, 0.1, 21.4, 0, -0.5, 0, '#e8dfe8'),
        box(3, 1.4, 3, 0, -1.4, 0, '#8d929a'),
      ],
      sat: () => [
        box(2.4, 2.4, 3, 0, 0, 0, '#c9a24a'),
        box(9, 0.15, 2.2, -6, 0, 0, '#2b4a86'),
        box(9, 0.15, 2.2, 6, 0, 0, '#2b4a86'),
        can(0.4, 2.2, 0, 0, 1.8, '#eeeeee'),
      ],
      stage: () => [
        can(8, 2.7, 0, 0, 0, '#c9ccd1'),
        can(1.6, 1.5, 0, 0, -4.7, '#4b4e55'),
        can(0.6, 2.75, 0, 0, 2.6, '#3a4a78'),
      ],
      lander: () => [
        box(4.2, 1.6, 4.2, 0, 1.9, 0, '#c99a3a'),
        box(2.9, 2.4, 2.9, 0, 3.9, 0, '#b9bcc0'),
        ...[
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ].flatMap(([a, b]) => {
          const m = can(3.2, 0.16, a * 2.6, 1.3, b * 2.6, '#b8a468', 'y');
          m.rotation.set(-b * 0.5, 0, a * 0.5);
          return [m, can(0.15, 0.95, a * 3.3, 0.08, b * 3.3, '#b8a468', 'y')];
        }),
        can(2.6, 0.06, 7, 1.3, 2, '#dddddd', 'y'),
        box(1.5, 0.9, 0.03, 7.8, 2.1, 2, '#e9e4da'),
        box(1.5, 0.12, 0.04, 7.8, 2.3, 2, '#b8323a'),
        box(1.5, 0.12, 0.04, 7.8, 1.9, 2, '#b8323a'),
        box(0.6, 0.45, 0.04, 7.35, 2.3, 2.01, '#2c3f78'),
      ],
      rover: () => [
        box(2, 0.6, 2.7, 0, 1.1, 0, '#e4dfd4'),
        can(1.1, 0.14, 0.5, 1.9, 1.1, '#cfcac0', 'y'),
        box(0.6, 0.35, 0.35, 0.5, 2.5, 1.1, '#f1eee6'),
        box(0.7, 0.5, 0.9, 0, 1.4, -1.6, '#56514a'),
        ...[-1.2, 1.2].flatMap((x) => [-1.1, 0, 1.1].map((z) => can(0.35, 0.55, x, 0.28, z, '#2b2a29', 'x'))),
      ],
    };
    const make = (kind: CraftKind) => {
      cache[kind] ??= (() => {
        const m = Mesh.MergeMeshes(parts[kind](), true, true) as Mesh;
        m.convertToFlatShadedMesh();
        m.material = paint;
        m.isPickable = false;
        m.setEnabled(false);
        return m;
      })();
      const shape = cache[kind] as Mesh;
      const n = new TransformNode(kind, scene);
      n.rotationQuaternion = new Quaternion();
      const i = shape.createInstance('craft');
      i.parent = n;
      i.isPickable = false;
      n.setEnabled(false);
      return n;
    };
    this.earth = earth;
    this.list = CRAFT.map(
      (d): SpaceCraft => ({
        ...d,
        def: { type: 'craft' },
        craft: true,
        landable: false,
        pos: Vector3.Zero(),
        move: Vector3.Zero(),
        node: make(d.kind),
      }),
    );
    this.sats = new Satellites(scene);
    this.near = this.list.filter((c) => c.minor);
    this.sites = [];
    this.make = make;
    this.place();
  }
  /** A famous landing site on the ground. */
  site(name: string, kind: CraftKind, body: CelestialBody, dir: Vector3, facts: string) {
    this.sites.push({
      name,
      body,
      dir,
      facts,
      node: this.make(kind),
      get pos() {
        return body.pos.add(toWorld(body, dir).scale(body.ground(dir).r));
      },
    });
  }
  place() {
    const t = clock.t / 1000,
      E = this.earth,
      S = this.sats,
      T = S.list.length ? S.turn(clock.t) : null;
    for (const c of this.list) {
      const was = c.pos;
      if (c.kind === 'webb') {
        c.pos = E.pos.add(E.pos.normalizeToNew().scale(1.5e9));
        c.move = c.pos.subtract(was);
        continue;
      }
      const s = c.minor ? c.sat : S.by.get(c.id as number),
        v = s && T && Satellites.place(s, clock.t, T);
      if (v) c.pos = E.pos.add(toWorld(E, new Vector3(...v)));
      else if (c.minor) c.pos = E.pos;
      else {
        // Only the stations come here: they have a rough path.
        c.node_ ??= (CRAFT[this.list.indexOf(c)].node as number) * RAD;
        const a = 6371000 + (c.h as number),
          u = (c.ph as number) * RAD + ((Math.sqrt(GM / a ** 3) * t) % (2 * Math.PI)),
          N = c.node_,
          i = (c.inc as number) * RAD,
          cu = Math.cos(u),
          su = Math.sin(u);
        c.pos = E.pos.add(
          new Vector3(
            ...fromStars([
              Math.cos(N) * cu - Math.sin(N) * su * Math.cos(i),
              su * Math.sin(i),
              Math.sin(N) * cu + Math.cos(N) * su * Math.cos(i),
            ]),
          ).scale(a),
        );
      }
      c.move = c.from === (v ? s : null) ? c.pos.subtract(was) : Vector3.Zero();
      c.from = v ? s : null; // when it gets its real place, nobody is pulled along
    }
  }
  /** Finds the real satellites closest to you, and gives them a name and a shape. */
  close(focus: Vector3) {
    const S = this.sats,
      e = focus.subtract(this.earth.pos),
      r = e.length(),
      T = S.turn(clock.t),
      at = toLocal(this.earth, e),
      L: [distance: number, sat: Sat][] = [];
    if (r > 6.45e6 && r < 1e8)
      for (const s of S.list) {
        if (STATIONS[s.id] !== undefined) continue;
        const v = Satellites.place(s, clock.t, T);
        if (!v) continue;
        const d = Math.hypot(v[0] - at.x, v[1] - at.y, v[2] - at.z);
        if (d < 2.5e6) L.push([d, s]);
      }
    const l = L.sort((a, b) => a[0] - b[0])
        .slice(0, this.near.length)
        .map((q) => q[1]),
      free = this.near.filter((c) => !l.includes(c.sat as Sat));
    for (const c of free) c.sat = null;
    for (const s of l)
      if (!this.near.some((c) => c.sat === s)) {
        // There are never more satellites than free places.
        const c = free.pop() as SpaceCraft;
        c.sat = s;
        c.name = s.name;
        if (c.kind !== s.kind) {
          c.node.setEnabled(false);
          c.nodes ??= {};
          c.nodes[c.kind] = c.node;
          c.kind = s.kind;
          c.node = c.nodes[s.kind] ??= this.make(s.kind);
        }
      }
  }
  update(focus: Vector3, on: boolean, look: (forward: Vector3, up: Vector3) => Quaternion) {
    if (on && this.sats.list.length) {
      this.look_ = (this.look_ ?? 0) + 1;
      if (this.look_ % 30 === 0) this.close(focus);
    }
    for (const c of this.list) {
      const at = c.pos.subtract(focus),
        d = at.length(),
        show = on && World.craft && d < 60000 && (!c.minor || !!c.sat);
      c.node.setEnabled(show);
      if (!show) continue;
      const up = c.pos.subtract(this.earth.pos).normalize();
      c.node.position = at;
      c.node.rotationQuaternion = look(Vector3.Cross(up, new Vector3(0.1, 1, 0.05)), up);
    }
    for (const s of this.sites) {
      if (!on || Vector3.Distance(s.body.pos, focus) > s.body.R * 1.1) {
        s.node.setEnabled(false);
        continue;
      }
      const at = s.pos.subtract(focus),
        show = on && at.length() < 6000;
      s.node.setEnabled(show);
      if (show) {
        s.node.position = at;
        const n = s.body.ground(s.dir).n;
        s.node.rotationQuaternion = look(Vector3.Cross(n, new Vector3(0.2, 1, 0.1)), n);
      }
    }
  }
}
