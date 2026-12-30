import { Vector3, MeshBuilder, Quaternion } from '../core/babylon.js';
import { shader } from '../world/shaders.js';
import { mat } from '../world/models.js';
import { fromStars } from '../core/clock.js';

const dot = Vector3.Dot, rnd = (a, b) => a + Math.random() * (b - a);
const side = (up) => { const v = new Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)), t = v.subtract(up.scale(dot(v, up))); return t.lengthSquared() < 1e-6 ? side(up) : t.normalize(); };
const aimQ = (f) => { const z = f.normalizeToNew(), x = Vector3.Cross(Math.abs(z.y) < 0.9 ? Vector3.Up() : Vector3.Right(), z).normalize(); return Quaternion.RotationQuaternionFromAxis(x, Vector3.Cross(z, x), z); };

// Yearly showers (International Meteor Organization): day of the year, how many days they last, shooting stars per hour at their best under a dark sky with their point right above you,
// the point among the stars they all come from (right ascension, declination) and their speed in km/s.
const SHOWERS = [[2.6, 0.6, 110, 230, 49, 41], [111.5, 1.5, 18, 271, 34, 49], [125, 4, 50, 338, -1, 66], [210, 6, 25, 340, -16, 41], [223.5, 2.5, 100, 48, 58, 59], [293.5, 5, 20, 95, 16, 66], [320.5, 2, 12, 152, 22, 71], [346.8, 1.6, 150, 112, 33, 35], [355.5, 1, 10, 217, 76, 33]];
const RAD = Math.PI / 180, FAINT = 2.2; // for each magnitude fainter there are this many times more
/**
 * Random meteors, at realistic speeds.
 * burn: shooting star that dies high up. fall: reaches the ground. rock: tumbles past the ship in space. dive: comet falling into a star.
 */
export class Meteors {
  constructor(scene, on) {
    this.on = on; this.wait = 6; this.items = []; this.blasts = [];
    this.free = Array.from({ length: 7 }, () => {
      const rock = MeshBuilder.CreateIcoSphere('meteor', { radius: 1, subdivisions: 2 }, scene), p = rock.getVerticesData('position');
      for (let i = 0; i < p.length; i += 3) { const k = 0.82 + 0.3 * Math.abs(Math.sin(p[i] * 5.1 + p[i + 1] * 3.7) * Math.cos(p[i + 2] * 4.3)); p[i] *= k; p[i + 1] *= k * 0.8; p[i + 2] *= k * 1.15; }
      rock.updateVerticesData('position', p); rock.material = mat(scene, 'meteor', '#6a5c50', { spec: 0.05 }); rock.rotationQuaternion = new Quaternion();
      const trail = MeshBuilder.CreateSphere('trail', { diameter: 1, segments: 16 }, scene); trail.material = shader(scene, 'plasma', ['uAmt'], [], { blend: 'add' }); trail.material.backFaceCulling = true;
      const glow = MeshBuilder.CreatePlane('meteorGlow', { size: 1 }, scene); glow.material = shader(scene, 'glare', ['uAmt'], [], { blend: 'add' });
      for (const m of [rock, trail, glow]) { m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.setEnabled(false); } return { rock, trail, glow };
    });
    this.freeBlast = Array.from({ length: 3 }, () => { const m = MeshBuilder.CreateSphere('blast', { diameter: 2, segments: 20 }, scene); m.material = shader(scene, 'blast', ['uAge'], [], { blend: 'add' }); m.material.backFaceCulling = true; m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.setEnabled(false); return m; });
  }

