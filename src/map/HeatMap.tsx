import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'preact/hooks';
import type { Route } from '../lib/types';
import { Credit } from '../ui/controls';
import { DEFAULT_CENTER, STYLES } from './style';

/** All sent routes as translucent glowing lines: one layer per route, so streets you use often really light up brighter. */
export function HeatMap({ routes, accent, style }: { routes: Route[]; accent: string; style: 'dark' | 'light' }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const b = new maplibregl.LngLatBounds();
    routes.forEach((r) => r.coords.forEach((c) => b.extend([c[0], c[1]])));
    const m = new maplibregl.Map({ container: box.current!, style: STYLES[style], attributionControl: false, dragRotate: false, touchPitch: false, ...(b.isEmpty() ? { center: DEFAULT_CENTER, zoom: 8 } : { bounds: b, fitBoundsOptions: { padding: 40, maxZoom: 15 } }) });
    m.touchZoomRotate.disableRotation();
    m.on('load', () => routes.slice(0, 80).forEach((r, i) => {
      const id = `h${i}`, layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
      m.addSource(id, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r.coords.map((c) => [c[0], c[1]]) } } as any });
      m.addLayer({ id: id + 'g', type: 'line', source: id, layout, paint: { 'line-color': accent, 'line-width': 10, 'line-opacity': 0.1, 'line-blur': 6 } });
      m.addLayer({ id, type: 'line', source: id, layout, paint: { 'line-color': accent, 'line-width': 3.5, 'line-opacity': 0.35 } });
    }));
    return () => m.remove();
  }, []);
  return <div class="heat"><div ref={box} class="fill" /><Credit /></div>;
}
