// The small things the ready-made map leaves out (single trees, lamps, benches, roof shapes), asked straight from OpenStreetMap.
// Each piece of the map is asked for once and then kept on this computer, because these free servers are shared by everyone.
// Do not add overpass-api.de here: its rules ask games not to use it.
const SERVERS = [
    'https://overpass.private.coffee/api/interpreter',
    'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  ],
  KEEP = 90 * 864e5,
  MOST = 500;
const TAGS =
  'natural,highway,amenity,emergency,barrier,height,leaf_type,"roof:shape","roof:height","roof:colour","roof:direction","roof:orientation","roof:levels"';
const Z = 14,
  corner = (x: number, y: number) => {
    const n = 2 ** Z;
    return [(x / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI];
  },
  key = (x: number, y: number) => `/osm-detail/2/${x}/${y}`,
  box = globalThis.caches?.open('osm-detail').catch(() => null);
const query = (x: number, y: number) => {
  const [w, n] = corner(x, y),
    [e, s] = corner(x + 1, y + 1);
  return `[out:csv(::type,::lat,::lon,${TAGS};false;"|")][timeout:30][bbox:${[s, w, n, e].map((v) => v.toFixed(6))}];(node[natural=tree];node[highway~"^(street_lamp|traffic_signals|bus_stop)$"];node[amenity~"^(bench|waste_basket|post_box|fountain)$"];node[emergency=fire_hydrant];node[barrier=bollard];);out;(way[building]["roof:shape"];way["building:part"]["roof:shape"];relation[building]["roof:shape"];relation["building:part"]["roof:shape"];);out center;make end highway="end";out;`;
};

// Where cars may park: along which streets, and the shapes of car parks. Only what is needed is sent, to keep the answer small.
const side = (k: string) =>
    `${k[0]}=t["parking:${k}"],${k[0]}o=t["parking:${k}:orientation"],${k[0]}l=t["parking:lane:${k}"]`,
  parkKey = (x: number, y: number) => `/osm-parking/1/${x}/${y}`;
const parking = (x: number, y: number) => {
  const [w, n] = corner(x, y),
    [e, s] = corner(x + 1, y + 1);
  return `[out:json][timeout:30][bbox:${[s, w, n, e].map((v) => v.toFixed(6))}];way[highway][~"^parking:(lane:)?(both|left|right)$"~"^(yes|lane|street_side|on_kerb|half_on_kerb|shoulder|parallel|diagonal|perpendicular)$"];convert street ::geom=geom(),h=t["highway"],${['both', 'left', 'right'].map(side)};out geom;way[amenity=parking][parking!~"^(underground|multi-storey|rooftop|sheds|carports|garage_boxes)$"];convert park ::geom=geom(),k=t["parking"],o=t["orientation"];out geom;way[amenity=parking_space][parking!~"^(underground|multi-storey|rooftop)$"];convert space ::geom=geom();out geom;`;
};
const whole = (text: string, park?: boolean) => {
  if (!park) return /^end\|/m.test(text);
  try {
    return !JSON.parse(text).remark;
  } catch {
    return false;
  }
}; // a cut-off answer is not used

export class Detail {
  busy = false;
  wait = 0;
  fails = 0;
  /** What is already saved on this computer, or null. */
  async saved(x: number, y: number, park?: boolean) {
    const c = await box,
      r = await c?.match((park ? parkKey : key)(x, y)).catch(() => null);
    return r && Date.now() - Number(r.headers.get('x-time')) < KEEP ? r.text() : null;
  }
  get ready() {
    return !this.busy && performance.now() > this.wait;
  }
  /** Asks the servers, one request at a time. Returns null when none of them has time. */
  async ask(x: number, y: number, park?: boolean) {
    this.busy = true;
    try {
      for (const url of SERVERS)
        try {
          const r = await fetch(url, {
            method: 'POST',
            body: new URLSearchParams({ data: (park ? parking : query)(x, y) }),
            signal: AbortSignal.timeout(45000),
          });
          if (!r.ok) throw new Error(String(r.status));
          const text = await r.text();
          if (!whole(text, park)) throw new Error('busy');
          this.fails = 0;
          this.wait = performance.now() + 1500;
          const c = await box;
          if (c) {
            await c
              .put((park ? parkKey : key)(x, y), new Response(text, { headers: { 'x-time': String(Date.now()) } }))
              .catch(() => {});
            const all = await c.keys();
            for (const k of all.slice(0, Math.max(0, all.length - MOST))) c.delete(k);
          }
          return text;
        } catch (e) {
          if (import.meta.env.DEV) console.info('Street details:', new URL(url).host, (e as Error).message);
        }
      this.wait = performance.now() + Math.min(600, 20 * 2 ** this.fails++) * 1000;
      return null;
    } finally {
      this.busy = false;
    }
  }
}
