import type { Sport } from './types';
export type Lang = 'nl' | 'en';
/** Default speeds in km/h, overridable in settings / intervals.icu. */
export const DEFAULT_SPEED: Record<Sport, number> = { run: 10.9, walk: 5, road: 25, gravel: 18 };
export const minutesFor = (km: number, kmh: number) => (km / kmh) * 60;
export const kmFor = (min: number, kmh: number) => (min / 60) * kmh;
/** 5.1 -> "5,1" in Dutch, "5.1" in English. */
export const num = (n: number, lang: Lang, digits = 1) => n.toFixed(digits).replace('.', lang === 'nl' ? ',' : '.');
export const parseNum = (s: string) => { const n = Number(s.trim().replace(',', '.')); return s.trim() && Number.isFinite(n) && n > 0 ? n : 0; };
export const fmtDuration = (min: number, lang: Lang = 'nl') => {
  const tot = Math.round(min), h = Math.floor(tot / 60), m = tot % 60;
  return h ? `${h}${lang === 'nl' ? 'u' : 'h'}${String(m).padStart(2, '0')}` : `${m} min`;
};
/** Speed as running pace: 10.9 km/h -> "5:30". */
export const fmtPace = (kmh: number) => { const s = Math.round(3600 / kmh); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
