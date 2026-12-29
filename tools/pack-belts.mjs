// Makes public/data/belts.bin: the orbits of the brightest real asteroids, Jupiter's Trojans and the worlds beyond Neptune, from JPL's Small-Body Database (public domain).
// Per body 7 numbers (float32): a (AU), e, inclination, node, argument of perihelion, mean anomaly on Julian day 2461402.5, degrees per day.
import fs from 'fs';
const DAY = 2461402.5, out = []; for (const [c, n] of [['MBA', 1400], ['TJN', 260], ['TNO', 520]]) {
  const u = `https://ssd-api.jpl.nasa.gov/sbdb_query.api?fields=epoch,a,e,i,om,w,ma,n&sb-class=${c}&sort=H&limit=${n}`, d = await (await fetch(u, { headers: { 'user-agent': 'map-client/1.0' } })).json(); if (!d.data) throw new Error(JSON.stringify(d).slice(0, 200));
  for (const r of d.data) { const [t, a, e, i, om, w, ma, k] = r.map(Number); if (![t, a, e, i, om, w, ma, k].every(Number.isFinite) || a > 120) continue; out.push(a, e, i, om, w, ((ma + k * (DAY - t)) % 360 + 360) % 360, k); } console.log(c, d.data.length);
}
fs.writeFileSync(new URL('../public/data/belts.bin', import.meta.url), Buffer.from(new Float32Array(out).buffer)); console.log(out.length / 7, 'bodies');
