// Street signs with the real street names, on the streets nearest to you.
import { DynamicTexture, MeshBuilder, Quaternion, TransformNode, Vector3, Color3 } from '@babylonjs/core';
import { mat } from './models.js';

const N = 12, look = (f, u) => { const z = f.normalizeToNew(), x = Vector3.Cross(u, z).normalize(); return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z); };
export class Signs {
  constructor(scene, earth, streets, city) {
    Object.assign(this, { earth, streets, city }); const pole = mat(scene, 'signpole', '#7d828a', { spec: 0.4 });
    this.pool = Array.from({ length: N }, () => { const root = new TransformNode('sign', scene), t = new DynamicTexture('signtex', { width: 512, height: 96 }, scene, true), m = mat(scene, 'sign', '#ffffff', { spec: 0.05 }); m.diffuseTexture = t; m.emissiveColor = new Color3(0.16, 0.16, 0.16); const p = MeshBuilder.CreateCylinder('signpole', { height: 2.9, diameter: 0.07 }, scene); p.material = pole; p.parent = root; p.position.y = 1.45; for (const s of [0, Math.PI]) { const q = MeshBuilder.CreatePlane('sign', { width: 1.9, height: 0.356 }, scene); q.material = m; q.parent = root; q.position.set(0, 2.75, s ? 0.045 : -0.045); q.rotation.y = s; q.isPickable = false; } root.setEnabled(false); return { root, t, at: null, name: '' }; });
  }
  _write(s, name) {
    if (s.name === name) return; s.name = name; const g = s.t.getContext(); g.fillStyle = '#0d4f8b'; g.fillRect(0, 0, 512, 96); g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.strokeRect(6, 6, 500, 84); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; let size = 50; do g.font = `800 ${size}px Nunito, sans-serif`; while (g.measureText(name).width > 474 && --size > 16); g.fillText(name, 256, 50); s.t.update();
  }
  update(d, focus, frame, on) {
    if (!on) { if (this.shown) { this.pool.forEach((s) => s.root.setEnabled(false)); this.shown = false; } return; } this.shown = true;
    if (frame % 20 === 0) {
      const want = this.streets.signs(d, 170).filter((q) => (q.ok ??= !this.city.inside(q.dir))).slice(0, N), keep = new Set(want), free = this.pool.filter((s) => !keep.has(s.at)); this.pool.forEach((s) => { if (keep.has(s.at)) keep.delete(s.at); });
      for (const s of free) { const q = keep.values().next().value; if (!q) { s.at = null; s.root.setEnabled(false); continue; } keep.delete(q); s.at = q; s.r = this.earth.ground(q.dir).r; this._write(s, q.name); s.root.rotationQuaternion = look(Vector3.Cross(q.along, q.dir), q.dir); s.root.setEnabled(true); }
    }
    for (const s of this.pool) if (s.at) s.root.position = this.earth.pos.add(s.at.dir.scale(s.r)).subtractInPlace(focus);
  }
}
