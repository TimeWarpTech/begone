# Ocean: waves, breaking, foam and beach

## User requirements (given in Portuguese, restated in full)
1. Surface moves in X, Y, Z (orbital motion). Gerstner or FFT, many components, each with own amplitude, wavelength, frequency, direction, physical phase speed, horizontal displacement, phase, steepness. Swell, mid waves, wind waves, micro ripples. No repetition, no sync.
2. Waves carry energy; near circular orbits in deep water, elliptical in shallow; constructive and destructive interference; wave groups; long and short waves differ by the dispersion relation.
3. Bathymetry: as depth drops, speed and wavelength drop, period stays, height grows (shoaling), front face steepens, asymmetric profile, crest compresses horizontally; refraction from depth differences along the front.
4. Crest gets narrow, tall, leaning forward; back stays long and smooth; front becomes a near-vertical wall; top overtakes the base; irregular along the crest.
5. Parametric 3D geometry with overhangs: lip throws forward, curls down, forms a sheet and a temporary air cavity, accelerates down under gravity, hits the surface; sheet thickness varies along the curve; breaking peels progressively along the crest, never all at once.
6. Instability from height, local depth, slope, crest curvature, water horizontal speed, crest speed, horizontal compression. Start with H/h >= 0.78 in shallow water, configurable by bottom slope and breaker type; never the only criterion everywhere.
7. Collapse and impact: continuous transition; water particles, ballistic spray, volumetric foam, entrained bubbles, local turbulence, small secondary waves, energy dissipation; scaled by impact energy and speed.
8. Persistent foam in a dynamic simulation texture: born from breaking and surface compression, carried by water velocity, expands and fragments, fades, accumulates, variable density, multi-scale noise edges; survives its wave; not tied to vertex height.
9. Beach: run-up after breaking, thinning sheet, slowed by friction and gravity, backwash through the lowest terrain, meets following waves, leaves a temporary band of wet sand. Shallow water simulation for swash and flooding.
10. Look: reflection, refraction, Fresnel, depth absorption, water scattering, translucent lighter turquoise thin crests, backlight, underwater caustics, multi-scale normal maps, coherently lit foam, droplets and sea mist, above/below water transition.
11. Avoid: vertical-only motion, pure sines, identical synced crests, painted-on foam, waves through terrain, instant disappearance after breaking, whole-crest collapse, stretched geometry in the curl, visible texture repeats, jelly or cloth look. Favour temporal continuity, visual volume conservation, natural transitions between all states.

## Contract between modules
Local frame: metres, x and z on the tangent plane near the camera, y up, 0 = mean sea level. The planet is a sphere; the integrator maps this frame to it. Bathymetry: `{ size, cell, x0, z0, data: Float32Array }` (size x size), depth in metres, positive under water, negative on land. Sea state: `{ height, period, dir, windSpeed, windDir }` (live data, dir in radians from +x towards +z, direction of travel).
- `src/oceanWaves.js`: waves, dispersion, shoaling, refraction, breaking detection. `makeSea(state, seed)`, `sample(sea, bathy, x, z, t)` -> `{ x, y, z, nx, ny, nz, vx, vy, vz, H, h, c, breaking (0..1), age (s since onset), dirx, dirz }`, plus GLSL twins. Boats ride the same waves.
- `src/breaker.js`: overturning lip and tube geometry, spray, mist, bubbles; reads `sample`, emits impacts `{ x, z, t, energy, vx, vz }`.
- `src/surf.js`: shallow water swash and backwash, persistent foam texture, wet sand mask; reads bathymetry, `sample` and impacts.
`src/water.js` already has Snell, Fresnel, water optics and ripples: reuse, do not duplicate.

## Rules
New files only; an integrator owns `shaders.js`, `main.js`, `live.js`, `planet.js`, `tileWorker.js`. Import Babylon as `src/babylon.js` does (list needed exports). `node --test`, no new dependencies, no git commits. Preview pages under `tools/`, served by the dev server already running on port 5173 (never start or kill servers).
