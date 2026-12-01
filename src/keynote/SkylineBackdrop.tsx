/**
 * Die Stadt hinter dem ganzen Deck (Owner 2026-11-10: dieselbe 3D-Szene steht
 * immer im Hintergrund, die Inhalte laufen im Vordergrund darüber).
 *
 * Eine einzige Skyline-Szene, fest hinter dem Fenster, unter Topbar, Folien und
 * Navbar. Keine Folie hat einen eigenen Grund. Weil es eine Szene für alle ist,
 * gibt es beim Folienwechsel keinen Schnitt: Das Deck gibt bei jeder Ankunft den
 * Cue der Folie weiter (`sceneCues.ts`), und die Szene bewegt sich nur, wenn der
 * Cue etwas ändert: die Kamera fliegt zu einem neuen Shot, der Turm wächst um
 * die nächsten Stockwerke.
 *
 * Der Scrim (Verlauf von links und von unten) hält den Text lesbar. Er liegt
 * hier und nicht auf der Folie, damit er beim Folienwechsel nicht mitblinkt.
 * Die Abschnitts-Opener schalten ihn während der Kamerafahrt aus (`setScrim`).
 *
 * Ohne WebGL bleibt der dunkle Himmel, die Folien laufen normal.
 */
import { createContext, useState, type MutableRefObject } from 'react';
import { useSkylineScene } from '@/components/skyline/useSkylineScene';
import type { SceneCue } from './sceneCues';

export interface BackdropApi {
  /** Kein WebGL: nur der dunkle Grund. */
  readonly failed: boolean;
  /** Den Cue einer Folie zeigen; `dir > 0` animiert, sonst springt die Szene (der Orbit des Schlusses läuft auch beim Ankommen per Deep Link an). */
  cue(cue: SceneCue, dir: number): void;
  setScrim(on: boolean): void;
}

export const BackdropContext = createContext<MutableRefObject<BackdropApi | null>>({ current: null });

export function SkylineBackdrop({ apiRef }: { apiRef: MutableRefObject<BackdropApi | null> }) {
  const { hostRef, sceneRef, failed } = useSkylineScene(true);
  const [scrim, setScrim] = useState(false);

  // Bei jedem Render neu, damit `failed` stimmt. Das Deck und die Opener rufen
  // die API aus Effekten, also nach diesem Render.
  apiRef.current = {
    failed,
    cue(cue, dir) {
      const scene = sceneRef.current;
      scene?.goTo(cue.step, dir, cue.progress);
      scene?.setFrame(cue.frameX, dir > 0);
      // Der Schluss kreist (Owner 2026-11-15). Zurück springt die Kamera ohne Rest-Drehung.
      scene?.setOrbit(!!cue.orbit, dir < 0);
      setScrim(cue.scrim);
    },
    setScrim,
  };

  return (
    <div className="skyline skyline-backdrop" aria-hidden="true">
      <div className="skyline-canvas" ref={hostRef} />
      <div className={`skyline-backdrop-scrim ${scrim ? 'is-on' : ''}`} />
    </div>
  );
}
