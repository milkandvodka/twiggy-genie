/** A small city where an order travels from the restaurant to the door. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { at, clay, dice, group, mesh, metal, type Vec } from './kit';
import type { Actor } from './stage';

export type Step = 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

const box = (w: number, h: number, d: number, color: string, at: Vec, r = 0.05, gloss = 0.25) => mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 3, h / 3, d / 3)), clay(color, gloss), at);
const RESTAURANT = new THREE.Vector3(-3.1, 0, 1.75);
const HOME = new THREE.Vector3(3.2, 0, -1.75);

/** The way there: along straight streets, with rounded corners. */
const ROAD = new THREE.CatmullRomCurve3(
  ([[-3.1, 0, 0.7], [-2.9, 0, 0.32], [-2.3, 0, 0.2], [-1.2, 0, 0.2], [-0.45, 0, 0.3], [-0.2, 0, 0.75], [-0.15, 0, 1.3], [0.2, 0, 1.75], [0.9, 0, 1.82], [1.5, 0, 1.7], [1.75, 0, 1.2], [1.78, 0, 0.4], [1.85, 0, -0.35], [2.2, 0, -0.7], [2.8, 0, -0.76], [3.15, 0, -0.82]] as Vec[]).map(p => new THREE.Vector3(...p)), false, 'centripetal');

function road() {
  const strip = (width: number, y: number) => {
    const n = 160;
    const v: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const p = ROAD.getPointAt(i / n);
      const t = ROAD.getTangentAt(i / n);
      const side = new THREE.Vector3(-t.z, 0, t.x).multiplyScalar(width / 2);
      v.push(p.x + side.x, y, p.z + side.z, p.x - side.x, y, p.z - side.z);
      if (i < n) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  const flat = (g: THREE.BufferGeometry, c: string) => mesh(g, clay(c, 0.1, { side: THREE.DoubleSide }));
  const dashes = Array.from({ length: 34 }, (_, i) => {
    const u = (i + 0.5) / 34;
    const p = ROAD.getPointAt(u);
    const t = ROAD.getTangentAt(u);
    return mesh(new THREE.BoxGeometry(0.13, 0.006, 0.03), clay('#fff3d0', 0.1), [p.x, 0.034, p.z], [0, Math.atan2(-t.z, t.x), 0]);
  });
  return group(flat(strip(0.82, 0.012), '#f7e3bd'), flat(strip(0.6, 0.024), '#4b4a5e'), ...dashes);
}

function house(w: number, h: number, d: number, color: string, roof: string, seed: string) {
  const r = dice(seed);
  const g = group(box(w, h, d, color, [0, h / 2, 0], 0.07));
  const lit = clay('#ffe28a', 0.6, { emissive: '#ffb733', emissiveIntensity: 0.45 });
  const dark = clay('#5d7fa3', 0.9);
  for (let y = 0.34; y < h - 0.12; y += 0.34) {
    for (let x = -w / 2 + 0.2; x < w / 2 - 0.08; x += 0.27) g.add(mesh(new RoundedBoxGeometry(0.14, 0.18, 0.03, 2, 0.012), r() > 0.45 ? lit : dark, [x, y, d / 2 + 0.004]));
    for (let z = -d / 2 + 0.2; z < d / 2 - 0.08; z += 0.27) g.add(mesh(new RoundedBoxGeometry(0.03, 0.18, 0.14, 2, 0.012), r() > 0.45 ? lit : dark, [w / 2 + 0.004, y, z]));
  }
  g.add(box(w + 0.08, 0.07, d + 0.08, roof, [0, h + 0.02, 0], 0.03));
  if (r() > 0.4) g.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 20), clay('#2b2b33', 0.4), [w * 0.2, h + 0.17, -d * 0.18]));
  else g.add(box(0.2, 0.14, 0.2, '#dfe3e6', [-w * 0.2, h + 0.12, d * 0.1], 0.02));
  return g;
}

function plant(s: number, color: string): THREE.Group {
  const g = group(mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.3, 10), clay('#8a5a34', 0.2), [0, 0.15, 0]), mesh(new THREE.IcosahedronGeometry(0.24, 3), clay(color, 0.2), [0, 0.44, 0]), mesh(new THREE.IcosahedronGeometry(0.17, 3), clay(color, 0.2), [0.12, 0.62, 0.04]));
  g.scale.setScalar(s);
  return g;
}

