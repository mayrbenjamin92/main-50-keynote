/**
 * Night facades: one window texture and one material per facade style.
 *
 * Realism comes from three things here:
 *  - **scale** — a window bay is ~4 m and a floor ~3.8 m, the same everywhere,
 *    because the texture is mapped in *world* units (see `worldUv`), not stretched
 *    over each face;
 *  - **offices light up in clusters** — a lit floor has one or two lit runs of
 *    windows (a team still at work), a dark floor a few stragglers, rather than
 *    random pixels or whole bright bands;
 *  - **glass reads as glass** — curtain walls carry a faint blue panel grid even
 *    where dark, and a Phong sheen catches the moon.
 */
import * as THREE from 'three';

/** Scene units per window bay / per floor. Shared with the city generator. */
export const BAY = 0.34;
export const FLOOR = 0.5;
const COLS = 16;
const ROWS = 32;
const CELL = 24;

export type FacadeStyle =
  | 'glass'
  | 'glassLight'
  | 'mirror'
  | 'stoneRed'
  | 'stoneGrey'
  | 'office'
  | 'residential'
  | 'oldtown'
  | 'ours';

interface StyleDef {
  color: number;
  shininess: number;
  specular: number;
  kind: 'curtain' | 'punched' | 'small';
  /** colour of the glass panel / unlit window */
  panel: string;
  panelAlpha: number;
  /** probability a whole floor is lit, and of a lone lit window on a dark floor */
  floorLit: number;
  scatter: number;
  palette: string[];
}

const OFFICE = ['#eef4ff', '#dce9ff', '#fff6e0', '#e4f0ff'];
const WARM = ['#ffd49a', '#ffe2b4', '#ffc77a', '#fff0d0'];

const STYLES: Record<FacadeStyle, StyleDef> = {
  glass: {
    color: 0x13233d, shininess: 70, specular: 0x3a4f78, kind: 'curtain',
    panel: '#1d3560', panelAlpha: 0.38, floorLit: 0.5, scatter: 0.08, palette: OFFICE,
  },
  glassLight: {
    color: 0x1b2b45, shininess: 80, specular: 0x55698f, kind: 'curtain',
    panel: '#2a4570', panelAlpha: 0.42, floorLit: 0.38, scatter: 0.06, palette: OFFICE,
  },
  mirror: {
    color: 0x0c172a, shininess: 110, specular: 0x6f86b8, kind: 'curtain',
    panel: '#16294a', panelAlpha: 0.5, floorLit: 0.18, scatter: 0.04, palette: OFFICE,
  },
  stoneRed: {
    color: 0x2c1813, shininess: 8, specular: 0x111111, kind: 'punched',
    panel: '#3a2a2a', panelAlpha: 0.18, floorLit: 0.32, scatter: 0.12, palette: WARM,
  },
  stoneGrey: {
    color: 0x232a37, shininess: 8, specular: 0x111111, kind: 'punched',
    panel: '#3a4a6a', panelAlpha: 0.16, floorLit: 0.35, scatter: 0.1, palette: OFFICE,
  },
  office: {
    color: 0x151d2d, shininess: 14, specular: 0x1a2233, kind: 'punched',
    panel: '#3a4a6a', panelAlpha: 0.14, floorLit: 0.22, scatter: 0.1, palette: [...OFFICE, ...WARM],
  },
  residential: {
    color: 0x171c28, shininess: 4, specular: 0x0c0c0c, kind: 'small',
    panel: '#3a4560', panelAlpha: 0.12, floorLit: 0, scatter: 0.26, palette: WARM,
  },
  oldtown: {
    color: 0x1e1b20, shininess: 4, specular: 0x0c0c0c, kind: 'small',
    panel: '#4a4050', panelAlpha: 0.12, floorLit: 0, scatter: 0.3, palette: WARM,
  },
  ours: {
    color: 0x14203a, shininess: 70, specular: 0x3a4f78, kind: 'curtain',
    panel: '#3a2a20', panelAlpha: 0.4, floorLit: 0.95, scatter: 0.45,
    palette: ['#ffb070', '#ffc890', '#ffe2b8', '#ff9a50'],
  },
};

