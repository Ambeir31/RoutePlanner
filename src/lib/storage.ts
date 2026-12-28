import { DEFAULT_SPEED } from './pace';
import type { Mode, Route, Sport } from './types';

export interface Settings {
  lang: 'nl' | 'en'; map: 'dark' | 'light'; accent: string; speed: Record<Sport, number>;
  intervalsId: string; intervalsKey: string;
}
export const ACCENTS = ['#34E58A', '#E83E9C', '#2EC4FF', '#FF9F1C', '#FFE14D', '#B388FF'];
const DEF: Settings = {
  lang: 'nl', map: 'dark', accent: ACCENTS[0], speed: DEFAULT_SPEED,
  intervalsId: '', intervalsKey: '',
};
const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode or full */ } };

export const loadSettings = (): Settings => {
  const raw = read('settings');
  // First visit: follow the language of the phone.
  if (!raw) return { ...DEF, lang: /^nl/i.test(globalThis.navigator?.language ?? 'nl') ? 'nl' : 'en' };
  if ((raw.v ?? 1) < 2) delete raw.accent; // new default colour (green) for existing installs
  const speed = { ...DEF.speed };
  for (const k of Object.keys(speed) as Sport[]) { const v = Number(raw.speed?.[k]); if (v >= 1 && v <= 70) speed[k] = v; }
  return { ...DEF, ...raw, speed };
};
export const saveSettings = (s: Settings) => write('settings', { ...s, v: 2 });

/** Remembered choices from the main screen (sport, mode, distance, switches). */
export interface Prefs { sport: Sport; mode: Mode; byTime: boolean; amountText: string; avoidBusy: boolean; paved: boolean; unpaved: boolean }
export const DEFAULT_PREFS: Prefs = { sport: 'run', mode: 'loop', byTime: false, amountText: '5', avoidBusy: true, paved: false, unpaved: false };
export const loadPrefs = (): Prefs => ({ ...DEFAULT_PREFS, ...read('prefs') });
export const savePrefs = (p: Prefs) => write('prefs', p);

/** Last known position, so the map opens where you are instead of in another city. */
export const loadPos = (): [number, number] | undefined => read('pos') ?? undefined;
export const savePos = (p: [number, number]) => write('pos', p);

/** The last generated routes survive the phone closing the app in the background (kept for 12 hours). */
export interface Last { routes: Route[]; sel: number; sport: Sport; mode: Mode; at: number }
export const loadLast = (): Last | null => { const l = read('last') as Last | null; return l?.routes?.length && Date.now() - l.at < 12 * 36e5 ? l : null; };
export const saveLast = (l: Omit<Last, 'at'>) => write('last', { ...l, at: Date.now() });

export interface SavedRoute { id: string; name: string; sport: Sport; savedAt: number; route: Route }
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('routeplanner', 1); // the app's first name; renaming this would lose everyone's saved routes
  r.onupgradeneeded = () => { r.result.createObjectStore('routes', { keyPath: 'id' }); r.result.createObjectStore('places', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  try {
    return await new Promise<T>((res, rej) => { const q = fn(db.transaction('routes', mode).objectStore('routes')); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  } finally { db.close(); }
};
export const saveRoute = (r: SavedRoute) => tx('readwrite', (s) => s.put(r));
/** Entries saved by older versions can lack data that newer screens expect. */
const repair = (s: SavedRoute): SavedRoute => ({ ...s, sport: s.sport in DEFAULT_SPEED ? s.sport : 'run',
  route: { ...s.route, label: s.route.label ?? 'A', ascent: s.route.ascent || 0, scores: s.route.scores ?? { quiet: 0, green: 0, paved: 0, unpaved: 0, turnsPerKm: 0 } } });
export const listRoutes = () => tx<SavedRoute[]>('readonly', (s) => s.getAll()).then((a) => a.filter((x) => x.route?.coords?.length > 1).map(repair).sort((x, y) => y.savedAt - x.savedAt)).catch(() => [] as SavedRoute[]);
export const deleteRoute = (id: string) => tx('readwrite', (s) => s.delete(id)).catch(() => {});
