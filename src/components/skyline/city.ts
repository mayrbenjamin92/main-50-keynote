/**
 * The ordinary city around the landmarks.
 *
 * Frankfurt is a European city, not a field of boxes: the blocks are perimeter
 * blocks (Blockrandbebauung) — a ring of buildings round a courtyard, streets
 * between them. Each district gets its own character:
 *
 *  - **banking district** — taller office blocks, flat roofs with plant, the odd
 *    mid-rise tower;
 *  - **Altstadt** inside the Wallanlagen — small, steep-roofed, warm-lit;
 *  - **Sachsenhausen** south of the Main — residential, pitched roofs;
 *  - everywhere else — five to seven storeys, mixed.
 *
 * Plus the Wallanlagen green belt, trees along the river, street lamps, and
 * cars moving along the main roads.
 *
 * Everything repeated is an `InstancedMesh`, so ten thousand building wings cost
 * a handful of draw calls.
 */
import * as THREE from 'three';
import { BRIDGES_KM, LANDMARKS, PLOT_KM, RIVER_HALF_WIDTH_KM, SCALE, riverZ } from './skyline.config';
import { FLOOR, type FacadeStyle } from './facades';
import type { Built, Kit, LandmarkBuilder } from './landmarks';

const KM = SCALE.km;
const CELL_KM = 0.12;
const STREET = 0.95; // scene units

type Zone = 'core' | 'oldtown' | 'south' | 'mixed';

const BANKING = { x: -0.85, z: 0.2 };
const WALL = { x: 0.05, z: 1.0, r: 0.86, width: 0.07 };

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function inWallanlagen(x: number, z: number) {
  const r = Math.hypot(x - WALL.x, z - WALL.z);
  return Math.abs(r - WALL.r) < WALL.width && z < riverZ(x) - RIVER_HALF_WIDTH_KM - 0.03;
}

function zoneOf(x: number, z: number): Zone {
  if (z > riverZ(x)) return 'south';
  if (Math.hypot(x - BANKING.x, z - BANKING.z) < 0.72) return 'core';
  if (Math.hypot(x - WALL.x, z - WALL.z) < WALL.r - WALL.width) return 'oldtown';
  return 'mixed';
}

interface Wing {
  x: number;
  z: number;
  rot: number;
  len: number;
  depth: number;
  h: number;
  style: 'office' | 'residential' | 'oldtown';
  pitched: boolean;
}

export interface City {
  update(dt: number): void;
}

