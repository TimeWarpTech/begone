export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const G = [
  1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1,
  -1,
];

/** Seeded 3D simplex noise, plus fractal and ridged variants. Output is about -1..1. */
export function makeNoise(seed: number) {
  const r = rng(seed),
    p = new Uint8Array(512),
    s = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    [s[i], s[j]] = [s[j], s[i]];
  }
  for (let i = 0; i < 512; i++) p[i] = s[i & 255];
  const corner = (g: number, x: number, y: number, z: number) => {
    let t = 0.6 - x * x - y * y - z * z;
    if (t < 0) return 0;
    t *= t;
    g = (g % 12) * 3;
    return t * t * (G[g] * x + G[g + 1] * y + G[g + 2] * z);
  };
  const n3 = (x: number, y: number, z: number) => {
    const k = (x + y + z) / 3;
    const i = Math.floor(x + k),
      j = Math.floor(y + k),
      l = Math.floor(z + k),
      t = (i + j + l) / 6;
    const x0 = x - i + t,
      y0 = y - j + t,
      z0 = z - l + t;
    let a: number, b: number, c: number, d: number, e: number, f: number;
    if (x0 >= y0) {
      if (y0 >= z0) {
        a = 1;
        b = 0;
        c = 0;
        d = 1;
        e = 1;
        f = 0;
      } else if (x0 >= z0) {
        a = 1;
        b = 0;
        c = 0;
        d = 1;
        e = 0;
        f = 1;
      } else {
        a = 0;
        b = 0;
        c = 1;
        d = 1;
        e = 0;
        f = 1;
      }
    } else if (y0 < z0) {
      a = 0;
      b = 0;
      c = 1;
      d = 0;
      e = 1;
      f = 1;
    } else if (x0 < z0) {
      a = 0;
      b = 1;
      c = 0;
      d = 0;
      e = 1;
      f = 1;
    } else {
      a = 0;
      b = 1;
      c = 0;
      d = 1;
      e = 1;
      f = 0;
    }
    const I = i & 255,
      J = j & 255,
      K = l & 255,
      g = 1 / 6;
    return (
      32 *
      (corner(p[I + p[J + p[K]]], x0, y0, z0) +
        corner(p[I + a + p[J + b + p[K + c]]], x0 - a + g, y0 - b + g, z0 - c + g) +
        corner(p[I + d + p[J + e + p[K + f]]], x0 - d + 2 * g, y0 - e + 2 * g, z0 - f + 2 * g) +
        corner(p[I + 1 + p[J + 1 + p[K + 1]]], x0 - 0.5, y0 - 0.5, z0 - 0.5))
    );
  };
  const fbm = (x: number, y: number, z: number, f: number, oct: number) => {
    let s = 0,
      a = 0.5;
    for (let i = 0; i < oct; i++) {
      s += a * n3(x * f + i * 17, y * f, z * f);
      a *= 0.5;
      f *= 2.03;
    }
    return s;
  };
  const ridge = (x: number, y: number, z: number, f: number, oct: number) => {
    let s = 0,
      a = 0.5;
    for (let i = 0; i < oct; i++) {
      const v = 1 - Math.abs(n3(x * f, y * f + i * 9, z * f));
      s += a * v * v;
      a *= 0.5;
      f *= 2.1;
    }
    return s;
  };
  return { n3, fbm, ridge };
}
export const smooth = (a: number, b: number, x: number) => {
  x = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
