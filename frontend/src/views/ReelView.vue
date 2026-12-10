<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { fetchPapers } from '../api.js';
import { useLocalState } from '../composables/useLocalState.js';
import { mountReel } from '../lib/reel.js';
import '@fontsource/manufacturing-consent';
import '@fontsource/league-gothic';
import '@fontsource/abril-fatface';
import '@fontsource/special-elite';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/newsreader/opsz-italic.css';
import '../styles/reel.css';

// The feed as a reel of microfilm. The markup of the machine is here; the film,
// the pages and the motion are lib/reel.js. The reel is read from the API each
// time the view opens, so it always has the latest day.
const route = useRoute();
const router = useRouter();
const ls = useLocalState();
const root = ref(null);
const state = ref('loading');     // loading | ready | empty | error
const error = ref('');
let reel = null;
let left = false;

async function wholeFeed() {
  const all = [];
  let before;
  do {
    const page = await fetchPapers({ limit: 1000, before });
    all.push(...page.papers);
    before = page.next_before;
  } while (before);
  return all;
}

onMounted(async () => {
  try {
    const papers = (await wholeFeed()).filter((p) => !ls.isDeleted(p.arxiv_id));
    if (left) return;
    if (!papers.length) { state.value = 'empty'; return; }
    state.value = 'ready';
    reel = mountReel(root.value, {
      papers,
      date: route.query.d,
      paperHref: (id) => router.resolve(`/paper/${id}`).href,
      openPaper: (id) => router.push(`/paper/${id}`),
      // keep the day in the address, so Back from a paper returns to the same page
      onSettle: (d) => { if (route.path === '/reel' && route.query.d !== d) router.replace({ path: '/reel', query: { d } }); },
    });
  } catch (e) {
    state.value = 'error';
    error.value = e.message;
  }
});
onBeforeUnmount(() => { left = true; reel?.destroy(); });
</script>

<template>
  <main ref="root" class="reel">
    <h1 class="rl-sr">Neutrino Daily, microfilm view</h1>
    <svg width="0" height="0" aria-hidden="true" focusable="false" style="position: absolute">
      <!-- blur along the direction the film travels, set from its speed -->
      <filter id="rl-streak" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feGaussianBlur class="rl-streak-blur" stdDeviation="0 0" />
      </filter>
    </svg>

    <div class="rl-screen">
      <div class="rl-film" tabindex="0" role="region" aria-label="The reel: one front page per day. Left and right arrows change the edition, up and down read down the page."></div>
      <div class="rl-optics" aria-hidden="true"><i class="scratch"></i><i class="lamp"></i></div>
    </div>
    <p v-if="state !== 'ready'" class="rl-note" role="status">
      {{ state === 'loading' ? 'Threading the reel…' : state === 'empty' ? 'The feed has no papers yet.' : `The feed did not answer: ${error}` }}
    </p>

    <div class="rl-deck">
      <div class="rl-ruler" role="slider" tabindex="0" aria-label="Position on the reel" aria-valuemin="1" aria-valuemax="1" aria-valuenow="1">
        <div class="ticks"></div>
        <div class="months"></div>
        <div class="needle"></div>
      </div>

      <div class="row">
        <div class="rl-label"></div>

        <div class="transport">
          <button type="button" data-act="first" class="rl-btn far" aria-label="First edition" title="First edition">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h2.4v14H5zM19 5v14L8.6 12z" /></svg></button>
          <button type="button" data-act="month-back" class="rl-btn far" aria-label="Back one month" title="Back one month">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14L2.5 12zM21.5 5v14L12 12z" /></svg></button>
          <button type="button" data-act="prev" class="rl-btn" aria-label="Previous edition" title="Previous edition">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5v14L6.5 12z" /></svg></button>
          <div class="rl-counter"><span class="no"></span><span class="day"></span></div>
          <button type="button" data-act="next" class="rl-btn" aria-label="Next edition" title="Next edition">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l10.5-7z" /></svg></button>
          <button type="button" data-act="month-fwd" class="rl-btn far" aria-label="Forward one month" title="Forward one month">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14l9.5-7zM2.5 5v14L12 12z" /></svg></button>
          <button type="button" data-act="last" class="rl-btn" aria-label="Latest edition" title="Latest edition">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.6 5H19v14h-2.4zM5 5v14l10.4-7z" /></svg></button>
        </div>

        <div class="switches">
          <router-link to="/all" class="rl-btn" title="Back to the paper list">Inbox</router-link>
          <button type="button" data-act="polarity" class="rl-btn" aria-pressed="false" title="Show the film as a negative">Negative</button>
          <button type="button" data-act="sound" class="rl-btn" aria-pressed="true" title="The motor and the frame counter">Sound</button>
          <button type="button" data-act="print" class="rl-btn far" title="Print this edition on paper">Print</button>
          <button type="button" data-act="about" class="rl-btn" title="How these pages are made">About</button>
        </div>
      </div>
    </div>

    <p class="rl-sr rl-status" aria-live="polite"></p>

    <dialog class="rl-about" aria-labelledby="rl-about-h">
      <h2 id="rl-about-h">About this reel</h2>
      <p>This is the same feed as the paper list, filmed: every day that has papers is one front page, and the pages are frames on one reel.</p>
      <ul>
        <li><b>Nothing is written here.</b> A headline is the paper's own title, the text under it is the feed's summary, and the byline, collaboration and tags are the feed's. The summaries are machine-written and can be wrong: check the paper before relying on a detail.</li>
        <li><b>Placement is not a judgement.</b> The lead story is the paper with the longest author list that day, and the rest follow in the same order.</li>
        <li><b>The figures are counts of this feed</b>: papers in the edition, papers on the reel up to that day, and how many papers carry each tag. Papers you have deleted are left off the pages and out of the counts.</li>
        <li><b>The film is drawn.</b> The tilt of each page, the scratches, the grain and the lamp are decoration.</li>
      </ul>
      <p>Drag the film sideways, or use the buttons and the strip above them, to change the day. Scroll to read down a page. A headline opens the paper in the reader; the number under a story opens it on arXiv.</p>
      <form method="dialog"><button>Close</button></form>
    </dialog>
  </main>
</template>
