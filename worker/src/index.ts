import { Hono, type Context } from 'hono';
import { penalty, scoreEdges } from './score';
import { selfOverlap, triangle } from './loop';
import { costing, getError, pool, resetError, vattributes, vheights, vroute, type LL, type VPath } from './valhalla';

type Env = { ASSETS: Fetcher };
const app = new Hono<{ Bindings: Env }>();

const cellKey = (c: number[]) => `${Math.round(c[0] * 4000)}:${Math.round(c[1] * 4000)}`;
const cells = (p: VPath) => new Set(p.coords.map(cellKey));
const ov = (a: Set<string>, b: Set<string>) => { let h = 0; a.forEach((k) => b.has(k) && h++); return a.size ? h / a.size : 0; };
const hash = (p: VPath) => `${p.coords.length}:${Math.round(p.distance)}:${cellKey(p.coords[Math.floor(p.coords.length / 2)])}`;

app.post('/api/details', async (c) => {
  try {
    const q = await c.req.json<any>();
    const cs = costing(q.sport, !!q.avoidBusy, q.surface ?? 'any');
    const list = q.routes as { coords: number[][]; distance: number; turns: number }[];
    const [attrs, hs] = await Promise.all([
      pool(list.map((r) => () => vattributes(r.coords, cs)), 3),
      pool(list.map((r) => () => vheights(r.coords)), 3),
    ]);
    return c.json({ details: list.map((r, i) => ({ scores: scoreEdges(attrs[i], r.distance, r.turns), ascent: hs[i]?.ascent ?? 0, ele: hs[i]?.ele ?? null })) });
  } catch (e) { return c.json({ details: [], error: (e as Error).message }); }
});

app.post('/api/routes', async (c) => {
  try { return await generate(c); } catch (e) { return c.json({ routes: [], error: `Serverfout: ${(e as Error).message}` }); }
});

async function generate(c: Context) {
  const q = await c.req.json<any>();
  if (!['run', 'walk', 'road', 'gravel'].includes(q.sport)) return c.json({ error: 'sport' }, 400);
  resetError();
  const cs = costing(q.sport, !!q.avoidBusy, q.surface ?? 'any');
  const round = q.round ?? 0;
  const dist = (q.distanceKm as number) * 1000;
  const route = (pts: LL[]) => () => vroute(pts, cs);
  let found: (VPath | null)[] = [];

  if (q.mode === 'loop') {
    // Triangle of waypoints around the start, scaled so the real road distance matches the request.
    const bearing0 = (round * 23) % 360;
    const r0 = dist / 3 / 1.35;
    const bs = [0, 120, 240].map((d) => bearing0 + d);
    // 1) probe three directions; each probe tells how far the real road distance is off.
    const probe = await pool(bs.map((b) => route(triangle(q.start, r0, b))), 3);
    const ratios = probe.map((p) => (p ? dist / p.distance : null));
    const okR = ratios.filter((x): x is number => x != null);
    const mean = okR.length ? okR.reduce((a, b) => a + b, 0) / okR.length : 1;
    const rs = ratios.map((x) => r0 * (x ?? mean));
    // 2) same directions with their own correction + three in-between directions with the mean correction.
    const specs = [0, 1, 2].map((i) => ({ b: bs[i], r: rs[i] }));
    const finals = await pool(specs.map((x) => route(triangle(q.start, x.r, x.b))), 3);
    const fix = await pool(finals.map((p, i) => (p && Math.abs(p.distance - dist) / dist > 0.04
      ? route(triangle(q.start, specs[i].r * (dist / p.distance), specs[i].b))
      : async () => p)), 3);
    found = fix.concat(finals);
  } else {
    const [a, b] = [q.start as LL, q.end as LL];
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
    const via = [0.2, -0.2, 0.4, -0.4].map((k) => [mx - dy * k, my + dx * k] as LL);
    found = await pool([route([a, b]), ...via.map((v) => route([a, v, b]))], 4);
  }

  const seen = new Set<string>(q.exclude ?? []);
  const loop = q.mode === 'loop';
  const base = found.filter((p): p is VPath => !!p && p.coords.length > 1)
    .map((p) => ({ p, h: hash(p), cells: cells(p), pre: (loop ? Math.abs(p.distance / 1000 - q.distanceKm) / q.distanceKm * 12 + selfOverlap(p.coords) * 4 : 0) + (p.turns / Math.max(0.1, p.distance / 1000)) * 0.05 }))
    .filter((x) => !seen.has(x.h))
    .sort((a, b) => a.pre - b.pre);
  const diverse: typeof base = [];
  for (const x of base) { if (diverse.every((y) => ov(x.cells, y.cells) < 0.6)) diverse.push(x); if (diverse.length === 3) break; }

  if (q.fast) {
    const zero = { quiet: 0, green: 0, paved: 0, unpaved: 0, turnsPerKm: 0 };
    const routes = diverse.map((x, i) => ({ id: x.h, label: 'ABC'[i], coords: x.p.coords, distance: x.p.distance, ascent: 0, scores: { ...zero, turnsPerKm: x.p.turns / Math.max(0.1, x.p.distance / 1000) } }));
    return c.json({ routes, error: routes.length ? undefined : getError() || 'Geen geschikte route gevonden' });
  }

  // Real surface / road-class data for the best few candidates, then pick the final set.
  const [attrs, heights0] = await Promise.all([
    pool(diverse.map((x) => () => vattributes(x.p.coords, cs)), 4),
    pool(diverse.map((x) => () => vheights(x.p.coords)), 4),
  ]);
  const ranked = diverse.map((x, i) => { const s = scoreEdges(attrs[i], x.p.distance, x.p.turns); return { ...x, s, pen: x.pre + penalty(s, q) }; })
    .sort((a, b) => a.pen - b.pen).slice(0, 3);
  const heights = ranked.map((x) => heights0[diverse.findIndex((d) => d.h === x.h)]);

  const routes = ranked.map((x, i) => ({
    id: x.h, label: 'ABC'[i],
    coords: x.p.coords.map((c, k) => (heights[i] ? [c[0], c[1], heights[i]!.ele[k]] : c)),
    distance: x.p.distance, ascent: heights[i]?.ascent ?? 0, scores: x.s,
  }));
  return c.json({ routes, error: routes.length ? undefined : getError() || 'Geen geschikte route gevonden' });
}

