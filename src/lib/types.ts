export type Sport = 'run' | 'walk' | 'road' | 'gravel';
export type Mode = 'loop' | 'ab';
export type Surface = 'any' | 'paved' | 'mixed' | 'unpaved';
export type Coord = [number, number, number?]; // lon, lat, ele

export interface RequestParams {
  sport: Sport; mode: Mode;
  start: [number, number]; end?: [number, number];
  distanceKm: number; avoidBusy: boolean; surface: Surface;
  round: number; exclude: string[]; fast?: boolean; surprise?: boolean;
}
export interface RouteScores { quiet: number; green: number; turnsPerKm: number; paved: number; unpaved: number }
export interface Route {
  id: string; label: string; coords: Coord[];
  distance: number; ascent: number; scores: RouteScores;
}
