import { Hono } from 'hono';
import { penalty, scorePath, type GhPath } from './score';

type Env = { GRAPHHOPPER_KEY: string; ASSETS: Fetcher };
const app = new Hono<{ Bindings: Env }>();
const PROFILE = { run: 'foot', walk: 'hike', road: 'racingbike', gravel: 'mtb' } as const;
const GH = 'https://graphhopper.com/api/1';

let lastError = '';
async function gh(env: Env, body: Record<string, unknown>): Promise<GhPath[]> {
  const base = { points_encoded: false, instructions: true, 'ch.disable': true, details: ['road_class', 'surface'], ...body };
  // Try with elevation first; some plans reject it, so retry without.
  for (const elevation of [true, false]) {
    const r = await fetch(`${GH}/route?key=${encodeURIComponent((env.GRAPHHOPPER_KEY ?? '').trim())}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...base, elevation }),
    });
    const j = (await r.json().catch(() => ({}))) as { paths?: GhPath[]; message?: string; hints?: { message?: string }[] };
    if (r.ok) return j.paths ?? [];
    lastError = `GraphHopper ${r.status}: ${j.message ?? j.hints?.[0]?.message ?? 'onbekende fout'}`;
    if (r.status === 401 || r.status === 429) break;
  }
  return [];
}
const cellKey = (c: number[]) => `${Math.round(c[0] * 4000)}:${Math.round(c[1] * 4000)}`;
const cells = (p: GhPath) => new Set(p.points.coordinates.map(cellKey));
const ov = (a: Set<string>, b: Set<string>) => { let h = 0; a.forEach((k) => b.has(k) && h++); return a.size ? h / a.size : 0; };
const hash = (p: GhPath) => { const c = p.points.coordinates; return `${c.length}:${Math.round(p.distance)}:${cellKey(c[Math.floor(c.length / 2)])}`; };

app.post('/api/routes', async (c) => {
  const q = await c.req.json<any>();
  const profile = PROFILE[q.sport as keyof typeof PROFILE];
  if (!profile) return c.json({ error: 'sport' }, 400);
  const env = c.env;
  lastError = '';
  const round = q.round ?? 0;
  let paths: GhPath[] = [];
  if (q.mode === 'loop') {
    const n = 4;
    const calls = Array.from({ length: n }, (_, i) => gh(env, {
      profile, points: [q.start], algorithm: 'round_trip',
      'round_trip.distance': q.distanceKm * 1000, 'round_trip.seed': round * 100 + i,
      heading: (i * 360) / n + round * 17,
    }));
    paths = (await Promise.all(calls)).flat();
  } else {
    paths = await gh(env, { profile, points: [q.start, q.end], algorithm: 'alternative_route', 'alternative_route.max_paths': 3 });
    if (paths.length < 3) {
      const [a, b] = [q.start, q.end];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
      const extra = await Promise.all([0.25, -0.25].map((k) => gh(env, { profile, points: [a, [mx - dy * k, my + dx * k], b], algorithm: undefined })));
      paths = paths.concat(extra.flat());
    }
  }
  const seen = new Set<string>(q.exclude ?? []);
  const cand = paths
    .filter((p) => p.points?.coordinates?.length > 1)
    .map((p) => ({ p, s: scorePath(p), h: hash(p), cells: cells(p) }))
    .filter((x) => !seen.has(x.h))
    .map((x) => ({ ...x, pen: penalty(x.s, q) + (q.mode === 'loop' ? Math.abs(x.p.distance / 1000 - q.distanceKm) / q.distanceKm * 4 : 0) }))
    .sort((a, b) => a.pen - b.pen);
  const picked: typeof cand = [];
  for (const x of cand) {
    if (picked.every((y) => ov(x.cells, y.cells) < 0.6)) picked.push(x);
    if (picked.length === (q.surprise ? 1 : 3)) break;
  }
  const routes = picked.map((x, i) => ({
    id: x.h, label: 'ABC'[i], coords: x.p.points.coordinates, distance: x.p.distance,
    ascent: x.p.ascend ?? 0, scores: x.s,
  }));
  return c.json({ routes, error: routes.length ? undefined : lastError || 'Geen geschikte route gevonden' });
});

// Open /api/health in the browser to test the GraphHopper key and plan.
app.get('/api/health', async (c) => {
  if (!c.env.GRAPHHOPPER_KEY) return c.json({ ok: false, problem: 'GRAPHHOPPER_KEY ontbreekt in Cloudflare (Settings > Variables and Secrets)' });
  const raw = c.env.GRAPHHOPPER_KEY;
  const out: Record<string, string> = { sleutel_lengte: String(raw.trim().length) + ' tekens (GraphHopper-sleutels zijn meestal 36)', spaties_of_regeleinden_rondom: String(raw !== raw.trim()) };
  for (const [name, body] of Object.entries({
    foot: { profile: 'foot', points: [[4.3517, 50.8503], [4.3617, 50.8603]] },
    loop: { profile: 'foot', points: [[4.3517, 50.8503]], algorithm: 'round_trip', 'round_trip.distance': 5000, 'round_trip.seed': 1 },
  })) { lastError = ''; const p = await gh(c.env, body as any); out[name] = p.length ? `ok (${Math.round(p[0].distance)} m)` : lastError; }
  return c.json(out);
});

app.get('/api/geocode', async (c) => {
  const q = c.req.query('q'); if (!q) return c.json({ hits: [] });
  const r = await fetch(`${GH}/geocode?q=${encodeURIComponent(q)}&limit=5&key=${encodeURIComponent((c.env.GRAPHHOPPER_KEY ?? '').trim())}`);
  const j = (await r.json()) as any;
  return c.json({ hits: (j.hits ?? []).map((h: any) => ({ name: [h.name, h.street, h.city, h.country].filter(Boolean).join(', '), lon: h.point.lng, lat: h.point.lat })) });
});

app.get('/api/intervals/sport-settings', async (c) => {
  const id = c.req.header('x-athlete-id'), key = c.req.header('x-api-key');
  if (!id || !key) return c.json({ error: 'missing credentials' }, 400);
  const r = await fetch(`https://intervals.icu/api/v1/athlete/${encodeURIComponent(id)}/sport-settings`, {
    headers: { authorization: 'Basic ' + btoa(`API_KEY:${key}`) },
  });
  return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json' } });
});

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));
export default app;
