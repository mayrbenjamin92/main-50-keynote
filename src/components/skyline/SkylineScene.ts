/**
 * The Frankfurt skyline at night, as an isometric three.js scene, with one
 * building site on which "our" tower gets built step by step.
 *
 * Plain three.js, no React: the slide (`keynote/slides/skyline-open.tsx`) owns
 * one instance, tells it which step to show, and starts / stops its render loop
 * when the slide comes on or goes off screen.
 *
 * ## Steps
 *
 *  0  the whole skyline, slowly drifting
 *  1  the camera flies to an empty plot, which lights up
 *  2  a blueprint rises, floor by floor
 *  3  cranes appear and the tower is built
 *  4  the tower is lit, the cranes are gone, the camera pulls back to the city
 *  5  the close: as 4, the camera centred on our tower; with `setOrbit` it
 *     circles the tower like a helicopter (owner 2026-11-15)
 *
 * Each step sets *targets*. The render loop moves the current values toward
 * them, so a step that is skipped mid-animation simply carries on from where it
 * is. Going backwards (or with reduced motion) snaps instead of animating.
 */
import * as THREE from 'three';
import {
  BRIDGES_KM,
  BUILDING,
  COLORS,
  LANDMARKS,
  PLOT_KM,
  RIVER_HALF_WIDTH_KM,
  RIVER_X_RANGE_KM,
  SCALE,
  SHOTS,
  riverZ,
  type Shot,
} from './skyline.config';
import { Facades } from './facades';
import { LandmarkBuilder, type Kit } from './landmarks';
import { buildCity, type City } from './city';

const KM = SCALE.km;

/** Deterministic random numbers, so the city looks the same every time. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const DEG = Math.PI / 180;

const sameShot = (a: Shot, b: Shot) =>
  a.zoom === b.zoom && a.az === b.az && a.el === b.el && a.target.every((v, j) => v === b.target[j]);

/** Animated values, all 0..1. */
export interface Progress {
  plot: number;
  blueprint: number;
  build: number;
  cranes: number;
  lights: number;
}

/** Seconds a value takes to run from 0 to 1. */
const DURATION: Progress = { plot: 0.9, blueprint: 2.8, build: 6.5, cranes: 0.8, lights: 2.2 };

const STEP_TARGETS: Progress[] = [
  { plot: 0, blueprint: 0, build: 0, cranes: 0, lights: 0 },
  { plot: 1, blueprint: 0, build: 0, cranes: 0, lights: 0 },
  { plot: 1, blueprint: 1, build: 0, cranes: 0, lights: 0 },
  { plot: 1, blueprint: 1, build: 1, cranes: 1, lights: 0 },
  { plot: 1, blueprint: 1, build: 1, cranes: 0, lights: 1 },
  { plot: 1, blueprint: 1, build: 1, cranes: 0, lights: 1 },
];

export const STEP_COUNT = STEP_TARGETS.length;

const CAMERA_FLIGHT_S = 2.4;
/** Seconds per round of the helicopter orbit on the close. */
const ORBIT_S = 40;
const ORBIT_DEG_PER_S = 360 / ORBIT_S;
/** Seconds the orbit takes to reach full speed, or to come to rest. */
const ORBIT_RAMP_S = 3;
/** Half the frustum height at zoom 1, in scene units. */
const VIEW_HALF_HEIGHT = 52;
/** The width (scene units) that must fit at zoom 1, whatever the aspect. */
const VIEW_MIN_WIDTH = 190;

interface Crane {
  root: THREE.Group;
  mast: THREE.LineSegments;
  mastVertsPerSegment: number;
  jib: THREE.Group;
  trolley: THREE.Mesh;
  cable: THREE.Line;
  light: THREE.Sprite;
  baseAngle: number;
  phase: number;
  extra: number;
}

interface Floor {
  solid: THREE.Mesh;
  edges: THREE.LineSegments;
  edgeMat: THREE.LineBasicMaterial;
  blueprint: THREE.LineSegments;
  blueprintMat: THREE.LineBasicMaterial;
}

