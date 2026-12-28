import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Route } from '../lib/types';
import { DEFAULT_CENTER, STYLES } from './style';

maplibregl.setWorkerUrl(workerUrl);

type LL = [number, number];
/** Space covered by the search bar and the panel; the route is fitted in what is left. */
export interface Pad { top: number; bottom: number; left: number; right: number }
interface Props {
  routes: Route[]; selected: number; view: number; accent: string; mapStyle: 'dark' | 'light';
  start?: LL; end?: LL; center?: LL; pad: Pad; cursor?: LL | null;
  fly?: { to: LL } | null;
  onSelect: (i: number) => void; onFail: () => void; onReady: () => void;
}

type Pts = readonly (readonly (number | undefined)[])[];
const line = (coords: Pts) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords.map((c) => [c[0], c[1]]) } }) as any;
const dot = (color: string, big = false) => {
  const el = document.createElement('div');
  el.style.cssText = `width:${big ? 18 : 16}px;height:${big ? 18 : 16}px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.5);pointer-events:none`;
  return el;
};
const arrowImage = () => {
  const c = document.createElement('canvas'); c.width = c.height = 40; const g = c.getContext('2d')!;
  g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(14, 10); g.lineTo(26, 20); g.lineTo(14, 30);
  g.lineWidth = 9; g.strokeStyle = 'rgba(0,0,0,.65)'; g.stroke(); g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke();
  return g.getImageData(0, 0, 40, 40);
};
/** Unique per result: the same id in another slot, or a new set, counts as a new drawing. */
const keyOf = (r: Route | undefined, i: number, view: number) => (r ? `${view}#${i}#${r.id}` : '');
const DRAW_MS = 1500;

