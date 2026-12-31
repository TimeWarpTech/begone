# Be Gone

A 3D space game in the browser, built with Babylon.js. Start anywhere on the real Earth, fly to any planet at its real size and distance, and on to the real stars and galaxies: if you can see it, you can go there.

    npm install
    npm run dev

## Put it online

    docker compose up -d --build

The game is then on port 8080 (`PORT=80 docker compose up -d` for another one). The container only serves the finished files and passes on the question for live planes. Behind a public address it needs **https**, or browsers switch off the shared memory the game uses.

## Keys

| On foot | |
|---|---|
| WASD, mouse, Shift, Space | walk, look, run, jump (hold for jetpack) |
| E or click | board the ship, or get in and out of a vehicle |
| **G** | choose a vehicle: car, motorcycle, bicycle, skateboard, boat, plane, helicopter, balloon |

| In the ship | |
|---|---|
| W / S, mouse or arrows, A / D, Space / C | faster / slower, steer, roll, up / down |
| **B** | **brake: hold to stop. In the simulator: air brakes, wheels, or turn and burn in space** |
| Shift, double-tap and hold | boost, turbo |
| + and -, mouse wheel | set your speed in space, hold for much more |
| R | warp drive |
| Tab, F | choose a destination, fly there by itself |
| E | land, then get out |
| V, X, Z | cockpit view, safety on/off, engines off (free fall and orbits) |

On a phone or tablet, upright or sideways: the left thumb moves, the right thumb looks around or steers, and buttons do the rest (`src/core/touch.js`). Added to the home screen, it fills the whole screen.

Anywhere: **1 to 9** picks a place from the list on the right and **J** travels there at once. **M** opens the map (Earth or all of space) to search for anything by name or by kind ("black hole", "galaxies", "other universes", also in Portuguese and Japanese, small typing mistakes are fine), mark a place, fly there or fast travel. **H** shows the keys, **T** speeds up time, **Esc** or **P** opens the menu.

## What is real

