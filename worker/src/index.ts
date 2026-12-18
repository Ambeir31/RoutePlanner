import { Hono } from 'hono';
import { penalty, scorePath, type GhPath } from './score';

type Env = { GRAPHHOPPER_KEY: string; ASSETS: Fetcher };
const app = new Hono<{ Bindings: Env }>();
const PROFILE = { run: 'foot', walk: 'hike', road: 'racingbike', gravel: 'mtb' } as const;
const GH = 'https://graphhopper.com/api/1';

async function gh(env: Env, body: Record<string, unknown>): Promise<GhPath[]> {
  const r = await fetch(`${GH}/route?key=${env.GRAPHHOPPER_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ points_encoded: false, elevation: true, instructions: true, 'ch.disable': true,
      details: ['road_class', 'surface'], ...body }),
  });
  if (!r.ok) return [];
  return ((await r.json()) as { paths?: GhPath[] }).paths ?? [];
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
  const round = q.round ?? 0;
  let paths: GhPath[] = [];
  if (q.mode === 'loop') {
    const n = 8;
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
  return c.json({ routes });
});

app.get('/api/geocode', async (c) => {
  const q = c.req.query('q'); if (!q) return c.json({ hits: [] });
  const r = await fetch(`${GH}/geocode?q=${encodeURIComponent(q)}&limit=5&key=${c.env.GRAPHHOPPER_KEY}`);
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
