import { describe, expect, it } from 'vitest';
import { toGpx } from '../src/lib/gpx';
import { kmFor, minutesFor } from '../src/lib/pace';
import { overlap } from '../src/lib/geo';
import { penalty, scorePath } from '../worker/src/score';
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
  it('computes overlap', () => { expect(overlap(route.coords, route.coords)).toBe(1); expect(overlap(route.coords, [[0, 0]])).toBe(0); });
  it('scores busy roads lower', () => {
    const mk = (rc: string) => scorePath({ distance: 1000, points: { coordinates: [[0, 0], [1, 1]] }, details: { road_class: [[0, 1, rc]], surface: [[0, 1, 'asphalt']] } });
    const busy = mk('primary'), calm = mk('footway');
    expect(busy.quiet).toBe(0); expect(calm.quiet).toBe(1); expect(calm.paved).toBe(1);
    expect(penalty(busy, { avoidBusy: true, surface: 'any' })).toBeGreaterThan(penalty(calm, { avoidBusy: true, surface: 'any' }));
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