function awning(w: number, colors: [string, string]) {
  return group(...Array.from({ length: 8 }, (_, i) => mesh(new RoundedBoxGeometry(w / 8, 0.04, 0.38, 2, 0.012), clay(colors[i % 2], 0.4), [-w / 2 + (i + 0.5) * (w / 8), 0, 0], [0.42, 0, 0])));
}

function restaurant() {
  const g = group(
    box(1.5, 1.0, 1.0, '#ffb31a', [0, 0.5, 0], 0.08), box(1.62, 0.1, 1.12, '#e0115f', [0, 1.03, 0], 0.04),
    box(1.0, 0.5, 0.04, '#fff3dc', [0, 0.42, -0.51], 0.02), box(1.04, 0.07, 0.14, '#8a5128', [0, 0.2, -0.55], 0.02),
    at(awning(1.3, ['#e0115f', '#ffffff']), [0, 0.8, -0.66], [0, Math.PI, 0]),
    // The pot on the roof says what is sold here better than a sign.
    at(group(mesh(new THREE.SphereGeometry(0.3, 32, 20), metal('#f0b545', 0.3), [0, 0.18, 0], [0, 0, 0], [1, 0.72, 1]), mesh(new THREE.TorusGeometry(0.22, 0.04, 12, 32), metal('#f0b545', 0.3), [0, 0.38, 0], [Math.PI / 2, 0, 0])), [0, 1.08, 0]),
  );
  return g;
}

function home() {
  const marigolds = Array.from({ length: 11 }, (_, i) => mesh(new THREE.SphereGeometry(0.042, 12, 10), clay(i % 2 ? '#ff8a00' : '#ffc21a', 0.3), [-0.25 + i * 0.05, 0.66 - Math.sin((i / 10) * Math.PI) * 0.1, 0.52]));
  return group(
    box(1.3, 0.92, 1.0, '#ffffff', [0, 0.46, 0], 0.07),
    mesh(new THREE.CylinderGeometry(0.02, 1.02, 0.62, 4), clay('#e0115f', 0.35), [0, 1.2, 0], [0, Math.PI / 4, 0], [1, 1, 0.82]),
    box(0.34, 0.58, 0.05, '#0b7a4b', [0, 0.3, 0.5], 0.03), mesh(new THREE.SphereGeometry(0.025, 12, 10), metal('#f0b545'), [0.11, 0.3, 0.54]),
    ...[-0.42, 0.42].map(x => mesh(new RoundedBoxGeometry(0.24, 0.26, 0.04, 2, 0.02), clay('#ffe28a', 0.6, { emissive: '#ffb733', emissiveIntensity: 0.6 }), [x, 0.5, 0.5])),
    ...marigolds, box(0.5, 0.05, 0.22, '#f7e3bd', [0, 0.02, 0.62], 0.02),
  );
}

function scooter() {
  const pink = '#e0115f';
  const wheel = (x: number) => group(mesh(new THREE.TorusGeometry(0.085, 0.036, 12, 28), clay('#26222b', 0.3), [x, 0.12, 0]), mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 20), metal('#dfe3e6'), [x, 0.12, 0], [Math.PI / 2, 0, 0]));
  return group(
    wheel(-0.23), wheel(0.25),
    box(0.4, 0.07, 0.17, pink, [0, 0.17, 0], 0.03, 0.8), mesh(new THREE.SphereGeometry(0.15, 24, 16), clay(pink, 0.9), [-0.2, 0.24, 0], [0, 0, 0], [1.15, 0.72, 0.7]),
    box(0.06, 0.34, 0.2, pink, [0.2, 0.32, 0], 0.03, 0.9), mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.3, 10), clay('#26222b', 0.5), [0.2, 0.52, 0], [Math.PI / 2, 0, 0]),
    mesh(new THREE.SphereGeometry(0.045, 16, 12), clay('#fff6cf', 1, { emissive: '#ffe28a', emissiveIntensity: 1 }), [0.24, 0.44, 0]),
    // The rider, and the box with dinner.
    mesh(new THREE.CapsuleGeometry(0.095, 0.17, 6, 16), clay('#ffb31a', 0.4), [-0.05, 0.47, 0], [0, 0, -0.12]), mesh(new THREE.SphereGeometry(0.105, 24, 18), clay('#0b7a4b', 0.95), [-0.01, 0.71, 0]), mesh(new THREE.SphereGeometry(0.075, 20, 14), clay('#1c1b22', 1), [0.045, 0.7, 0], [0, 0, 0], [1, 0.62, 1.05]),
    ...[-1, 1].map(s => mesh(new THREE.CapsuleGeometry(0.028, 0.2, 5, 10), clay('#ffb31a', 0.4), [0.08, 0.53, s * 0.1], [0, 0, 1.2])),
    ...[-1, 1].map(s => mesh(new THREE.CapsuleGeometry(0.035, 0.18, 5, 10), clay('#2e3a66', 0.3), [0.06, 0.3, s * 0.06], [0, 0, 1.0])),
    box(0.27, 0.27, 0.27, '#ffffff', [-0.32, 0.46, 0], 0.03, 0.5), box(0.28, 0.07, 0.28, pink, [-0.32, 0.5, 0], 0.02, 0.5),
  );
}

