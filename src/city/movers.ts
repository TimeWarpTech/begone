// The real planes and ships that are moving right now. Planes: adsb.lol, almost everywhere. Ships: Digitraffic, only around Finland and in the Baltic.
// No data means nothing is shown. Between two answers everything goes on with its real speed and direction.

import {
  Color3,
  type InstancedMesh,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  type Scene,
  Vector3,
  VertexData,
} from '#core/babylon.ts';
import { put } from '#core/i18n.ts';
import { World } from '#core/quality.ts';
import { fmt } from '#core/units.ts';
import type { Ground } from '#types/body.ts';
import { mat, tint } from '#world/models.ts';
import { lonLatOf } from '#world/terrain.ts';
import { must } from './geometry.ts';

type Shape =
  'jet2' | 'jet4' | 'rear' | 'prop2' | 'prop' | 'heli' | 'wheels' | 'cargo' | 'tanker' | 'ferry' | 'boat' | 'sail';
type Model = [name: string, length: number, span: number, shape?: Shape];
type Kind = 'plane' | 'ship';
/** What one report says of a plane or a ship. */
type Report = {
  at: number;
  lon: number;
  lat: number;
  /** Height above the sea, when it is not on the ground or the water. */
  h: number;
  low: boolean;
  v: number;
  /** Which way it points, and which way it goes if that differs. */
  way: number;
  go?: number;
  rate: number;
  climb: number;
  bank: number | null;
  name: string;
  what: string;
  shape: Shape;
  L: number;
  W: number;
  H: number;
  /** How far the middle lies ahead of the antenna. */
  ahead?: number;
};
type Body = InstancedMesh & { shapeName?: Shape };
type Mover = Partial<Report> & {
  id: string;
  kind: Kind;
  off: Vector3;
  pos: Vector3;
  up: Vector3;
  f: Vector3;
  ground: Pick<Ground, 'r' | 'n'> | null;
  mesh: Body | null;
  gear?: InstancedMesh;
  turn: number;
  heard: number;
  d?: Vector3;
  /** Distance from the camera. */
  e?: number;
  now?: number;
  shown?: boolean;
};
/** A report that has arrived. */
type Known = Mover & Report & { d: Vector3 };
/** One that has been placed in the sky or on the sea. */
type Seen = Known & { e: number };
const NAMED: Partial<Record<Shape, string>> = { tanker: 'tanker', ferry: 'passenger ship', cargo: 'cargo ship' };
type Home = { R: number; pos: Vector3; ground(dir: Vector3): Ground };
/** Turns a direction forward and one up into a turn. */
type Look = (f: Vector3, u: Vector3) => Quaternion;

// what the services answer
type Aircraft = {
  hex: string;
  t: string;
  lat?: number | null;
  lon?: number | null;
  seen_pos?: number;
  category?: string;
  alt_baro?: number | 'ground';
  alt_geom?: number;
  true_heading?: number;
  track?: number;
  flight?: string;
  gs?: number;
  track_rate?: number;
  baro_rate?: number;
  geom_rate?: number;
  roll?: number;
  nav_qnh?: number;
};
type Vessel = {
  mmsi: number;
  name?: string;
  shipType?: number;
  referencePointA?: number;
  referencePointB?: number;
  referencePointC?: number;
  referencePointD?: number;
};
type VesselPlace = {
  mmsi: number;
  geometry: { coordinates: [number, number] };
  properties: { timestampExternal: number; heading: number; cog: number; sog: number };
};

const PLANES = '/live/planes',
  SHIPS = 'https://meri.digitraffic.fi/api/ais/v1',
  RAD = Math.PI / 180,
  FT = 0.3048,
  KT = 0.514444;
const EVERY = 30,
  REACH = 60,
  SEE = 90e3,
  SEA = 25e3,
  LAMPS = 400; // seconds between questions, nautical miles asked for, metres you can see planes and ships, lights
