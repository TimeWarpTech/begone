// The rigid body and its fixed step: actuators -> forces and torques -> velocity -> position; torques -> turn rate -> attitude.
// p: centre of mass from the centre of the primary body; v: in that frame; q: ship to frame; w: turn rate against the stars, in ship axes.

import { aerodynamics } from './Aerodynamics.ts';
import { AtmosphericModel } from './AtmosphericModel.ts';
import { SHIP } from './config.ts';
import { FlightController } from './FlightController.ts';
import { telemetry, vectors } from './FlightTelemetry.ts';
import { gravityOf } from './GravitySystem.ts';
import { LandingGear } from './LandingGear.ts';
import { add, cross, dot, len, mul, qlook, qstep, rotate, slerp, sub, unit, unrotate, vec } from './math.ts';
import { PropulsionSystem } from './PropulsionSystem.ts';
import { ThermalSimulation } from './ThermalSimulation.ts';
import type {
  AirSample,
  BodyInput,
  Engine,
  Environment,
  FlightBody,
  FlightEvent,
  Forces,
  GroundAt,
  PilotInput,
  Quat,
  ShipConfig,
  Snapshot,
  Vec3,
} from './types.ts';

export interface FlightOptions {
  config?: ShipConfig;
  body: BodyInput;
  ground?: GroundAt | null;
  p: Vec3;
  v?: Vec3;
  q?: Quat;
  w?: Vec3 | null;
  fuel?: number;
  environment?: Environment;
  thermal?: boolean;
}
interface ResumeOptions {
  p?: Vec3;
  v?: Vec3;
  q?: Quat;
  body?: BodyInput;
  ground?: GroundAt | null;
}

export const STEP = 1 / 120;
const MOST = 12; // steps in one frame at most: below 10 frames a second time slows down instead

export class FlightDynamics {
  /**
   * body: { name, mu, R, pos: [0,0,0], def, omega, J2?, axis?, accel? }. others: more bodies that pull, placed from the primary's centre.
   * ground(p) -> { r, n, liquid } or null. environment: { wind(p, h) -> [m/s] | null, turbulence, others, frameAccel }.
   */
  config: ShipConfig;
  ground: GroundAt | null;
  environment: Environment;
  p: Vec3;
  v: Vec3;
  q: Quat;
  w: Vec3;
  fuel: number;
  propulsion: PropulsionSystem;
  engines: Engine[];
  gear: LandingGear;
  controller: FlightController;
  thermal: ThermalSimulation | null;
  force: Vec3 = [0, 0, 0];
  torque: Vec3 = [0, 0, 0];
  forces: Forces = { lift: [0, 0, 0], drag: [0, 0, 0], thrust: [0, 0, 0], gravity: [0, 0, 0], contact: [0, 0, 0] };
  time = 0;
  debt = 0;
  aoa = 0;
  sideslip = 0;
  stall = 0;
  mach = 0;
  q_dyn = 0;
  load = 1;
  onGround = false;
  agl = Infinity;
  suspended = false;
  events: FlightEvent[] = [];
  declare body: FlightBody;
  declare atmosphere: AtmosphericModel;
  declare air: AirSample;
  prev: Snapshot;
  wet?: boolean;
  alpha?: number;

