import { useEffect, useRef, useState } from 'preact/hooks';
import { MapView } from './map/MapView';
import { fetchIntervalsSpeeds, fetchRoutes, fetchDetails, geocode } from './lib/api';
import { downloadGpx } from './lib/gpx';
import { tr, type Key } from './lib/i18n';
import { fmtDuration, kmFor, minutesFor } from './lib/pace';
import { ACCENTS, deleteRoute, listRoutes, loadPrefs, loadSettings, saveRoute, savePrefs, saveSettings, type SavedRoute, type Settings } from './lib/storage';
import type { Mode, Route, Sport, Surface } from './lib/types';
import { icons } from './ui/icons';

declare const __BUILD__: string;
const SPORTS: Sport[] = ['run', 'walk', 'road', 'gravel'];
type LL = [number, number];
type Hit = { name: string; lon: number; lat: number };

const getPos = (): Promise<LL | undefined> => new Promise((res) => {
  if (!navigator.geolocation) return res(undefined);
  navigator.geolocation.getCurrentPosition((p) => res([p.coords.longitude, p.coords.latitude]), () => res(undefined), { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 });
});

export function App() {
  const [st, setSt] = useState<Settings>(loadSettings);
  const t = (k: Key) => tr(st.lang, k);
  const saved0 = useRef(loadPrefs()).current;   // choices are remembered until you change them
  const [sport, setSport] = useState<Sport>(saved0.sport);
  const [mode, setMode] = useState<Mode>(saved0.mode);
  const [byTime, setByTime] = useState(saved0.byTime);
  const [amountText, setAmountText] = useState(saved0.amountText);
  const [avoidBusy, setAvoidBusy] = useState(saved0.avoidBusy);
  const [paved, setPaved] = useState(saved0.paved);
  const [unpaved, setUnpaved] = useState(saved0.unpaved);
  const [hint, setHint] = useState('');
  const [gps, setGps] = useState<LL>();
  const [manualStart, setManualStart] = useState<LL>();   // only set by searching, never by tapping the map
  const [end, setEnd] = useState<LL>();
  const [qs, setQs] = useState(''); const [qe, setQe] = useState('');
  const [active, setActive] = useState<'start' | 'end' | null>(null);
  const [hits, setHits] = useState<Hit[]>([]);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [sel, setSel] = useState(0);
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fly, setFly] = useState<LL | null>(null);
  const [level, setLevel] = useState(2); // 2 = everything, 1 = compact, 0 = only the buttons
  const open = level === 2;
  const fold = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number } | null>(null), last = useRef(2);
  const [sheetH, setSheetH] = useState(300);
  const [kb, setKb] = useState(0);
  const [panel, setPanel] = useState<'' | 'settings' | 'history'>('');
  const [saved, setSaved] = useState<SavedRoute[]>([]);
  const sheet = useRef<HTMLDivElement>(null);

  const start = manualStart ?? gps;
  const t_ = (k: Key) => t(k);

  useEffect(() => { document.documentElement.style.setProperty('--accent', st.accent); saveSettings(st); document.documentElement.lang = st.lang; }, [st]);
  useEffect(() => { savePrefs({ sport, mode, byTime, amountText, avoidBusy, paved, unpaved }); }, [sport, mode, byTime, amountText, avoidBusy, paved, unpaved]);
  useEffect(() => { locate(false); }, []);
  useEffect(() => { // lift the panel above the on-screen keyboard so what you type stays visible
    const vv = window.visualViewport; if (!vv) return;
    const f = () => { const d = Math.round(window.innerHeight - vv.height - vv.offsetTop); setKb(d > 120 ? d : 0); }; // browser toolbars are smaller than a keyboard
    vv.addEventListener('resize', f); vv.addEventListener('scroll', f); f();
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); };
  }, []);
  useEffect(() => {
    const ro = new ResizeObserver(() => setSheetH(sheet.current?.offsetHeight ?? 300));
    if (sheet.current) ro.observe(sheet.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const text = active === 'start' ? qs : active === 'end' ? qe : '';
    if (text.length < 3) return setHits([]);
    const h = setTimeout(() => geocode(text, gps).then(setHits).catch(() => setHits([])), 350);
    return () => clearTimeout(h);
  }, [qs, qe, active]);

  const amount = Math.max(0, parseFloat(amountText.replace(',', '.')) || 0);
  const surface: Surface = paved && unpaved ? 'mixed' : paved ? 'paved' : unpaved ? 'unpaved' : 'any';
  const speed = st.speed[sport];
  const km = byTime ? kmFor(amount, speed) : amount;
  const say = (txt: string) => { setHint(txt); window.clearTimeout((say as any).t); (say as any).t = window.setTimeout(() => setHint(''), 1400); };

  async function locate(reset = true) {
    if (reset) { setManualStart(undefined); setQs(''); }
    const p = await getPos();
    if (p) { setGps(p); if (reset || !manualStart) setFly(p); }
  }
  function pick(h: Hit) {
    const c: LL = [h.lon, h.lat];
    const short = h.name.split(',').slice(0, 2).join(',');
    if (active === 'end') { setEnd(c); setQe(short); } else { setManualStart(c); setQs(short); }
    setFly(c); setHits([]); setActive(null);
  }

  async function run(opts: { more?: boolean } = {}) {
    setErr('');
    let from = manualStart;
    if (!from) { from = (await getPos()) ?? gps; if (from) setGps(from); }
    if (!from) return setErr(t('noLocation'));
    if (mode === 'ab' && !end) return setErr(t('endHint'));
    if (mode === 'loop' && km < 0.5) return setErr(t('enterDistance'));
    setBusy(true);
    const nextRound = opts.more ? round + 1 : 0;
    const exclude = opts.more ? seen : [];
    try {
            const r = await fetchRoutes({ sport, mode, start: from, end, distanceKm: km, avoidBusy, surface, round: nextRound, exclude, fast: true });
      setRoutes(r); setSel(0); setRound(nextRound); setSeen(exclude.concat(r.map((x) => x.id)));
      if (r.length) setLevel((l) => (l === 0 ? 0 : 1));
      if (r.length) fetchDetails({ sport, avoidBusy, surface, routes: r }).then((d) => {
        if (!d.length) return;
        setRoutes((cur) => cur.map((x) => { const i = r.findIndex((y) => y.id === x.id); const e = d[i]; return e && i >= 0 ? { ...x, scores: e.scores, ascent: e.ascent, coords: e.ele ? x.coords.map((c, k) => [c[0], c[1], e.ele![k]]) : x.coords } : x; }));
      }).catch(() => {});
    } catch (e) { setErr(`${t('error')}: ${(e as Error).message}`); } finally { setBusy(false); }
  }
  const current = routes[sel];
  const name = () => `${t(sport)} ${(current.distance / 1000).toFixed(1)} km`;
  const estimate = byTime ? `≈ ${km.toFixed(1)} km` : `≈ ${fmtDuration(minutesFor(amount, speed))}`;

  const Ic = ({ n, on, tip, onClick, cls = '' }: { n: keyof typeof icons; on?: boolean; tip: string; onClick: () => void; cls?: string }) =>
    <button class={`ib ${cls}${on ? ' on' : ''}`} aria-label={tip} onClick={() => { say(tip); onClick(); }}>{icons[n]}</button>;
  const Toggle = ({ on, text, onClick }: { on: boolean; text: string; onClick: () => void }) =>
    <button class="tg" role="switch" aria-checked={on} onClick={onClick}><span>{text}</span><i class={on ? 'on' : ''} /></button>;
  const field = (which: 'start' | 'end', value: string, set: (v: string) => void, ph: string, has: boolean, clear: () => void) => (
    <div class="field">
      <span class={'dot ' + (which === 'start' ? 'a' : 'b')} />
      <input value={value} placeholder={ph} enterkeyhint="search" onFocus={() => setActive(which)}
        onKeyDown={(e) => { if (e.key === 'Enter' && value.length >= 2) { setActive(which); geocode(value, gps, true).then(setHits).catch(() => setHits([])); (e.target as HTMLInputElement).blur(); } }}
        onInput={(e) => { setActive(which); set((e.target as HTMLInputElement).value); }} />
      {has && <button class="x" aria-label="clear" onClick={clear}>{icons.close}</button>}
    </div>);

  const amountBox = mode === 'loop' ? (
<div class="amount">
            <input type="text" inputMode="decimal" placeholder="0" value={amountText} aria-label={t(byTime ? 'time' : 'distance')}
              onInput={(e) => setAmountText((e.target as HTMLInputElement).value)} onFocus={(e) => (e.target as HTMLInputElement).select()} />
            <span class="est">{estimate}</span>
            <div class="unit">
              <button class={!byTime ? 'on' : ''} onClick={() => { if (byTime) { setByTime(false); setAmountText(String(Math.round(km * 10) / 10)); } }}>km</button>
              <button class={byTime ? 'on' : ''} onClick={() => { if (!byTime) { setByTime(true); setAmountText(String(Math.round(minutesFor(amount, speed)))); } }}>min</button>
            </div></div>
  ) : null;

  return (<>
    <MapView routes={routes} selected={sel} accent={st.accent} start={start} end={mode === 'ab' ? end : undefined} flyTo={fly} bottomPad={sheetH} />

    <div class="top">
      <div class="glass search">
        {field('start', qs, setQs, t('myLocation'), !!manualStart, () => { setManualStart(undefined); setQs(''); })}
        {mode === 'ab' && field('end', qe, setQe, t('destination'), !!end, () => { setEnd(undefined); setQe(''); })}
        {hits.length > 0 && <div class="hits">{hits.map((h) => <button onClick={() => pick(h)}>{h.name}</button>)}</div>}
      </div>
      <div class="side">
        <Ic n="settings" cls="glass" tip={t('settings')} onClick={() => setPanel('settings')} />
        <Ic n="locate" cls="glass" tip={t('locate')} onClick={() => locate(true)} />
      </div>
    </div>

    {hint && <div class="hint" style={`bottom:${sheetH + kb + 22}px`}>{hint}</div>}

    <div class="glass sheet" ref={sheet} style={kb ? `bottom:${kb + 8}px;max-height:${Math.max(160, window.innerHeight - kb - 90)}px` : ''}>
      <div class="handle" role="button" aria-label={t(level ? 'collapse' : 'expand')}
        onPointerDown={(e) => { drag.current = { y: e.clientY, t: Date.now() }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); if (fold.current) fold.current.style.transition = 'none'; }}
        onPointerMove={(e) => {
          const f = fold.current; if (!f || !drag.current) return;
          const dy = e.clientY - drag.current.y, full = f.scrollHeight;
          f.style.visibility = 'visible';
          f.style.height = `${Math.min(full, Math.max(0, level > 0 ? full - dy : -dy))}px`;
        }}
        onPointerUp={(e) => {
          const f = fold.current, d = drag.current; drag.current = null; if (!f || !d) return;
          const dy = e.clientY - d.y, fast = Math.abs(dy) / Math.max(1, Date.now() - d.t) > 0.5, tap = Math.abs(dy) < 6;
          const full = f.scrollHeight;
          const go = (px: number, done: () => void) => {
            f.style.visibility = 'visible';
            f.style.height = `${f.offsetHeight}px`; void f.offsetWidth;
            f.style.transition = 'height .28s cubic-bezier(.2,.8,.2,1)'; f.style.height = `${px}px`;
            window.setTimeout(() => { f.style.transition = ''; f.style.height = ''; f.style.visibility = ''; done(); }, 290);
          };
          if (level > 0) {
            if (tap || dy > 40 || (fast && dy > 0)) go(0, () => { last.current = level; setLevel(0); }); else go(full, () => {});
          } else if (tap || dy < -24 || (fast && dy < 0)) go(full, () => setLevel(last.current)); else go(0, () => {});
        }}><i /></div>

      <div class={'fold' + (level === 0 ? ' shut' : '')} ref={fold}>
        {(level === 0 ? last.current : level) === 2 ? <>
          <div class="seg">{SPORTS.map((s) => <Ic n={s} on={sport === s} tip={t(s)} onClick={() => setSport(s)} />)}</div>
          <div class="row2">
            <div class="seg">
              <Ic n="loop" on={mode === 'loop'} tip={t('loop')} onClick={() => setMode('loop')} />
              <Ic n="ab" on={mode === 'ab'} tip={t('ab')} onClick={() => setMode('ab')} />
            </div>
            {amountBox ?? <div class="est" style="flex:1;align-self:center">{end ? '' : t('endHint')}</div>}
          </div>
        </> : (amountBox && <div class="row2">{amountBox}</div>)}
        <div class="toggles">
          <Toggle on={avoidBusy} text={t('avoidBusy')} onClick={() => setAvoidBusy(!avoidBusy)} />
          <Toggle on={paved} text={t('paved')} onClick={() => setPaved(!paved)} />
          <Toggle on={unpaved} text={t('unpaved')} onClick={() => setUnpaved(!unpaved)} />
        </div>
      </div>

      {err && <div class="err">{err}</div>}

      {routes.length > 0 && (open
        ? <div class="cards">{routes.map((r, i) => (
          <button class={'card' + (i === sel ? ' on' : '')} onClick={() => setSel(i)}>
            <b>{(r.distance / 1000).toFixed(1)}<em>km</em></b>
            <small>{fmtDuration(minutesFor(r.distance / 1000, speed))} · ↑{Math.round(r.ascent)} m</small>
            <small>{t('pavedPct')} {Math.round(r.scores.paved * 100)}% · {t('quiet')} {Math.round(r.scores.quiet * 100)}%</small>
            <small>{t('green')} {Math.round(r.scores.green * 100)}% · {t('turns')} {r.scores.turnsPerKm.toFixed(1)}</small>
          </button>))}</div>
        : <div class="mini">{routes.map((r, i) => <button class={'rc' + (i === sel ? ' on' : '')} onClick={() => setSel(i)}><span>{r.label} <b>{(r.distance / 1000).toFixed(1)}</b> km</span><small>{fmtDuration(minutesFor(r.distance / 1000, speed))}{r.ascent > 0 ? ` · ↑${Math.round(r.ascent)} m` : ''}</small></button>)}</div>)}

      <div class="actions">
        {routes.length > 0 ? <Ic n="refresh" cls="alt" tip={t('more')} onClick={() => !busy && run({ more: true })} /> : <span />}
        <button class="go" disabled={busy} onClick={() => run()}>{busy ? '…' : t('generate')}</button>
        {routes.length > 0 ? <Ic n="garmin" cls="alt end" tip={t('garmin')} onClick={() => downloadGpx(current, name())} /> : <span />}
      </div>
    </div>

    {panel === 'settings' && <SettingsPanel st={st} setSt={setSt} t={t_} close={() => setPanel('')} />}
  </>);
}