// Type code: name, length and span in metres, shape. Real numbers.
const TYPES: Record<string, Model> = {
  A19N: ['Airbus A319neo', 33.8, 35.8],
  A318: ['Airbus A318', 31.4, 34.1],
  A319: ['Airbus A319', 33.8, 35.8],
  A20N: ['Airbus A320neo', 37.6, 35.8],
  A320: ['Airbus A320', 37.6, 35.8],
  A21N: ['Airbus A321neo', 44.5, 35.8],
  A321: ['Airbus A321', 44.5, 35.8],
  A306: ['Airbus A300', 54.1, 44.8],
  A332: ['Airbus A330-200', 58.8, 60.3],
  A333: ['Airbus A330-300', 63.7, 60.3],
  A338: ['Airbus A330-800', 58.8, 64],
  A339: ['Airbus A330-900', 63.7, 64],
  A343: ['Airbus A340-300', 63.7, 60.3, 'jet4'],
  A346: ['Airbus A340-600', 75.4, 63.5, 'jet4'],
  A359: ['Airbus A350-900', 66.8, 64.8],
  A35K: ['Airbus A350-1000', 73.8, 64.8],
  A388: ['Airbus A380', 72.7, 79.8, 'jet4'],
  B712: ['Boeing 717', 37.8, 28.5, 'rear'],
  B737: ['Boeing 737-700', 33.6, 35.8],
  B738: ['Boeing 737-800', 39.5, 35.8],
  B739: ['Boeing 737-900', 42.1, 35.8],
  B37M: ['Boeing 737 MAX 7', 35.6, 35.9],
  B38M: ['Boeing 737 MAX 8', 39.5, 35.9],
  B39M: ['Boeing 737 MAX 9', 42.2, 35.9],
  B744: ['Boeing 747-400', 70.7, 64.4, 'jet4'],
  B748: ['Boeing 747-8', 76.3, 68.4, 'jet4'],
  B752: ['Boeing 757-200', 47.3, 38],
  B753: ['Boeing 757-300', 54.4, 38],
  B762: ['Boeing 767-200', 48.5, 47.6],
  B763: ['Boeing 767-300', 54.9, 47.6],
  B764: ['Boeing 767-400', 61.4, 51.9],
  B772: ['Boeing 777-200', 63.7, 60.9],
  B77L: ['Boeing 777F', 63.7, 64.8],
  B77W: ['Boeing 777-300ER', 73.9, 64.8],
  B788: ['Boeing 787-8', 56.7, 60.1],
  B789: ['Boeing 787-9', 62.8, 60.1],
  B78X: ['Boeing 787-10', 68.3, 60.1],
  MD11: ['MD-11', 61.6, 51.7],
  BCS1: ['Airbus A220-100', 35, 35.1],
  BCS3: ['Airbus A220-300', 38.7, 35.1],
  E170: ['Embraer 170', 29.9, 26],
  E75L: ['Embraer 175', 31.7, 28.7],
  E75S: ['Embraer 175', 31.7, 26],
  E190: ['Embraer 190', 36.2, 28.7],
  E195: ['Embraer 195', 38.7, 28.7],
  E290: ['Embraer E190-E2', 36.2, 33.7],
  E295: ['Embraer E195-E2', 41.5, 35.1],
  E145: ['Embraer 145', 29.9, 20, 'rear'],
  CRJ2: ['CRJ200', 26.8, 21.2, 'rear'],
  CRJ7: ['CRJ700', 32.3, 23.2, 'rear'],
  CRJ9: ['CRJ900', 36.2, 24.9, 'rear'],
  AT72: ['ATR 72', 27.2, 27.1, 'prop2'],
  AT75: ['ATR 72', 27.2, 27.1, 'prop2'],
  AT76: ['ATR 72', 27.2, 27.1, 'prop2'],
  AT45: ['ATR 42', 22.7, 24.6, 'prop2'],
  DH8D: ['Dash 8', 32.8, 28.4, 'prop2'],
  C172: ['Cessna 172', 8.3, 11, 'prop'],
  C152: ['Cessna 152', 7.3, 10.2, 'prop'],
  C182: ['Cessna 182', 8.8, 11, 'prop'],
  C208: ['Cessna Caravan', 11.5, 15.9, 'prop'],
  P28A: ['Piper PA-28', 7.2, 9.2, 'prop'],
  SR22: ['Cirrus SR22', 7.9, 11.7, 'prop'],
  SR20: ['Cirrus SR20', 7.9, 11.7, 'prop'],
  DA40: ['Diamond DA40', 8.1, 11.9, 'prop'],
  PC12: ['Pilatus PC-12', 14.4, 16.3, 'prop'],
  BE20: ['King Air 200', 13.3, 16.6, 'prop2'],
  B350: ['King Air 350', 14.2, 17.7, 'prop2'],
  C25A: ['Citation CJ2', 14.5, 15.2, 'rear'],
  C56X: ['Citation Excel', 15.8, 17, 'rear'],
  C68A: ['Citation Latitude', 19, 22, 'rear'],
  CL35: ['Challenger 350', 20.9, 21, 'rear'],
  CL60: ['Challenger 600', 20.9, 19.6, 'rear'],
  E55P: ['Phenom 300', 15.6, 15.9, 'rear'],
  GLF5: ['Gulfstream V', 29.4, 28.5, 'rear'],
  GLF6: ['Gulfstream G650', 30.4, 30.4, 'rear'],
  GLEX: ['Global Express', 30.3, 28.6, 'rear'],
  EC35: ['Airbus H135', 10.2, 10.2, 'heli'],
  EC45: ['Airbus H145', 13, 11, 'heli'],
  EC30: ['Airbus H130', 10.7, 10.7, 'heli'],
  AS50: ['Airbus H125', 10.9, 10.7, 'heli'],
  A139: ['AW139', 13.8, 13.8, 'heli'],
  A169: ['AW169', 12.7, 12.1, 'heli'],
  B06: ['Bell 206', 11.9, 10.2, 'heli'],
  B407: ['Bell 407', 12.7, 10.7, 'heli'],
  R44: ['Robinson R44', 9, 10.1, 'heli'],
  R22: ['Robinson R22', 6.3, 7.7, 'heli'],
  S76: ['Sikorsky S-76', 13.4, 13.4, 'heli'],
  H60: ['Black Hawk', 15.3, 16.4, 'heli'],
};
// Without a known type, the size class that every plane sends has to do.
const CLASS: Record<string, Model> = {
  A1: ['Small plane', 8, 11, 'prop'],
  A2: ['Small jet', 18, 18, 'rear'],
  A3: ['Airliner', 38, 35],
  A4: ['Airliner', 47, 38],
  A5: ['Large airliner', 64, 61],
  A6: ['Fast jet', 16, 11, 'rear'],
  A7: ['Helicopter', 11, 11, 'heli'],
  B1: ['Glider', 7, 16, 'prop'],
};
const AIRLINES: Record<string, string> = {
  AAL: 'American',
  ACA: 'Air Canada',
  AFR: 'Air France',
  AIC: 'Air India',
  AMX: 'Aeroméxico',
  ANA: 'ANA',
  ANZ: 'Air New Zealand',
  ASA: 'Alaska',
  AUA: 'Austrian',
  AVA: 'Avianca',
  AZU: 'Azul',
  BAW: 'British Airways',
  BEL: 'Brussels Airlines',
  CAL: 'China Airlines',
  CCA: 'Air China',
  CES: 'China Eastern',
  CFG: 'Condor',
  CPA: 'Cathay Pacific',
  CSN: 'China Southern',
  DAL: 'Delta',
  DLH: 'Lufthansa',
  EIN: 'Aer Lingus',
  EJU: 'easyJet',
  ETD: 'Etihad',
  ETH: 'Ethiopian',
  EWG: 'Eurowings',
  EZY: 'easyJet',
  FDX: 'FedEx',
  FIN: 'Finnair',
  GLO: 'GOL',
  IBE: 'Iberia',
  IBS: 'Iberia Express',
  IGO: 'IndiGo',
  ITY: 'ITA Airways',
  JAL: 'Japan Airlines',
  JBU: 'JetBlue',
  JST: 'Jetstar',
  KAL: 'Korean Air',
  KLM: 'KLM',
  LAN: 'LATAM',
  LOT: 'LOT',
  NAX: 'Norwegian',
  PGT: 'Pegasus',
  QFA: 'Qantas',
  QTR: 'Qatar',
  RAM: 'Royal Air Maroc',
  ROU: 'Air Canada Rouge',
  RYR: 'Ryanair',
  SAS: 'SAS',
  SIA: 'Singapore Airlines',
  SVA: 'Saudia',
  SWA: 'Southwest',
  SWR: 'SWISS',
  TAM: 'LATAM',
  TAP: 'TAP',
  THA: 'Thai',
  THY: 'Turkish Airlines',
  TRA: 'Transavia',
  UAE: 'Emirates',
  UAL: 'United',
  UPS: 'UPS',
  VIR: 'Virgin Atlantic',
  VLG: 'Vueling',
  VOZ: 'Virgin Australia',
  WJA: 'WestJet',
  WZZ: 'Wizz Air',
};
const dirOf = (lon: number, lat: number) =>
  new Vector3(
    Math.cos(lat * RAD) * Math.cos(lon * RAD),
    Math.sin(lat * RAD),
    Math.cos(lat * RAD) * Math.sin(lon * RAD),
  );
