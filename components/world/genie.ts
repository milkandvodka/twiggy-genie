/** Genie: a wisp of spiced steam that lives in a brass pot. What it does with its body is what the app is doing. */
import * as THREE from 'three';
import { chilli, cook, lemon } from './food';
import { at, clay, group, mesh, metal, tube, turned, type Vec } from './kit';
import type { Actor } from './stage';

export type Mood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'offering' | 'celebrating';

const RINGS = 64;
const AROUND = 48;
const POT_TOP = 0.98;
/** Where the middle of the face is, along the body. */
const FACE = 0.7;

/** Moves towards a target like something with weight, and overshoots a little. */
class Spring {
  v = 0;
  constructor(public x: number, private stiff = 90, private damp = 13) {}
  to(target: number, dt: number) {
    this.v += ((target - this.x) * this.stiff - this.v * this.damp) * dt;
    return (this.x += this.v * dt);
  }
}
const springs = (at: Vec, stiff?: number, damp?: number) => at.map(x => new Spring(x, stiff, damp));

const POSES: Record<Mood, { left: Vec; right: Vec; lean: number; tilt: number; brows: number }> = {
  idle: { left: [-0.84, 0.02, 0.36], right: [0.84, 0.02, 0.36], lean: 0, tilt: 0, brows: 0 },
  listening: { left: [-0.84, -0.05, 0.42], right: [0.88, 0.66, 0.3], lean: 0.2, tilt: -0.17, brows: 0.05 },
  thinking: { left: [-0.84, -0.05, 0.4], right: [0.66, 0.02, 0.3], lean: -0.02, tilt: 0.12, brows: 0.035 },
  speaking: { left: [-0.9, 0.12, 0.5], right: [0.9, 0.12, 0.5], lean: 0.08, tilt: 0, brows: 0.03 },
  offering: { left: [-0.5, -0.56, 0.9], right: [0.5, -0.56, 0.9], lean: 0.1, tilt: 0, brows: 0.05 },
  celebrating: { left: [-1, 1.12, 0.2], right: [1, 1.12, 0.2], lean: -0.06, tilt: 0, brows: 0.07 },
};

function pot() {
  const brass = clay('#ffc65c', 0, { metalness: 1, roughness: 0.27, sheen: 0, clearcoat: 0, envMapIntensity: 2.6 });
  const dark = clay('#c98a2e', 0, { metalness: 1, roughness: 0.35, sheen: 0, clearcoat: 0, envMapIntensity: 2 });
  const band = (r: number, y: number, t = 0.035) => mesh(new THREE.TorusGeometry(r, t, 14, 72), brass, [0, y, 0], [Math.PI / 2, 0, 0]);
  const dots = Array.from({ length: 24 }, (_, i) => mesh(new THREE.SphereGeometry(0.04, 12, 10), brass, [Math.cos((i / 24) * Math.PI * 2) * 1.0, 0.47, Math.sin((i / 24) * Math.PI * 2) * 1.0]));
  return group(
    mesh(turned([[0, 0], [0.5, 0], [0.62, 0.05], [0.94, 0.28], [1.0, 0.5], [0.86, 0.76], [0.66, 0.88], [0.7, 0.96], [0.82, 1.0], [0.84, 1.03], [0.78, 1.03], [0.6, 0.92], [0.58, 0.8]], 96), brass),
    mesh(new THREE.CircleGeometry(0.6, 48), clay('#5b1230', 0.8), [0, 0.86, 0], [-Math.PI / 2, 0, 0]),
    band(0.985, 0.38), band(0.985, 0.57), band(0.69, 0.89, 0.028), ...dots,
    ...[-1, 1].map(s => mesh(new THREE.TorusGeometry(0.2, 0.05, 14, 32, Math.PI * 1.15), dark, [s * 0.98, 0.62, 0], [0, 0, s > 0 ? -1.75 : 1.4])),
  );
}

