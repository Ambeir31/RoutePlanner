import { Hono, type Context } from 'hono';
import { badSpot, penalty, scoreEdges } from './score';
import { gridKey, offset, selfOverlap, triangle } from './loop';
import { costing, pool, vattributes, vheights, vlocate, vroute, type Ctx, type LL, type VPath } from './valhalla';

type Env = { ASSETS: Fetcher };
const app = new Hono<{ Bindings: Env }>();

const cellKey = gridKey(4000);
const cells = (p: VPath) => new Set(p.coords.map(cellKey));
const ov = (a: Set<number>, b: Set<number>) => { let h = 0; a.forEach((k) => b.has(k) && h++); return a.size ? h / a.size : 0; };
const hash = (p: VPath) => `${p.coords.length}:${Math.round(p.distance)}:${cellKey(p.coords[Math.floor(p.coords.length / 2)])}`;

const ZERO = { quiet: 0, green: 0, paved: 0, unpaved: 0, turnsPerKm: 0 };
const isLL = (p: unknown): p is LL => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85;

/** Elevation for routes that are already on screen (loaded in the background). */
app.post('/api/details', async (c) => {
  try {
    const q = await c.req.json<{ routes?: { coords: number[][]; scores?: typeof ZERO }[] }>();
    const list = (q.routes ?? []).slice(0, 3).filter((r) => r.coords?.length > 1 && r.coords.length < 20000 && r.coords.every(isLL));
    const hs = await vheights(list.map((r) => r.coords));
    return c.json({ details: list.map((r, i) => ({ scores: r.scores ?? ZERO, ascent: hs[i]?.ascent ?? 0, ele: hs[i]?.ele ?? null })) });
  } catch { return c.json({ details: [] }); }
});

app.post('/api/routes', async (c) => {
  try { return await generate(c); } catch (e) { console.error(e); return c.json({ routes: [], error: 'server' }); }
});

async function generate(c: Context) {
  const q = await c.req.json<any>().catch(() => ({}));
  const loop = q.mode !== 'ab';
  if (!['run', 'walk', 'road', 'gravel'].includes(q.sport) || !isLL(q.start) || (loop ? !(q.distanceKm >= 0.5 && q.distanceKm <= 160) : !isLL(q.end))) return c.json({ routes: [], error: 'bad' });
  const ctx: Ctx = {};
  const cs = costing(q.sport, !!q.avoidBusy, q.surface ?? 'any');
  const round = Math.max(0, Math.min(1000, Math.floor(+q.round || 0)));
  const dist = q.distanceKm * 1000, start = q.start as LL;
  const route = (pts: LL[]) => () => vroute(pts, cs, ctx);
  let found: (VPath | null)[] = [];
  let target = dist;

  if (loop) {
    // Five points (four for long rides, which cost more computing time) on a ring around the start; each neighbouring pair forms a triangle (= one candidate route).
    // First look up what kind of road lies at many spots around that ring, then pass through the ones that fit the filters.
    const N = dist > 40000 ? 4 : 5, step = 360 / N, r0 = dist / (2 + 2 * Math.sin(Math.PI / N)) / 1.3, turn = (round * 29) % step;
    const SCALES = [0.55, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.35];
    const samples = Array.from({ length: N }, (_, i) => i).flatMap((i) => SCALES.map((k, n) => ({ i, k, p: offset(start, turn + i * step + [-9, 9, 0][n % 3], r0 * k) })));
    const spots = await vlocate(samples.map((x) => x.p), cs);
    const point = (i: number, k: number): LL => {
      let best: LL = offset(start, turn + i * step, r0 * k), cost = Infinity;
      samples.forEach((x, n) => {
        const sp = spots[n]; if (x.i !== i || !sp) return;
        const v = (Math.abs(x.k - k) / k) * 5 + badSpot(sp, { avoidBusy: !!q.avoidBusy, surface: q.surface ?? 'any' });
        if (v < cost) { cost = v; best = sp.at; }
      });
      return best;
    };
    const dirs = Array.from({ length: N }, (_, i) => i).map((i) => ({ i, k: 1, best: null as VPath | null }));
    const off = (p: VPath | null) => (p ? Math.abs(p.distance - dist) / dist : 9);
    for (let pass = 0; pass < 3; pass++) {
      // Resize only as many as we need: the free server slows down after a burst of requests.
      const todo = dirs.filter((d) => off(d.best) > 0.05).sort((a, b) => off(a.best) - off(b.best));
      const good = N - todo.length;
      const want = pass === 2 || N === 4 ? 3 : 4;
      if (good >= want) break;
      if (pass) todo.length = Math.min(todo.length, want - good);
      await pool(todo.map((d) => async () => {
        // The last correction ignores the kind of road: by then the right length matters more.
        const pts = pass === 2 ? [offset(start, turn + d.i * step, r0 * d.k), offset(start, turn + (d.i + 1) * step, r0 * d.k)] : [point(d.i, d.k), point((d.i + 1) % N, d.k)];
        const p = await vroute([start, ...pts, start], cs, ctx);
        if (p) { if (off(p) < off(d.best)) d.best = p; d.k = Math.min(1.6, Math.max(0.4, d.k * (dist / p.distance))); }
      }), N);
      if (dirs.every((d) => !d.best)) break; // no roads here, or the service is down
    }
    found = dirs.map((d) => d.best);
  } else {
    const end = q.end as LL, dx = end[0] - start[0], dy = end[1] - start[1];
    if (Math.hypot(dx * 70, dy * 111) > 200) return c.json({ routes: [], error: 'far' });
    // The direct route plus detours on both sides; every new round shifts the detours.
    const along = 0.5 + ((round % 3) - 1) * 0.18 * (round ? 1 : 0), wide = 1 + (round % 4) * 0.3;
    const via = [0.15, -0.15, 0.3, -0.3].map((k) => [start[0] + dx * along - dy * k * wide * 1.6, start[1] + dy * along + (dx * k * wide) / 1.6] as LL);
    found = await pool([route([start, end]), ...via.map((v) => route([start, v, end]))], 5);
    target = Math.min(...found.map((p) => p?.distance ?? Infinity));
  }

  const seen = new Set<string>(Array.isArray(q.exclude) ? q.exclude : []);
  const base = found.filter((p): p is VPath => !!p).map((p) => {
    const dev = Math.abs(p.distance - target) / target;
    return { p, h: hash(p), cells: cells(p), pre: loop ? dev * 14 + (dev > 0.1 ? 3 : 0) + selfOverlap(p.coords) * 6 : dev * 3 };
  }).filter((x) => !seen.has(x.h)).sort((a, b) => a.pre - b.pre).slice(0, q.distanceKm > 40 ? 3 : 4);

  // Real surface and road-class data for every candidate, so the filters decide which three you get.
  const attrs = await pool(base.map((x) => () => vattributes(x.p.coords, cs)), 6);
  const ranked = base.map((x, i) => {
    const s = scoreEdges(attrs[i], x.p.distance, x.p.turns);
    return { ...x, s: attrs[i].length ? s : { ...ZERO, turnsPerKm: s.turnsPerKm }, pen: x.pre + (attrs[i].length ? penalty(s, q) : 2) };
  }).sort((a, b) => a.pen - b.pen);
  const pick: typeof ranked = [];
  for (const limit of [0.6, 0.85]) for (const x of ranked) { // clearly different routes first, then fill up to three
    if (pick.length < 3 && !pick.includes(x) && pick.every((y) => ov(x.cells, y.cells) < limit)) pick.push(x);
  }
  pick.sort((a, b) => a.pen - b.pen);

  const routes = pick.map((x, i) => ({ id: x.h, label: 'ABC'[i], coords: x.p.coords.map((p) => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]), distance: x.p.distance, ascent: 0, scores: x.s }));
  return c.json({ routes, error: routes.length ? undefined : ctx.noRoad ? 'noroad' : ctx.down ? 'server' : 'none' });
}

