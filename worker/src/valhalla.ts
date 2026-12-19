// Free OpenStreetMap routing via the public Valhalla server (no key, fair-use).
export type LL = [number, number]; // lon, lat
export interface VPath { coords: number[][]; distance: number; turns: number }
export interface Edge { length: number; surface?: string; road_class?: string; use?: string }

const V = 'https://valhalla1.openstreetmap.de';
const HEAD = { 'content-type': 'application/json', 'user-agent': 'RoutePlanner/1.0 (personal route app)' };
let lastError = '';
export const getError = () => lastError;
export const resetError = () => { lastError = ''; };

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

async function post<T>(path: string, body: unknown): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(V + path, { method: 'POST', headers: HEAD, body: JSON.stringify(body) });
      if (r.ok) return (await r.json()) as T;
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      lastError = `Valhalla ${r.status}: ${j.error ?? 'onbekende fout'}`;
      if (r.status < 500 && r.status !== 429) return null;
    } catch (e) { lastError = `Valhalla onbereikbaar: ${(e as Error).message}`; }
    await new Promise((res) => setTimeout(res, 600)); // be polite, then retry once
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
      use_tracks: paved ? 0 : unpaved ? 1 : 0.5,
      ...(avoidBusy ? { walkway_factor: 0.4, use_living_streets: 1 } : {}),
    } } };
  }
  const type = sport === 'road' ? (unpaved ? 'Cross' : 'Road') : paved ? 'Cross' : 'Mountain';
  return { costing: 'bicycle', costing_options: { bicycle: {
    bicycle_type: type,
    use_roads: avoidBusy ? 0.05 : sport === 'road' ? 0.5 : 0.25,
    avoid_bad_surfaces: paved ? 1 : unpaved ? 0 : sport === 'road' ? 0.6 : 0.2,
    use_trails: paved ? 0 : unpaved ? 1 : sport === 'gravel' ? 0.7 : 0.3,
  } } };
}
export type Costing = ReturnType<typeof costing>;

interface RouteResp { trip: { summary: { length: number }; legs: { shape: string; maneuvers: { type: number }[] }[] } }
/** Backup: public OSRM server (routes only, no surface data) when Valhalla is down or overloaded. */
async function osrmRoute(points: LL[], c: Costing): Promise<VPath | null> {
  try {
    const prof = c.costing === 'bicycle' ? 'routed-bike' : 'routed-foot';
    const r = await fetch(`https://routing.openstreetmap.de/${prof}/route/v1/driving/${points.map((p) => p.join(',')).join(';')}?overview=full&geometries=polyline6&steps=false`, { headers: { 'user-agent': HEAD['user-agent'] } });
    if (!r.ok) return null;
    const d = (await r.json()) as { routes?: { geometry: string; distance: number }[] };
    const x = d.routes?.[0]; if (!x) return null;
    return { coords: decode(x.geometry), distance: x.distance, turns: 0 };
  } catch { return null; }
}

export async function vroute(points: LL[], c: Costing): Promise<VPath | null> {
  const locations = points.map((p, i) => ({ lon: p[0], lat: p[1], type: i === 0 || i === points.length - 1 ? 'break' : 'through' }));
  const d = await post<RouteResp>('/route', { locations, ...c, directions_options: { units: 'kilometers' } });
  if (!d?.trip) return osrmRoute(points, c);
  const coords = d.trip.legs.flatMap((l) => decode(l.shape));
  const turns = d.trip.legs.reduce((n, l) => n + l.maneuvers.filter((m) => m.type >= 9 && m.type <= 16).length, 0);
  return { coords, distance: d.trip.summary.length * 1000, turns };
}

export async function vattributes(coords: number[][], c: Costing): Promise<Edge[]> {
  const step = Math.max(1, Math.floor(coords.length / 300));
  const shape = coords.filter((_, i) => i % step === 0 || i === coords.length - 1).map(([lon, lat]) => ({ lon, lat }));
  const d = await post<{ edges?: (Edge & { length: number })[] }>('/trace_attributes', {
    shape, costing: c.costing, shape_match: 'map_snap',
    filters: { attributes: ['edge.length', 'edge.surface', 'edge.road_class', 'edge.use'], action: 'include' },
  });
  return d?.edges ?? [];
}

/** Elevation for every route point (interpolated from <=250 samples) and total ascent in metres. */
export async function vheights(coords: number[][]): Promise<{ ele: number[]; ascent: number } | null> {
  const step = Math.max(1, Math.ceil(coords.length / 250));
  const idx: number[] = []; for (let i = 0; i < coords.length; i += step) idx.push(i);
  if (idx[idx.length - 1] !== coords.length - 1) idx.push(coords.length - 1);
  const d = await post<{ height?: number[] }>('/height', { shape: idx.map((i) => ({ lon: coords[i][0], lat: coords[i][1] })), range: false });
  const h = d?.height; if (!h || h.length !== idx.length) return null;
  const ele = coords.map((_, i) => {
    let k = 0; while (k < idx.length - 2 && idx[k + 1] < i) k++;
    const t = (i - idx[k]) / Math.max(1, idx[k + 1] - idx[k]);
    return Math.round((h[k] + (h[k + 1] - h[k]) * Math.min(1, Math.max(0, t))) * 10) / 10;
  });
  const sm = h.map((_, i) => (h[Math.max(0, i - 1)] + h[i] + h[Math.min(h.length - 1, i + 1)]) / 3);
  let ascent = 0; for (let i = 1; i < sm.length; i++) if (sm[i] > sm[i - 1]) ascent += sm[i] - sm[i - 1];
  return { ele, ascent: Math.round(ascent) };
}

/** Run async jobs with limited concurrency (kind to the free public server). */
export async function pool<T>(jobs: (() => Promise<T>)[], n = 4): Promise<T[]> {
  const out: T[] = new Array(jobs.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}
