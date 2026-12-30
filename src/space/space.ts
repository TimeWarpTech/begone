import { bent } from '#atmosphere/skytables.ts';
import {
  type Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  ReflectionProbe,
  RenderTargetTexture,
  type Scene,
  type ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  VertexData,
} from '#core/babylon.ts';
import { clock } from '#core/clock.ts';
import { Q, World } from '#core/quality.ts';
import type { Air, CelestialBody, Ground } from '#types/body.ts';
import type { ShadedMesh } from '#underwater/types.ts';
import { starRGB } from '#world/shade.ts';
import { giantMaterial, setAir, shader, tex } from '#world/shaders.ts';
import { rateOf } from '#world/spin.ts';
import { basisOf, toWorld, turned } from '#world/turned.ts';
import { quads, starTint } from './points.ts';
import { stormsAt } from './storms.ts';
import { archesAt, cycleAt, flareAt, placeOf, spotsAt } from './sun.ts';
import type { AirView, DrawContext, EyeView, GiantDef, PlacedDef, StarDef, SunPatch } from './types.ts';

const none = { T: 0, P: 0, rho: 0 };
class Body<Def extends PlacedDef = PlacedDef> implements CelestialBody {
  declare scene: Scene;
  declare def: Def;
  declare name: string;
  declare R: number;
  declare gravity: number;
  declare landable: boolean;
  declare facts: string;
  declare pos: Vector3;
  declare sun: Vector3;
  declare meshes: Mesh[];
  /** How far below `R` a fall ends. */
  declare depth: number;
  declare active?: boolean;
  declare still?: boolean;
  declare turns?: number;
  /** The direction to the sun in the body's own axes, set by `turned`. */
  declare light: Vector3;

  constructor(scene: Scene, def: Def) {
    Object.assign(this, {
      scene,
      def,
      name: def.name,
      R: def.R,
      gravity: def.gravity,
      landable: false,
      facts: def.facts,
    });
    this.pos = new Vector3(...def.pos);
    this.sun = this.pos.lengthSquared() ? this.pos.scale(-1).normalize() : new Vector3(0, 1, 0);
    this.meshes = [];
  }
  air(h: number): Air {
    return this.def.air ? this.def.air(h) : none;
  }
  ground(dir: Vector3): Ground {
    return { r: this.R - this.depth, n: dir, liquid: false };
  }
  setActive(on: boolean) {
    this.active = on;
    this.meshes.forEach((m) => {
      m.setEnabled(on);
    });
  }
  proxy(radius: number) {
    const m = MeshBuilder.CreateSphere(this.name, { diameter: 2, segments: 24 }, this.scene);
    m.scaling.setAll(radius);
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true;
    this.meshes.push(m);
    return m;
  }
  /** Draw only the far side of a proxy sphere, so it works from inside and is never blended twice. */
  inner(m: ShadedMesh) {
    m.material.backFaceCulling = true;
    m.material.cullBackFaces = false;
  }
}

export class Giant extends Body<GiantDef> {
  declare wide: number;
  declare flat: number;
  declare GM: number;
  declare J2: number;
  declare mesh: ShadedMesh;
  declare ringMesh?: ShadedMesh;
  /** The way the ring faces: in its own axes, and in the game's. */
  declare ringUp: Vector3;
  declare ringN: Vector3;
  declare drawn?: ShaderMaterial[];
  /** Kept between frames, for the shader. */
  declare stormy?: [Vector3, Vector3, Vector3, Vector4, Vector2];
  declare pale?: [Vector4, Vector4];