function SettingsPanel({ st, setSt, t, close }: { st: Settings; setSt: (s: Settings) => void; t: (k: Key) => string; close: () => void }) {
  const [msg, setMsg] = useState('');
  return <div class="modal">
    <button class="ib" onClick={close}>{icons.close}</button><h2>{t('settings')}</h2>
    <div class="seg"><button class={st.lang === 'nl' ? 'on' : ''} onClick={() => setSt({ ...st, lang: 'nl' })}>Nederlands</button><button class={st.lang === 'en' ? 'on' : ''} onClick={() => setSt({ ...st, lang: 'en' })}>English</button></div>
    <p>{t('color')}</p>
    <div class="row">{ACCENTS.map((c) => <button class={'sw' + (c === st.accent ? ' on' : '')} style={`background:${c}`} onClick={() => setSt({ ...st, accent: c })} />)}</div>
    <p>{t('pace')}</p>
    {SPORTS.map((s) => <div class="row"><label style="display:flex;gap:8px;align-items:center">{icons[s]} {t(s)}</label><input type="number" step="0.1" style="width:90px" value={st.speed[s]} onInput={(e) => setSt({ ...st, speed: { ...st.speed, [s]: +(e.target as HTMLInputElement).value || st.speed[s] } })} /></div>)}
    <p>intervals.icu</p>
    <div class="row"><input type="text" placeholder={t('athleteId')} value={st.intervalsId} onInput={(e) => setSt({ ...st, intervalsId: (e.target as HTMLInputElement).value })} /></div>
    <div class="row"><input type="password" placeholder={t('apiKey')} value={st.intervalsKey} onInput={(e) => setSt({ ...st, intervalsKey: (e.target as HTMLInputElement).value })} /></div>
    <button class="go alt" onClick={async () => {
      try { const sp = await fetchIntervalsSpeeds(st.intervalsId, st.intervalsKey); setSt({ ...st, speed: { ...st.speed, ...sp } }); setMsg('✓'); } catch (e) { setMsg(String(e)); }
    }}>{t('fetchIntervals')}</button> {msg}
    <p style="color:var(--dim);font-size:12px;margin-top:28px">Build {__BUILD__}<br />Kaart © OpenStreetMap-bijdragers © CARTO · Routes: Valhalla · Zoeken: Photon/Nominatim</p>
  </div>;
}
