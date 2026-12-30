// Follows real road and railway tunnels from one mouth to the other, across as many pieces of the map as needed.
// Metro networks are too big for that: they are built one map square at a time.
import { cutLine, EXT, viaducts, Z } from '#world/tile.ts';
import { addTo, along, metresPerUnit, must } from './geometry.ts';
import type {
  CarEdge,
  CarsReply,
  MapProps,
  MapStop,
  Pair,
  SquareRequest,
  SurfaceReply,
  TunnelData,
  TunnelEdge,
  TunnelReply,
} from './types.ts';
import { layersOf, tileBytes } from './vectorTiles.ts';

/** One stretch of road or railway as the map has it, cut at the borders of its square. */
type Road = {
  cls: string;
  one: number;
  ramp: boolean;
  no: boolean;
  w: number;
  rail: boolean;
  metro: boolean;
  sub?: string;
  kind: string;
  layer: number;
  x: number;
  y: number;
  cut0: boolean;
  cut1: boolean;
  p: Pair[];
  src?: Road;
};
type Square = Road[] & { stops: MapStop[]; spurs?: number; town?: boolean };
type Junction = { k: string; p: Pair; e: Way[]; cut: boolean };
type Way = {
  a: Junction;
  b: Junction;
  p: Pair[];
  w: number;
  kind: string;
  layer: number;
  x: number;
  y: number;
  metro: boolean;
  src: Road;
};
type Graph = { nodes: Map<string, Junction>; edges: Way[] };
type Group = { E: Way[]; V: Set<Junction> };
type Border = { p: Pair; k: string; kind: string; x: number; y: number; met?: boolean };
const N = 2 ** Z,
  WIDE: Record<string, number> = {
    motorway: 12,
    trunk: 11,
    primary: 11,
    secondary: 10,
    tertiary: 8.5,
    minor: 6.5,
    busway: 6.5,
    service: 5,
  },
  RAILS: Record<string, number> = { rail: 5.2, transit: 4.8 },
  MOST = 24,
  MOST_RAIL = 64,
  KNOTS = 260,
  STOPS = /^(subway|station|halt|light_rail|tram_stop)$/,
  cache = new Map<number, Promise<Square>>();

