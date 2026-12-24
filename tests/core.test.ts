import { describe, expect, it } from 'vitest';
import { toGpx } from '../src/lib/gpx';
import { kmFor, minutesFor } from '../src/lib/pace';
import { penalty, scoreEdges } from '../worker/src/score';
import { decode } from '../worker/src/valhalla';
import nl from '../src/i18n/nl.json';
import en from '../src/i18n/en.json';

const route = { id: 'x', label: 'A', distance: 1000, ascent: 5, scores: { quiet: 1, green: 1, turnsPerKm: 0, paved: 1, unpaved: 0 },
  coords: [[4.35, 50.85, 10], [4.36, 50.86, 12]] as [number, number, number][] };

describe('core', () => {
  it('builds valid GPX with elevation and waypoints', () => {
    const g = toGpx(route, 'Test <&>');
    expect(g).toContain('<ele>10.0</ele>');
    expect(g).toContain('<name>Start</name>');
    expect(g).toContain('Test &lt;&amp;&gt;');
  });
  it('converts time and distance', () => { expect(kmFor(60, 10)).toBe(10); expect(minutesFor(5, 10)).toBe(30); });
  it('scores busy roads lower', () => {
    const mk = (rc: string, use: string) => scoreEdges([{ length: 1, road_class: rc, use, surface: 'paved_smooth' }], 1000, 2);
    const busy = mk('primary', 'road'), calm = mk('service_other', 'footway');
    expect(busy.quiet).toBe(0); expect(calm.quiet).toBe(1); expect(calm.paved).toBe(1); expect(calm.green).toBe(1);
    expect(penalty(busy, { avoidBusy: true, surface: 'any' })).toBeGreaterThan(penalty(calm, { avoidBusy: true, surface: 'any' }));
  });
  it('decodes Valhalla polyline6 (round trip with an encoder)', () => {
    const enc = (pts: number[][]) => { let out = '', pl = 0, pn = 0;
      const e = (v: number) => { v = v < 0 ? ~(v << 1) : v << 1; let r = ''; while (v >= 0x20) { r += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return r + String.fromCharCode(v + 63); };
      for (const [lon, lat] of pts) { const la = Math.round(lat * 1e6), lo = Math.round(lon * 1e6); out += e(la - pl) + e(lo - pn); pl = la; pn = lo; } return out; };
    const src = [[4.3517, 50.8503], [4.3617, 50.8603], [4.3417, 50.8555]];
    const got = decode(enc(src), 6);
    got.forEach((p, i) => { expect(p[0]).toBeCloseTo(src[i][0], 5); expect(p[1]).toBeCloseTo(src[i][1], 5); });
  });
  it('has identical i18n keys', () => { expect(Object.keys(nl).sort()).toEqual(Object.keys(en).sort()); });
});

import { offset, selfOverlap, triangle } from '../worker/src/loop';
import { haversine } from '../src/lib/geo';
describe('loop geometry', () => {
  it('offsets by the requested distance', () => {
    const p: [number, number] = [4.35, 50.85];
    expect(Math.abs(haversine(p, offset(p, 45, 1000)) - 1000)).toBeLessThan(5);
  });
  it('builds a closed triangle with ~r sides', () => {
    const t = triangle([4.35, 50.85], 1000, 0);
    expect(t).toHaveLength(4); expect(t[0]).toEqual(t[3]);
    expect(Math.abs(haversine(t[1], t[2]) - 1000)).toBeLessThan(10);
  });
  it('detects out-and-back overlap', () => {
    const out = Array.from({ length: 60 }, (_, i) => [4.35 + i * 0.0005, 50.85]);
    expect(selfOverlap(out)).toBe(0);
    expect(selfOverlap(out.concat([...out].reverse()))).toBeGreaterThan(0.4);
  });
});

import { DEFAULT_PREFS, loadPrefs, savePrefs } from '../src/lib/storage';
describe('prefs', () => {
  it('round-trips remembered choices', () => {
    const mem: Record<string, string> = {};
    (globalThis as any).localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; } };
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    savePrefs({ ...DEFAULT_PREFS, unpaved: true, avoidBusy: false, sport: 'gravel', amountText: '12' });
    expect(loadPrefs()).toMatchObject({ unpaved: true, avoidBusy: false, sport: 'gravel', amountText: '12', paved: false });
  });
});

