/** The intro (in index.html) stays until its line has been drawn and the map is there, but never longer than this. */
const LONGEST = 3500, el = () => document.getElementById('splash');
const shownFor = () => performance.now();

function leave() {
  const s = el(); if (!s || s.classList.contains('out')) return;
  s.classList.add('out'); window.setTimeout(() => s.remove(), 450);
}
export function endIntro() {
  const shortest = el()?.classList.contains('quick') ? 0 : 1750;
  window.setTimeout(leave, Math.max(0, shortest - shownFor()));
}
export function watchIntro() {
  window.setTimeout(leave, Math.max(0, LONGEST - shownFor()));
  el()?.addEventListener('click', leave); // in a hurry: tap to skip
}
/** Reload for a new version without playing the intro again. */
export function reloadQuietly() {
  try { sessionStorage.setItem('quick', '1'); } catch { /* private mode */ }
  location.reload();
}
