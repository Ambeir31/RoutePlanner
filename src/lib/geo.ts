export const haversine = (a: number[], b: number[]) => {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
/** Share of route A's cells (~25 m grid) that are also visited by B: 0..1 overlap. */
export function overlap(a: number[][], b: number[][]): number {
  const cell = (c: number[]) => `${Math.round(c[0] * 4000)}:${Math.round(c[1] * 4000)}`;
  const sb = new Set(b.map(cell)); const ca = new Set(a.map(cell));
  let hit = 0; ca.forEach((k) => sb.has(k) && hit++);
  return ca.size ? hit / ca.size : 0;
}
