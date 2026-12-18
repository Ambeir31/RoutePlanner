import type { ComponentChildren } from 'preact';
const I = (c: ComponentChildren) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{c}</svg>
);
export const icons = {
  run: I(<><circle cx="15" cy="4" r="2" /><path d="M4 21l4-5 3 2 2-6-4-2-3 3M14 11l3 3h3M12 17l2 4" /></>),
  walk: I(<><circle cx="12" cy="5" r="1" /><path d="m9 20 3-6 3 6M6 8l6 2 6-2M12 10v4" /></>),
  road: I(<><circle cx="18.5" cy="17.5" r="3.5" /><circle cx="5.5" cy="17.5" r="3.5" /><circle cx="15" cy="5" r="1" /><path d="M12 17.5V14l-3-3 4-3 2 3h2" /></>),
  gravel: I(<path d="m8 3 4 8 5-5 5 15H2L8 3z" />),
  loop: I(<><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></>),
  ab: I(<><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>),
  locate: I(<><path d="M2 12h3M19 12h3M12 2v3M12 19v3" /><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="3" /></>),
  saved: I(<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />),
  settings: I(<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4" />),
  refresh: I(<><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" /></>),
  save: I(<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />),
  garmin: I(<><circle cx="12" cy="12" r="6" /><path d="M12 10v2l1 1M16.1 7.7l-.8-4a2 2 0 0 0-2-1.7h-2.7a2 2 0 0 0-2 1.7l-.8 4M7.9 16.3l.8 4a2 2 0 0 0 2 1.7h2.7a2 2 0 0 0 2-1.7l.8-4" /></>),
  surprise: I(<><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22" /><path d="m18 2 4 4-4 4" /><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" /><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" /><path d="m18 14 4 4-4 4" /></>),
  down: I(<path d="m6 9 6 6 6-6" />),
  up: I(<path d="m18 15-6-6-6 6" />),
  close: I(<path d="M18 6 6 18M6 6l12 12" />),
  trash: I(<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />),
};
export type IconName = keyof typeof icons;
