import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { icons, type IconName } from './icons';

/** Icon button. Its name appears briefly on tap (via onTip) and is read aloud by screen readers. */
export const Ic = ({ n, on, tip, onClick, onTip, cls = '', busy }: { n: IconName; on?: boolean; tip: string; onClick: () => void; onTip?: (s: string) => void; cls?: string; busy?: boolean }) =>
  <button class={`ib ${cls}${on ? ' on' : ''}`} aria-label={tip} aria-pressed={on} onClick={() => { onTip?.(tip); onClick(); }}>{busy ? <span class="spin" /> : icons[n]}</button>;

export const Toggle = ({ on, text, tip, onClick }: { on: boolean; text: string; tip: string; onClick: () => void }) =>
  <button class="tg" role="switch" aria-checked={on} aria-label={tip} onClick={onClick}><span>{text}</span><i class={on ? 'on' : ''} /></button>;

export const Tabs = <T extends string>({ value, options, onChange }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) =>
  <div class="tabs">{options.map((o) => <button key={o.v} class={o.v === value ? 'on' : ''} aria-pressed={o.v === value} onClick={() => onChange(o.v)}>{o.l}</button>)}</div>;

/** Full-screen page that slides in and out. */
export function Page({ title, closeLabel, onClose, children }: { title: string; closeLabel: string; onClose: () => void; children: ComponentChildren | ((close: () => void) => ComponentChildren) }) {
  const [out, setOut] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const close = () => { setOut(true); window.setTimeout(onClose, 200); };
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null; el.current?.focus();
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', f);
    return () => { document.removeEventListener('keydown', f); back?.focus?.(); };
  }, []);
  return <div class={'modal' + (out ? ' out' : '')} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={el}>
    <header><h2>{title}</h2><button class="ib alt" aria-label={closeLabel} onClick={close}>{icons.close}</button></header>
    <div class="body">{typeof children === 'function' ? children(close) : children}</div>
  </div>;
}

export function Select<T extends string>({ value, options, onChange, label }: { value: T; label: string; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  const [open, setOpen] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: PointerEvent) => { if (!el.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f);
  }, [open]);
  return <div class={'sel' + (open ? ' open' : '')} ref={el}>
    <button class="sel-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}><span>{options.find((x) => x.v === value)?.l}</span><i>{icons.down}</i></button>
    {open && <div class="sel-list">{options.map((x) => <button key={x.v} class={x.v === value ? 'on' : ''} onClick={() => { onChange(x.v); setOpen(false); }}>{x.l}{x.v === value && <b>✓</b>}</button>)}</div>}
  </div>;
}

/** Source credit that OpenStreetMap and CARTO require to be visible on every map. */
export const Credit = () => <div class="credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> © <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a></div>;