/** The roads of one square, in units counted over the whole world. */
function roads(url: string, x: number, y: number): Promise<Square> {
  const k = x * N + y;
  let p = cache.get(k);
  if (p) return p;
  p = (async (): Promise<Square> => {
    const bytes = await tileBytes(url, x, y),
      none: Road[] = [];
    if (!bytes) return Object.assign(none, { stops: [] });
    const b = new Uint8Array(bytes),
      layers = layersOf(b),
      L = layers.transportation,
      out: Square = Object.assign(none, { stops: [], spurs: 0, town: b.length > 130000 }),
      raised = viaducts(L, metresPerUnit(y));
    for (let i = 0; L && i < L.length; i++) {
      const f = L.feature(i),
        P: MapProps = f.properties,
        cls = P.class ?? '',
        rail = !!RAILS[cls],
        w = WIDE[cls] ?? RAILS[cls];
      if (P.class === 'rail' && P.service === 'spur') out.spurs = must(out.spurs, 'the count of spurs') + 1;
      if (!w || f.type !== 2 || (rail && (P.service === 'yard' || P.service === 'spur'))) continue;
      for (const l of f.loadGeometry())
        for (const q of cutLine(l))
          out.push({
            cls,
            one: P.oneway ?? 0,
            ramp: !!P.ramp,
            no: P.access === 'no' || P.access === 'private',
            w: rail ? w : w * (P.ramp ? 0.65 : 1) + (P.brunnel === 'tunnel' ? 1 : 0),
            rail,
            metro: P.class === 'transit',
            sub: P.subclass,
            kind: P.brunnel ?? (rail && raised(l) ? 'bridge' : ''),
            layer: P.layer ?? 0,
            x,
            y,
            cut0: q.cut0,
            cut1: q.cut1,
            p: q.p.map((a): Pair => [x * EXT + a.x, y * EXT + a.y]),
          });
    }
    for (let i = 0, S = layers.poi; S && i < S.length; i++) {
      const f = S.feature(i),
        P: MapProps = f.properties,
        name = P['name:latin'] ?? P.name;
      if (P.class !== 'railway' || !STOPS.test(String(P.subclass)) || !name) continue;
      const q = f.loadGeometry()[0][0];
      if (q.x >= 0 && q.y >= 0 && q.x < EXT && q.y < EXT)
        out.stops.push({
          name,
          metro: P.subclass === 'subway',
          light: P.subclass === 'light_rail',
          tram: P.subclass === 'tram_stop',
          p: [x * EXT + q.x, y * EXT + q.y],
        });
    }
    return out;
  })();
  p.catch(() => cache.delete(k));
  cache.set(k, p);
  if (cache.size > 120) cache.delete(cache.keys().next().value as number);
  return p;
}
const id = (p: Pair) => `${Math.round(p[0])},${Math.round(p[1])}`;
/** Splits roads where they meet, and joins the ends that were cut at a border. */
function graph(lines: Road[]): Graph {
  const uses = new Map<string, number>(),
    nodes = new Map<string, Junction>(),
    edges: Way[] = [],
    cuts: Border[] = [];
  for (const l of lines)
    for (const p of l.p) {
      const k = id(p);
      uses.set(k, (uses.get(k) ?? 0) + 1);
    }
  const node = (p: Pair, cut: Road | null) => {
    let k = id(p);
    if (cut) {
      const c = cuts.find(
        (c) => c.kind === cut.kind && (c.x !== cut.x || c.y !== cut.y) && Math.hypot(c.p[0] - p[0], c.p[1] - p[1]) < 4,
      );
      if (c) {
        c.met = true;
        k = c.k;
      } else cuts.push({ p, k, kind: cut.kind, x: cut.x, y: cut.y });
    }
    let n = nodes.get(k);
    if (!n) {
      n = { k, p, e: [], cut: false };
      nodes.set(k, n);
    }
    return n;
  };
  for (const l of lines) {
    let from = 0;
    for (let i = 1; i < l.p.length; i++) {
      const last = i === l.p.length - 1;
      if (!last && (uses.get(id(l.p[i])) ?? 0) < 2) continue;
      const p = l.p.slice(from, i + 1),
        a = node(p[0], from === 0 && l.cut0 ? l : null),
        b = node(p[p.length - 1], last && l.cut1 ? l : null);
      from = i;
      if (a === b) continue;
      const e: Way = { a, b, p, w: l.w, kind: l.kind, layer: l.layer, x: l.x, y: l.y, metro: l.metro, src: l.src ?? l };
      a.e.push(e);
      b.e.push(e);
      edges.push(e);
    }
  }
  for (const c of cuts) if (!c.met) must(nodes.get(c.k), 'the junction at a border').cut = true;
  const rim = (v: number) => Math.abs(v / EXT - Math.round(v / EXT)) < 1e-4;
  for (const n of nodes.values()) if (n.e.length < 2 && (rim(n.p[0]) || rim(n.p[1]))) n.cut = true; // a road may also end exactly on the border
  return { nodes, edges };
}
function groups(G: Graph, x: number, y: number) {
  const seen = new Set<Way>(),
    out: Group[] = [];
  for (const s of G.edges) {
    if (s.kind !== 'tunnel' || s.x !== x || s.y !== y || seen.has(s)) continue;
    const E: Way[] = [],
      V = new Set<Junction>(),
      todo = [s];
    seen.add(s);
    for (let e = todo.pop(); e; e = todo.pop()) {
      E.push(e);
      for (const n of [e.a, e.b]) {
        V.add(n);
        for (const o of n.e)
          if (o.kind === 'tunnel' && !seen.has(o)) {
            seen.add(o);
            todo.push(o);
          }
      }
    }
    out.push({ E, V });
  }
  return out;
}
/** The squares on the other side of the borders where these tunnels are cut off. */
function beyond(list: Group[], have: Map<number, unknown>) {
  const next = new Map<number, Pair>();
  for (const g of list)
    for (const n of g.V) {
      // the open road outside is needed too, so look a little past every border
      if (!n.cut) continue;
      const fx = n.p[0] / EXT,
        fy = n.p[1] / EXT,
        near = (v: number) => Math.abs(v - Math.round(v)) < 0.002,
        across: (Pair | null)[] = [
          near(fx) ? [Math.round(fx), Math.floor(fy)] : null,
          near(fx) ? [Math.round(fx) - 1, Math.floor(fy)] : null,
          near(fy) ? [Math.floor(fx), Math.round(fy)] : null,
          near(fy) ? [Math.floor(fx), Math.round(fy) - 1] : null,
        ];
      for (const [a, b] of across.filter((q) => q !== null)) {
        const k = a * N + b;
        if (a >= 0 && b >= 0 && a < N && b < N && !have.has(k)) next.set(k, [a, b]);
      }
    }
  return next;
}
const only = async (rail: boolean, url: string, x: number, y: number) =>
    (await roads(url, x, y)).filter((l) => l.rail === rail),
  perUnit = (y: number) => (40075017 * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / N))))) / N / EXT;