  spawn(kind, s) {
    const g = this.free.pop(); if (!g) return null;
    const { body, focus, up, vel } = s, m = { kind, g, t: 0, body, glow: 0, spin: side(up), hit: false };
    if (kind === 'burn' && s.from) { // a real one: it glows between about 115 and 80 km, for less than a second
      const v = s.from.speed, w = s.from.way, high = 85 + v * 0.45, low = Math.max(76, high - rnd(10, 24)), a = Math.sqrt(Math.random()) * 190e3, d = focus.subtract(body.pos).add(side(up).scale(a)).normalize(), steep = Math.max(0.12, dot(w, d));
      m.real = true; m.mag = s.from.mag; m.speed = v * 1000; m.vel = w.scale(-m.speed); m.life = Math.min(2.5, (high - low) / v / steep); m.end = body.pos.add(d.scale(body.R + low * 1000)); m.pos = m.end.subtract(m.vel.scale(m.life)); m.size = 0.01;
    } else if (kind === 'burn' || kind === 'fall') {
      const near = kind === 'fall' ? rnd(250, 2600) : rnd(15000, 90000), d = focus.subtract(body.pos).add(side(up).scale(near)).normalize(), slant = d.scale(1).add(side(d).scale(rnd(0.4, 1.3))).normalize();
      m.end = body.pos.add(d.scale(kind === 'fall' ? body.ground(d).r : body.R + rnd(38000, 60000))); m.speed = rnd(12000, 21000); m.vel = slant.scale(-m.speed);
      m.life = kind === 'fall' ? 4.2 : rnd(1.1, 2.4); m.pos = m.end.subtract(m.vel.scale(m.life)); m.size = kind === 'fall' ? rnd(2, 5) : 0.4;
    } else if (kind === 'rock') {
      // Aim ahead of the ship so that it crosses the path, sometimes on a collision course.
      const f = s.forward, miss = side(f).scale(rnd(0, 160)), T = rnd(5, 9), at = focus.add(vel.scale(T)).add(miss); m.vel = side(f).scale(rnd(60, 260)).add(f.scale(-rnd(30, 220))); m.pos = at.subtract(m.vel.scale(T)); m.size = rnd(5, 38); m.life = 40;
    } else {
      const d = up.scale(0.45).add(side(up)).normalize(); m.end = body.pos.add(d.scale(body.R)); m.vel = d.scale(-1).add(side(d).scale(0.5)).normalize().scale(body.R * 0.35); m.life = 6; m.pos = m.end.subtract(m.vel.scale(m.life)); m.size = body.R * 0.004;
    }
    this.items.push(m); return m;
  }

  blast(pos, size, life) { const b = this.freeBlast.pop(); if (b) this.blasts.push({ m: b, pos: pos.clone(), size, life, t: 0 }); }

  /** Keep everything in place when the planets move along their orbits. */
  /** The axes turned: `at` moves a place, `way` a direction. */
  turn(at, way) { for (const m of this.items) { m.pos = at(m.pos); m.vel = way(m.vel); if (m.end) m.end = at(m.end); } for (const b of this.blasts) b.pos = at(b.pos); }
  shift(body, d) { for (const m of this.items) if (m.body === body) { m.pos = m.pos.add(d); if (m.end) m.end = m.end.add(d); } for (const b of this.blasts) b.pos = b.pos.add(d); }

