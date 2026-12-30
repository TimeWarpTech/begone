// Street signs with the real street names, on the streets nearest to you.
import { DynamicTexture, MeshBuilder, Quaternion, TransformNode, Vector3, Color3 } from '../core/babylon.js';
import { mat } from '../world/models.js';
import { Q } from '../core/quality.js';

const N = 12, look = (f, u) => { const z = f.normalizeToNew(), x = Vector3.Cross(u, z).normalize(); return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z); };
export class Signs {
  constructor(scene, earth, streets, city, ink = '#0d4f8b', big = 1) {
    Object.assign(this, { earth, streets, city, ink }); const pole = mat(scene, 'signpole', '#7d828a', { spec: 0.4 });
    this.pool = Array.from({ length: N }, () => { const root = new TransformNode('sign', scene), t = new DynamicTexture('signtex', { width: 512, height: 96 }, scene, true), m = mat(scene, 'sign', '#ffffff', { spec: 0.05 }); m.diffuseTexture = t; m.emissiveColor = new Color3(0.16, 0.16, 0.16); const p = MeshBuilder.CreateCylinder('signpole', { height: 2.9, diameter: 0.07 }, scene); p.material = pole; p.parent = root; p.position.y = 1.45; for (const s of [0, Math.PI]) { const q = MeshBuilder.CreatePlane('sign', { width: 1.9, height: 0.356 }, scene); q.material = m; q.parent = root; q.position.set(0, 2.75, s ? 0.045 : -0.045); q.rotation.y = s; q.isPickable = false; } root.scaling.setAll(big); root.setEnabled(false); return { root, t, at: null, name: '' }; });
  }
  _write(s, name) {
    if (s.name === name) return; s.name = name; const g = s.t.getContext(); g.fillStyle = this.ink; g.fillRect(0, 0, 512, 96); g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.strokeRect(6, 6, 500, 84); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 50px Nunito, sans-serif'; const wide = g.measureText(name).width; if (wide > 474) g.font = `800 ${Math.max(16, Math.floor(50 * 474 / wide))}px Nunito, sans-serif`; g.fillText(name, 256, 50); s.t.update();
  }
  update(d, focus, frame, on) {
    if (!on) { if (this.shown) { this.pool.forEach((s) => s.root.setEnabled(false)); this.shown = false; } return; } if (!this.shown) { this.shown = true; this.pool.forEach((s) => s.root.setEnabled(!!s.at)); }
    if (frame % 20 === 0 || this.more && frame % 4 === 0) { // at most two new signs at a time
      this.more = false; let n = 0;
      const want = this.streets.signs(d, 170).filter((q) => (q.ok ??= !this.city.inside(q.dir))).slice(0, N), keep = new Set(want), free = this.pool.filter((s) => !keep.has(s.at)); this.pool.forEach((s) => { if (keep.has(s.at)) keep.delete(s.at); });
      for (const s of free) { const q = keep.values().next().value; if (!q) { s.at = null; s.root.setEnabled(false); continue; } keep.delete(q); if (s.name !== q.name && n++ >= 2) { this.more = true; s.at = null; s.root.setEnabled(false); continue; } s.at = q; s.r = this.earth.ground(q.dir).r; this._write(s, q.name); s.root.rotationQuaternion = look(Vector3.Cross(q.along, q.dir), q.dir); s.root.setEnabled(true); }
    }
    for (const s of this.pool) if (s.at) s.root.position = this.earth.pos.add(s.at.dir.scale(s.r)).subtractInPlace(focus);
  }
}

const FOOD = '#b5371f', SHOP = '#7a2a86', CARE = '#0f7a5a', STAY = '#1c4f9c', CIVIC = '#3a4754', FUN = '#8a5a00', KIND = { restaurant: FOOD, cafe: '#7a4a21', bar: '#5a1f3a', beer: '#7a5200', fast_food: '#c9480f', ice_cream: '#c2417a', bakery: '#96611a', grocery: '#2f7a2a', alcohol_shop: '#5a1f3a', clothing_store: '#2b2b33', hairdresser: '#a03a6a', hospital: CARE, pharmacy: CARE, doctors: CARE, dentist: CARE, veterinary: CARE, lodging: STAY, bank: STAY, office: CIVIC, school: CIVIC, college: CIVIC, library: CIVIC, town_hall: CIVIC, police: '#123a7a', fire_station: '#a81c1c', place_of_worship: '#6a5a3a', art_gallery: FUN, museum: FUN, theatre: FUN, cinema: FUN, music: FUN, fuel: '#0f6a3a' };
/** The real names of shops, cafes, schools and hotels, on the walls nearest to you. */
export class ShopSigns {
  constructor(scene, earth, city) { Object.assign(this, { scene, earth, city, pool: [], shown: false }); }
  _new() { const t = new DynamicTexture('shoptex', { width: 384, height: 72 }, this.scene, true), m = mat(this.scene, 'shop', '#ffffff', { spec: 0.05 }); m.diffuseTexture = t; m.emissiveColor = new Color3(0.3, 0.3, 0.3); const q = MeshBuilder.CreatePlane('shop', { width: 1, height: 1 }, this.scene); q.material = m; q.isPickable = false; q.setEnabled(false); const s = { q, t, at: null }; this.pool.push(s); return s; }
  _write(s, p) { const g = s.t.getContext(), W = 384; g.fillStyle = KIND[p.kind] ?? SHOP; g.fillRect(0, 0, W, 72); g.fillStyle = '#ffffff'; g.fillRect(0, 66, W, 6); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 44px Nunito, sans-serif'; const wide = g.measureText(p.name).width; if (wide > W - 24) g.font = `800 ${Math.max(17, Math.floor(44 * (W - 24) / wide))}px Nunito, sans-serif`; g.fillText(p.name, W / 2, 35, W - 16); s.t.update(); }
  update(d, r, focus, frame, on) {
    if (!on) { if (this.shown) { this.pool.forEach((s) => s.q.setEnabled(false)); this.shown = false; } return; }
    if (!this.shown) { this.shown = true; this.pool.forEach((s) => s.q.setEnabled(!!s.at)); }
    if (frame % 12 === 0 || this.more && frame % 2 === 0) { // one new sign at a time
      this.more = false;
      const eye = d.scale(r), list = []; for (const t of this.city.tiles.values()) for (const p of t.shops ?? []) { if (Vector3.Dot(p.d, d) < 0.99999999985) continue; const v = eye.subtract(p.d.scale(p.r)), e = v.length(); if (e < 105 && Vector3.Dot(v, p.n) > 0) list.push([e, p]); }
      list.sort((a, b) => a[0] - b[0]); const want = new Set(list.slice(0, Q.shops).map((q) => q[1])), free = []; for (const s of this.pool) { if (want.has(s.at)) want.delete(s.at); else { s.at = null; s.q.setEnabled(false); free.push(s); } }
      let k = 0; for (const p of want) { if (k++) { this.more = true; break; } const s = free.pop() ?? this._new(); s.at = p; this._write(s, p); s.q.scaling.set(p.w, p.w * 0.1875, 1); s.q.rotationQuaternion = look(p.n.scale(-1), p.d); s.q.setEnabled(true); }
    }
    for (const s of this.pool) if (s.at) s.q.position = this.earth.pos.add(s.at.d.scale(s.at.r)).addInPlace(s.at.n.scale(0.14)).subtractInPlace(focus);
  }
}
