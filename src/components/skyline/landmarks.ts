/**
 * Frankfurt's landmark towers as low-poly silhouettes.
 *
 * Every tower is an extruded footprint (`THREE.Shape` → `ExtrudeGeometry`), so
 * the shapes can be what the buildings really are — a rounded triangle with
 * bulging sides, a parallelogram, a twisted polygon — and the facade material
 * maps windows in world units across any of them. Each builder aims at the
 * features that make the tower recognisable at a glance from across the river,
 * not at architectural accuracy.
 */
import * as THREE from 'three';
import { COLORS, SCALE, type Landmark } from './skyline.config';
import { FLOOR, type FacadeStyle, type Facades } from './facades';

const { height: HM, footprint: FP } = SCALE;

export interface Kit {
  rand: () => number;
  facades: Facades;
  edge: THREE.LineBasicMaterial;
  roof: THREE.Material;
}

export interface Built {
  group: THREE.Group;
  /** height of the aviation light, scene units */
  top: number;
}

// ------------------------------------------------------------------ footprints

/** w × d rectangle, optionally with chamfered corners (fraction of the short side). */
export function rect(w: number, d: number, chamfer = 0): THREE.Shape {
  const c = Math.min(w, d) * chamfer;
  const x = w / 2;
  const z = d / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + c, -z);
  s.lineTo(x - c, -z);
  if (c) s.lineTo(x, -z + c);
  s.lineTo(x, z - c);
  if (c) s.lineTo(x - c, z);
  s.lineTo(-x + c, z);
  if (c) s.lineTo(-x, z - c);
  s.lineTo(-x, -z + c);
  if (c) s.lineTo(-x + c, -z);
  return s;
}

function ellipse(rx: number, rz: number): THREE.Shape {
  const s = new THREE.Shape();
  s.absellipse(0, 0, rx, rz, 0, Math.PI * 2, false, 0);
  return s;
}

/**
 * A regular polygon with rounded corners and sides bowed outwards — the
 * Commerzbank's footprint (n = 3, bulge > 0) or the Trianon's (bulge 0).
 */
function roundedPoly(n: number, side: number, corner: number, bulge: number, rot = 0): THREE.Shape {
  const R = side / (2 * Math.sin(Math.PI / n));
  const V = Array.from({ length: n }, (_, i) => {
    const a = rot + (i / n) * Math.PI * 2;
    return new THREE.Vector2(Math.cos(a) * R, Math.sin(a) * R);
  });
  const at = (i: number) => V[(i + n) % n];
  const A = (i: number) => at(i).clone().lerp(at(i - 1), corner);
  const B = (i: number) => at(i).clone().lerp(at(i + 1), corner);
  const s = new THREE.Shape();
  s.moveTo(B(0).x, B(0).y);
  for (let i = 0; i < n; i++) {
    const b = B(i);
    const a = A(i + 1);
    const mid = b.clone().add(a).multiplyScalar(0.5);
    const out = mid.clone().normalize().multiplyScalar(bulge * side);
    s.quadraticCurveTo(mid.x + out.x, mid.y + out.y, a.x, a.y);
    const v = at(i + 1);
    const nb = B(i + 1);
    s.quadraticCurveTo(v.x, v.y, nb.x, nb.y);
  }
  return s;
}

function parallelogram(w: number, d: number, skew: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 - skew, -d / 2);
  s.lineTo(w / 2 - skew, -d / 2);
  s.lineTo(w / 2 + skew, d / 2);
  s.lineTo(-w / 2 + skew, d / 2);
  s.closePath();
  return s;
}

function poly(points: [number, number][]): THREE.Shape {
  return new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)));
}

// ------------------------------------------------------------------ geometry

/** Extrude a footprint upwards. Group 0 = caps (roof), group 1 = walls. */
function extrude(shape: THREE.Shape, h: number, steps = 1): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, steps, curveSegments: 20 });
  // Shape is drawn in x/y; rotating maps depth → +y and shape-y → -z.
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Twist (radians at the top) and/or taper (scale at the top) a tower. */
function deform(g: THREE.BufferGeometry, h: number, twist: number, taper = 1) {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const k = Math.min(1, Math.max(0, y / h));
    const a = twist * k;
    const s = 1 + (taper - 1) * k;
    const x = p.getX(i) * s;
    const z = p.getZ(i) * s;
    p.setXYZ(i, x * Math.cos(a) - z * Math.sin(a), y, x * Math.sin(a) + z * Math.cos(a));
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}

