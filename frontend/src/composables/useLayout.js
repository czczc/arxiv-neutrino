import { reactive, watch } from 'vue';

// Desktop column widths (nav, paper list), per browser. Applied as the
// --nav-w / --list-w tokens so every view that uses those widths follows.
const KEY = 'arxivnu:layout:v1';
export const MIN = { nav: 150, list: 300, reader: 360 };
const MAX_NAV = 400;
const DEFAULT = { nav: 200, list: 440 };

function load() {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULT }; }
}

const widths = reactive(load());
function apply() {
  document.documentElement.style.setProperty('--nav-w', `${widths.nav}px`);
  document.documentElement.style.setProperty('--list-w', `${widths.list}px`);
}
watch(widths, () => {
  try { localStorage.setItem(KEY, JSON.stringify(widths)); } catch { /* ignore */ }
  apply();
});
apply();

export function useLayout() {
  // Pointer drag on a splitter. `which` is 'nav' or 'list'; `total` is the
  // width of the panes row, used to keep the reader at least MIN.reader wide.
  function startDrag(which, e, total) {
    const startX = e.clientX;
    const start = widths[which];
    const el = e.currentTarget;
    const max = which === 'nav' ? Math.min(MAX_NAV, total - widths.list - MIN.reader) : total - widths.nav - MIN.reader;
    const move = (ev) => { widths[which] = Math.round(Math.min(max, Math.max(MIN[which], start + ev.clientX - startX))); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.setPointerCapture(e.pointerId);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  return { widths, startDrag };
}
