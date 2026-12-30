# Studies behind the sea of the game

Citations as written in the source code (2026-12-30). Only authors and years are given where the code gives only that; the texts were not checked again when this list was made.

## Waves and surf (`src/water/oceanWaves.ts`, `surf.ts`, `breaker.ts`)
- Airy, linear wave theory: dispersion, orbits, shoaling
- Fenton & McKee 1990: wavelength
- Eikonal equation: refraction
- McCowan 1894 (H/h = 0.78) and Miche 1944 (H/L = 0.142 tanh kh): when a wave breaks
- Battjes 1974, Iribarren number: kind of breaker
- Pierson & Moskowitz: wave spectrum
- Stelling & Duinmeijer 2003: swash on the beach (shallow water)
- Kleefman et al. 2005: volume-keeping limiter
- Manning: friction on the bed
- Selle et al. 2008: foam and vorticity
- The shape of a wave near breaking is fitted by eye, not a solution of the flow

## Surface (`src/water/water.ts`)
- Cox & Munk 1954: roughness of the sea by wind
- Kelvin: pattern of a wake
- Fresnel and Snell: reflection, refraction, Snell's window

## Light in the water (`src/underwater/`)
- Pope & Fry 1997, Applied Optics 36:8710: absorption of pure water
- Morel 1974: scattering of sea water
- Morel & Prieur 1977, Maritorena et al. 1994, Lee et al. 1998: colour of deep and shallow water
- Bricaud et al. 1981: dissolved yellow matter
- Gordon & Morel 1983 and Petzold 1972: particles and backscatter
- Bricaud et al. 1995: plankton pigments (the three numbers per colour are approximate, written from memory in the code)
- Henyey-Greenstein: direction of scattering

## Shore and sea floor
- Dean: beach profile near the shore (`src/world/coast.ts`); the sand bars are invented
- PREM: inside of the Earth (`src/world/deep.ts`)
- Runions et al. 2007, space colonisation: shape of corals (`src/underwater/flora.ts`)

## Live data
- Open-Meteo: waves, swell, water temperature, sea level, currents
- NOAA NCEI: depths near the coasts
- Seafloor grids and their licences: [data-sources.md](data-sources.md)
