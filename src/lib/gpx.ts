import type { Route } from './types';
const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));

export function toGpx(route: Route, name: string): string {
  const pts = route.coords
    .map(([lon, lat, ele]) => `<trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">${ele != null ? `<ele>${ele.toFixed(1)}</ele>` : ''}</trkpt>`)
    .join('');
  const s = route.coords[0], e = route.coords[route.coords.length - 1];
  const wpt = (c: typeof s, n: string) => `<wpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}"><name>${n}</name></wpt>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RoutePlanner" xmlns="http://www.topografix.com/GPX/1/1">
${wpt(s, 'Start')}${wpt(e, 'Finish')}
<trk><name>${esc(name)}</name><trkseg>${pts}</trkseg></trk>
</gpx>`;
}

export function downloadGpx(route: Route, name: string) {
  const file = new File([toGpx(route, name)], `${name.replace(/[^\w-]+/g, '_')}.gpx`, { type: 'application/gpx+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function shareGpx(route: Route, name: string) {
  const file = new File([toGpx(route, name)], `${name.replace(/[^\w-]+/g, '_')}.gpx`, { type: 'application/gpx+xml' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: name });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
