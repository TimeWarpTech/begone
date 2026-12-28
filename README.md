# Be Gone

A 3D space game in the browser, built with Babylon.js. Start anywhere on the real Earth, fly to any planet at its real size and distance, and go through the black hole to a second galaxy.

    npm install
    npm run dev

## Keys

| On foot | |
|---|---|
| WASD, mouse, Shift, Space | walk, look, run, jump (hold for jetpack) |
| E or click | board the ship |

| In the ship | |
|---|---|
| W / S, mouse or arrows, A / D, Space / C | faster / slower, steer, roll, up / down |
| **B** | **brake: stop right away** |
| Shift, double-tap and hold | boost, turbo |
| R | warp drive |
| Tab, F | choose a destination, fly there by itself |
| E | land, then get out |
| V, X | cockpit view, safety on/off |

Anywhere: **M** opens the map to find a city and mark it, **T** speeds up time, **Esc** or **P** opens the menu.

## What is real

- Planet sizes, distances, gravity and air. Planet positions and the day/night line come from the date and time.
- Earth's ground shape and satellite photos and buildings stream in while you fly, so they **need an internet connection**. Without it the game uses a coarser built-in map.
- Countries, seas and cities. Buildings have their real position, shape and height from OpenStreetMap. Colours and windows are mostly invented, and unknown heights are guessed.
- Roads, railways, rivers, lakes, parks and runways from OpenStreetMap are painted on the ground, everywhere on Earth. Road widths are typical ones, and bridges lie flat.
- The Earth screen in the menu shows how much is there. Its numbers come from `node tools/coverage.mjs`, which checks the biggest city of each country.
- Space stations and satellites fly at their real heights, tilts and speeds, but not at their live positions.

## Not real

Animals are placed by region in a simplified way. Other planets turn in step with the Earth's day. The second galaxy is invented.

## Credits

- Satellite photos: Sentinel-2 cloudless by EOX IT Services GmbH, https://s2maps.eu (contains modified Copernicus Sentinel data 2016 and 2017), CC BY 4.0
- Elevation: Terrain Tiles on AWS (Mapzen and its data sources), NASA MOLA and LOLA
- Planet maps: Solar System Scope, CC BY 4.0
- Countries, seas and cities: Natural Earth
- Buildings, roads, water and parks: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org/), data from © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL
