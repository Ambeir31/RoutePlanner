import type { RequestParams, Route, Sport } from './types';

/** Error codes that have a readable text in the translations. */
export class ApiError extends Error { constructor(public code: string) { super(code); } }

/** fetch + JSON with a timeout; throws ApiError('offline' | 'timeout' | 'network' | 'server'). */
async function getJson<T>(url: string, init: RequestInit = {}, ms = 30000): Promise<T> {
  const ctl = new AbortController(); let late = false;
  const h = setTimeout(() => { late = true; ctl.abort(); }, ms);
  init.signal?.addEventListener('abort', () => ctl.abort());
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    if (!r.ok) throw new ApiError('server');
    return (await r.json()) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (navigator.onLine === false) throw new ApiError('offline');
    throw new ApiError(late ? 'timeout' : (e as Error).name === 'SyntaxError' ? 'server' : 'network');
  } finally { clearTimeout(h); }
}
const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function fetchRoutes(p: RequestParams): Promise<Route[]> {
  const ask = (light: boolean) => getJson<{ routes?: Route[]; error?: string }>('/api/routes', post({ ...p, light }));
  // The free server stops a request that takes too much computing time. Then try once more with a simpler search.
  const j = await ask(false).catch((e) => { if (e.code === 'server') return ask(true); throw e; });
  if (!j.routes?.length) throw new ApiError(j.error ?? 'none');
  return j.routes;
}
export interface Details { ascent: number; ele: number[] | null }
export const fetchDetails = (routes: Route[]) =>
  getJson<{ details: Details[] }>('/api/details', post({ routes: routes.map((r) => ({ coords: r.coords, scores: r.scores })) })).then((j) => j.details);

export interface Hit { name: string; lon: number; lat: number }
/** `final` = the user pressed Search: also ask the slower backup service. */
export const geocode = (q: string, near?: [number, number], final = false, signal?: AbortSignal) =>
  getJson<{ hits?: Hit[]; down?: boolean }>(`/api/geocode?q=${encodeURIComponent(q)}${near ? `&lon=${near[0]}&lat=${near[1]}` : ''}${final ? '&final=1' : ''}`, { signal }, 12000)
    .then((j) => ({ hits: j.hits ?? [], down: !!j.down }));

export const reverseName = (p: [number, number], lang: string) =>
  getJson<{ name?: string }>(`/api/reverse?lat=${p[1].toFixed(5)}&lon=${p[0].toFixed(5)}&lang=${lang}`, {}, 12000).then((j) => j.name ?? '').catch(() => '');

/** Typical speeds in km/h per sport, from the athlete's own recent intervals.icu activities. */
export type Speeds = Partial<Record<Sport, { kmh: number; n: number }>>;
export async function fetchIntervalsSpeeds(id: string, key: string): Promise<Speeds> {
  const j = await getJson<{ error?: string; speeds?: Speeds }>('/api/intervals/speeds', { headers: { 'x-athlete-id': encodeURIComponent(id.trim()), 'x-api-key': encodeURIComponent(key.trim()) } }, 20000);
  if (j.error) throw new ApiError(j.error);
  return j.speeds ?? {};
}
