/**
 * Das Opening: der Titel über der Skyline bei Nacht. Spec: `slides/skyline-open.md`.
 *
 * Die Szene selbst ist die Stadt hinter dem ganzen Deck (`../SkylineBackdrop.tsx`,
 * Owner 2026-11-10); das Deck stellt sie für diese Folie auf die ganze Skyline
 * (`../sceneCues.ts`). Die Folie zeigt nur den Titel. Sie läuft, während
 * Benjamin auf die Bühne geht, und das erste `→` führt direkt zum Intro (Owner,
 * 2026-10-29). Den Bau des Turms erzählt jetzt der Talk selbst: Abschnitt B setzt
 * pro Punkt Stockwerke drauf.
 */
import type { ReactSlideProps, SlideMeta } from './types';

export const meta: SlideMeta = {
  id: 'skyline-open',
  chrome: false,
  layout: 'full',
  className: 'slide--skyline',
};

export function SkylineOpen(_props: ReactSlideProps) {
  return (
    <div className="skyline skyline--over">
      <div className="skyline-title skyline-title--middle is-on">
        <p className="skyline-eyebrow">Main Software 50 DACH · Frankfurt am Main</p>
        <h1>
          Vom <em>Prompt</em> zum <em>Produkt</em>
        </h1>
        <p className="skyline-subtitle">Wie KI die Softwareentwicklung neu schreibt</p>
      </div>
    </div>
  );
}