function rickshaw() {
  return group(box(0.5, 0.2, 0.28, '#ffc21a', [0, 0.2, 0], 0.05, 0.7), box(0.42, 0.22, 0.3, '#0b7a4b', [-0.03, 0.42, 0], 0.07, 0.5), box(0.05, 0.16, 0.22, '#bfe3f2', [0.2, 0.4, 0], 0.02, 1), ...([[-0.15, 0.13], [-0.15, -0.13], [0.2, 0]] as const).map(([x, z]) => mesh(new THREE.TorusGeometry(0.055, 0.028, 10, 20), clay('#26222b', 0.3), [x, 0.08, z])));
}

export class City implements Actor {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-5, 5, 3, -3, 0.1, 60);
  step: Step = 'PLACED';
  /** How far along the road the order should be, from 0 to 1. */
  share = 0;

  private rider = scooter();
  private along = 0;
  private place = restaurant();
  private door = home();
  private smoke: THREE.Mesh[];
  private hearts: THREE.Mesh[];
  private traffic = rickshaw();
  private clouds: THREE.Group[];
  private pin = group(mesh(new THREE.SphereGeometry(0.16, 24, 18), clay('#e0115f', 0.9), [0, 0.3, 0]), mesh(new THREE.ConeGeometry(0.12, 0.28, 24), clay('#e0115f', 0.9), [0, 0.12, 0], [Math.PI, 0, 0]), mesh(new THREE.SphereGeometry(0.07, 18, 14), clay('#fff', 0.6), [0.06, 0.32, 0.11]));

  constructor() {
    const r = dice('twiggy');
    const ground = group(box(9.4, 0.5, 5.9, '#a9d36b', [0, -0.25, 0], 0.22, 0.1), box(9.5, 0.36, 6, '#c98a4b', [0, -0.55, 0], 0.18, 0.1));
    const towns: [number, number, number, number, number, string, string][] = [
      [-3.6, -1.7, 0.95, 1.9, 0.9, '#ff7aa8', '#ffffff'], [-2.35, -1.75, 1.05, 1.25, 0.95, '#fff3dc', '#e0115f'], [-1.1, -1.65, 0.95, 2.35, 0.95, '#5ec2c9', '#ffffff'], [0.15, -1.75, 1.0, 1.55, 0.95, '#ffb31a', '#ffffff'], [0.55, -0.35, 0.85, 1.05, 0.7, '#ff8f6b', '#ffffff'],
      [1.35, -2.0, 0.85, 1.2, 0.8, '#b79cf2', '#ffffff'], [3.55, 1.85, 0.95, 0.72, 0.8, '#fff3dc', '#0b7a4b'], [-1.35, 1.85, 0.95, 0.85, 0.85, '#5ec2c9', '#e0115f'],
    ];
    towns.forEach(([x, z, w, h, d, c, roof], i) => this.scene.add(at(house(w, h, d, c, roof, `house${i}`), [x, 0, z])));
    for (const [x, z] of [[-4.2, 0.9], [-4.25, -0.6], [-1.95, 0.95], [-0.85, 0.95], [-0.7, 2.45], [0.75, 0.75], [1.15, 1.1], [0.85, 2.5], [2.5, 2.35], [2.7, 0.75], [2.4, -1.75], [4.25, 0.3], [4.2, -2.35], [2.55, -2.45], [-2.0, 2.4], [4.2, 2.35], [1.05, 0.3]]) {
      this.scene.add(at(plant(r(0.75, 1.15), ['#3f9a44', '#58b03c', '#2f8a4a'][Math.floor(r(0, 3))]), [x, 0, z], [0, r(0, 6), 0]));
    }
    this.smoke = Array.from({ length: 5 }, () => mesh(new THREE.IcosahedronGeometry(0.16, 3), clay('#ffffff', 0.1, { transparent: true })));
    this.hearts = Array.from({ length: 14 }, (_, i) => mesh(new THREE.SphereGeometry(0.07, 12, 10), clay(['#ffb31a', '#e0115f', '#ff8a00'][i % 3], 0.4)));
    this.clouds = [0, 1].map(i => group(...[[0, 0, 0.34], [0.36, -0.05, 0.26], [-0.34, -0.06, 0.24]].map(([x, y, s]) => mesh(new THREE.IcosahedronGeometry(s, 4), clay('#ffffff', 0.05), [x, y, 0], [0, 0, 0], [1.2, 0.72, 0.9]))).translateY(3 + i * 0.35));
    this.clouds.forEach(c => c.traverse(o => (o.castShadow = false)));
    this.rider.scale.setScalar(1.12);
    this.scene.add(ground, road(), at(this.place, [RESTAURANT.x, 0, RESTAURANT.z], [0, Math.PI, 0]), at(this.door, [HOME.x, 0, HOME.z]), this.rider, at(this.traffic, [0, 0, 0]), at(this.pin, [HOME.x, 1.75, HOME.z]), ...this.smoke, ...this.hearts, ...this.clouds);
  }

  fit(aspect: number) {
    const h = Math.max(6.9, 11 / aspect);
    Object.assign(this.camera, { left: (-h * aspect) / 2, right: (h * aspect) / 2, top: h / 2, bottom: -h / 2 });
    this.camera.position.set(6, 9.5, 14);
    this.camera.lookAt(0, 0.12, 0);
  }

  tick(dt: number, time: number) {
    const cooking = this.step === 'ACCEPTED' || this.step === 'PREPARING';
    const riding = this.step === 'OUT_FOR_DELIVERY';
    const there = this.step === 'DELIVERED';
    this.along = THREE.MathUtils.damp(this.along, there ? 1 : riding ? Math.max(0.04, this.share) : 0, there ? 1.6 : 0.9, dt);
    const u = Math.min(0.999, Math.max(0.001, this.along));
    const p = ROAD.getPointAt(u);
    const t = ROAD.getTangentAt(u);
    const moving = riding || (there && u < 0.98);
    this.rider.position.set(p.x, 0.03 + (moving ? Math.abs(Math.sin(time * 14)) * 0.018 : 0), p.z);
    this.rider.rotation.set(0, Math.atan2(-t.z, t.x), moving ? Math.sin(time * 9) * 0.02 : 0);

    const squash = cooking ? Math.sin(time * 6) * 0.025 : this.step === 'PLACED' ? Math.max(0, Math.sin(time * 3)) * 0.03 : 0;
    this.place.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
    this.smoke.forEach((s, i) => {
      const k = (time * 0.4 + i / 5) % 1;
      s.visible = cooking;
      s.position.set(RESTAURANT.x + Math.sin(k * 5 + i) * 0.12, 1.5 + k * 1.3, RESTAURANT.z);
      s.scale.setScalar(0.4 + k * 1.1);
      (s.material as THREE.MeshPhysicalMaterial).opacity = 0.75;
      s.scale.multiplyScalar(Math.sin(k * Math.PI));
    });
    this.door.scale.setScalar(there ? 1 + Math.max(0, Math.sin(time * 5)) * 0.03 : 1);
    this.hearts.forEach((h, i) => {
      const k = (time * 0.6 + i / this.hearts.length) % 1;
      h.visible = there && u > 0.95;
      const a = i * 2.4;
      h.position.set(HOME.x + Math.cos(a) * k * 1.3, 0.9 + Math.sin(k * Math.PI) * 1.5, HOME.z + 0.4 + Math.sin(a) * k * 1.1);
      h.scale.setScalar(Math.sin(k * Math.PI) * 1.2);
    });
    this.pin.position.y = 1.72 + Math.abs(Math.sin(time * 2.4)) * 0.16;
    this.pin.rotation.y = time;
    this.clouds.forEach((c, i) => c.position.set(((time * (0.14 + i * 0.06) + i * 6) % 12) - 6, c.position.y, i ? 1.6 : -2.4));

    // Another vehicle comes the other way now and then.
    const w = 1 - ((time * 0.05) % 1.35);
    this.traffic.visible = w > 0.03 && Math.abs(w - u) > 0.09;
    if (this.traffic.visible) {
      const q = ROAD.getPointAt(Math.min(0.99, w));
      const k = ROAD.getTangentAt(Math.min(0.99, w));
      this.traffic.position.set(q.x - k.z * -0.16, 0.03, q.z - k.x * 0.16);
      this.traffic.rotation.y = Math.atan2(k.z, -k.x);
      this.traffic.scale.setScalar(0.85 * Math.min(1, w * 9, (1 - w) * 9 + 0.01));
    }
  }
}
