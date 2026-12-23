import { render } from 'preact';
import { App } from './app';
import './style.css';
render(<App />, document.getElementById('app')!);

// New versions: check whenever the app comes to the front. Switch over right after opening, or after a long
// break, but never while you are busy (a reload could interrupt sending a route to the watch).
const sw = navigator.serviceWorker;
if (sw?.controller) {
  let touched = false, waiting = false, hiddenAt = 0;
  addEventListener('pointerdown', () => { touched = true; }, { once: true });
  sw.addEventListener('controllerchange', () => { if (!touched) location.reload(); else waiting = true; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (waiting && Date.now() - hiddenAt > 10 * 60000) return location.reload();
    sw.getRegistration().then((r) => r?.update()).catch(() => {});
  });
}
