// Free OpenStreetMap routing via the public Valhalla server (no key, fair-use).
import { metres, tidyRoute, type Tidy } from './loop';
export type LL = [number, number]; // lon, lat
export interface VPath extends Tidy { turns: number }
export interface Edge { length: number; surface?: string; road_class?: string; use?: string }

const V = 'https://valhalla1.openstreetmap.de';
const HEAD = { 'content-type': 'application/json', 'user-agent': 'RoutePlanner/1.0 (personal route app)' };
/** Collects why requests failed, per incoming request (never shared between users). */
export interface Ctx { noRoad?: boolean; down?: boolean }

export function decode(s: string, prec = 6): number[][] {
  const out: number[][] = []; let i = 0, lat = 0, lon = 0; const f = 10 ** prec;
  while (i < s.length) {
    for (let k = 0; k < 2; k++) {
      let sh = 0, res = 0, b: number;
      do { b = s.charCodeAt(i++) - 63; res |= (b & 31) << sh; sh += 5; } while (b >= 32);
      const v = res & 1 ? ~(res >> 1) : res >> 1;
      if (k === 0) lat += v; else lon += v;
    }
    out.push([lon / f, lat / f]);
  }
  return out;
}

async function post<T>(path: string, body: unknown, ctx: Ctx = {}): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(V + path, { method: 'POST', headers: HEAD, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
      if (r.ok) return (await r.json()) as T;
      const j = (await r.json().catch(() => ({}))) as { error_code?: number };
      if (r.status < 500 && r.status !== 429) { if (j.error_code === 171 || j.error_code === 442) ctx.noRoad = true; return null; }
      ctx.down = true;
    } catch { ctx.down = true; }
    if (attempt === 0) await new Promise((res) => setTimeout(res, 500)); // be polite, then retry once
  }
  return null;
}

export type Sport = 'run' | 'walk' | 'road' | 'gravel';
/** Map the app's sport + filters onto Valhalla costing. */
export function costing(sport: Sport, avoidBusy: boolean, surface: string) {
  const paved = surface === 'paved', unpaved = surface === 'unpaved';
  if (sport === 'run' || sport === 'walk') {
    return { costing: 'pedestrian', costing_options: { pedestrian: {
      walking_speed: sport === 'run' ? 8 : 5,
      use_tracks: paved ? 0 : unpaved ? 1 : 0.5, use_ferry: 0,
      walkway_factor: unpaved ? 0.3 : avoidBusy ? 0.4 : 1, ...(avoidBusy ? { use_living_streets: 1 } : {}),
    } } };
  }
  const type = sport === 'road' ? (unpaved ? 'Cross' : 'Road') : paved ? 'Cross' : 'Mountain';
  return { costing: 'bicycle', costing_options: { bicycle: {
    bicycle_type: type, use_ferry: 0,
    use_roads: avoidBusy ? 0.05 : sport === 'road' ? 0.5 : 0.25,
    avoid_bad_surfaces: paved ? 1 : unpaved ? 0 : sport === 'road' ? 0.6 : 0.2,
    use_trails: paved ? 0 : unpaved ? 1 : sport === 'gravel' ? 0.7 : 0.3,
  } } };
}
export type Costing = ReturnType<typeof costing>;

interface RouteResp { trip: { legs: { shape: string; maneuvers: { type: number }[] }[] } }
/** Drop dead-end detours and measure what is left. */
const tidy = (raw: number[][], turns: number): VPath => ({ ...tidyRoute(raw), turns });