import { tidyRoute } from '../worker/src/loop';
import { climb } from '../worker/src/valhalla';
import { badSpot } from '../worker/src/score';
import { fmtDuration, fmtPace, num, parseNum } from '../src/lib/pace';
describe('route clean-up', () => {
  const a = [4, 51], b = [4.001, 51], c = [4.002, 51], x = [4.001, 51.001], y = [4.001, 51.002];
  it('removes a dead-end detour, however deep', () => {
    const r = tidyRoute([a, b, x, y, x, b, c]); expect(r.coords).toEqual([a, b, c]);
    expect(r.distance).toBeCloseTo(tidyRoute([a, b, c]).distance, 5);
  });
  it('leaves a normal loop alone', () => { expect(tidyRoute([a, b, y, a]).coords).toEqual([a, b, y, a]); });
  it('ignores elevation noise but counts real hills', () => {
    expect(climb([10, 12, 10, 12, 11, 13])).toBe(0);
    expect(climb([10, 30, 10, 40])).toBe(50);
    expect(climb([50, 10])).toBe(0);
  });
  it('prefers waypoints that fit the filters', () => {
    const road = { at: [0, 0] as [number, number], surface: 'paved_smooth', use: 'road', road: 'secondary', away: 0, deadEnd: false }, path = { ...road, surface: 'dirt', use: 'track', road: 'service_other' };
    expect(badSpot(path, { avoidBusy: true, surface: 'unpaved' })).toBeLessThan(badSpot(road, { avoidBusy: true, surface: 'unpaved' }));
    expect(badSpot({ ...road, road: 'residential' }, { avoidBusy: true, surface: 'paved' })).toBeLessThan(badSpot(path, { avoidBusy: true, surface: 'paved' }));
  });
});
describe('numbers', () => {
  it('reads and writes both decimal signs', () => {
    expect(parseNum('5,5')).toBe(5.5); expect(parseNum('5.5')).toBe(5.5); expect(parseNum('5..5')).toBe(0); expect(parseNum('')).toBe(0); expect(parseNum('-3')).toBe(0);
    expect(num(5.12, 'nl')).toBe('5,1'); expect(num(5.12, 'en')).toBe('5.1');
  });
  it('formats time and pace', () => { expect(fmtDuration(59.7, 'nl')).toBe('1u00'); expect(fmtDuration(75, 'en')).toBe('1h15'); expect(fmtPace(12)).toBe('5:00'); });
});

describe('same road twice', () => {
  const p = (x: number, y: number) => [4 + x / 1000, 51 + y / 1000];
  // big square with a side trip at (5,0): up a road, round a small block, back down that road
  const square = [p(0, 0), p(5, 0), p(10, 0), p(10, 10), p(0, 10), p(0, 0)];
  const withTrip = [p(0, 0), p(5, 0), p(5, -1), p(5, -2), p(6, -3), p(4, -3), p(5, -2), p(5, -1), p(5, 0), p(10, 0), p(10, 10), p(0, 10), p(0, 0)];
  it('cuts a side trip and keeps the rest', () => { expect(tidyRoute(withTrip, 0).twice).toBeGreaterThan(0.03); const r = tidyRoute(withTrip); expect(r.coords).toEqual(square); expect(r.twice).toBe(0); expect(r.distance).toBeCloseTo(tidyRoute(square).distance, 5); });
  it('keeps the dead-end street you live in', () => {
    const home = [p(0, -3), p(0, 0), p(5, 0), p(10, 0), p(10, 10), p(0, 10), p(0, 0), p(0, -3)];
    const r = tidyRoute(home); expect(r.coords).toEqual(home); expect(r.twice).toBeGreaterThan(0.05);
  });
});
