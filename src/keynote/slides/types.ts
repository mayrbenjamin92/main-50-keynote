/**
 * What the deck knows about a slide, whatever kind it is.
 *
 * Two kinds exist. Nearly every slide is an **html** slide: a file in `slides/`
 * named after its spec (`1.1-circle.html`), taken apart by the build and inlined. A **react** slide is
 * the exception (none exists yet in this deck), for a scene that is a React/WebGL
 * component rather than markup. Both go through the same registry, the same
 * chrome and the same step-driven keyboard handling, so from the presenter's side
 * there is no difference.
 */
import type { ComponentType } from 'react';
import type { SlideRegistration } from '../slideRuntime';

export interface SlideMeta {
  /** `slide-1-1-circle` for an html slide; a hand-picked id for a react one. */
  id: string;
  /** Small uppercase line above the title. */
  eyebrow?: string;
  /** The slide's heading, drawn by the framework. */
  title?: string;
  /** Presenter timing, e.g. `~2 min`. Hidden until the `T` key is pressed. */
  time?: string;
  /** `false` hides the topbar, progress bar and footer — a full-bleed slide. */
  chrome?: boolean;
  /**
   * `default` — heading plus a centred body.
   * `diagram` — tighter chrome so a drawing gets the height.
   * `full`    — no heading at all; the slide owns the whole stage.
   */
  layout?: 'default' | 'diagram' | 'full';
  /** Clicking anywhere on the slide advances it. Off unless asked for. */
  advanceOnClick?: boolean;
  /**
   * Extra classes for the slide's `<section>`, so a react slide can reach the
   * deck's own stylesheet.
   *
   * Deliberately not mapped from a `<meta>` tag: an html slide's CSS is scoped to
   * its own root at build time, so it has no reason to want this, and the deck is
   * better off without a second way to style a slide.
   */
  className?: string;
}

export interface ReactSlideProps {
  active: boolean;
  /** Which step the framework is on. */
  step: number;
  register: (registration: SlideRegistration) => void;
  /** Advance the deck — used when a slide finishes an animation by itself. */
  next: () => void;
}

/** A slide as the registry assembles it, before it is numbered. */
export type SlideBody =
  | { kind: 'react'; meta: SlideMeta; Component: ComponentType<ReactSlideProps> }
  | { kind: 'html'; meta: SlideMeta; html: string; css: string; js: string };

/** A slide with its number, segment by segment (`2.5.1` → `[2, 5, 1]`). */
export type SlideEntry = SlideBody & { order: number[] };

/** Shape of one entry in the `virtual:slides` module the build step emits. */
export interface SlideSource {
  id: string;
  file: string;
  meta: Record<string, string>;
  html: string;
  css: string;
  js: string;
}

/** `<meta name="chrome" content="off">` and friends — everything arrives as text. */
export function metaFromSource(source: SlideSource): SlideMeta {
  const { meta } = source;
  const layout = meta.layout as SlideMeta['layout'];
  return {
    id: source.id,
    eyebrow: meta.eyebrow,
    title: meta.title,
    time: meta.time,
    chrome: meta.chrome ? !/^(off|false|no|hidden)$/i.test(meta.chrome) : undefined,
    layout: layout && ['default', 'diagram', 'full'].includes(layout) ? layout : undefined,
    advanceOnClick: meta.click ? /^advance$/i.test(meta.click) : undefined,
  };
}
