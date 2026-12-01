/**
 * Was die Stadt hinter einer Folie zeigt, abgeleitet aus der Foliennummer
 * (Owner 2026-11-10: dieselbe Szene immer im Hintergrund, der Turm wächst mit
 * dem Talk).
 *
 *   -1        Opening              die ganze Skyline, Bildmitte, kein Scrim
 *    0        Intro                die ganze Skyline, Bildmitte
 *    1, 1.x   Abschnitt A          das leere Grundstück, rechts im Bild
 *    2, 2.0.x Opener B             Bauplan und Kräne, noch kein Stockwerk
 *    2.N.*    Bereich N            eine Stufe des Turms pro Bereich
 *    3, 3.0.x Ende                 Licht an, Kräne weg, Kamera zurück zur Skyline
 *    3.1      Schluss              Helikopterflug: die Kamera kreist um unseren Turm,
 *                                  Turm rechts, Text links (Owner 2026-11-15)
 *
 * Der Turm wächst um eine Stufe pro Bereich, nicht pro Folie (Owner 2026-11-10:
 * das ganze Produktmanagement `2.1.x` ist eine Stufe). Die Stufen zählen die
 * Bereiche, die es im Deck gibt: Ist eine Nummer frei (seit 2026-11-10 die `2.2`),
 * springt der Turm nicht, und beim letzten Bereich steht er ganz.
 *
 * Die Steps und Shots sind die der Szene (`components/skyline/SkylineScene.ts`,
 * `SHOTS` in `skyline.config.ts`). Folien mit demselben Shot bewegen die Kamera
 * nicht; beim nächsten Bereich wächst nur der Turm.
 */
import type { Progress } from '@/components/skyline/SkylineScene';

export interface SceneCue {
  /** Szenen-Step, legt Shot und Grundwerte fest. */
  step: number;
  /** Abweichende Werte, z. B. wie weit der Turm steht. */
  progress?: Partial<Progress>;
  /** Wo das Ziel der Kamera quer über dem Bild steht, 0..1 von links. */
  frameX: number;
  /** Abdunkelung links und unten, damit Text über der Stadt lesbar bleibt. */
  scrim: boolean;
  /** Die Kamera kreist um das Ziel des Shots (nur der Schluss). */
  orbit?: boolean;
}

/** Baustelle rechts, Text links (Owner 2026-11-10). */
const SIDE = 0.7;

/**
 * Die Szene für eine Folie. `areas` sind die Bereichsnummern in Abschnitt B, die
 * es im Deck gibt (`areasOf`), aufsteigend.
 */
export function cueFor(order: number[], areas: number[]): SceneCue {
  const [section, area = 0] = order;
  if (section < 0) return { step: 0, frameX: 0.5, scrim: false };
  if (section === 0) return { step: 0, frameX: 0.5, scrim: true };
  if (section === 1) return { step: 1, frameX: SIDE, scrim: true };
  if (section === 2) {
    const stage = areas.filter((a) => a <= area).length;
    const built = areas.length ? stage / areas.length : 0;
    return { step: 3, progress: { build: built, cranes: 1 }, frameX: SIDE, scrim: true };
  }
  // `3.1` ist `[3, 1]`, die Folien `3.0.x` haben hier eine 0.
  if (area >= 1) return { step: 5, frameX: SIDE, scrim: true, orbit: true };
  return { step: 4, frameX: 0.5, scrim: true };
}

/** Die Bereiche in Abschnitt B (`2.N…` mit N ≥ 1), aus den Nummern aller Folien. */
export function areasOf(orders: number[][]): number[] {
  const areas = new Set<number>();
  for (const [section, area = 0] of orders) if (section === 2 && area >= 1) areas.add(area);
  return [...areas].sort((a, b) => a - b);
}