// Open /api/health in the browser to test the free OpenStreetMap services.
app.get('/api/health', async (c) => {
  const out: Record<string, string> = {};
  const p = await vroute(triangle([4.3517, 50.8503], 1200, 0), costing('run', true, 'any'));
  out.routering = p ? `ok (${Math.round(p.distance)} m)` : 'geen antwoord';
  const ph = await photon('Brussel', NaN, NaN);
  out.zoeken_photon = ph?.length ? 'ok' : 'geen antwoord (reserve Nominatim is actief bij Enter)';
  out.zoeken_nominatim = (await nominatim('Brussel', NaN, NaN))?.length ? 'ok' : 'geen antwoord';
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
async function nominatim(q: string, lat: number, lon: number): Promise<Hit[] | null> {
  const view = Number.isFinite(lat) && Number.isFinite(lon) ? `&viewbox=${lon - 0.5},${lat + 0.5},${lon + 0.5},${lat - 0.5}&bounded=0` : '';
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=5${view}`, { headers: UA, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    return ((await r.json()) as { display_name: string; lat: string; lon: string }[]).map((h) => ({ name: h.display_name.split(',').slice(0, 3).join(',').trim(), lon: +h.lon, lat: +h.lat }));
  } catch { return null; }
}

app.get('/api/geocode', async (c) => {
  const q = c.req.query('q'); if (!q) return c.json({ hits: [] });
  const lat = c.req.query('lat') ? Number(c.req.query('lat')) : NaN, lon = c.req.query('lon') ? Number(c.req.query('lon')) : NaN;
  let hits = await photon(q.slice(0, 120), lat, lon, 1);
  if (!hits?.length && c.req.query('final')) hits = (await nominatim(q.slice(0, 120), lat, lon)) ?? hits;
  const names = new Set<string>();
  return c.json({ hits: (hits ?? []).filter((h) => h.name && !names.has(h.name) && names.add(h.name)), down: hits === null });
});

app.get('/api/reverse', async (c) => {
  const lat = c.req.query('lat'), lon = c.req.query('lon');
  if (!lat || !lon) return c.json({ name: '' });
  for (let attempt = 0; attempt < 2; attempt++) try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, { headers: { 'user-agent': 'RoutePlanner/1.0 (personal route app)', 'accept-language': c.req.query('lang') === 'en' ? 'en' : 'nl' }, signal: AbortSignal.timeout(5000) });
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
  const dec = (s = '') => { try { return decodeURIComponent(s).trim(); } catch { return s.trim(); } };
  const key = dec(c.req.header('x-api-key')), id = dec(c.req.header('x-athlete-id')) || '0';
  if (!key) return c.json({ error: 'nokey' });
  if (!/^[\x21-\x7e]+$/.test(key)) return c.json({ error: 'auth' });
  const auth = { authorization: 'Basic ' + btoa(`API_KEY:${key}`) };
  const day = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  const base = `https://intervals.icu/api/v1/athlete/${encodeURIComponent(id)}`;
  const r = await fetch(`${base}/activities?oldest=${day(150)}&newest=${day(0)}`, { headers: auth, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r) return c.json({ error: 'server' });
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

app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));
export default app;
