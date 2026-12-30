// Downloads and caches the vector tiles of OpenStreetMap, for the game and its workers.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { Z } from '#world/tile.ts';

const SOURCE = 'https://tiles.openfreemap.org/planet';

/** Where the tiles are. It is asked once; after a failure it is asked again. */
export function tileSource(): () => Promise<string> {
  let url: Promise<string> | null = null;
  return () => {
    url ??= (async () => {
      const r = await fetch(SOURCE, { signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw new Error(String(r.status));
      const data: { tiles: string[] } = await r.json();
      return data.tiles[0];
    })().catch((e: unknown) => {
      url = null;
      throw e;
    });
    return url;
  };
}

/** The bytes of one tile, or null where the map has nothing. */
export async function tileBytes(url: string, x: number, y: number): Promise<ArrayBuffer | null> {
  const address = url.replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y));
  const r = await fetch(address, { signal: AbortSignal.timeout(15000) });
  if (r.status === 404 || r.status === 204) return null;
  if (!r.ok) throw new Error(String(r.status));
  return r.arrayBuffer();
}

export const layersOf = (bytes: Uint8Array) => new VectorTile(new PbfReader(bytes)).layers;

/** What was made for the last `most` keys that were used. A failed one is forgotten, so it is tried again. */
export function recent<K, V>(cache: Map<K, Promise<V>>, key: K, most: number, make: () => Promise<V>): Promise<V> {
  const old = cache.get(key);
  if (old) {
    cache.delete(key);
    cache.set(key, old);
    return old;
  }
  const made = make();
  made.catch(() => cache.delete(key));
  cache.set(key, made);
  const first = cache.keys().next();
  if (cache.size > most && !first.done) cache.delete(first.value);
  return made;
}
