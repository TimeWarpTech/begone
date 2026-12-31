// The camera.
import { RIDE } from '#city/trains.ts';
import { Quaternion, Vector3 } from '#core/babylon.ts';
import { clamp } from '#core/math.ts';
import { smooth } from '#core/noise.ts';
import { inHull, player, ship, shipLocal, underBelly } from '#game/actors.ts';
import { engine } from '#game/boot.ts';
import { opts } from '#game/input.ts';
import { menuCamera } from '#game/menu.ts';
import { camera, camTurn } from '#game/render.ts';
import { ocean, reef } from '#game/rig.ts';
import { CHARGE } from '#game/shipDrive.ts';
import { astro } from '#game/shipFx.ts';
import { state } from '#game/state.ts';
import { trains } from '#game/transit.ts';
import { ease, look, must, RIGHT, rot, UP } from '#game/util.ts';
import { car } from '#game/vehicles.ts';
import { city, home, tunnels } from '#game/worlds.ts';

let camRoom = 1e3;
export let blendFrom: { rel: Vector3; q: Quaternion } | null = null;
export function startBlend() {
  state.blend = 0;
  blendFrom = { rel: state.camAbs.subtract(ship.pos), q: camTurn.clone() };
}
export function updateCamera(dt: number) {
  let pos: Vector3,
    q: Quaternion,
    fov = 1;
  state.shakeAmt *= Math.exp(-dt * 1.5);
  if (!opts.look.shake) state.shakeAmt = 0;
  const jitter = (a: number) => new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).scale(a);
  if (state.mode === 'ship') {
    state.camQ = Quaternion.Slerp(state.camQ, ship.q, ease(state.cockpit ? 30 : 5.5, dt));
    q = state.camQ;
    pos = rot(
      state.cockpit
        ? Vector3.FromArray(state.craftNow.eye)
        : new Vector3(state.craftNow.chase[0], state.craftNow.chase[1], state.craftNow.chase[2] - ship.boost * 6),
      state.camQ,
    ).add(ship.pos);
    const charge = ship.drive && ship.drive.t < CHARGE ? ship.drive.t / CHARGE : 0;
    fov = 1 + ship.boost * 0.2 + ship.turboK * 0.14 + state.warp * 0.7 + ship.driveK * 0.3 - charge * 0.35;
    pos.addInPlace(
      jitter(
        ship.boost * 0.04 +
          ship.turboK * 0.06 +
          state.shakeAmt * 0.6 +
          (ship.stag > 1100 ? 0.12 : 0) +
          state.warp * 0.3,
      ),
    );
  } else if (car?.on) {
    const up = player.up,
      [h, back] = car.T.cam,
      air = car.T.kind !== 'ground',
      v = clamp(Math.abs(car.speed) / car.T.boost, 0, 1),
      want = look(player.heading, up).multiply(
        Quaternion.RotationAxis(
          RIGHT,
          air ? 0.1 - clamp(car.pitch, -0.8, 0.8) * (car.T.kind === 'plane' ? 0.6 : 0) : player.pitch,
        ),
      );
    state.carQ =
      state.blend < 0.1 || !state.carQ
        ? want
        : Quaternion.Slerp(state.carQ, want, ease(air ? 4 : state.mx ? 30 : 9, dt));
    q = state.carQ;
    pos = player.pos
      .add(up.scale(h))
      .add(rot(new Vector3(0, 0, -back * (1 + v * 0.25)), q))
      .add(jitter(state.shakeAmt * 0.4 + (air ? 0 : v * v * 0.03)));
    fov = 1 + v * 0.22;
  } else {
    const up = player.up;
    q = look(player.heading, up).multiply(Quaternion.RotationAxis(RIGHT, player.pitch));
    const H = astro.size.H;
    pos = player.pos.add(up.scale(H * 1.05)).add(rot(new Vector3(0.42, 0, -2.4 * H), q));
  }
  // Walking under the ship, the camera comes down below the belly instead of going into it.
  if (state.mode === 'foot' && !car?.on && !state.ride && ship.body === player.planet && ship.landed) {
    const p = shipLocal(player.pos),
      c = shipLocal(pos);
    if (p.y < -2.6 && c.y > -2.35 && (underBelly(p) || (c.y < 0.5 && underBelly(c))))
      pos = pos.add(rot(new Vector3(0, -2.35 - c.y, 0), ship.q));
  }
  const b = state.mode === 'ship' ? ship.body : player.planet;
  let below = false,
    near = '';
  if (b === home && state.mode === 'ship' && !state.cockpit) {
    // Do not let the camera go inside a building: bring it closer instead.
    const eye = ship.pos.add(rot(UP, ship.q).scale(5));
    if (Vector3.Distance(eye, home.pos) < home.R + 10000)
      for (let i = 1; i <= 10; i++) {
        const p = Vector3.Lerp(eye, pos, i / 10).subtract(home.pos),
          l = p.length();
        if (city.inside(p.scale(1 / l), l)) {
          pos = Vector3.Lerp(eye, pos, Math.max(0.12, (i - 1.3) / 10));
          break;
        }
      }
  } else if (b === home && state.mode === 'foot') {
    // The same on foot and in a car. Below ground only the walls and the roof of the tunnel count.
    const v = player.pos.subtract(home.pos),
      l0 = v.length(),
      t = tunnels.at(v.scale(1 / l0), l0 + 0.5);
    below = t ? t.g - l0 > 0.7 : !(player.deep > 0) && l0 < home.ground(v.scale(1 / l0)).r - 1.5; // also in a small gap between two tracks
    const eye = player.pos.add(player.up.scale(car?.on ? 1.65 : astro.size.eye)),
      full = Vector3.Distance(eye, pos),
      free = (m: number) => {
        const p = Vector3.Lerp(eye, pos, m / full).subtract(home.pos);
        if (state.ride) return RIDE.inside(trains.local(state.ride.t.cars[state.ride.i], p));
        if (ship.body === home && ship.landed && inHull(shipLocal(p.add(home.pos)))) return false;
        const l = p.length(),
          u = p.scale(1 / l);
        if (!below) return !city.inside(u, l);
        const q = tunnels.at(u, l, 0.35);
        return (!!q && l > q.r + 0.3 && l < q.top - 0.3 && !trains.push(p, 0)) || l > home.ground(u).r + 0.7;
      };
    let room = full;
    if (l0 < home.R + 10000)
      for (let m = 0.3; m < full + 0.3; m += 0.3)
        if (!free(Math.min(m, full))) {
          room = Math.max(0, m - 0.6);
          break;
        }
    camRoom = room < camRoom ? room : camRoom + (room - camRoom) * ease(5, dt);
    const least = car?.on ? 3.4 : 1.2; // closer than this you would look into your own head, so see through your own eyes instead
    if (camRoom < (state.nearNow ? least + 0.4 : least) && full > least + 0.5) {
      near = car?.on ? 'car' : 'foot';
      pos = eye;
    } else pos = Vector3.Lerp(eye, pos, Math.min(1, camRoom / full));
  }
  if (near !== state.nearNow) {
    state.nearNow = near;
    state.unseen.forEach((m) => {
      m.isVisible = true;
    });
    state.unseen = !near
      ? []
      : [...astro.root.getChildMeshes(), ...(near === 'car' ? must(car).m.root.getChildMeshes() : [])];
    state.unseen.forEach((m) => {
      m.isVisible = false;
    });
  }
  if (b.landable && !below && !(state.mode === 'ship' && ship.rock > 0)) {
    const d = pos.subtract(b.pos),
      l = d.length();
    if (l < b.R + 30000) {
      const u = d.scale(1 / l),
        G = b.ground(u),
        m =
          (b === home &&
          (state.mode === 'ship' ? ship.deep > 0 && (G.liquid || ship.deep > 30) : player.deep > 0 && G.liquid)
            ? ocean.floor(u).r
            : G.r) + 0.7,
        rock = b === home && player.deep > 0 && state.mode === 'foot' ? reef.standAt(u, l - b.R) : null;
      // Nor inside a rock of the reef.
      const least = Math.max(m, rock === null ? 0 : Math.min(b.R + rock + 0.4, G.r));
      if (l < least) pos = b.pos.add(u.scale(least));
    }
  }
  if (state.blend < 1) {
    state.blend = Math.min(1, state.blend + dt / 0.9);
    const t = smooth(0, 1, state.blend);
    pos = Vector3.Lerp(must(blendFrom).rel.add(ship.pos), pos, t);
    q = Quaternion.Slerp(must(blendFrom).q, q, t);
  }
  {
    const m = menuCamera(dt, pos, q);
    if (m) {
      pos = m.pos;
      q = m.q;
      fov = 1;
    }
  }
  state.camAbs = pos;
  camTurn.copyFrom(q);
  const tallness = engine.getAspectRatio(camera);
  camera.fov +=
    (Math.min(1.9, 2 * Math.atan(Math.tan((fov * opts.look.fov) / 2) * Math.max(1, 0.72 / tallness))) - camera.fov) *
    ease(4, dt);
}

export function initView() {
  state.camAbs = ship.pos.clone();
  state.camQ = ship.q.clone();
}
