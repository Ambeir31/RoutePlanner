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
export const pathLength = (c: number[][]) => { let d = 0; for (let i = 1; i < c.length; i++) d += metres(c[i - 1], c[i]); return d; };

/**
 * Removes dead-end detours: stretches that go out and come straight back over the same road.
 * They appear when a helper waypoint happens to lie in a side street. Works like cancelling "there and back" steps.
 */
export function trimSpurs(coords: number[][]): number[][] {
  const key = gridKey(1e5), out: number[][] = [], keys: number[] = [];
  for (const c of coords) {
    const k = key(c);
    if (keys[keys.length - 1] === k) continue;
    if (keys[keys.length - 2] === k) { out.pop(); keys.pop(); continue; }
    out.push(c); keys.push(k);
  }
  return out;
}
