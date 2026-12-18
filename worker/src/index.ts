import { Hono } from 'hono';
import { penalty, scorePath, type GhPath } from './score';
import { selfOverlap, triangle, type LL } from './loop';

type Env = { GRAPHHOPPER_KEY: string; ASSETS: Fetcher };
const app = new Hono<{ Bindings: Env }>();
const PROFILE = { run: 'foot', walk: 'hike', road: 'racingbike', gravel: 'mtb' } as const;
const GH = 'https://graphhopper.com/api/1';

let lastError = '';
// Free GraphHopper plans only have a few profiles; fall back to the closest one if a profile is refused.
const FALLBACK: Record<string, string> = { hike: 'foot', racingbike: 'bike', mtb: 'bike' };
async function gh(env: Env, body: Record<string, unknown>): Promise<GhPath[]> {
  const key = encodeURIComponent((env.GRAPHHOPPER_KEY ?? '').trim());
  let profile = body.profile as string;
  for (let attempt = 0; attempt < 3; attempt++) {
    // `ch.disable` (flexible mode) is NOT used: free plans reject it.
    const payload = { points_encoded: false, instructions: true, details: ['road_class', 'surface'], elevation: attempt === 0, ...body, profile };
    const r = await fetch(`${GH}/route?key=${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    const j = (await r.json().catch(() => ({}))) as { paths?: GhPath[]; message?: string; hints?: { message?: string }[] };
    if (r.ok) return j.paths ?? [];
    const msg = j.message ?? j.hints?.[0]?.message ?? 'onbekende fout';
    lastError = `GraphHopper ${r.status}: ${msg}`;
    if (r.status === 401 || r.status === 429) break;
    if (/profile/i.test(msg) && FALLBACK[profile]) profile = FALLBACK[profile];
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
  const dist = (q.distanceKm as number) * 1000;
  if (q.mode === 'loop') {
    // Build loops ourselves: a triangle of waypoints around the start, scaled so the real road distance matches.
    const bearing0 = (round * 23) % 360;
    let r = dist / 3 / 1.35;
    const probe = await Promise.all([0, 120, 240].map((d) => gh(env, { profile, points: triangle(q.start, r, bearing0 + d) })));
    const got = probe.flat().map((p) => p.distance);
    if (got.length) r *= dist / (got.reduce((a, b) => a + b, 0) / got.length);
    const finals = await Promise.all([0, 60, 120, 180, 240, 300].map((d, i) => gh(env, { profile, points: triangle(q.start, r * (0.9 + (i % 3) * 0.1), bearing0 + d + 30) })));
    paths = finals.flat().concat(probe.flat());
  } else {
    const [a, b] = [q.start as LL, q.end as LL];
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
    const via = [0.2, -0.2, 0.4, -0.4].map((k) => [mx - dy * k, my + dx * k] as LL);
    const res = await Promise.all([gh(env, { profile, points: [a, b] }), ...via.map((v) => gh(env, { profile, points: [a, v, b] }))]);
    paths = res.flat();
  }
  const seen = new Set<string>(q.exclude ?? []);
  const cand = paths
    .filter((p) => p.points?.coordinates?.length > 1)
    .map((p) => ({ p, s: scorePath(p), h: hash(p), cells: cells(p) }))
    .filter((x) => !seen.has(x.h))
    .map((x) => ({ ...x, pen: penalty(x.s, q) + (q.mode === 'loop' ? Math.abs(x.p.distance / 1000 - q.distanceKm) / q.distanceKm * 4 + selfOverlap(x.p.points.coordinates) * 4 : 0) }))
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
    loop: { profile: 'foot', points: triangle([4.3517, 50.8503], 1200, 0) },
  })) { lastError = ''; const p = await gh(c.env, body as any); out[name] = p.length ? `ok (${Math.round(p[0].distance)} m)` : lastError; }
  return c.json(out);
});

app.get('/api/geocode', async (c) => {
  const q = c.req.query('q'); if (!q) return c.json({ hits: [] });
  const r = await fetch(`${GH}/geocode?q=${encodeURIComponent(q)}&limit=5${c.req.query('lat') && c.req.query('lon') ? `&point=${Number(c.req.query('lat'))},${Number(c.req.query('lon'))}` : ''}&key=${encodeURIComponent((c.env.GRAPHHOPPER_KEY ?? '').trim())}`);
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
