/**
 * Runs a slide file's JavaScript, inline, without letting it reach the deck.
 *
 * The slides in this deck are dropped in whole — a converted simulation still
 * calls `document.getElementById("scene")`, still declares top-level `var STEPS`,
 * and may still try to bind its own arrow-key handler. All three would be a
 * problem in a shared document, so a slide's script is executed like this:
 *
 *   new Function('document', 'window', 'Deck', source)(scopedDoc, scopedWin, api)
 *
 * which gives each slide its own function scope (so `STEPS` in one slide can't
 * collide with `STEPS` in another) and hands it a `document` that is a thin proxy
 * over the real one:
 *
 *   getElementById / querySelector(All) / getElementsBy*   rooted at this slide
 *   body / documentElement                                 this slide's root
 *   addEventListener                                       bound to this slide's root
 *   everything else                                        forwarded untouched
 *
 * Two consequences worth knowing when you write a slide:
 *
 *  - Duplicate `id`s across slides are harmless. No lookup is ever document-wide,
 *    so two slides can both contain `#stage` without interfering.
 *  - A stray `document.addEventListener('keydown', …)` inside a slide is inert.
 *    Key events fire on `<body>` and bubble *up*, so they never pass through a
 *    slide's root on the way. This is the point: the deck's arrow keys are
 *    handled in exactly one place (`Deck.tsx`), and a slide asks for steps
 *    instead, via `Deck.register`.
 */

export interface SlideRegistration {
  /** How many steps `→` walks through before the deck moves on. Default 1. */
  steps?: number;
  /** Render step `i`. `dir` is +1 forward, -1 back, 0 on arrival. */
  goTo?: (i: number, dir: number) => void;
  /** The slide came on screen. `dir` is +1 arriving forward, -1 arriving back. */
  onEnter?: (dir: number) => void;
  /** The slide went off screen — stop timers and animation loops here. */
  onLeave?: () => void;
  /**
   * Which step to land on when the deck reverses into this slide.
   * `'last'` (the default) resumes where the audience left it; `'first'` resets,
   * which is what an opening animation wants.
   */
  backEntry?: 'last' | 'first';
}

export interface DeckApi {
  register(registration: SlideRegistration): void;
  /** This slide's root element. */
  readonly root: HTMLElement;
  /** Move the deck — for a slide's own on-screen buttons. */
  next(): void;
  prev(): void;
  readonly reducedMotion: boolean;
}

/** Events that fire before a slide's script runs, so a listener would never see them. */
const ALREADY_FIRED = new Set(['DOMContentLoaded', 'load', 'readystatechange']);

/**
 * Forward everything to `target`, except the handful of names in `overrides`.
 *
 * The proxy target is an empty object rather than `document` itself: proxying a
 * real host object drags in invariant checks on its non-configurable properties,
 * and there is nothing here that needs the real object's shape.
 */
function forwardingProxy<T extends object>(
  target: T,
  overrides: Record<string | symbol, unknown>,
): T {
  return new Proxy(Object.create(null) as T, {
    get(_t, prop) {
      if (prop in overrides) return overrides[prop];
      const value = (target as Record<string | symbol, unknown>)[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
    set(_t, prop, value) {
      if (prop in overrides) return true; // silently ignore, e.g. document.title
      (target as Record<string | symbol, unknown>)[prop] = value;
      return true;
    },
    has(_t, prop) {
      return prop in overrides || prop in target;
    },
  });
}

/**
 * `addEventListener` for a slide: bound to the slide's root instead of the
 * document. `DOMContentLoaded`/`load` are special-cased — the slide's DOM is
 * already in place by the time its script runs, so a listener for them would
 * otherwise wait forever.
 */
function scopedAddEventListener(root: HTMLElement) {
  return function addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (ALREADY_FIRED.has(type)) {
      requestAnimationFrame(() => {
        if (typeof listener === 'function') listener.call(root, new Event(type));
        else listener.handleEvent(new Event(type));
      });
      return;
    }
    root.addEventListener(type, listener, options);
  };
}

function scopedDocument(root: HTMLElement, doc: Document): Document {
  return forwardingProxy(doc, {
    getElementById: (id: string) => root.querySelector(`#${CSS.escape(id)}`),
    querySelector: (sel: string) => root.querySelector(sel),
    querySelectorAll: (sel: string) => root.querySelectorAll(sel),
    getElementsByClassName: (cls: string) => root.getElementsByClassName(cls),
    getElementsByTagName: (tag: string) => root.getElementsByTagName(tag),
    body: root,
    documentElement: root,
    addEventListener: scopedAddEventListener(root),
    removeEventListener: (type: string, l: EventListener, o?: boolean | EventListenerOptions) =>
      root.removeEventListener(type, l, o),
    // A slide that re-enters `loading` would confuse libraries; it is always ready.
    readyState: 'complete',
  });
}

function scopedWindow(root: HTMLElement, doc: Document, win: Window): Window {
  return forwardingProxy(win, {
    document: doc,
    addEventListener: scopedAddEventListener(root),
    removeEventListener: (type: string, l: EventListener, o?: boolean | EventListenerOptions) =>
      root.removeEventListener(type, l, o),
    self: win,
    top: win,
    parent: win,
  });
}

/**
 * Execute one slide's script against its own root.
 *
 * Errors are caught and reported rather than thrown: a slide with a broken script
 * should cost you that slide, not the whole keynote, three minutes into the talk.
 */
export function runSlideScript(source: string, root: HTMLElement, api: DeckApi): void {
  if (!source.trim()) return;
  const doc = scopedDocument(root, document);
  const win = scopedWindow(root, doc, window);
  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function('document', 'window', 'Deck', 'self', source);
    fn(doc, win, api, win);
  } catch (error) {
    console.error(`[deck] slide "${root.id}" script failed:`, error);
  }
}