// Open /api/health in the browser to test the free OpenStreetMap services.
app.get('/api/health', async (c) => {
  const out: Record<string, string> = {};
  resetError();
  const p = await vroute(triangle([4.3517, 50.8503], 1200, 0), costing('run', true, 'any'));
  out.routering = p ? `ok (${Math.round(p.distance)} m)` : getError();
  const ph = await photon('Brussel', NaN, NaN);
  out.zoeken_photon = ph?.length ? 'ok' : 'geen antwoord (reserve Nominatim is actief bij Enter)';
  out.zoeken_nominatim = (await nominatim('Brussel', NaN, NaN)).length ? 'ok' : 'geen antwoord';
  return c.json(out);
});

const UA = { 'user-agent': 'RoutePlanner/1.0 (personal route app)' };
type Hit = { name: string; lon: number; lat: number };

async function photon(q: string, lat: number, lon: number, tries = 1): Promise<Hit[] | null> {
  const bias = Number.isFinite(lat) && Number.isFinite(lon) ? `&lat=${lat}&lon=${lon}` : '';
  for (let i = 0; i < tries; i++) { // the public Photon server is sometimes slow or drops a connection
    try {
      const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5${bias}`, { headers: UA, signal: AbortSignal.timeout(3000) });
      if (!r.ok) continue;
      const j = (await r.json()) as { features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[] };
      return (j.features ?? []).map((f) => {
        const p = f.properties;
        const first = p.name ?? [p.street, p.housenumber].filter(Boolean).join(' ');
        return { name: [first, p.city ?? p.district, p.country].filter(Boolean).join(', '), lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
      });
    } catch { /* retry */ }
  }
  return null;
}
// Nominatim's policy forbids search-as-you-type, so it is only used when the user presses Enter.
async function nominatim(q: string, lat: number, lon: number): Promise<Hit[]> {
  const view = Number.isFinite(lat) && Number.isFinite(lon) ? `&viewbox=${lon - 0.5},${lat + 0.5},${lon + 0.5},${lat - 0.5}&bounded=0` : '';
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=5${view}`, { headers: UA, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return [];
    return ((await r.json()) as { display_name: string; lat: string; lon: string }[]).map((h) => ({ name: h.display_name.split(',').slice(0, 3).join(',').trim(), lon: +h.lon, lat: +h.lat }));
  } catch { return []; }
}

app.get('/api/geocode', async (c) => {
  const q = c.req.query('q'); if (!q) return c.json({ hits: [] });
  const lat = c.req.query('lat') ? Number(c.req.query('lat')) : NaN, lon = c.req.query('lon') ? Number(c.req.query('lon')) : NaN;
  let hits = await photon(q, lat, lon, c.req.query('final') ? 2 : 1);
  if ((!hits || !hits.length) && c.req.query('final')) hits = await nominatim(q, lat, lon);
  return c.json({ hits: hits ?? [] });
});

app.get('/api/reverse', async (c) => {
  const lat = c.req.query('lat'), lon = c.req.query('lon');
  if (!lat || !lon) return c.json({ name: '' });
  for (let attempt = 0; attempt < 2; attempt++) try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, { headers: { 'user-agent': 'RoutePlanner/1.0 (personal route app)', 'accept-language': c.req.query('lang') ?? 'nl' } });
    if (!r.ok) continue;
    const a = ((await r.json()) as { address?: Record<string, string> }).address ?? {};
    const place = a.suburb ?? a.village ?? a.town ?? a.city ?? a.municipality ?? '';
    const name = [a.road ?? a.pedestrian ?? a.footway ?? a.path, place].filter(Boolean).join(', ');
    return c.json({ name });
  } catch { /* try once more */ }
  return c.json({ name: '' });
});

