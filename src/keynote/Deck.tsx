/**
 * The deck shell: chrome, slide state, and the one keyboard listener in the app.
 *
 * Slides come from `slides/registry.ts` — every slide file in the `slides/` folder,
 * in spec order (plus any React slides the registry adds explicitly). The deck knows nothing about what
 * any of them contain.
 *
 * ## Steps
 *
 * A slide may have internal steps (a simulation walking through its sequence, a
 * build-up revealing itself a piece at a time). It says so by registering:
 *
 *     Deck.register({ steps: STEPS.length, goTo: goTo });
 *
 * and the **framework keeps the index**. That is what lets one listener serve the
 * whole deck: `→` is "next step, or next slide if this was the last one", and `←`
 * is "previous step, or the previous slide *at its last step*". Because the deck
 * owns the counter, it always knows where a slide ends — no slide has to report a
 * boundary, and none of them wrap around.
 *
 * A slide that never registers is a single step, which is the right default for
 * plain markup.
 *
 * ## Stage safety
 *
 * The footer's Prev/Next buttons drive the same two functions as the keys, so
 * there is always a mouse route forward if a key is swallowed. `T` toggles the
 * presenter timing badges — rehearsal only, off for the venue. `F` takes the
 * whole display, browser chrome and all (see `fullscreen.ts` for why the
 * browser's own full screen is not enough).
 *
 * ## Starting on any slide
 *
 * The URL hash is the slide number, counted like the topbar counter: open
 * `index.html#13` and the deck starts on slide 13, step 0, as if it had arrived
 * there going forward. The deck keeps the hash in step while you click (with
 * `replaceState`, so the browser's Back button is not filled with slides), which
 * makes a reload stay where you were. Typing a new number into the address bar
 * of the open deck jumps there without a reload. The number is a position, so it
 * shifts when slides are added or parked.
 */
import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { useReducedMotion } from './useReducedMotion';
import { isFullscreen, onFullscreenChange, toggleFullscreen } from './fullscreen';
import { HtmlSlide } from './HtmlSlide';
import { BackdropContext, SkylineBackdrop, type BackdropApi } from './SkylineBackdrop';
import { areasOf, cueFor } from './sceneCues';
import { slides } from './slides/registry';
import type { SlideRegistration } from './slideRuntime';

/** The areas of Section B, so the tower grows one stage per area (`sceneCues.ts`). */
const AREAS = areasOf(slides.map((s) => s.order));

const FORWARD_KEYS = new Set(['ArrowRight', ' ', 'Enter', 'PageDown']);
const BACK_KEYS = new Set(['ArrowLeft', 'PageUp', 'Backspace']);

interface SlideApi {
  register: (registration: SlideRegistration) => void;
  next: () => void;
  prev: () => void;
}

/** Last step index of a registered slide — the step `←` should land on. */
function lastStep(registration: SlideRegistration): number {
  return Math.max(0, (registration.steps ?? 1) - 1);
}

/**
 * The slide index the URL hash asks for: `#13` (or `#/13`) is slide 13, the same
 * count as the topbar. Clamped to the deck. Anything else, an empty hash
 * included, is `null` and the caller keeps its default.
 */
function slideFromHash(): number | null {
  const match = /^#\/?(\d+)$/.exec(window.location.hash);
  if (!match) return null;
  const n = Number(match[1]);
  return Math.min(slides.length - 1, Math.max(0, n - 1));
}

/**
 * A full-bleed slide gets the section itself; everything else gets the centred
 * `.slide-body` box the deck's chrome is built around.
 */
function Body({ layout, children }: { layout: string; children: ReactNode }) {
  return layout === 'full' ? <>{children}</> : <div className="slide-body">{children}</div>;
}

