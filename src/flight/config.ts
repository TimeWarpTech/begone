// The large spaceplane as physics sees it. SI units, ship frame: +X right, +Y up, +Z nose (shipLayout.js). Pure module.
// Fictional where no real hardware would do: the engines' specific impulse, so that one ship can reach orbit and come back.
import { DIM, WHEELS } from '../ship/shipLayout.ts';
import { vec } from './math.ts';
import type { EngineConfig, ShipConfig, ShipTraits, Surface, Vec3 } from './types.ts';

const DEG = Math.PI / 180,
  COM: Vec3 = [0, -0.3, -4.6],
  CANT = 0.42;
/** One surface: `normal` is the side lift points to at positive angle of attack, `chord` points forward. */
const surface = (id: string, area: number, pos: Vec3, normal: Vec3, o: Partial<Surface> = {}): Surface => ({
  id,
  area,
  pos,
  normal,
  chord: [0, 0, 1],
  incidence: 0,
  stall: 22,
  slope: 2.8,
  cd0: 0.008,
  induced: 0.12,
  cm0: 0,
  control: null,
  tau: 0.55,
  limit: 25,
  wake: 0,
  ...o,
});
type Tune = (side: number) => Partial<Surface>;
const pair = (id: string, area: number, [x, y, z]: Vec3, o: Tune = () => ({})) =>
  [-1, 1].map((s) => surface(id + (s < 0 ? 'L' : 'R'), area, [s * x, y, z], [0, 1, 0], o(s)));
const fin = (s: number) =>
  surface(`fin${s < 0 ? 'L' : 'R'}`, 19, [s * 3.2, 4.1, -11], [Math.cos(CANT), -s * Math.sin(CANT), 0], {
    slope: 2.4,
    stall: 24,
    control: 'rudder',
    tau: 0.45,
    sign: 1,
  });
const main = (id: string, x: number, y: number): EngineConfig => ({
  id,
  group: 'main',
  pos: [x, y, DIM.tail - 0.5],
  dir: [0, 0, 1],
  maxThrust: 1.6e6,
  tau: 0.25,
  rate: 2,
  isp: 14000,
  min: 0,
  gimbal: 8 * DEG,
});
const lift = (id: string, x: number, y: number, z: number, maxThrust: number): EngineConfig => ({
  id,
  group: 'lift',
  pos: [x, y, z],
  dir: [0, 1, 0],
  maxThrust,
  tau: 0.12,
  rate: 5,
  isp: 2500,
  min: 0,
  gimbal: 15 * DEG,
});
const rcs = (id: string, pos: Vec3, dir: Vec3, maxThrust: number): EngineConfig => ({
  id,
  group: 'rcs',
  pos,
  dir,
  maxThrust,
  tau: 0.04,
  rate: 25,
  isp: 900,
  min: 0,
  gimbal: 0,
});

const thrusterWays: Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
];

