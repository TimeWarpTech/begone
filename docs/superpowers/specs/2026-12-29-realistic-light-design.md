# Realistic light, shadows and reflections

## Intent
Make the game more beautiful and physically grounded: light starts at the star with its own colour, crosses layers of gas of known composition, and arrives changed. Then better shadows and reflections. Optimisation and low presets come later, but the game must still build and run at every quality level.

## Approaches considered
- A: derive the hand-typed air coefficients from gas composition and star temperature. Small; Earth looks almost unchanged.
- **B (chosen): A, then spectral precomputed tables with multiple scattering.** Much richer sunsets and twilight; bigger.
- C: hand tuning. Rejected: no real gases.

## Waves
1. New files only, in parallel: `src/air.js`, then tables in `src/airTables.js` + `src/airWorker.js`.
2. Integrate into `bodies.js`, `shaders.js`, `main.js`, `shade.js`, `cosmos.js`.
3. Shadows: cloud shadows, then terrain self-shadow.
4. Reflections: shared sky colour for a reflected direction (water, puddles, windows), then ship and vehicles.

## Contract (wave 1)
`src/air.js`: pure ES module, no Babylon or DOM imports, usable in a worker and in Node.
- `WAVELENGTHS`: sample wavelengths in nm, 380 to 730.
- `starSpectrum(T)`: relative spectral radiance at each sample.
- `toRGB(spectrum)`: linear sRGB via CIE 1931 colour matching.
- `starColor(T)`: linear RGB, exactly [1,1,1] for the Sun (5772 K), largest channel kept sensible for very hot and cool stars.
- `GASES`: per gas, molar mass, Rayleigh cross section by wavelength, absorption cross section by wavelength (CH4, O3, CO2 where it matters in the visible).
- `AIRS[name]`: for Venus, Earth, Mars, Jupiter, Saturn, Uranus, Neptune: `{ gases: { N2: fraction, ... }, P (Pa at reference level), T (K), g, layers }` where extra layers (ozone, haze) carry their own height profile.
- `coefficients(name)`: `{ ray: [r,g,b] per km, HR: km, abs: [r,g,b] per km of the absorbing layer }`. Earth `ray` must come out close to today's [0.0058, 0.0135, 0.0331] and HR close to 8.4.
- Aerosols (`mie`, `ext`, `HM`, `g`) stay hand data in `bodies.js`.

`src/airTables.js` + `src/airWorker.js`: compute, per world, a transmittance table and a multiple scattering table (Hillaire 2020 style), integrated over `WAVELENGTHS` or in wavelength groups, returned as transferable Float32Array RGBA with documented texture parameterisation and matching GLSL lookup functions.

## Refraction (added by the user)
- `src/air.js` also exports `refractivity(name, wavelength)`: n - 1 of the gas mixture at the reference level (P, T).
- Integration bends the light near the horizon: the Sun looks flattened, stays visible a little after its geometric set, and red, green and blue set at slightly different moments (green flash). Real Earth value at the horizon: about 34 arcminutes. Sunlight reaching the ground and the shadow of a world follow the same bending.

## Distant light (added by the user)
- `src/redshift.js` (new, pure): cosmological redshift and dimming for galaxies (z from distance with Hubble's law, spectrum shifted then turned to RGB), and dust reddening for distant stars of our galaxy. Galaxies and stars near us look unchanged. Catalogue star colours are already observed colours, so dust must not be counted twice from the point they were seen from.

## Must keep working
- Eclipses: the Moon in front of the Sun still darkens ground and sky (`ecl` in `shaders.js`, `free` in `shade.js`).

## Rules
- Keep the existing code style (dense, short comments in simple English).
- A test mode `?star=<kelvin>` changes the Sun's temperature so red and blue light can be seen.
- Tests run with `node --test` on files in `test/`; no new dependencies.
- No git commits.