  constructor(scene: Scene, def: GiantDef, ringTex: Texture) {
    super(scene, def);
    this.depth = 1.5e6;
    const [wide, tall, GM, J2] = def.shape ?? [def.R, def.R, def.gravity * def.R ** 2, 0];
    Object.assign(this, { wide, flat: wide / tall, GM, J2 });
    this.mesh = this.proxy((wide + def.atmo.top * 1000) * 1.03) as ShadedMesh;
    this.mesh.scaling.y /= this.flat;
    this.mesh.material = giantMaterial(scene, def);
    this.mesh.alphaIndex = 1;
    this.inner(this.mesh);
    const tilt = def.pole ? 0 : ((def.ring?.tilt ?? 0) * Math.PI) / 180; // a real ring lies above the equator
    this.ringN = this.ringUp = new Vector3(0, Math.cos(tilt), Math.sin(tilt));
    this.mesh.material.setVector3('uRingN', this.ringN);
    if (def.ring) {
      const r = new Mesh('ring', scene) as ShadedMesh,
        vd = new VertexData(),
        p: number[] = [],
        idx: number[] = [],
        N = 256;
      for (let i = 0; i <= N; i++)
        for (const q of [def.ring.inner * 0.999, def.ring.outer * 1.001])
          p.push(Math.cos((i / N) * 2 * Math.PI) * q, 0, Math.sin((i / N) * 2 * Math.PI) * q);
      for (let i = 0; i < N; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
      vd.positions = p;
      vd.indices = idx;
      vd.applyToMesh(r);
      r.rotationQuaternion = Quaternion.RotationAxis(Vector3.Right(), tilt);
      r.isPickable = false;
      r.alwaysSelectAsActiveMesh = true;
      r.alphaIndex = 3;
      this.ringMesh = r;
      this.meshes.push(r);
      const m = shader(scene, 'ring', ['uTurn', 'uCenter', 'uSun', 'uN', 'uStar', 'uRing', 'uRad'], ['uRingTex'], {
        blend: 'mix',
      });
      r.material = m;
      m.setTexture('uRingTex', ringTex);
      m.setVector3('uSun', this.sun);
      m.setVector3('uN', this.ringN);
      m.setVector2('uRing', new Vector2(def.ring.inner / 1000, def.ring.outer / 1000));
      m.setFloat('uRad', wide / 1000);
      m.setVector3('uStar', new Vector3(...starRGB));
    }
  }
  /** Sine of the latitude of a direction. */
  _lat(d: Vector3) {
    const q = basisOf(this);
    return q ? Vector3.Dot(d, q[1]) : d.y;
  }
  /** Distance from the centre to the 1-bar level: more at the equator than at the poles. */
  radius(d: Vector3) {
    const y = this._lat(d);
    return this.wide / Math.sqrt(1 + (this.flat ** 2 - 1) * y * y);
  }
  ground(d: Vector3) {
    return { r: this.radius(d) - this.depth, n: d, liquid: false };
  }
  /** Gravity towards the centre. The bulge pulls a little more above the equator. */
  pull(d: Vector3, r: number) {
    const y = this._lat(d);
    return (this.GM / (r * r)) * (1 - 1.5 * this.J2 * (this.wide / r) ** 2 * (3 * y * y - 1));
  }
  /** The small sideways part of it, towards the equator. */
  pullAside(d: Vector3, r: number) {
    const q = basisOf(this),
      y = this._lat(d),
      pole = q ? q[1] : Vector3.Up();
    return pole.subtract(d.scale(y)).scale(((-3 * this.GM) / (r * r)) * this.J2 * (this.wide / r) ** 2 * y);
  }
  /** What you weigh in its air: gravity less the swing of the fast spin. */
  felt(d: Vector3, r: number) {
    this.turns ??= rateOf(this.def);
    const y = this._lat(d),
      w = this.turns;
    return this.pull(d, r) - (this.def.shape ? w * w * r * (1 - y * y) : 0);
  }
  /** Distance above the ring plane, or null when not over the rings. */
  ringGap(pos: Vector3) {
    if (!this.def.ring) return null;
    const d = pos.subtract(this.pos),
      h = Vector3.Dot(d, this.ringN),
      r = Math.sqrt(Math.max(0, d.lengthSquared() - h * h));
    return r > this.def.ring.inner && r < this.def.ring.outer ? h : null;
  }
  update(ctx: DrawContext) {
    this.drawn ??= this.ringMesh ? [this.mesh.material, this.ringMesh.material] : [this.mesh.material];
    ctx = turned(this, ctx, this.drawn);
    const cam = ctx.cam.subtract(this.pos),
      r = cam.length(),
      at = this.pos.subtract(ctx.focus);
    this.ringN = toWorld(this, this.ringUp);
    // The shader sees space stretched along the axis, so that the flat planet is a ball again. Straight light stays straight, so everything keeps fitting.
    const round = (v: Vector3) => new Vector3(v.x, v.y * this.flat, v.z),
      c = round(cam),
      l = c.length(),
      m = this.mesh.material,
      sun = round(this.light).normalize();
    this.mesh.setEnabled(this.R / r > 0.0006);
    this.mesh.position = at;
    setAir(m, this, c.scale(1 / l), l - this.wide);
    m.setVector3('uSun', sun);
    m.setVector3('uSunT', this.light);
    {
      this.stormy ??= [new Vector3(), new Vector3(), new Vector3(), new Vector4(), new Vector2()];
      const S = stormsAt(this.name, clock.t, clock.days, World.whiteSpot === 1),
        w = S.white,
        U = this.stormy;
      U[0].set(...S.slow);
      U[1].set(...S.quick);
      U[2].set(S.pole, S.whirl, S.bolts);
      U[3].set(...S.spot);
      U[4].set(S.mode, S.spin);
      m.setVector3('uPhA', U[0]);
      m.setVector3('uPhB', U[1]);
      m.setVector3('uPole', U[2]);
      m.setVector4('uSpot', U[3]);
      m.setVector2('uSpotK', U[4]);
      this.pale ??= [new Vector4(), new Vector4()];
      const A = this.pale,
        q = Math.PI / 180;
      if (w) {
        A[0].set(w.lon * q, w.lat * q, w.head, w.tail);
        A[1].set(w.reach * q * 1.001, w.vortex * q, 0, 0);
      } else A[0].set(0, 0, 0, 0);
      m.setVector4('uWhite', A[0]);
      m.setVector4('uWhiteT', A[1]);
    }
    if (this.ringMesh) {
      this.ringMesh.material.setVector3('uSun', sun);
      this.ringMesh.setEnabled(this.R / r > 0.0006 && r - this.R > 20000);
      this.ringMesh.position = at;
      this.ringMesh.material.setVector3('uCenter', at);
    }
  }
}

// Solar interior: fraction of the radius, temperature (K), pressure (Pa).
const INSIDE: [at: number, T: number, P: number][] = [
  [0, 1.57e7, 2.5e16],
  [0.25, 8e6, 6e15],
  [0.5, 3.9e6, 2e14],
  [0.71, 2.2e6, 6e12],
  [0.9, 6e5, 7e10],
  [0.99, 5e4, 1e8],
  [1, 5772, 1e4],
];
export class Star extends Body<StarDef> {
  declare mesh: ShadedMesh;
  declare glare: ShadedMesh;
  /** Its own colour; home has none. */
  declare colour?: Vector3;
  declare fade?: number;
  declare spots?: SunPatch[];
  declare spotsOn: number;
  declare arches: SunPatch[];
  /** How busy the cycle is. */
  declare busy: number;