export function MapView(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map>(undefined);
  const [ready, setReady] = useState(false);
  const props = useRef(p); props.current = p;
  const drawn = useRef('');                        // which route has already been drawn from start to finish
  const raf = useRef(0);
  const moved = useRef(false);                     // the user panned or zoomed: do not take the map away from them

  useEffect(() => {
    const m = new maplibregl.Map({
      container: box.current!, style: STYLES[p.mapStyle], center: p.center ?? DEFAULT_CENTER, zoom: p.center ? 13 : 8,
      attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    });
    m.touchZoomRotate.disableRotation(); m.keyboard.disableRotation();
    map.current = m;
    let ok = false, tries = 0, timer = 0;
    m.on('load', () => { ok = true; m.addImage('dir-arrow', arrowImage(), { pixelRatio: 2 }); setReady(true); props.current.onReady(); });
    m.on('error', () => { // the map style did not arrive: say so and keep trying
      if (ok || timer) return;
      if (tries === 0) props.current.onFail();
      if (tries++ < 10) timer = window.setTimeout(() => { timer = 0; m.setStyle(STYLES[p.mapStyle]); }, 4000);
    });
    const user = (e: { originalEvent?: unknown }) => { if (e.originalEvent) moved.current = true; };
    m.on('dragstart', user); m.on('zoomstart', user);
    m.on('click', (e) => { // tap a route line to choose it (tapping elsewhere does nothing)
      const { x, y } = e.point, ids = props.current.routes.map((_, i) => `route-${i}`).filter((id) => m.getLayer(id));
      const hit = ids.length ? m.queryRenderedFeatures([[x - 12, y - 12], [x + 12, y + 12]], { layers: ids })[0] : undefined;
      if (hit) props.current.onSelect(+hit.layer.id.slice(6));
    });
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(box.current!);
    return () => { window.clearTimeout(timer); cancelAnimationFrame(raf.current); ro.disconnect(); m.remove(); };
  }, []);

  const key = keyOf(p.routes[p.selected], p.selected, p.view);

  // All routes, faint; the selected one bright on top with arrows showing the direction.
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const set = (id: string, coords: Pts, layer: any) => {
      const src = m.getSource(id) as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(line(coords)); else m.addSource(id, { type: 'geojson', data: line(coords) });
      if (!m.getLayer(id)) m.addLayer({ id, source: id, ...layer });
    };
    const round = { 'line-cap': 'round', 'line-join': 'round' };
    for (let i = 0; i < 3; i++) {
      const id = `route-${i}`, r = p.routes[i];
      set(id, r?.coords ?? [], { type: 'line', layout: round, paint: { 'line-width': 4 } });
      m.setPaintProperty(id, 'line-color', p.accent);
      m.setPaintProperty(id, 'line-opacity', i === p.selected ? 0 : 0.4); // the selected route has its own layers
    }
    const sel = p.routes[p.selected];
    const pending = !!sel && drawn.current !== key;
    if (!pending || !sel) set('sel', sel?.coords ?? [], { type: 'line', layout: round, paint: { 'line-width': 6 } });
    else set('sel', [sel.coords[0], sel.coords[0]], { type: 'line', layout: round, paint: { 'line-width': 6 } });
    // a thin dark edge keeps light colours readable on a light map
    if (!m.getLayer('sel-edge')) m.addLayer({ id: 'sel-edge', type: 'line', source: 'sel', layout: round as any, paint: { 'line-width': 9, 'line-color': '#000', 'line-opacity': p.mapStyle === 'light' ? 0.45 : 0.35 } }, 'sel');
    m.setPaintProperty('sel', 'line-color', p.accent);
    set('dir', sel?.coords ?? [], { type: 'symbol', layout: { 'symbol-placement': 'line', 'symbol-spacing': 110, 'icon-image': 'dir-arrow', 'icon-size': 0.75, 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0 } });
    m.setPaintProperty('dir', 'icon-opacity', pending ? 0 : 1);
  }, [ready, p.routes, p.selected, p.accent, key]);

  // Draw a newly chosen route from start to finish.
  useEffect(() => {
    const m = map.current, sel = p.routes[p.selected]; if (!m || !ready || !sel || drawn.current === key) return;
    const pts = sel.coords, cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * 0.63, pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1] || 1, src = () => m.getSource('sel') as maplibregl.GeoJSONSource;
    const finish = () => { drawn.current = key; src().setData(line(pts)); m.setPaintProperty('dir', 'icon-opacity', 1); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
    let t0 = 0, i = 1;
    const step = (now: number) => {
      t0 ||= now;
      const k = Math.min(1, (now - t0 - 350) / DRAW_MS); // wait until the map has moved to the route
      if (k >= 1) return finish();
      if (k > 0) {
        const d = (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2) * total;
        while (i < cum.length - 1 && cum[i] < d) i++;
        const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), a = pts[i - 1], b = pts[i];
        src().setData(line([...pts.slice(0, i), [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]]));
      }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [ready, key]);

  // Keep the selected route in the free part of the map.
  const fitted = useRef('');
  useEffect(() => {
    const m = map.current, r = p.routes[p.selected]; if (!m || !ready || !r) return;
    const fresh = fitted.current !== key;
    if (fresh) moved.current = false; else if (moved.current) return;
    fitted.current = key;
    const b = new maplibregl.LngLatBounds(); r.coords.forEach((c) => b.extend([c[0], c[1]]));
    const { clientWidth: w, clientHeight: h } = box.current!, q = { ...p.pad };
    if (h - q.top - q.bottom < 110) q.bottom = Math.max(20, h - q.top - 110); // very small screens
    if (w - q.left - q.right < 110) q.left = q.right = 20;
    m.fitBounds(b, { padding: q, duration: 550, maxZoom: 16 });
  }, [ready, key, p.pad.top, p.pad.bottom, p.pad.left, p.pad.right]);

  useEffect(() => {
    const m = map.current!, mk: maplibregl.Marker[] = [];
    if (p.end) mk.push(new maplibregl.Marker({ element: dot('#15151a') }).setLngLat(p.end).addTo(m));
    if (p.start) mk.push(new maplibregl.Marker({ element: dot(p.accent) }).setLngLat(p.start).addTo(m));
    return () => mk.forEach((x) => x.remove());
  }, [p.start?.[0], p.start?.[1], p.end?.[0], p.end?.[1], p.accent]);

  const cur = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    if (!p.cursor) { cur.current?.remove(); cur.current = null; return; }
    if (cur.current) cur.current.setLngLat(p.cursor);
    else cur.current = new maplibregl.Marker({ element: dot('#fff', true) }).setLngLat(p.cursor).addTo(map.current!);
  }, [p.cursor]);

  const first = useRef(p.fly);
  useEffect(() => {
    if (!p.fly || p.fly === first.current) return; // a map rebuilt in another style keeps showing the route
    moved.current = true;
    map.current!.flyTo({ center: p.fly.to, zoom: 14, duration: 900, offset: [(p.pad.left - p.pad.right) / 2, (p.pad.top - p.pad.bottom) / 2] });
  }, [p.fly]);
  return <div ref={box} class="map" />;
}
