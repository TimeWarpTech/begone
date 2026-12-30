// Dwarf planets, asteroids, a comet and the larger moons. Sizes and gravity from JPL; colours are close to the real ones. Where `map` is missing, no free picture of the surface exists and the ground is invented.
const rock = (name, R, gravity, colour, surfaceT, facts, o = {}) => ({ name, type: 'rock', small: true, R, gravity, rock: colour, glint: colour, terrain: 'small', seed: 100 + name.length * 7 + name.charCodeAt(0), sat: 1, gain: 1, surfaceT, facts, ...o });
const moon = (of, map, ...a) => rock(...a, { moonOf: of, map: map ? a[0].toLowerCase() : undefined });
const dwarf = (map, ...a) => rock(...a, { map: map ? a[0].toLowerCase() : undefined });
const thin = (T, P, M, ray, top, HR) => ({ air: (h) => { const p = P * Math.exp(-h / (HR * 1000)); return { T, P: p, rho: p * M / (8.314 * T) }; }, atmo: { ray, HR, mie: [0, 0, 0], ext: [0, 0, 0], HM: 5, g: 0.6, top, amb: [0.02, 0.022, 0.03] } });
export const SMALL_WORLDS = [
  moon('Mars', 1, 'Phobos', 11080, 0.0058, '#6b625a', [160, 270], 'It circles Mars three times a day and comes closer every year. In about 50 million years it will break apart.'),
  moon('Mars', 1, 'Deimos', 6200, 0.0025, '#7a7064', [160, 270], 'So little gravity that a good jump would take you away for ever.'),
  moon('Jupiter', 1, 'Io', 1821490, 1.8, '#e3d06a', [90, 130], 'The most volcanic place in the solar system, with about 400 active volcanoes.'),
  moon('Jupiter', 1, 'Europa', 1560800, 1.31, '#d8cdb8', [50, 125], 'Under its ice there is probably an ocean with more water than all seas on Earth.'),
  moon('Jupiter', 1, 'Ganymede', 2631200, 1.43, '#9c9184', [70, 150], 'The largest moon of all, larger than Mercury.'),
  moon('Jupiter', 1, 'Callisto', 2410300, 1.24, '#6a6058', [80, 165], 'One of the oldest surfaces known, full of craters.'),
  moon('Saturn', 1, 'Enceladus', 252100, 0.113, '#f7fafc', [33, 145], 'White ice. Water from a hidden ocean shoots into space at its south pole.'),
  moon('Saturn', 1, 'Rhea', 763500, 0.264, '#cfccc6', [53, 99], 'Saturn’s second largest moon, a ball of ice and rock.'),
  { ...moon('Saturn', 0, 'Titan', 2574760, 1.35, '#8a5f2c', [94, 94], 'Thicker air than on Earth, and lakes of liquid methane. With wings on your arms you could fly here.'),
    air: (h) => { const T = h < 40000 ? 94 - h / 40000 * 23 : 71 + Math.min(100, (h - 40000) / 1500), P = 146700 * Math.exp(-h / 20000); return { T, P, rho: P * 0.0278 / (8.314 * T) }; },
    atmo: { ray: [0.0012, 0.0014, 0.0016], HR: 21, mie: [0.0085, 0.0046, 0.0011], ext: [0.0195, 0.0175, 0.0155], HM: 28, g: 0.6, top: 260, amb: [0.3, 0.17, 0.05], under: [1, 0.62, 0.24] } },
  moon('Saturn', 1, 'Iapetus', 734300, 0.224, '#8d7f6c', [90, 130], 'One half is dark as coal, the other bright as snow.'),
  moon('Uranus', 1, 'Miranda', 235800, 0.077, '#a9a9a9', [60, 86], 'It has the highest known cliff, about 20 km. Only its southern half has ever been photographed.'),
  moon('Uranus', 1, 'Titania', 788900, 0.365, '#a89f98', [60, 89], 'The largest moon of Uranus. One spacecraft passed by, in 1986.'),
  moon('Uranus', 1, 'Oberon', 761400, 0.354, '#9a8f8a', [60, 80], 'The outermost large moon of Uranus.'),
  moon('Neptune', 1, 'Triton', 1352600, 0.781, '#d9c9bf', [38, 38], 'It goes around Neptune the wrong way, so it was probably captured. Nitrogen shoots out of its ice.'),
  { ...dwarf(1, 'Pluto', 1188300, 0.62, '#c9a98c', [33, 55], 'A year here takes 248 of ours. The bright heart is a plain of frozen nitrogen.'), ...thin(40, 1, 0.028, [0.00002, 0.00005, 0.00013], 120, 50) },
  moon('Pluto', 1, 'Charon', 606000, 0.289, '#9b9792', [40, 55], 'Half as wide as Pluto. The two always show each other the same face.'),
  dwarf(0, 'Ceres', 469700, 0.284, '#5f5b57', [110, 235], 'The largest body between Mars and Jupiter, and a dwarf planet. It has bright spots of salt.'),
  dwarf(0, 'Vesta', 261400, 0.253, '#8f8880', [85, 255], 'The brightest asteroid. A crash long ago took a piece out of its south pole.'),
  dwarf(0, 'Pallas', 256500, 0.207, '#73706c', [100, 260], 'A large asteroid on a steep path.'),
  dwarf(0, 'Hygiea', 203600, 0.169, '#55514d', [100, 240], 'The fourth largest asteroid, and almost perfectly round.'),
  dwarf(0, 'Eros', 8420, 0.0063, '#9a8468', [100, 370], 'The first asteroid a spacecraft landed on, in 2001. The real one is shaped like a potato.'),
  dwarf(0, 'Bennu', 242, 0.000083, '#4a4846', [200, 390], 'A heap of loose rubble, 490 m wide. A probe brought some of it to Earth in 2023.'),
  dwarf(0, 'Ryugu', 448, 0.00015, '#4c4844', [200, 370], 'Shaped like a spinning top. A Japanese probe brought samples home in 2020.'),
  dwarf(0, 'Haumea', 715000, 0.35, '#dcdcda', [32, 50], 'It spins once in four hours. The real one is stretched like an egg, and has a ring.'),
  dwarf(0, 'Makemake', 714000, 0.4, '#c08a6a', [30, 45], 'A reddish dwarf planet beyond Pluto.'),
  dwarf(0, 'Eris', 1163000, 0.82, '#e6e4e0', [30, 55], 'As large as Pluto but much further out. Its discovery made Pluto a dwarf planet.'),
  dwarf(0, 'Halley', 5500, 0.0004, '#3c3834', [30, 50], 'The famous comet, now a dark frozen lump beyond Neptune. It comes back in July 2061.'),
];
