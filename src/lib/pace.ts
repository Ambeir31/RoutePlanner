import type { Sport } from './types';
/** Default speeds in km/h, overridable in settings / intervals.icu. */
export const DEFAULT_SPEED: Record<Sport, number> = { run: 10.9, walk: 5, road: 25, gravel: 18 };
export const minutesFor = (km: number, kmh: number) => (km / kmh) * 60;
export const kmFor = (min: number, kmh: number) => (min / 60) * kmh;
export const fmtDuration = (min: number) => {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h}u${String(m).padStart(2, '0')}` : `${m} min`;
};
