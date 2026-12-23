import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, fetchDetails, fetchRoutes, geocode, reverseName, type Hit } from './lib/api';
import { haversine } from './lib/geo';
import { downloadGpx } from './lib/gpx';
import { tr, type Key } from './lib/i18n';
import { fmtDuration, kmFor, minutesFor, num, parseNum } from './lib/pace';
import { type SavedRoute, loadLast, loadPos, loadPrefs, loadSettings, saveLast, savePos, savePrefs, saveRoute, saveSettings, type Settings } from './lib/storage';
import type { Mode, Route, Sport, Surface } from './lib/types';
import { MapView } from './map/MapView';
import { Credit, Ic, Toggle } from './ui/controls';
import { Elevation } from './ui/Elevation';
import { HistoryPage } from './ui/History';
import { icons } from './ui/icons';
import { SettingsPage, SPORTS } from './ui/Settings';
import { Fold } from './ui/Sheet';

type LL = [number, number];
type Which = 'start' | 'end';
/** What the routes on screen were made with, so later changes in the panel do not alter their data. */
interface Made { sport: Sport; mode: Mode; key: string; manual?: LL; end?: LL; fromHistory?: boolean }

const getPos = (): Promise<LL | undefined> => new Promise((res) => {
  if (!navigator.geolocation) return res(undefined);
  navigator.geolocation.getCurrentPosition((p) => res([p.coords.longitude, p.coords.latitude]), () => res(undefined), { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 });
});
const shortName = (h: Hit) => h.name.split(',').slice(0, 2).join(',');
const ERRORS = ['timeout', 'offline', 'network', 'noroad', 'none', 'far'];

