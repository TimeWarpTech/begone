# Flight dynamics: analysis and design

Line numbers are of 2026-12-30; `src/main.js` is being edited by others, so search by name.

## 1. Code that changes position, velocity, rotation or altitude today

### The ship (`src/main.js`)

| Where | Function | What it writes | Kind |
|---|---|---|---|
| 199 | `ship` literal | `pos`, `q`, `vel` at start | spawn |
| 228-229, 233-239 | key handlers, `pace`, `setPace` | `turbo`, `opts.set` (speed wanted in space) | input -> speed |
| 273 | `destroy` | `vel = 0`, `throttle = 0` | death |
| 278 | `placeNear` | `pos`, `vel`, `q` | teleport |
| 298 | `host` | body positions around the ship, `ship.ref` | frame |
| 303 | `leaveSun` | `pos = 0`, `vel`, `q` to star axes | frame change |
| 308 | `comeHome` | `pos`, `vel`, `q` back | frame change |
| 312 | `moveDeep` | `pos = 0`, moves the world instead | floating origin |
| 324 | `deepTo` | `q`, `vel = 0`, `pos = 0` | teleport |
| 341 | `wakeUp` | `vel = 0`, `warp` | scripted |
| 346 | `hullPhysics` | `temp`, `hull` (no motion) | thermal |
| 385 | `toggleDrive` / 384 `endDrive` | `drive` (warp) | fictional |
| 394 | **`brake`** | **`vel = 0`** at once | non-physical |
| 402 | `engines` | `coast`, `vel` via `recount` | mode |
| 404 | **`freeFall`** | `vel` += gravity, J2, Coriolis, clamped drag | the only physics |
| 412 | **`updateShip`** | everything below | |
| 422-426 | | `sx, sy` from mouse and arrows | input |
| 430 | | `pos` snapped to ground when landed | snap |
| 432-434 | | **take off: `vel = up * 9`** (or -6, -4) | non-physical |
| 443-445 | | `throttle`, `boost`, `turboK` | actuator-like |
| 453 | | **`aim` = nose * speed + up * lift** | velocity from input |
| 455-464 | | auto landing `aim` | velocity set |
| 466-471 | | flight to a mark: `aim`, **`q = Slerp`** | rotation set |
| 472-483 | | autopilot: **`q = Slerp`**, `aim`, `vel.scaleInPlace` | rotation set |
| 484 | | `face`: **`q = Slerp`** | rotation set |
| 485-488 | | warp `aim` | fictional |
| 491-492 | | **`vel = Lerp(vel, aim)`** (velocity follows the nose) | non-physical |
| 494 | | closing speed clamp | artificial limit |
| 498 | | black hole pull | gravity |
| 501-504 | | speed limit for heat, rock exit, fall speed | artificial limits |
| 506-511 | | **`wx, wy, wz`, `q *= YawPitchRoll`, `q = Slerp` to level** | rotation set |
| 516-517 | | `pos += vel dt` (or the world moves) | integration |
| 521-546 | | ground, sea, city walls: `pos`, `vel`, `q = look(...)`, `landed` | collision snaps |
| 549 | `bored` | `auto`, `throttle` | digger |
| 621-630 | `interact` | `auto`, `spot`, `nav`; boarding and leaving | mode |
| 703 | `getIn` | `vel = 0` when leaving for a vehicle | mode |
| 712 | `callShip` | `pos`, `vel = 0`, `q`, `landed` | teleport |
| 770 | `useAxes` | `pos`, `vel`, `q` to another world's axes | frame change |
| 776-791 | `moveSky` | `follow`, `glide`, `unturn`, moves with planet and station | frame |
| 846 | `updateEarth` | `pos` with sea ice and current while landed | environment |
| 1010 | `step` | `vel = 0` falling into a black hole | scripted |
| 1274-1284 | `jump` | `pos`, `vel`, `q` | teleport |
| 1327 | `findInSpace` area | `nav` | autopilot |
| 1360 | `clearSpot` | `pos`, `q` | teleport |
| 1398-1401 | `fly` | `pos`, `vel`, `q`, `landed` | teleport |

### `src/frame.js`
`follow` (20) converts `vel` between references; `recount` (30) adds or removes the ground's turning speed; `glide` (34) integrates the Sun's pull on position; `unturn` (39) gives a rotation applied to `pos/vel/q`. These are changes of reference, not controls. They stay.

### Other vehicles and movers (not part of this change)
`Vehicle.step` / `_move` (`src/vehicles.js` 71-122) is its own arcade model for car, boat, plane, helicopter, balloon: `speed`, `vr`, `pitch`, `bank`, `pos`, `q` are set from keys (`_move` snaps to ground). `updateCar`, `crash`, `bump` (`main.js` 690, 682, 684) push it. `updatePlayer` (569), `updateRide` (663), `useStop`, `travel` move the walker. `movers.js`, `craft.js`, `satellites.js`, trains and traffic are scripted paths, not physics. Scope here is the ship; the vehicles can later get their own config on the same `RigidBody`.

### Camera
`updateCamera` (723) only reads the ship. It must stay that way.

## 2. Design

One rigid body, one model from runway to orbit. New code only, in `src/flight/`:

