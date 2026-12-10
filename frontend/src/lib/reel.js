// The microfilm view: the feed as a reel of front pages, one per day.
// The film is a native horizontal scroller with one slot per edition. Pages are
// set only for the slots near the lens; everything about the motion (blur,
// counter, needle, sound) is read from how fast the scroller is moving.
// Plain DOM, not Vue: views/ReelView.vue owns the markup and calls mountReel().
import katex from 'katex';
import 'katex/dist/katex.min.css';

const PREFS = 'arxivnu:reel:v1';

// opts: papers (the feed's list), date (edition to open on, optional), paperHref(id),
// openPaper(id), onSettle(date). Returns { destroy }.
export function mountReel(root, opts) {
  const $ = s => root.querySelector(s);
  const film = $('.rl-film'), screen = $('.rl-screen'), ruler = $('.rl-ruler');
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  let DAYS = [];            // one entry per day that has papers, oldest first
  let slots = [];
  let cur = 0;              // the edition under the lens
  let gone = false;         // the view was left
  let ac = null, motor = null;   // sound, made on first use

  /* ---------- text ---------- */

  const h = (tag, cls, ...kids) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    el.append(...kids.filter(k => k != null));
    return el;
  };
  const num = n => n.toLocaleString('en-US');
  const utc = iso => new Date(iso + 'T12:00:00Z');
  const fmt = (iso, opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(utc(iso));
  const longDate = iso => fmt(iso, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const shortDate = iso => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
      .formatToParts(utc(iso)).map(x => [x.type, x.value]));
    return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
  };
  const plural = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;

  // TeX accents in author names and titles, as arXiv sends them: Garc\'ia, Je\v{z}o
  const MARK = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307',
    u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327', k: '\u0328', r: '\u030A', d: '\u0323', b: '\u0331' };
  const LETTER = { ss: 'ß', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', aa: 'å', AA: 'Å', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', i: 'ı', j: 'ȷ' };
  function detex(s) {
    return String(s ?? '')
      .replace(/\\(['`^"~=.])\s*\{?\\?([a-zA-Z])\}?/g, (_, a, ch) => ch + MARK[a])
      .replace(/\\([uvHckrdb])(?:\s*\{\\?([a-zA-Z])\}|\s+\\?([a-zA-Z]))/g, (_, a, x, y) => (x || y) + MARK[a])
      .replace(/\{\\(ss|aa|AA|ae|AE|oe|OE|o|O|l|L|i|j)\}|\\(ss|aa|AA|ae|AE|oe|OE|o|O|l|L|i|j)(?![a-zA-Z])/g, (_, k, m) => LETTER[k ?? m])
      .replace(/\\(?:texttt|textit|textbf|textrm|textsc|emph|mathrm)\{([^{}]*)\}/g, '$1')
      .replace(/\\([&%#_])/g, '$1')
      .replace(/\{([^{}$\\]*)\}/g, '$1')
      .normalize('NFC');
  }

  // Prose as text and formulas set by KaTeX: what stands between $...$, as lib/math.js does,
  // and the bare commands some titles carry (\beta-decay, ESS{\nu}SB).
  const MATH = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$[^$\n]+?\$|\\\([\s\S]+?\\\))/g;
  const BARE = /((?:\{?\\[a-zA-Z]+\}?(?:\{[^{}]*\})*|\\,|[\^_]\{[^{}]*\})+)/g;
  function pieces(text) {
    const out = [];
    String(text ?? '').split(MATH).forEach((seg, i) => {
      if (i % 2) { out.push({ math: /^(\$\$|\\\[|\\\()/.test(seg) ? seg.slice(2, -2) : seg.slice(1, -1) }); return; }
      detex(seg).split(BARE).forEach((part, k) => { if (part) out.push(k % 2 ? { math: part } : { text: part }); });
    });
    // keep a formula on one line with the letters it touches, so that $^4$He does not break after the 4
    out.forEach((p, i) => {
      if (p.math == null) return;
      const prev = out[i - 1], next = out[i + 1];
      const b = prev?.text?.match(/\S+$/)?.[0], a = next?.text?.match(/^\S+/)?.[0];
      if (b) { p.before = b; prev.text = prev.text.slice(0, -b.length); }
      if (a) { p.after = a; next.text = next.text.slice(a.length); }
    });
    return out;
  }
  function tex(text) {
    const out = document.createDocumentFragment();
    for (const p of pieces(text)) {
      if (p.math == null) { if (p.text) out.append(p.text); continue; }
      let math = p.math;
      {
        const src = p.math.replace(/\\unicode\{x([0-9a-fA-F]+)\}/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
          .replace(/(\\[,;:!])\s*([\^_])/g, '$1{}$2');      // KaTeX will not raise a superscript on a bare space: \,^{\circ}
        try { math = document.createElement('span'); math.innerHTML = katex.renderToString(src, { throwOnError: false }); }
        catch { math = p.math; }
      }
      if (p.before || p.after) {
        const glue = document.createElement('span'); glue.className = 'nb';
        glue.append(p.before ?? '', math, p.after ?? ''); out.append(glue);
      } else out.append(math);
    }
    return out;
  }

  const TAG = { 'water-cherenkov': 'water Cherenkov' };
  const tagName = t => TAG[t] ?? t.replaceAll('-', ' ');

  function byline(p) {
    const n = p.author_count, names = (p.authors ?? []).map(detex);
    if (p.collaboration) return `By the ${p.collaboration.replace(/^the\s+/i, '')} Collaboration` + (n > 1 ? `, ${num(n)} authors` : '');
    if (!names.length) return '';
    if (n <= names.length && n <= 4) {
      return 'By ' + (n === 1 ? names[0] : names.slice(0, n - 1).join(', ') + ' and ' + names[n - 1]);
    }
    return `By ${names[0]}, ${names[1]} and ${plural(n - 2, 'other')}`;
  }

  /* ---------- the reel ---------- */

  function load(papers) {
    const by = new Map();
    for (const p of papers) {
      if (!p.submitted_date) continue;
      if (!by.has(p.submitted_date)) by.set(p.submitted_date, []);
      by.get(p.submitted_date).push(p);
    }
    let cum = 0;
    DAYS = [...by.keys()].sort().map((date, i) => {
      // longest byline first; the sort is stable, so ties keep the feed's order
      const list = by.get(date).slice().sort((a, b) => b.author_count - a.author_count);
      cum += list.length;
      return { date, list, cum, no: i + 1 };
    });
  }

  function topics(i) {
    const day = DAYS[i], since = utc(day.date).getTime() - 30 * 864e5;
    const rows = new Map();
    for (let k = 0; k <= i; k++) {
      const recent = utc(DAYS[k].date).getTime() > since;
      for (const p of DAYS[k].list) for (const t of p.tags ?? []) {
        const r = rows.get(t) ?? rows.set(t, { t, today: 0, month: 0, all: 0 }).get(t);
        r.all++; if (recent) r.month++; if (k === i) r.today++;
      }
    }
    return [...rows.values()].sort((a, b) => b.all - a.all || a.t.localeCompare(b.t)).slice(0, 12);
  }

  function story(p, cls, level) {
    const link = h('a', '', tex(p.title));
    link.href = opts.paperHref(p.arxiv_id);
    link.dataset.paper = p.arxiv_id;
    const summary = (p.summary ?? '').trim();
    const body = h('div', 'body', summary ? h('p', '', tex(summary)) : h('p', 'none', 'The feed carries no summary for this paper.'));
    if (/^[A-Za-z]/.test(summary)) body.classList.add('cap');
    const ax = h('a', '', `arXiv:${p.arxiv_id}`);
    ax.href = `https://arxiv.org/abs/${encodeURIComponent(p.arxiv_id)}`;
    ax.target = '_blank'; ax.rel = 'noopener';
    const tags = (p.tags ?? []).map(tagName).join(', ');
    const who = byline(p);
    return h('article', cls, h(level, '', link), who ? h('p', 'by', who) : null, body,
      h('p', 'tail', tags ? h('span', '', `Filed under ${tags}`) : null, ax));
  }

  function page(i) {
    const day = DAYS[i], [lead, ...rest] = day.list;

    const mast = h('header', 'mast',
      h('p', 'ear l', h('b', '', 'Every morning'), 'New experimental neutrino physics papers from arXiv, filtered, summarised and tagged'),
      h('p', 'plate', 'The Neutrino Daily'),
      h('p', 'ear r', h('b', '', 'Read from'), 'hep-ex, nucl-ex, physics.ins-det and physics.data-an'));
    const dateline = h('p', 'dateline',
      h('span', '', `No. ${num(day.no)}`),
      h('span', '', `Upton, N.Y., ${longDate(day.date)}`),
      h('span', '', plural(day.list.length, 'paper')));

    const len = lead.title.length;
    const top = h('div', 'top', story(lead, 'lead' + (len > 150 ? ' longer' : len > 95 ? ' long' : ''), 'h2'));

    const table = h('table', '', h('thead', '', h('tr', '', h('th', '', 'Tag'), h('th', '', 'Today'), h('th', '', '30 days'), h('th', '', 'To date'))));
    const tb = h('tbody');
    for (const r of topics(i)) tb.append(h('tr', '', h('td', '', tagName(r.t)), h('td', '', r.today ? num(r.today) : '–'), h('td', '', num(r.month)), h('td', '', num(r.all))));
    table.append(tb);

    const collabs = [...new Set(day.list.map(p => p.collaboration).filter(Boolean))];
    const facts = h('dl', '',
      h('dt', '', 'Papers today'), h('dd', '', num(day.list.length)),
      h('dt', '', 'On the reel to date'), h('dd', '', num(day.cum)),
      h('dt', '', 'Longest byline'), h('dd', '', plural(lead.author_count, 'author')),
      h('dt', '', 'Collaborations named'), h('dd', '', collabs.length ? collabs.join(', ') : 'none'));

    top.append(h('aside', 'rail',
      h('div', 'box', h('h4', '', 'The Tags'), h('p', 'sub', 'Papers carrying each tag; a paper may carry several'), table),
      h('div', 'box', h('h4', '', 'This Edition'), facts)));

    const el = h('article', 'page', mast, dateline, top);
    el.lang = 'en';
    if (rest.length) {
      const well = h('div', 'well' + (rest.length <= 3 ? ` n${rest.length}` : ''));
      rest.forEach((p, k) => well.append(story(p, 'story ' + 'abc'[rest.length <= 3 ? 1 : k % 3], 'h3')));
      el.append(well);
    }
    el.append(h('p', 'imprint',
      'Headlines are the papers\u2019 own titles. The summaries are written by a language model and can be wrong: check the paper. Stories are placed by length of byline, which is no judgement of their importance.'));

    // every frame was photographed a little differently
    const seed = [...day.date].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
    el.style.setProperty('--tilt', `${(((seed % 71) / 70) - 0.5) * 0.7}deg`);
    el.style.setProperty('--shift', `${(((seed % 37) / 36) - 0.5) * 0.8}rem`);
    el.style.setProperty('--expo', (0.94 + ((seed % 13) / 12) * 0.1).toFixed(3));
    return el;
  }

  function ensure(i) {
    const slot = slots[i];
    if (!slot || slot.classList.contains('lit')) return;
    slot.append(page(i));
    slot.classList.add('lit');
  }
  function prune() {
    slots.forEach((slot, i) => {
      if (Math.abs(i - cur) > 2 && slot.classList.contains('lit')) { slot.replaceChildren(); slot.classList.remove('lit'); slot.scrollTop = 0; }
    });
  }

  function thread() {
    film.replaceChildren();
    slots = DAYS.map(day => {
      const s = h('section', 'slot');
      s.dataset.edge = `THE NEUTRINO DAILY     REEL 1     FRAME ${String(day.no).padStart(4, '0')}     ${day.date}`;
      s.setAttribute('aria-label', `No. ${day.no}, ${longDate(day.date)}`);
      return s;
    });
    film.append(...slots);

    const last = DAYS.length - 1, ticks = ruler.querySelector('.ticks'), months = ruler.querySelector('.months');
    ticks.replaceChildren(); months.replaceChildren();
    DAYS.forEach((day, i) => {
      const t = h('i'); t.style.setProperty('--n', Math.min(day.list.length, 17));
      if (i && day.date.slice(0, 7) !== DAYS[i - 1].date.slice(0, 7) || !i) {
        if (i) t.className = 'm';
        const m = h('span', '', fmt(day.date, { month: 'short' }));
        m.style.insetInlineStart = `${(i / DAYS.length) * 100}%`;
        months.append(m);
      }
      ticks.append(t);
    });
    ruler.setAttribute('aria-valuemax', DAYS.length);
    $('.rl-label').replaceChildren(h('b', '', 'THE NEUTRINO DAILY'), h('br'),
      `${shortDate(DAYS[0].date).slice(4)} to ${shortDate(DAYS[last].date).slice(4)}`, h('br'),
      `${plural(DAYS.length, 'edition')}, ${plural(DAYS[last].cum, 'paper')}`);
  }

  /* ---------- transport ---------- */

  // one frame of film, measured from the whole reel so that rounding does not add up along it
  const width = () => (film.scrollWidth / Math.max(1, DAYS.length)) || 1;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  let tween = null;

  function stopTween() {
    if (!tween) return;
    cancelAnimationFrame(tween.raf); tween = null;
    film.classList.remove('loose');
  }

  // Wind the film to edition i. The page is set before it arrives, so it comes out of the blur whole.
  function spool(i, instant) {
    i = clamp(i, 0, DAYS.length - 1);
    stopTween();
    ensure(i);
    settled = false;
    const from = film.scrollLeft, to = i * width(), frames = Math.abs(to - from) / width();
    if (instant || still.matches || frames < 0.01) { film.scrollLeft = to; wake(); return; }
    const ms = Math.min(2600, 420 + 520 * Math.log2(1 + frames)), t0 = performance.now();
    film.classList.add('loose');
    const step = now => {
      const u = Math.min(1, (now - t0) / ms), e = u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      film.scrollLeft = from + (to - from) * e;
      if (gone) return;
      if (u < 1) tween.raf = requestAnimationFrame(step);
      else { film.scrollLeft = to; tween = null; film.classList.remove('loose'); }
    };
    tween = { raf: requestAnimationFrame(step) };
    wake();
  }

  const monthOf = i => DAYS[i].date.slice(0, 7);
  function monthStep(dir) {
    let i = cur;
    if (dir < 0) {
      const first = DAYS.findIndex(d => d.date.startsWith(monthOf(cur)));
      i = first < cur ? first : Math.max(0, DAYS.findIndex(d => d.date.startsWith(monthOf(Math.max(0, first - 1)))));
    } else {
      const next = DAYS.findIndex((d, k) => k > cur && !d.date.startsWith(monthOf(cur)));
      i = next < 0 ? DAYS.length - 1 : next;
    }
    spool(i);
  }

  /* ---------- the loop that watches the film ---------- */

  let looping = false, lastX = 0, lastT = 0, speed = 0, quiet = 0, shownStd = 0, settled = true;
  const blurNode = $('.rl-streak-blur');

  function wake() { if (!looping) { looping = true; lastX = film.scrollLeft; lastT = performance.now(); requestAnimationFrame(tick); } }

  function tick(now) {
    if (gone) return;
    const x = film.scrollLeft, dt = Math.max(1, now - lastT), w = width();
    const v = (x - lastX) / dt * 1000;             // px per second
    speed += (v - speed) * 0.5;
    lastX = x; lastT = now;

    const pos = x / w, near = clamp(Math.round(pos), 0, DAYS.length - 1);
    if (near !== cur) { cur = near; readout(); click(); settled = false; }
    ruler.querySelector('.needle').style.insetInlineStart = `calc(.5rem + (100% - 1rem) * ${(clamp(pos, 0, DAYS.length - 1) + .5) / DAYS.length})`;

    const rate = Math.abs(speed) / w;               // frames per second
    if (!still.matches) {
      const std = rate < 0.35 ? 0 : Math.min(180, Math.abs(speed) / 90);
      if (Math.abs(std - shownStd) > 0.4 || (std === 0 && shownStd !== 0)) {
        blurNode.setAttribute('stdDeviation', `${std.toFixed(1)} 0`);
        film.classList.toggle('fast', std > 0);
        shownStd = std;
      }
    }
    whirr(rate);
    if (rate < 3) { ensure(cur - 1); ensure(cur); ensure(cur + 1); }

    if (Math.abs(v) < 1 && !tween && !drag?.moved) quiet++; else { quiet = 0; settled = false; }
    if (quiet > 8) {
      looping = false; speed = 0; whirr(0);
      if (shownStd) { film.classList.remove('fast'); shownStd = 0; }
      if (!settled) { settled = true; settle(); }
      return;
    }
    requestAnimationFrame(tick);
  }

  const act = name => $(`[data-act="${name}"]`);
  function readout() {
    const day = DAYS[cur];
    $('.rl-counter .no').textContent = `No. ${day.no}`;
    $('.rl-counter .day').textContent = shortDate(day.date);
    ruler.setAttribute('aria-valuenow', day.no);
    ruler.setAttribute('aria-valuetext', `No. ${day.no}, ${longDate(day.date)}`);
    act('prev').disabled = act('first').disabled = act('month-back').disabled = cur === 0;
    act('next').disabled = act('last').disabled = act('month-fwd').disabled = cur === DAYS.length - 1;
  }

  function settle() {
    const day = DAYS[cur];
    ensure(cur - 1); ensure(cur); ensure(cur + 1); prune();
    slots.forEach((s, i) => s.classList.toggle('cur', i === cur));
    $('.rl-status').textContent = `No. ${day.no}, ${longDate(day.date)}, ${plural(day.list.length, 'paper')}`;
    opts.onSettle?.(day.date);
    clunk();
  }

  film.addEventListener('scroll', wake, { passive: true });

  /* ---------- hands on the film ---------- */

  // A mouse pulls the film like a finger would; touch and trackpads scroll it natively.
  let drag = null;
  film.addEventListener('pointerdown', e => {
    stopTween();
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: film.scrollLeft, moved: false, vx: 0, px: e.clientX, pt: performance.now() };
  });
  film.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      drag.moved = true;
      film.setPointerCapture(drag.id);
      film.classList.add('dragging', 'loose');
      getSelection()?.removeAllRanges();
    }
    const now = performance.now();
    drag.vx = (e.clientX - drag.px) / Math.max(1, now - drag.pt) * 1000; drag.px = e.clientX; drag.pt = now;
    film.scrollLeft = drag.left - dx;
    wake();
  });
  const release = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.moved) return;
    film.classList.remove('dragging');
    const w = width(), pos = film.scrollLeft / w, pulled = (d.left - film.scrollLeft) / w;
    let to = Math.round(pos + clamp(-d.vx / w * 0.35, -6, 6));
    if (Math.abs(pulled) > 0.12 && to === Math.round(d.left / w)) to -= Math.sign(pulled);   // a clear pull moves at least one frame
    spool(to);
    // the click that ends a pull must not open the story under the pointer
    const eat = ev => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, true), 60);
  };
  film.addEventListener('pointerup', release);
  // a pull that starts on a headline must move the film, not drag the link away
  film.addEventListener('dragstart', e => e.preventDefault());
  film.addEventListener('pointercancel', release);
  film.addEventListener('wheel', stopTween, { passive: true });
  // a headline opens the paper in the app's reader, without leaving the app
  film.addEventListener('click', e => {
    const a = e.target.closest('a[data-paper]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    opts.openPaper(a.dataset.paper);
  });
  film.addEventListener('touchstart', stopTween, { passive: true });

  // The strip of the whole reel: press or drag to wind there.
  let scrubbing = false;
  const scrubTo = (e, instant) => {
    const r = ruler.querySelector('.ticks').getBoundingClientRect();
    spool(Math.floor(clamp((e.clientX - r.left) / r.width, 0, 0.9999) * DAYS.length), instant);
  };
  ruler.addEventListener('pointerdown', e => { scrubbing = true; ruler.setPointerCapture(e.pointerId); scrubTo(e, false); });
  ruler.addEventListener('pointermove', e => { if (scrubbing) scrubTo(e, true); });
  ruler.addEventListener('pointerup', () => { scrubbing = false; });
  ruler.addEventListener('pointercancel', () => { scrubbing = false; });

  act('prev').addEventListener('click', () => spool(cur - 1));
  act('next').addEventListener('click', () => spool(cur + 1));
  act('first').addEventListener('click', () => spool(0));
  act('last').addEventListener('click', () => spool(DAYS.length - 1));
  act('month-back').addEventListener('click', () => monthStep(-1));
  act('month-fwd').addEventListener('click', () => monthStep(1));

  const onKey = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || $('.rl-about').open) return;
    if (e.target.closest?.('button, a') && (e.key === ' ' || e.key === 'Enter')) return;
    const slot = slots[cur], pageful = (slot?.clientHeight ?? 600) * 0.85;
    const down = dy => slot?.scrollBy({ top: dy, behavior: still.matches ? 'instant' : 'smooth' });
    switch (e.key) {
      case 'ArrowLeft': spool(cur - 1); break;
      case 'ArrowRight': spool(cur + 1); break;
      case 'Home': spool(0); break;
      case 'End': spool(DAYS.length - 1); break;
      case 'ArrowDown': down(90); break;
      case 'ArrowUp': down(-90); break;
      case 'PageDown': case ' ': down(e.shiftKey ? -pageful : pageful); break;
      case 'PageUp': down(-pageful); break;
      default: return;
    }
    e.preventDefault();
  };
  addEventListener('keydown', onKey);

  const resize = new ResizeObserver(() => { if (!tween && DAYS.length) { film.scrollLeft = cur * width(); } });
  resize.observe(film);

  /* ---------- switches ---------- */

  // The two switches are remembered in this browser, like the app's other preferences.
  let prefs = { neg: false, sound: true };
  try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { /* keep the defaults */ }
  const flip = (name, key, fn) => {
    const btn = act(name), set = on => { btn.setAttribute('aria-pressed', on); fn(on); };
    set(!!prefs[key]);
    btn.addEventListener('click', () => {
      prefs[key] = btn.getAttribute('aria-pressed') !== 'true';
      set(prefs[key]);
      try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* private mode etc. */ }
    });
  };
  let soundOn = true;
  flip('polarity', 'neg', on => screen.classList.toggle('neg', on));
  flip('sound', 'sound', on => { soundOn = on; if (!on) whirr(0); });
  act('print').addEventListener('click', () => { ensure(cur); slots.forEach((s, i) => s.classList.toggle('cur', i === cur)); window.print(); });
  act('about').addEventListener('click', () => $('.rl-about').showModal());

  /* ---------- sound: a motor, a counter, a stop ---------- */

  function audio() {
    if (!soundOn || !navigator.userActivation?.hasBeenActive) return null;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      const band = ac.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 1.2;
      const hum = ac.createOscillator(); hum.type = 'sawtooth';
      const humGain = ac.createGain(); humGain.gain.value = 0.12;
      const gain = ac.createGain(); gain.gain.value = 0;
      src.connect(band).connect(gain); hum.connect(humGain).connect(gain); gain.connect(ac.destination);
      src.start(); hum.start();
      motor = { band, hum, gain, buf };
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  function whirr(rate) {
    if (!motor && !(rate > 0.5 && audio())) return;
    if (!motor) return;
    const t = ac.currentTime, on = soundOn ? Math.min(1, rate / 14) : 0;
    motor.gain.gain.setTargetAtTime(on * 0.09, t, 0.05);
    motor.band.frequency.setTargetAtTime(500 + Math.min(rate, 60) * 55, t, 0.05);
    motor.hum.frequency.setTargetAtTime(48 + Math.min(rate, 60) * 2.2, t, 0.05);
  }
  function burst(freq, len, vol, type) {
    if (!motor || !soundOn) return;
    const t = ac.currentTime, src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = motor.buf; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + len);
    src.connect(f).connect(g).connect(ac.destination); src.start(t, Math.random(), len + 0.02);
  }
  const click = () => burst(3200, 0.018, 0.05, 'highpass');       // one frame past the counter
  const clunk = () => { burst(140, 0.12, 0.5, 'lowpass'); burst(2400, 0.02, 0.06, 'highpass'); };   // the film stops

  /* ---------- start ---------- */

  let introTimer = 0;
  load(opts.papers);
  thread();
  const at = DAYS.findIndex(d => d.date === opts.date), last = DAYS.length - 1;
  cur = at >= 0 ? at : last;
  readout();
  if (at >= 0 || still.matches) { spool(cur, true); }
  else {
    // no day asked for: thread the film from its first frame to the latest
    screen.classList.add('warming');
    film.scrollLeft = 0; cur = 0; readout();
    introTimer = setTimeout(() => spool(last), 650);
  }

  return {
    destroy() {
      gone = true;
      clearTimeout(introTimer);
      stopTween();
      removeEventListener('keydown', onKey);
      resize.disconnect();
      ac?.close();
    },
  };
}