const heading = (d: Vector3, deg: number) => {
  const e = new Vector3(-d.z, 0, d.x).normalize(),
    n = new Vector3(0, 1, 0).subtractInPlace(d.scale(d.y)).normalize();
  return e.scaleInPlace(Math.sin(deg * RAD)).addInPlace(n.scaleInPlace(Math.cos(deg * RAD)));
};

/** All shapes have length 1 along z and span or width 1 along x, and are stretched to the real size. */
function shapes(scene: Scene): (k: Shape) => Mesh {
  const W = '#eceef0',
    G = '#c3c8ce',
    D = '#2a2f36';
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, c: string) => {
      const m = MeshBuilder.CreateBox('k', { width: w, height: h, depth: l }, scene);
      m.position.set(x, y, z);
      return tint(m, c);
    },
    can = (z0: number, z1: number, d0: number, d1: number, x: number, y: number, c: string, n = 10) => {
      const m = MeshBuilder.CreateCylinder(
        'k',
        { height: z1 - z0, diameterTop: d1, diameterBottom: d0, tessellation: n },
        scene,
      );
      m.rotation.x = Math.PI / 2;
      m.position.set(x, y, (z0 + z1) / 2);
      return tint(m, c);
    };
  /** A flat piece with thickness, from its outline. `up`: standing like a tail fin. */
  const slab = (p: number[][], t: number, c: string, up?: boolean) => {
    const n = p.length,
      pos: number[] = [],
      idx: number[] = [];
    for (const s of [t / 2, -t / 2]) for (const [a, b, h = 0] of p) pos.push(...(up ? [s, a, b] : [a, h + s, b]));
    for (let i = 2; i < n; i++) idx.push(0, i - 1, i, n, n + i, n + i - 1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(i, i + n, j, j, i + n, j + n);
    }
    const m = new Mesh('k', scene),
      v = new VertexData();
    v.positions = pos;
    v.indices = idx;
    const nor: number[] = [];
    VertexData.ComputeNormals(pos, idx, nor);
    v.normals = nor;
    v.uvs = new Array<number>(n * 4).fill(0);
    v.applyToMesh(m);
    return tint(m, c);
  };
  const both = <T>(f: (side: number) => T) => [f(1), f(-1)],
    body = (d: number, c = W) => [
      can(-0.18, 0.4, d, d, 0, 0, c),
      can(0.4, 0.465, d, d * 0.74, 0, -d * 0.02, c),
      can(0.465, 0.5, d * 0.74, d * 0.22, 0, -d * 0.05, c),
      can(-0.5, -0.18, d * 0.22, d, 0, d * 0.13, c),
      box(d * 0.62, d * 0.16, 0.02, 0, d * 0.24, 0.425, D),
    ];
  const tail = (h: number, low = 0) => [
      slab(
        [
          [0.03, -0.36],
          [h, -0.47],
          [h, -0.52],
          [0.03, -0.48],
        ],
        0.008,
        G,
        true,
      ),
      ...both((s) =>
        slab(
          [
            [0, -0.4, low],
            [s * 0.18, -0.48, low + 0.01],
            [s * 0.18, -0.51, low + 0.01],
            [0, -0.48, low],
          ],
          0.006,
          G,
        ),
      ),
    ],
    wing = (y: number, z: number, sweep: number, root: number, tip: number) =>
      both((s) =>
        slab(
          [
            [0, z, y],
            [s * 0.5, z - sweep, y + 0.03],
            [s * 0.5, z - sweep - tip, y + 0.03],
            [0, z - root, y],
          ],
          0.01,
          G,
        ),
      ),
    pod = (x: number, z: number, y = -0.055) => both((s) => can(z - 0.045, z + 0.045, 0.036, 0.05, s * x, y, W, 8));
  const spin = (x: number, y: number, z: number, d: number) => box(d, 0.02, 0.006, x, y, z, D);
  const parts: Record<Shape, () => Mesh[]> = {
    jet2: () => [...body(0.105), ...wing(-0.025, 0.12, 0.24, 0.17, 0.035), ...tail(0.2), ...pod(0.17, 0.08)],
    jet4: () => [
      ...body(0.11),
      ...wing(-0.025, 0.14, 0.26, 0.19, 0.035),
      ...tail(0.21),
      ...pod(0.15, 0.08),
      ...pod(0.29, 0.005, -0.04),
    ],
    rear: () => [
      ...body(0.1),
      ...wing(-0.035, 0.04, 0.15, 0.14, 0.035),
      ...tail(0.19, 0.17),
      ...pod(0.085, -0.24, 0.03),
    ],
    prop2: () => [
      ...body(0.1),
      ...wing(0.05, 0.08, 0.02, 0.1, 0.05),
      ...tail(0.22, 0.2),
      ...both((s) => can(-0.04, 0.12, 0.035, 0.04, s * 0.15, 0.03, W, 8)),
      ...both((s) => spin(s * 0.15, 0.03, 0.125, 0.14)),
    ],
    prop: () => [
      can(-0.05, 0.36, 0.14, 0.14, 0, 0, W, 8),
      can(0.36, 0.46, 0.14, 0.08, 0, -0.01, W, 8),
      can(-0.5, -0.05, 0.04, 0.14, 0, 0.02, W, 8),
      box(0.12, 0.05, 0.16, 0, 0.08, 0.16, D),
      ...wing(0.09, 0.22, 0.02, 0.17, 0.12),
      ...tail(0.15),
      spin(0, 0, 0.465, 0.17),
    ],
    heli: () => [
      can(0.02, 0.36, 0.2, 0.17, 0, 0, '#3f5b86', 8),
      can(0.36, 0.46, 0.17, 0.06, 0, -0.02, D, 8),
      can(-0.5, 0.02, 0.03, 0.15, 0, 0.04, '#3f5b86', 8),
      slab(
        [
          [0.02, -0.42],
          [0.16, -0.5],
          [0.16, -0.54],
          [0.02, -0.5],
        ],
        0.01,
        W,
        true,
      ),
      box(0.03, 0.09, 0.03, 0, 0.13, 0.17, D),
      box(0.95, 0.006, 0.03, 0, 0.18, 0.17, D),
      box(0.03, 0.006, 0.95, 0, 0.18, 0.17, D),
      ...both((s) => box(0.015, 0.015, 0.4, s * 0.1, -0.15, 0.17, D)),
    ],
    wheels: () =>
      [
        [0, 0.36],
        [0.055, -0.03],
        [-0.055, -0.03],
      ].flatMap(([x, z]) => [
        box(0.006, 0.075, 0.008, x, -0.06, z, G),
        can(z - 0.0125, z + 0.0125, 0.012, 0.012, x, -0.088, D, 6),
        box(0.018, 0.022, 0.024, x, -0.088, z, D),
      ]),
    cargo: () => [
      hull('#7a2d26'),
      box(0.94, 0.05, 0.8, 0, 0.38, 0.02, '#8a8d90'),
      ...[-0.2, -0.06, 0.08, 0.22].map((z, i) =>
        box(0.86, 0.3 + (i % 2) * 0.07, 0.125, 0, 0.55, z, ['#48708f', '#9b5b3a', '#5f7d57', '#a59a86'][i]),
      ),
      box(0.9, 0.8, 0.07, 0, 0.75, -0.38, W),
      box(0.3, 0.25, 0.05, 0, 1.2, -0.42, '#33475f'),
    ],
    tanker: () => [
      hull('#5b2f2b'),
      box(0.94, 0.04, 0.84, 0, 0.38, 0.02, '#7d5147'),
      box(0.1, 0.08, 0.7, 0, 0.44, 0.06, '#c0b8a8'),
      box(0.9, 0.7, 0.08, 0, 0.7, -0.38, W),
      box(0.3, 0.22, 0.05, 0, 1.1, -0.42, '#44525f'),
    ],
    ferry: () => [
      hull('#24497a'),
      box(0.98, 0.5, 0.84, 0, 0.6, -0.03, W),
      box(0.9, 0.25, 0.66, 0, 0.97, -0.03, W),
      box(0.92, 0.08, 0.6, 0, 0.98, -0.03, D),
      box(0.4, 0.3, 0.09, 0, 1.2, -0.2, '#24497a'),
    ],
    boat: () => [
      hull('#e6e4dc'),
      box(0.6, 0.45, 0.3, 0, 0.6, 0.02, W),
      box(0.62, 0.14, 0.26, 0, 0.66, 0.04, D),
      box(0.04, 0.6, 0.02, 0, 1.05, -0.03, G),
    ],
    sail: () => [
      hull('#f0efe9'),
      box(0.05, 4.2, 0.012, 0, 2.3, 0.05, G),
      slab(
        [
          [0.7, 0.03],
          [4.1, 0.045],
          [0.7, -0.38],
        ],
        0.04,
        '#f5f3ec',
        true,
      ),
    ],
  };
  const hull = (c: string) =>
      slabUp(
        [
          [0, 0.5],
          [0.36, 0.34],
          [0.5, 0.16],
          [0.5, -0.46],
          [0.42, -0.5],
          [-0.42, -0.5],
          [-0.5, -0.46],
          [-0.5, 0.16],
          [-0.36, 0.34],
        ],
        -0.35,
        0.36,
        c,
      ),
    slabUp = (p: number[][], a: number, b: number, c: string) => {
      const m = slab(
        p.map(([x, z]) => [x, z, (a + b) / 2]),
        b - a,
        c,
      );
      return m;
    };
  const paint = mat(scene, 'mover', '#ffffff', { spec: 0.25 });
  paint.backFaceCulling = false;
  paint.twoSidedLighting = true;
  const cache: Partial<Record<Shape, Mesh>> = {};
  return (k) =>
    (cache[k] ??= (() => {
      const m = must(Mesh.MergeMeshes(parts[k](), true, true), 'a plane or ship');
      m.convertToFlatShadedMesh();
      m.material = paint;
      m.isPickable = false;
      m.setEnabled(false);
      return m;
    })());
}

