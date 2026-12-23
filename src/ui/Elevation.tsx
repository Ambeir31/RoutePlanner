import { useMemo, useState } from 'preact/hooks';
import { haversine } from '../lib/geo';
import type { Key } from '../lib/i18n';
import { num, type Lang } from '../lib/pace';
import type { Route } from '../lib/types';

const W = 300, H = 44;
/** Elevation profile of the selected route; drag a finger over it to see that spot on the map. */
export function Elevation({ route, busy, lang, t, onCursor }: { route: Route; busy: boolean; lang: Lang; t: (k: Key) => string; onCursor: (c: [number, number] | null) => void }) {
  const [at, setAt] = useState<number | null>(null);
  const d = useMemo(() => {
    const pts = route.coords; if (pts.length < 2 || pts[0][2] == null) return null;
    const ele = pts.map((c) => c[2] as number), dist = [0];
    for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + haversine(pts[i - 1] as number[], pts[i] as number[]));
    const total = dist[dist.length - 1] || 1;
    let lo = Infinity, hi = -Infinity; for (const e of ele) { if (e < lo) lo = e; if (e > hi) hi = e; }
    const span = Math.max(20, hi - lo), step = Math.max(1, Math.floor(pts.length / 150)); // flat routes look flat
    const x = (i: number) => (dist[i] / total) * W, y = (e: number) => H - 3 - ((e - lo) / span) * (H - 8);
    const path = ele.flatMap((e, i) => (i % step === 0 || i === ele.length - 1 ? [`${x(i).toFixed(1)},${y(e).toFixed(1)}`] : [])).join(' ');
    return { ele, dist, total, lo, hi, x, path };
  }, [route]);
  const s = route.scores, pct = (v: number) => `${Math.round(v * 100)}%`;
  const move = (e: PointerEvent) => {
    if (!d) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), m = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * d.total;
    let i = d.dist.findIndex((v) => v >= m); if (i < 0) i = d.dist.length - 1;
    setAt(i); onCursor([route.coords[i][0], route.coords[i][1]]);
  };
  const end = () => { setAt(null); onCursor(null); };
  const i = at != null && d && at < d.ele.length ? at : null;
  const down = d ? Math.max(0, Math.round(route.ascent - (d.ele[d.ele.length - 1] - d.ele[0]))) : 0;
  return <div class="elev">
    {(d || busy) && <div class="elev-h"><span>{t('elevation')}</span>
      {d ? i != null ? <b>{num(d.dist[i] / 1000, lang)} km · {Math.round(d.ele[i])} m</b> : <span>↑ {Math.round(route.ascent)} m&ensp;↓ {down} m</span> : <span class="sh" />}</div>}
    {d ? <div class="elev-c" aria-hidden="true" onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); move(e); }} onPointerMove={(e) => at != null && move(e)} onPointerUp={end} onPointerCancel={end}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <defs><linearGradient id="eg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".4" /><stop offset="1" stop-color="var(--accent)" stop-opacity="0" /></linearGradient></defs>
        <polygon points={`0,${H} ${d.path} ${W},${H}`} fill="url(#eg)" />
        <polyline points={d.path} fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
        {i != null && <line x1={d.x(i)} x2={d.x(i)} y1="0" y2={H} stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke" />}
      </svg>
    </div> : busy ? <span class="sh wide" /> : null}
    {s.quiet + s.paved + s.unpaved > 0 && <div class="scores"><span><b>{pct(s.paved)}</b> {t('paved').toLowerCase()}</span><span><b>{pct(s.quiet)}</b> {t('quiet').toLowerCase()}</span><span><b>{pct(s.green)}</b> {t('green').toLowerCase()}</span><span><b>{num(s.turnsPerKm, lang)}</b> {t('turns')}</span></div>}
  </div>;
}