function turban() {
  const wrap = (r: number, y: number, t: number, turn: Vec, color: string) => mesh(new THREE.TorusGeometry(r, t, 20, 56), clay(color, 0.45), [0, y, 0], turn, [1, 1, 0.92]);
  const plume = mesh(tube([[0, 0.5, 0.4], [0.05, 0.75, 0.46], [0.18, 0.98, 0.36], [0.34, 1.02, 0.2]], 0.045, 30), clay('#6cc24a', 0.5));
  return group(
    wrap(0.5, 0.02, 0.15, [Math.PI / 2 + 0.16, 0.06, 0], '#fff1d9'), wrap(0.46, 0.17, 0.15, [Math.PI / 2 - 0.12, -0.12, 0], '#ffffff'), wrap(0.35, 0.31, 0.14, [Math.PI / 2 + 0.1, 0.12, 0], '#fff1d9'),
    mesh(new THREE.SphereGeometry(0.36, 32, 20), clay('#ffffff', 0.45), [0, 0.32, 0], [0, 0, 0], [1, 0.62, 1]),
    mesh(new THREE.SphereGeometry(0.12, 24, 16), clay('#0b7a4b', 1), [0, 0.18, 0.6], [0, 0, 0], [1, 1.2, 0.6]),
    mesh(new THREE.TorusGeometry(0.13, 0.03, 12, 32), metal('#e0a43a', 0.25), [0, 0.18, 0.61], [0, 0, 0], [1, 1.2, 1]), plume,
  );
}

function hand(side: 1 | -1) {
  const skin = clay('#f0287f', 0.75);
  return group(
    mesh(new THREE.SphereGeometry(0.19, 28, 20), skin, [0, 0, 0], [0, 0, 0], [0.9, 1.05, 0.72]),
    ...[-0.1, 0, 0.1].map((x, i) => mesh(new THREE.CapsuleGeometry(0.062, 0.1, 6, 14), skin, [x, 0.2 - Math.abs(i - 1) * 0.02, 0.01], [0.1, 0, -x * 1.6])),
    mesh(new THREE.CapsuleGeometry(0.06, 0.1, 6, 14), skin, [-side * 0.18, 0.05, 0.05], [0, 0, side * 0.95]),
    mesh(new THREE.TorusGeometry(0.14, 0.036, 12, 32), metal('#e0a43a', 0.25), [0, -0.17, 0], [Math.PI / 2, 0, 0]),
  );
}

export class Genie implements Actor {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  mood: Mood = 'idle';
  /** How loud it is right now, from 0 to 1: the user while listening, Genie while speaking. */
  level: () => number = () => 0;

  private body: THREE.Mesh;
  private head = new THREE.Group();
  private eyes: THREE.Group[] = [];
  private brows: THREE.Mesh[] = [];
  private mouth: THREE.Mesh;
  private smile: THREE.Mesh;
  private hands = [hand(-1), hand(1)];
  private handAt = [springs(POSES.idle.left, 70, 11), springs(POSES.idle.right, 70, 11)];
  private ladle: THREE.Group;
  private orbit = new THREE.Group();
  private tray = new THREE.Group();
  private confetti: THREE.InstancedMesh;
  private petals: { p: THREE.Vector3; v: THREE.Vector3; spin: number }[] = [];
  private steam: THREE.Sprite[] = [];
  private lean = new Spring(0, 60, 10);
  private tilt = new Spring(0, 60, 10);
  private heard = new Spring(0, 220, 24);
  private look = { x: new Spring(0, 50, 12), y: new Spring(0, 50, 12), to: { x: 0, y: 0 } };
  private grow = new Spring(0, 40, 8);
  private speed = new Spring(0.25, 30, 11);
  private around = 0;
  private blinkAt = 2;
  private away = 4.9;
  private dish = '';