/** Typical speeds per sport, from the athlete's own recent intervals.icu activities (falls back to the run threshold pace). */
app.get('/api/intervals/speeds', async (c) => {
  const key = c.req.header('x-api-key'); const id = (c.req.header('x-athlete-id') || '0').trim() || '0';
  if (!key) return c.json({ error: 'nokey' }, 400);
  const auth = { authorization: 'Basic ' + btoa(`API_KEY:${key.trim()}`) };
  const day = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  const base = `https://intervals.icu/api/v1/athlete/${encodeURIComponent(id)}`;
  const r = await fetch(`${base}/activities?oldest=${day(150)}&newest=${day(0)}`, { headers: auth });
  if (!r.ok) return c.json({ error: r.status === 401 || r.status === 403 ? 'auth' : r.status === 404 ? 'notfound' : 'server' }, 200);
  const acts = (await r.json()) as { type?: string; distance?: number; moving_time?: number; start_date_local?: string }[];
  const kind: Record<string, 'run' | 'walk' | 'road' | 'gravel'> = { Run: 'run', VirtualRun: 'run', TrailRun: 'run', Walk: 'walk', Hike: 'walk', Ride: 'road', VirtualRide: 'road', GravelRide: 'gravel', MountainBikeRide: 'gravel' };
  const by: Record<string, number[]> = {}; 
  for (const a of acts.slice().sort((x, y) => String(y.start_date_local).localeCompare(String(x.start_date_local)))) {
    const k = a.type && kind[a.type]; if (!k || !a.distance || !a.moving_time || a.distance < 2000) continue;
    (by[k] ??= []).length < 20 && by[k].push((a.distance / a.moving_time) * 3.6);
  }
  const med = (v: number[]) => { const s = [...v].sort((x, y) => x - y); return Math.round(s[Math.floor(s.length / 2)] * 10) / 10; };
  const out: Record<string, { kmh: number; n: number }> = {};
  for (const [k, v] of Object.entries(by)) out[k] = { kmh: med(v), n: v.length };
  if (!out.run) {
    const s = await fetch(`${base}/sport-settings`, { headers: auth }).catch(() => null);
    if (s?.ok) {
      const list = (await s.json()) as { types?: string[]; threshold_pace?: number }[];
      const run = list.find((x) => x.threshold_pace && x.types?.includes('Run'));
      if (run?.threshold_pace) out.run = { kmh: Math.round(run.threshold_pace * 3.6 * 0.82 * 10) / 10, n: 0 };
    }
  }
  return c.json({ speeds: out });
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
