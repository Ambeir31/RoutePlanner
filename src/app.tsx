import { useEffect, useRef, useState } from 'preact/hooks';
import { MapView } from './map/MapView';
import { HeatMap } from './map/HeatMap';
import { fetchIntervalsSpeeds2, fetchRoutes, fetchDetails, geocode, reverseName } from './lib/api';
import { haversine } from './lib/geo';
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

let sayFn: (s: string) => void = () => {};
// Defined outside App so the buttons keep their DOM element between renders (a tap is never lost to a re-render).
const Ic = ({ n, on, tip, onClick, cls = '' }: { n: keyof typeof icons; on?: boolean; tip: string; onClick: () => void; cls?: string }) =>
  <button class={`ib ${cls}${on ? ' on' : ''}`} aria-label={tip} onClick={() => { sayFn(tip); onClick(); }}>{icons[n]}</button>;
const Toggle = ({ on, text, onClick }: { on: boolean; text: string; onClick: () => void }) =>
  <button class="tg" role="switch" aria-checked={on} onClick={onClick}><span>{text}</span><i class={on ? 'on' : ''} /></button>;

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
  const [searching, setSearching] = useState(false);
  const [noHits, setNoHits] = useState(false);
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [sel, setSel] = useState(0);
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fly, setFly] = useState<LL | null>(null);
  const [level, setLevel] = useState(1); // 1 = open, 0 = folded away (only route chips + buttons)
  const fold = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number } | null>(null), last = useRef(1);
  const [sheetH, setSheetH] = useState(300);
  const [kb, setKb] = useState(0);
  const [panel, setPanel] = useState<'' | 'settings' | 'history'>('');
  const [saved, setSaved] = useState<SavedRoute[]>([]);
  const [tab, setTab] = useState<'list' | 'heat'>('list');
  const [startName, setStartName] = useState('');
  const [cursor, setCursor] = useState<LL | null>(null);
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
    if (text.length < 3) { setHits([]); setSearching(false); return; }
    const ctl = new AbortController();
    const h = setTimeout(() => {
      setSearching(true);
      geocode(text, gps, false, ctl.signal).then((r) => { if (!ctl.signal.aborted) { setHits(r); setSearching(false); setNoHits(r.length === 0); } })
        .catch(() => { if (!ctl.signal.aborted) { setHits([]); setSearching(false); } });
    }, 350);
    return () => { clearTimeout(h); ctl.abort(); };
  }, [qs, qe, active]);
  // readable name for the start point (instead of the words "My location")
  const nameFor = useRef<LL | null>(null);
  useEffect(() => {
    const p = manualStart ?? gps; if (!p) return;
    if (manualStart) { setStartName(''); return; }
    if (nameFor.current && haversine(nameFor.current, p) < 150) return;
    nameFor.current = p;
    reverseName(p, st.lang).then((n) => { if (n) setStartName(n); });
  }, [gps, manualStart, st.lang]);
  // tap outside the search box closes the suggestions
  useEffect(() => {
    const f = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest?.('.search')) { setHits([]); setNoHits(false); setActive(null); } };
    document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f);
  }, []);

  const amount = Math.max(0, parseFloat(amountText.replace(',', '.')) || 0);
  const surface: Surface = paved && unpaved ? 'mixed' : paved ? 'paved' : unpaved ? 'unpaved' : 'any';
  const speed = st.speed[sport];
  const km = byTime ? kmFor(amount, speed) : amount;
  const say = (txt: string) => { setHint(txt); window.clearTimeout((say as any).t); (say as any).t = window.setTimeout(() => setHint(''), 1400); };

  async function locate(reset = true) {
    if (reset) { setManualStart(undefined); setQs(''); }
    const p = await getPos();
    if (p) { setGps(p); if (reset || !manualStart) setFly(p); } else setErr(t('noLocation'));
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
    if (mode === 'loop' && (km > 150 || (byTime && amount > 900))) return setErr(t('maxDistance'));
    setBusy(true);
    const nextRound = opts.more ? round + 1 : 0;
    const exclude = opts.more ? seen : [];
    try {
            const r = await fetchRoutes({ sport, mode, start: from, end, distanceKm: km, avoidBusy, surface, round: nextRound, exclude, fast: true });
      setRoutes(r); setSel(0); setRound(nextRound); setSeen(exclude.concat(r.map((x) => x.id)));
            if (r.length) { setDetailsBusy(true); fetchDetails({ sport, avoidBusy, surface, routes: r }).then((d) => {
        if (!d.length) return;
        setRoutes((cur) => cur.map((x) => { const i = r.findIndex((y) => y.id === x.id); const e = d[i]; return e && i >= 0 ? { ...x, scores: e.scores, ascent: e.ascent, coords: e.ele ? x.coords.map((c, k) => [c[0], c[1], e.ele![k]]) : x.coords } : x; }));
      }).catch(() => {}).finally(() => setDetailsBusy(false)); }
    } catch (e) { const m = (e as Error).message; setErr(['timeout', 'offline', 'network'].includes(m) ? t(m as Key) : `${t('error')}: ${m}`); } finally { setBusy(false); }
  }
  const current = routes[sel];
  const name = () => `${t(sport)} ${(current.distance / 1000).toFixed(1)} km`;
  const estimate = byTime ? `≈ ${km.toFixed(1)} km` : `≈ ${fmtDuration(minutesFor(amount, speed))}`;

  sayFn = say;
  const field = (which: 'start' | 'end', value: string, set: (v: string) => void, ph: string, has: boolean, clear: () => void) => (
    <div class="field">
      <span class={'dot ' + (which === 'start' ? 'a' : 'b')} />
      <input value={value} placeholder={ph} enterkeyhint="search" onFocus={() => setActive(which)}
        onKeyDown={(e) => { if (e.key === 'Enter' && value.length >= 2) { setActive(which); geocode(value, gps, true).then(setHits).catch(() => setHits([])); (e.target as HTMLInputElement).blur(); } }}
        onInput={(e) => { setActive(which); set((e.target as HTMLInputElement).value); }} />
      {active === which && searching ? <span class="spin" /> : has && <button class="x" aria-label="clear" onClick={clear}>{icons.close}</button>}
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
    <MapView key={st.map} mapStyle={st.map} cursor={cursor} routes={routes} selected={sel} accent={st.accent} start={start} end={mode === 'ab' ? end : undefined} flyTo={fly} bottomPad={sheetH} />

    <div class="top">
      <div class="glass search">
        {field('start', qs, setQs, startName || t('myLocation'), !!manualStart, () => { setManualStart(undefined); setQs(''); })}
        {mode === 'ab' && field('end', qe, setQe, t('destination'), !!end, () => { setEnd(undefined); setQe(''); })}
        {(hits.length > 0 || (noHits && !searching && active)) && <div class="hits">{hits.length ? hits.map((h, i) => <button style={`animation-delay:${i * 40}ms`} onClick={() => pick(h)}><span class="pin">{icons.locate}</span>{h.name}</button>) : <div class="none">{t('noResults')}</div>}</div>}
      </div>
      <div class="side">
        <Ic n="settings" cls="glass" tip={t('settings')} onClick={() => setPanel('settings')} />
        <Ic n="saved" cls="glass" tip={t('history')} onClick={async () => { setSaved(await listRoutes()); setPanel('history'); }} />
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
        <div class="seg">{SPORTS.map((s) => <Ic n={s} on={sport === s} tip={t(s)} onClick={() => setSport(s)} />)}</div>
        <div class="row2">
          <div class="seg">
            <Ic n="loop" on={mode === 'loop'} tip={t('loop')} onClick={() => setMode('loop')} />
            <Ic n="ab" on={mode === 'ab'} tip={t('ab')} onClick={() => setMode('ab')} />
          </div>
          {amountBox ?? <div class="est" style="flex:1;align-self:center">{end ? '' : t('endHint')}</div>}
        </div>
        <div class="toggles">
          <Toggle on={avoidBusy} text={t('avoidBusy')} onClick={() => setAvoidBusy(!avoidBusy)} />
          <Toggle on={paved} text={t('paved')} onClick={() => setPaved(!paved)} />
          <Toggle on={unpaved} text={t('unpaved')} onClick={() => setUnpaved(!unpaved)} />
        </div>
        {current && <Elevation route={current} busy={detailsBusy} t={t_} onCursor={setCursor} />}
      </div>

      {err && <div class="err" key={err}>{err}</div>}

      {busy && routes.length === 0 && <div class="mini">{[0, 1, 2].map((i) => <div class="rc skel" style={`animation-delay:${i * 120}ms`}><span>&nbsp;</span><small>&nbsp;</small></div>)}</div>}
      {routes.length > 0 && <div class={'mini' + (busy ? ' busy' : '')}>{routes.map((r, i) => <button class={'rc' + (i === sel ? ' on' : '')} onClick={() => setSel(i)}><span>{r.label} <b>{(r.distance / 1000).toFixed(1)}</b> km</span><small>{fmtDuration(minutesFor(r.distance / 1000, speed))}{r.ascent > 0 ? ` · ↑${Math.round(r.ascent)} m` : detailsBusy ? <> · <i class="sh" /></> : ''}</small></button>)}</div>}

      <div class="actions">
        {routes.length > 0 ? <Ic n="refresh" cls="alt" tip={t('more')} onClick={() => !busy && run({ more: true })} /> : <span />}
        <button class="go" disabled={busy} onClick={() => run()}>{busy ? <svg class="loader" viewBox="0 0 48 16" aria-label={t('loading')}><path d="M2 12 C10 12 10 4 18 4 S28 12 34 8 S42 4 46 4" /></svg> : t('generate')}</button>
        {routes.length > 0 ? <Ic n="garmin" cls="alt end" tip={t('garmin')} onClick={() => { downloadGpx(current, name()); saveRoute({ id: `${current.id}-${Date.now()}`, name: name(), sport, savedAt: Date.now(), route: current }).then(() => say(t('sent'))).catch(() => {}); }} /> : <span />}
      </div>
    </div>

    {panel === 'history' && <div class="modal">
      <button class="ib" onClick={() => setPanel('')}>{icons.close}</button><h2>{t('history')}</h2>
      <div class="tabs"><button class={tab === 'list' ? 'on' : ''} onClick={() => setTab('list')}>{t('historyList')}</button><button class={tab === 'heat' ? 'on' : ''} onClick={() => setTab('heat')}>{t('heatmap')}</button></div>
      {tab === 'list' ? <>
        {!saved.length && <p class="empty">{t('historyEmpty')}</p>}
        {saved.map((s, i) => <div class="hrow" style={`animation-delay:${Math.min(i, 8) * 35}ms`}>
          <button class="hmain" onClick={() => { setRoutes([s.route]); setSel(0); setSport(s.sport); setPanel(''); setLevel(0); }}>
            <b>{s.name}</b><small>{new Date(s.savedAt).toLocaleDateString(st.lang)} · {(s.route.distance / 1000).toFixed(1)} km</small>
          </button>
          <button class="ib" aria-label="delete" onClick={async () => { await deleteRoute(s.id); setSaved(await listRoutes()); }}>{icons.trash}</button>
        </div>)}
      </> : saved.length ? <>
        <p class="empty">{t('heatHint')}</p>
        <HeatMap key={st.map} routes={saved.map((s) => s.route)} accent={st.accent} style={st.map} />
      </> : <p class="empty">{t('heatEmpty')}</p>}
    </div>}
    {panel === 'settings' && <SettingsPanel st={st} setSt={setSt} t={t_} close={() => setPanel('')} />}
  </>);
}

