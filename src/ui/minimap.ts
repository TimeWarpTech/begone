// The round map in the corner. Forward is always up. It uses the pictures of the big map, so nothing is loaded twice.

import type { Vector3 } from '#core/babylon.ts';
import { tr } from '#core/i18n.ts';
import { clamp } from '#core/math.ts';
import { mercator } from '#world/terrain.ts';
import { column, context2d, LAND, mapPoint, TAU, traceOutlines, WATER, worldPicture } from './canvas.ts';
import type { FlatMap } from './map.ts';
import { laid } from './map.ts';
import type {
  DotStyle,
  DrawnRelief,
  EarthMark,
  LandedMe,
  LandedWorld,
  MapMe,
  MapPlaces,
  NearbyPoint,
  PictureCache,
  Relief,
  SkyMark,
  WorldMark,
} from './types.ts';

export class MiniMap {
  c: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  flat: FlatMap;
  places: MapPlaces;
  z = 16;
  base: HTMLCanvasElement | null = null;
  pictures: PictureCache = {};
  /** The hills that are drawn, and those being worked out. */
  hills?: DrawnRelief;
  making?: Relief | null;
  constructor(canvas: HTMLCanvasElement, flat: FlatMap, places: MapPlaces) {
    this.c = canvas;
    this.g = context2d(canvas);
    this.flat = flat;
    this.places = places;
  }
  /** The land of the whole Earth, drawn once. It shows until the real pictures are there. */
  _base() {
    if (this.base) return this.base;
    const o = document.createElement('canvas'),
      S = 1024;
    this.base = o;
    o.width = o.height = S;
    const g = context2d(o);
    g.fillStyle = WATER;
    g.fillRect(0, 0, S, S);
    g.fillStyle = LAND;
    g.beginPath();
    traceOutlines(
      g,
      this.places.countries,
      (lon, lat) => {
        const [u, v] = mapPoint(lon, lat);
        return [u * S, v * S];
      },
      S,
    );
    g.fill();
    return o;
  }
  _start() {
    const { c, g } = this,
      W = c.clientWidth,
      r = Math.min(2, devicePixelRatio || 1);
    if (!W) return 0;
    if (c.width !== Math.round(W * r)) c.width = c.height = Math.round(W * r);
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath();
    g.arc(W / 2, W / 2, W / 2, 0, TAU);
    g.clip();
    return W;
  }
  _me(W: number) {
    const g = this.g;
    g.save();
    g.translate(W / 2, W / 2);
    g.fillStyle = '#d92f8a';
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(0, -11);
    g.lineTo(7.5, 8);
    g.lineTo(0, 4);
    g.lineTo(-7.5, 8);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }
  /** A sign at x, y from the middle. Things further away stick to the edge if `keep` is set. */
  _dot(W: number, x: number, y: number, ...[col, size, keep, text]: DotStyle) {
    const g = this.g,
      R = W / 2 - 11,
      l = Math.hypot(x, y);
    if (l > R) {
      if (!keep) return;
      x *= R / l;
      y *= R / l;
    }
    g.fillStyle = col;
    g.strokeStyle = '#120a1c';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(W / 2 + x, W / 2 + y, size, 0, TAU);
    g.fill();
    g.stroke();
    if (text) {
      g.font = '800 10px Nunito, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#120a1c';
      g.fillText(text, W / 2 + x, W / 2 + y + 0.5);
    }
  }
  /** A planet at the edge. One that is below the horizon is see-through. */
  _edge(W: number, a: number, col: string, text: string, up: boolean, on: boolean) {
    const g = this.g,
      r = W / 2 - 9,
      x = W / 2 + Math.sin(a) * r,
      y = W / 2 - Math.cos(a) * r;
    g.globalAlpha = up || on ? 1 : 0.4;
    g.fillStyle = col;
    g.strokeStyle = '#120a1c';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(x, y, on ? 8 : 6.5, 0, TAU);
    g.fill();
    g.stroke();
    g.font = '800 7.5px Nunito, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#120a1c';
    g.fillText(text, x, y + 0.5);
    g.globalAlpha = 1;
  }
  /** `me`: {lon, lat, turn}, `reach`: metres from the middle to the edge, `marks`: [lon, lat, colour, size, keep, letter], `sky`: planets as [direction, colour, name, chosen, above the horizon]. */
  earth(me: MapMe, reach: number, marks: EarthMark[], sky: SkyMark[] = []) {
    const W = this._start();
    if (!W) return;
    const { g, flat } = this,
      lat = clamp(me.lat, -84, 84),
      [u, v] = mercator(me.lon, lat),
      want = clamp(Math.log2((40075017 * Math.cos((lat * Math.PI) / 180) * W) / 2 / reach / 256), 1, 17.4);
    this.z += Math.abs(want - this.z) > 5 ? want - this.z : (want - this.z) * 0.15;
    const s = 256 * 2 ** this.z,
      half = W / 2;
    g.fillStyle = WATER;
    g.fillRect(0, 0, W, W);
    g.translate(half, half);
    g.rotate(-me.turn);
    const b = this._base();
    for (const k of [-1, 0, 1]) {
      const x = (k - u) * s;
      if (x < W && x + s > -W) g.drawImage(b, x, -v * s, s, s);
    }
    const z = clamp(Math.round(this.z), 0, 17);
    for (const m of [Math.max(0, z - 2), z]) {
      const n = 2 ** m,
        d = s / n;
      for (
        let y = Math.max(0, Math.floor((v - half / s) * n));
        y <= Math.min(n - 1, Math.floor((v + half / s) * n));
        y++
      )
        for (let x = Math.floor((u - half / s) * n); x <= Math.floor((u + half / s) * n); x++) {
          const t = flat._street(m, column(x, n), y);
          if (t.ok) g.drawImage(t.image, (x / n - u) * s, (y / n - v) * s, d + 0.6, d + 0.6);
        }
    }
    const ice = flat.ice?.();
    if (ice) laid(g, ice, -u * s, -v * s, s, -W, -W, W, W);
    g.restore();
    g.save();
    const cs = Math.cos(-me.turn),
      sn = Math.sin(-me.turn);
    for (const [lon, la, ...q] of marks) {
      const [a, c] = mapPoint(lon, la);
      let du = a - u;
      du -= Math.round(du);
      const x = du * s,
        y = (c - v) * s;
      this._dot(W, x * cs - y * sn, x * sn + y * cs, ...q);
    }
    this._rim(W, me.turn, sky);
  }
  /** The planets around the edge, those you chose and can see on top, then north and you. */
  _rim(W: number, turn: number, sky: SkyMark[]) {
    for (const [a, col, name, on, up] of sky.sort((p, q) => Number(p[4]) - Number(q[4]) || Number(p[3]) - Number(q[3])))
      this._edge(W, a - turn, on ? '#ffc21a' : col, name.slice(0, 2), up, on);
    this._dot(W, Math.sin(-turn) * W, -Math.cos(-turn) * W, '#f0e8d8', 8, true, 'N');
    this.g.restore();
    this._me(W);
  }
  /** Hills and craters around you as light and shade, worked out a few rows at a time. */
  _relief(b: LandedWorld, up: Vector3, north: Vector3, east: Vector3, reach: number) {
    const N = 56,
      R = b.R,
      old = this.hills,
      fits = (h: Relief | null | undefined) =>
        h && h.b === b && Math.abs(Math.log(h.reach / reach)) < 0.35 && Math.hypot(...h.away(up)) < reach * 0.4;
    if (!fits(this.making) && !fits(old))
      this.making = {
        b,
        reach,
        row: 0,
        H: new Float32Array((N + 1) ** 2),
        up,
        north,
        east,
        away: (u) => [
          (u.x * east.x + u.y * east.y + u.z * east.z) * R,
          (u.x * north.x + u.y * north.y + u.z * north.z) * R,
        ],
      };
    const m = this.making;
    if (m) {
      const c = (m.reach * 3) / N,
        terrain = b.terrain;
      if (!terrain) throw new Error('No hills on a world without ground');
      for (let k = 0; k < 5 && m.row <= N; k++, m.row++)
        for (let x = 0; x <= N; x++) {
          const e = ((x - N / 2) * c) / R,
            n = ((N / 2 - m.row) * c) / R,
            X = m.up.x + m.east.x * e + m.north.x * n,
            Y = m.up.y + m.east.y * e + m.north.y * n,
            Z = m.up.z + m.east.z * e + m.north.z * n,
            l = Math.hypot(X, Y, Z);
          m.H[m.row * (N + 1) + x] = terrain.height(X / l, Y / l, Z / l, c);
        }
      if (m.row > N) {
        const o = document.createElement('canvas');
        o.width = o.height = N;
        const g = context2d(o),
          d = g.createImageData(N, N),
          H = m.H;
        for (let y = 0; y < N; y++)
          for (let x = 0; x < N; x++) {
            const k = y * (N + 1) + x,
              s = clamp(((H[k + 1] - H[k] + (H[k + N + 1] - H[k])) / c) * 2.2, -1, 1),
              i = (y * N + x) * 4;
            d.data[i] = d.data[i + 1] = d.data[i + 2] = s > 0 ? 255 : 0;
            d.data[i + 3] = Math.abs(s) * (s > 0 ? 95 : 150);
          }
        g.putImageData(d, 0, 0);
        this.hills = Object.assign(m, { o });
        this.making = null;
      }
    }
    const h = this.hills;
    return h && h.b === b && h.reach / reach < 4 && reach / h.reach < 4 ? h : null;
  }
  /** Close to another world: its picture, its hills and its places. `me` as in `earth`, with up, north and east; `marks`: [direction, colour, size, keep, letter, name]. */
  world(b: LandedWorld, me: LandedMe, reach: number, marks: WorldMark[], sky: SkyMark[] = []) {
    const W = this._start();
    if (!W) return;
    const { g } = this,
      half = W / 2,
      k = half / reach,
      c = Math.max(0.12, Math.cos((me.lat * Math.PI) / 180)),
      pic = worldPicture(this.pictures, b.def.map);
    g.fillStyle = b.def.rock ?? b.def.glint ?? '#8a8580';
    g.fillRect(0, 0, W, W);
    g.save();
    g.translate(half, half);
    g.rotate(-me.turn);
    if (pic) {
      const w = 2 * Math.PI * b.R * k * c,
        h = Math.PI * b.R * k,
        D = W * 0.75,
        pw = pic.naturalWidth,
        ph = pic.naturalHeight;
      for (const q of [-1, 0, 1]) {
        const x0 = -((me.lon + 180) / 360 + q) * w,
          y0 = (-(90 - me.lat) / 180) * h,
          a = Math.max(-D, x0),
          e = Math.min(D, x0 + w),
          t = Math.max(-D, y0),
          f = Math.min(D, y0 + h);
        if (e > a && f > t)
          g.drawImage(
            pic,
            ((a - x0) / w) * pw,
            ((t - y0) / h) * ph,
            Math.max(0.01, ((e - a) / w) * pw),
            Math.max(0.01, ((f - t) / h) * ph),
            a,
            t,
            e - a,
            f - t,
          );
      }
    }
    const r = b.terrain && reach < b.R * 0.35 ? this._relief(b, me.up, me.north, me.east, reach) : null;
    if (r) {
      const [x, y] = r.away(me.up),
        s = r.reach * 3 * k;
      g.imageSmoothingEnabled = true;
      g.drawImage(r.o, -x * k - s / 2, y * k - s / 2, s, s);
    }
    g.restore();
    const cs = Math.cos(-me.turn),
      sn = Math.sin(-me.turn),
      dot = (p: Vector3, q: Vector3) => p.x * q.x + p.y * q.y + p.z * q.z;
    let names = 0;
    for (const [d, col, size, keep, text, name] of marks) {
      const z = clamp(dot(d, me.up), -1, 1),
        x = dot(d, me.east),
        y = -dot(d, me.north),
        l = Math.hypot(x, y) || 1,
        s = (Math.acos(z) * b.R * k) / l,
        X = (x * cs - y * sn) * s,
        Y = (x * sn + y * cs) * s;
      this._dot(W, X, Y, col, size, keep, text);
      if (name && names < 4 && Math.hypot(X, Y) < half - 14) {
        names++;
        this._name(half + X, half + Y - 11, name);
      }
    }
    this._rim(W, me.turn, sky);
  }
  _name(x: number, y: number, text: string) {
    const g = this.g,
      name = tr(text);
    g.font = '800 10px Nunito, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 3;
    g.strokeStyle = '#120a24';
    g.strokeText(name, x, y);
    g.fillStyle = '#f0e8d8';
    g.fillText(name, x, y);
  }
  /** In space: the worlds and stations around you. The way is right; near and far are squeezed together. */
  space(list: NearbyPoint[], goal: string | null | undefined) {
    const W = this._start();
    if (!W) return;
    const g = this.g,
      half = W / 2;
    g.fillStyle = '#120a24';
    g.fillRect(0, 0, W, W);
    g.strokeStyle = '#ffffff2e';
    g.lineWidth = 1;
    for (const k of [0.33, 0.66]) {
      g.beginPath();
      g.arc(half, half, half * k, 0, TAU);
      g.stroke();
    }
    const names: [x: number, y: number, name: string][] = [];
    for (const q of list.sort((a, b) => b.d - a.d)) {
      const l = Math.hypot(q.x, q.y) || 1,
        on = q.name === goal,
        wide = q.near ? clamp(Math.asin(Math.min(1, q.R / q.d)) * half * 0.3, 7, half * 0.3) : 0,
        r = clamp((Math.log10(Math.max(1, q.d)) - 5) / 8, 0.12, 1) * (half - 12),
        away = q.near ? Math.max(r, wide + 13) : r,
        x = (q.x / l) * away,
        y = (q.y / l) * away,
        pic = q.near ? worldPicture(this.pictures, q.map) : null;
      if (q.near) {
        g.save();
        g.beginPath();
        g.arc(half + x, half + y, wide, 0, TAU);
        g.fillStyle = q.col;
        g.fill();
        if (pic) {
          g.clip();
          g.drawImage(
            pic,
            pic.naturalWidth / 4,
            0,
            pic.naturalWidth / 2,
            pic.naturalHeight,
            half + x - wide,
            half + y - wide,
            wide * 2,
            wide * 2,
          );
        }
        g.restore();
        g.strokeStyle = on ? '#ffc21a' : '#120a1c';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(half + x, half + y, wide, 0, TAU);
        g.stroke();
      } else this._dot(W, x, y, on ? '#ffc21a' : q.col, on ? 6 : q.craft ? 3 : 4, true);
      if (on || q.near || q.close)
        names.push([
          half + x * 0.85,
          clamp(half + y + (y > 0 ? -(wide || 5) - 8 : (wide || 5) + 9), 12, W - 12),
          q.name,
        ]);
    }
    const put: [x: number, y: number, name: string][] = [];
    for (const q of names.reverse())
      if (!put.some((p) => Math.abs(p[1] - q[1]) < 11 && Math.abs(p[0] - q[0]) < 46)) {
        put.push(q);
        this._name(...q);
      }
    g.restore();
    this._me(W);
  }
}
