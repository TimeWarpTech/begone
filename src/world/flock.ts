// Draws many pieces that share one material: the ground and the houses. The 3D library checks and sets everything again for each piece. Here it does so for the first one only, and the others get just their place and the command to draw.
// A piece takes part when it has a `box` (its smallest and largest x, y, z) or a radius `rad` around its middle, and is only moved, never turned or scaled. It stays a normal mesh for everything else, such as shadows.
import { type Effect, Matrix, Mesh, type Scene, VertexData } from '#core/babylon.ts';

/** The mesh a flock is drawn as. */
type Flock = Mesh & { list: Mesh[] };
/** Parts of the library that it does not name in its types. */
type Bindable = { _bind(effect: Effect): void };
const bindable = (g: object): g is Bindable => '_bind' in g;

export class Flocks {
  scene: Scene;
  all: Map<Mesh['material'], Flock>;
  place: Matrix;
  drawn: number;
  constructor(scene: Scene) {
    this.scene = scene;
    this.all = new Map();
    this.place = Matrix.Identity();
    this.drawn = 0;
  }
  begin() {
    for (const f of this.all.values()) f.list.length = 0;
    this.drawn = 0;
  }
  /** Takes a piece that is switched on, if any of it can be in the picture. The tiles of a far world lie in its own axes and are turned on the graphics card, so this test does not fit them; `_walk` has already left out what is not in view. */
  add(m: Mesh) {
    const P: Scene['frustumPlanes'] = this.scene.frustumPlanes,
      o = m.position,
      b = m.box,
      r = m.rad;
    if (!m.world?.wasTurned)
      for (let i = 0; i < 6; i++) {
        const p = P[i],
          n = p.normal;
        if (
          b
            ? n.x * (o.x + b[n.x > 0 ? 3 : 0]) +
                n.y * (o.y + b[n.y > 0 ? 4 : 1]) +
                n.z * (o.z + b[n.z > 0 ? 5 : 2]) +
                p.d <
              0
            : n.x * o.x + n.y * o.y + n.z * o.z + p.d < -(r as number)
        )
          return;
      }
    let f = this.all.get(m.material);
    if (!f) {
      f = this._make(m.material);
      this.all.set(m.material, f);
    }
    f.list.push(m);
  }
  /** Hands the flocks that have something to draw to the library, each as one mesh. */
  end(out: { data: Mesh[]; length: number }) {
    for (const f of this.all.values())
      if (f.list.length) {
        f.list.sort((a, b) => (a.near as number) - (b.near as number));
        f.near = f.list[0].near;
        this.drawn += f.list.length;
        out.data[out.length++] = f;
      }
  }
  _make(material: Mesh['material']) {
    const list: Mesh[] = [],
      f: Flock = Object.assign(new Mesh('flock', this.scene), { list }),
      d = new VertexData();
    d.positions = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    d.indices = [0, 1, 2];
    d.applyToMesh(f); // never drawn itself
    f.material = material;
    f.isPickable = false;
    f.alwaysSelectAsActiveMesh = f.doNotSyncBoundingInfo = true;
    f.flock = true;
    f.render = (_sub, alpha) => {
      this._draw(f.list, alpha);
      return f;
    };
    return f;
  }
  _draw(l: Mesh[], alpha: boolean) {
    const engine = this.scene.getEngine(),
      sub = l[0].subMeshes[0];
    l[0].render(sub, alpha);
    const effect = sub.effect;
    if (!effect?.isReady()) return;
    for (let i = 1; i < l.length; i++) {
      const m = l[i],
        o = m.position;
      this.place.setTranslationFromFloats(o.x, o.y, o.z);
      effect.setMatrix('world', this.place);
      if (m.geometry && bindable(m.geometry)) m.geometry._bind(effect);
      engine.drawElementsType(0, 0, m.count as number);
    }
  }
}
