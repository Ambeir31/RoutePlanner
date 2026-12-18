import { useEffect, useState } from 'preact/hooks';
import { MapView } from './map/MapView';
import { fetchIntervalsSpeeds, fetchRoutes, geocode } from './lib/api';
import { shareGpx } from './lib/gpx';
import { tr, type Key } from './lib/i18n';
import { fmtDuration, kmFor, minutesFor } from './lib/pace';
import { ACCENTS, deleteRoute, listRoutes, loadSettings, saveRoute, saveSettings, type SavedRoute, type Settings } from './lib/storage';
import type { Mode, Route, Sport, Surface } from './lib/types';
import { icons } from './ui/icons';

const SPORTS: Sport[] = ['run', 'walk', 'road', 'gravel'];
type LL = [number, number];

export function App() {
  const [st, setSt] = useState<Settings>(loadSettings);
  const t = (k: Key) => tr(st.lang, k);
  const [sport, setSport] = useState<Sport>('run');
  const [mode, setMode] = useState<Mode>('loop');
  const [byTime, setByTime] = useState(false);
  const [amountText, setAmountText] = useState('5'); // km or minutes, typed by the user
  const [avoidBusy, setAvoidBusy] = useState(true);
  const [paved, setPaved] = useState(false);
  const [unpaved, setUnpaved] = useState(false);
  const [hint, setHint] = useState('');
  const [start, setStart] = useState<LL>();
  const [end, setEnd] = useState<LL>();
  const [routes, setRoutes] = useState<Route[]>([]);
  const [sel, setSel] = useState(0);
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ name: string; lon: number; lat: number }[]>([]);
  const [fly, setFly] = useState<LL | null>(null);
  const [panel, setPanel] = useState<'' | 'settings' | 'history'>('');
  const [saved, setSaved] = useState<SavedRoute[]>([]);

  useEffect(() => { document.documentElement.style.setProperty('--accent', st.accent); saveSettings(st); document.documentElement.lang = st.lang; }, [st]);
  useEffect(() => { locate(); }, []);
  useEffect(() => {
    if (q.length < 3) return setHits([]);
    const h = setTimeout(() => geocode(q).then(setHits).catch(() => setHits([])), 350);
    return () => clearTimeout(h);
  }, [q]);

  const amount = Math.max(0, parseFloat(amountText.replace(',', '.')) || 0);
  const surface: Surface = paved && unpaved ? 'mixed' : paved ? 'paved' : unpaved ? 'unpaved' : 'any';
  const speed = st.speed[sport];
  const km = byTime ? kmFor(amount, speed) : amount;
  const say = (txt: string) => { setHint(txt); window.clearTimeout((say as any).t); (say as any).t = window.setTimeout(() => setHint(''), 1600); };
  function locate() {
    navigator.geolocation?.getCurrentPosition((p) => { const c: LL = [p.coords.longitude, p.coords.latitude]; setStart(c); setFly(c); }, () => {}, { enableHighAccuracy: true });
  }
  async function run(opts: { more?: boolean; surprise?: boolean } = {}) {
    if (mode === 'loop' && km < 0.5) return setErr(t('enterDistance'));
    if (!start || (mode === 'ab' && !end)) return setErr(mode === 'ab' && start ? t('endHint') : t('tapStart'));
    setBusy(true); setErr('');
    const nextRound = opts.more ? round + 1 : 0;
    const exclude = opts.more ? seen : [];
    try {
      const distanceKm = opts.surprise ? km * (0.8 + Math.random() * 0.4) : km;
      const r = await fetchRoutes({ sport, mode, start, end, distanceKm, avoidBusy, surface, round: opts.surprise ? Math.floor(Math.random() * 1000) : nextRound, exclude, surprise: opts.surprise });
      if (!r.length) setErr(t('error'));
      setRoutes(r); setSel(0); setRound(nextRound); setSeen(exclude.concat(r.map((x) => x.id)));
    } catch (e) { setErr(`${t('error')}: ${(e as Error).message}`); } finally { setBusy(false); }
  }
  const current = routes[sel];
  const name = () => `${t(sport)} ${(current.distance / 1000).toFixed(1)} km`;
  async function save() {
    if (!current) return;
    await saveRoute({ id: current.id, name: name(), sport, savedAt: Date.now(), route: current });
  }
  async function openHistory() { setSaved(await listRoutes()); setPanel('history'); }
  const label = byTime ? `≈ ${km.toFixed(1)} km` : `≈ ${fmtDuration(minutesFor(amount, speed))}`;
  const Ic = ({ n, on, tip, onClick, cls = '' }: { n: keyof typeof icons; on?: boolean; tip: string; onClick: () => void; cls?: string }) =>
    <button class={`ib ${cls}${on ? ' on' : ''}`} aria-label={tip} onClick={() => { say(tip); onClick(); }}>{icons[n]}</button>;
  const Toggle = ({ on, text, onClick }: { on: boolean; text: string; onClick: () => void }) =>
    <button class="tg" role="switch" aria-checked={on} onClick={onClick}><span>{text}</span><i class={on ? 'on' : ''} /></button>;

  return (<>
    <MapView routes={routes} selected={sel} accent={st.accent} start={start} end={mode === 'ab' ? end : undefined} flyTo={fly}
      onTap={(c) => setStart(c)} onLongPress={(c) => { if (mode === 'ab') setEnd(c); }} />
    <div class="top">
      <input class="pill search" placeholder={t('search')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <Ic n="locate" cls="pill icon" tip={t('locate')} onClick={locate} />
      <Ic n="saved" cls="pill icon" tip={t('history')} onClick={openHistory} />
      <Ic n="settings" cls="pill icon" tip={t('settings')} onClick={() => setPanel('settings')} />
    </div>
    {hint && <div class="hint">{hint}</div>}
    {hits.length > 0 && <div class="hits">{hits.map((h) => <button onClick={() => { const c: LL = [h.lon, h.lat]; setStart(c); setFly(c); setHits([]); setQ(''); }}>{h.name}</button>)}</div>}
    <div class="sheet">
      <div class="grip" />
      <div class="seg">{SPORTS.map((s) => <Ic n={s} on={sport === s} tip={t(s)} onClick={() => setSport(s)} />)}</div>
      <div class="row2">
        <div class="seg">
          <Ic n="loop" on={mode === 'loop'} tip={t('loop')} onClick={() => setMode('loop')} />
          <Ic n="ab" on={mode === 'ab'} tip={t('ab')} onClick={() => setMode('ab')} />
        </div>
        {mode === 'loop' && <div class="amount">
          <input type="text" inputMode="decimal" value={amountText} aria-label={t(byTime ? 'time' : 'distance')}
            onInput={(e) => setAmountText((e.target as HTMLInputElement).value)} onFocus={(e) => (e.target as HTMLInputElement).select()} />
          <div class="unit">
            <button class={!byTime ? 'on' : ''} onClick={() => { if (byTime) { setByTime(false); setAmountText(String(Math.round(km * 10) / 10)); } }}>km</button>
            <button class={byTime ? 'on' : ''} onClick={() => { if (!byTime) { setByTime(true); setAmountText(String(Math.round(minutesFor(amount, speed)))); } }}>min</button>
          </div>
        </div>}
      </div>
      {mode === 'loop' && <div class="chips">{[5, 10, 15, 21].map((n) => <button class={!byTime && amount === n ? 'on' : ''} onClick={() => { setByTime(false); setAmountText(String(n)); }}>{n}</button>)}<span class="est">{label}</span></div>}
      {mode === 'ab' && <div class="est">{end ? '✓' : t('endHint')}</div>}
      <div class="toggles">
        <Toggle on={avoidBusy} text={t('avoidBusy')} onClick={() => setAvoidBusy(!avoidBusy)} />
        <Toggle on={paved} text={t('paved')} onClick={() => setPaved(!paved)} />
        <Toggle on={unpaved} text={t('unpaved')} onClick={() => setUnpaved(!unpaved)} />
      </div>
      {err && <div class="err">{err}</div>}
      {routes.length > 0 && <>
        <div class="cards">{routes.map((r, i) => (
          <button class={'card' + (i === sel ? ' on' : '')} onClick={() => setSel(i)}>
            <b>{(r.distance / 1000).toFixed(1)}<em>km</em></b>
            <small>{fmtDuration(minutesFor(r.distance / 1000, speed))} · ↑{Math.round(r.ascent)} m</small>
            <small>{t('pavedPct')} {Math.round(r.scores.paved * 100)}%</small>
            <small>{t('quiet')} {Math.round(r.scores.quiet * 100)}% · {t('green')} {Math.round(r.scores.green * 100)}%</small>
            <small>{t('turns')} {r.scores.turnsPerKm.toFixed(1)}</small>
          </button>))}</div>
        <div class="actions">
          <Ic n="refresh" cls="alt" tip={t('more')} onClick={() => run({ more: true })} />
          <Ic n="save" cls="alt" tip={t('save')} onClick={save} />
          <Ic n="garmin" cls="alt" tip={t('garmin')} onClick={() => shareGpx(current, name())} />
        </div>
      </>}
      <div class="actions" style="margin-top:8px">
        <button class="go" disabled={busy} onClick={() => run()}>{busy ? t('loading') : t('generate')}</button>
        <Ic n="surprise" cls="alt" tip={t('surprise')} onClick={() => !busy && run({ surprise: true })} />
      </div>
    </div>
    {panel === 'settings' && <SettingsPanel st={st} setSt={setSt} t={t} close={() => setPanel('')} />}
    {panel === 'history' && <div class="modal">
      <button class="ib" onClick={() => setPanel('')}>{icons.close}</button><h2>{t('history')}</h2>
      {!saved.length && <p>{t('empty')}</p>}
      {saved.map((s) => <div class="row"><button style="flex:1;text-align:left" onClick={() => { setRoutes([s.route]); setSel(0); setSport(s.sport); setPanel(''); }}>{s.name}<br /><small>{new Date(s.savedAt).toLocaleDateString()}</small></button>
        <button class="ib" onClick={async () => { await deleteRoute(s.id); setSaved(await listRoutes()); }}>{icons.trash}</button></div>)}
    </div>}
  </>);
}

declare const __BUILD__: string;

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
    <p style="color:var(--dim);font-size:12px;margin-top:28px">Build {__BUILD__}</p>
  </div>;
}
