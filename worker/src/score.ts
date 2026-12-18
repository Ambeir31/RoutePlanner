import type { Edge } from './valhalla';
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
export function penalty(s: Scores, p: { avoidBusy: boolean; surface: string; surprise?: boolean }): number {
  let x = s.turnsPerKm * 0.05;
  if (p.avoidBusy) x += (1 - s.quiet) * 3;
  if (p.surface === 'paved') x += (1 - s.paved) * 2;
  if (p.surface === 'unpaved') x += (1 - s.unpaved) * 2;
  if (p.surface === 'mixed') x += Math.abs(s.paved - 0.5);
  if (p.surprise) x -= s.green * 1.5 + s.quiet;
  return x;
}