export class LandmarkBuilder {
  constructor(private kit: Kit) {}

  private withEdges(mesh: THREE.Mesh, angle = 30) {
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, angle), this.kit.edge));
    return mesh;
  }

  /** A tower section: footprint extruded `h` high, standing at `y`. */
  section(
    shape: THREE.Shape,
    h: number,
    style: FacadeStyle,
    y = 0,
    opts: { twist?: number; taper?: number; roof?: THREE.Material } = {},
  ) {
    const deformed = opts.twist || (opts.taper && opts.taper !== 1);
    const g = extrude(shape, h, deformed ? 12 : 1);
    if (deformed) deform(g, h, opts.twist ?? 0, opts.taper ?? 1);
    g.translate(0, y, 0);
    return this.withEdges(new THREE.Mesh(g, [opts.roof ?? this.kit.roof, this.kit.facades.get(style)]));
  }

  /** A plain solid in one material (roofs, spires, crowns). */
  solid(g: THREE.BufferGeometry, material: THREE.Material, edges = true) {
    const m = new THREE.Mesh(g, material);
    return edges ? this.withEdges(m) : m;
  }

  /** Plant, lift motors and the odd mast on a flat roof. */
  rooftop(group: THREE.Group, w: number, d: number, y: number) {
    const n = 1 + Math.floor(this.kit.rand() * 3);
    for (let i = 0; i < n; i++) {
      const bw = w * (0.18 + this.kit.rand() * 0.3);
      const bd = d * (0.18 + this.kit.rand() * 0.3);
      const bh = 0.25 + this.kit.rand() * 0.5;
      const g = new THREE.BoxGeometry(bw, bh, bd);
      g.translate((this.kit.rand() - 0.5) * (w - bw) * 0.8, y + bh / 2, (this.kit.rand() - 0.5) * (d - bd) * 0.8);
      group.add(this.solid(g, this.kit.roof));
    }
  }

  private antenna(h: number, y: number, striped = false) {
    const g = new THREE.Group();
    const segs = striped ? 6 : 1;
    for (let i = 0; i < segs; i++) {
      const sh = h / segs;
      const r0 = 0.2 * (1 - (i / segs) * 0.7);
      const r1 = 0.2 * (1 - ((i + 1) / segs) * 0.7);
      const geo = new THREE.CylinderGeometry(r1, r0, sh, 6);
      geo.translate(0, y + sh * i + sh / 2, 0);
      const colour = striped && i % 2 === 0 ? 0x8a2a2a : 0x8a96b0;
      g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.15 })));
    }
    return g;
  }

  /** A glowing line around a footprint — a lit crown. */
  private crownLine(shape: THREE.Shape, y: number, colour: number, scale = 1) {
    const pts = shape.getPoints(24).map((p) => new THREE.Vector3(p.x * scale, y, -p.y * scale));
    return new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.9 }),
    );
  }

  /** A generic mid-rise office tower for the banking district. */
  generic(w: number, d: number, h: number, style: FacadeStyle): Built {
    const group = new THREE.Group();
    const chamfer = this.kit.rand() < 0.4 ? 0.12 + this.kit.rand() * 0.15 : 0;
    if (this.kit.rand() < 0.35) {
      group.add(this.section(rect(w, d, chamfer), h * 0.82, style));
      group.add(this.section(rect(w * 0.78, d * 0.78, chamfer), h * 0.18, style, h * 0.82));
      this.rooftop(group, w * 0.78, d * 0.78, h);
    } else {
      group.add(this.section(rect(w, d, chamfer), h, style));
      this.rooftop(group, w, d, h);
    }
    return { group, top: h };
  }

  build(lm: Landmark): Built {
    const group = new THREE.Group();
    const H = lm.h * HM;
    const w = lm.w * FP;
    const d = (lm.d ?? lm.w) * FP;
    let top = H;
    const add = (...o: THREE.Object3D[]) => group.add(...o);

    switch (lm.shape) {
      case 'messeturm': {
        // Red granite shaft, a round drum, and the lit pencil-point pyramid.
        add(this.section(rect(w * 1.3, w * 1.3, 0.1), H * 0.05, 'stoneRed'));
        add(this.section(rect(w, w, 0.14), H * 0.8, 'stoneRed'));
        add(this.section(ellipse(w * 0.47, w * 0.47), H * 0.07, 'stoneRed', H * 0.8));
        const pyr = new THREE.ConeGeometry(w * 0.47 * Math.SQRT2 * 0.78, H * 0.13, 4);
        pyr.rotateY(Math.PI / 4);
        pyr.translate(0, H * 0.87 + H * 0.065, 0);
        add(
          this.solid(
            pyr,
            new THREE.MeshLambertMaterial({ color: 0x3a2219, emissive: 0xffb36b, emissiveIntensity: 0.3 }),
          ),
        );
        break;
      }
      case 'commerz': {
        // Rounded triangle with bowed sides; sky gardens as lit green bands;
        // the three corner cores stand proud of the roof; mast with yellow lights.
        const shape = roundedPoly(3, w, 0.16, 0.07, Math.PI / 2);
        const gardens = [0.24, 0.47, 0.7];
        let y = 0;
        for (const gy of [...gardens, 1]) {
          const segTop = H * gy - (gy < 1 ? H * 0.025 : 0);
          add(this.section(shape, segTop - y, 'glass', y));
          if (gy < 1) {
            const band = extrude(roundedPoly(3, w * 0.9, 0.16, 0.07, Math.PI / 2), H * 0.025);
            band.translate(0, segTop, 0);
            add(
              this.solid(
                band,
                new THREE.MeshLambertMaterial({ color: 0x0f2a20, emissive: 0x5fd39a, emissiveIntensity: 0.35 }),
                false,
              ),
            );
            y = segTop + H * 0.025;
          }
        }
        const R = w / Math.sqrt(3);
        for (let i = 0; i < 3; i++) {
          const a = Math.PI / 2 + (i / 3) * Math.PI * 2;
          const core = this.section(rect(w * 0.16, w * 0.16, 0.3), H * 0.05, 'stoneGrey', H);
          core.position.set(Math.cos(a) * R * 0.72, 0, -Math.sin(a) * R * 0.72);
          add(core);
        }
        const a = (lm.antenna ?? 0) * HM;
        add(this.antenna(a, H * 1.05));
        add(this.crownLine(shape, H + 0.05, 0xffd25a, 0.98));
        top = H * 1.05 + a;
        break;
      }
      case 'maintower': {
        // Round glass tower, a stone block beside it, red/white mast, lit crown.
        const r = w / 2;
        add(this.section(ellipse(r, r), H, 'glass'));
        const block = this.section(rect(w * 0.95, w * 0.62, 0), H * 0.8, 'stoneGrey');
        block.position.set(r * 0.85, 0, -r * 0.2);
        add(block);
        add(this.section(ellipse(r * 0.7, r * 0.7), H * 0.03, 'stoneGrey', H));
        add(this.crownLine(ellipse(r, r), H - 0.3, 0xff6b5a));
        const a = (lm.antenna ?? 0) * HM;
        add(this.antenna(a, H * 1.03, true));
        top = H * 1.03 + a;
        break;
      }
      case 'westend': {
        // Pale stone shaft under the crown: a tilted ring of lit fins.
        add(this.section(rect(w, w * 0.92, 0.06), H * 0.9, 'stoneGrey'));
        const crown = new THREE.Group();
        const finMat = new THREE.MeshLambertMaterial({ color: 0x1c2333, emissive: 0x9fc8ff, emissiveIntensity: 0.1 });
        const fins = 16;
        for (let i = 0; i < fins; i++) {
          const a = (i / fins) * Math.PI * 2;
          const geo = new THREE.BoxGeometry(0.1, H * 0.11, 0.35);
          const fin = new THREE.Mesh(geo, finMat);
          fin.position.set(Math.cos(a) * w * 0.64, 0, Math.sin(a) * w * 0.64);
          fin.rotation.y = -a;
          crown.add(fin);
        }
        const ringPts = Array.from({ length: 49 }, (_, i) => {
          const a = (i / 48) * Math.PI * 2;
          return new THREE.Vector3(Math.cos(a) * w * 0.64, H * 0.055, Math.sin(a) * w * 0.64);
        });
        crown.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(ringPts),
            new THREE.LineBasicMaterial({ color: 0xbfe1ff, transparent: true, opacity: 0.8 }),
          ),
        );
        crown.position.y = H * 0.94;
        crown.rotation.x = -0.16;
        add(crown);
        top = H * 1.0;
        break;
      }
      case 'twins': {
        // "Soll und Haben": two mirror-glass parallelograms, point-symmetric.
        for (const k of [-1, 1]) {
          const t = this.section(parallelogram(w, d, d * 0.35), H, 'mirror');
          t.position.set(k * w * 0.62, 0, -k * d * 0.55);
          if (k > 0) t.rotation.y = Math.PI;
          add(t);
        }
        break;
      }
      case 'trianon': {
        // Triangle with cut corners; the head flares out and glows.
        const shape = roundedPoly(3, w, 0.13, 0, -Math.PI / 2);
        add(this.section(shape, H * 0.84, 'glass'));
        add(this.section(shape, H * 0.16, 'glassLight', H * 0.84, { taper: 1.16 }));
        add(this.crownLine(shape, H + 0.05, 0xbfe1ff, 1.16));
        break;
      }
      case 'opernturm': {
        add(this.section(rect(w, d, 0.04), H * 0.86, 'stoneGrey'));
        add(this.section(rect(w * 0.88, d * 0.82, 0.04), H * 0.14, 'stoneGrey', H * 0.86));
        this.rooftop(group, w * 0.88, d * 0.82, H);
        break;
      }
      case 'omni': {
        // The hip swing: the middle floors swing out of line, then back.
        add(this.section(rect(w, d), H * 0.42, 'glass'));
        const swing: [number, number][] = [
          [0.06, 0.05], [0.16, 0.12], [0.24, 0.16], [0.16, 0.12], [0.06, 0.05],
        ];
        swing.forEach(([ox, oz], i) => {
          const slab = this.section(rect(w, d), H * 0.05, 'glass', H * (0.42 + i * 0.05));
          slab.position.set(w * ox, 0, d * oz);
          add(slab);
        });
        add(this.section(rect(w, d), H * 0.33, 'glass', H * 0.67));
        this.rooftop(group, w, d, H);
        break;
      }
      case 'four': {
        const towers: [number, number, number][] = [
          [233, -0.75, -0.6],
          [178, 0.75, -0.75],
          [120, -0.8, 0.8],
          [100, 0.8, 0.7],
        ];
        add(this.section(rect(w * 3.2, w * 3.0, 0.05), 0.9, 'office'));
        towers.forEach(([hm, ox, oz], i) => {
          const t = this.section(rect(w, w * 0.9, 0.12), hm * HM, i === 0 ? 'glassLight' : 'glass');
          t.position.set(ox * w, 0, oz * w);
          add(t);
        });
        break;
      }
      case 'tower185': {
        const podium = this.section(rect(w * 2.2, d * 2.0, 0.05), H * 0.16, 'stoneGrey');
        podium.position.z = -d * 0.5;
        add(podium);
        add(this.section(rect(w, d, 0.05), H, 'glass'));
        this.rooftop(group, w, d, H);
        break;
      }
      case 'skyper':
        add(this.section(ellipse(w / 2, d / 2), H, 'glassLight'));
        add(this.section(ellipse(w * 0.4, d * 0.4), H * 0.03, 'stoneGrey', H));
        break;
      case 'silberturm':
        add(this.section(rect(w, d, 0.28), H, 'glassLight'));
        this.rooftop(group, w * 0.7, d * 0.7, H);
        break;
      case 'eurotower':
        add(this.section(rect(w, d), H, 'mirror'));
        this.rooftop(group, w, d, H);
        break;
      case 'gallileo':
        add(this.section(rect(w, d, 0.05), H * 0.9, 'glass'));
        add(this.section(rect(w * 0.8, d * 0.8, 0.05), H * 0.1, 'glass', H * 0.9));
        break;
      case 'japan': {
        // Red granite, crowned by a wide, flat, overhanging roof.
        add(this.section(rect(w, d, 0.05), H * 0.95, 'stoneRed'));
        add(this.section(rect(w * 0.4, d * 0.4), H * 0.05, 'stoneRed', H * 0.95));
        const roof = new THREE.BoxGeometry(w * 1.45, H * 0.025, d * 1.45);
        roof.translate(0, H * 0.985, 0);
        add(this.solid(roof, new THREE.MeshLambertMaterial({ color: 0x1d2433, emissive: 0xffd49a, emissiveIntensity: 0.06 })));
        break;
      }
      case 'taunus':
        add(this.section(rect(w, d, 0.1), H, 'glass'));
        this.rooftop(group, w, d, H);
        break;
      case 'grand':
        add(this.section(rect(w, d, 0.35), H, 'glassLight'));
        break;
      case 'dom': {
        // Floodlit red sandstone: nave and transept under pitched roofs, the
        // west tower in stages, the spire.
        const stone = new THREE.MeshLambertMaterial({ color: 0x2a1712, emissive: 0xff9a5a, emissiveIntensity: 0.05 });
        const roof = new THREE.MeshLambertMaterial({ color: 0x1f2a3a });
        const nave = (len: number, wid: number, hgt: number, x: number, alongX: boolean) => {
          const body = new THREE.BoxGeometry(alongX ? len : wid, hgt, alongX ? wid : len);
          body.translate(x, hgt / 2, 0);
          add(this.solid(body, stone));
          const gable = new THREE.ExtrudeGeometry(
            poly([[-wid / 2, 0], [wid / 2, 0], [0, wid * 0.45]]),
            { depth: len, bevelEnabled: false },
          );
          gable.translate(0, 0, -len / 2);
          if (alongX) gable.rotateY(Math.PI / 2);
          gable.translate(x, hgt, 0);
          add(this.solid(gable, roof));
        };
        nave(55 * FP, 22 * FP, 28 * HM, -42 * FP, true);
        nave(50 * FP, 22 * FP, 26 * HM, -48 * FP, false);
        const t1 = new THREE.BoxGeometry(w, H * 0.5, w);
        t1.translate(0, H * 0.25, 0);
        add(this.solid(t1, stone));
        const t2 = extrude(rect(w * 0.82, w * 0.82, 0.3), H * 0.2);
        t2.translate(0, H * 0.5, 0);
        add(this.solid(t2, stone));
        const dome = new THREE.CylinderGeometry(w * 0.2, w * 0.38, H * 0.08, 8);
        dome.translate(0, H * 0.74, 0);
        add(this.solid(dome, stone));
        const spire = new THREE.ConeGeometry(w * 0.2, H * 0.22, 8);
        spire.translate(0, H * 0.78 + H * 0.11, 0);
        add(this.solid(spire, stone));
        break;
      }
      case 'ezb': {
        // Two polygonal towers with a hyperbolic twist, glass atrium between,
        // the Großmarkthalle in front with its row of shell vaults.
        const foot = poly([
          [-w * 0.5, -d * 0.5],
          [w * 0.35, -d * 0.62],
          [w * 0.55, d * 0.1],
          [w * 0.4, d * 0.55],
          [-w * 0.45, d * 0.45],
        ]);
        const a = this.section(foot, H, 'glass', 0, { twist: 0.22 });
        a.position.x = -w * 0.7;
        const b = this.section(foot, H * 0.88, 'glass', 0, { twist: -0.18 });
        b.position.x = w * 0.7;
        b.rotation.y = Math.PI;
        add(a, b);
        const atrium = new THREE.BoxGeometry(w * 0.7, H * 0.82, d * 0.7);
        atrium.translate(0, H * 0.41, 0);
        add(
          this.solid(
            atrium,
            new THREE.MeshPhongMaterial({
              color: 0x1a2b4a, emissive: 0x9fc8ff, emissiveIntensity: 0.12, transparent: true, opacity: 0.55,
              shininess: 90,
            }),
          ),
        );
        const hallW = 220 * FP;
        const hallD = 50 * FP;
        const hallH = 2.4;
        const hall = this.section(rect(hallW, hallD), hallH, 'office');
        hall.position.z = d * 1.9;
        add(hall);
        const vaults = 15;
        const vaultMat = new THREE.MeshLambertMaterial({ color: 0x2a3346, side: THREE.DoubleSide });
        for (let i = 0; i < vaults; i++) {
          const vw = hallW / vaults;
          const v = new THREE.CylinderGeometry(vw / 2, vw / 2, hallD, 10, 1, true, -Math.PI / 2, Math.PI);
          v.rotateX(Math.PI / 2);
          v.scale(1, 0.55, 1);
          v.translate(-hallW / 2 + vw * (i + 0.5), hallH, d * 1.9);
          add(this.solid(v, vaultMat, false));
        }
        break;
      }
    }

    group.position.set(lm.x * SCALE.km, 0, lm.z * SCALE.km);
    group.rotation.y = lm.rot ?? 0;
    return { group, top };
  }
}

/** Floors to scene height. */
export const floors = (n: number) => n * FLOOR;

export { COLORS };
