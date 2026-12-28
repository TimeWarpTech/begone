// The small things the ready-made map leaves out (single trees, lamps, benches, roof shapes), asked straight from OpenStreetMap.
// Each piece of the map is asked for once and then kept on this computer, because these free servers are shared by everyone.
// Do not add overpass-api.de here: its rules ask games not to use it.
const SERVERS = ['https://overpass.private.coffee/api/interpreter', 'https://maps.vk.com/osm/tools/overpass/api/interpreter'], KEEP = 90 * 864e5, MOST = 500;
const TAGS = 'natural,highway,amenity,emergency,barrier,height,leaf_type,"roof:shape","roof:height","roof:colour","roof:direction","roof:orientation","roof:levels"';
const Z = 14, corner = (x, y) => { const n = 2 ** Z; return [x / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI]; }, key = (x, y) => `/osm-detail/2/${x}/${y}`, box = globalThis.caches?.open('osm-detail').catch(() => null);
const query = (x, y) => { const [w, n] = corner(x, y), [e, s] = corner(x + 1, y + 1); return `[out:csv(::type,::lat,::lon,${TAGS};false;"|")][timeout:30][bbox:${[s, w, n, e].map((v) => v.toFixed(6))}];(node[natural=tree];node[highway~"^(street_lamp|traffic_signals|bus_stop)$"];node[amenity~"^(bench|waste_basket|post_box|fountain)$"];node[emergency=fire_hydrant];node[barrier=bollard];);out;(way[building]["roof:shape"];way["building:part"]["roof:shape"];relation[building]["roof:shape"];relation["building:part"]["roof:shape"];);out center;make end highway="end";out;`; };

export class Detail {
  constructor() { this.busy = false; this.wait = 0; this.fails = 0; }
  /** What is already saved on this computer, or null. */
  async saved(x, y) { const c = await box, r = await c?.match(key(x, y)).catch(() => null); return r && Date.now() - r.headers.get('x-time') < KEEP ? r.text() : null; }
  get ready() { return !this.busy && performance.now() > this.wait; }
  /** Asks the servers, one request at a time. Returns null when none of them has time. */
  async ask(x, y) {
    this.busy = true;
    try {
      for (const url of SERVERS) try {
        const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query(x, y) }), signal: AbortSignal.timeout(45000) }); if (!r.ok) throw new Error(r.status); const text = await r.text(); if (!/^end\|/m.test(text)) throw new Error('busy'); // the last line proves that the answer is whole
        this.fails = 0; this.wait = performance.now() + 1500; const c = await box; if (c) { await c.put(key(x, y), new Response(text, { headers: { 'x-time': Date.now() } })).catch(() => {}); const all = await c.keys(); for (const k of all.slice(0, Math.max(0, all.length - MOST))) c.delete(k); } return text;
      } catch (e) { if (import.meta.env.DEV) console.info('Street details:', new URL(url).host, e.message); }
      this.wait = performance.now() + Math.min(600, 20 * 2 ** this.fails++) * 1000; return null;
    } finally { this.busy = false; }
  }
}
