/**
 * Abschnittsübergänge über der Stadt. Specs: `slides/skyline-grundlagen.md` und
 * `slides/skyline-ki-natives-sdlc.md`.
 *
 * Die Stadt steht hinter dem ganzen Deck (`../SkylineBackdrop.tsx`, Owner
 * 2026-11-10). Bei der Ankunft gibt das Deck den Cue des Abschnitts weiter
 * (`../sceneCues.ts`), und die Kamera fliegt: bei „Grundlagen“ von der ganzen
 * Stadt auf das leere, abgesteckte Grundstück (das Fundament, bevor gebaut
 * wird), bei „KI-natives SDLC“ vom Grundstück zur Baustelle mit Bauplan und
 * Kränen. Das Grundstück steht dabei rechts im Bild, die Frage links.
 *
 * Die Folie selbst zeigt nur die Frage, die Antwort kommt gesprochen. Die Frage
 * blendet nach der Fahrt ein; während der Fahrt bleibt die Stadt ohne Scrim, er
 * kommt mit der Frage. Rückwärts oder mit reduced motion steht alles sofort da.
 *
 * `makeSkylineSection` baut beide Folien aus einer Konfiguration.
 */
import { useContext, useEffect, useState } from 'react';
import { useReducedMotion } from '@/keynote/useReducedMotion';
import { BackdropContext } from '../SkylineBackdrop';
import type { ReactSlideProps, SlideMeta } from './types';

interface SectionConfig {
  id: string;
  /** Abschnittsbuchstabe, z. B. `A`. */
  letter: string;
  /** Abschnittsname, steht klein über der Frage. */
  name: string;
  /** Die Frage ohne Fragezeichen; das Fragezeichen setzt die Folie in der Akzentfarbe. */
  question: string;
  time: string;
}

/** So lange läuft die Kamerafahrt, bevor die Frage einblendet. */
const TITLE_DELAY_MS = 900;

function makeSkylineSection(config: SectionConfig) {
  const meta: SlideMeta = {
    id: config.id,
    eyebrow: `Abschnitt ${config.letter}`,
    title: config.name,
    time: config.time,
    chrome: false,
    layout: 'full',
    className: 'slide--skyline',
  };

  function SkylineSection({ active, register }: ReactSlideProps) {
    const backdrop = useContext(BackdropContext);
    const reducedMotion = useReducedMotion();
    const [titleOn, setTitleOn] = useState(false);
    const [quiet, setQuiet] = useState(false);

    useEffect(() => {
      register({
        steps: 1,
        onEnter: (dir) => {
          // Vorwärts fliegt die Kamera; der Scrim wartet auf die Frage.
          const flying = dir > 0 && !reducedMotion && !backdrop.current?.failed;
          setQuiet(!flying);
          if (flying) backdrop.current?.setScrim(false);
        },
      });
    }, [register, backdrop, reducedMotion]);

    useEffect(() => {
      if (!active) {
        setTitleOn(false);
        return;
      }
      if (quiet) {
        setTitleOn(true);
        return;
      }
      const t = window.setTimeout(() => setTitleOn(true), TITLE_DELAY_MS);
      return () => window.clearTimeout(t);
    }, [active, quiet]);

    useEffect(() => {
      if (active && titleOn) backdrop.current?.setScrim(true);
    }, [active, titleOn, backdrop]);

    return (
      <div className="skyline skyline--over">
        <div className={`skyline-title skyline-title--side ${titleOn ? 'is-on' : ''}`}>
          <p className="skyline-eyebrow">
            Abschnitt {config.letter} · {config.name}
          </p>
          <h1>
            {config.question}
            <em>?</em>
          </h1>
        </div>
      </div>
    );
  }

  return { meta, Component: SkylineSection };
}

export const grundlagen = makeSkylineSection({
  id: 'skyline-grundlagen',
  letter: 'A',
  name: 'Grundlagen',
  question: 'Auf welchem Fundament bauen wir',
  time: '~0.25 min',
});

export const kiNativesSdlc = makeSkylineSection({
  id: 'skyline-ki-natives-sdlc',
  letter: 'B',
  name: 'KI-natives SDLC',
  question: 'Wie bauen wir damit heute Software',
  time: '~0.25 min',
});