  /** Makes it another star. */
  become(def: StarDef) {
    Object.assign(this, { def, name: def.name, R: def.R, gravity: def.gravity, facts: def.facts, depth: def.R * 0.2 });
    this.mesh.scaling.setAll(def.R * 8.2);
    this.colour = new Vector3(...def.tint);
  }
  air(h: number) {
    const f = 1 + h / this.R;
    if (f >= 1) return none;
    let i = 0;
    while (i < INSIDE.length - 2 && f > INSIDE[i + 1][0]) i++;
    const a = INSIDE[i],
      b = INSIDE[i + 1],
      t = Math.max(0, (f - a[0]) / (b[0] - a[0])),
      mix = (k: 1 | 2) => Math.exp(Math.log(a[k]) + (Math.log(b[k]) - Math.log(a[k])) * t);
    return { T: mix(1), P: mix(2), rho: 0 };
  }
  layer(h: number) {
    const f = 1 + h / this.R;
    return f > 1
      ? 'corona'
      : f > 0.99
        ? 'surface'
        : f > 0.71
          ? 'convection zone'
          : f > 0.25
            ? 'radiation zone'
            : 'core';
  }
  constructor(scene: Scene, def: StarDef) {
    super(scene, def);
    this.depth = def.R * 0.2;
    this.mesh = this.proxy(def.R * 8.2) as ShadedMesh;
    this.mesh.material = shader(
      scene,
      'sun',
      [
        'uRel',
        'uDist',
        'uTint',
        'uUp',
        'uRef',
        'uHR',
        'uAx',
        'uAy',
        'uAz',
        'uSpots',
        'uAlong',
        'uArch',
        'uArchA',
        'uView',
        'uPx',
      ],
      [],
      { blend: 'pre' },
    );
    this.mesh.alphaIndex = 0.5;
    this.inner(this.mesh); // after the stars, which it hides
    this.glare = MeshBuilder.CreatePlane('glare', { size: 1 }, scene) as ShadedMesh;
    this.glare.material = shader(scene, 'glare', ['uAmt', 'uTint'], [], { blend: 'add' });
    this.glare.alphaIndex = 0;
    this.glare.alwaysSelectAsActiveMesh = true;
    this.meshes.push(this.glare);
  }
  update(ctx: DrawContext) {
    const cam = ctx.cam.subtract(this.pos),
      r = cam.length(),
      at = this.pos.subtract(ctx.focus);
    const k = Math.min(1, 2e13 / r);
    if (k < 1) at.copyFrom(ctx.cam.subtract(ctx.focus).subtractInPlace(cam.scale(k))); // far out it is drawn closer and smaller, which looks the same
    this.mesh.position = at;
    this.mesh.scaling.setAll(this.R * 8.2 * k);
    // Seen through air near the horizon the disc is bent: flattened, and still up a little after it has set.
    const air = ctx.sky,
      m = this.mesh.material,
      b = air?.def.bend;
    m.setVector4('uRef', b ? new Vector4(b.N, b.F, air.h, air.def.R / 1000) : new Vector4(0, 1, 0, 1));
    if (b) {
      m.setVector3('uUp', air.up);
      m.setFloat('uHR', air.def.atmo.HR);
    }
    this.mesh.material.setVector3('uRel', cam.scale(1 / this.R));
    this.mesh.material.setFloat('uDist', (r / 1000) * k);
    this.mesh.setEnabled(!!this.active && this.R / r > 1e-6);
    if (r < this.R * 41) this._weather(m);
    const tint = this.colour ?? ctx.tint ?? Vector3.OneReadOnly,
      white = Math.min(1, ((ctx.eye ?? 1) - 1) / 5); // in a total eclipse the crown of the Sun is white
    this.mesh.material.setVector3(
      'uTint',
      tint.scale((ctx.eye ?? 1) * (air?.boost ?? 1)).multiplyByFloats(1, 1 + white * 0.3, 1 + white * 0.9),
    );
    this.glare.material.setVector3('uTint', tint);
    this.glare.position = b ? lifted(at, ctx.cam.subtract(ctx.focus), air as AirView) : at;
    this.glare.scaling.setAll(r * k * 0.9);
    this.glare.rotationQuaternion = ctx.q;
    this.glare.setEnabled(!!this.active && r > this.R && this.fade !== 0);
    this.glare.material.setFloat(
      'uAmt',
      (0.05 + 0.95 * (ctx.free ?? 1)) *
        (this.fade ?? 1) *
        Math.min(1.6, 0.35 + 0.65 * ((1.5e11 * Math.sqrt(this.def.lum ?? 1)) / r) ** 0.35) *
        Math.min(1, Math.max(0.04, (r / this.R - 8) / 32)),
    );
  }
  /** Spots, arches and flares as they stand now, in the game's axes. */
  _weather(m: ShaderMaterial) {
    const at = performance.now() / 1000,
      d = clock.days,
      q = basisOf(this),
      vec = (v: [number, number, number]) => toWorld(this, new Vector3(...v));
    if (!this.spots || Math.abs(d - this.spotsOn) > 0.02) {
      this.spotsOn = d;
      this.spots = spotsAt(d);
      this.arches = archesAt(d);
      this.busy = cycleAt(d).active;
    }
    const fill = (list: SunPatch[], n: number, flare?: { at: number; k: number }) => {
      const A: number[] = [],
        B: number[] = [];
      for (let i = 0; i < n; i++) {
        const s = list[i];
        if (!s) {
          A.push(0, 1, 0, 0);
          B.push(1, 0, 0, 0);
          continue;
        }
        const p = placeOf(s),
          v = vec(p.n),
          a = vec(p.a);
        A.push(v.x, v.y, v.z, s.size);
        B.push(a.x, a.y, a.z, flare?.at === i ? flare.k : 0);
      }
      return [A, B];
    };
    const [S, L] = fill(this.spots, 8, flareAt(at, this.busy, this.spots.length)),
      [P, T] = fill(this.arches, 4);
    m.setArray4('uSpots', S);
    m.setArray4('uAlong', L);
    m.setArray4('uArch', P);
    m.setArray4('uArchA', T);
    m.setVector3('uAx', q ? q[0] : Vector3.Right());
    m.setVector3('uAy', q ? q[1] : Vector3.Up());
    m.setVector3('uAz', q ? q[2] : new Vector3(0, 0, 1));
    m.setVector2('uView', new Vector2(World.sunView, this.colour ? 0 : 1));
    const cam = this.scene.activeCamera;
    m.setFloat(
      'uPx',
      cam ? (2 * Math.tan(cam.fov / 2)) / Math.max(1, this.scene.getEngine().getRenderHeight()) : 0.0012,
    );
  }
}

// Where something at `at` is seen through the air, from the eye.
function lifted(at: Vector3, eye: Vector3, { def, up, h }: AirView) {
  const v = at.subtract(eye),
    l = v.length(),
    mu = Vector3.Dot(v, up) / l;
  return v
    .addInPlace(up.scale((bent(def, h, mu) - mu) * l))
    .normalize()
    .scaleInPlace(l)
    .addInPlace(eye);
}

const EDGE = 45;
export class Hole extends Body {
  declare mesh: ShadedMesh;
  /** Makes it another black hole. */
  declare become: (def: PlacedDef) => void;

