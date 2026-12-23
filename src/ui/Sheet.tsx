import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

const EASE = 'height .28s cubic-bezier(.2,.8,.2,1)';
/** The part of the panel that folds away. It follows your finger on the small bar; a tap also opens or closes it. */
export function Fold({ open, setOpen, label, children }: { open: boolean; setOpen: (o: boolean) => void; label: string; children: ComponentChildren }) {
  const el = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; from: number } | null>(null);
  const [shown, setShown] = useState(open); // stays visible until the closing movement has ended
  const settle = (o: boolean) => { // animate from the current height to open or closed
    const f = el.current!, full = inner.current!.offsetHeight, now = f.offsetHeight;
    setShown(true);
    f.style.transition = 'none'; f.style.height = `${now}px`; void f.offsetHeight;
    f.style.transition = EASE; f.style.height = `${o ? full : 0}px`;
    setOpen(o);
  };
  const timer = useRef(0);
  useEffect(() => { // after the movement: let the content decide its own height again
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { if (drag.current) return; const f = el.current!; f.style.transition = ''; f.style.height = open ? '' : '0px'; setShown(open); }, 300);
    return () => window.clearTimeout(timer.current);
  });
  const up = (e: PointerEvent, cancelled = false) => {
    const d = drag.current; drag.current = null; if (!d) return;
    const dy = e.clientY - d.y, fast = Math.abs(dy) / Math.max(1, Date.now() - d.t) > 0.4;
    if (cancelled) return settle(open);
    if (Math.abs(dy) < 6) return settle(!open);
    settle(dy > 0 ? !(dy > 50 || fast) && open : dy < -50 || fast || open);
  };
  return <>
    <button class="handle" aria-label={label} aria-expanded={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); settle(!open); } }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, t: Date.now(), from: el.current!.offsetHeight }; setShown(true); }}
      onPointerMove={(e) => {
        const d = drag.current, f = el.current; if (!d || !f) return;
        f.style.transition = 'none'; f.style.height = `${Math.min(inner.current!.offsetHeight, Math.max(0, d.from - (e.clientY - d.y)))}px`;
      }}
      onPointerUp={(e) => up(e)} onPointerCancel={(e) => up(e, true)}><i /></button>
    <div class="fold" ref={el} style={shown ? '' : 'visibility:hidden'}><div ref={inner}>{children}</div></div>
  </>;
}
