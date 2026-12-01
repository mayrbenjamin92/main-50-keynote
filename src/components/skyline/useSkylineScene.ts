/**
 * The scene's lifecycle: build it into a host element, pass on reduced motion,
 * run the render loop while `active`, and dispose of it on unmount.
 *
 * Its one user is the city behind the whole deck (`keynote/SkylineBackdrop.tsx`),
 * which is always active. `lazy` defers building until the first time `active`
 * is true.
 *
 * Without WebGL `failed` is true and the deck keeps its dark ground.
 */
import { useEffect, useRef, useState } from 'react';
import { SkylineScene } from './SkylineScene';
import { useReducedMotion } from '@/keynote/useReducedMotion';

export function useSkylineScene(active: boolean, { lazy = false }: { lazy?: boolean } = {}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SkylineScene | null>(null);
  const [failed, setFailed] = useState(false);
  const reducedMotion = useReducedMotion();
  const wanted = active || !lazy;

  // Declared first so that, on the render a lazy slide becomes active, the scene
  // exists before the effects below (and the deck's `onEnter`) reach for it.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !wanted || sceneRef.current || failed) return;
    try {
      sceneRef.current = new SkylineScene(host);
      sceneRef.current.setReducedMotion(reducedMotion);
    } catch (err) {
      console.error('Skyline: kein WebGL', err);
      setFailed(true);
    }
  }, [wanted, failed, reducedMotion]);

  useEffect(
    () => () => {
      sceneRef.current?.dispose();
      sceneRef.current = null;
    },
    [],
  );

  useEffect(() => {
    sceneRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (active) scene.start();
    else scene.stop();
  }, [active, wanted]);

  return { hostRef, sceneRef, failed, reducedMotion };
}
