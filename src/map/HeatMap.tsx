import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'preact/hooks';
import type { Route } from '../lib/types';
import { DEFAULT_CENTER, STYLES } from './style';

/** All sent routes drawn as translucent glowing lines: streets you use often light up brighter. */
export function HeatMap({ routes, accent, style }: { routes: Route[]; accent: string; style: 'dark' | 'light' }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current!, style: STYLES[style], center: DEFAULT_CENTER, zoom: 11, attributionControl: false });
    m.on('load', () => {
      const features = routes.map((r) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r.coords.map((c) => [c[0], c[1]]) } }));
      m.addSource('heat', { type: 'geojson', data: { type: 'FeatureCollection', features } as any });
      m.addLayer({ id: 'heat-glow', type: 'line', source: 'heat', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': accent, 'line-width': 9, 'line-opacity': 0.12, 'line-blur': 5 } });
      m.addLayer({ id: 'heat-core', type: 'line', source: 'heat', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': accent, 'line-width': 3, 'line-opacity': 0.35 } });
      const b = new maplibregl.LngLatBounds();
      routes.forEach((r) => r.coords.forEach((c) => b.extend([c[0], c[1]])));
      if (!b.isEmpty()) m.fitBounds(b, { padding: 50, duration: 0, maxZoom: 15 });
    });
    return () => m.remove();
  }, []);
  return <div ref={box} class="heat" />;
}