function drawFacade(def: StyleDef, rand: () => number) {
  const c = document.createElement('canvas');
  c.width = COLS * CELL;
  c.height = ROWS * CELL;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);

  for (let row = 0; row < ROWS; row++) {
    const floorOn = rand() < def.floorLit;
    const floorColour = def.palette[Math.floor(rand() * def.palette.length)];
    const floorLevel = 0.45 + rand() * 0.4;
    // A lit floor is lit in runs, not wall to wall.
    const lit = new Array<boolean>(COLS).fill(false);
    if (floorOn) {
      const runs = 1 + Math.floor(rand() * 2);
      for (let r = 0; r < runs; r++) {
        const start = Math.floor(rand() * COLS);
        const len = 2 + Math.floor(rand() * 7);
        for (let k = 0; k < len; k++) lit[(start + k) % COLS] = true;
      }
    }
    for (let col = 0; col < COLS; col++) {
      const on = lit[col] ? rand() < 0.9 : rand() < def.scatter;
      const x = col * CELL;
      const y = row * CELL;
      let rect: [number, number, number, number];
      if (def.kind === 'curtain') rect = [x + 1, y + 2, CELL - 2, CELL - 6];
      else if (def.kind === 'punched') rect = [x + 6, y + 5, CELL - 12, CELL - 10];
      else rect = [x + 7, y + 7, CELL - 14, CELL - 12];

      g.globalAlpha = def.panelAlpha;
      g.fillStyle = def.panel;
      g.fillRect(...rect);
      if (on) {
        g.globalAlpha = Math.min(1, (lit[col] ? floorLevel : 0.4 + rand() * 0.5) * (0.8 + rand() * 0.2));
        g.fillStyle = lit[col] ? floorColour : def.palette[Math.floor(rand() * def.palette.length)];
        g.fillRect(...rect);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Map the emissive (window) texture by world position: `u` runs along the face,
 * `v` is height above ground, so every building gets windows of the same size
 * and floors line up with the ground. A hash of the object's position shifts the
 * pattern so no two buildings share a lit-window layout. Works for instanced
 * meshes too.
 */
function worldUv(material: THREE.Material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      /* glsl */ `#include <uv_vertex>
#ifdef USE_EMISSIVEMAP
{
  mat4 fm = modelMatrix;
  #ifdef USE_INSTANCING
    fm = modelMatrix * instanceMatrix;
  #endif
  vec4 fw = fm * vec4( position, 1.0 );
  vec3 fn = normalize( mat3( fm ) * normal );
  vec3 fo = fm[3].xyz;
  float fh = fract( sin( dot( fo.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  float fu = dot( fw.xz, vec2( -fn.z, fn.x ) );
  vEmissiveMapUv = vec2( fu / ${(BAY * COLS).toFixed(4)} + fh * 7.0,
                         fw.y / ${(FLOOR * ROWS).toFixed(4)} + floor( fh * 97.0 ) / ${ROWS.toFixed(1)} );
}
#endif`,
    );
  };
}

export class Facades {
  private materials = new Map<FacadeStyle, THREE.MeshPhongMaterial>();

  constructor(private rand: () => number) {}

  /** The shared material for a style. Faces must be mapped in world units. */
  get(style: FacadeStyle): THREE.MeshPhongMaterial {
    let m = this.materials.get(style);
    if (!m) {
      const def = STYLES[style];
      m = new THREE.MeshPhongMaterial({
        color: def.color,
        specular: def.specular,
        shininess: def.shininess,
        emissive: 0xffffff,
        emissiveMap: drawFacade(def, this.rand),
        emissiveIntensity: 1,
      });
      worldUv(m);
      this.materials.set(style, m);
    }
    return m;
  }
}
