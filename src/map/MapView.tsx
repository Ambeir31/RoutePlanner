import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'preact/hooks';
import type { Route } from '../lib/types';
import { DEFAULT_CENTER, STYLES } from './style';

maplibregl.setWorkerUrl(workerUrl);

interface Props {
  routes: Route[]; selected: number; accent: string;
  start?: [number, number]; end?: [number, number];
  bottomPad: number;
  flyTo?: [number, number] | null;
  mapStyle?: 'dark' | 'light'; cursor?: [number, number] | null;
}
const marker = (cls: string, color: string, txt: string) => {
  const el = document.createElement('div');
  el.style.cssText = `width:14px;height:14px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 0 0 4px ${color}55;`;
  el.title = txt; el.className = cls; return el;
};

export function MapView(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | undefined>(undefined);
  const mk = useRef<maplibregl.Marker[]>([]);
  const cb = useRef(p); cb.current = p;
  const anim = useRef<{ id: string; raf: number; layer: string } | null>(null);
  const animatedId = useRef('');

  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current!, style: STYLES[cb.current.mapStyle ?? 'dark'], center: DEFAULT_CENTER, zoom: 12, attributionControl: false });
    map.current = m;
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(box.current!);
    return () => { ro.disconnect(); m.remove(); };
  }, []);

  useEffect(() => {
    const m = map.current!;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const draw = () => {
      p.routes.forEach((r, i) => {
        const id = `route-${i}`, on = i === p.selected;
        const data = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r.coords.map((c) => [c[0], c[1]]) } } as any;
        const src = m.getSource(id) as maplibregl.GeoJSONSource | undefined;
        if (src) src.setData(data);
        else { m.addSource(id, { type: 'geojson', data }); m.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {} }); }
        m.setPaintProperty(id, 'line-color', p.accent);
        m.setPaintProperty(id, 'line-width', on ? 6 : 4);
        m.setPaintProperty(id, 'line-opacity', on ? ((anim.current && anim.current.layer === id) || (animatedId.current !== r.id + ':' + i && !reduce) ? 0 : 1) : 0.35);
        if (on) m.moveLayer(id);
      });
      for (let i = p.routes.length; i < 3; i++) if (m.getLayer(`route-${i}`)) { m.removeLayer(`route-${i}`); m.removeSource(`route-${i}`); }
      // direction arrows along the selected route
      const cur = p.routes[p.selected];
      if (!m.hasImage('dir-arrow')) {
        const c = document.createElement('canvas'); c.width = c.height = 40; const g = c.getContext('2d')!;
        g.lineWidth = 7; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.moveTo(11, 8); g.lineTo(26, 20); g.lineTo(11, 32); g.stroke();
        g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke();
        m.addImage('dir-arrow', g.getImageData(0, 0, 40, 40));
      }
      const dir = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: cur ? cur.coords.map((c) => [c[0], c[1]]) : [] } } as any;
      const ds = m.getSource('route-dir') as maplibregl.GeoJSONSource | undefined;
      if (ds) ds.setData(dir);
      else { m.addSource('route-dir', { type: 'geojson', data: dir }); m.addLayer({ id: 'route-dir', type: 'symbol', source: 'route-dir', layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'dir-arrow', 'icon-size': 0.55, 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': 0 } }); }
      if (cur) m.setPaintProperty('route-dir', 'icon-opacity', (anim.current && anim.current.layer === `route-${p.selected}`) || (animatedId.current !== cur.id + ':' + p.selected && !reduce) ? 0 : 0.95);
      m.moveLayer('route-dir');
      const sel = p.routes[p.selected];
      if (sel && (m as any)._fitKey !== `${sel.id}|${Math.round(p.bottomPad / 40)}`) {
        (m as any)._fitKey = `${sel.id}|${Math.round(p.bottomPad / 40)}`;
        const b = new maplibregl.LngLatBounds();
        sel.coords.forEach((c) => b.extend([c[0], c[1]]));
        m.fitBounds(b, { padding: { top: 130, bottom: p.bottomPad + 24, left: 50, right: 60 }, duration: 600 });
      }
    };
    if (m.isStyleLoaded()) draw(); else m.once('load', draw);
  }, [p.routes, p.selected, p.accent, p.bottomPad]);

  // Draw the selected route from start to finish with a glowing head.
  useEffect(() => {
    const m = map.current!; const sel = p.routes[p.selected];
    if (!sel || animatedId.current === sel.id + ':' + p.selected) return;
    const key = sel.id + ':' + p.selected;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { animatedId.current = key; return; }
    const pts = sel.coords.map((c) => [c[0], c[1]] as [number, number]);
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1])));
    const total = cum[cum.length - 1] || 1;
    const layer = `route-${p.selected}`;
    const stop = () => { if (anim.current) cancelAnimationFrame(anim.current.raf); };
    const start = () => {
      stop(); animatedId.current = key;
      if (m.getLayer(layer)) m.setPaintProperty(layer, 'line-opacity', 0);
      const feat = (cs: number[][]) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: cs } }) as any;
      if (m.getLayer('anim-line')) m.removeLayer('anim-line');
      if (m.getSource('anim-line')) m.removeSource('anim-line');
      m.addSource('anim-line', { type: 'geojson', data: feat([pts[0], pts[0]]) });
      m.addLayer({ id: 'anim-line', type: 'line', source: 'anim-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.accent, 'line-width': 6 } });
      anim.current = { id: sel.id, raf: 0, layer };
      const t0 = performance.now(), DUR = 1500;
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / DUR), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // ease in-out
        const target = e * total; let i = 1; while (i < cum.length - 1 && cum[i] < target) i++;
        const seg = cum[i] - cum[i - 1] || 1, f = Math.min(1, Math.max(0, (target - cum[i - 1]) / seg));
        const tip = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
        (m.getSource('anim-line') as maplibregl.GeoJSONSource)?.setData(feat([...pts.slice(0, i), tip]));
        if (k < 1) anim.current!.raf = requestAnimationFrame(step);
        else {
          if (m.getLayer(layer)) m.setPaintProperty(layer, 'line-opacity', 1);
          if (m.getLayer('route-dir')) m.setPaintProperty('route-dir', 'icon-opacity', 0.95);
          if (m.getLayer('anim-line')) m.removeLayer('anim-line');
          if (m.getSource('anim-line')) m.removeSource('anim-line');
          anim.current = null;
        }
      };
      anim.current.raf = requestAnimationFrame(step);
    };
    const h = window.setTimeout(() => { if (m.isStyleLoaded()) start(); else m.once('load', start); }, 450);
    return () => window.clearTimeout(h);
  }, [p.routes, p.selected]);

  useEffect(() => {
    const m = map.current!;
    mk.current.forEach((x) => x.remove()); mk.current = [];
    if (p.start) mk.current.push(new maplibregl.Marker({ element: marker('start', p.accent, 'Start') }).setLngLat(p.start).addTo(m));
    if (p.end) mk.current.push(new maplibregl.Marker({ element: marker('finish', '#ffffff', 'Finish') }).setLngLat(p.end).addTo(m));
  }, [p.start, p.end, p.accent]);

  const cur = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    const m = map.current!;
    if (!p.cursor) { cur.current?.remove(); cur.current = null; return; }
    if (!cur.current) {
      const el = document.createElement('div');
      el.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#fff;border:3px solid var(--accent);box-shadow:0 0 0 4px rgba(255,255,255,.25)';
      cur.current = new maplibregl.Marker({ element: el }).setLngLat(p.cursor).addTo(m);
    } else cur.current.setLngLat(p.cursor);
  }, [p.cursor]);

  useEffect(() => { if (p.flyTo) map.current?.flyTo({ center: p.flyTo, zoom: 14 }); }, [p.flyTo]);
  return <div ref={box} class="map" />;
}
