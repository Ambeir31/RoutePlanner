import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

/**
 * The part of the panel that folds away. It follows your finger on the small bar; a tap also opens or closes it.
 * The height is managed here only, never through a `style` prop: a re-render would wipe it halfway a movement.
 */
export function Fold({ open, setOpen, label, instant, children }: { open: boolean; setOpen: (o: boolean) => void; label: string; instant?: boolean; children: ComponentChildren }) {
  const el = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; from: number; full: number; trail: { y: number; t: number }[] } | null>(null);
  const heading = useRef(true), timer = useRef(0);

  /** Move from wherever the panel is now to open or closed. */
  const go = (o: boolean, jump = false) => {
    heading.current = o; window.clearTimeout(timer.current);
    const f = el.current!, full = inner.current!.offsetHeight, now = f.getBoundingClientRect().height, to = o ? full : 0;
    const done = () => { f.style.transition = ''; f.style.height = o ? '' : '0px'; f.style.visibility = o ? '' : 'hidden'; };
    if (jump || Math.abs(to - now) < 1) return done();
    const ms = Math.round(170 + 130 * Math.min(1, Math.abs(to - now) / (full || 1)));
    f.style.visibility = ''; f.style.transition = 'none'; f.style.height = `${now}px`; void f.offsetHeight;
    f.style.transition = `height ${ms}ms cubic-bezier(.25,.8,.3,1)`; f.style.height = `${to}px`;
    timer.current = window.setTimeout(done, ms + 40);
  };
  const settle = (o: boolean) => { go(o); if (o !== open) setOpen(o); };
  useLayoutEffect(() => { if (heading.current !== open) { drag.current = null; go(open, instant); } }, [open]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const up = (e: PointerEvent, cancelled = false) => {
    const d = drag.current; drag.current = null; if (!d) return;
    if (cancelled) return settle(open);
    const dy = e.clientY - d.y;
    if (Math.abs(dy) < 6 && d.trail.every((p) => Math.abs(p.y - d.y) < 6)) return settle(!open);
    // A flick decides by its direction, a slow drag by how far you got.
    const a = d.trail.find((p) => p.t > e.timeStamp - 90) ?? d.trail[d.trail.length - 1], v = (e.clientY - a.y) / Math.max(8, e.timeStamp - a.t);
    const h = el.current!.getBoundingClientRect().height;
    settle(Math.abs(v) > 0.3 ? v < 0 : h > d.full * (open ? 0.7 : 0.3));
  };
  return <>
    <button class="handle" aria-label={label} aria-expanded={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); settle(!open); } }}
      onPointerDown={(e) => {
        const f = el.current!, h = f.getBoundingClientRect().height;
        e.currentTarget.setPointerCapture(e.pointerId); window.clearTimeout(timer.current);
        f.style.visibility = ''; f.style.transition = 'none'; f.style.height = `${h}px`;
        drag.current = { y: e.clientY, from: h, full: inner.current!.offsetHeight, trail: [{ y: e.clientY, t: e.timeStamp }] };
      }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d) return;
        d.trail.push({ y: e.clientY, t: e.timeStamp }); if (d.trail.length > 30) d.trail.shift();
        el.current!.style.height = `${Math.min(d.full, Math.max(0, d.from - (e.clientY - d.y)))}px`;
      }}
      onPointerUp={(e) => up(e)} onPointerCancel={(e) => up(e, true)}><i /></button>
    <div class="fold" ref={el}><div class="fold-in" ref={inner}>{children}</div></div>
  </>;
}
