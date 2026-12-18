import { useEffect, useMemo, useState } from 'preact/hooks';
import { MapView } from './map/MapView';
import { fetchIntervalsSpeeds, fetchRoutes, geocode } from './lib/api';
import { shareGpx } from './lib/gpx';
import { tr, type Key } from './lib/i18n';
import { fmtDuration, kmFor, minutesFor } from './lib/pace';
import { ACCENTS, deleteRoute, listRoutes, loadSettings, saveRoute, saveSettings, type SavedRoute, type Settings } from './lib/storage';
import type { Mode, Route, Sport, Surface } from './lib/types';

const SPORTS: [Sport, string][] = [['run', '🏃'], ['walk', '🥾'], ['road', '🚴'], ['gravel', '🚵']];
type LL = [number, number];

export function App() {
  const [st, setSt] = useState<Settings>(loadSettings);
  const t = (k: Key) => tr(st.lang, k);
  const [sport, setSport] = useState<Sport>('run');
  const [mode, setMode] = useState<Mode>('loop');
  const [byTime, setByTime] = useState(false);
  const [amount, setAmount] = useState(5);          // km or minutes
  const [avoidBusy, setAvoidBusy] = useState(true);
  const [surface, setSurface] = useState<Surface>('any');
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

  const speed = st.speed[sport];
  const km = byTime ? kmFor(amount, speed) : amount;
  function locate() {
    navigator.geolocation?.getCurrentPosition((p) => { const c: LL = [p.coords.longitude, p.coords.latitude]; setStart(c); setFly(c); }, () => {}, { enableHighAccuracy: true });
  }
  async function run(opts: { more?: boolean; surprise?: boolean } = {}) {
    if (!start || (mode === 'ab' && !end)) return setErr(mode === 'ab' && start ? t('endHint') : t('tapStart'));
    setBusy(true); setErr('');
    const nextRound = opts.more ? round + 1 : 0;
    const exclude = opts.more ? seen : [];
    try {
      const distanceKm = opts.surprise ? km * (0.8 + Math.random() * 0.4) : km;
      const r = await fetchRoutes({ sport, mode, start, end, distanceKm, avoidBusy, surface, round: opts.surprise ? Math.floor(Math.random() * 1000) : nextRound, exclude, surprise: opts.surprise });
      if (!r.length) setErr(t('error'));
      setRoutes(r); setSel(0); setRound(nextRound); setSeen(exclude.concat(r.map((x) => x.id)));
    } catch { setErr(t('error')); } finally { setBusy(false); }
  }
  const current = routes[sel];
  const name = () => `${t(sport)} ${(current.distance / 1000).toFixed(1)} km`;
  async function save() {
    if (!current) return;
    await saveRoute({ id: current.id, name: name(), sport, savedAt: Date.now(), route: current });
  }
  async function openHistory() { setSaved(await listRoutes()); setPanel('history'); }
  const label = useMemo(() => byTime ? `${Math.round(amount)} min ≈ ${km.toFixed(1)} km` : `${amount.toFixed(1)} km ≈ ${fmtDuration(minutesFor(amount, speed))}`, [byTime, amount, km, speed]);

  return (<>
    <MapView routes={routes} selected={sel} accent={st.accent} start={start} end={mode === 'ab' ? end : undefined} flyTo={fly}
      onTap={(c) => setStart(c)} onLongPress={(c) => { if (mode === 'ab') setEnd(c); }} />
    <div class="top">
      <input class="pill search" placeholder={t('search')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <button class="pill icon" aria-label={t('locate')} onClick={locate}>◎</button>
      <button class="pill icon" aria-label={t('history')} onClick={openHistory}>☰</button>
      <button class="pill icon" aria-label={t('settings')} onClick={() => setPanel('settings')}>⚙</button>
    </div>
    {hits.length > 0 && <div class="hits">{hits.map((h) => <button onClick={() => { const c: LL = [h.lon, h.lat]; setStart(c); setFly(c); setHits([]); setQ(''); }}>{h.name}</button>)}</div>}
    <div class="sheet">
      <div class="grip" />
      <div class="seg">{SPORTS.map(([s, i]) => <button class={sport === s ? 'on' : ''} onClick={() => setSport(s)}>{i} {t(s)}</button>)}</div>
      <div class="seg">
        <button class={mode === 'loop' ? 'on' : ''} onClick={() => setMode('loop')}>{t('loop')}</button>
        <button class={mode === 'ab' ? 'on' : ''} onClick={() => setMode('ab')}>{t('ab')}</button>
        <button class={!byTime ? 'on' : ''} onClick={() => { if (byTime) { setByTime(false); setAmount(Math.round(km)); } }}>km</button>
        <button class={byTime ? 'on' : ''} onClick={() => { if (!byTime) { setByTime(true); setAmount(Math.round(minutesFor(amount, speed))); } }}>min</button>
      </div>
      {mode === 'loop' && <>
        <div class="row"><label>{t(byTime ? 'time' : 'distance')}: <b>{label}</b></label></div>
        <input type="range" style="width:100%" min={byTime ? 10 : 1} max={byTime ? 240 : 60} step={byTime ? 5 : 0.5} value={amount} onInput={(e) => setAmount(+(e.target as HTMLInputElement).value)} />
        {!byTime && <div class="chips">{[5, 10, 15, 21].map((n) => <button class={amount === n ? 'on' : ''} onClick={() => setAmount(n)}>{n}</button>)}</div>}
      </>}
      {mode === 'ab' && <div class="row"><label>{end ? '🏁 ✓' : t('endHint')}</label></div>}
      <div class="chips">
        <button class={avoidBusy ? 'on' : ''} onClick={() => setAvoidBusy(!avoidBusy)}>{t('avoidBusy')}</button>
      </div>
      <div class="chips">
        {(['any', 'paved', 'mixed', 'unpaved'] as Surface[]).map((s) => <button class={surface === s ? 'on' : ''} onClick={() => setSurface(s)}>{t(s)}</button>)}
      </div>
      {err && <div class="err">{err}</div>}
      {routes.length > 0 && <>
        <div class="cards">{routes.map((r, i) => (
          <button class={'card' + (i === sel ? ' on' : '')} onClick={() => setSel(i)}>
            <b>{r.label} · {(r.distance / 1000).toFixed(1)} km</b>
            <small>{fmtDuration(minutesFor(r.distance / 1000, speed))} · ↑{Math.round(r.ascent)} m</small>
            <small>{t('pavedPct')} {Math.round(r.scores.paved * 100)}%</small>
            <small>{t('quiet')} {Math.round(r.scores.quiet * 100)}% · {t('green')} {Math.round(r.scores.green * 100)}%</small>
            <small>{t('turns')} {r.scores.turnsPerKm.toFixed(1)}</small>
          </button>))}</div>
        <div class="actions">
          <button class="go alt" onClick={() => run({ more: true })}>{t('more')}</button>
          <button class="go alt" onClick={save}>{t('save')}</button>
          <button class="go alt" onClick={() => shareGpx(current, name())}>{t('garmin')}</button>
        </div>
      </>}
      <div class="actions" style="margin-top:8px">
        <button class="go" disabled={busy} onClick={() => run()}>{busy ? t('loading') : t('generate')}</button>
        <button class="go alt" style="flex:0 0 36%" disabled={busy} onClick={() => run({ surprise: true })}>🎲 {t('surprise')}</button>
      </div>
    </div>
    {panel === 'settings' && <SettingsPanel st={st} setSt={setSt} t={t} close={() => setPanel('')} />}
    {panel === 'history' && <div class="modal">
      <button onClick={() => setPanel('')}>✕</button><h2>{t('history')}</h2>
      {!saved.length && <p>{t('empty')}</p>}
      {saved.map((s) => <div class="row"><button style="flex:1;text-align:left" onClick={() => { setRoutes([s.route]); setSel(0); setSport(s.sport); setPanel(''); }}>{s.name}<br /><small>{new Date(s.savedAt).toLocaleDateString()}</small></button>
        <button onClick={async () => { await deleteRoute(s.id); setSaved(await listRoutes()); }}>🗑</button></div>)}
    </div>}
  </>);
}

function SettingsPanel({ st, setSt, t, close }: { st: Settings; setSt: (s: Settings) => void; t: (k: Key) => string; close: () => void }) {
  const [msg, setMsg] = useState('');
  return <div class="modal">
    <button onClick={close}>✕</button><h2>{t('settings')}</h2>
    <div class="seg"><button class={st.lang === 'nl' ? 'on' : ''} onClick={() => setSt({ ...st, lang: 'nl' })}>Nederlands</button><button class={st.lang === 'en' ? 'on' : ''} onClick={() => setSt({ ...st, lang: 'en' })}>English</button></div>
    <p>{t('color')}</p>
    <div class="row">{ACCENTS.map((c) => <button class={'sw' + (c === st.accent ? ' on' : '')} style={`background:${c}`} onClick={() => setSt({ ...st, accent: c })} />)}</div>
    <p>{t('pace')}</p>
    {SPORTS.map(([s, i]) => <div class="row"><label>{i} {t(s)}</label><input type="number" step="0.1" style="width:90px" value={st.speed[s]} onInput={(e) => setSt({ ...st, speed: { ...st.speed, [s]: +(e.target as HTMLInputElement).value || st.speed[s] } })} /></div>)}
    <p>intervals.icu</p>
    <div class="row"><input type="text" placeholder={t('athleteId')} value={st.intervalsId} onInput={(e) => setSt({ ...st, intervalsId: (e.target as HTMLInputElement).value })} /></div>
    <div class="row"><input type="password" placeholder={t('apiKey')} value={st.intervalsKey} onInput={(e) => setSt({ ...st, intervalsKey: (e.target as HTMLInputElement).value })} /></div>
    <button class="go alt" onClick={async () => {
      try { const sp = await fetchIntervalsSpeeds(st.intervalsId, st.intervalsKey); setSt({ ...st, speed: { ...st.speed, ...sp } }); setMsg('✓'); } catch (e) { setMsg(String(e)); }
    }}>{t('fetchIntervals')}</button> {msg}
  </div>;
}