export const SHIP: ShipConfig = {
  com: COM,
  dryMass: 40000,
  fuelMass: 30000,
  inertia: [4.6e6, 6.0e6, 1.9e6], // at full tanks: about X (pitch), Y (yaw), Z (roll), kg m2
  gearHeight: DIM.gear,
  span: 2 * DIM.halfSpan,
  surfaces: [
    // Right wing a little less eager than the left, so that a stall drops a wing.
    ...pair('wing', 55, [4.8, -1.15, -3.0], (s) => ({ incidence: 1.5 * DEG, stall: s > 0 ? 21.5 : 22.5, wake: 0 })),
    ...pair('flap', 8, [3.6, -1.35, -8.6], () => ({ control: 'flaps', tau: 0.45, limit: 35, induced: 0.16 })),
    ...pair('aileron', 7, [8.6, -1.1, -9.6], (s) => ({ control: 'aileron', sign: s, wake: 0.5 })),
    ...pair('elevator', 12, [3.6, -1.4, -11.8], () => ({ control: 'elevator', tau: 0.65, stall: 30, wake: 0.55 })),
    fin(-1),
    fin(1),
  ],
  // The body itself: drag areas seen from the side, from above and from the front, and the area that gives lift.
  fuselage: {
    areas: [14, 55, 3.2],
    pos: [0, -0.2, -3.6],
    lift: 24,
    airbrake: { area: 42, cd: 1.2, pos: [0, 2.4, -6] },
    gearDrag: 3.5,
    damping: [1.6e3, 1.2e3, 6e2],
  },
  engines: [
    main('mainC', 0, 1.35),
    main('mainL', -1.6, -0.45),
    main('mainR', 1.6, -0.45),
    // VTOL thrusters: not modelled on the hull yet. Balanced about the centre of mass.
    lift('liftFL', -2.4, -1.8, 4.0, 215e3),
    lift('liftFR', 2.4, -1.8, 4.0, 215e3),
    lift('liftRL', -4.5, -1.5, -10.4, 318e3),
    lift('liftRR', 4.5, -1.5, -10.4, 318e3),
    ...thrusterWays.flatMap((d, i) => [rcs(`nose${i}`, [0, 0, 13], d, 14e3), rcs(`tail${i}`, [0, 0, -12.6], d, 24e3)]),
    ...[-1, 1].flatMap((s) => [
      rcs(`tipU${s}`, [s * 11, -0.9, -4.6], [0, 1, 0], 10e3),
      rcs(`tipD${s}`, [s * 11, -0.9, -4.6], [0, -1, 0], 10e3),
    ]),
    rcs('retro', [0, 0.6, 14], [0, 0, -1], 20e3),
    rcs('push', [0, 0.6, -13], [0, 0, 1], 20e3),
  ],
  // Suspension: k N/m, c Ns/m per leg; travel: how far a strut goes before it bottoms out.
  wheels: WHEELS.map((w, i) => ({
    pos: [w.at[0], w.at[1], w.at[2]],
    steer: i === 0,
    brake: i !== 0,
    k: i === 0 ? 3.2e5 : 1.35e6,
    c: i === 0 ? 5e4 : 2.4e5,
    travel: 0.7,
  })),
  // Points of the hull that can touch the ground or the water.
  hull: [
    [0, -0.6, 17.8],
    [0, -2.1, 9],
    [0, -2.1, -1],
    [0, -1.9, -11.5],
    [-11.6, -0.9, -10.5],
    [11.6, -0.9, -10.5],
    [-3.9, 6.3, -12.2],
    [3.9, 6.3, -12.2],
    [0, 2.8, 5],
    [-3, -1.6, -13],
    [3, -1.6, -13],
  ],
  crash: { gear: 12, hull: 20 }, // m/s into the ground that break the ship
  keel: 2.1,
};

const made = new Map<string, ShipConfig>([['atlas', SHIP]]);
/**
 * The same airframe as another ship of the hangar (fleet.js) would have it: thrust, how easily it turns, drag and brakes.
 * Only forces and masses change, so every ship still obeys the same physics. Mass and lift thrusters stay: all of them can hover.
 */
export function configOf(ship: ShipTraits): ShipConfig {
  const known = made.get(ship.id);
  if (known) return known;
  const config: ShipConfig = {
    ...SHIP,
    turn: ship.turn,
    inertia: vec((i) => SHIP.inertia[i] / ship.turn),
    engines: SHIP.engines.map((e) => (e.group === 'main' ? { ...e, maxThrust: e.maxThrust * ship.accel } : e)),
    surfaces: SHIP.surfaces.map((s) => ({ ...s, cd0: s.cd0 / ship.top ** 2 })), // speed at full power goes with the root of thrust over drag
    fuselage: {
      ...SHIP.fuselage,
      areas: vec((i) => (i === 2 ? SHIP.fuselage.areas[i] / ship.top ** 2 : SHIP.fuselage.areas[i])),
      airbrake: { ...SHIP.fuselage.airbrake, area: SHIP.fuselage.airbrake.area * ship.brake },
    },
  };
  made.set(ship.id, config);
  return config;
}