/** Backup: public OSRM server (routes only, filters not supported) when Valhalla is down or overloaded. */
async function osrmRoute(points: LL[], c: Costing): Promise<VPath | null> {
  try {
    const prof = c.costing === 'bicycle' ? 'routed-bike' : 'routed-foot';
    const r = await fetch(`https://routing.openstreetmap.de/${prof}/route/v1/driving/${points.map((p) => p.join(',')).join(';')}?overview=full&geometries=polyline6&steps=false`, { headers: { 'user-agent': HEAD['user-agent'] }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const x = ((await r.json()) as { routes?: { geometry: string }[] }).routes?.[0];
    return x ? tidy(decode(x.geometry), 0) : null;
  } catch { return null; }
}

export async function vroute(points: LL[], c: Costing, ctx: Ctx = {}): Promise<VPath | null> {
  const locations = points.map((p, i) => ({ lon: p[0], lat: p[1], type: i === 0 || i === points.length - 1 ? 'break' : 'through' }));
  const mine: Ctx = {};
  const d = await post<RouteResp>('/route', { locations, ...c, directions_type: 'maneuvers' }, mine);
  ctx.noRoad ||= mine.noRoad; ctx.down ||= mine.down;
  const path = d?.trip
    ? tidy(d.trip.legs.flatMap((l) => decode(l.shape)), d.trip.legs.reduce((n, l) => n + l.maneuvers.filter((m) => m.type >= 9 && m.type <= 16).length, 0))
    : mine.down ? await osrmRoute(points, c) : null;
  if (!path || path.coords.length < 2) return null;
  // The start was snapped to a road far away (sea, lake, nature reserve): that is not a usable route.
  if (metres(points[0], path.coords[0]) > 1500) { ctx.noRoad = true; return null; }
  return path;
}

/** Real road distances in metres from every `from` to every `to` (at most 100 pairs per request); a rough guess where unknown. */
export async function vmatrix(from: LL[], to: LL[], c: Costing): Promise<number[][]> {
  const ll = (l: LL[]) => l.map(([lon, lat]) => ({ lon, lat }));
  const d = await post<{ sources_to_targets?: { distances?: (number | null)[][] } }>('/sources_to_targets', { sources: ll(from), targets: ll(to), ...c, verbose: false, units: 'kilometers' });
  const m = d?.sources_to_targets?.distances;
  return from.map((a, i) => to.map((b, j) => { const x = m?.[i]?.[j]; return x == null ? metres(a, b) * 1.3 : x * 1000; }));
}

export interface Spot { at: LL; surface: string; use: string; road: string; away: number; deadEnd: boolean }
/** Which road lies nearest to each point, and what kind of road is it? (one request for all points) */
export async function vlocate(points: LL[], c: Costing): Promise<(Spot | null)[]> {
  type Hit = { correlated_lon: number; correlated_lat: number; distance?: number; edge?: { not_thru?: boolean; classification?: { surface?: string; use?: string; classification?: string } } };
  const d = await post<{ edges?: Hit[] | null }[]>('/locate', { locations: points.map(([lon, lat]) => ({ lon, lat })), costing: c.costing, verbose: true });
  if (!Array.isArray(d)) return points.map(() => null);
  return points.map((p, i) => {
    const e = d[i]?.edges?.[0]; if (!e) return null;
    const k = e.edge?.classification ?? {}, at: LL = [e.correlated_lon, e.correlated_lat];
    return { at, surface: k.surface ?? '', use: k.use ?? '', road: k.classification ?? '', away: metres(p, at), deadEnd: !!e.edge?.not_thru };
  });
}

export async function vattributes(coords: number[][], c: Costing): Promise<Edge[]> {
  const step = Math.max(1, Math.floor(coords.length / 200));
  const shape = coords.filter((_, i) => i % step === 0 || i === coords.length - 1).map(([lon, lat]) => ({ lon, lat }));
  const d = await post<{ edges?: (Edge & { length: number })[] }>('/trace_attributes', {
    shape, costing: c.costing, shape_match: 'map_snap',
    filters: { attributes: ['edge.length', 'edge.surface', 'edge.road_class', 'edge.use'], action: 'include' },
  });
  return d?.edges ?? [];
}

/** Total climb in metres. Ignores wobbles under `min` metres: elevation data is noisy and would inflate the total. */
export function climb(h: number[], min = 4): number {
  let up = 0, low = h[0], high = h[0];
  for (const x of h) {
    if (x > high) high = x;
    else if (high - x >= min) { if (high - low >= min) up += high - low; low = high = x; } // a real descent started
    if (x < low) low = high = x;
  }
  return Math.round(high - low >= min ? up + high - low : up);
}

/** Smoothed elevation for every route point and total ascent in metres; one request for all routes together. */
export async function vheights(routes: number[][][]): Promise<({ ele: number[]; ascent: number } | null)[]> {
  const shape: { lon: number; lat: number }[] = [];
  const parts = routes.map((coords) => { // sample evenly along the route
    const cum = [0]; for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + metres(coords[i - 1], coords[i]));
    const total = cum[cum.length - 1] || 1, n = Math.min(300, Math.max(2, Math.round(total / 40))), from = shape.length;
    for (let s = 0, i = 0; s <= n; s++) {
      const d = (s / n) * total; while (i < cum.length - 2 && cum[i + 1] < d) i++;
      const f = Math.min(1, (d - cum[i]) / (cum[i + 1] - cum[i] || 1));
      shape.push({ lon: coords[i][0] + (coords[i + 1][0] - coords[i][0]) * f, lat: coords[i][1] + (coords[i + 1][1] - coords[i][1]) * f });
    }
    return { cum, total, n, from };
  });
  const all = (await post<{ height?: (number | null)[] }>('/height', { shape, range: false }))?.height;
  return parts.map(({ cum, total, n, from }) => {
    const h = all?.slice(from, from + n + 1);
    if (h?.length !== n + 1 || h.some((x) => x == null)) return null;
    const sm = h.map((_, i) => { const w = h.slice(Math.max(0, i - 2), i + 3) as number[]; return w.reduce((a, b) => a + b, 0) / w.length; });
    const ele = cum.map((d) => { const x = (d / total) * n, k = Math.min(n - 1, Math.floor(x)); return Math.round((sm[k] + (sm[k + 1] - sm[k]) * (x - k)) * 10) / 10; });
    return { ele, ascent: climb(sm) };
  });
}

/** Run async jobs with limited concurrency (kind to the free public server). */
export async function pool<T>(jobs: (() => Promise<T>)[], n = 4): Promise<T[]> {
  const out: T[] = new Array(jobs.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}