export class SkylineScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  private clock = new THREE.Clock(false);
  private frame = 0;
  private running = false;
  private resizeObserver: ResizeObserver;

  private rand = mulberry32(50);
  private facades = new Facades(this.rand);
  private city!: City;
  private riverTex!: THREE.CanvasTexture;
  private glowTex!: THREE.CanvasTexture;

  private edgeMat = new THREE.LineBasicMaterial({ color: COLORS.edge, transparent: true, opacity: 0.32 });
  private roofMat = new THREE.MeshLambertMaterial({ color: COLORS.towerRoof });
  private aviationMat!: THREE.SpriteMaterial;
  private aviation: THREE.Sprite[] = [];

  // Building site
  private plotX = PLOT_KM.x * KM;
  private plotZ = PLOT_KM.z * KM;
  private plotGroup = new THREE.Group();
  private plotMats: THREE.Material[] = [];
  private gridMat!: THREE.LineBasicMaterial;
  private floors: Floor[] = [];
  private cranes: Crane[] = [];
  private craneMat = new THREE.LineBasicMaterial({ color: COLORS.crane, transparent: true, opacity: 0 });
  private craneSolidMat = new THREE.MeshBasicMaterial({ color: COLORS.crane, transparent: true, opacity: 0 });
  private craneLightMat!: THREE.SpriteMaterial;
  private beacon!: THREE.Sprite;
  private beam!: THREE.Mesh;
  private crown!: THREE.LineSegments;

  // State
  private progress: Progress = { ...STEP_TARGETS[0] };
  private target: Progress = { ...STEP_TARGETS[0] };
  private shot: Shot = { ...SHOTS[0], target: [...SHOTS[0].target] };
  private flight: {
    from: Shot;
    to: Shot;
    t: number;
  } | null = null;
  /**
   * Where the look-at point sits across the screen, 0..1 from the left. 0.5 is
   * the centre; a section opener moves the plot aside so text fits next to it
   * (`setFrame`). It shifts the frustum only, so camera moves are unchanged.
   */
  private frameX = 0.5;
  private frameSlide: { from: number; to: number; t: number } | null = null;
  /** Frustum width at zoom 1, kept from `resize` for the frame shift. */
  private viewWidth = 2;
  private reducedMotion = false;
  /**
   * The helicopter orbit on the close (`setOrbit`): `angle` is added to the
   * shot's azimuth, `speed` (degrees per second) ramps in and out so the camera
   * never jerks.
   */
  private orbit = { on: false, angle: 0, speed: 0 };

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene.fog = new THREE.Fog(COLORS.fog, 170, 330);

    this.makeTextures();
    this.addLights();
    this.addGround();
    this.addRiver();
    this.addCityAndLandmarks();
    this.addPlot();
    this.addBuilding();
    this.addCranes();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.applyProgress(0);
    this.updateCamera(0);
    this.render();
  }

  // ---------------------------------------------------------------- public API

  setReducedMotion(reduced: boolean) {
    this.reducedMotion = reduced;
  }

  /**
   * Show step `i`, optionally with some values set apart from the step (the deck
   * grows the tower floor by floor this way: `{ build: 4 / 9 }`). `dir` is +1
   * forward, -1 back, 0 on arrival. Forward, the values grow at their own pace and
   * the camera flies, but only if the shot actually changes: a slide that keeps
   * the shot leaves the camera alone.
   */
  goTo(i: number, dir: number, override: Partial<Progress> = {}) {
    const step = Math.max(0, Math.min(STEP_COUNT - 1, i));
    this.target = { ...STEP_TARGETS[step], ...override };
    const to = SHOTS[step];
    const snap = dir <= 0 || this.reducedMotion;
    if (snap) {
      this.progress = { ...this.target };
      this.shot = { ...to, target: [...to.target] };
      this.flight = null;
    } else if (!sameShot(this.flight ? this.flight.to : this.shot, to)) {
      this.flight = {
        from: { ...this.shot, target: [...this.shot.target] },
        to,
        t: 0,
      };
    }
    this.applyProgress(this.clock.elapsedTime);
    this.updateCamera(this.clock.elapsedTime);
    if (!this.running) this.render();
  }

  /**
   * Put the look-at point at `x` (0..1 from the left) of the screen. Animated, it
   * glides along with a camera flight of the same length; otherwise it snaps.
   */
  setFrame(x: number, animate: boolean) {
    if (animate && x === (this.frameSlide ? this.frameSlide.to : this.frameX)) return;
    if (!animate || this.reducedMotion) {
      this.frameX = x;
      this.frameSlide = null;
    } else {
      this.frameSlide = { from: this.frameX, to: x, t: 0 };
    }
    this.updateCamera(this.clock.elapsedTime);
    if (!this.running) this.render();
  }

  /**
   * Circle the current shot's look-at point, round after round, like a
   * helicopter (the close, owner 2026-11-15). Off, it slows to a stop; with
   * `snap` it is back at the shot's own azimuth at once. With reduced motion the
   * camera stays still.
   */
  setOrbit(on: boolean, snap: boolean) {
    this.orbit.on = on;
    if (snap) {
      this.orbit.angle = 0;
      this.orbit.speed = 0;
    }
    this.updateCamera(this.clock.elapsedTime);
    if (!this.running) this.render();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    const loop = () => {
      if (!this.running) return;
      this.frame = requestAnimationFrame(loop);
      this.tick(Math.min(this.clock.getDelta(), 0.1));
    };
    this.frame = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    this.clock.stop();
    cancelAnimationFrame(this.frame);
  }

  dispose() {
    this.stop();
    this.resizeObserver.disconnect();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((obj) => {
      const o = obj as THREE.Mesh;
      o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v);
        m.dispose();
      }
    });
    textures.forEach((t) => t.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ---------------------------------------------------------------- loop

  private tick(dt: number) {
    const t = this.clock.elapsedTime;

    // Move every animated value toward its target at its own pace.
    for (const key of Object.keys(this.progress) as (keyof Progress)[]) {
      const cur = this.progress[key];
      const goal = this.target[key];
      if (cur === goal) continue;
      const stepBy = dt / DURATION[key];
      this.progress[key] = goal > cur ? Math.min(goal, cur + stepBy) : Math.max(goal, cur - stepBy);
    }

    if (this.flight) {
      this.flight.t = Math.min(1, this.flight.t + dt / CAMERA_FLIGHT_S);
      const k = easeInOut(this.flight.t);
      const { from, to } = this.flight;
      this.shot = {
        target: [0, 1, 2].map((j) => THREE.MathUtils.lerp(from.target[j], to.target[j], k)) as Shot['target'],
        zoom: Math.exp(THREE.MathUtils.lerp(Math.log(from.zoom), Math.log(to.zoom), k)),
        az: THREE.MathUtils.lerp(from.az, to.az, k),
        el: THREE.MathUtils.lerp(from.el, to.el, k),
      };
      if (this.flight.t >= 1) this.flight = null;
    }

    const o = this.orbit;
    const goalSpeed = o.on && !this.reducedMotion ? ORBIT_DEG_PER_S : 0;
    if (o.speed !== goalSpeed) {
      const stepBy = (ORBIT_DEG_PER_S * dt) / ORBIT_RAMP_S;
      o.speed = goalSpeed > o.speed ? Math.min(goalSpeed, o.speed + stepBy) : Math.max(goalSpeed, o.speed - stepBy);
    }
    o.angle = (o.angle + o.speed * dt) % 360;

    if (this.frameSlide) {
      const f = this.frameSlide;
      f.t = Math.min(1, f.t + dt / CAMERA_FLIGHT_S);
      this.frameX = THREE.MathUtils.lerp(f.from, f.to, easeInOut(f.t));
      if (f.t >= 1) this.frameSlide = null;
    }

    this.applyProgress(t);
    this.updateCamera(t);
    this.riverTex.offset.x = (t * 0.012) % 1;
    if (!this.reducedMotion) this.city.update(dt);
    this.render();
  }

  private render() {
    this.renderer.render(this.scene, this.camera);
  }

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    const halfH = Math.max(VIEW_HALF_HEIGHT, VIEW_MIN_WIDTH / 2 / aspect);
    this.viewWidth = 2 * halfH * aspect;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.applyFrame();
    if (!this.running) this.render();
  }

  private updateCamera(t: number) {
    const drift = this.reducedMotion ? 0 : Math.sin(t * 0.07) * 3;
    // The orbit: the angle runs round, and in proportion to its speed the
    // camera rises and sinks a little and the zoom breathes, like a helicopter.
    const amt = this.orbit.speed / ORBIT_DEG_PER_S;
    const bob = amt * Math.sin(t * 0.21) * 4;
    const breathe = 1 + amt * Math.sin(t * 0.13 + 1) * 0.05;
    const az = (this.shot.az + drift + this.orbit.angle) * DEG;
    const el = (this.shot.el + bob) * DEG;
    const dist = 400;
    const [tx, ty, tz] = this.shot.target;
    this.camera.position.set(
      tx + Math.sin(az) * Math.cos(el) * dist,
      ty + Math.sin(el) * dist,
      tz + Math.cos(az) * Math.cos(el) * dist,
    );
    this.camera.lookAt(tx, ty, tz);
    this.camera.zoom = this.shot.zoom * breathe;
    this.applyFrame();
    // Ortho camera: fog by distance would follow the camera, so pin it to the
    // shot instead — near and far bracket the city around the look-at point.
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist - 10;
    fog.far = dist + 150;
  }

  /**
   * Set the frustum so the look-at point lands at `frameX` of the width. three.js
   * divides only the frustum's half-width by `zoom`, not its centre, so the
   * offset is divided here to stay at the same place on screen at any zoom.
   */
  private applyFrame() {
    const cx = -(this.frameX - 0.5) * this.viewWidth / this.camera.zoom;
    const half = this.viewWidth / 2;
    this.camera.left = cx - half;
    this.camera.right = cx + half;
    this.camera.updateProjectionMatrix();
  }

  /** Push the current progress values into the scene. */
  private applyProgress(t: number) {
    const p = this.progress;
    const blink = !this.reducedMotion && Math.sin(t * 3.2) > 0.2 ? 1 : 0.15;
    this.aviationMat.opacity = this.reducedMotion ? 0.8 : blink;

    // The plot: pad, outline and stakes, with a soft pulse while it waits.
    const pulse = this.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * 2.4);
    const plotAlpha = easeOut(p.plot) * (1 - 0.55 * p.build);
    this.plotGroup.visible = p.plot > 0.001;
    this.plotMats.forEach((m) => (m.opacity = plotAlpha * pulse * (m.userData.base as number)));

    // Blueprint grid on the ground under the plot.
    this.gridMat.opacity = clamp01(p.blueprint * 3) * 0.35 * (1 - 0.7 * p.build);

    // Floors: blueprint first, then the solid floor rising into it.
    const n = BUILDING.floors;
    const bpCount = p.blueprint * n;
    const buildCount = p.build * n;
    this.floors.forEach((f, i) => {
      const bp = clamp01(bpCount - i);
      const built = clamp01(buildCount - i);
      f.blueprint.visible = bp > 0.001;
      f.blueprintMat.opacity = bp * 0.85 * (1 - built);
      f.solid.visible = built > 0.001;
      f.solid.scale.y = Math.max(0.001, easeOut(built));
      f.edges.visible = f.solid.visible;
      f.edgeMat.opacity = built * (0.25 + 0.6 * p.lights);
    });
    this.facades.get('ours').emissiveIntensity = 0.12 + 0.95 * p.lights;
    const top = buildCount * BUILDING.floorH;

    // Crown, beacon and beam: only once the tower is lit.
    this.crown.visible = p.lights > 0.001;
    (this.crown.material as THREE.LineBasicMaterial).opacity = p.lights;
    this.beacon.visible = p.lights > 0.001;
    (this.beacon.material as THREE.SpriteMaterial).opacity =
      p.lights * (this.reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(t * 2));
    this.beam.visible = p.lights > 0.001;
    (this.beam.material as THREE.MeshBasicMaterial).opacity = p.lights * 0.07;

    // Cranes: the mast tracks the top of the building; the jib swings.
    this.craneMat.opacity = p.cranes * 0.95;
    this.craneSolidMat.opacity = p.cranes * 0.9;
    this.craneLightMat.opacity = p.cranes * blink;
    for (const c of this.cranes) {
      c.root.visible = p.cranes > 0.001;
      if (!c.root.visible) continue;
      const mastH = Math.max(7, top + 3.5 + c.extra);
      const segs = Math.ceil(mastH / MAST_SEGMENT);
      c.mast.geometry.setDrawRange(0, segs * c.mastVertsPerSegment);
      const h = segs * MAST_SEGMENT;
      c.jib.position.y = h;
      const working = p.build > 0 && p.build < 1 && !this.reducedMotion;
      const swing = working ? Math.sin(t * 0.45 + c.phase) * 0.55 : 0;
      c.jib.rotation.y = c.baseAngle + swing;
      const reach = 4.5 + (working ? Math.sin(t * 0.7 + c.phase * 2) * 1.6 : 0);
      c.trolley.position.x = reach;
      const hookY = Math.max(1, top + 0.8) - h;
      const pos = c.cable.geometry.attributes.position as THREE.BufferAttribute;
      pos.setXYZ(0, reach, 0, 0);
      pos.setXYZ(1, reach, Math.min(-0.5, hookY), 0);
      pos.needsUpdate = true;
      c.light.position.y = h + 2.6;
    }
  }

  // ---------------------------------------------------------------- textures

  private makeTextures() {
    // River: faint horizontal streaks that drift slowly — reflections.
    const rc = document.createElement('canvas');
    rc.width = 256;
    rc.height = 64;
    const rg = rc.getContext('2d')!;
    rg.fillStyle = '#000';
    rg.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 70; i++) {
      rg.fillStyle = this.rand() < 0.5 ? '#ffd9a0' : '#9fc8ff';
      rg.globalAlpha = 0.08 + this.rand() * 0.25;
      rg.fillRect(this.rand() * 256, this.rand() * 64, 6 + this.rand() * 30, 1);
    }
    this.riverTex = new THREE.CanvasTexture(rc);
    this.riverTex.wrapS = this.riverTex.wrapT = THREE.RepeatWrapping;
    this.riverTex.colorSpace = THREE.SRGBColorSpace;
    this.riverTex.repeat.set(8, 1);

    // Soft round glow for lights.
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const gg = gc.getContext('2d')!;
    const grad = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = grad;
    gg.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(gc);

    this.aviationMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: COLORS.aviation,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.craneLightMat = this.aviationMat.clone();
  }

  // ---------------------------------------------------------------- city

  private addLights() {
    this.scene.add(new THREE.AmbientLight(COLORS.ambient, 1.4));
    const moon = new THREE.DirectionalLight(COLORS.moon, 1.6);
    moon.position.set(-120, 200, 60);
    this.scene.add(moon);
    const hemi = new THREE.HemisphereLight(0x2a3a66, 0x05070c, 0.8);
    this.scene.add(hemi);
  }

  private addGround() {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900),
      new THREE.MeshLambertMaterial({ color: COLORS.ground }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    this.scene.add(ground);
  }

  private addRiver() {
    const [x0, x1] = RIVER_X_RANGE_KM;
    const samples = 80;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const north: THREE.Vector3[] = [];
    const south: THREE.Vector3[] = [];
    for (let i = 0; i <= samples; i++) {
      const xk = x0 + ((x1 - x0) * i) / samples;
      const zc = riverZ(xk);
      const n = new THREE.Vector3(xk * KM, 0.02, (zc - RIVER_HALF_WIDTH_KM) * KM);
      const s = new THREE.Vector3(xk * KM, 0.02, (zc + RIVER_HALF_WIDTH_KM) * KM);
      north.push(n);
      south.push(s);
      pos.push(n.x, n.y, n.z, s.x, s.y, s.z);
      uv.push(i / samples, 0, i / samples, 1);
      if (i < samples) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const river = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({
        color: COLORS.river,
        emissive: 0xffffff,
        emissiveMap: this.riverTex,
        emissiveIntensity: 0.9,
      }),
    );
    this.scene.add(river);

    const bankMat = new THREE.LineBasicMaterial({ color: COLORS.bank, transparent: true, opacity: 0.55 });
    for (const side of [north, south]) {
      this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(side), bankMat));
    }

    // Bridges, with a row of lamps along each.
    const bridgeMat = new THREE.MeshLambertMaterial({ color: COLORS.bridge });
    const lampMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xffd9a0,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (const bx of BRIDGES_KM) {
      const zc = riverZ(bx) * KM;
      const len = RIVER_HALF_WIDTH_KM * 2 * KM + 3;
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, len), bridgeMat);
      bridge.position.set(bx * KM, 0.4, zc);
      this.scene.add(bridge);
      for (let k = 0; k <= 4; k++) {
        const lamp = new THREE.Sprite(lampMat);
        lamp.scale.setScalar(1.1);
        lamp.position.set(bx * KM + 0.6, 0.9, zc - len / 2 + (len * k) / 4);
        this.scene.add(lamp);
      }
    }
  }

  private addCityAndLandmarks() {
    const kit: Kit = { rand: this.rand, facades: this.facades, edge: this.edgeMat, roof: this.roofMat };
    const builder = new LandmarkBuilder(kit);
    for (const lm of LANDMARKS) {
      const { group, top } = builder.build(lm);
      this.scene.add(group);
      // Aviation warning light on everything above 150 m.
      if (lm.h >= 150) {
        const light = new THREE.Sprite(this.aviationMat);
        light.scale.setScalar(2.2);
        light.position.set(lm.x * KM, top + 0.4, lm.z * KM);
        this.scene.add(light);
        this.aviation.push(light);
      }
    }
    this.city = buildCity(this.scene, kit, builder, this.glowTex);
  }

  // ---------------------------------------------------------------- building site

  private addPlot() {
    const size = BUILDING.width + 4;
    const mk = <T extends THREE.Material>(m: T, base: number): T => {
      m.transparent = true;
      m.depthWrite = false;
      m.userData.base = base;
      this.plotMats.push(m);
      return m;
    };

    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      mk(new THREE.MeshBasicMaterial({ color: COLORS.accent }), 0.22),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.06;
    this.plotGroup.add(pad);

    const half = size / 2;
    const outline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-half, 0.1, -half),
        new THREE.Vector3(half, 0.1, -half),
        new THREE.Vector3(half, 0.1, half),
        new THREE.Vector3(-half, 0.1, half),
      ]),
      mk(new THREE.LineBasicMaterial({ color: COLORS.accent }), 1),
    );
    this.plotGroup.add(outline);

    // Four survey stakes with a glow on top.
    const stakeMat = mk(new THREE.LineBasicMaterial({ color: COLORS.accent }), 0.9);
    const stakeGlow = mk(
      new THREE.SpriteMaterial({ map: this.glowTex, color: COLORS.accent, blending: THREE.AdditiveBlending }),
      0.9,
    );
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const stake = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(sx * half, 0, sz * half),
          new THREE.Vector3(sx * half, 2.2, sz * half),
        ]),
        stakeMat,
      );
      this.plotGroup.add(stake);
      const glow = new THREE.Sprite(stakeGlow);
      glow.scale.setScalar(1.6);
      glow.position.set(sx * half, 2.3, sz * half);
      this.plotGroup.add(glow);
    }

    this.plotGroup.position.set(this.plotX, 0, this.plotZ);
    this.scene.add(this.plotGroup);

    // Blueprint grid on the ground.
    const grid = new THREE.GridHelper(size + 8, size + 8, COLORS.blueprint, COLORS.blueprint);
    this.gridMat = grid.material as THREE.LineBasicMaterial;
    this.gridMat.transparent = true;
    this.gridMat.opacity = 0;
    this.gridMat.depthWrite = false;
    grid.position.set(this.plotX, 0.08, this.plotZ);
    this.scene.add(grid);
  }

  private addBuilding() {
    const { floors, floorH, width, setbackFrom, setbackWidth } = BUILDING;
    for (let i = 0; i < floors; i++) {
      const w = i >= setbackFrom ? setbackWidth : width;
      const geo = new THREE.BoxGeometry(w, floorH * 0.96, w);
      geo.translate(0, (floorH * 0.96) / 2, 0);

      const facade = this.facades.get('ours');
      const solid = new THREE.Mesh(geo, [facade, facade, this.roofMat, this.roofMat, facade, facade]);
      solid.position.set(this.plotX, i * floorH, this.plotZ);

      const edgeMat = new THREE.LineBasicMaterial({ color: COLORS.accent, transparent: true, opacity: 0 });
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
      solid.add(edges);
      this.scene.add(solid);

      const blueprintMat = new THREE.LineBasicMaterial({
        color: COLORS.blueprint,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const blueprint = new THREE.LineSegments(new THREE.EdgesGeometry(geo), blueprintMat);
      blueprint.position.copy(solid.position);
      this.scene.add(blueprint);

      this.floors.push({ solid, edges, edgeMat, blueprint, blueprintMat });
    }

    const topY = floors * floorH;

    // Crown: a thin accent frame above the roof.
    const crownGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(setbackWidth + 0.6, 1.4, setbackWidth + 0.6));
    crownGeo.translate(0, topY + 0.7, 0);
    this.crown = new THREE.LineSegments(
      crownGeo,
      new THREE.LineBasicMaterial({ color: COLORS.accent, transparent: true, opacity: 0 }),
    );
    this.crown.position.set(this.plotX, 0, this.plotZ);
    this.scene.add(this.crown);

    this.beacon = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color: COLORS.accent,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    this.beacon.scale.setScalar(5);
    this.beacon.position.set(this.plotX, topY + 2, this.plotZ);
    this.scene.add(this.beacon);

    // A faint beam into the sky.
    const beamGeo = new THREE.CylinderGeometry(1.2, 0.4, 120, 24, 1, true);
    beamGeo.translate(0, topY + 60, 0);
    this.beam = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({
        color: COLORS.accent,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    this.beam.position.set(this.plotX, 0, this.plotZ);
    this.scene.add(this.beam);
  }

  private addCranes() {
    // Three cranes around the site — the agents working in parallel.
    const spots: [number, number, number][] = [
      [-5.2, -2.6, 2],
      [4.8, -3.4, 4],
      [-5.0, 3.6, 0],
    ];
    spots.forEach(([dx, dz, extra], k) => {
      const root = new THREE.Group();
      root.position.set(this.plotX + dx, 0, this.plotZ + dz);

      const { geometry, vertsPerSegment } = mastLattice();
      const mast = new THREE.LineSegments(geometry, this.craneMat);
      root.add(mast);

      const jib = new THREE.Group();
      jib.add(new THREE.LineSegments(jibLattice(), this.craneMat));
      const counterweight = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.9), this.craneSolidMat);
      counterweight.position.set(-3.1, -0.1, 0);
      jib.add(counterweight);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), this.craneSolidMat);
      cab.position.set(0.6, -0.4, 0.5);
      jib.add(cab);
      const trolley = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.5), this.craneSolidMat);
      trolley.position.set(4.5, -0.1, 0);
      jib.add(trolley);
      const cableGeo = new THREE.BufferGeometry();
      cableGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -1, 0], 3));
      const cable = new THREE.Line(cableGeo, this.craneMat);
      cable.frustumCulled = false;
      jib.add(cable);
      root.add(jib);

      const light = new THREE.Sprite(this.craneLightMat);
      light.scale.setScalar(1.8);
      root.add(light);

      // Point the jib at the building: rotation.y turns +x toward (cos, -sin).
      const baseAngle = Math.atan2(dz, -dx);
      this.scene.add(root);
      this.cranes.push({
        root,
        mast,
        mastVertsPerSegment: vertsPerSegment,
        jib,
        trolley,
        cable,
        light,
        baseAngle,
        phase: k * 2.1,
        extra,
      });
    });
  }
}