  /** Where shooting stars come from right now and how many an eye sees in an hour: a few from everywhere, and more on the nights of the yearly showers. `limit`: the faintest star that shows. */
  rates(t, up, limit) {
    const d = new Date(t), day = (t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5, dim = FAINT ** (Math.min(limit, 6.5) - 6.5), out = [{ n: 10 * dim }];
    for (const [at, wide, top, ra, dec, speed] of SHOWERS) { let q = Math.abs(day - at); q = Math.min(q, 365.25 - q); if (q > wide * 3) continue; const c = Math.cos(dec * RAD), way = new Vector3(...fromStars([c * Math.cos(ra * RAD), Math.sin(dec * RAD), c * Math.sin(ra * RAD)])), high = dot(way, up); if (high > 0.03) out.push({ n: top * Math.exp(-((q / wide) ** 2)) * high * dim, way, speed }); } return out;
  }
  _real(dt, s) {
    if (!s.air || s.body.name !== 'Earth' || s.h > 70000 || s.limit < -2) return; if ((this.look = (this.look ?? 0) - dt) <= 0 || Math.abs(s.time - this.at) > 6e5) { this.look = 5; this.at = s.time; this.now = this.rates(s.time, s.up, s.limit); }
    for (const q of this.now) if (Math.random() < q.n / 3600 * dt * Math.min(60, s.pace)) { const way = q.way ?? side(s.up).scale(rnd(0.3, 1.5)).add(s.up).normalize(); this.spawn('burn', { ...s, from: { way, speed: q.speed ?? rnd(18, 60), mag: Math.max(-6, Math.min(s.limit, 6) + Math.log(Math.random()) / Math.log(FAINT)) } }); }
  }
  _choose(s) {
    if (s.body.def.type === 'sun') return s.h > 0 && s.h < s.body.R * 14 ? 'dive' : null;
    if (s.body.landable && s.h < 70000) return s.air && Math.random() < 0.72 ? 'burn' : 'fall';
    return s.inShip && s.speed < 20000 && s.h > 70000 ? 'rock' : null;
  }

  update(dt, s) {
    if (s.active && !s.film) this._real(dt, s); else if (s.active && (this.wait -= dt) <= 0) { const k = this._choose(s); if (k) this.spawn(k, s); this.wait = k === 'rock' ? rnd(4, 11) : k === 'fall' ? rnd(14, 26) : rnd(4, 12); }
    this.items = this.items.filter((m) => {
      m.t += dt; const { rock, trail, glow } = m.g, gone = (m.kind === 'fall' ? m.landed && m.t > m.life + 45 : m.kind === 'dive' ? m.done : m.t > m.life) || m.body !== s.body && m.kind !== 'rock' || !s.active;
      if (!gone && !m.landed) {
        const before = m.pos; m.pos = m.pos.add(m.vel.scale(dt));
        if (m.kind === 'fall' && m.t >= m.life - 0.02) {
          m.landed = true; m.pos = m.end; m.t = m.life; const d = Vector3.Distance(m.end, s.focus); this.blast(m.end, m.size * 26, 2.6); this.on.impact(d, m.size);
        } else if (m.kind === 'dive' && m.t >= m.life) { m.done = true; this.blast(m.end, m.body.R * 0.09, 3.5); }
        else if (m.kind === 'rock' && s.inShip && !m.hit) {
          // Closest approach during this frame, so fast passes still register.
          const a = before.subtract(s.focus.subtract(s.vel.scale(dt))), b = m.pos.subtract(s.focus), ab = b.subtract(a), k = Math.min(1, Math.max(0, -dot(a, ab) / Math.max(1e-6, ab.lengthSquared())));
          if (a.add(ab.scale(k)).length() < m.size + 4) { m.hit = true; this.blast(m.pos, m.size * 3 + 20, 1.6); this.on.collide(m.size, m.vel.subtract(s.vel).length()); m.t = 1e9; }
        }
      }
      if (gone || m.t > 1e8) { for (const q of [rock, trail, glow]) q.setEnabled(false); this.free.push(m.g); return false; }
      const at = m.pos.subtract(s.focus), dist = Vector3.Distance(m.pos, s.cam), dive = m.kind === 'dive';
      const h = m.pos.subtract(m.body.pos).length() - m.body.R, hot = m.landed || m.kind === 'rock' ? 0 : dive ? 1 : s.air ? Math.min(1, Math.max(0, (105000 - h) / 25000)) * (m.kind === 'burn' ? Math.min(1, (m.life - m.t) * 4) : 1) : 0, force = m.real ? Math.min(3, 0.62 * 10 ** (-0.2 * (m.mag - 1))) * Math.min(1, m.t * 9, (m.life - m.t) * 12) : 0;
      rock.setEnabled(m.kind !== 'burn' && dist < 60000); rock.position = at; rock.scaling.setAll(m.size); rock.rotationQuaternion = Quaternion.RotationAxis(m.spin, m.landed ? m.life : m.t * 0.9);
      const cool = m.landed ? Math.max(0, 1 - (m.t - m.life) / 25) : hot; rock.material.emissiveColor.set(cool * 1.2, cool * 0.35, cool * 0.05);
      trail.setEnabled(hot > 0.01); glow.setEnabled(hot > 0.01);
      if (m.real) { // a thin line, and only the brightest ones have a glow
        const show = force > 0.02, dir = m.vel.normalizeToNew(), len = m.speed * Math.min(0.3, m.t + 0.02), wide = dist * (0.0017 + 0.0015 * force); trail.setEnabled(show); glow.setEnabled(show && m.mag < 1); if (show) { trail.scaling.set(wide, wide, len); trail.rotationQuaternion = aimQ(dir); trail.position = at.subtract(dir.scale(len * 0.46)); trail.material.setFloat('uAmt', force * 1.7); glow.position = at; glow.rotationQuaternion = s.q; glow.scaling.setAll(dist * 0.02 * (1 - m.mag * 0.5)); glow.material.setFloat('uAmt', Math.min(1.3, force)); }
      } else if (hot > 0.01) {
        const dir = m.vel.normalizeToNew(), len = dive ? m.body.R * 0.45 : m.speed * 0.5, wide = dive ? m.body.R * 0.03 : Math.max(m.size * 6, dist * 0.004); trail.scaling.set(wide, wide, len); trail.rotationQuaternion = aimQ(dir); trail.position = at.subtract(dir.scale(len * 0.46)); trail.material.setFloat('uAmt', hot * 1.7);
        glow.position = at; glow.rotationQuaternion = s.q; glow.scaling.setAll(dive ? m.body.R * 0.5 : dist * (m.kind === 'fall' ? 0.35 : 0.14)); glow.material.setFloat('uAmt', hot * 1.3);
      }
      return true;
    });
    this.blasts = this.blasts.filter((b) => {
      b.t += dt; const k = b.t / b.life; if (k >= 1 || !s.active) { b.m.setEnabled(false); this.freeBlast.push(b.m); return false; }
      b.m.setEnabled(true); b.m.position = b.pos.subtract(s.focus); b.m.scaling.setAll(b.size * (0.15 + 0.85 * (1 - (1 - k) ** 3))); b.m.material.setFloat('uAge', k); return true;
    });
  }
}