function SettingsPanel({ st, setSt, t, close }: { st: Settings; setSt: (s: Settings) => void; t: (k: Key) => string; close: () => void }) {
  const [msg, setMsg] = useState(''); const [ivBusy, setIvBusy] = useState(false);
  return <div class="modal">
    <button class="ib" onClick={close}>{icons.close}</button><h2>{t('settings')}</h2>
    <p>{t('language')}</p>
    <Select value={st.lang} options={[{ v: 'nl', l: 'Nederlands' }, { v: 'en', l: 'English' }]} onChange={(v) => setSt({ ...st, lang: v as 'nl' | 'en' })} />
    <p>{t('mapStyle')}</p>
    <div class="tabs"><button class={st.map === 'dark' ? 'on' : ''} onClick={() => setSt({ ...st, map: 'dark' })}>{t('dark')}</button><button class={st.map === 'light' ? 'on' : ''} onClick={() => setSt({ ...st, map: 'light' })}>{t('light')}</button></div>
    <p>{t('color')}</p>
    <div class="row">{ACCENTS.map((c) => <button class={'sw' + (c === st.accent ? ' on' : '')} style={`background:${c}`} onClick={() => setSt({ ...st, accent: c })} />)}</div>
    <p>{t('pace')}</p>
    {SPORTS.map((s) => <div class="row"><label style="display:flex;gap:8px;align-items:center">{icons[s]} {t(s)}</label><input type="number" step="0.1" style="width:90px" value={st.speed[s]} onInput={(e) => setSt({ ...st, speed: { ...st.speed, [s]: +(e.target as HTMLInputElement).value || st.speed[s] } })} /></div>)}
    <div class="iv">
      <h3>{t('ivTitle')}</h3>
      <p class="step">{t('ivStep1')}</p>
      <a class="linkbtn" href="https://intervals.icu/settings" target="_blank" rel="noopener">{t('ivOpen')} ↗</a>
      <p class="step">{t('ivStep2')}</p>
      <input type="text" placeholder={`${t('athleteId')} (optioneel)`} value={st.intervalsId} autocapitalize="off" autocorrect="off" onInput={(e) => setSt({ ...st, intervalsId: (e.target as HTMLInputElement).value })} />
      <input type="password" placeholder={t('apiKey')} value={st.intervalsKey} onInput={(e) => setSt({ ...st, intervalsKey: (e.target as HTMLInputElement).value })} />
      <button class="go alt ivgo" disabled={ivBusy} onClick={async () => {
        if (!st.intervalsKey.trim()) return setMsg(t('ivNokey'));
        setIvBusy(true); setMsg('');
        try {
          const sp = await fetchIntervalsSpeeds2(st.intervalsId, st.intervalsKey);
          const keys = (Object.keys(sp) as Sport[]);
          if (!keys.length) setMsg(t('ivNone'));
          else {
            setSt({ ...st, speed: { ...st.speed, ...Object.fromEntries(keys.map((k) => [k, sp[k]!.kmh])) } });
            setMsg(`✓ ${t('ivDone')}: ` + keys.map((k) => `${t(k)} ${sp[k]!.kmh} km/u${sp[k]!.n ? ` (${t('ivFrom')} ${sp[k]!.n} ${t('ivActs')})` : ''}`).join(' · '));
          }
        } catch (e) {
          const m = (e as Error).message; setMsg(({ auth: t('ivAuth'), notfound: t('ivNotfound'), server: t('ivServer') } as Record<string, string>)[m] ?? (['offline', 'network', 'timeout'].includes(m) ? t(m as Key) : t('ivServer')));
        } finally { setIvBusy(false); }
      }}>{ivBusy ? <span class="spin" /> : t('ivBtn')}</button>
      {msg && <p class={'ivmsg' + (msg.startsWith('✓') ? ' ok' : '')} key={msg}>{msg}</p>}
    </div>
    <p style="color:var(--dim);font-size:12px;margin-top:28px">Build {__BUILD__}<br />Kaart © OpenStreetMap-bijdragers © CARTO · Routes: Valhalla · Zoeken: Photon/Nominatim</p>
  </div>;
}

