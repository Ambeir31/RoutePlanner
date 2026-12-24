import type { Edge, Spot } from './valhalla';
const BUSY = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const GREEN_USE = new Set(['footway', 'path', 'track', 'cycleway', 'pedestrian', 'bridleway', 'mountain_bike', 'cycle_street', 'living_street']);
const UNPAVED = new Set(['compacted', 'dirt', 'gravel', 'path']);

function share(edges: Edge[], pred: (e: Edge) => boolean): number {
  let hit = 0, tot = 0;
  for (const e of edges) { tot += e.length; if (pred(e)) hit += e.length; }
  return tot ? hit / tot : 0;
}
export function scoreEdges(edges: Edge[], distanceM: number, turns: number) {
  const km = distanceM / 1000;
  return {
    quiet: edges.length ? 1 - share(edges, (e) => BUSY.has(e.road_class ?? '')) : 0.5,
    green: share(edges, (e) => GREEN_USE.has(e.use ?? '')),
    turnsPerKm: km ? turns / km : 0,
    paved: share(edges, (e) => (e.surface ?? '').startsWith('paved')),
    unpaved: share(edges, (e) => UNPAVED.has(e.surface ?? '')),
  };
}
export type Scores = ReturnType<typeof scoreEdges>;
/** Lower is better. The filters weigh heavily: someone who switches one on expects to see the difference. */
export function penalty(s: Scores, p: { avoidBusy: boolean; surface: string }): number {
  let x = Math.min(s.turnsPerKm, 10) * 0.05;
  if (p.avoidBusy) x += (1 - s.quiet) * 4;
  if (p.surface === 'paved') x += (1 - s.paved) * 4;
  if (p.surface === 'unpaved') x += (1 - s.unpaved) * 4;
  if (p.surface === 'mixed') x += Math.abs(s.paved - 0.5) * 2;
  return x;
}

/** How unsuitable is this road as a point to pass through, given the filters? 0 = ideal. */
export function badSpot(s: Spot, p: { avoidBusy: boolean; surface: string }): number {
  let x = Math.min(1, s.away / 500);
  if (['driveway', 'parking_aisle', 'alley', 'steps', 'ferry', 'drive_through'].includes(s.use)) x += 1.5;
  if (BUSY.has(s.road)) x += p.avoidBusy ? 1.2 : 0.3; else if (p.avoidBusy && s.road === 'tertiary') x += 0.4;
  if (s.deadEnd) x += 1.5;
  const hard = s.surface.startsWith('paved');
  if (p.surface === 'paved' && !hard) x += 1;
  if (p.surface === 'unpaved' && hard) x += 1;
  return x;
}
