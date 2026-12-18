import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'preact/hooks';
import type { Route } from '../lib/types';
import { DEFAULT_CENTER, STYLE_URL } from './style';

maplibregl.setWorkerUrl(workerUrl);

interface Props {
  routes: Route[]; selected: number; accent: string;
  start?: [number, number]; end?: [number, number];
  onTap: (c: [number, number]) => void; onLongPress: (c: [number, number]) => void;
  flyTo?: [number, number] | null;
}
const marker = (cls: string, color: string, txt: string) => {
  const el = document.createElement('div');
  el.style.cssText = `width:18px;height:18px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 0 2px ${color}66;`;
  el.title = txt; el.className = cls; return el;
};

export function MapView(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | undefined>(undefined);
  const mk = useRef<maplibregl.Marker[]>([]);
  const cb = useRef(p); cb.current = p;

  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current!, style: STYLE_URL, center: DEFAULT_CENTER, zoom: 12, attributionControl: { compact: true } });
    map.current = m;
    m.on('click', (e) => cb.current.onTap([e.lngLat.lng, e.lngLat.lat]));
    let timer: number | undefined;
    m.on('contextmenu', (e) => cb.current.onLongPress([e.lngLat.lng, e.lngLat.lat]));
    m.on('touchstart', (e) => { if (e.points.length === 1) timer = window.setTimeout(() => cb.current.onLongPress([e.lngLat.lng, e.lngLat.lat]), 600); });
    ['touchend', 'touchmove', 'dragstart'].forEach((ev) => m.on(ev as 'touchend', () => clearTimeout(timer)));
    return () => m.remove();
  }, []);

  useEffect(() => {
    const m = map.current!;
    const draw = () => {
      p.routes.forEach((r, i) => {
        const id = `route-${i}`, on = i === p.selected;
        const data = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r.coords.map((c) => [c[0], c[1]]) } } as any;
        const src = m.getSource(id) as maplibregl.GeoJSONSource | undefined;
        if (src) src.setData(data);
        else { m.addSource(id, { type: 'geojson', data }); m.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {} }); }
        m.setPaintProperty(id, 'line-color', p.accent);
        m.setPaintProperty(id, 'line-width', on ? 6 : 4);
        m.setPaintProperty(id, 'line-opacity', on ? 1 : 0.35);
        if (on) m.moveLayer(id);
      });
      for (let i = p.routes.length; i < 3; i++) if (m.getLayer(`route-${i}`)) { m.removeLayer(`route-${i}`); m.removeSource(`route-${i}`); }
      const sel = p.routes[p.selected];
      if (sel && (m as any)._fitKey !== sel.id) {
        (m as any)._fitKey = sel.id;
        const b = new maplibregl.LngLatBounds();
        sel.coords.forEach((c) => b.extend([c[0], c[1]]));
        m.fitBounds(b, { padding: { top: 90, bottom: 330, left: 40, right: 40 }, duration: 600 });
      }
    };
    if (m.isStyleLoaded()) draw(); else m.once('load', draw);
  }, [p.routes, p.selected, p.accent]);

  useEffect(() => {
    const m = map.current!;
    mk.current.forEach((x) => x.remove()); mk.current = [];
    if (p.start) mk.current.push(new maplibregl.Marker({ element: marker('start', p.accent, 'Start') }).setLngLat(p.start).addTo(m));
    if (p.end) mk.current.push(new maplibregl.Marker({ element: marker('finish', '#ffffff', 'Finish') }).setLngLat(p.end).addTo(m));
  }, [p.start, p.end, p.accent]);

  useEffect(() => { if (p.flyTo) map.current?.flyTo({ center: p.flyTo, zoom: 14 }); }, [p.flyTo]);
  return <div ref={box} class="map" />;
}