  constructor(scene: Scene, def: PlacedDef, sky: DeepSky) {
    super(scene, def);
    this.depth = def.R;
    this.mesh = this.proxy(def.R * EDGE * 1.02) as ShadedMesh;
    this.become = (d: PlacedDef) =>
      Object.assign(this, { def: d, name: d.name, R: d.R, gravity: d.gravity, facts: d.facts, depth: d.R });
    this.mesh.alphaIndex = 0;
    const m = shader(scene, 'hole', ['uRel', 'uDist', 'uEdge', 'uStars'], ['uSky']);
    this.mesh.material = m;
    m.setFloat('uEdge', EDGE);
    m.setTexture('uSky', sky.cube);
    this.inner(this.mesh);
  }
  update(ctx: DrawContext) {
    const cam = ctx.cam.subtract(this.pos),
      r = cam.length();
    const k = Math.min(1, 2e13 / (r + this.R * EDGE));
    this.mesh.setEnabled(this.R / r > 0.0004); // the largest ones are drawn closer and smaller, which looks the same
    this.mesh.scaling.setAll(this.R * EDGE * 1.02 * k);
    this.mesh.position = ctx.cam.subtract(ctx.focus).subtractInPlace(cam.scale(k));
    this.mesh.material.setVector3('uRel', cam.scale(1 / this.R));
    this.mesh.material.setFloat('uDist', (r / 1000) * k);
    this.mesh.material.setMatrix('uStars', ctx.stars);
  }
}

/** The star field and galaxies, painted once into a cube map that the black hole can bend. */
export class DeepSky {
  declare scene: Scene;
  declare bake: ShaderMaterial;
  declare src: Mesh;
  declare probe: ReflectionProbe;
  declare cube: RenderTargetTexture;
  declare mesh: ShadedMesh;
  declare stars?: ShadedMesh;
  declare mode: number;
  /** Painted around the origin. */
  declare fixed: boolean;
  declare again: () => void;
  /** Frames of painting left. */
  declare wait: number;
  declare asked?: boolean;