- Planet sizes, distances and air.
- The ship can dive in the sea (`src/water/ocean.js`). The sea floor has its real depth, light fades as it does in clear sea water, and pressure and warmth follow the depth. Small bumps and the look of the floor are invented.
- Near the coast, down to 42 m, sand, rocks, corals, weed, fish and jellyfish are on and over the real sea floor in the world itself (`src/water/reefWorld.ts`): you see them through clear water from above, bent by the waves, and the same ones when you dive. From inside the water the coast and the sky stand in the round window overhead (`src/water/dryView.ts`). They are invented, but always the same at the same place. `?noreef` leaves them out, and so does the quality Low.
- With the digger on (N) the ship can go through the Earth and come out on the other side (`src/world/deep.js`). Layers, pressure, gravity and density come from the PREM model, temperatures are estimates. The digger and its shield are invented: no real machine can do this.
- Gravity: each world has its real pull, and it gets weaker with height. You, the vehicles and the ship with its engines off all fall by it, with air drag, and orbits work. While its engines run, the ship holds itself up.
- Planets, dwarf planets, asteroids, Halley's comet and moons stand where they really are at this moment, on their real tilted orbits (`src/world/orbits.js`, checked against JPL Horizons: planets within 0.2°, our Moon within 0.04°, other moons within about 0.5°, Phobos 1°, Miranda 2.5°). Far planets shine as points of light with their real brightness.
- The space map shows the real paths and about 2,100 of the brightest asteroids and icy worlds from JPL's database, each at its real place. Only the distances are squeezed.
- Surfaces of the moons and Pluto are NASA maps. Parts that no spacecraft has photographed have the average colour. Mercury and Venus have their real heights (`tools/usgs-dem.mjs`), measured by MESSENGER every 3.7 km and by Magellan every 9 km; only smaller hills and craters are invented. 8 % of Venus was never measured and is filled in smoothly. Hills and craters of the small worlds are invented, and so is the shape of small asteroids: here they are round.
- Shooting stars come at the real rate for the date, height, speed and brightness. In a yearly shower they all come from its real point among the stars.
- The dark part of a thin Moon glows faintly with light from the Earth, and thin icy clouds make a ring around a bright Moon.
- The options have an action version with invented rocks.
- Every planet and moon turns at its own real speed around its own tilted axis (`src/world/spin.js`, IAU values), so the Moon always shows us the same side and a day on Mars lasts 24.6 hours. For a few small worlds only the length of the day is real, because their axis is not well known.
- Jupiter, Saturn, Uranus and Neptune are flat like the real ones, because they spin so fast: Saturn is 10% wider than tall. Their gravity uses the measured mass and bulge, so it is weaker at the equator than at the poles.
- The ship keeps the speed of the world it leaves (`src/core/frame.js`). Away from everything it goes around the Sun by itself, and the autopilot matches the speed of the place it flies to. High above a planet the ground turns below you.
- Sunlight gets weaker with distance and stronger near the Sun. The drop is softened, because eyes get used to dim light (real sunlight at Pluto is about 1,200 times weaker). Worlds hide the Sun from each other (`src/world/shade.js`): eclipses of the Sun and Moon happen at their real date and place, and moons throw their shadow on Jupiter. The map lists the eclipses of the next five years (`src/world/eclipses.js`, worked out by the game itself) and takes you to a good city at the right minute. The weather of another date is unknown, so there the sky is clear.
- Outside the solar system there are about 10,400 real stars and 10,250 real galaxies at their real distance, with their real size, colour and brightness (`src/space/cosmos.js`, packed by `tools/pack-cosmos.mjs`). The nearest galaxies use measured distances, the others follow from their speed. Point at one and press Q for its name. The space map zooms out from the planets to the edge of what can be seen (`src/ui/cosmosmap.js`).
- You can go inside every galaxy. No catalogue lists its single stars, so they are filled in (`src/space/galaxyStars.js`): as many of each brightness and colour as were counted near the Sun, spread as in galaxies of that kind, with dust in the disc. The same place always has the same stars, and you can fly to each one. In the Milky Way only stars too faint to be seen from home are filled in.
- Ten more real black holes stand where they were measured, from Gaia BH27 (422 light years, found in December 2026) to TON 618 (`src/space/universes.js`).
- The map also leads to four other universes. They are made up, and the game says so.
- Black holes stand in the middle of the large galaxies. About ten have their measured mass, the others are guessed from their galaxy. Light bends around them as it really does, and nothing comes back out.
- Earth's ground shape and satellite photos and buildings stream in while you fly, so they **need an internet connection**. Without it the game uses a coarser built-in map.
- Countries, seas and cities. Buildings have their real position, shape and height from OpenStreetMap, and mapped roof shapes and colours. Other colours and windows are invented, and unknown heights are guessed.
- Names of shops, cafes, schools and hotels hang on the nearest wall of the right building, on the mapped floor.
- Road tunnels can be walked and driven from one mouth to the other, however long they are. Their real course comes from the map; depth, slope and lamps are worked out by the game (`src/city/tunnels.js`).
- Train and metro tunnels have tracks, sleepers and lamps. Mountain tunnels run from one end to the other; metro networks are built one map square at a time. At a real station, a red sign marks the spot where E takes you down to the platform and up again.
- Cars, vans, lorries and buses drive on the real streets: one-way streets, the side of the road of each country, bridges, tunnels, level crossings and rush hours. They stop for you. Each single car, its speed and who goes first at a junction are made up. There are no live traffic jams yet (`src/city/traffic.js`).
- Traffic lights stand where they are mapped, and cars stop at red. When they change is made up, because cities do not publish it (`src/city/lights.js`).
- Options lets you choose the units: speed (km/h, mph, knots, m/s), distance (kilometres, miles, nautical miles), long distances in space (AU, millions, light time) and temperature (`src/core/units.js`).
- Flying has two ways, chosen in Options, Game. Arcade, the normal choice: the ship goes where the nose points, levels itself, brakes hard and takes half the damage (`src/flight/arcade.js`). Simulator: real forces, lift, drag, stalls and fuel (`src/flight`).
- The hangar has five ships: Atlas, Comet (the first ship of the game), Meridian (explorer), Wasp (racer) and Mule (hauler). Each has its own speed, power, turning, brakes and toughness in both ways of flying. The numbers are in `src/ship/fleet.js`, the models in `src/ship/shipModels.js`.
- In space the ship keeps the speed you set, from 100 m/s to 20 million light years a second. Options has the automatic speed too, which grows with the distance to everything. In the air, near the ground and on autopilot it is always automatic.
- The game speaks English, Japanese and Brazilian Portuguese, by the language of the browser or as chosen in the options. The code is written in English; `src/i18n.js` translates what appears on the page with the lists in `src/lang`. A new sentence needs a line in each list. In a development build `__missing` collects the ones without.
- A round map in the corner turns with you (`src/ui/minimap.js`). On the Earth it shows streets, on other worlds the ground and its named places, and above 100 km the space around you. The title menu uses the same big map as the M key.
- Parked cars stand only where OpenStreetMap says that parking is allowed: along streets and in car parks. The cars themselves are made up, and streets without parking data stay empty (`src/city/parked.js`).
- The weather is live: the clouds over the whole Earth come from satellites, and where you are the game shows the real cloud cover, rain, snow, snow on the ground, fog, thunder, wind, warmth and air pressure. Wind pushes parachutes, balloons and planes. No data means no weather. The shapes of small clouds, single drops and where lightning strikes are invented (`src/atmosphere/weather.js`, `src/atmosphere/skyWorker.js`).
- The sky is the real one: 8,920 stars at their true places, the Milky Way, the Sun, the Moon with its true shape, and low, middle and high clouds from the live numbers, at the height where the air turns to cloud. Moonlight, red evenings, a rainbow when sun and rain meet, a ring around the Sun in ice clouds. Climb and the blue thins out until you see space.
- The Milky Way is NASA's map made from 1.7 billion measured stars, with its real dark clouds and the two Magellanic Clouds. The colours are made paler, because the eye sees hardly any colour in the dark.
- How many stars you see is worked out from all light in the sky together (`src/space/nightsky.js`): dusk, the Moon and the cities. Over Tokyo that is a few dozen, in the desert thousands, and at a full Moon the Milky Way is gone. Venus comes first in the evening, then the brightest stars, then the rest. City light comes from NASA's picture of the Earth at night (`tools/pack-glow.mjs`), with its strength set by eye to known values of big cities. The options can switch it off.
- The sea ice is the real one, measured every day by satellites, at both poles. Where the sea is half covered, half of it is broken plates of ice, and you can walk, drive and land on them. The shape of each plate is invented. The ice drifts with the live current and 2 % of the live wind, and takes you, your ship and your vehicles along. The maps show it too.
- Real ocean currents carry boats and swimmers. In the Gulf Stream off Florida that is more than 1 m/s.
- Live desert dust and smog colour the air and shorten the view. Thunderstorms have lightning and hail, rain leaves puddles. Where lightning strikes is chance; that there is a storm is real.
- Freight trains run on the real main lines, up to 19 cars long, with containers, tanks, coal or vans. They come more often where the map shows tracks to factories and ports. When they come and what they carry is invented, because there is no free live data for the whole world.
- Stations are open halls: where real tracks run into a building, it stands on pillars and the trains drive in under its roof. The platforms have their real shapes and you can walk on them. Platforms of raised lines stand up on pillars, level with the bridge. The platform height (55 cm), the pillars and the height of the opening are guessed, because the map does not give them. Bridges are 6.5 m high, and 5 m more for each bridge below them.
- You never start in a river or a lake. If the map arrives late, the ship and you are moved to dry land.
- Trains run on the real tracks, above ground and below, over the real bridges, through tunnels, and stop at the real stations. E gets you on and off while the doors are open. At a raised station, E at the sign takes you up. Lines, colours, times and speeds are not the real ones, and the freight is made up too (`src/city/rails.js`, `src/city/trains.js`).
- Trams run on the real street tracks and stop at the real, named stops. They brake for cars, and cars wait for them or move aside. They all look the same, and they do not follow the traffic lights.
- Streets and passages that go through a building have a real opening in its walls, with side walls and a ceiling (`src/city/gates.js`).
- Single trees, street lamps, traffic lights, benches, bins, post boxes, hydrants, bollards, fountains and bus stops stand where they are mapped. They arrive a few seconds after you land.
- Roofs near you have the colour of the real roof on the satellite photo. Walls have the mapped colour; where the map has none but enough neighbours do, a building gets the colour of one of them (`src/city/cityBuild.js`).
- The free ground heights also measured roofs and treetops in most countries. `src/world/ground.js` takes those bumps off flat land. Something very tall on flat land goes only if OpenStreetMap has a building or a pier there, so real sea rocks stay.
- Roads, railways, rivers, lakes, parks and runways from OpenStreetMap are painted on the ground, everywhere on Earth. Road widths are typical ones, and bridge heights are guessed, except for the famous bridges below.
- Fourteen famous bridges have their real shape: Golden Gate, Brooklyn, Manhattan, Verrazzano-Narrows, George Washington, Bay Bridge (west part), 25 de Abril, Bosphorus, Akashi Kaikyō, Humber, Forth Road, Sydney Harbour, Millau and Tower Bridge. Towers, spans, road height and cables use the real numbers; small details are simplified (`src/world/landmarks.js`).
- Eleven landmarks are built in their real shape and size, because the map only has their outline: Eiffel Tower, Tokyo Tower, Statue of Liberty, Pisa, Christ the Redeemer, Sydney Opera House, Taj Mahal, Colosseum, Gateway Arch, London Eye and Stonehenge. They are low-poly, you cannot go up inside them, the London Eye does not turn and Tower Bridge does not open.
- Street names on signs and on the map. Forests and parks are where the map says, but each single tree is invented.
- 1,206 volcanoes from the Smithsonian list, with their height and last eruption. The ones that erupted since 2020 smoke and have lava. The lava's path follows the real slope, but it is not a live eruption.
- Northern and southern lights are live: they show only where NOAA's forecast has them right now, on the night side, and as strong as it says. No data means no lights. The shape of each curtain is invented.
- Tides are live too: the sea rises and falls as it does now at that coast, and the mud flats, salt marshes and beaches drawn in OpenStreetMap fall dry. No free map has the exact shape of the sea bed there, so between low and high water the ground rises evenly (`src/atmosphere/live.js`, `src/world/pixelWorker.js`).
- The Moon and the Sun make the tide (`src/world/tide.js`). From two weeks of the live forecast the game learns how each coast answers their pull, and with that it knows the tide and its currents for any date, also in fast time, and without internet at places you have visited. Three months ahead it is 0.04 to 0.5 m off the official tables at three American ports. Storms and wind also move the sea; those are only in the live forecast. The options can switch the tides off.
- Sea waves have the live height, length, direction and speed for where you are, with the water temperature. Boats and swimmers ride the same waves you see (`src/atmosphere/live.js`). Waves get lower near the shore.
- Land below the sea, like the Netherlands, the Dead Sea shore and Death Valley, is dry. These places are listed in `src/world/terrain.js`, so a small one could be missing.
- Railways lie on banks and in cuttings, made from the real tracks (`src/world/ground.js`), because the free height maps are too coarse to show them.
- Planes are live: every plane you see is really there now, with its flight number, type, size, height and speed, almost everywhere on Earth. The positions come from adsb.lol through the game's own server (see `vite.config.js`), at most every 30 seconds, and the planes fly on with their real speed in between. All are painted white, and you cannot touch or board them. Where nobody receives their signal, none are shown.
- In Finland the trains above ground are the real ones: each has its real GPS position, speed, number, stops and direction right now, passenger trains also their real length, and you can ride them (`src/city/liveTrains.js`). GPS cannot tell two tracks side by side apart, so the exact track can be wrong. The look of the trains and the length of freight trains are invented. When there is no data, no trains run there. The Helsinki metro and the trams are still made up, like the trains in all other countries.
- Ships are live too, but only around Finland and in the Baltic, because no other free source covers more (`src/city/movers.js`).
- The Space Station, Tiangong, Hubble and about 840 satellites and rocket stages are where they really are now (`src/space/satellites.js`). Orbits come from CelesTrak, asked for at most twice a day. Bright ones cross the night sky as moving lights. More than 20 days from today their places are only plausible; without internet the stations circle on a rough path.
- The storms of the other planets (`src/space/storms.js`) follow measurements. Jupiter: the Great Red Spot turns once in about 5 days, 1 + 8 cyclones circle the north pole and 1 + 5 the south pole, and lightning flashes on the night side. Saturn has its hexagon. The clouds of Venus go round in 4 days. The dark spot of Neptune shows only before 1994. The jet streams move the clouds and push the ship with the same numbers. They are slow in real life: press T to see them move. Not measured there: Saturn's winds at middle latitudes.
- Saturn's great white storms break out on their real dates (1876 to 2010). The one of 2010 has the measured place, drift and size, its tail goes round the planet in 55 days and a blue vortex 12,000 km wide follows it. Titan has storms of methane rain: drops of 9.5 mm fall at 1.6 m/s and leave the ground dark for weeks. The belt of the storms follows the seasons as seen from 2004 to 2023; when and where each one comes is drawn by lot, except for the one of September 2010. Options has "Storm now" for both. From orbit the clouds of a storm are drawn as cameras for infrared light see them: to the eye the haze of Titan would hide them. Near the equator they have the shape of an arrow, like the one of 2010.
- The Sun is boiling plasma: cells of hot gas 1,000 km wide, groups of spots, arches of gas, jets at the rim and flares. It turns faster at its equator, and the number and latitude of the spots follow its real cycle of eleven years. Movement is shown faster than in real life. Options has two views: as a solar telescope sees it, or in its true white
- Fog lies on the ground and thins out upwards, so from the air you see hills and towers stand out of it. Options has three strengths: light (you always see about 3 km), real, and off
- The performance display stands at the bottom right: pictures per second, slowest pictures, graphics card, processor, memory and a graph, each with its own switch. A web page cannot read the load of the computer, so the game's own server (`npm run dev` or `npm run preview`) tells it, and only to a browser on the same computer
- Dust on Mars follows its seasons, with the real planet-wide storms of 2001, 2007 and 2018; later ones are drawn by lot. Options has "Storm now".
- The person (`src/life/person.js`, `src/life/personShape.js`) is 175 cm tall unless you change it (140 to 210 cm), with the average proportions of adults. Eye height, steps, speed and the room needed under a roof follow the height. In the simulator you walk at 1.4 m/s and run at 5.5 m/s, in arcade at 3 and 8.
- Animals stand as high at the shoulder as real ones, and the plane, helicopter and balloon have the size of common real models.
- Named places on other worlds (`src/world/worldplaces.js`) are real: landing sites, craters, volcanoes. The ground there is real on the Moon, Mars, Mercury and Venus, and mostly invented elsewhere.
- Sound follows the real air pressure (`src/core/sound.js`): in space you only hear your own engine through the hull, on Mars almost nothing. Engines and rotors run at a real pace; the sounds themselves are made by the game, not recorded.