  /**
   * body: { name, mu, R, pos: [0,0,0], def, omega, J2?, axis?, accel? }. others: more bodies that pull, placed from the primary's centre.
   * ground(p) -> { r, n, liquid } or null. environment: { wind(p, h) -> [m/s] | null, turbulence, others, frameAccel }.
   */
  constructor({
    config = SHIP,
    body,
    ground = null,
    p,
    v = [0, 0, 0],
    q = qlook([0, 0, 1], [0, 1, 0]),
    w = null,
    fuel,
    environment = {},
    thermal = true,
  }: FlightOptions) {
    this.config = config;
    this.ground = ground;
    this.environment = environment;
    this.p = [...p];
    this.v = [...v];
    this.q = [...q];
    this.fuel = fuel ?? config.fuelMass;
    this.propulsion = new PropulsionSystem(config.engines);
    this.engines = this.propulsion.engines;
    this.gear = new LandingGear(config);
    this.controller = new FlightController(config);
    this.thermal = thermal ? new ThermalSimulation() : null;
    this.setBody(body);
    this.w = w ? [...w] : unrotate(this.body.omega, this.q); // at rest on a turning world it turns with it
    this.prev = { p: [...this.p], q: [...this.q] };
  }
  setBody(body: BodyInput) {
    if (this.body?.name !== body.name || !this.atmosphere) this.atmosphere = new AtmosphericModel(body.def);
    this.body = { pos: [0, 0, 0], omega: [0, 0, 0], ...body };
    this.air = this.atmosphere.sample(this.p, this.time);
  }
  get mass() {
    return this.config.dryMass + Math.max(0, this.fuel);
  }
  /** Principal moments at this fuel load. */
  get inertia() {
    const k = 0.35 + (0.65 * this.mass) / (this.config.dryMass + this.config.fuelMass);
    return vec((i) => this.config.inertia[i] * k);
  }
  engine(id: string) {
    return this.propulsion.get(id);
  }

  clearForces() {
    this.force = [0, 0, 0];
    this.torque = [0, 0, 0];
  }
  /** A force in ship axes at a point of the ship. */
  applyForce(f: Vec3, point: Vec3) {
    this.force = add(this.force, rotate(f, this.q));
    this.torque = add(this.torque, cross(sub(point, this.config.com), f));
  }
  /** A force in frame axes at a place of the frame. */
  applyWorld(f: Vec3, at: Vec3) {
    this.force = add(this.force, f);
    this.torque = add(this.torque, unrotate(cross(sub(at, this.p), f), this.q));
  }
  /** Velocity in the frame of a point `arm` (frame axes) from the centre of mass. */
  pointVelocity(arm: Vec3) {
    return add(this.v, cross(rotate(sub(this.w, unrotate(this.body.omega, this.q)), this.q), arm));
  }