async function rails({ url, x, y }: SquareRequest): Promise<TunnelReply> {
  const own = await only(true, url, x, y),
    stops = (await roads(url, x, y)).stops.filter((s) => !s.tram);
  if (!own.some((l) => l.kind === 'tunnel')) return { list: [], stops: [] };
  // Mountain tunnels: follow each one to both ends. A metro, or a web that does not end, is left for later.
  const done = new Set<Road>(),
    out: TunnelData[] = [];
  for (const seed of groups(graph(own), x, y)) {
    const src = new Set(seed.E.map((e) => e.src));
    if ([...src].some((l) => done.has(l))) continue;
    const have = new Map([[x * N + y, own]]);
    let G: Graph | null = null,
      g: Group | null | undefined = seed;
    while (g) {
      if (g.E.length > KNOTS || g.E.some((e) => e.metro)) {
        g = null;
        break;
      }
      const next = beyond([g], have);
      if (!next.size) break;
      if (have.size + next.size > MOST_RAIL) {
        g = null;
        break;
      }
      await Promise.all([...next].map(async ([k, [a, b]]) => have.set(k, await only(true, url, a, b))));
      G = graph([...have.values()].flat());
      g = groups(G, x, y).find((q) => q.E.some((e) => src.has(e.src)));
    }
    if (g && G === null && ![...g.V].some((n) => n.e.some((e) => e.kind !== 'tunnel'))) g = null;
    if (!g) continue;
    const [T] = pack([g], y, 'r', 170, () => true);
    if (!T) continue;
    for (const e of g.E) done.add(e.src);
    out.push(T);
  }
  if (own.every((l) => l.kind !== 'tunnel' || done.has(l))) return { list: out, stops };
  // The rest: this square, with a little of the neighbours so that depths agree at the borders.
  const all = [own];
  await Promise.all(
    [-1, 0, 1].flatMap((a) =>
      [-1, 0, 1].map(async (b) => {
        if (a || b) all.push(await only(true, url, x + a, y + b));
      }),
    ),
  );
  const G = graph(all.flat().map((l) => (l.kind === 'tunnel' && l.layer >= 0 ? { ...l, kind: 'in', src: l } : l))),
    m = perUnit(y),
    mine = (e: Way) => e.x === x && e.y === y && !done.has(e.src),
    list: Group[] = [];
  for (const g of groups(G, x, y)) {
    if (!g.E.some(mine)) continue;
    const far = new Map<Junction, number>(),
      todo: Junction[] = [];
    for (const e of g.E)
      if (mine(e))
        for (const n of [e.a, e.b])
          if (!far.has(n)) {
            far.set(n, 0);
            todo.push(n);
          }
    const E = new Set(g.E.filter(mine));
    for (let n = todo.shift(); n; n = todo.shift()) {
      const d = must(far.get(n), 'the way to a junction');
      if (d > 450) continue;
      for (const e of n.e) {
        if (e.kind !== 'tunnel' || E.has(e)) continue;
        E.add(e);
        let l = 0;
        for (let i = 1; i < e.p.length; i++) l += Math.hypot(e.p[i][0] - e.p[i - 1][0], e.p[i][1] - e.p[i - 1][1]) * m;
        const o = e.a === n ? e.b : e.a;
        if (d + l < (far.get(o) ?? 1e9)) {
          far.set(o, d + l);
          todo.push(o);
        }
      }
    }
    list.push({ E: [...E], V: new Set([...E].flatMap((e) => [e.a, e.b])) });
  }
  return { list: out.concat(pack(list, y, `m${x},${y},`, 170, mine).map((T) => ({ ...T, local: true }))), stops };
}
async function tunnels({ url, x, y }: SquareRequest): Promise<TunnelReply> {
  const have = new Map([[x * N + y, await only(false, url, x, y)]]);
  if (!have.get(x * N + y)?.some((l) => l.kind === 'tunnel')) return { list: [] };
  let list: Group[];
  for (;;) {
    list = groups(graph([...have.values()].flat()), x, y);
    const next = beyond(list, have);
    if (!next.size || have.size >= MOST) break;
    await Promise.all(
      [...next].slice(0, MOST - have.size).map(async ([k, [a, b]]) => have.set(k, await only(false, url, a, b))),
    );
  }
  return { list: pack(list, y, '', 85, () => true) };
}
/** Turns groups into plain numbers for the game, with a ramp of up to `back` metres at each mouth. */
function pack(list: Group[], y: number, name: string, back: number, mine: (e: Way) => boolean) {
  const m = perUnit(y),
    RAMP = back / m,
    out: TunnelData[] = [],
    rail = name !== '';
  for (const g of list) {
    const V = [...g.V],
      at = new Map(V.map((n, i) => [n, i])),
      place = (n: Junction) => must(at.get(n), 'the place of a junction'),
      P = V.map((n) => ({ p: n.p, mouth: false })),
      E: TunnelEdge[] = g.E.map((e) => ({
        a: place(e.a),
        b: place(e.b),
        p: e.p.flat(),
        w: e.w,
        layer: e.layer,
        open: false,
        own: mine(e),
      }));
    let mouths = 0;
    for (const n of V) {
      const open = n.e.filter((e) => e.kind !== 'tunnel');
      if (!open.length) continue;
      mouths++;
      const me = P[place(n)];
      me.mouth = true;
      if (open.length !== 1 || n.e.length !== 2) continue;
      // Walk back along the open road to find room for the ramp, up to the next junction, bridge or tunnel.
      let e: Way | undefined = open[0],
        from: Junction = n,
        left = RAMP;
      const path = [n.p];
      while (e && e.kind === '' && left > 0) {
        const pts: Pair[] = e.a === from ? e.p : [...e.p].reverse(),
          to: Junction = e.a === from ? e.b : e.a,
          tunnel = to.e.some((o) => o.kind === 'tunnel');
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        let room = Math.min(left, tunnel ? len * 0.48 : len);
        left -= room;
        const whole = room >= len - 1e-6;
        for (let i = 1; i < pts.length && room > 0; i++) {
          const a = pts[i - 1],
            b = pts[i],
            l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (l <= room) {
            path.push(b);
            room -= l;
          } else {
            path.push([a[0] + ((b[0] - a[0]) * room) / l, a[1] + ((b[1] - a[1]) * room) / l]);
            room = 0;
          }
        }
        if (!whole || to.e.length !== 2 || to.cut) break;
        const o: Way | undefined = to.e.find((q) => q !== e);
        from = to;
        e = o;
      }
      if (path.length > 1 && RAMP - left > 6 / m) {
        me.mouth = false;
        P.push({ p: path[path.length - 1], mouth: true });
        E.push({
          a: place(n),
          b: P.length - 1,
          p: path.flat(),
          w: open[0].w + (rail ? 0 : 0.6),
          layer: 0,
          open: true,
          own: n.e.some((q) => q.kind === 'tunnel' && mine(q)),
        });
      }
    }
    if (mouths < 2 && name[0] !== 'm') continue; // garages and other dead ends
    out.push({ rail, key: name + V.map((n) => n.k).sort()[0], nodes: P, edges: E, deep: g.E.some((e) => e.layer < 0) });
  }
  return out;
}
/** The tracks of one square that are not in a tunnel, those of trams too. */
async function surface({ url, x, y }: SquareRequest): Promise<SurfaceReply> {
  const all = await roads(url, x, y),
    G = graph(all.filter((l) => l.rail && l.kind !== 'tunnel')),
    V = [...G.nodes.values()],
    at = new Map(V.map((n, i) => [n, i])),
    place = (n: Junction) => must(at.get(n), 'the place of a junction');
  return {
    nodes: V.map((n) => n.p),
    edges: G.edges.map((e) => ({
      a: place(e.a),
      b: place(e.b),
      p: e.p.flat(),
      metro: e.metro && e.src.sub !== 'tram',
      tram: e.src.sub === 'tram',
      bridge: e.kind === 'bridge',
      slow: /narrow|funicular|preserved/.test(e.src.sub ?? ''),
    })),
    spurs: (all.spurs ?? 0) > 0,
    stops: all.stops.map((s) => ({ ...s, metro: s.metro || s.light })),
  };
}
const CARS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'];
/** The streets of one square for the traffic: junctions, and the pieces between them with their direction. */
async function cars({ url, x, y }: SquareRequest): Promise<CarsReply> {
  const all = await roads(url, x, y),
    L = all.filter((l) => CARS.includes(l.cls) && !l.no).map((l) => ({ ...l, p: l.p.map((q) => q) })),
    G = 64,
    grid = new Map<number, [Road, Pair, Pair][]>(),
    ends = new Map<string, number>(),
    mids = new Map<string, number>(),
    at = (a: number, b: number) => Math.floor(a / G) * 2e6 + Math.floor(b / G);
  for (const l of L)
    for (let i = 1; i < l.p.length; i++) {
      const a = l.p[i - 1],
        b = l.p[i],
        m = Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) / G) * 2) || 1;
      let last: number | undefined;
      for (let z = 0; z <= m; z++) {
        const c = at(a[0] + ((b[0] - a[0]) * z) / m, a[1] + ((b[1] - a[1]) * z) / m);
        if (c === last) continue;
        last = c;
        addTo(grid, c, [l, a, b]);
      }
    }
  // Many side streets end on a bigger one without sharing a point with it; that point is added here.
  const know = new Set<string>();
  for (const l of L)
    for (const [i, q] of l.p.entries()) {
      if (i && i < l.p.length - 1) mids.set(id(q), (mids.get(id(q)) ?? 0) + 1);
      else ends.set(id(q), (ends.get(id(q)) ?? 0) + 1);
    }
  for (const l of L)
    for (const q of [l.p[0], l.p[l.p.length - 1]]) {
      const k = id(q);
      if (know.has(k) || (ends.get(k) ?? 0) + (mids.get(k) ?? 0) > 1) continue;
      know.add(k);
      let best: { e: number; o: Road; b: Pair; t: number } | null = null;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const [o, a, b] of grid.get(at(q[0] + i * 3, q[1] + j * 3)) ?? []) {
            if (o === l) continue;
            const dx = b[0] - a[0],
              dy = b[1] - a[1],
              t = along(a[0], a[1], dx, dy, q[0], q[1]),
              e = Math.hypot(a[0] + dx * t - q[0], a[1] + dy * t - q[1]);
            if (e < 2.5 && (!best || e < best.e)) best = { e, o, b, t };
          }
      if (best) {
        const { o, b } = best;
        const i = o.p.indexOf(b);
        if (i > 0 && id(b) !== k) {
          if (best.t > 0.999 && i === o.p.length - 1) o.p.push(q);
          else {
            const a = o.p[i - 1];
            let n = i;
            const r = (v: Pair) => (v[0] - a[0]) * (b[0] - a[0]) + (v[1] - a[1]) * (b[1] - a[1]);
            while (n > 1 && r(o.p[n - 1]) > r(q)) n--;
            o.p.splice(n, 0, q);
          }
          mids.set(k, 1);
        }
      }
    }
  const nodes = new Map<string, { i: number; p: Pair; cut: boolean }>(),
    edges: CarEdge[] = [],
    node = (q: Pair, cut: boolean) => {
      const k = id(q);
      let n = nodes.get(k);
      if (!n) {
        n = { i: nodes.size, p: q, cut: false };
        nodes.set(k, n);
      }
      if (cut) n.cut = true;
      return n;
    },
    rim = (q: Pair) => [q[0] / EXT, q[1] / EXT].some((v) => Math.abs(v - Math.round(v)) < 1e-4);
  for (const l of L) {
    let from = 0;
    for (let i = 1; i < l.p.length; i++) {
      const last = i === l.p.length - 1,
        k = id(l.p[i]);
      if (!last && !ends.has(k) && !((mids.get(k) ?? 0) > 1)) continue;
      const p = l.p.slice(from, i + 1),
        a = node(p[0], rim(p[0])),
        b = node(p[p.length - 1], rim(p[p.length - 1]));
      from = i;
      if (a !== b || p.length > 3)
        edges.push({
          a: a.i,
          b: b.i,
          p: p.flat(),
          w: l.w,
          c: CARS.indexOf(l.cls),
          one: l.one,
          ramp: l.ramp,
          kind: l.kind,
          layer: l.layer,
        });
    }
  }
  return {
    nodes: [...nodes.values()].map((n): CarsReply['nodes'][number] => [n.p[0], n.p[1], n.cut]),
    edges,
    town: all.town,
  };
}
self.onmessage = async ({ data: q }: MessageEvent<SquareRequest & { id: number }>) => {
  try {
    postMessage({ id: q.id, ...(await (q.cars ? cars : q.surface ? surface : q.rail ? rails : tunnels)(q)) });
  } catch (e) {
    postMessage({ id: q.id, error: String((e as Error).message) });
  }
};