## Speed

- Options has four pages (Q and E switch between them, left and right change a line, `src/core/settings.js`):
  - Graphics: Automatic, Low, Medium, High, Ultra or your own mix of resolution, anti-aliasing, textures, ground, objects, city distance, shadows, sky and water, glow, frame limit, field of view, brightness, contrast, sharpening and film effects. Automatic, the normal choice, starts from a guess about your computer and then adapts while you play.
  - World: switches for cars, parked cars, trains, trams, planes, ships, satellites, trees, animals, rain and storms, polar lights, volcanoes, meteors and signs.
  - Game: arcade or simulator, performance display (off, simple, full), small map, places, names, key hints and units.
  - Sound and controls.
- Planet pictures and the exact ground of Mars and the Moon load only when you go there. Far trees are simple shapes, and hidden things cost almost nothing.
- For new features: import from `src/core/babylon.js`, not the whole library; read limits from `Q` in `src/core/quality.js`; do heavy work in a worker; add planet pictures with `lazyMap`.
- `public/models/` holds the sedan and the broadleaf tree. They are downloaded only near a place that shows them (`src/city/realCars.ts`, `src/world/trees.ts`). Both are made by Blender scripts, the car by `tools/models/cobalt/make_cobalt.py` and the tree by `tools/models/tree/make_tree.py`; the command stands at the top of each.
- `node tools/pack-dem.mjs <folder>` packs the raw elevation maps. The game starts with small versions (`_s`, 1/16 of the points) and swaps in the exact ones when the menu is open.

