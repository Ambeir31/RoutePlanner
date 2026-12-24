export type LL = [number, number]; // lon, lat

/** Point `meters` away from `p` in direction `bearingDeg` (0 = north, 90 = east). */
export function offset(p: LL, bearingDeg: number, meters: number): LL {
  const b = (bearingDeg * Math.PI) / 180;
  const dLat = (Math.cos(b) * meters) / 111320;
  const dLon = (Math.sin(b) * meters) / (111320 * Math.cos((p[1] * Math.PI) / 180));
  return [p[0] + dLon, p[1] + dLat];
}

/** Triangle through the start with side length `r`: start -> w1 -> w2 -> start. */
export function triangle(start: LL, r: number, bearing: number): LL[] {
  return [start, offset(start, bearing, r), offset(start, bearing + 60, r), start];
}

/** One number per grid cell (1/n degree). Numbers instead of text: long rides have thousands of points and the server gets little time. */
export const gridKey = (n: number) => (c: number[]) => Math.round((c[0] + 180) * n) * 1e8 + Math.round((c[1] + 90) * n);

/** Share of the route that re-uses ground it already covered (out-and-back, repeated streets). 0..1 */
export function selfOverlap(coords: number[][]): number {
  const key = gridKey(4000), seq: number[] = [];
  for (const c of coords) { const k = key(c); if (seq[seq.length - 1] !== k) seq.push(k); }
  const lastSeen = new Map<number, number>();
  let repeats = 0;
  seq.forEach((k, i) => {
    const j = lastSeen.get(k);
    if (j !== undefined && i - j > 12) repeats++;
    lastSeen.set(k, i);
  });
  return seq.length ? repeats / seq.length : 0;
}

/** Straight-line metres between two [lon, lat] points (fine for short steps). */
export function metres(a: number[], b: number[]): number {
  const x = (b[0] - a[0]) * 111320 * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180), y = (b[1] - a[1]) * 111320;
  return Math.sqrt(x * x + y * y);
}

/**
 * The same place gets the same small number, so stretches of road can be compared quickly.
 * A small hand-made lookup table: this runs over tens of thousands of points and the free server allows only ~10 ms.
 */
function places(coords: number[][]): Int32Array {
  const n = coords.length, out = new Int32Array(n), xs = new Int32Array(n), ys = new Int32Array(n);
  let size = 16; while (size < n * 2) size *= 2;
  const table = new Int32Array(size); let count = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.round(coords[i][0] * 1e5), y = Math.round(coords[i][1] * 1e5);
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)); h = (h ^ (h >>> 15)) & (size - 1);
    while (table[h] && (xs[table[h] - 1] !== x || ys[table[h] - 1] !== y)) h = (h + 1) & (size - 1);
    if (!table[h]) { xs[count] = x; ys[count] = y; table[h] = ++count; }
    out[i] = table[h] - 1;
  }
  return out;
}

export interface Tidy { coords: number[][]; distance: number; twice: number }
/**
 * Cleans up a route in one go:
 * - dead ends (out and straight back) are removed;
 * - side trips (up a road, a small round, back down that road) are cut when they are a small part of the route;
 *   the dead-end street at your own front door has to stay;
 * and measures the length and the share (0..1) on road that is used twice, in either direction.
 */
export function tidyRoute(raw: number[][], maxShare = 0.25): Tidy {
  const all = places(raw), idx: number[] = [];
  for (let i = 0; i < raw.length; i++) { // dead ends cancel out like "there and back" steps
    const k = idx.length;
    if (k && all[idx[k - 1]] === all[i]) continue;
    if (k > 1 && all[idx[k - 2]] === all[i]) { idx.pop(); continue; }
    idx.push(i);
  }
  const n = idx.length, v = new Int32Array(n), visits = new Uint16Array(raw.length), cum = new Float64Array(n);
  for (let i = 0; i < n; i++) { v[i] = all[idx[i]]; visits[v[i]]++; if (i) cum[i] = cum[i - 1] + metres(raw[idx[i - 1]], raw[idx[i]]); }
  const back = new Map<number, number>();
  for (let i = 1; i < n; i++) if (visits[v[i]] > 1 && visits[v[i - 1]] > 1) back.set(v[i - 1] * 1e6 + v[i], i);
  const max = cum[n - 1] * maxShare, coords: number[][] = [], seen = new Set<number>();
  let distance = 0, twice = 0;
  for (let i = 0; i < n; i++) {
    coords.push(raw[idx[i]]);
    // Does the route come back along the stretch that starts here? Then continue from that moment.
    const j = i + 1 < n && visits[v[i]] > 1 ? back.get(v[i + 1] * 1e6 + v[i]) : undefined;
    if (j !== undefined && j > i + 1 && cum[j] - cum[i] <= max) i = j;
    if (i + 1 >= n) break;
    const d = cum[i + 1] - cum[i]; distance += d;
    if (visits[v[i]] < 2 || visits[v[i + 1]] < 2) continue; // only places you pass twice can be on a repeated stretch
    const k = Math.min(v[i], v[i + 1]) * 1e6 + Math.max(v[i], v[i + 1]);
    if (seen.has(k)) twice += d; else seen.add(k);
  }
  return { coords, distance, twice: distance ? twice / distance : 0 };
}

/** Shortest distance in metres from a point to a route line. */
export function away(p: number[], coords: number[][]): number {
  const kx = 111320 * Math.cos((p[1] * Math.PI) / 180), ky = 111320; let best = Infinity;
  for (let i = 1; i < coords.length; i++) {
    const ax = (coords[i - 1][0] - p[0]) * kx, ay = (coords[i - 1][1] - p[1]) * ky, dx = (coords[i][0] - coords[i - 1][0]) * kx, dy = (coords[i][1] - coords[i - 1][1]) * ky;
    const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, (ax + t * dx) ** 2 + (ay + t * dy) ** 2);
  }
  return Math.sqrt(best);
}
