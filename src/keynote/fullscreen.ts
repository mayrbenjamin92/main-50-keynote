/**
 * Real full screen, asked for from inside the deck.
 *
 * `dist/index.html` is opened off the filesystem and presented from an ordinary
 * browser window, so whatever chrome that window carries is what the room sees
 * above the slides. Safari's *window* full screen (⌃⌘F) does not remove it: the
 * toolbar only auto-hides, and the pointer brushing the top edge of the screen
 * brings the address bar back over the keynote. The Fullscreen API is the one
 * route that removes it outright — the document takes the whole display and the
 * browser draws nothing on top of it.
 *
 * It requires a user gesture, which is why the deck binds it to `F` and to a
 * footer button rather than requesting it on load. `Esc` leaves, always, and
 * that is the browser's to handle — the deck does not bind it.
 */

/** Safari carried the prefixed names for years and still answers to them. */
type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function isFullscreen(): boolean {
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

/**
 * Enter or leave. A browser that refuses — no gesture it recognises, a policy
 * that forbids it — rejects asynchronously and leaves the deck exactly as it
 * was, which is why the rejection is swallowed rather than surfaced: there is
 * nothing to undo and nothing the presenter could do about it on stage.
 */
export function toggleFullscreen(): void {
  const doc = document as FullscreenDocument;
  const root = document.documentElement as FullscreenElement;
  const result = isFullscreen()
    ? (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc)
    : (root.requestFullscreen ?? root.webkitRequestFullscreen)?.call(root);
  Promise.resolve(result).catch(() => {});
}

/**
 * Subscribe to entering and leaving, however it happened — the key, the button,
 * `Esc`, or the green window button. Returns the unsubscribe.
 */
export function onFullscreenChange(handler: () => void): () => void {
  document.addEventListener('fullscreenchange', handler);
  document.addEventListener('webkitfullscreenchange', handler);
  return () => {
    document.removeEventListener('fullscreenchange', handler);
    document.removeEventListener('webkitfullscreenchange', handler);
  };
}
