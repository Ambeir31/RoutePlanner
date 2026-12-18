import type { Route, Sport } from './types';
export interface Settings {
  lang: 'nl' | 'en'; accent: string; speed: Record<Sport, number>;
  intervalsId: string; intervalsKey: string;
}
export const ACCENTS = ['#E83E9C', '#39FF88', '#2EC4FF', '#FF9F1C', '#FFE14D', '#B388FF'];
const DEF: Settings = {
  lang: 'nl', accent: ACCENTS[0], speed: { run: 10.9, walk: 5, road: 25, gravel: 18 },
  intervalsId: '', intervalsKey: '',
};
export const loadSettings = (): Settings => {
  try { return { ...DEF, ...JSON.parse(localStorage.getItem('settings') || '{}') }; } catch { return DEF; }
};
export const saveSettings = (s: Settings) => localStorage.setItem('settings', JSON.stringify(s));

export interface SavedRoute { id: string; name: string; sport: Sport; savedAt: number; route: Route }
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('routeplanner', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('routes', { keyPath: 'id' }); r.result.createObjectStore('places', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async <T,>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((res, rej) => { const q = fn(db.transaction(store, mode).objectStore(store)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
};
export const saveRoute = (r: SavedRoute) => tx('routes', 'readwrite', (s) => s.put(r));
export const listRoutes = () => tx<SavedRoute[]>('routes', 'readonly', (s) => s.getAll()).then((a) => a.sort((x, y) => y.savedAt - x.savedAt));
export const deleteRoute = (id: string) => tx('routes', 'readwrite', (s) => s.delete(id));
export interface Place { id: string; name: string; lon: number; lat: number }
export const savePlace = (p: Place) => tx('places', 'readwrite', (s) => s.put(p));
export const listPlaces = () => tx<Place[]>('places', 'readonly', (s) => s.getAll());