const MAST_SEGMENT = 0.9;
const MAST_MAX = 40;

/** A square lattice mast, segment by segment from the ground up, so a draw range reveals it. */
function mastLattice() {
  const s = 0.25;
  const pts: number[] = [];
  const corners: [number, number][] = [
    [-s, -s],
    [s, -s],
    [s, s],
    [-s, s],
  ];
  const segs = Math.ceil(MAST_MAX / MAST_SEGMENT);
  let perSegment = 0;
  for (let i = 0; i < segs; i++) {
    const y0 = i * MAST_SEGMENT;
    const y1 = y0 + MAST_SEGMENT;
    const before = pts.length;
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c];
      const [bx, bz] = corners[(c + 1) % 4];
      pts.push(ax, y0, az, ax, y1, az); // upright
      pts.push(ax, y1, az, bx, y1, bz); // ring
      if (i % 2 === c % 2) pts.push(ax, y0, az, bx, y1, bz); // brace
      else pts.push(bx, y0, bz, ax, y1, az);
    }
    perSegment = (pts.length - before) / 3;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geometry.setDrawRange(0, 0);
  return { geometry, vertsPerSegment: perSegment };
}

/** Jib and counter-jib with a zig-zag chord, plus the A-frame and its ties. */
function jibLattice() {
  const pts: number[] = [];
  const L = 9;
  const C = -3.4;
  const h = 0.35;
  const push = (a: number[], b: number[]) => pts.push(...a, ...b);
  push([C, 0, -0.2], [L, 0, -0.2]);
  push([C, 0, 0.2], [L, 0, 0.2]);
  push([C, h, 0], [L, h, 0]);
  for (let x = C; x < L; x += 0.7) {
    push([x, 0, -0.2], [x + 0.35, h, 0]);
    push([x + 0.35, h, 0], [x + 0.7, 0, 0.2]);
  }
  push([0, 0, 0], [0, 2.4, 0]);
  push([0, 2.4, 0], [L * 0.7, h, 0]);
  push([0, 2.4, 0], [C, h, 0]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geo;
}