## Not real

Animals are placed by region in a simplified way. Other planets turn in step with the Earth's day. The warp drive is invented: nothing real is faster than light. How a galaxy looks from close by is drawn from its type, and which of its sides is nearer is often a guess. Past the galaxy surveys, about 400 million light years from here, galaxies are made up.

## License

The code of Be Gone has the MIT license, see `LICENSE`. That covers only the code. Maps, pictures, data and fonts come from others and keep their own licenses, listed below.

## Credits

- Satellite orbits: CelesTrak, https://celestrak.org
- Satellite photos: Sentinel-2 cloudless by EOX IT Services GmbH, https://s2maps.eu (contains modified Copernicus Sentinel data 2016 and 2017), CC BY 4.0
- Depths near the coasts: NOAA National Centers for Environmental Information, global DEM mosaic.
- Elevation: Terrain Tiles on AWS (Mapzen and its data sources), NASA MOLA and LOLA, Mercury from MESSENGER and Venus from Magellan (USGS Astrogeology)
- Planet maps: Solar System Scope, CC BY 4.0
- Countries, seas and cities: Natural Earth
- Aurora: OVATION forecast, NOAA Space Weather Prediction Center
- Clouds from space: [Live Cloud Maps](https://github.com/matteason/live-cloud-maps) by Matt Eason, made from EUMETSAT data, new every three hours. It does not see the poles; there the game uses cloud numbers from Open-Meteo.
- Weather, waves and water temperature: [Open-Meteo](https://open-meteo.com), CC BY 4.0. Its free service is for non-commercial use, up to 10,000 calls a day; a game that makes money needs their paid plan. Dust and smog: the same service, with data from the Copernicus Atmosphere Monitoring Service.
- Sea ice: NASA GIBS, GHRSST MUR25 sea ice concentration, new every day, https://earthdata.nasa.gov/gibs
- Ocean currents: Open-Meteo, as above
- Stars: [HYG database](https://github.com/astronexus/HYG-Database) by David Nash, CC BY-SA 4.0. `public/tex/stars.bin` is made from it and has the same licence.
- Milky Way: [Deep Star Maps 2020](https://science.nasa.gov/svs/deep-star-maps-2020/), NASA's Scientific Visualization Studio, with star data from ESA/Gaia/DPAC, Hipparcos and Tycho. `public/tex/milkyway.jpg` is made from it with `tools/pack-milkyway.mjs`.
- City light in the sky: NASA's picture of the Earth at night
- Galaxies: [OpenNGC](https://github.com/mattiaverga/OpenNGC) by Mattia Verga, CC BY-SA 4.0. `public/data/cosmos.bin` and `cosmos.json` are made from it and from the HYG database and have the same licence.
- Volcanoes: Global Volcanism Program, Smithsonian Institution, https://volcano.si.edu
- Buildings, roads, water and parks: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org/), data from © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL
- Street details and roof shapes: the same data, asked from [overpass.private.coffee](https://overpass.private.coffee) and [VK Maps](https://maps.vk.com/osm/tools/overpass/), two shared servers open to any project. Each piece of the map is asked once and kept in the browser for 90 days. If the game gets many players, run your own Overpass server and put it in `src/city/detail.js`.

Seafloor data and their licences: [docs/data-sources.md](docs/data-sources.md).