function Select({ value, options, onChange }: { value: string; options: { v: string; l: string }[]; onChange: (v: string) => void }) {
  const [o, setO] = useState(false);
  const cur = options.find((x) => x.v === value) ?? options[0];
  return <div class={'sel' + (o ? ' open' : '')}>
    <button class="sel-btn" onClick={() => setO(!o)} aria-expanded={o}><span>{cur.l}</span><i>{icons.down}</i></button>
    {o && <div class="sel-list">{options.map((x, i) => <button class={x.v === value ? 'on' : ''} style={`animation-delay:${i * 35}ms`} onClick={() => { onChange(x.v); setO(false); }}>{x.l}{x.v === value && <b>✓</b>}</button>)}</div>}
  </div>;
}

/** Elevation profile of the selected route; drag a finger over it to see the spot on the map. */
function Elevation({ route, busy, t, onCursor }: { route: Route; busy: boolean; t: (k: Key) => string; onCursor: (c: LL | null) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = route.coords, has = pts.length > 1 && pts[0][2] != null;
  if (!has) return busy ? <div class="elev"><i class="sh wide" /></div> : null;
  const ele = pts.map((c) => c[2] as number);
  const dist = [0]; for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + haversine(pts[i - 1] as number[], pts[i] as number[]));
  const total = dist[dist.length - 1] || 1;
  const lo = Math.min(...ele), hi = Math.max(...ele), span = Math.max(10, hi - lo);
  let up = 0, down = 0; for (let i = 1; i < ele.length; i++) { const d = ele[i] - ele[i - 1]; if (Math.abs(d) < 0.3) continue; if (d > 0) up += d; else down -= d; }
  const W = 300, H = 56;
  const x = (i: number) => (dist[i] / total) * W, y = (e: number) => H - 4 - ((e - lo) / span) * (H - 12);
  const step = Math.max(1, Math.floor(pts.length / 120));
  const line = ele.map((e, i) => (i % step === 0 || i === ele.length - 1 ? `${x(i).toFixed(1)},${y(e).toFixed(1)}` : '')).filter(Boolean);
  const move = (ev: PointerEvent) => {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * total;
    let i = dist.findIndex((d) => d >= f); if (i < 0) i = pts.length - 1;
    setHover(i); onCursor([pts[i][0], pts[i][1]]);
  };
  const end = () => { setHover(null); onCursor(null); };
  return <div class="elev">
    <div class="elev-h"><span>{t('elevation')}</span><span>↑ {Math.round(up)} m · ↓ {Math.round(down)} m</span></div>
    <div class="elev-c" onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); move(e as any); }} onPointerMove={(e) => hover != null && move(e as any)} onPointerUp={end} onPointerCancel={end}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <defs><linearGradient id="eg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".45" /><stop offset="1" stop-color="var(--accent)" stop-opacity="0" /></linearGradient></defs>
        <polygon points={`0,${H} ${line.join(' ')} ${W},${H}`} fill="url(#eg)" />
        <polyline points={line.join(' ')} fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="#fff" stroke-opacity=".7" stroke-width="1" vector-effect="non-scaling-stroke" />}
      </svg>
      {hover != null && <div class="elev-tip" style={`left:${Math.min(88, Math.max(12, (dist[hover] / total) * 100))}%`}>{(dist[hover] / 1000).toFixed(1)} km · {Math.round(ele[hover])} m</div>}
    </div>
    <div class="elev-f"><span>{Math.round(lo)} m</span><span>{Math.round(hi)} m</span></div>
    {route.scores.paved + route.scores.quiet > 0 && <div class="scores"><span>{t('pavedPct')} {Math.round(route.scores.paved * 100)}%</span><span>{t('quiet')} {Math.round(route.scores.quiet * 100)}%</span><span>{t('green')} {Math.round(route.scores.green * 100)}%</span><span>{t('turns')} {route.scores.turnsPerKm.toFixed(1)}</span></div>}
  </div>;
}