  constructor(scene: Scene) {
    const src = MeshBuilder.CreateBox('skySource', { size: 20 }, scene);
    const bake = shader(scene, 'skybake', ['uBand', 'uHere', 'uFrom'], ['uMap']);
    this.bake = src.material = bake;
    bake.setTexture('uMap', tex(scene));
    bake.setFloat('uHere', 0);
    this.scene = scene;
    bake.disableDepthWrite = true;
    src.alwaysSelectAsActiveMesh = true;
    this.src = src;
    this.probe = new ReflectionProbe('sky', Q.sky, scene, false, true);
    this.probe.renderList?.push(src);
    this.probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    this.cube = this.probe.cubeTexture;
    scene.customRenderTargets.push(this.cube);
    this.mesh = MeshBuilder.CreateBox('sky', { size: 100 }, scene) as ShadedMesh;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    const m = shader(scene, 'deepsky', ['uDim', 'uStars'], ['uSky']);
    this.mesh.material = m;
    m.disableDepthWrite = true;
    m.setTexture('uSky', this.cube);
    this.set(0);
    fetch('/tex/stars.bin')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then((b) => this._stars(scene, b))
      .catch((e) => console.warn('Stars', e));
  }
  /** The 8,920 stars the eye can see, each at its real place, brightness and colour. 8 bytes per star: direction, magnitude, colour index. */
  _stars(scene: Scene, b: ArrayBuffer) {
    const v = new DataView(b),
      n = b.byteLength / 8,
      pos = new Float32Array(n * 12),
      { uv, idx } = quads(n),
      col = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) {
      const o = i * 8,
        m = v.getUint8(o + 6) / 28 - 2,
        ci = v.getUint8(o + 7) / 90 - 0.5,
        c = starTint(ci);
      for (let q = 0; q < 4; q++) {
        const p = i * 4 + q;
        for (let a = 0; a < 3; a++) {
          pos[p * 3 + a] = v.getInt16(o + a * 2, true) / 32767;
          col[p * 4 + a] = c[a];
        }
        col[p * 4 + 3] = m;
      }
    }
    const s = new Mesh('stars', scene) as ShadedMesh,
      d = new VertexData();
    this.stars = s;
    d.positions = pos;
    d.uvs = uv;
    d.colors = col;
    d.indices = idx;
    d.applyToMesh(s);
    s.alwaysSelectAsActiveMesh = true;
    s.isPickable = false;
    s.hasVertexAlpha = false;
    s.alphaIndex = 0;
    s.material = shader(scene, 'stars0', ['uTurn', 'uUp', 'uLimit', 'uAir', 'uPx', 'uDim'], [], {
      blend: 'add',
      attributes: ['position', 'uv', 'color'],
    });
    s.setEnabled(false);
  }
  /** `mode` 0: the sky of home, with its stars. 1: far from home, `Cosmos` draws the stars there. `list`: more to paint, for a black hole to bend. */
  set(mode: number, list: Mesh[] = [], band = 1) {
    this.mode = mode;
    this.fixed = !list.length;
    this.again = () => this.set(mode, list, band);
    this.bake.setFloat('uBand', band);
    this.probe.renderList = [this.src, ...list];
    this.wait = 6;
    this.src.setEnabled(true);
  }
  /** Fetches the picture of the Milky Way the first time it can be seen, and paints the sky again with it. */
  _picture() {
    if (this.asked) return;
    this.asked = true;
    const t = new Texture(
      '/tex/milkyway.jpg',
      this.scene,
      true,
      true,
      Texture.BILINEAR_SAMPLINGMODE,
      () => {
        t.wrapV = Texture.CLAMP_ADDRESSMODE;
        this.bake.setTexture('uMap', t);
        this.bake.setFloat('uHere', 1);
        this.again();
      },
      () => {
        t.dispose();
        setTimeout(() => {
          this.asked = false;
        }, 20000);
      },
    );
  }
  /** `dim`: how much of the Milky Way shows. `s`: what the eye sees of the stars: { limit, air, up, px, dim }. */
  update(camPos: Vector3, dim: number, stars: Matrix, s?: EyeView) {
    if (dim > 0.002) this._picture();
    this.mesh.material.setMatrix('uStars', stars);
    this.mesh.setEnabled(dim > 0.002 || this.wait > 0);
    const S = this.stars,
      on = !!s && !this.mode && s.limit > -1.6 && s.dim > 0.01;
    if (S) {
      S.setEnabled(on);
      if (on) {
        const m = S.material;
        S.position.copyFrom(camPos);
        m.setMatrix('uTurn', stars.transpose());
        m.setVector3('uUp', s.up);
        m.setFloat('uLimit', s.limit);
        m.setFloat('uAir', s.air);
        m.setFloat('uPx', s.px);
        m.setFloat('uDim', s.dim);
      }
    }
    if (this.wait > 0) {
      const at = this.fixed ? Vector3.Zero() : camPos.clone();
      this.src.position.copyFrom(at);
      this.probe.position = at;
      this.bake.setVector3('uFrom', at);
    } // around the origin, where numbers are exact
    // Paint once, but only after the shader has finished compiling.
    if (this.wait > 0 && this.bake.isReady(this.src)) {
      if (--this.wait === 3) this.probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      if (!this.wait) this.src.setEnabled(false);
    }
    this.mesh.position = camPos;
    this.mesh.material.setFloat('uDim', dim);
  }
}
