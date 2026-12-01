/**
 * Every slide in the deck, in order.
 *
 * Html slides come from the `slides/` folder: drop in `1.2-whatever.html` and it
 * appears here on the next build with no code change. React slides (the skyline
 * scenes) are listed below with an explicit `order`, written like a file number.
 *
 * The whole list is sorted by that dotted number, segment by segment, so `1.2`
 * precedes `1.10`, and a React slide at `1` sits between `0-intro.html` and
 * `1.1-….html`. Numbering: `-1` the opening, `0` the intro, `1` Section A
 * (opener, then `1.1` …), `2` Section B (opener, then `2.1`–`2.9` for its areas;
 * since 2026-11-10 `2.1.x` is the whole product management area and `2.2` is free).
 *
 * The slides plugin catches two html files claiming one number; a React slide and
 * an html file claiming one number are caught here, at load.
 */
import { slides as sources } from 'virtual:slides';
import { SkylineOpen, meta as skylineMeta } from './skyline-open';
import { grundlagen, kiNativesSdlc } from './skyline-section';
import { metaFromSource, type SlideBody, type SlideEntry } from './types';

type Ordered = { order: number[]; entry: SlideBody };

const reactSlides: Ordered[] = [
  // PROTOTYP (2026-10-12): die Skyline-Szene als Opening, siehe `skyline-open.tsx`.
  { order: [-1], entry: { kind: 'react', meta: skylineMeta, Component: SkylineOpen } },
  // Abschnittsübergang A (2026-10-31), siehe `skyline-section.tsx`.
  { order: [1], entry: { kind: 'react', ...grundlagen } },
  // Abschnittsübergang B (2026-11-04), siehe `skyline-section.tsx`.
  { order: [2], entry: { kind: 'react', ...kiNativesSdlc } },
];

const htmlSlides: Ordered[] = sources.map((source) => ({
  order: (source.file.match(/^([\d.]+)-/)?.[1] ?? '').split('.').map(Number),
  entry: {
    kind: 'html',
    meta: metaFromSource(source),
    html: source.html,
    css: source.css,
    js: source.js,
  },
}));

/**
 * Segment-wise, like `compareOrder` in `plugins/vite-plugin-slides.ts` (which runs
 * in Node). A missing segment sorts first, below any real one, even `-1`.
 */
function compareOrder(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

const ordered = [...reactSlides, ...htmlSlides].sort((a, b) => compareOrder(a.order, b.order));

for (let i = 1; i < ordered.length; i++) {
  if (compareOrder(ordered[i - 1].order, ordered[i].order) === 0) {
    throw new Error(
      `Two slides claim number ${ordered[i].order.join('.')}: ` +
        `${ordered[i - 1].entry.meta.id} and ${ordered[i].entry.meta.id}. Renumber one of them.`,
    );
  }
}

// The number goes along, so the deck can tell which part of the talk a slide is
// in (the city behind it, `sceneCues.ts`).
export const slides: SlideEntry[] = ordered.map((o) => ({ ...o.entry, order: o.order }));