export function App() {
  const [st, setSt] = useState<Settings>(loadSettings);
  const t = (k: Key) => tr(st.lang, k);
  const p0 = useRef(loadPrefs()).current, last = useRef(loadLast()).current; // choices and routes are remembered
  const [sport, setSport] = useState<Sport>(p0.sport);
  const [mode, setMode] = useState<Mode>(p0.mode);
  const [byTime, setByTime] = useState(p0.byTime);
  const [amountText, setAmountText] = useState(p0.amountText);
  const [avoidBusy, setAvoidBusy] = useState(p0.avoidBusy);
  const [paved, setPaved] = useState(p0.paved);
  const [unpaved, setUnpaved] = useState(p0.unpaved);

  const [gps, setGps] = useState<LL>();
  const gpsAt = useRef(0);
  const [locating, setLocating] = useState(true);
  const [placeName, setPlaceName] = useState('');
  const [manualStart, setManualStart] = useState<LL>(); // only set by searching, never by tapping the map
  const [end, setEnd] = useState<LL>();
  const [qs, setQs] = useState(''), [qe, setQe] = useState('');
  const [active, setActive] = useState<Which | null>(null);
  const [hits, setHits] = useState<Hit[]>([]);
  const [search, setSearch] = useState<'' | 'busy' | 'none' | 'down'>('');

  const [routes, setRoutes] = useState<Route[]>(last?.routes ?? []);
  const [sel, setSel] = useState(last?.sel ?? 0);
  const [made, setMade] = useState<Made | null>(last ? { sport: last.sport, mode: last.mode, key: '' } : null);
  const [view, setView] = useState(0); // goes up with every new result, also when the same route is opened again
  const showing = useRef(false); showing.current = routes.length > 0;
  const round = useRef(0), seen = useRef<string[]>([]), job = useRef(0);
  const [busy, setBusy] = useState(false);
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [err, setErr] = useState('');
  const [hint, setHint] = useState('');

  const [open, setOpen] = useState(true);
  const [panel, setPanel] = useState<'' | 'settings' | 'history'>('');
  const [fly, setFly] = useState<{ to: LL } | null>(null);
  const [cursor, setCursor] = useState<LL | null>(null);
  const [size, setSize] = useState({ sheet: 320, top: 60 });
  const [kb, setKb] = useState(0);
  const sheet = useRef<HTMLDivElement>(null), top = useRef<HTMLDivElement>(null);

  const start = manualStart ?? gps, current = routes[sel] as Route | undefined;
  const surface: Surface = paved && unpaved ? 'mixed' : paved ? 'paved' : unpaved ? 'unpaved' : 'any';
  const speed = st.speed[sport], amount = parseNum(amountText), km = byTime ? kmFor(amount, speed) : amount;
  const key = JSON.stringify([sport, mode, mode === 'loop' ? km : 0, avoidBusy, surface, manualStart, mode === 'ab' ? end : 0]);
  const changed = !!made?.key && made.key !== key;

  useEffect(() => { const d = document.documentElement; d.style.setProperty('--accent', st.accent); d.dataset.map = st.map; d.lang = st.lang; saveSettings(st); }, [st]);
  useEffect(() => { savePrefs({ sport, mode, byTime, amountText, avoidBusy, paved, unpaved }); }, [sport, mode, byTime, amountText, avoidBusy, paved, unpaved]);
  useEffect(() => { if (routes.length && made) saveLast({ routes, sel, sport: made.sport, mode: made.mode }); }, [routes, sel]);
  useEffect(() => { locate(false); }, []);
  useEffect(() => { // lift the panel above the on-screen keyboard so what you type stays visible
    const vv = window.visualViewport; if (!vv) return;
    const f = () => { const d = Math.round(window.innerHeight - vv.height - vv.offsetTop); setKb(d > 120 ? d : 0); }; // browser toolbars are smaller than a keyboard
    vv.addEventListener('resize', f); vv.addEventListener('scroll', f); f();
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); };
  }, []);
  useEffect(() => { // how much of the map is covered; measured once a movement has ended
    let h = 0;
    const ro = new ResizeObserver(() => { clearTimeout(h); h = window.setTimeout(() => setSize({ sheet: window.innerHeight - sheet.current!.getBoundingClientRect().top, top: top.current!.getBoundingClientRect().bottom }), 120); });
    ro.observe(sheet.current!); ro.observe(top.current!); ro.observe(document.body);
    return () => { clearTimeout(h); ro.disconnect(); };
  }, []);
  // suggestions while typing
  useEffect(() => {
    const text = (active === 'start' ? qs : active === 'end' ? qe : '').trim(), chosen = active === 'start' ? manualStart : end;
    setHits([]); setSearch('');
    if (text.length < 3 || chosen) return;
    const ctl = new AbortController();
    const h = setTimeout(() => find(text, false, ctl.signal), 350);
    return () => { clearTimeout(h); ctl.abort(); };
  }, [qs, qe, active]);
  // a readable name for where you are, instead of the words "My location"
  const named = useRef<LL | null>(null);
  useEffect(() => {
    if (!gps || (named.current && haversine(named.current, gps) < 150)) return;
    named.current = gps; reverseName(gps, st.lang).then((n) => n && setPlaceName(n));
  }, [gps]);
  useEffect(() => { // a tap outside the search box closes the suggestions
    const f = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest?.('.search')) setActive(null); };
    document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f);
  }, []);

  const hintTimer = useRef(0);
  const say = (s: string) => { setHint(s); clearTimeout(hintTimer.current); hintTimer.current = window.setTimeout(() => setHint(''), 1600); };

  async function position(): Promise<LL | undefined> {
    const p = await getPos();
    if (p) { setGps(p); gpsAt.current = Date.now(); savePos(p); }
    return p;
  }
  async function locate(byUser = true) {
    if (byUser) { setManualStart(undefined); setQs(''); setErr(''); }
    setLocating(true);
    const p = await position();
    setLocating(false);
    if (p) { if (byUser || !showing.current) setFly({ to: p }); } else if (byUser || !showing.current) setErr(t('e_noLocation'));
  }

  const searchId = useRef(0);
  async function find(text: string, final: boolean, signal?: AbortSignal) {
    const id = ++searchId.current; setSearch('busy');
    try {
      const r = await geocode(text, start ?? loadPos(), final, signal);
      if (signal?.aborted || id !== searchId.current) return;
      setHits(r.hits); setSearch(r.hits.length ? '' : r.down ? 'down' : 'none');
    } catch { if (!signal?.aborted && id === searchId.current) { setHits([]); setSearch('down'); } }
  }
  function choose(which: Which, h: Hit) {
    const c: LL = [h.lon, h.lat];
    if (which === 'end') { setEnd(c); setQe(shortName(h)); } else { setManualStart(c); setQs(shortName(h)); }
    return c;
  }
  /** A typed address that was not picked from the list: look it up instead of silently ignoring it. */
  async function resolve(which: Which, text: string, point?: LL): Promise<LL | undefined> {
    if (point || !text.trim()) return point;
    const r = await geocode(text.trim(), start ?? loadPos(), true);
    if (r.hits[0]) return choose(which, r.hits[0]);
    if (r.down) throw new ApiError('server');
    throw new ApiError(`address:${text.trim()}`);
  }

  /** Elevation arrives a moment after the routes themselves. */
  function loadDetails(r: Route[], id: number, done?: (r: Route[]) => void) {
    setDetailsBusy(true);
    fetchDetails(r).then((d) => {
      if (job.current !== id || !d.some((x) => x?.ele)) return;
      const full = r.map((x, i): Route => (d[i]?.ele ? { ...x, ascent: d[i].ascent, coords: x.coords.map((c, k) => [c[0], c[1], d[i].ele![k]]) } : x));
      setRoutes(full); done?.(full);
    }).catch(() => {}).finally(() => { if (job.current === id) setDetailsBusy(false); });
  }

  async function run(more = false) {
    if (busy) return;
    setErr(''); setActive(null); (document.activeElement as HTMLElement | null)?.blur?.();
    if (mode === 'loop' && km < 0.5) return setErr(t('e_amount'));
    if (mode === 'loop' && km > 150) return setErr(t('e_max'));
    if (mode === 'ab' && !end && !qe.trim()) return setErr(t('e_end'));
    const id = ++job.current;
    setBusy(true); setDetailsBusy(false);
    try {
      const typed = await resolve('start', qs, manualStart), to = mode === 'ab' ? await resolve('end', qe, end) : undefined;
      const from = typed ?? (gps && Date.now() - gpsAt.current < 60000 ? gps : (await position()) ?? gps);
      if (!from) { setErr(t('e_noLocation')); return; }
      const same = more && made?.key === key;
      const ask = { sport, mode, start: from, end: to, distanceKm: km, avoidBusy, surface };
      if (!same) seen.current = [];
      const n = same ? round.current + 1 : more && !made?.key ? 1 : 0;
      let r: Route[];
      try { r = await fetchRoutes({ ...ask, round: n, exclude: seen.current }); }
      catch (e) { // everything has been shown: start over, but skip what is on screen now
        if ((e as ApiError).code !== 'none' || !seen.current.length) throw e;
        seen.current = routes.map((x) => x.id);
        r = await fetchRoutes({ ...ask, round: n + 1, exclude: seen.current });
      }
      if (job.current !== id) return; // a saved route was opened in the meantime
      round.current = n; seen.current = [...seen.current, ...r.map((x) => x.id)];
      setRoutes(r); setSel(0); setView((v) => v + 1); setCursor(null);
      setMade({ sport, mode, end: to, manual: typed, key: JSON.stringify([sport, mode, mode === 'loop' ? km : 0, avoidBusy, surface, typed, mode === 'ab' ? to : 0]) });
      if (window.innerHeight < 720) setOpen(false); // small phone: make room for the route, one swipe brings the choices back
      loadDetails(r, id);
    } catch (e) {
      if (job.current !== id) return;
      const code = (e as ApiError).code ?? 'server';
      setErr(code.startsWith('address:') ? `${t('e_address')} ${code.slice(8)}` : t(`e_${ERRORS.includes(code) ? code : 'server'}` as Key));
    } finally { if (job.current === id) setBusy(false); }
  }

  /** Show a route from the history. */
  function openSaved(s: SavedRoute) {
    const id = ++job.current; // stops a search that is still running
    setBusy(false); setErr(''); setCursor(null); setActive(null); setOpen(false);
    setRoutes([s.route]); setSel(0); setView((v) => v + 1);
    setMade({ sport: s.sport, mode: 'loop', key: '', manual: manualStart, end, fromHistory: true });
    if (s.route.coords[0][2] == null) loadDetails([s.route], id, (r) => { saveRoute({ ...s, route: r[0] }).catch(() => {}); }); else setDetailsBusy(false);
  }

  function send() {
    if (!current || !made) return;
    const name = `${t(made.sport)} ${num(current.distance / 1000, st.lang)} km`;
    downloadGpx(current, name);
    // One entry per route per day, also when you tap the watch twice.
    saveRoute({ id: `${current.id}-${new Date().toLocaleDateString('sv')}`, name, sport: made.sport, savedAt: Date.now(), route: current }).then(() => say(t('sent'))).catch(() => {});
  }

  // Switching km <-> min and back returns exactly what you typed.
  const back = useRef({ from: '', to: '', speed: 0 });
  function unit(time: boolean) {
    if (time === byTime) return;
    const b = back.current, v = time ? Math.round(minutesFor(amount, speed)) : Math.round(km * 10) / 10;
    const text = b.to === amountText && b.speed === speed ? b.from : amount ? (time ? String(v) : num(v, st.lang).replace(/[.,]0$/, '')) : '';
    back.current = { from: amountText, to: text, speed };
    setByTime(time); setAmountText(text);
  }

  const field = (which: Which) => {
    const s = which === 'start', value = s ? qs : qe, set = s ? setQs : setQe, drop = s ? setManualStart : setEnd;
    const ph = s ? (gps ? placeName || t('myLocation') : locating ? t('locating') : t('startPh')) : t('destination');
    return <div class="field">
      <span class={'dot ' + (s ? 'a' : 'b')} />
      <input type="text" value={value} placeholder={ph} aria-label={t(s ? 'startPh' : 'destination')} enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck={false}
        onFocus={() => setActive(which)}
        onKeyDown={(e) => { if (e.key === 'Enter' && value.trim().length >= 2) { find(value.trim(), true); (e.target as HTMLInputElement).blur(); } }}
        onInput={(e) => { setActive(which); setErr(''); drop(undefined); set((e.target as HTMLInputElement).value); }} />
      {(active === which && search === 'busy') || (s && locating && !value) ? <span class="spin" /> : value && <button class="x" aria-label={t('clear')} onClick={() => { drop(undefined); set(''); }}>{icons.close}</button>}
    </div>;
  };

  // Markers belong to the routes on screen, unless you have chosen another place since.
  const pristine = !!current && !!made && made.manual === manualStart && made.end === end;
  const marks = useMemo(() => {
    if (!pristine) return { a: start, b: mode === 'ab' ? end : undefined };
    const a = current!.coords[0], b = current!.coords[current!.coords.length - 1];
    return { a: [a[0], a[1]] as LL, b: haversine(a as number[], b as number[]) > 60 ? ([b[0], b[1]] as LL) : undefined };
  }, [pristine, current, start, end, mode]);
  const pad = { top: size.top + 24, bottom: size.sheet + 24, left: 32, right: 64 };

  return (<>
    <MapView key={st.map} mapStyle={st.map} center={useRef(loadPos()).current ?? start} cursor={cursor} routes={routes} view={view} selected={sel} accent={st.accent} start={marks.a} end={marks.b}
      fly={fly} pad={pad} onSelect={setSel} onFail={() => setErr(t('mapFail'))} />
    <div class="scrim" />

    <div class="top">
      <div class="glass search" ref={top}>
        {field('start')}
        {mode === 'ab' && field('end')}
        {active && (hits.length > 0 || search === 'none' || search === 'down') && <div class="hits">
          {hits.map((h, i) => <button key={h.name} style={`animation-delay:${i * 30}ms`} onClick={() => { setFly({ to: choose(active, h) }); setActive(null); setErr(''); }}>{icons.pin}<span><b>{h.name.split(',')[0]}</b><small>{h.name.split(',').slice(1).join(',').trim()}</small></span></button>)}
          {!hits.length && <div class="none"><p>{t(search === 'down' ? 'e_network' : 'noResults')}</p><button onClick={() => find((active === 'start' ? qs : qe).trim(), true)}>{t('searchMore')}</button></div>}
        </div>}
      </div>
      <div class="side">
        <Ic n="settings" cls="glass" tip={t('settings')} onClick={() => setPanel('settings')} />
        <Ic n="saved" cls="glass" tip={t('history')} onClick={() => setPanel('history')} />
        <Ic n="locate" cls="glass" tip={t('locate')} onTip={say} busy={locating} onClick={() => locate()} />
      </div>
    </div>

    {hint && <div class="hint" role="status" style={`bottom:${size.sheet + 14}px`}>{hint}</div>}

    <main class="glass sheet" ref={sheet} style={kb ? `bottom:${kb + 8}px` : ''}>
      <Credit />
      <Fold instant={!!panel} open={open} setOpen={setOpen} label={t(open ? 'collapse' : 'expand')}>
        <div class="seg">{SPORTS.map((s) => <Ic key={s} n={s} on={sport === s} tip={t(s)} onTip={say} onClick={() => setSport(s)} />)}</div>
        <div class="row2">
          <div class="seg">
            <Ic n="loop" on={mode === 'loop'} tip={t('loop')} onTip={say} onClick={() => { setMode('loop'); setErr(''); }} />
            <Ic n="ab" on={mode === 'ab'} tip={t('ab')} onTip={say} onClick={() => { setMode('ab'); setErr(''); }} />
          </div>
          {mode === 'loop' ? <div class="amount">
            <input type="text" inputMode="decimal" enterkeyhint="go" placeholder="0" maxLength={5} value={amountText} aria-label={t(byTime ? 'time' : 'distance')}
              onInput={(e) => { const el = e.target as HTMLInputElement, v = el.value.replace(/[^\d.,]/g, '').replace(/([.,].*)[.,]/g, '$1'); el.value = v; setAmountText(v); setErr(''); }}
              onFocus={(e) => (e.target as HTMLInputElement).select()} onKeyDown={(e) => e.key === 'Enter' && run()} />
            {amount > 0 && <span class="est">≈ {byTime ? `${num(km, st.lang)} km` : fmtDuration(minutesFor(amount, speed), st.lang)}</span>}
            <div class="unit"><button class={byTime ? '' : 'on'} aria-pressed={!byTime} onClick={() => unit(false)}>km</button><button class={byTime ? 'on' : ''} aria-pressed={byTime} onClick={() => unit(true)}>min</button></div>
          </div> : <div class="amount to">{qe ? `→ ${qe}` : t('e_end')}</div>}
        </div>
        <div class="toggles">
          <Toggle on={avoidBusy} text={t('quietShort')} tip={t('avoidBusy')} onClick={() => { setAvoidBusy(!avoidBusy); say(`${t('avoidBusy')}: ${t(avoidBusy ? 'off' : 'on')}`); }} />
          <Toggle on={paved} text={t('paved')} tip={t('pavedTip')} onClick={() => { setPaved(!paved); say(`${t('pavedTip')}: ${t(paved ? 'off' : 'on')}`); }} />
          <Toggle on={unpaved} text={t('unpaved')} tip={t('unpavedTip')} onClick={() => { setUnpaved(!unpaved); say(`${t('unpavedTip')}: ${t(unpaved ? 'off' : 'on')}`); }} />
        </div>
        {current && <Elevation route={current} busy={detailsBusy} lang={st.lang} t={t} onCursor={setCursor} />}
      </Fold>

      {err ? <div class="err" role="alert" key={err}>{err}</div> : changed && !busy && <div class="stale" key="stale">{t('filtersChanged')}</div>}

      {busy && !routes.length && <div class="mini">{[0, 1, 2].map((i) => <div key={i} class="rc skel" style={`animation-delay:${i * 120}ms`}><span>&nbsp;</span><small>&nbsp;</small></div>)}</div>}
      {routes.length > 0 && made && <div class={'mini' + (busy ? ' busy' : '')}>{routes.map((r, i) => <button key={r.id} class={'rc' + (i === sel ? ' on' : '')} aria-pressed={i === sel} onClick={() => setSel(i)}>
        <span>{routes.length > 1 && r.label} <b>{num(r.distance / 1000, st.lang)}</b> km</span>
        <small>{fmtDuration(minutesFor(r.distance / 1000, st.speed[made.sport]), st.lang)}{r.coords[0][2] != null ? ` · ↑${Math.round(r.ascent)} m` : detailsBusy ? <> · <i class="sh" /></> : ''}</small></button>)}</div>}

      <div class="actions">
        {routes.length > 0 && !made?.fromHistory ? <Ic n="refresh" cls="alt" tip={t('more')} onClick={() => run(true)} /> : <span />}
        <button class="go" disabled={busy} aria-label={t(busy ? 'loading' : 'generateLabel')} onClick={() => run()}>{busy ? <svg class="loader" viewBox="0 0 48 16" aria-hidden="true"><path d="M2 12 C10 12 10 4 18 4 S28 12 34 8 S42 4 46 4" /></svg> : t('generate')}</button>
        {routes.length > 0 ? <Ic n="garmin" cls="alt end" tip={t('garmin')} onClick={send} /> : <span />}
      </div>
    </main>

    {panel === 'history' && <HistoryPage st={st} t={t} close={() => setPanel('')} onOpen={openSaved} />}
    {panel === 'settings' && <SettingsPage st={st} setSt={setSt} t={t} close={() => setPanel('')} />}
  </>);
}
