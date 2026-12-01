/**
 * Data for the Frankfurt skyline scene: the landmarks, the river, our plot, the
 * camera shots and the palette.
 *
 * Positions are approximate kilometres on a local grid (x = east, z = south),
 * read off a map by eye — good enough to be recognised, not a survey. Heights
 * are the published roof heights in metres `[verify]` before anyone quotes them.
 * The scene exaggerates height relative to the ground (see `SCALE`) so the
 * towers read as a skyline from an isometric camera.
 */

export const SCALE = {
  /** Scene units per kilometre on the ground. */
  km: 40,
  /** Scene units per metre of height. */
  height: 0.13,
  /** Scene units per metre of footprint (wider than true, so towers read). */
  footprint: 0.075,
};

export type Shape =
  | 'messeturm'
  | 'commerz'
  | 'maintower'
  | 'westend'
  | 'twins'
  | 'trianon'
  | 'opernturm'
  | 'omni'
  | 'four'
  | 'tower185'
  | 'skyper'
  | 'silberturm'
  | 'eurotower'
  | 'gallileo'
  | 'japan'
  | 'taunus'
  | 'grand'
  | 'dom'
  | 'ezb';

export interface Landmark {
  name: string;
  /** km east */
  x: number;
  /** km south */
  z: number;
  /** roof height, metres */
  h: number;
  shape: Shape;
  /** footprint width / depth, metres */
  w: number;
  d?: number;
  /** rotation about the vertical, radians */
  rot?: number;
  /** antenna above the roof, metres */
  antenna?: number;
}

export const LANDMARKS: Landmark[] = [
  { name: 'Messeturm', x: -2.0, z: -0.1, h: 257, shape: 'messeturm', w: 41, rot: 0.1 },
  { name: 'Tower 185', x: -1.45, z: 0.25, h: 200, shape: 'tower185', w: 45, d: 26, rot: 0.3 },
  { name: 'Skyper', x: -1.15, z: 0.45, h: 154, shape: 'skyper', w: 42, d: 30, rot: 0.4 },
  { name: 'Westend Tower', x: -1.35, z: -0.15, h: 208, shape: 'westend', w: 40 },
  { name: 'Deutsche Bank', x: -1.0, z: -0.05, h: 155, shape: 'twins', w: 30, d: 22, rot: 0.25 },
  { name: 'Trianon', x: -1.1, z: 0.15, h: 186, shape: 'trianon', w: 50 },
  { name: 'Opernturm', x: -0.8, z: -0.3, h: 170, shape: 'opernturm', w: 45, d: 24, rot: -0.15 },
  { name: 'Omniturm', x: -0.55, z: -0.05, h: 190, shape: 'omni', w: 36, d: 30 },
  { name: 'FOUR', x: -0.68, z: 0.2, h: 233, shape: 'four', w: 26 },
  { name: 'Main Tower', x: -0.4, z: 0.1, h: 200, shape: 'maintower', w: 36, antenna: 40 },
  { name: 'Taunusturm', x: -0.75, z: 0.42, h: 170, shape: 'taunus', w: 34, d: 34, rot: 0.2 },
  { name: 'Commerzbank Tower', x: -0.2, z: 0.3, h: 259, shape: 'commerz', w: 60, antenna: 41 },
  { name: 'Silberturm', x: -1.0, z: 0.65, h: 166, shape: 'silberturm', w: 40, d: 40 },
  { name: 'Gallileo', x: -0.45, z: 0.5, h: 136, shape: 'gallileo', w: 30, d: 28 },
  { name: 'Eurotower', x: -0.22, z: 0.62, h: 148, shape: 'eurotower', w: 40, d: 22 },
  { name: 'Japan Center', x: -0.62, z: 0.64, h: 115, shape: 'japan', w: 30, d: 30 },
  { name: 'Grand Tower', x: -1.7, z: 0.5, h: 172, shape: 'grand', w: 34, d: 30 },
  { name: 'Kaiserdom', x: 0.35, z: 0.72, h: 95, shape: 'dom', w: 20 },
  { name: 'EZB', x: 1.9, z: 0.72, h: 185, shape: 'ezb', w: 30, d: 20 },
];

/** Centre line of the Main (km). Gentle bend, wider than true. */
export function riverZ(xKm: number): number {
  return 1.0 + 0.08 * Math.sin(xKm * 0.9 + 0.4);
}
export const RIVER_HALF_WIDTH_KM = 0.09;
export const RIVER_X_RANGE_KM: [number, number] = [-3.6, 3.6];
/** Bridges across the Main, km east. The second is the Eiserner Steg. */
export const BRIDGES_KM = [-1.3, 0.25, 0.75, 1.35, -0.55];

/** Our building site, km. Between the Dom and the EZB, facing the river. */
export const PLOT_KM = { x: 0.95, z: 0.52 };

/** Our tower: floors, floor height and footprint in scene units. */
export const BUILDING = {
  floors: 26,
  floorH: 1.0,
  width: 4.4,
  /** floors from this index up are set back */
  setbackFrom: 21,
  setbackWidth: 3.5,
};

export interface Shot {
  /** look-at point, scene units */
  target: [number, number, number];
  /** orthographic zoom (1 = whole city) */
  zoom: number;
  /** camera azimuth, degrees east of south */
  az: number;
  /** camera elevation, degrees */
  el: number;
}

const plotX = PLOT_KM.x * SCALE.km;
const plotZ = PLOT_KM.z * SCALE.km;

/** One camera shot per step of the slide. */
export const SHOTS: Shot[] = [
  { target: [-64, 20, 14], zoom: 1.2, az: 20, el: 17 },
  { target: [plotX, 5, plotZ], zoom: 3.0, az: 36, el: 33 },
  { target: [plotX, 12, plotZ], zoom: 2.2, az: 40, el: 28 },
  { target: [plotX - 2, 13, plotZ], zoom: 1.9, az: 32, el: 26 },
  { target: [-8, 13, 16], zoom: 1.15, az: 22, el: 19 },
  // The close (owner 2026-11-15): centred on our tower, close enough that the
  // banking district fills the frame around it while the camera circles.
  { target: [plotX, 14, plotZ], zoom: 1.55, az: 22, el: 22 },
];

/** Scene palette. Dark stage, cool city, one warm accent for "our" building. */
export const COLORS = {
  fog: 0x080e1a,
  ground: 0x0a111e,
  block: 0x111a2b,
  blockSouth: 0x0f1726,
  roof: 0x1a2740,
  tower: 0x0e1726,
  towerRoof: 0x182339,
  edge: 0x6f8fd8,
  river: 0x0b2238,
  bank: 0x3f7fbf,
  bridge: 0x2a3b5c,
  blueprint: 0x5ad1ff,
  accent: 0xff8a3d,
  crane: 0xffc14d,
  aviation: 0xff3b30,
  dom: 0x24140f,
  moon: 0xa9bcff,
  ambient: 0x41507a,
};
