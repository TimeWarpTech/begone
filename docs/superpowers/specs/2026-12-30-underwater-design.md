# Underwater rendering and ocean ecosystems

## Reuse
`water.js` (Snell, Fresnel, `waterOptics` absorption/backscatter, fine-wave GLSL), `oceanWaves.js` (surface, normals, orbits, `OCEAN_GLSL`), `air.js` (`starColor`).
`terrain.js` gives water depth only (metre-scale reef comes from an SDF here). `flock.js` batches equal-material tiles, `life.js` is land animals: not used; fish and corals use thin instances.

## Frame and modules (`src/underwater/`)
Local tangent frame of the ocean modules: metres, y up, 0 = mean sea level. The module owns its own Babylon Scene; the game calls `render()` instead of its own when the camera is at or under the sea.
- `optics.js` media, Beer-Lambert both paths, in-scatter, Snell window, submersion, exposure (pure)
- `field.js` one 3D current field, CPU and GLSL twin (pure)
- `reef.js` seeded SDF reef, surface-nets meshing, sky visibility, attachment sites (pure)
- `flora.js` coral, kelp, anemone, fan, jellyfish, fish geometry (pure)
- `fish.js` boids, states, spatial hash, hard SDF collision (pure)
- `shaders.js` GLSL; `underwater.js` passes and streaming

## Passes
1 sun shadow map along the refracted sun (same vertex deformation) -> 2 caustic map: wave grid refracted with `OCEAN_GLSL` normals, area ratio, at three depths ->
3 solids (light path, caustics x shadow, lamps, emission; alpha = distance) -> 4 surface normals and distance -> 5 half-res shafts, raymarched through 1 and 2, reprojected ->
6 composite: which medium per pixel, refraction, Fresnel, total internal reflection, view-path extinction and in-scatter, depth-aware upsample, exposure, lens drops.

## Build stages
1 optics, field, reef maths with tests. 2 reef + lighting + surface composite. 3 caustics, shadows, shafts. 4 flora, fish, particles, bioluminescence. 5 quality levels, preview, measurements.
Later (needs other owners): sphere mapping, game sky and terrain above water, vehicles as casters, sound.
