/**
 * Mounts one slide file — `1.1-circle.html` and friends — into the deck.
 *
 * The markup, the scoped stylesheet and the script all go in the **first time the
 * slide is shown**, not at page load. That matters twice over: a simulation
 * measures its stage when its script runs, so the slide has to be on screen and
 * laid out first; and six simulations all starting `requestAnimationFrame` loops
 * at load would have the laptop working hard through the whole keynote for slides
 * nobody has reached yet.
 *
 * After that first mount the content stays — stepping back into a slide finds it
 * exactly as it was left, and the framework simply calls its `goTo` again.
 */
import { useEffect, useRef } from 'react';
import { runSlideScript, type DeckApi, type SlideRegistration } from './slideRuntime';
import type { SlideEntry } from './slides/types';

type HtmlEntry = Extract<SlideEntry, { kind: 'html' }>;

interface HtmlSlideProps {
  entry: HtmlEntry;
  active: boolean;
  register: (registration: SlideRegistration) => void;
  next: () => void;
  prev: () => void;
  reducedMotion: boolean;
}

export function HtmlSlide({ entry, active, register, next, prev, reducedMotion }: HtmlSlideProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);

  // Keep the callbacks reachable from the slide's own script, which is created
  // once and then lives as long as the deck does.
  const latest = useRef({ register, next, prev });
  latest.current = { register, next, prev };

  useEffect(() => {
    const root = rootRef.current;
    if (!active || startedRef.current || !root) return;
    startedRef.current = true;

    if (entry.css) {
      const style = document.createElement('style');
      style.dataset.slide = entry.meta.id;
      style.textContent = entry.css;
      document.head.appendChild(style);
    }

    root.innerHTML = entry.html;

    const api: DeckApi = {
      register: (registration) => latest.current.register(registration),
      root,
      next: () => latest.current.next(),
      prev: () => latest.current.prev(),
      reducedMotion,
    };
    runSlideScript(entry.js, root, api);
  }, [active, entry, reducedMotion]);

  return <div className="slide-html" id={entry.meta.id} ref={rootRef} />;
}
