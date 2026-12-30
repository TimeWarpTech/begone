// Draws many pieces that share one material: the ground and the houses. The 3D library checks and sets everything again for each piece. Here it does so for the first one only, and the others get just their place and the command to draw.
// A piece takes part when it has a `box` (its smallest and largest x, y, z) or a radius `rad` around its middle, and is only moved, never turned or scaled. It stays a normal mesh for everything else, such as shadows.
import { Matrix, Mesh, VertexData } from '../core/babylon.js';

export class Flocks {
  constructor(scene) { this.scene = scene; this.all = new Map(); this.place = Matrix.Identity(); this.drawn = 0; }
  begin() { for (const f of this.all.values()) f.list.length = 0; this.drawn = 0; }
  /** Takes a piece that is switched on, if any of it can be in the picture. The tiles of a far world lie in its own axes and are turned on the graphics card, so this test does not fit them; `_walk` has already left out what is not in view. */
  add(m) {
    const P = this.scene.frustumPlanes, o = m.position, b = m.box, r = m.rad;
    if (!m.world?.wasTurned) for (let i = 0; i < 6; i++) { const p = P[i], n = p.normal; if (b ? n.x * (o.x + b[n.x > 0 ? 3 : 0]) + n.y * (o.y + b[n.y > 0 ? 4 : 1]) + n.z * (o.z + b[n.z > 0 ? 5 : 2]) + p.d < 0 : n.x * o.x + n.y * o.y + n.z * o.z + p.d < -r) return; }
    let f = this.all.get(m.material); if (!f) this.all.set(m.material, f = this._make(m.material)); f.list.push(m);
  }
  /** Hands the flocks that have something to draw to the library, each as one mesh. */
  end(out) { for (const f of this.all.values()) if (f.list.length) { f.list.sort((a, b) => a.near - b.near); f.near = f.list[0].near; this.drawn += f.list.length; out.data[out.length++] = f; } }
  _make(material) {
    const f = new Mesh('flock', this.scene), d = new VertexData(); d.positions = [0, 0, 0, 0, 0, 0, 0, 0, 0]; d.indices = [0, 1, 2]; d.applyToMesh(f); // never drawn itself
    f.material = material; f.isPickable = false; f.alwaysSelectAsActiveMesh = f.doNotSyncBoundingInfo = true; f.flock = true; f.list = []; f.render = (sub, alpha) => { this._draw(f.list, alpha); return f; }; return f;
  }
  _draw(l, alpha) {
    const engine = this.scene.getEngine(), sub = l[0].subMeshes[0]; l[0].render(sub, alpha); const effect = sub.effect; if (!effect?.isReady()) return;
    for (let i = 1; i < l.length; i++) { const m = l[i], o = m.position; this.place.setTranslationFromFloats(o.x, o.y, o.z); effect.setMatrix('world', this.place); m.geometry._bind(effect); engine.drawElementsType(0, 0, m.count); }
  }
}
