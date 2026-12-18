type Detail = [number, number, string][];
export interface GhPath {
  distance: number; ascend?: number;
  points: { coordinates: number[][] };
  instructions?: { sign: number }[];
  details?: { road_class?: Detail; surface?: Detail };
}
const BUSY = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const CALM = new Set(['path', 'track', 'footway', 'cycleway', 'pedestrian', 'bridleway', 'steps', 'living_street', 'service']);
const PAVED = new Set(['asphalt', 'paved', 'concrete', 'paving_stones', 'sett', 'cobblestone', 'metal', 'concrete:plates', 'concrete:lanes']);
const UNPAVED = new Set(['unpaved', 'gravel', 'fine_gravel', 'compacted', 'dirt', 'ground', 'grass', 'sand', 'mud', 'earth', 'pebblestone', 'wood', 'ground']);

function share(path: GhPath, d: Detail | undefined, pred: (v: string) => boolean): number {
  if (!d?.length) return 0;
  let hit = 0, tot = 0;
  for (const [a, b, v] of d) { const n = b - a; tot += n; if (pred(v)) hit += n; }
  return tot ? hit / tot : 0;
}
export function scorePath(path: GhPath) {
  const km = path.distance / 1000;
  const turns = (path.instructions ?? []).filter((i) => Math.abs(i.sign) >= 1 && Math.abs(i.sign) <= 3 || Math.abs(i.sign) >= 6 && Math.abs(i.sign) <= 7).length;
  const rc = path.details?.road_class, sf = path.details?.surface;
  return {
    quiet: 1 - share(path, rc, (v) => BUSY.has(v)),
    green: share(path, rc, (v) => CALM.has(v)),
    turnsPerKm: km ? turns / km : 0,
    paved: share(path, sf, (v) => PAVED.has(v)),
    unpaved: share(path, sf, (v) => UNPAVED.has(v)),
  };
}
export type Scores = ReturnType<typeof scorePath>;
export function penalty(s: Scores, p: { avoidBusy: boolean; surface: string; surprise?: boolean }): number {
  let x = s.turnsPerKm * 0.05;
  if (p.avoidBusy) x += (1 - s.quiet) * 3;
  if (p.surface === 'paved') x += (1 - s.paved) * 2;
  if (p.surface === 'unpaved') x += (1 - s.unpaved) * 2;
  if (p.surface === 'mixed') x += Math.abs(s.paved - 0.5);
  if (p.surprise) x -= s.green * 1.5 + s.quiet;
  return x;
}