export class Movers {
  scene: Scene;
  home: Home;
  list = new Map<string, Mover>();
  wait = 1;
  slow = 1;
  seaWait = 2;
  meta: Map<number, Vessel> | null = null;
  asked: Vector3 | null = null;
  frame = 0;
  planes = 0;
  ships = 0;
  qnh = 1013.25;
  calm = 0;
  ok = false;
  night = 0;
  busy?: boolean;
  /** Where you were a frame ago. */
  last?: Vector3;
  shape: (k: Shape) => Mesh;
  m = new Matrix();
  q = new Quaternion();
  lamp: Mesh;
  at = new Float32Array(LAMPS * 16);
  col = new Float32Array(LAMPS * 4).fill(1);
  tags: HTMLDivElement[];
  constructor(scene: Scene, home: Home) {
    this.scene = scene;
    this.home = home;
    this.shape = shapes(scene);
    const m = MeshBuilder.CreateIcoSphere('lamp', { radius: 1, subdivisions: 1 }, scene),
      shine = mat(scene, 'lamp', '#000000', { emit: '#ffffff' });
    this.lamp = m;
    m.material = shine;
    shine.disableLighting = true;
    shine.emissiveColor = new Color3(1, 1, 1);
    shine.fogEnabled = false;
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true;
    m.thinInstanceSetBuffer('matrix', this.at, 16, false);
    m.thinInstanceSetBuffer('color', this.col, 4, false);
    m.setEnabled(false);
    this.tags = Array.from({ length: 7 }, () => {
      const el = document.createElement('div');
      el.className = 'lab live';
      el.style.display = 'none';
      must(document.getElementById('labels'), 'the labels').append(el);
      return el;
    });
  }
  /** One new report. The place jumps a little with each of them, so the difference fades out. */
  _put(id: string, kind: Kind, now: number, f: Report) {
    if (!World[`${kind}s`]) return; // switched off while the answer was on its way
    let q = this.list.get(id);
    if (!q) {
      q = {
        id,
        kind,
        off: new Vector3(),
        pos: new Vector3(),
        up: new Vector3(),
        f: new Vector3(),
        ground: null,
        mesh: null,
        turn: 0,
        heard: now,
      };
      this.list.set(id, q);
    } else if ((q.at ?? Number.NaN) > f.at - 500) {
      q.heard = now;
      return;
    }
    const was = q.d ? q.pos.clone() : null,
      known: Known = Object.assign(q, f, { heard: now, d: dirOf(f.lon, f.lat) });
    known.ground = null;
    if (was) {
      known.off.setAll(0);
      this._where(known, now, 0);
      const o = was.subtract(known.pos);
      if (o.length() < 3000) known.off.copyFrom(o);
    }
  }
  async _planes(d: Vector3) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z),
      t0 = Date.now(),
      r = await fetch(`${PLANES}/${lat.toFixed(2)}/${lon.toFixed(2)}/${REACH}`, { signal: AbortSignal.timeout(12000) });
    const left = +(r.headers.get('x-ratelimit-remaining') ?? 999);
    this.slow = left < 40 ? 6 : left < 150 ? 2.5 : 1;
    if (!r.ok) throw new Error(String(r.status));
    const { ac }: { ac?: Aircraft[] } = await r.json(),
      now = Date.now(),
      base = (t0 + now) / 2;
    if (!Array.isArray(ac)) throw new Error('answer');
    this.ok = true;
    const Q = ac
      .map((q) => q.nav_qnh)
      .filter((v): v is number => v !== undefined && v > 940 && v < 1060 && Math.abs(v - 1013) > 1)
      .sort((a, b) => a - b);
    if (Q.length > 2) this.qnh = Q[Q.length >> 1];
    for (const q of ac) {
      if (
        q.lat == null ||
        q.lon == null ||
        (q.seen_pos ?? 0) > 60 ||
        /^C/.test(q.category ?? '') ||
        ['GND', 'TWR', 'SERV'].includes(q.t)
      )
        continue;
      const low = q.alt_baro === 'ground',
        way = low ? (q.true_heading ?? q.track) : (q.track ?? q.true_heading);
      if (way == null) continue;
      // The height planes send is counted from standard air pressure. Near the ground it is put right with the real pressure.
      const T = TYPES[q.t] ?? CLASS[q.category ?? ''] ?? CLASS.A3,
        b = typeof q.alt_baro === 'number' ? q.alt_baro * FT + (this.qnh - 1013.25) * 8.3 : null,
        g = q.alt_geom != null ? q.alt_geom * FT : null,
        h = low ? 0 : b != null && (g == null || b < 3000) ? b : g;
      if (h == null) continue;
      const call = (q.flight ?? '').trim(),
        line = AIRLINES[call.slice(0, 3)],
        name = line && /^\d/.test(call.slice(3)) ? `${line} ${call.slice(3)}` : call;
      this._put(q.hex, 'plane', now, {
        at: base - (q.seen_pos ?? 0) * 1000,
        lon: q.lon,
        lat: q.lat,
        h,
        low,
        v: (q.gs ?? 0) * KT,
        way,
        rate: low ? 0 : (q.track_rate ?? 0),
        climb: low ? 0 : ((q.baro_rate ?? q.geom_rate ?? 0) * FT) / 60,
        bank: q.roll ?? null,
        name,
        what: T[0],
        shape: T[3] ?? 'jet2',
        L: T[1],
        W: T[2],
        H: T[1],
      });
    }
  }
  async _ships(d: Vector3) {
    const [lon, lat] = lonLatOf(d.x, d.y, d.z),
      get = <T>(u: string): Promise<T> =>
        fetch(SHIPS + u, { signal: AbortSignal.timeout(12000) }).then((r) =>
          r.ok ? r.json() : Promise.reject(new Error(String(r.status))),
        );
    this.meta ??= new Map((await get<Vessel[]>('/vessels')).map((q) => [q.mmsi, q]));
    const meta = this.meta;
    const { features } = await get<{ features: VesselPlace[] }>(
        `/locations?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&radius=40`,
      ),
      now = Date.now();
    for (const {
      mmsi,
      geometry: {
        coordinates: [x, y],
      },
      properties: p,
    } of features) {
      if (now - p.timestampExternal > 9e5) continue;
      const M = meta.get(mmsi),
        T = M?.shipType ?? 0,
        L = (M?.referencePointA ?? 0) + (M?.referencePointB ?? 0),
        W = (M?.referencePointC ?? 0) + (M?.referencePointD ?? 0),
        way = p.heading < 360 ? p.heading : p.cog < 360 && p.sog > 0.5 ? p.cog : null;
      if (way == null) continue;
      const l = L > 3 && L < 460 ? L : 14,
        sail = T === 36,
        kind: Shape = sail
          ? 'sail'
          : l < 45
            ? 'boat'
            : T >= 80 && T < 90
              ? 'tanker'
              : T >= 60 && T < 70
                ? 'ferry'
                : T >= 70 && T < 80
                  ? 'cargo'
                  : 'boat',
        v = p.sog < 102 ? p.sog * KT : 0;
      this._put(`s${mmsi}`, 'ship', now, {
        at: p.timestampExternal,
        lon: x,
        lat: y,
        h: 0,
        low: true,
        v: v < 0.25 ? 0 : v,
        way,
        go: p.cog < 360 ? p.cog : way,
        rate: 0,
        climb: 0,
        bank: null,
        name: (M?.name ?? '').trim(),
        what: sail
          ? 'sailing boat'
          : (NAMED[kind] ?? (T === 30 ? 'fishing boat' : T === 31 || T === 32 || T === 52 ? 'tug' : 'boat')),
        shape: kind,
        L: l,
        W: W > 1 && W < 80 ? W : l * 0.2,
        H: kind === 'boat' || sail ? l * 0.16 : Math.min(26, l * 0.12),
        ahead: L > 3 ? ((M?.referencePointA ?? 0) - (M?.referencePointB ?? 0)) / 2 : 0,
      });
    }
  }
  /** Where it is now: the last report, carried on with its speed, turn and climb. */
  _where(q: Known, now: number, dt: number) {
    const t = Math.min(q.kind === 'plane' ? 100 * this.slow : 600, Math.max(0, (now - q.at) / 1000)),
      turn = q.rate * Math.min(t, 25),
      R = this.home.R;
    q.now = q.way + turn;
    const a = heading(q.d, (q.go ?? q.way) + turn / 2);
    q.up
      .copyFrom(q.d)
      .scaleInPlace(R)
      .addInPlace(a.scaleInPlace(q.v * t))
      .normalize();
    if (q.kind === 'ship' || q.h < 2500) {
      if (!q.ground || (this.frame + q.turn) % 20 === 0) {
        const g = this.home.ground(q.up);
        q.ground = { r: g.r, n: g.n };
      }
    }
    const rest = q.kind === 'ship' ? 0 : q.L * (q.shape === 'heli' ? 0.155 : q.shape === 'prop' ? 0.13 : 0.099),
      r = q.low
        ? must(q.ground, 'the ground under it').r + rest
        : Math.max(R + q.h + q.climb * t, (q.ground?.r ?? 0) + rest);
    q.pos.copyFrom(q.up).scaleInPlace(r);
    q.f = heading(q.up, q.now);
    if (q.ahead) q.pos.addInPlace(q.f.scale(q.ahead));
    if (dt) {
      q.off.scaleInPlace(Math.exp(-dt / 4));
    }
    q.pos.addInPlace(q.off);
  }
  /** `d`: the way from the middle of the Earth to you, `h`: your height above the sea. */
  update(dt: number, d: Vector3, h: number, focus: Vector3, eye: Vector3, on: boolean, look: Look, sun: Vector3) {
    this.frame++;
    const now = Date.now(),
      near = on && h < 60e3;
    if (near) {
      // Not on the way somewhere: it asks once you have stayed around one place for a moment.
      this.wait -= dt;
      this.calm =
        this.last && Vector3.Distance(this.last, d) * this.home.R < 2500 * Math.max(dt, 0.016) ? this.calm + dt : 0;
      this.last ??= new Vector3();
      this.last.copyFrom(d);
      const moved = !this.asked || Vector3.Distance(this.asked, d) * this.home.R > REACH * 1852 * 0.4;
      if (
        World.planes &&
        !this.busy &&
        this.calm > 0.6 &&
        (this.wait <= 0 || (moved && this.wait < EVERY * this.slow - 6))
      ) {
        this.busy = true;
        this.wait = EVERY * this.slow;
        this.asked = d.clone();
        this._planes(d)
          .catch(() => {
            this.wait = 90;
          })
          .finally(() => {
            this.busy = false;
          });
      }
      const [lon, lat] = lonLatOf(d.x, d.y, d.z);
      if (World.ships && lon > 5 && lon < 32 && lat > 52 && lat < 67) {
        this.seaWait -= dt;
        if (this.seaWait <= 0 && this.calm > 0.6) {
          this.seaWait = 60;
          this._ships(d).catch(() => {
            this.seaWait = 120;
          });
        }
      } else if (!World.ships) this.seaWait = Math.min(this.seaWait, 4); // switched on again: ask soon
    }
    let lamps = 0;
    this.planes = this.ships = 0;
    const T = performance.now() / 1000,
      lamp = (p: Vector3, e: number, r: number, g: number, b: number) => {
        if (lamps >= LAMPS) return;
        const s = Math.max(0.28, e * 0.0017);
        Matrix.ScalingToRef(s, s, s, this.m);
        this.m.setTranslationFromFloats(p.x, p.y, p.z);
        this.m.copyToArray(this.at, lamps * 16);
        this.col.set([r, g, b, 1], lamps++ * 4);
      };
    for (const q of this.list.values() as Iterable<Known>) {
      if (now - q.heard > (q.kind === 'plane' ? 1e5 * Math.max(1, this.slow) : 3e5) || !q.d) {
        q.mesh?.dispose();
        q.gear?.dispose();
        this.list.delete(q.id);
        continue;
      }
      if (!near) {
        q.mesh?.setEnabled(false);
        q.gear?.setEnabled(false);
        continue;
      }
      q.turn ||= (this.list.size * 7) % 20;
      this._where(q, now, dt);
      const p = this.home.pos.add(q.pos).subtractInPlace(focus),
        e = Vector3.Distance(p, eye),
        plane = q.kind === 'plane',
        show = e < (plane ? SEE : SEA);
      q.e = e;
      q.shown = show;
      if (!show) {
        q.mesh?.setEnabled(false);
        q.gear?.setEnabled(false);
        continue;
      }
      if (plane) this.planes++;
      else this.ships++;
      if (q.mesh?.shapeName !== q.shape) {
        q.mesh?.dispose();
        const made: Body = this.shape(q.shape).createInstance('mover');
        q.mesh = made;
        made.shapeName = q.shape;
        made.isPickable = false;
        made.rotationQuaternion = new Quaternion();
      }
      const m = must(q.mesh, 'the mesh of it'),
        turned = must(m.rotationQuaternion, 'the turn of it');
      m.setEnabled(true);
      m.position.copyFrom(p);
      m.scaling.set(q.W, q.H, q.L);
      let f = q.f,
        u = q.low && q.ground?.n && plane ? q.ground.n : q.up;
      const side = Vector3.Cross(u, f).normalize();
      if (!q.low) {
        f = f
          .scale(Math.max(20, q.v))
          .addInPlace(q.up.scale(q.climb + q.v * 0.03))
          .normalize();
        const bank = (q.bank ?? Math.atan((q.rate * RAD * q.v) / 9.81) / RAD) * RAD;
        u = q.up.scale(Math.cos(bank)).addInPlace(side.scale(Math.sin(bank)));
      } else f = Vector3.Cross(side, u);
      turned.copyFrom(look(f, u));
      const down =
        plane &&
        q.shape !== 'heli' &&
        e < 2500 &&
        (q.low || (!!q.ground && q.climb < 2 && q.pos.length() - q.ground.r < 600));
      if (down) {
        q.gear ??= this.shape('wheels').createInstance('wheels');
        q.gear.setEnabled(true);
        q.gear.position.copyFrom(p);
        q.gear.scaling.setAll(q.L);
        q.gear.rotationQuaternion = turned;
      } else q.gear?.setEnabled(false);
      if (q.up.x * sun.x + q.up.y * sun.y + q.up.z * sun.z < 0.03) {
        if (plane) {
          const w = side.scale(q.W * 0.49),
            up = u.scale(q.H * 0.03);
          lamp(p.add(w).addInPlace(up), e, 0.1, 1, 0.25);
          lamp(p.subtract(w).addInPlace(up), e, 1, 0.08, 0.05);
          if ((T + q.turn * 0.07) % 1.2 < 0.09) lamp(p.add(u.scale(q.H * 0.07)), e * 1.8, 1, 1, 1);
        } else {
          lamp(p.add(q.up.scale(q.H * 1.5)), e, 1, 0.95, 0.8);
          lamp(p.add(side.scale(q.W * 0.5)).addInPlace(q.up.scale(q.H * 0.9)), e, 0.1, 1, 0.25);
          lamp(p.subtract(side.scale(q.W * 0.5)).addInPlace(q.up.scale(q.H * 0.9)), e, 1, 0.08, 0.05);
        }
      }
    }
    this.lamp.setEnabled(lamps > 0);
    if (lamps) {
      this.lamp.thinInstanceCount = lamps;
      this.lamp.thinInstanceBufferUpdated('matrix');
      this.lamp.thinInstanceBufferUpdated('color');
    }
  }
  /** Takes away the kinds that were switched off. */
  only() {
    for (const q of this.list.values())
      if (!World[`${q.kind}s`]) {
        q.mesh?.dispose();
        q.gear?.dispose();
        this.list.delete(q.id);
      }
    if (World.planes) this.asked = null;
  }
  /** Names next to the closest ones. `see` turns a spot into a place on the screen, or null. */
  label(see: (p: Vector3) => [number, number] | null, on: boolean) {
    const l = on
        ? [...(this.list.values() as Iterable<Seen>)]
            .filter(
              (q) => q.shown && q.e < (q.kind === 'plane' ? 45e3 : 7e3) && !(q.low && q.kind === 'plane' && q.e > 1500),
            )
            .sort((a, b) => a.e - b.e)
        : [],
      used: [number, number][] = [];
    let i = 0;
    for (const q of l) {
      if (i >= this.tags.length) break;
      const s = see(this.home.pos.add(q.pos));
      if (!s || used.some(([x, y]) => Math.abs(x - s[0]) < 210 && Math.abs(y - s[1]) < 20)) continue;
      used.push(s);
      const el = this.tags[i++],
        text = [q.name, q.what, fmt(q.e)].filter(Boolean).join(' · ');
      el.style.display = '';
      el.style.transform = `translate(${s[0] + 12}px,${s[1] - 10}px)`;
      put(el, text);
    }
    for (; i < this.tags.length; i++) if (this.tags[i].style.display !== 'none') this.tags[i].style.display = 'none';
  }
  /** Dots for the small map. */
  marks(reach: number) {
    const o: [lon: number, lat: number, colour: string, size: number, ring: boolean][] = [];
    for (const q of this.list.values() as Iterable<Seen>)
      if (q.shown && q.e < Math.max(reach, 1) * 1.6)
        o.push([...lonLatOf(q.up.x, q.up.y, q.up.z), q.kind === 'plane' ? '#ffffff' : '#7fd3ff', 3, false]);
    return o.slice(0, 40);
  }
}