  constructor(orbiting: string[] = []) {
    const n = (RINGS + 1) * (AROUND + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const colors = new Float32Array(n * 3);
    const [low, mid, high, c] = [new THREE.Color('#ffa61a'), new THREE.Color('#e0115f'), new THREE.Color('#ff4f9a'), new THREE.Color()];
    const index: number[] = [];
    for (let i = 0; i <= RINGS; i++) {
      const t = i / RINGS;
      c.copy(t < 0.4 ? low : mid).lerp(t < 0.4 ? mid : high, t < 0.4 ? t / 0.4 : (t - 0.4) / 0.6);
      for (let j = 0; j <= AROUND; j++) {
        c.toArray(colors, (i * (AROUND + 1) + j) * 3);
        if (i < RINGS && j < AROUND) {
          const a = i * (AROUND + 1) + j;
          index.push(a, a + AROUND + 1, a + 1, a + 1, a + AROUND + 1, a + AROUND + 2);
        }
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setIndex(index);
    this.body = mesh(g, clay('#fff', 0.8, { vertexColors: true, side: THREE.DoubleSide, sheen: 0 }));
    this.body.frustumCulled = false;

    const black = clay('#1c0713', 1);
    for (const s of [-1, 1]) {
      const eye = group(
        mesh(new THREE.SphereGeometry(0.16, 28, 20), clay('#fffdf8', 0.9), [0, 0, 0], [0, 0, 0], [0.9, 1.16, 0.55]),
        group(mesh(new THREE.SphereGeometry(0.103, 24, 18), black, [0, 0, 0.045], [0, 0, 0], [0.92, 1.15, 0.6]), mesh(new THREE.SphereGeometry(0.034, 12, 10), clay('#fff', 1, { emissive: '#ffffff', emissiveIntensity: 0.6 }), [0.034, 0.05, 0.105])),
      );
      this.eyes.push(at(eye, [s * 0.215, 0.06, 0.55], [0, s * 0.26, 0]));
      this.brows.push(mesh(new THREE.CapsuleGeometry(0.027, 0.15, 6, 12), clay('#5b1230', 0.5), [s * 0.23, 0.32, 0.565], [0, 0, Math.PI / 2 - s * 0.16]));
      this.head.add(mesh(new THREE.SphereGeometry(0.1, 20, 14), clay('#ff8dbb', 0.4), [s * 0.44, -0.12, 0.46], [0, s * 0.6, 0], [1, 0.62, 0.3]));
    }
    this.smile = mesh(new THREE.TorusGeometry(0.15, 0.03, 12, 32, Math.PI * 0.8), clay('#5b1230', 0.6), [0, -0.1, 0.62], [-0.12, 0, Math.PI + Math.PI * 0.1]);
    this.mouth = mesh(new THREE.SphereGeometry(0.17, 28, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), clay('#5b1230', 0.8, { side: THREE.DoubleSide }), [0, -0.12, 0.57], [0, 0, 0], [1, 0.6, 0.5]);
    this.head.add(...this.eyes, ...this.brows, this.smile, this.mouth, at(turban(), [0, 0.52, -0.05], [-0.16, 0, 0], 0.92));

    this.ladle = at(group(mesh(new THREE.CylinderGeometry(0.035, 0.028, 1.25, 14), clay('#8a5128', 0.4), [0, -0.27, 0]), mesh(new THREE.SphereGeometry(0.17, 24, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), metal('#dfe3e6', 0.25), [0, -0.86, 0], [0, 0, 0], 0.8)), [0, 0, 0]);
    this.hands[1].add(this.ladle);

    orbiting.forEach((name, i) => this.orbit.add(at(cook(name), [0, 0, 0], [0.35, i, 0], 0.4)));
    this.orbit.add(at(group(chilli()), [0, 0, 0], [0, 0, 0.6], 0.75), at(group(lemon([0, 0, 0])), [0, 0, 0], [0, 0, 0], 1.1));

    this.confetti = new THREE.InstancedMesh(new THREE.CircleGeometry(0.07, 6), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), 130);
    this.confetti.frustumCulled = false;
    for (let i = 0; i < 130; i++) this.confetti.setColorAt(i, new THREE.Color(['#ffb31a', '#ff7a00', '#e0115f', '#ffd666', '#6cc24a'][i % 5]));
    this.confetti.visible = false;

    const puff = softDot();
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: i % 2 ? '#fff3dc' : '#ffd0e4', transparent: true, depthWrite: false }));
      this.steam.push(s);
    }
    const floor = mesh(new THREE.CircleGeometry(6, 48), new THREE.ShadowMaterial({ opacity: 0.2 }), [0, 0, 0], [-Math.PI / 2, 0, 0]);
    floor.castShadow = false;
    this.scene.add(pot(), this.body, this.head, ...this.hands, this.orbit, this.tray, this.confetti, ...this.steam, floor);
  }

  /** Where the pointer is, from -1 to 1 each way. */
  watch(x: number, y: number) {
    this.look.to = { x, y };
  }
  /** What Genie holds up while it offers something. */
  hold(dish: string) {
    if (dish === this.dish) return;
    this.dish = dish;
    this.tray.clear();
    if (dish) this.tray.add(at(cook(dish), [0, 0, 0], [0.3, 0, 0], 0.56));
  }
  cheer() {
    this.petals = Array.from({ length: 130 }, () => ({
      p: new THREE.Vector3((Math.random() - 0.5) * 0.5, 2.2, 0.2), spin: Math.random() * 9,
      v: new THREE.Vector3((Math.random() - 0.5) * 5.5, 3 + Math.random() * 4.2, (Math.random() - 0.3) * 3),
    }));
    this.confetti.visible = true;
  }

  fit(aspect: number) {
    // Everything that matters is about 4.1 wide and 4 tall.
    const tall = 3.95 / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.away = Math.max(tall, (4.1 / 2 / Math.tan((this.camera.fov * Math.PI) / 360)) / aspect) + 0.6;
    this.camera.position.set(0, 2.35, this.away);
    this.camera.lookAt(0, 1.78, 0);
  }

  tick(dt: number, time: number) {
    const mood = this.mood;
    const pose = POSES[mood];
    const loud = this.heard.to(Math.min(1, this.level()), dt);
    const up = this.grow.to(1, dt);
    const lean = this.lean.to(pose.lean, dt);
    const tilt = this.tilt.to(pose.tilt, dt);
    const lx = this.look.x.to(mood === 'thinking' ? Math.sin(time * 1.3) * 0.5 : this.look.to.x, dt);
    const ly = this.look.y.to(mood === 'thinking' ? 0.6 : this.look.to.y, dt);

    // The spine: out of the pot, swaying more the higher it gets.
    const headY = POT_TOP + 1.12 * up + Math.sin(time * 1.6) * 0.045 + loud * 0.05;
    const spine = (t: number) => {
      const s = Math.sin(t * 5.2 - time * 1.9) * 0.13 * Math.sin(t * Math.PI) + Math.sin(time * 0.9) * 0.05 * t;
      return { x: s, y: 0.8 + t * (headY + 0.58 - 0.8), z: lean * t * t + Math.cos(t * 4 - time * 1.4) * 0.05 * Math.sin(t * Math.PI) };
    };
    const p = this.body.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i <= RINGS; i++) {
      const t = i / RINGS;
      const c = spine(t);
      const tail = 0.13 + 0.42 * smooth(0.02, 0.4, t);
      const chest = tail * 0.86 - 0.1 * bump(t, 0.52, 0.1);
      const headR = 0.62 * Math.sqrt(Math.max(0, 1 - Math.pow((t - FACE) / 0.3, 2)));
      const r = Math.max(headR, t > FACE ? 0 : chest) * (0.4 + 0.6 * up);
      for (let j = 0; j <= AROUND; j++) {
        const a = (j / AROUND) * Math.PI * 2;
        const ripple = 1 + Math.sin(a * 3 + t * 9 - time * 3) * 0.045 * (1 - t) + Math.sin(a * 2 - time * 5 + t * 6) * loud * 0.05;
        p.setXYZ(i * (AROUND + 1) + j, c.x + Math.cos(a) * r * ripple, c.y, c.z + Math.sin(a) * r * ripple);
      }
    }
    p.needsUpdate = true;
    this.body.geometry.computeVertexNormals();

    const top = spine(FACE);
    this.head.position.set(top.x, top.y, top.z);
    this.head.rotation.set(-ly * 0.16 + lean * 0.2, lx * 0.34, tilt);
    this.head.scale.setScalar(0.3 + 0.7 * up);

    if (time > this.blinkAt) this.blinkAt = time + (Math.random() < 0.2 ? 0.25 : 2 + Math.random() * 3);
    const shut = Math.max(0, 1 - Math.abs(this.blinkAt - time - 0.09) / 0.09);
    const wide = mood === 'listening' ? 1.12 : mood === 'celebrating' ? 0.55 : 1;
    this.eyes.forEach(e => {
      e.scale.y = Math.max(0.06, wide * (1 - shut));
      e.children[1].position.set(lx * 0.05, ly * 0.05, 0.012);
    });
    this.brows.forEach(b => (b.position.y = 0.325 + pose.brows + loud * 0.03));
    const open = mood === 'speaking' ? 0.12 + loud * 0.95 : mood === 'celebrating' ? 0.9 : 0;
    this.mouth.visible = open > 0.02;
    this.mouth.scale.set(1 - open * 0.12, Math.max(0.15, open * 1.25), 0.5);
    this.smile.visible = !this.mouth.visible;

    [pose.left, pose.right].forEach((target, h) => {
      const s = h ? 1 : -1;
      const wave = mood === 'celebrating' ? Math.sin(time * 11 + h * 2) * 0.13 : mood === 'speaking' ? Math.sin(time * 4 + h * 2.2) * 0.1 * (0.4 + loud) : Math.sin(time * 1.7 + h * 1.4) * 0.04;
      const stir: Vec = mood === 'thinking' && h ? [Math.cos(time * 4) * 0.07, 0, Math.sin(time * 4) * 0.07] : [0, 0, 0];
      const o = this.hands[h].position;
      const [x, y, z] = this.handAt[h].map((spring, k) => spring.to(target[k] + stir[k], dt));
      o.set(top.x * 0.7 + x, headY - 0.42 + y + wave, top.z + z);
      this.hands[h].rotation.set(mood === 'offering' ? -1.2 : mood === 'thinking' && h ? 0.12 + Math.sin(time * 4) * 0.1 : 0, mood === 'listening' && h ? -0.9 : 0, mood === 'celebrating' ? -s * 0.35 + wave : mood === 'offering' ? 0 : mood === 'thinking' && h ? -0.3 + Math.cos(time * 4) * 0.1 : s * -0.2);
      this.hands[h].scale.setScalar(Math.max(0.01, up));
    });
    this.ladle.scale.setScalar(damp(this.ladle.scale.x, mood === 'thinking' ? 1 : 0.001, 10, dt));

    // Food circles while Genie waits, and hurries while it searches.
    this.around += this.speed.to(mood === 'thinking' ? 1.5 : 0.26, dt) * dt;
        const shown = mood === 'offering' || mood === 'celebrating' ? 0 : 1;
    this.orbit.children.forEach((o, i, all) => {
      const a = this.around + (i / all.length) * Math.PI * 2;
      // A tilted ring: low in front of the pot and high behind the turban, so nothing crosses the hands or the face.
      o.position.set(Math.cos(a) * 1.66, 1.72 - Math.sin(a) * 1.05 + Math.sin(time + i * 2) * 0.05, Math.sin(a) * 1.5);
      o.rotation.y += dt * 0.6;
      const size = (i < all.length - 2 ? 0.3 : 0.7) * up * (0.82 + Math.sin(a) * 0.18);
      o.scale.setScalar(damp(o.scale.x, shown ? size : 0.001, 7, dt));
    });

    this.tray.position.set(top.x * 0.7, headY - 0.94 + Math.sin(time * 2) * 0.03, top.z + 0.98);
    this.tray.rotation.y = Math.sin(time * 0.8) * 0.25;
    this.tray.scale.setScalar(damp(this.tray.scale.x, mood === 'offering' && this.dish ? 1 : 0.001, 9, dt));

    this.steam.forEach((s, i) => {
      const t = (time * 0.22 + i / this.steam.length) % 1;
      s.position.set(Math.sin(i * 2.4 + t * 3) * (0.45 + t * 0.7), 1 + t * 1.7, Math.cos(i * 2.4 + t * 2) * 0.5 - 0.2);
      s.scale.setScalar(0.3 + t * 0.8);
      s.material.opacity = Math.sin(t * Math.PI) * 0.34 * up;
    });

    if (this.confetti.visible) {
      const o = new THREE.Object3D();
      this.petals.forEach((q, i) => {
        q.v.y -= 6.5 * dt;
        q.v.multiplyScalar(1 - 0.9 * dt);
        q.p.addScaledVector(q.v, dt);
        o.position.copy(q.p);
        o.rotation.set(time * 3 + q.spin, q.spin, time * 2 + q.spin);
        o.updateMatrix();
        this.confetti.setMatrixAt(i, o.matrix);
      });
      this.confetti.instanceMatrix.needsUpdate = true;
      this.confetti.visible = this.petals.some(q => q.p.y > -1.5);
    }
  }
}

const smooth = (from: number, to: number, x: number) => THREE.MathUtils.smoothstep(x, from, to);
const bump = (t: number, middle: number, width: number) => Math.exp(-Math.pow((t - middle) / width, 2));
const damp = THREE.MathUtils.damp;

function softDot(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
