import { lang, tr } from '#core/i18n.ts';
import { clamp } from '#core/math.ts';
import { mercator } from '#world/terrain.ts';
import { column, context2d, fitCanvas, LAND, mapPoint, traceOutlines, WATER } from './canvas.ts';
import type { SpaceMap } from './spacemap.ts';
import type {
  EarthPicture,
  LabelKind,
  LonLat,
  MapLabel,
  MapMe,
  MapPlaces,
  PickedPlace,
  Point2,
  ScreenPoint,
  ShownCity,
  Tile,
  TileReply,
  TileRequest,
} from './types.ts';

const unproject = (u: number, v: number) => [
  u * 360 - 180,
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI,
];
const wrap = (u: number) => u - Math.floor(u);

/** A place a name covers: left, top, right, bottom; `t`: the name. */
type Box = [number, number, number, number] & { t?: string };
const SIZES: Partial<Record<LabelKind, number>> = { country: 15, city: 14, road: 11.5, poi: 11.5 };

/** Draws the part of a picture of the whole Earth that is in view. `x`, `y` and `s` say where the whole picture would lie. */
export function laid(
  g: CanvasRenderingContext2D,
  pic: EarthPicture,
  x: number,
  y: number,
  s: number,
  l: number,
  t: number,
  r: number,
  b: number,
) {
  const P = pic.width;
  for (const k of [-1, 0, 1]) {
    const X = x + k * s,
      a = Math.max(l, X),
      c = Math.min(r, X + s),
      d = Math.max(t, y),
      e = Math.min(b, y + s);
    if (c > a && e > d)
      g.drawImage(pic, ((a - X) / s) * P, ((d - y) / s) * P, ((c - a) / s) * P, ((e - d) / s) * P, a, d, c - a, e - d);
  }
}
/** The flat map of the Earth: drag to move, wheel to zoom, click to mark. The mouse is always the select pointer; while it is not on the map, the pointer waits in the middle. */
export class FlatMap {
  c: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  places: MapPlaces;
  on: (place: PickedPlace) => void;
  /** The map of space, while it has the canvas. */
  space: SpaceMap | null = null;
  art = new Map<string, Tile>();
  u = 0.5;
  v = 0.5;
  z = 4;
  me: MapMe | null = null;
  ship: unknown = null;
  mark: LonLat | null = null;
  worker: Worker;
  aim: HTMLElement;
  resting = false;
  /** What the pointer in the middle last looked at. */
  seen: string | null = null;
  last?: Point2;
  /** Told what is under the pointer. */
  over?: (place: PickedPlace | null, at?: ScreenPoint) => void;
  /** The ice of the sea as a picture. */
  ice?: () => EarthPicture | null;
  shown?: ShownCity[];
  queued = false;
  constructor(canvas: HTMLCanvasElement, places: MapPlaces, on: (place: PickedPlace) => void) {
    this.c = canvas;
    this.g = context2d(canvas);
    this.places = places;
    this.on = on;
    let from: [x: number, y: number, u: number, v: number, lastX?: number, lastY?: number] | null = null,
      moved = false;
    this.worker = new Worker(new URL('./mapWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data: d }: MessageEvent<TileReply>) => {
      const t = this.art.get(d.k);
      if (!t) return;
      if (d.error !== undefined) {
        setTimeout(() => {
          this.art.delete(d.k);
          if (this.c.clientWidth) this.later();
        }, 3000);
        return;
      }
      Object.assign(t, { image: d.image, names: d.names, ok: true });
      this.later();
    };
    const fingers = new Map<number, Point2>();
    let gap = 0;
    const two = (): [gap: number, x: number, y: number] => {
      const [a, b] = [...fingers.values()],
        r = canvas.getBoundingClientRect();
      return [Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top];
    }; // two fingers zoom
    canvas.onpointerdown = (e) => {
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) {
        gap = two()[0];
        from = null;
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      from = [e.clientX, e.clientY, this.u, this.v];
      moved = false;
      canvas.setPointerCapture(e.pointerId);
      this.over?.(null);
    };
    const aim = document.getElementById('aim');
    if (!aim) throw new Error('No #aim on the page');
    this.aim = aim;
    this.rest(true);
    canvas.onpointermove = (e) => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) {
        const [d, x, y] = two();
        if (gap > 0 && d > 0) this.zoom(Math.log2(d / gap), x, y);
        gap = d;
        return;
      }
      if (this.resting) this.rest(false);
      this.last = [e.offsetX, e.offsetY];
      if (!from) {
        this.over?.(this.space ? null : this.pick(e.offsetX, e.offsetY), e);
        return;
      }
      const dx = e.clientX - from[0],
        dy = e.clientY - from[1];
      if (Math.hypot(dx, dy) > 5) moved = true;
      if (moved && this.space) {
        this.space.pan(e.clientX - (from[4] ?? from[0]), e.clientY - (from[5] ?? from[1]));
        from[4] = e.clientX;
        from[5] = e.clientY;
      } else if (moved) {
        const s = this.span();
        this.u = wrap(from[2] - dx / s);
        this.v = clamp(from[3] - dy / s, 0.02, 0.98);
        this.draw();
      }
    };
    canvas.onpointerup = (e) => {
      fingers.delete(e.pointerId);
      if (from && !moved) this.click(e);
      from = null;
    };
    canvas.onpointercancel = (e) => {
      fingers.delete(e.pointerId);
      from = null;
    };
    canvas.onpointerleave = () => {
      this.over?.(null);
      this.rest(true);
    };
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom(-clamp(e.deltaY, -120, 120) / 240, e.offsetX, e.offsetY);
        if (!this.space) this.over?.(this.pick(e.offsetX, e.offsetY), e);
      },
      { passive: false },
    );
  }
  /** Shows the select pointer in the middle of the map, or gives it back to the mouse. */
  rest(on: boolean) {
    this.resting = on;
    this.seen = null;
    this.aim.hidden = !on;
    this.c.classList.toggle('rest', on);
    if (on) this._aim();
  }
  _aim() {
    if (!this.resting || !this.c.clientWidth) return;
    const k = `${this.u} ${this.v} ${this.z} ${this.c.clientWidth} ${this.c.clientHeight} ${!!this.space}`;
    if (k === this.seen) return;
    this.seen = k;
    const r = this.c.getBoundingClientRect(),
      x = r.left + r.width / 2,
      y = r.top + r.height / 2;
    this.aim.style.left = `${x}px`;
    this.aim.style.top = `${y}px`;
    this.over?.(this.space ? null : this.pick(r.width / 2, r.height / 2), { clientX: x, clientY: y });
  }
  span() {
    return 256 * 2 ** this.z;
  }
  zoom(dz: number, x = this.c.clientWidth / 2, y = this.c.clientHeight / 2) {
    if (this.space) {
      this.space.zoom(dz, x, y);
      return;
    }
    const a = this.span(),
      ox = x - this.c.clientWidth / 2,
      oy = y - this.c.clientHeight / 2;
    this.z = clamp(this.z + dz, 1.5, 17.5);
    const b = this.span();
    this.u = wrap(this.u + ox / a - ox / b);
    this.v = clamp(this.v + oy / a - oy / b, 0.02, 0.98);
    this.draw();
  }
  centre(lon: number, lat: number, z?: number) {
    [this.u, this.v] = mercator(lon, clamp(lat, -84, 84));
    if (z) this.z = z;
    this.draw();
  }
  /** Zoom out just enough to show two places together. */
  fit(a: LonLat, b: LonLat) {
    const p = mercator(a.lon, clamp(a.lat, -84, 84)),
      q = mercator(b.lon, clamp(b.lat, -84, 84));
    let du = q[0] - p[0];
    du -= Math.round(du);
    this.u = wrap(p[0] + du / 2);
    this.v = (p[1] + q[1]) / 2;
    this.z = clamp(
      Math.log2(
        Math.min(
          (this.c.clientWidth * 0.6) / Math.max(1e-6, Math.abs(du)),
          (this.c.clientHeight * 0.6) / Math.max(1e-6, Math.abs(q[1] - p[1])),
        ) / 256,
      ),
      1.5,
      12,
    );
    this.draw();
  }
  xy(lon: number, lat: number): Point2 {
    const [u, v] = mapPoint(lon, lat),
      s = this.span();
    let du = u - this.u;
    du -= Math.round(du);
    return [this.c.clientWidth / 2 + du * s, this.c.clientHeight / 2 + (v - this.v) * s];
  }
  /** The place under the mouse. From far away a city's name or dot stands for the city; closer by it is exactly the spot itself. */
  pick(x: number, y: number): PickedPlace {
    const s = this.span(),
      [lon, lat] = unproject(
        wrap(this.u + (x - this.c.clientWidth / 2) / s),
        clamp(this.v + (y - this.c.clientHeight / 2) / s, 0.001, 0.999),
      ),
      hit = this.z < 9 && (this.shown ?? []).find((q) => x > q.x - 9 && x < q.x + q.w + 14 && Math.abs(y - q.y) < 11);
    return hit ? { name: hit.c[0], lon: hit.c[1], lat: hit.c[2] } : { name: null, lon, lat };
  }
  /** The buttons zoom at the mark if you can see it, otherwise at the middle. */
  step(dz: number) {
    if (this.mark && !this.space) {
      const [x, y] = this.xy(this.mark.lon, this.mark.lat);
      if (x > 0 && y > 0 && x < this.c.clientWidth && y < this.c.clientHeight) {
        this.zoom(dz, x, y);
        return;
      }
    }
    this.zoom(dz);
  }
  click(e: MouseEvent) {
    if (this.space) {
      this.space.click(e.offsetX, e.offsetY);
      return;
    }
    this.on(this.pick(e.offsetX, e.offsetY));
  }
  /** A street-map picture drawn by the worker. */
  _street(z: number, x: number, y: number): Tile {
    const k = `${z}/${x}/${y}`;
    let t = this.art.get(k);
    if (t) {
      this.art.delete(k);
      this.art.set(k, t);
      return t;
    }
    t = { ok: false };
    this.art.set(k, t);
    const request: TileRequest = { k, z, x, y, lang: lang.on };
    this.worker.postMessage(request);
    if (this.art.size > 160) {
      const oldest = this.art.entries().next().value;
      if (oldest) {
        oldest[1].image?.close();
        this.art.delete(oldest[0]);
      }
    }
    return t;
  }
  later() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.draw();
    });
  }
  draw() {
    if (this.space) {
      this.space.draw();
      this._aim();
      return;
    }
    const { c, g } = this,
      size = fitCanvas(c, g);
    if (!size) return;
    const { W, H } = size;
    const s = this.span(),
      lo = Math.floor(this.z),
      names: MapLabel[] = [];
    g.fillStyle = WATER;
    g.fillRect(0, 0, W, H);
    // Country shapes first, so the map still works without a connection.
    g.beginPath();
    traceOutlines(g, this.places.countries, (lon, lat) => this.xy(lon, lat), s);
    g.fillStyle = LAND;
    g.fill();
    // While the sharp pictures load, the coarser ones that are already here fill the space.
    const top = clamp(Math.round(this.z), 0, 17),
      have = this.art;
    for (let z = 0; z < top; z++) {
      const n = 2 ** z,
        d = s / n;
      if (z === Math.max(0, lo - 2)) continue;
      for (
        let y = Math.max(0, Math.floor((this.v - H / 2 / s) * n));
        y <= Math.min(n - 1, Math.floor((this.v + H / 2 / s) * n));
        y++
      )
        for (let x = Math.floor((this.u - W / 2 / s) * n); x <= Math.floor((this.u + W / 2 / s) * n); x++) {
          const t = have.get(`${z}/${column(x, n)}/${y}`);
          if (t?.ok) g.drawImage(t.image, W / 2 + (x / n - this.u) * s, H / 2 + (y / n - this.v) * s, d + 0.6, d + 0.6);
        }
    }
    for (const z of [Math.max(0, lo - 2), top]) {
      const n = 2 ** z,
        d = s / n,
        x0 = Math.floor((this.u - W / 2 / s) * n),
        x1 = Math.floor((this.u + W / 2 / s) * n),
        y0 = Math.max(0, Math.floor((this.v - H / 2 / s) * n)),
        y1 = Math.min(n - 1, Math.floor((this.v + H / 2 / s) * n));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const t = this._street(z, column(x, n), y);
          if (t.names && z >= lo) names.push(...t.names);
          if (t.ok) g.drawImage(t.image, W / 2 + (x / n - this.u) * s, H / 2 + (y / n - this.v) * s, d + 0.6, d + 0.6);
        }
    }
    const ice = this.ice?.();
    if (ice) laid(g, ice, W / 2 - this.u * s, H / 2 - this.v * s, s, 0, 0, W, H);
    // Biggest cities first; a name is skipped when it would cover another.
    g.font = '600 13px "Avenir Next",system-ui,sans-serif';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    this.shown = [];
    const min = this.z < 3 ? 9000 : this.z < 4.5 ? 3000 : this.z < 6 ? 800 : 0;
    const text = (t: string, x: number, y: number, col: string) => {
      g.lineWidth = 3.5;
      g.strokeStyle = '#ffffffee';
      g.strokeText(t, x, y);
      g.fillStyle = col;
      g.fillText(t, x, y);
    };
    for (const q of this.places.cities) {
      if (q[3] < min || this.shown.length > 60) break;
      const [x, y] = this.xy(q[1], q[2]);
      if (x < 0 || y < 0 || x > W || y > H) continue;
      const name = tr(q[0]),
        w = g.measureText(name).width;
      if (this.shown.some((o) => x < o.x + o.w + 20 && o.x < x + w + 20 && Math.abs(y - o.y) < 18)) continue;
      this.shown.push({ c: q, x, y, w });
      g.fillStyle = '#2b2433';
      g.beginPath();
      g.arc(x, y, 2.6, 0, 7);
      g.fill();
      text(name, x + 8, y, '#2b2433');
    }
    {
      const used: Box[] = this.shown.map((o): Box => [o.x - 6, o.y - 9, o.x + o.w + 12, o.y + 9]),
        INK: Record<LabelKind, string> = {
          country: '#4b3f5c',
          state: '#8d7fa0',
          city: '#2b2433',
          spot: '#5c5466',
          road: '#6b6257',
          poi: '#a5502a',
          water: '#2f7fae',
        },
        done = new Set<string>(this.shown.map((o) => o.c[0]));
      g.textAlign = 'center';
      for (const [t, u, v, kind, , turn] of names.sort((a, b) => a[4] - b[4]).slice(0, 700)) {
        if (used.length > 130 || (kind !== 'road' && done.has(t))) continue;
        let du = u - this.u;
        du -= Math.round(du);
        const x = W / 2 + du * s,
          y = H / 2 + (v - this.v) * s;
        if (x < 0 || y < 0 || x > W || y > H) continue;
        g.font = `${kind === 'road' ? 700 : 800} ${SIZES[kind] ?? 12.5}px Nunito, sans-serif`;
        const w = g.measureText(t).width / 2 + 5,
          bw = Math.abs(Math.cos(turn)) * w + 6,
          bh = Math.abs(Math.sin(turn)) * w + 8;
        if (used.some((o) => x - bw < o[2] && x + bw > o[0] && y - bh < o[3] && y + bh > o[1])) continue;
        used.push([x - bw, y - bh, x + bw, y + bh]);
        if (kind !== 'road') done.add(t);
        if (kind === 'road' && names.length && used.some((o) => o.t === t && Math.hypot(o[0] - x, o[1] - y) < 260))
          continue;
        used[used.length - 1].t = t;
        g.save();
        g.translate(x, y);
        g.rotate(turn);
        text(t, 0, 0, INK[kind] ?? '#444444');
        g.restore();
      }
      g.textAlign = 'left';
      g.font = '600 13px Nunito, sans-serif';
    }
    if (this.me && this.mark) {
      const a = this.xy(this.me.lon, this.me.lat),
        b = this.xy(this.mark.lon, this.mark.lat);
      g.setLineDash([7, 6]);
      g.strokeStyle = '#ffb454';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(...a);
      g.lineTo(...b);
      g.stroke();
      g.setLineDash([]);
    }
    if (this.mark) {
      const [x, y] = this.xy(this.mark.lon, this.mark.lat);
      g.fillStyle = '#ffb454';
      g.strokeStyle = '#1c1204';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y - 17, 9, Math.PI * 0.85, Math.PI * 2.15);
      g.lineTo(x, y);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#1c1204';
      g.beginPath();
      g.arc(x, y - 18, 3.2, 0, 7);
      g.fill();
    }
    if (this.me) {
      const [x, y] = this.xy(this.me.lon, this.me.lat);
      g.save();
      g.translate(x, y);
      g.rotate(this.me.turn);
      g.fillStyle = '#7dffe0';
      g.strokeStyle = '#04201a';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, -12);
      g.lineTo(8, 9);
      g.lineTo(0, 4);
      g.lineTo(-8, 9);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
      text(tr('You'), x + 13, y, '#0b6b58');
    }
    this._aim();
  }
}
