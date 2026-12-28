import { useEffect, useState } from 'preact/hooks';
import type { Key } from '../lib/i18n';
import type { Mode } from '../lib/types';

/** Three possible routes over the drawn street map, from the same start. */
const WAYS: Record<Mode, string[]> = {
  loop: [
    'M176 560C184 486 200 470 236 430C228 400 224 390 226 372C180 384 140 372 88 380C104 448 130 500 148 538C156 555 166 562 176 560Z',
    'M176 560C184 486 200 470 236 430C216 340 250 300 262 214C284 216 300 212 316 206C324 270 370 330 350 412C290 418 240 440 214 494Z',
    'M176 560C120 600 80 636 52 658C20 560 40 440 88 380C60 340 72 300 74 270C150 300 200 292 226 288C220 340 220 390 236 430C200 470 180 500 176 560Z',
  ],
  ab: [
    'M70 610C130 600 160 584 176 560S184 486 236 430C216 350 250 300 262 214C282 216 300 212 318 206',
    'M70 610C130 600 160 584 176 560S250 420 350 412C370 330 324 270 318 206',
    'M70 610C100 560 60 470 88 380C70 330 74 300 76 270C150 300 180 292 220 288C250 250 262 230 262 214C282 216 300 212 318 206',
  ],
};

/** Fills the screen while routes are being searched. Fades out by itself when `show` turns false. */
export function Finding({ show, mode, detail, t, onStop }: { show: boolean; mode: Mode; detail: string; t: (k: Key) => string; onStop: () => void }) {
  const [here, setHere] = useState(show), [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (show) { setHere(true); const h = window.setTimeout(() => setSlow(true), 7000); return () => clearTimeout(h); }
    const h = window.setTimeout(() => setHere(false), 320); return () => clearTimeout(h);
  }, [show]);
  if (!show && !here) return null;
  const [x, y] = mode === 'loop' ? [176, 560] : [70, 610];
  return <div class={'scene finding' + (show ? '' : ' out')} role="status">
    <svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <use href="#roads" class="roads" />
      {WAYS[mode].map((d, i) => <path key={i} class="way" pathLength={1} d={d} style={`animation-delay:${i * 1.8}s`} />)}
      <circle class="from" cx={x} cy={y} r="9" />
      {mode === 'ab' && <circle class="to" cx="318" cy="206" r="10" />}
    </svg>
    <div class="words"><b>{t('loading')}</b><p>{slow ? t('slow') : detail}</p></div>
    <button class="stop" onClick={onStop}>{t('stop')}</button>
  </div>;
}