| Module | Job |
|---|---|
| `math.js` | vectors and quaternions in plain doubles |
| `config.js` | mass, inertia, surfaces, engines, lift thrusters, RCS, gear, hull points |
| `FlightDynamics.js` | rigid body, fixed 120 Hz step, interpolation |
| `GravitySystem.js` | mu/r^2 towards each body, J2, rotating frame terms |
| `AtmosphericModel.js` | air from `bodies.js` through `reentry.js` (`planetAir`, `airAt`, `atmosphereVelocity`), live wind, turbulence |
| `Aerodynamics.js` | per surface forces, stall, Mach |
| `PropulsionSystem.js` | engines, spool, fuel, gimbal |
| `FlightController.js` | keys -> actuator commands, assist, hover PID, guidance |
| `LandingGear.js` | suspension, tyres, hull contact, water |
| `ThermalSimulation.js` | `ThermalHull` of `reentry.js`, hooks (shock, condensation, plasma, damage) |
| `FlightTelemetry.js` | numbers and force vectors |
| `adapter.js` | the game's `ship` object <-> the simulation |

Choices: own semi-implicit integrator in doubles, no Rapier (Rapier works in f32 and would need its own floating origin; only contact points and wheels are needed). Ship frame +X right, +Y up, +Z nose, the game's; positive rate about X = nose down, about Y = nose right, about Z = roll left.

Frames: positions are counted from the primary body's centre, velocity and attitude in the game's frame. Where that frame turns with a world (`turning`), Coriolis and centrifugal terms are added and the attitude is integrated with `w - frameOmega`. The adapter keeps `ship.coast = true`, so `frame.js` counts `vel` the same way at every height and `unturn` does nothing.

### Ship numbers (fictional where marked)
Dry 40 t + 30 t fuel. Three rear mains, 400 kN each, gimbal 8 degrees. **Isp 3500 s is fictional**: no real engine would let a 70 t spaceplane reach orbit and come back. Wing about 110 m2 plus elevons, flaps, two canted fins of 19 m2.

VTOL thrusters (not modelled yet on `shipReal`): two under the forward fuselage at (+-2.4, -1.8, 4.0), two under the aft wing roots at (+-4.5, -1.5, -10.4), nozzles down, about 1.3 m wide, vectoring +-15 degrees. Forward pair 215 kN each, aft pair 318 kN each, balanced about the centre of mass at z = -4.6.

RCS jets: nose (z = 13), tail (z = -12.6), wing tips (x = +-11).

### Fictional modes
Warp, interstellar cruise, the digger and diving keep their old code. Hand-off: `flight.suspend()` returns position, velocity, attitude, fuel, temperatures; while suspended the adapter only reads. `resume()` takes the game's `pos/vel/q`, zeroes body rates and actuator commands. Leaving warp the game sets the speed relative to the destination (zero, or the destination's `lead`); that jump is part of the invented drive and happens only there.

## 3. Wiring into `main.js` (not done)

1. `const link = attach(ship), memo = {};` from `flight/adapter.js`.
2. In `updateShip`, keep the choice of body, `follow(ship, body)`, `hullPhysics` and the fictional branches. When not in warp, digger, diving or between the stars, replace everything from `ship.landed` to the ground collision with:
   - `ship.coast = true`
   - `input = fromKeys(key, pressed, ship, memo, airSpeed)` (`ship.sx, sy, turbo, safety` are read from the game's object; keep lines 422-426)
   - `link.update(dt, input, fromGame(body, { turns: body.def.name === turning.def.name, rate: rateOf(body.def) }), { centre: body.pos, ground, environment })`
   - `ground = (p) => { const u = unit(p), g = standOn(body, V(u), len(p) - GEAR + 1); return { r: g.r, n: [g.n.x, g.n.y, g.n.z], liquid: !!g.liquid }; }`, none for worlds that are not landable
   - `environment = { wind: (p, h) => body === home && weather.live ? toArray(weather.blow(h)) : null, turbulence }`
3. After it: set `ship.alt = flight.agl`, `ship.h`, `ship.landed = flight.onGround && speed < 0.5`, `ship.throttle = flight.controller.throttle`; turn `flight.events` of type `crash` into `destroy('impact', ...)` and `touch` into the thud.
4. City walls (`city.push`) need a contact in the simulation: push the result as `flight.applyWorld(force, point)` or add an obstacle callback to `LandingGear`. Not written yet.
5. Draw with `link.render()`; the model and camera keep reading `ship.q`.
6. `brake()`, `engines()` and the take-off jump (432-434) are removed for this path. `B` is `input.brake`; `Z` sets the throttle to 0 and `memo.assist = false`.
7. Warp: `toggleDrive` calls `flight.suspend()`, `endDrive` calls `flight.resume({ p, v, q })` from the game's ship.
8. E (land): `flight.controller.guide = { type: 'land' }` with `memo.hover = true`. F inside one world: `{ type: 'point', dir }` and throttle; to other worlds: warp.
9. If another part of the game already runs `ReentrySim`, make the flight model with `thermal: false` (pass it through the adapter) so the hull is heated once.

## 4. Not covered
Aerodynamic numbers are engineering estimates, not wind-tunnel data. Structural damage is a hook only. The long-range autopilot (F to another world) has no physical version: it should charge the warp drive.
