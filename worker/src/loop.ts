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

/** Share of the route that re-uses ground it already covered (out-and-back, repeated streets). 0..1 */
export function selfOverlap(coords: number[][]): number {
  const key = (c: number[]) => `${Math.round(c[0] * 4000)}:${Math.round(c[1] * 4000)}`;
  const seq: string[] = [];
  for (const c of coords) { const k = key(c); if (seq[seq.length - 1] !== k) seq.push(k); }
  const lastSeen = new Map<string, number>();
  let repeats = 0;
  seq.forEach((k, i) => {
    const j = lastSeen.get(k);
    if (j !== undefined && i - j > 12) repeats++;
    lastSeen.set(k, i);
  });
  return seq.length ? repeats / seq.length : 0;
}