  step(input: PilotInput = {}, dt = STEP) {
    if (this.suspended) return;
    this.prev = { p: [...this.p], q: [...this.q] };
    this.time += dt;
    const env = this.environment,
      up = unit(this.p),
      rotating = len(this.body.omega) > 0;
    this.air = this.atmosphere.sample(this.p, this.time, {
      wind: env.wind?.(this.p, len(this.p) - this.body.R) ?? null,
      turbulence: env.turbulence ?? 0,
      rotating: rotating || !this.body.spins,
    });
    const g = gravityOf([this.body, ...(env.others ?? [])], this.p, this.v, env.frameAccel);
    const weight = mul(g, this.mass),
      under = this.ground?.(this.p);
    this.agl = under ? len(this.p) - under.r : len(this.p) - this.body.R;

    const rel = unrotate(sub(this.v, this.air.velocity), this.q),
      relW = sub(this.w, unrotate(this.body.omega, this.q));
    const scale = this.inertia[0] / this.config.inertia[0];
    const cmd = this.controller.update(
      dt,
      input,
      {
        p: this.p,
        v: this.v,
        q: this.q,
        w: relW,
        up,
        mass: this.mass,
        inertiaScale: scale,
        weight: len(weight),
        onGround: this.onGround,
        agl: this.agl - this.config.gearHeight,
        q_dyn: 0.5 * this.air.rho * dot(rel, rel),
        rho: this.air.rho,
        aoa: this.aoa,
        sideslip: this.sideslip,
        stall: this.stall,
        speed: len(this.v),
        liftForce: dot(this.forces.lift, up),
        noFuel: this.fuel <= 0,
      },
      this.engines,
    );
    this.gear.down = this.controller.gearDown;

    this.clearForces();
    const aero = aerodynamics(
      this.config,
      { v: rel, w: relW, com: this.config.com },
      this.air,
      this.controller.surfaces,
      this.gear.down,
      (f, at) => this.applyForce(f, at),
      (t) => {
        this.torque = add(this.torque, t);
      },
    );
    const thrust = this.propulsion.step(dt, this.fuel, this.air.P, (f, at) => this.applyForce(f, at));
    this.fuel = Math.max(0, this.fuel - thrust.burnt);
    const before = this.force;
    const contact = this.gear.step(dt, this, this.ground, cmd);
    this.forces = {
      lift: rotate(aero.lift, this.q),
      drag: rotate(aero.drag, this.q),
      thrust: rotate(thrust.total, this.q),
      gravity: weight,
      contact: sub(this.force, before),
    };
    Object.assign(this, { aoa: aero.aoa, sideslip: aero.sideslip, stall: aero.stall, mach: aero.mach, q_dyn: aero.q });
    this.onGround = contact.contact;
    this.wet = contact.wet;
    if (contact.impact > (contact.part === 'gear' ? this.config.crash.gear : this.config.crash.hull))
      this.events.push({ type: 'crash', speed: contact.impact, part: contact.part });
    else if (contact.impact > 1) this.events.push({ type: 'touch', speed: contact.impact, part: contact.part });

    // What a passenger feels: everything but gravity.
    const a = mul(this.force, 1 / this.mass);
    this.load = len(a) / 9.81;
    this.v = add(this.v, mul(add(a, g), dt));
    this.p = add(this.p, mul(this.v, dt));
    // Euler: I w' = torque - w x (I w)
    const I = this.inertia,
      Iw: Vec3 = [I[0] * this.w[0], I[1] * this.w[1], I[2] * this.w[2]],
      gyro = cross(this.w, Iw);
    this.w = vec((k) => this.w[k] + ((this.torque[k] - gyro[k]) / I[k]) * dt);
    this.q = qstep(this.q, sub(this.w, unrotate(this.body.omega, this.q)), dt);
    this.thermal?.step(dt, { cfg: this.atmosphere.cfg, air: this.air, v: this.v, q: this.q, load: this.load });
  }

  /** Runs as many fixed steps as `frameDt` holds, and a shorter one for what is left. Gives how far the picture is between the last two, 0..1. */
  advance(frameDt: number, input: PilotInput = {}) {
    this.debt = Math.min(this.debt + Math.max(0, frameDt), MOST * STEP);
    while (this.debt >= STEP - 1e-9) {
      this.step(input);
      this.debt = Math.max(0, this.debt - STEP);
    }
    if (this.debt > 1e-4) {
      this.step(input, this.debt);
      this.debt = 0;
    } // the rest of the frame as one shorter step, or motion would stutter above 120 Hz
    this.alpha = this.debt / STEP;
    return this.alpha;
  }
  /** Where to draw the ship now: between the last two steps. */
  render(alpha = this.alpha ?? 1) {
    return { p: add(this.prev.p, mul(sub(this.p, this.prev.p), alpha)), q: slerp(this.prev.q, this.q, alpha) };
  }

  telemetry() {
    return telemetry(this);
  }
  vectors(size?: number) {
    return vectors(this, size);
  }
  /** For the invented drives: the physics stops, and everything needed to go on later is handed out. */
  suspend() {
    this.suspended = true;
    return { p: [...this.p], v: [...this.v], q: [...this.q], fuel: this.fuel, hullT: this.thermal?.max ?? 0 };
  }
  /** Goes on from a new place. Turn rates, commands and engines start from nothing; fuel and temperatures stay. */
  resume({ p, v, q, body, ground }: ResumeOptions) {
    this.suspended = false;
    this.debt = 0;
    if (p) this.p = [...p];
    if (v) this.v = [...v];
    if (q) this.q = [...q];
    if (ground !== undefined) this.ground = ground;
    if (body) this.setBody(body);
    this.w = [0, 0, 0];
    this.prev = { p: [...this.p], q: [...this.q] };
    this.propulsion.reset();
    this.controller.reset();
    this.gear.reset();
    this.onGround = false;
  }
}
