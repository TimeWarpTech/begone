// Downloads the list of volcanoes active in the last 12,000 years. Run: node tools/volcanoes.mjs
// Source: Global Volcanism Program, Smithsonian Institution, https://volcano.si.edu
import { writeFileSync } from 'node:fs';
const u = 'https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?service=WFS&version=2.0.0&request=GetFeature&typeName=GVP-VOTW:Smithsonian_VOTW_Holocene_Volcanoes&outputFormat=application/json&propertyName=Volcano_Name,Last_Eruption_Year,Country,Primary_Volcano_Type,Elevation,Latitude,Longitude';
const d = await (await fetch(u, { signal: AbortSignal.timeout(40000) })).json(), r = (x) => Math.round(x * 1000) / 1000;
const list = d.features.map(({ properties: p }) => [p.Volcano_Name, r(p.Longitude), r(p.Latitude), p.Elevation, p.Last_Eruption_Year ?? null, p.Country]).filter((v) => Number.isFinite(v[1]) && Number.isFinite(v[2]));
writeFileSync('public/data/volcanoes.json', JSON.stringify(list)); console.log(list.length, 'volcanoes,', list.filter((v) => v[4] >= 2020).length, 'erupted since 2020,', list.filter((v) => v[3] < 0).length, 'under water'); console.log(list.filter((v) => /Etna|Kilauea|Stromboli|Fuji|Sakura|Fuego|Merapi|Erebus|Erta/.test(v[0])));