export function Deck() {
  const [idx, setIdx] = useState(() => slideFromHash() ?? 0);
  const [step, setStep] = useState(0);
  const [tick, bumpTick] = useReducer((n: number) => n + 1, 0);
  const [fullscreen, setFullscreen] = useState(isFullscreen);

  const reducedMotion = useReducedMotion();

  const registrations = useRef(new Map<string, SlideRegistration>());
  const direction = useRef(1);
  /** Set when we reverse into a slide that has not run its script yet, so its
   *  step count is still unknown. Resolved the moment it registers. */
  const pendingBackEntry = useRef<string | null>(null);
  const applied = useRef<{ id: string | null; step: number | null; entered: boolean }>({
    id: null,
    step: null,
    entered: false,
  });

  const current = slides[idx];
  const backdrop = useRef<BackdropApi | null>(null);
  /** The first cue (page load, a deep link) snaps; after that, forward animates. */
  const cued = useRef(false);

  /**
   * Where the deck stands, updated the instant a move is requested rather than
   * when React commits it. Callbacks that outlive a render read this, so two
   * things arriving in the same tick — a key press and an animation finishing —
   * see the same answer.
   */
  const position = useRef({ idx, step: 0 });

  const move = useCallback((nextIdx: number, nextStep: number, dir: number) => {
    direction.current = dir;
    position.current = { idx: nextIdx, step: nextStep };
    setIdx(nextIdx);
    setStep(nextStep);
  }, []);

  const register = useCallback((id: string, registration: SlideRegistration) => {
    registrations.current.set(id, registration);
    if (pendingBackEntry.current === id) {
      pendingBackEntry.current = null;
      // Only now do we know where this slide ends. Re-check that it is still the
      // slide on screen: the presenter may already have moved on.
      const onScreen = slides[position.current.idx].meta.id === id;
      if (onScreen && registration.backEntry !== 'first') {
        move(position.current.idx, lastStep(registration), -1);
      }
    }
    bumpTick();
  }, [move]);

  /** Move to another slide, landing on the step the direction of travel implies. */
  const enterSlide = useCallback(
    (target: number, dir: number) => {
      if (target < 0 || target > slides.length - 1) return;
      const registration = registrations.current.get(slides[target].meta.id);
      let entryStep = 0;
      if (dir < 0) {
        if (registration) {
          entryStep = registration.backEntry === 'first' ? 0 : lastStep(registration);
        } else {
          pendingBackEntry.current = slides[target].meta.id;
        }
      }
      move(target, entryStep, dir);
    },
    [move],
  );

  /**
   * `go` reads position from refs rather than from the render's closure, so it
   * never changes identity. That matters beyond tidiness: a React slide may hand
   * its `next` to a render loop seconds before it fires, and a callback captured
   * at step 0 would step the slide again instead of leaving it. It also means the keyboard listener is bound once, not on every step.
   */
  const go = useCallback(
    (delta: number) => {
      const here = position.current;
      const registration = registrations.current.get(slides[here.idx].meta.id);
      const steps = registration?.steps ?? 1;
      if (delta > 0) {
        if (here.step < steps - 1) move(here.idx, here.step + 1, 1);
        else enterSlide(here.idx + 1, 1);
      } else if (here.step > 0) {
        move(here.idx, here.step - 1, -1);
      } else {
        enterSlide(here.idx - 1, -1);
      }
    },
    [enterSlide, move],
  );

  const next = useCallback(() => go(1), [go]);
  const prev = useCallback(() => go(-1), [go]);

  /**
   * The handful of callbacks a slide holds, built once per slide and cached.
   *
   * They have to keep the same identity for the life of the deck: a slide
   * registers from an effect keyed on `register`, and the globe hands its
   * `next` to a WebGL render loop that will call it five seconds later.
   *
   * `next`/`prev` only move the deck while that slide is the one on screen.
   * That guard matters for any slide with its own animation that ends by calling
   * `next` — press `→` to skip it and the animation still finishes a moment later;
   * without it, one key press would cost two slides.
   */
  const slideApis = useRef(new Map<string, SlideApi>());
  const apiFor = useCallback(
    (id: string): SlideApi => {
      let api = slideApis.current.get(id);
      if (!api) {
        const onScreen = () => slides[position.current.idx].meta.id === id;
        api = {
          register: (registration: SlideRegistration) => register(id, registration),
          next: () => {
            if (onScreen()) go(1);
          },
          prev: () => {
            if (onScreen()) go(-1);
          },
        };
        slideApis.current.set(id, api);
      }
      return api;
    },
    [register, go],
  );

  // The city behind every slide (`SkylineBackdrop.tsx`): on each arrival, show
  // what this part of the talk shows (`sceneCues.ts`). Declared before the effect
  // below, so a slide's own `onEnter` (a section opener dimming the scrim for its
  // camera move) comes after.
  useEffect(() => {
    backdrop.current?.cue(cueFor(current.order, AREAS), cued.current ? direction.current : 0);
    cued.current = true;
  }, [current]);

  /**
   * Tell the active slide where it stands. Runs again on `tick`, because a slide
   * registers while its script runs — which is after it first appears here.
   */
  useEffect(() => {
    const id = slides[idx].meta.id;
    if (applied.current.id !== id) {
      if (applied.current.id) registrations.current.get(applied.current.id)?.onLeave?.();
      applied.current = { id, step: null, entered: false };
    }
    const registration = registrations.current.get(id);
    if (!registration) return;
    if (!applied.current.entered) {
      applied.current.entered = true;
      registration.onEnter?.(direction.current);
    }
    if (applied.current.step !== step) {
      applied.current.step = step;
      registration.goTo?.(step, direction.current);
    }
  }, [idx, step, tick]);

  // `chrome-hidden` drops the topbar, progress bar and footer for a full-bleed
  // slide (`<meta name="chrome" content="off">`).
  useEffect(() => {
    document.body.classList.toggle('chrome-hidden', current.meta.chrome === false);
  }, [current]);

  // The deck's only keyboard listener. A slide's own `document` is scoped to its
  // root (see `slideRuntime.ts`), so nothing else in the app can claim these.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (FORWARD_KEYS.has(e.key)) {
        e.preventDefault();
        go(1);
      } else if (BACK_KEYS.has(e.key)) {
        e.preventDefault();
        go(-1);
      } else if (e.key === 't' || e.key === 'T') {
        document.body.classList.toggle('show-timing');
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  // Keep the hash on the slide on screen, so a reload stays there. `replaceState`
  // fires no `hashchange`, so this cannot loop with the listener below.
  useEffect(() => {
    const hash = `#${idx + 1}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  }, [idx]);

  // A number typed into the address bar of the open deck: jump there, step 0.
  useEffect(() => {
    const onHash = () => {
      const target = slideFromHash();
      if (target !== null && target !== position.current.idx) move(target, 0, 1);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [move]);

  // The button's label has to follow the state however it changed — `Esc` and
  // the window's own controls leave full screen without going through the deck.
  useEffect(() => onFullscreenChange(() => setFullscreen(isFullscreen())), []);

  return (
    <BackdropContext.Provider value={backdrop}>
      <SkylineBackdrop apiRef={backdrop} />
      <div className="progress-track">
        <div
          className="progress-fill"
          style={{ width: `${((idx + 1) / slides.length) * 100}%` }}
        />
      </div>
      <div className="presenter-mode-flag">Presenter timing on</div>

      <div className="topbar">
        <div className="topbar-left">
          {/* PLATZHALTER: Topbar-Text, Branding noch nicht entschieden. */}
          <span className="brand">
            Main Software 50 DACH · <strong>Keynote</strong>
          </span>
        </div>
        <div className="topbar-right">
          <span className="counter">
            {idx + 1} / {slides.length}
          </span>
        </div>
      </div>

      <div className="stage">
        {slides.map((entry, i) => {
          const { meta } = entry;
          const active = i === idx;
          const api = apiFor(meta.id);
          const layout = meta.layout ?? 'default';
          const className = [
            'slide',
            `slide--${layout}`,
            // Whatever the slide asked for; the deck does not name any slide.
            meta.className ?? '',
            meta.advanceOnClick ? 'slide--clickable' : '',
            active ? 'active' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <section
              key={meta.id}
              className={className}
              onClick={meta.advanceOnClick ? () => go(1) : undefined}
            >
              {layout !== 'full' && (
                <div className="slide-head">
                  <div>
                    {meta.eyebrow && <p className="slide-eyebrow">{meta.eyebrow}</p>}
                    {meta.title && <h1 className="slide-title">{meta.title}</h1>}
                  </div>
                  {meta.time && <span className="time-badge">{meta.time}</span>}
                </div>
              )}
              <Body layout={layout}>
                {entry.kind === 'react' ? (
                  <entry.Component
                    active={active}
                    step={active ? step : 0}
                    register={api.register}
                    next={api.next}
                  />
                ) : (
                  <HtmlSlide
                    entry={entry}
                    active={active}
                    register={api.register}
                    next={api.next}
                    prev={api.prev}
                    reducedMotion={reducedMotion}
                  />
                )}
              </Body>
            </section>
          );
        })}
      </div>

      <div className="navbar">
        {/* Grouped so the footer keeps its three-part layout, and so the full
            screen button sits beside the button pressed least — a misclick on
            the right-hand side would cost an advance mid-sentence. */}
        <div className="nav-side">
          <button className="nav-btn" onClick={prev} disabled={idx === 0 && step === 0}>
            ← Prev
          </button>
          <button className="nav-btn" onClick={toggleFullscreen}>
            {fullscreen ? 'Exit full screen' : 'Full screen'}
          </button>
        </div>
        <span className="nav-hint">
          Space / → next · ← previous · F: full screen · T: presenter timing (rehearsal only)
        </span>
        <button
          className="nav-btn"
          onClick={next}
          disabled={
            idx === slides.length - 1 &&
            step >= (registrations.current.get(current.meta.id)?.steps ?? 1) - 1
          }
        >
          Next →
        </button>
      </div>
    </BackdropContext.Provider>
  );
}
