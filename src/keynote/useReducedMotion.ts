/**
 * Tracks `prefers-reduced-motion`. Carried over unchanged from the NiCE World
 * India deck (there it lived in `components/map/`).
 *
 * The deck passes the result to every html slide as `Deck.reducedMotion`, and a
 * React slide can call the hook itself. A CSS `prefers-reduced-motion` block can't
 * reach JS-driven animation (rAF loops, WebGL render loops), so this JS check is
 * required, not decorative.
 */
import { useEffect, useState } from 'react';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}
