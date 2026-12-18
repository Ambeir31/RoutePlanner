import type { RequestParams, Route } from './types';
export async function fetchRoutes(p: RequestParams): Promise<Route[]> {
  const r = await fetch('/api/routes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
  if (!r.ok) throw new Error(`Server ${r.status} ${(await r.text().catch(() => '')).slice(0, 80)}`);
  const j = (await r.json()) as { routes: Route[]; error?: string };
  if (!j.routes.length && j.error) throw new Error(j.error);
  return j.routes;
}
export async function fetchDetails(p: { sport: string; avoidBusy: boolean; surface: string; routes: Route[] }): Promise<{ scores: Route['scores']; ascent: number; ele: number[] | null }[]> {
  const r = await fetch('/api/details', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    sport: p.sport, avoidBusy: p.avoidBusy, surface: p.surface,
    routes: p.routes.map((x) => ({ coords: x.coords, distance: x.distance, turns: x.scores.turnsPerKm * (x.distance / 1000) })),
  }) });
  if (!r.ok) return [];
  return ((await r.json()) as { details: any[] }).details;
}
export async function geocode(q: string, near?: [number, number], final = false) {
  const r = await fetch(`/api/geocode?q=${encodeURIComponent(q)}${near ? `&lon=${near[0]}&lat=${near[1]}` : ''}${final ? '&final=1' : ''}`);
  return ((await r.json()) as { hits: { name: string; lon: number; lat: number }[] }).hits;
}
/** Returns speeds in km/h per sport from intervals.icu threshold pace/speed. */
export async function fetchIntervalsSpeeds(id: string, key: string) {
  const r = await fetch('/api/intervals/sport-settings', { headers: { 'x-athlete-id': id, 'x-api-key': key } });
  if (!r.ok) throw new Error('intervals ' + r.status);
  const list = (await r.json()) as { types?: string[]; threshold_pace?: number }[];
  const out: Partial<Record<'run' | 'walk', number>> = {};
  for (const s of list) {
    if (s.threshold_pace && s.types?.includes('Run')) out.run = Math.round(s.threshold_pace * 3.6 * 0.82 * 10) / 10; // easy ≈ 82% of threshold speed
  }
  return out;
}