export function buildCity(scene: THREE.Scene, kit: Kit, builder: LandmarkBuilder, glow: THREE.Texture): City {
  const { rand } = kit;
  const wings: Wing[] = [];
  const clutter: { x: number; z: number; y: number; s: number }[] = [];
  const trees: { x: number; z: number; s: number }[] = [];
  const lamps: number[] = [];
  const towers: Built[] = [];

  const blocked = (x: number, z: number, r: number) =>
    LANDMARKS.some((l) => Math.hypot(l.x - x, l.z - z) < r + (l.shape === 'ezb' ? 0.14 : 0.05)) ||
    Math.hypot(PLOT_KM.x - x, PLOT_KM.z - z) < r + 0.09;

  // ---- blocks ----------------------------------------------------------------
  for (let cx = -3.36; cx <= 3.36; cx += CELL_KM) {
    for (let cz = -1.08; cz <= 2.1; cz += CELL_KM) {
      const x = cx + (rand() - 0.5) * 0.012;
      const z = cz + (rand() - 0.5) * 0.012;
      const rz = riverZ(x);
      if (Math.abs(z - rz) < RIVER_HALF_WIDTH_KM + CELL_KM * 0.55) continue;
      if (blocked(x, z, CELL_KM * 0.55)) continue;

      // The city thins out towards the edges of the frame.
      const keep = smooth(3.3, 2.3, Math.abs(x)) * smooth(-1.1, -0.6, z) * smooth(2.1, 1.7, z);
      if (rand() > keep) continue;

      if (inWallanlagen(x, z)) {
        for (let i = 0; i < 9; i++) {
          trees.push({ x: x + (rand() - 0.5) * CELL_KM, z: z + (rand() - 0.5) * CELL_KM, s: 0.7 + rand() * 0.6 });
        }
        continue;
      }

      const zone = zoneOf(x, z);
      if (rand() < 0.05) {
        // A square or small park.
        for (let i = 0; i < 5; i++) {
          trees.push({ x: x + (rand() - 0.5) * CELL_KM * 0.7, z: z + (rand() - 0.5) * CELL_KM * 0.7, s: 0.6 + rand() * 0.5 });
        }
        addLamps(lamps, x, z);
        continue;
      }

      // Mid-rise towers in the banking district.
      if (zone === 'core' && rand() < 0.16) {
        const styles: FacadeStyle[] = ['glass', 'stoneGrey', 'mirror', 'glassLight', 'office'];
        const floorsN = 16 + Math.floor(rand() * 16);
        const t = builder.generic(
          2.2 + rand() * 1.4,
          2.0 + rand() * 1.2,
          floorsN * FLOOR,
          styles[Math.floor(rand() * styles.length)],
        );
        t.group.position.set(x * KM, 0, z * KM);
        t.group.rotation.y = (rand() - 0.5) * 0.3;
        towers.push(t);
      }

      const rot = (rand() - 0.5) * 0.12;
      const size = CELL_KM * KM - STREET;
      const depth = zone === 'core' ? 1.25 : zone === 'oldtown' ? 0.9 : 1.05;
      const [fMin, fMax] =
        zone === 'core' ? [7, 12] : zone === 'oldtown' ? [4, 6] : zone === 'south' ? [4, 5] : [5, 7];
      const style: Wing['style'] = zone === 'core' || zone === 'mixed' ? 'office' : zone === 'oldtown' ? 'oldtown' : 'residential';
      const pitchedChance = zone === 'oldtown' ? 0.9 : zone === 'south' ? 0.7 : zone === 'mixed' ? 0.25 : 0;
      const segMax = zone === 'oldtown' ? 4 : 3;

      // Four sides of a courtyard. N/S run the full width; E/W fit between them.
      const sides: [number, number, number, number][] = [
        [0, -(size - depth) / 2, size, 0],
        [0, (size - depth) / 2, size, 0],
        [-(size - depth) / 2, 0, size - 2 * depth, Math.PI / 2],
        [(size - depth) / 2, 0, size - 2 * depth, Math.PI / 2],
      ];
      for (const [ox, oz, len, along] of sides) {
        // Courtyards are sometimes open on one side.
        if (rand() < 0.08) continue;
        const segs = 1 + Math.floor(rand() * segMax);
        const segLen = len / segs;
        for (let s = 0; s < segs; s++) {
          const t = -len / 2 + segLen * (s + 0.5);
          // Along the side, in the cell's frame, then into the world.
          const lx = ox + (along ? 0 : t);
          const lz = oz + (along ? t : 0);
          const wx = x * KM + lx * Math.cos(rot) + lz * Math.sin(rot);
          const wz = z * KM - lx * Math.sin(rot) + lz * Math.cos(rot);
          const fl = fMin + Math.floor(rand() * (fMax - fMin + 1));
          const pitched = rand() < pitchedChance;
          wings.push({
            x: wx,
            z: wz,
            rot: rot + along,
            len: segLen - 0.04,
            depth,
            h: fl * FLOOR,
            style,
            pitched,
          });
          if (!pitched && rand() < 0.35) {
            clutter.push({ x: wx + (rand() - 0.5) * segLen * 0.5, z: wz + (rand() - 0.5) * depth * 0.4, y: fl * FLOOR, s: 0.25 + rand() * 0.35 });
          }
        }
      }
      addLamps(lamps, x, z);
    }
  }

  // ---- trees along both banks of the Main --------------------------------------
  for (let x = -3.3; x <= 3.3; x += 0.028) {
    for (const side of [-1, 1]) {
      if (rand() < 0.25) continue;
      const z = riverZ(x) + side * (RIVER_HALF_WIDTH_KM + 0.035 + rand() * 0.02);
      if (BRIDGES_KM.some((b) => Math.abs(b - x) < 0.03)) continue;
      trees.push({ x, z, s: 0.7 + rand() * 0.5 });
    }
  }

  // ---- meshes --------------------------------------------------------------------
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  for (const style of ['office', 'residential', 'oldtown'] as const) {
    const list = wings.filter((w) => w.style === style);
    const facade = kit.facades.get(style);
    const mesh = new THREE.InstancedMesh(box, [facade, facade, kit.roof, kit.roof, facade, facade], list.length);
    list.forEach((w, i) => {
      q.setFromAxisAngle(up, w.rot);
      m.compose(pos.set(w.x, 0, w.z), q, scl.set(w.len, w.h, w.depth));
      mesh.setMatrixAt(i, m);
    });
    scene.add(mesh);
  }

  // Pitched roofs: a gable prism along local x.
  const gable = new THREE.ExtrudeGeometry(
    new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]),
    { depth: 1, bevelEnabled: false },
  );
  gable.translate(0, 0, -0.5);
  gable.rotateY(Math.PI / 2);
  const pitched = wings.filter((w) => w.pitched);
  const roofMesh = new THREE.InstancedMesh(
    gable,
    new THREE.MeshLambertMaterial({ color: 0x232b3d, emissive: 0x0b1020 }),
    pitched.length,
  );
  pitched.forEach((w, i) => {
    q.setFromAxisAngle(up, w.rot);
    m.compose(pos.set(w.x, w.h, w.z), q, scl.set(w.len, w.depth * 0.55, w.depth));
    roofMesh.setMatrixAt(i, m);
  });
  scene.add(roofMesh);

  const clutterMesh = new THREE.InstancedMesh(box, kit.roof, clutter.length);
  clutter.forEach((c, i) => {
    m.compose(pos.set(c.x, c.y, c.z), q.identity(), scl.set(c.s * 1.6, c.s, c.s * 1.2));
    clutterMesh.setMatrixAt(i, m);
  });
  scene.add(clutterMesh);

  for (const t of towers) scene.add(t.group);

  const treeGeo = new THREE.IcosahedronGeometry(0.55, 0);
  const treeMesh = new THREE.InstancedMesh(
    treeGeo,
    new THREE.MeshLambertMaterial({ color: 0x14302a, emissive: 0x06120e }),
    trees.length,
  );
  trees.forEach((t, i) => {
    q.setFromAxisAngle(up, rand() * Math.PI);
    m.compose(pos.set(t.x * KM, 0.5 * t.s, t.z * KM), q, scl.set(t.s, t.s * 1.1, t.s));
    treeMesh.setMatrixAt(i, m);
  });
  scene.add(treeMesh);

  // ---- street lamps --------------------------------------------------------------
  const lampGeo = new THREE.BufferGeometry();
  lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
  scene.add(
    new THREE.Points(
      lampGeo,
      new THREE.PointsMaterial({
        map: glow,
        color: 0xffc77a,
        size: 3.2 * Math.min(window.devicePixelRatio, 2),
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    ),
  );

  // ---- traffic --------------------------------------------------------------------
  const roads: THREE.Vector3[][] = [];
  const bank = (side: number) => {
    const pts: THREE.Vector3[] = [];
    for (let x = -3.3; x <= 3.3; x += 0.1) {
      pts.push(new THREE.Vector3(x * KM, 0.25, (riverZ(x) + side * (RIVER_HALF_WIDTH_KM + 0.018)) * KM));
    }
    return pts;
  };
  roads.push(bank(-1), bank(1));
  for (const b of BRIDGES_KM) {
    roads.push([new THREE.Vector3(b * KM, 0.25, -1.0 * KM), new THREE.Vector3(b * KM, 0.45, riverZ(b) * KM), new THREE.Vector3(b * KM, 0.25, 2.0 * KM)]);
  }
  // Mainzer Landstraße, out west past the Messeturm.
  roads.push([new THREE.Vector3(-3.3 * KM, 0.25, 0.05 * KM), new THREE.Vector3(-0.3 * KM, 0.25, 0.42 * KM)]);
  // Zeil / Hanauer Landstraße, out east.
  roads.push([new THREE.Vector3(-0.3 * KM, 0.25, 0.42 * KM), new THREE.Vector3(3.3 * KM, 0.25, 0.55 * KM)]);

  const curves = roads.map((p) => new THREE.CatmullRomCurve3(p));
  const lengths = curves.map((c) => c.getLength());
  interface Car { road: number; t: number; speed: number; lane: number }
  const cars: Car[] = [];
  curves.forEach((_, r) => {
    const n = Math.round(lengths[r] / 9);
    for (let i = 0; i < n; i++) {
      const lane = rand() < 0.5 ? -1 : 1;
      cars.push({ road: r, t: rand(), speed: (6 + rand() * 4) / lengths[r], lane });
    }
  });
  const carPos = new Float32Array(cars.length * 3);
  const carCol = new Float32Array(cars.length * 3);
  const head = new THREE.Color(0xfff3dc);
  const tail = new THREE.Color(0xff3b30);
  cars.forEach((c, i) => (c.lane > 0 ? head : tail).toArray(carCol, i * 3));
  const carGeo = new THREE.BufferGeometry();
  carGeo.setAttribute('position', new THREE.BufferAttribute(carPos, 3));
  carGeo.setAttribute('color', new THREE.BufferAttribute(carCol, 3));
  const carPoints = new THREE.Points(
    carGeo,
    new THREE.PointsMaterial({
      map: glow,
      vertexColors: true,
      size: 3.6 * Math.min(window.devicePixelRatio, 2),
      sizeAttenuation: false,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  carPoints.frustumCulled = false;
  scene.add(carPoints);

  const p = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const place = () => {
    cars.forEach((c, i) => {
      const curve = curves[c.road];
      curve.getPointAt(c.t, p);
      curve.getTangentAt(c.t, tan);
      // Right-hand traffic: offset to the side of the direction of travel.
      p.x += -tan.z * c.lane * 0.35;
      p.z += tan.x * c.lane * 0.35;
      p.toArray(carPos, i * 3);
    });
    carGeo.attributes.position.needsUpdate = true;
  };
  place();

  return {
    update(dt: number) {
      for (const c of cars) c.t = (c.t + c.speed * dt * c.lane + 1) % 1;
      place();
    },
  };
}

/** Lamps along the four streets round a block. */
function addLamps(out: number[], x: number, z: number) {
  const h = (CELL_KM * KM) / 2;
  const cx = x * KM;
  const cz = z * KM;
  for (const t of [-0.5, 0, 0.5]) {
    out.push(cx + t * h * 2, 0.4, cz - h, cx + t * h * 2, 0.4, cz + h);
    out.push(cx - h, 0.4, cz + t * h * 2, cx + h, 0.4, cz + t * h * 2);
  }
}
