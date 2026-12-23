import { useEffect, useState } from 'preact/hooks';
import { ApiError, fetchIntervalsSpeeds } from '../lib/api';
import type { Key } from '../lib/i18n';
import { fmtPace, num, parseNum, type Lang } from '../lib/pace';
import { ACCENTS, type Settings as S } from '../lib/storage';
import type { Sport } from '../lib/types';
import { Page, Select, Tabs } from './controls';
import { icons } from './icons';

declare const __BUILD__: string;
export const SPORTS: Sport[] = ['run', 'walk', 'road', 'gravel'];

/** Speed field: type freely, it is checked and stored when you leave the field. */
function Speed({ value, lang, label, onChange }: { value: number; lang: Lang; label: string; onChange: (v: number) => void }) {
  const [text, setText] = useState(num(value, lang));
  useEffect(() => setText(num(value, lang)), [value, lang]);
  const commit = () => {
    const v = parseNum(text), ok = v ? Math.round(Math.min(60, Math.max(2, v)) * 10) / 10 : value;
    setText(num(ok, lang)); if (ok !== value) onChange(ok);
  };
  return <input type="text" inputMode="decimal" class="speed" aria-label={label} value={text} onFocus={(e) => (e.target as HTMLInputElement).select()}
    onInput={(e) => setText((e.target as HTMLInputElement).value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
}

export function SettingsPage({ st, setSt, t, close }: { st: S; setSt: (f: (s: S) => S) => void; t: (k: Key) => string; close: () => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<S>) => setSt((s) => ({ ...s, ...p }));
  async function fetchSpeeds() {
    if (!st.intervalsKey.trim()) return setMsg({ ok: false, text: t('iv_nokey') });
    setBusy(true); setMsg(null);
    try {
      const sp = await fetchIntervalsSpeeds(st.intervalsId, st.intervalsKey), keys = SPORTS.filter((k) => sp[k]);
      if (!keys.length) return setMsg({ ok: false, text: t('ivNone') });
      setSt((s) => ({ ...s, speed: { ...s.speed, ...Object.fromEntries(keys.map((k) => [k, sp[k]!.kmh])) } }));
      setMsg({ ok: true, text: `✓ ${t('ivDone')}: ${keys.map((k) => `${t(k)} ${num(sp[k]!.kmh, st.lang)} km/${st.lang === 'nl' ? 'u' : 'h'}${sp[k]!.n ? ` (${sp[k]!.n} ${t('ivActs')})` : ''}`).join(', ')}` });
    } catch (e) {
      const c = (e as ApiError).code;
      setMsg({ ok: false, text: t((['auth', 'notfound', 'nokey'].includes(c) ? `iv_${c}` : ['offline', 'network', 'timeout'].includes(c) ? `e_${c}` : 'iv_server') as Key) });
    } finally { setBusy(false); }
  }
  return <Page title={t('settings')} closeLabel={t('close')} onClose={close}>
    <h3>{t('mapStyle')}</h3>
    <Tabs value={st.map} options={[{ v: 'dark', l: t('dark') }, { v: 'light', l: t('light') }]} onChange={(map) => set({ map })} />
    <h3>{t('color')}</h3>
    <div class="swatches">{ACCENTS.map((c, i) => <button key={c} class={'sw' + (c === st.accent ? ' on' : '')} aria-label={`${t('color')} ${i + 1}`} aria-pressed={c === st.accent} onClick={() => set({ accent: c })}><i style={`background:${c}`} /></button>)}</div>
    <h3>{t('language')}</h3>
    <Select label={t('language')} value={st.lang} options={[{ v: 'nl', l: 'Nederlands' }, { v: 'en', l: 'English' }]} onChange={(lang) => set({ lang })} />
    <h3>{t('pace')}</h3><p class="note">{t('paceHint')}</p>
    <div class="group">{SPORTS.map((s) => <label class="line" key={s}>{icons[s]}<span>{t(s)}{(s === 'run' || s === 'walk') && <small>{fmtPace(st.speed[s])} min/km</small>}</span>
      <Speed value={st.speed[s]} lang={st.lang} label={t(s)} onChange={(v) => setSt((x) => ({ ...x, speed: { ...x.speed, [s]: v } }))} /><em>km/{st.lang === 'nl' ? 'u' : 'h'}</em></label>)}</div>
    <h3>{t('ivTitle')}</h3>
    <div class="group pad">
      <p>{t('ivStep1')}</p>
      <a class="btn" href="https://intervals.icu/settings" target="_blank" rel="noopener">{t('ivOpen')} ↗</a>
      <p>{t('ivStep2')}</p>
      <input type="password" autocomplete="off" placeholder={t('apiKey')} aria-label={t('apiKey')} value={st.intervalsKey} onInput={(e) => set({ intervalsKey: (e.target as HTMLInputElement).value })} />
      <input type="text" autocomplete="off" autocapitalize="off" spellcheck={false} placeholder={t('athleteId')} aria-label={t('athleteId')} value={st.intervalsId} onInput={(e) => set({ intervalsId: (e.target as HTMLInputElement).value })} />
      <button class="btn main" disabled={busy} onClick={fetchSpeeds}>{busy ? <span class="spin dark" /> : t('ivBtn')}</button>
      {msg && <p class={msg.ok ? 'ok' : 'bad'} role="status" key={msg.text}>{msg.text}</p>}
      <p class="note">{t('ivPrivacy')}</p>
    </div>
    <details class="group fold-text"><summary>{t('privacy')}<i>{icons.down}</i></summary>{(['pv1', 'pv2', 'pv3', 'pv4', 'pv5'] as const).map((k) => <p key={k}>{t(k)}</p>)}</details>
    <p class="note foot">{t('credits')}<br />Build {__BUILD__}</p>
  </Page>;
}
