import { useEffect, useState } from 'preact/hooks';
import type { Key } from '../lib/i18n';
import { fmtDuration, minutesFor, num } from '../lib/pace';
import { deleteRoute, listRoutes, saveRoute, type SavedRoute, type Settings } from '../lib/storage';
import { HeatMap } from '../map/HeatMap';
import { Page, Tabs } from './controls';
import { icons } from './icons';

/** Routes sent to the watch: a list, and one map with all of them on top of each other. */
export function HistoryPage({ st, t, close, onOpen }: { st: Settings; t: (k: Key) => string; close: () => void; onOpen: (r: SavedRoute) => void }) {
  const [tab, setTab] = useState<'list' | 'map'>('list');
  const [list, setList] = useState<SavedRoute[] | null>(null);
  const [gone, setGone] = useState<SavedRoute | null>(null); // last deleted, can be put back
  const load = () => listRoutes().then(setList);
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!gone) return; const h = setTimeout(() => setGone(null), 6000); return () => clearTimeout(h); }, [gone]);
  const date = (n: number) => new Date(n).toLocaleDateString(st.lang === 'nl' ? 'nl-BE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return <Page title={t('history')} closeLabel={t('close')} onClose={close}>{(leave) => <>
    {list && !list.length && !gone && <div class="blank">{icons.saved}<b>{t('historyEmptyT')}</b><p>{t('historyEmpty')}</p></div>}
    {!!list?.length && <Tabs value={tab} options={[{ v: 'list', l: t('historyList') }, { v: 'map', l: t('heatmap') }]} onChange={setTab} />}
    {!!list?.length && tab === 'list' && list.map((s, i) => <div class="hrow" key={s.id} style={`animation-delay:${Math.min(i, 8) * 30}ms`}>
      <button class="hmain" onClick={() => { onOpen(s); leave(); }}>{icons[s.sport]}<span><b>{t(s.sport)} · {num(s.route.distance / 1000, st.lang)} km</b>
        <small>{date(s.savedAt)} · {fmtDuration(minutesFor(s.route.distance / 1000, st.speed[s.sport]), st.lang)}{s.route.ascent > 0 ? ` · ↑${Math.round(s.route.ascent)} m` : ''}</small></span></button>
      <button class="ib" aria-label={t('delete')} onClick={async () => { await deleteRoute(s.id); setGone(s); load(); }}>{icons.trash}</button>
    </div>)}
    {!!list?.length && tab === 'map' && <><p class="note">{t('heatHint')}</p><HeatMap key={list.length} routes={list.map((s) => s.route)} accent={st.accent} style={st.map} /></>}
    {gone && <div class="snack" role="status"><span>{t('deleted')}</span><button onClick={async () => { await saveRoute(gone).catch(() => {}); setGone(null); load(); }}>{t('undo')}</button></div>}
  </>}</Page>;
}
