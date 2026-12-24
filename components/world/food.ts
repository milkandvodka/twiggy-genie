/** Every dish on the menus, modelled from a few kitchen parts. A dish sits on y = 0 and is about 2 wide. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { at, clay, dice, group, lumpy, many, mesh, metal, tube, turned, type Vec } from './kit';

const TAU = Math.PI * 2;
type Dice = ReturnType<typeof dice>;

// ---------------------------------------------------------------- crockery

const plate = (color = '#fffaf0', r = 1.15) =>
  mesh(turned([[0, 0.02], [r * 0.6, 0.02], [r * 0.72, 0.05], [r * 0.98, 0.17], [r, 0.2], [r * 0.97, 0.21], [r * 0.7, 0.1], [r * 0.58, 0.07], [0, 0.07]]), clay(color, 0.75));
const bowl = (color: string, r = 0.95, h = 0.62) =>
  mesh(turned([[0, 0], [r * 0.42, 0], [r * 0.5, 0.05], [r * 0.86, h * 0.5], [r, h], [r * 0.95, h + 0.03], [r * 0.9, h * 0.94], [r * 0.76, h * 0.5], [r * 0.4, 0.1], [0, 0.08]]), clay(color, 0.8));
const steel = (r = 0.95, h = 0.5) => {
  const b = bowl('#fff', r, h);
  b.material = metal('#dfe3e6', 0.22);
  return b;
};
const kadai = () => {
  const iron = metal('#4a4240', 0.42);
  const pan = bowl('#000', 1, 0.55);
  pan.material = metal('#b4683a', 0.3);
  return group(pan, ...[-1, 1].map(s => mesh(new THREE.TorusGeometry(0.17, 0.045, 12, 24, Math.PI), iron, [s * 0.98, 0.5, 0], [Math.PI / 2, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2])));
};
const leaf = (length = 2.4, width = 1.35) => {
  const g = new THREE.PlaneGeometry(length, width, 40, 16);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y] = [p.getX(i) / (length / 2), p.getY(i) / (width / 2)];
    const w = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x), 3.2)), 0.6);
    p.setXYZ(i, p.getX(i), Math.abs(y) * 0.09 + Math.sin(x * 26) * 0.008 * Math.abs(y), p.getY(i) * w);
  }
  g.computeVertexNormals();
  return group(mesh(g, clay('#3d9a3f', 0.5, { side: THREE.DoubleSide }), [0, 0.03, 0]), mesh(tube([[-length / 2, 0.035, 0], [length / 2, 0.035, 0]], 0.02), clay('#8bcf62', 0.4)));
};
const board = () => mesh(new RoundedBoxGeometry(2.1, 0.12, 1.5, 4, 0.06), clay('#a9693c', 0.3), [0, 0.06, 0]);

// ---------------------------------------------------------------- food

const dome = (r: number, h: number) => (x: number, z: number) => h * Math.sqrt(Math.max(0, 1 - (x * x + z * z) / (r * r)));
/** Points spread evenly over a round surface. */
const spread = (i: number, n: number, r: number): [number, number] => [Math.sqrt((i + 0.5) / n) * r * Math.cos(i * 2.39996), Math.sqrt((i + 0.5) / n) * r * Math.sin(i * 2.39996)];

function heap(d: Dice, colors: string[], { r = 0.82, h = 0.42, y = 0.3, n = 520, long = 2.4, size = 0.034, gloss = 0.35 } = {}) {
  const top = dome(r, h);
  return group(
    mesh(new THREE.SphereGeometry(r * 0.97, 40, 20, 0, TAU, 0, Math.PI / 2), clay(colors[0], 0.2), [0, y - 0.03, 0], [0, 0, 0], [1, h / r, 1]),
    many(n, new THREE.CapsuleGeometry(size, size * long, 3, 6), gloss, (o, i) => {
      const [x, z] = spread(i, n, r);
      o.position.set(x, y + top(x, z) + d(-0.015, 0.02), z);
      o.rotation.set(d(0, 3), d(0, 6), Math.PI / 2 + d(-0.5, 0.5));
      return colors[Math.floor(d(0, colors.length))];
    }),
  );
}
const gravy = (color: string, r = 0.84, y = 0.46) =>
  mesh(lumpy(new THREE.SphereGeometry(r, 48, 16, 0, TAU, 0, Math.PI / 2), 0.012, 7), clay(color, 0.95), [0, y, 0], [0, 0, 0], [1, 0.08, 1]);
const cream = (r = 0.5, y = 0.55) =>
  mesh(tube(Array.from({ length: 26 }, (_, i): Vec => [Math.cos(i * 0.62) * r * (i / 26), y, Math.sin(i * 0.62) * r * (i / 26)]), 0.022, 160), clay('#fff6e2', 0.8));
const cube = (color: string, p: Vec, turn: Vec, s = 0.26) => mesh(new RoundedBoxGeometry(s, s * 0.8, s, 3, s * 0.14), clay(color, 0.45), p, turn);
const lump = (color: string, p: Vec, s = 0.2, seed = 1, gloss = 0.7) => mesh(lumpy(new THREE.IcosahedronGeometry(s, 5), 0.09, 11, seed), clay(color, gloss), p, [seed, seed * 2, 0], [1.2, 0.85, 1]);
/** Pieces laid in a ring, plus one in the middle. */
const ring = (n: number, r: number, y: number, make: (p: Vec, i: number, angle: number) => THREE.Object3D, middle = true) =>
  group(...Array.from({ length: n }, (_, i) => make([Math.cos((i / n) * TAU) * r, y, Math.sin((i / n) * TAU) * r], i, (i / n) * TAU)), middle && make([0, y + 0.06, 0], n, 0.6));
const herbs = (d: Dice, y: number, n = 16, r = 0.6, colors = ['#3fa535', '#6cc24a', '#2f8a2c']) =>
  many(n, new THREE.SphereGeometry(0.06, 8, 6), 0.4, (o, i) => {
    const [x, z] = spread(i, n, r);
    o.position.set(x + d(-0.06, 0.06), y + d(0, 0.05), z + d(-0.06, 0.06));
    o.rotation.set(d(-0.6, 0.6), d(0, 6), d(-0.6, 0.6));
    o.scale.set(1.25, 0.22, 0.75);
    return colors[i % colors.length];
  });
const bits = (d: Dice, colors: string[], y: number, n: number, r: number, s = 0.045, h = 0) => {
  const top = dome(r * 1.25, h);
  return many(n, new RoundedBoxGeometry(s * 1.6, s * 1.6, s * 1.6, 2, s * 0.4), 0.45, (o, i) => {
    const [x, z] = spread(i, n, r);
    o.position.set(x, y + top(x, z), z);
    o.rotation.set(d(0, 3), d(0, 3), d(0, 3));
    return colors[i % colors.length];
  });
};
const chilli = (color = '#d7261e', p: Vec = [0, 0, 0], turn: Vec = [0, 0, 0], s = 1) => {
  const body = tube([[-0.34, 0.1, 0], [-0.12, 0.02, 0], [0.14, 0.02, 0.03], [0.36, 0.12, 0.05]], 0.062, 30);
  const pos = body.attributes.position;
  const path = new THREE.CatmullRomCurve3([[-0.34, 0.1, 0], [-0.12, 0.02, 0], [0.14, 0.02, 0.03], [0.36, 0.12, 0.05]].map(q => new THREE.Vector3(...(q as Vec))));
  for (let ring = 0; ring <= 30; ring++) {
    const c = path.getPointAt(ring / 30);
    const k = Math.pow(1 - ring / 30, 0.45) * Math.min(1, 0.55 + ring / 8);
    for (let j = 0; j <= 10; j++) {
      const i = ring * 11 + j;
      pos.setXYZ(i, c.x + (pos.getX(i) - c.x) * k, c.y + (pos.getY(i) - c.y) * k, c.z + (pos.getZ(i) - c.z) * k);
    }
  }
  body.computeVertexNormals();
  return at(group(mesh(body, clay(color, 0.95)), mesh(tube([[-0.33, 0.1, 0], [-0.42, 0.16, 0], [-0.46, 0.24, 0.02]], 0.024, 12), clay('#3f8f34', 0.5)), mesh(new THREE.SphereGeometry(0.055, 12, 8), clay('#3f8f34', 0.5), [-0.33, 0.1, 0])), p, turn, s);
};
const lemon = (p: Vec, turn: Vec = [0.2, 0, 0], s = 1) =>
  at(group(mesh(new THREE.SphereGeometry(0.2, 24, 16, 0, Math.PI), clay('#f7d438', 0.7)), mesh(new THREE.CircleGeometry(0.195, 24), clay('#fff3a8', 0.8, { side: THREE.DoubleSide })), mesh(new THREE.CircleGeometry(0.165, 8), clay('#f9e15c', 0.9, { side: THREE.DoubleSide }), [0, 0, -0.004])), p, turn, s);
const onion = (p: Vec, r = 0.17, turn: Vec = [Math.PI / 2, 0, 0]) => mesh(new THREE.TorusGeometry(r, 0.022, 8, 28), clay('#c55a9a', 0.7), p, turn);
const katori = (fill: string, p: Vec, s = 0.34) => at(group(steel(1, 0.62), gravy(fill, 0.86, 0.46)), p, [0, 0, 0], s);
const peanut = (p: Vec, turn: Vec, s = 1) => at(group(mesh(new THREE.SphereGeometry(0.06, 12, 10), clay('#dfa65a', 0.4), [-0.04, 0, 0]), mesh(new THREE.SphereGeometry(0.055, 12, 10), clay('#dfa65a', 0.4), [0.045, 0, 0])), p, turn, s);
const egg = (p: Vec, turn: Vec = [0, 0, 0], s = 1) =>
  at(group(mesh(new THREE.SphereGeometry(0.24, 28, 16, 0, TAU, 0, Math.PI / 2), clay('#fffdf6', 0.6), [0, 0, 0], [Math.PI, 0, 0], [0.82, 0.8, 1.1]), mesh(new THREE.CircleGeometry(0.24, 32), clay('#fffdf6', 0.6), [0, 0.001, 0], [-Math.PI / 2, 0, 0], [0.82, 1.1, 1]), mesh(new THREE.SphereGeometry(0.115, 20, 12), clay('#f6a313', 0.6), [0, 0, 0.02], [0, 0, 0], [1, 0.4, 1])), p, turn, s);
const drumstick = (color: string, p: Vec, turn: Vec, s = 1) =>
  at(group(mesh(lumpy(turned([[0, -0.3], [0.17, -0.22], [0.22, -0.02], [0.13, 0.2], [0.06, 0.32], [0, 0.34]], 28), 0.05, 12), clay(color, 0.75)), mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 12), clay('#fff3dc', 0.4), [0, 0.42, 0]), mesh(new THREE.SphereGeometry(0.05, 12, 8), clay('#fff3dc', 0.4), [-0.03, 0.56, 0]), mesh(new THREE.SphereGeometry(0.05, 12, 8), clay('#fff3dc', 0.4), [0.03, 0.56, 0])), p, turn, s);
const bun = (color: string, p: Vec, [w, h, dp]: Vec = [0.42, 0.26, 0.42]) => mesh(new THREE.SphereGeometry(1, 36, 20, 0, TAU, 0, Math.PI / 2), clay(color, 0.55), p, [0, 0, 0], [w, h, dp]);
const breadBase = (p: Vec, [w, h, dp]: Vec = [0.42, 0.14, 0.42]) => mesh(new THREE.CylinderGeometry(1, 0.92, 1, 36), clay('#f3d19c', 0.25), p, [0, 0, 0], [w, h, dp]);
const flatbread = (r: number, y: number, tone: string, seed: number, turn: Vec = [0, 0, 0]) => {
  const d = dice(`bread${seed}`);
  return group(
    mesh(lumpy(new THREE.CylinderGeometry(r, r * 0.98, 0.06, 48, 2), 0.018, 8, seed), clay(tone, 0.35), [0, y, 0], turn),
    many(16, new THREE.CylinderGeometry(0.07, 0.07, 0.012, 14), 0.2, (o, i) => {
      const [x, z] = spread(i, 16, r * 0.82);
      o.position.set(x + d(-0.05, 0.05), y + 0.034, z + d(-0.05, 0.05));
      o.scale.set(d(0.5, 1.4), 1, d(0.5, 1.4));
      return '#a35f22';
    }),
  );
};
const prawn = (p: Vec, turn: Vec, s = 1) => {
  const parts = Array.from({ length: 8 }, (_, i) => mesh(new THREE.SphereGeometry(0.13 - i * 0.011, 18, 12), clay(i % 2 ? '#f58a5b' : '#fb9f70', 0.85), [Math.cos(i * 0.5) * 0.22, 0, Math.sin(i * 0.5) * 0.22], [0, -i * 0.5, 0], [0.75, 1, 1]));
  return at(group(...parts, ...[-0.3, 0.3].map(a => mesh(new THREE.ConeGeometry(0.07, 0.2, 10), clay('#e2502e', 0.8), [Math.cos(4.1) * 0.24 + a * 0.2, 0, Math.sin(4.1) * 0.25 + 0.02], [Math.PI / 2, 0, 1.9 + a], [1, 1, 0.4]))), p, turn, s);
};
const crab = () => {
  const shell = clay('#e2482a', 0.9);
  const side = (s: number) => [
    ...[0, 1, 2].map(i => mesh(tube([[s * 0.4, 0.08, 0.12 - i * 0.18], [s * 0.72, 0.24, 0.16 - i * 0.24], [s * 0.94, -0.04, 0.2 - i * 0.32]], 0.045, 16), shell)),
    mesh(tube([[s * 0.34, 0.1, 0.24], [s * 0.6, 0.2, 0.44], [s * 0.44, 0.16, 0.66]], 0.07, 16), shell),
    mesh(new THREE.SphereGeometry(0.17, 20, 14), shell, [s * 0.38, 0.16, 0.76], [0, s * 0.5, 0], [0.8, 0.6, 1.2]),
    mesh(new THREE.ConeGeometry(0.07, 0.28, 12), shell, [s * 0.27, 0.17, 0.95], [Math.PI / 2, 0, s * 0.35]),
    mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 8), shell, [s * 0.13, 0.27, 0.32]),
    mesh(new THREE.SphereGeometry(0.05, 14, 10), clay('#1d1412', 1), [s * 0.13, 0.37, 0.32]),
  ];
  return group(mesh(lumpy(new THREE.SphereGeometry(0.46, 36, 20), 0.03, 8), shell, [0, 0.12, 0], [0, 0, 0], [1.1, 0.48, 0.82]), ...side(1), ...side(-1));
};
const greens = (d: Dice, y: number, n = 15, r = 0.72) =>
  group(...Array.from({ length: n }, (_, i) => {
    const [x, z] = spread(i, n, r);
    const g = new THREE.SphereGeometry(0.3, 18, 10, 0, TAU, 0, 1.1);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + Math.sin(Math.atan2(p.getZ(k), p.getX(k)) * 7) * 0.05 * Math.hypot(p.getX(k), p.getZ(k)) * 3);
    g.computeVertexNormals();
    return mesh(g, clay(['#58b03c', '#7ccb4f', '#3d9435', '#a3d86c'][i % 4], 0.5, { side: THREE.DoubleSide }), [x, y - 0.14 + d(0, 0.1), z], [d(-0.8, 0.8), d(0, 6), d(-0.8, 0.8)], [1, 0.7, 1.1]);
  }));
const tomato = (p: Vec, turn: Vec, s = 1) => at(group(mesh(new THREE.SphereGeometry(0.15, 20, 14, 0, Math.PI), clay('#e5301f', 0.95)), mesh(new THREE.CircleGeometry(0.147, 24), clay('#f4705a', 0.8, { side: THREE.DoubleSide }))), p, turn, s);
const noodles = (d: Dice, color: string, y: number) =>
  group(...Array.from({ length: 30 }, (_, i) => {
    const [a, r, lift] = [d(0, TAU), d(0.15, 0.62), dome(0.9, 0.34)(i / 40, 0)];
    const c: Vec = [Math.cos(a) * d(0, 0.32), y + lift * d(0.4, 1), Math.sin(a) * d(0, 0.32)];
    return mesh(tube(Array.from({ length: 9 }, (_, k): Vec => [c[0] + Math.cos((k / 9) * TAU + a) * r * d(0.75, 1), c[1] + Math.sin(k * 1.7 + i) * 0.055, c[2] + Math.sin((k / 9) * TAU + a) * r * d(0.75, 1)]), 0.034, 70, true), clay(i % 3 ? color : '#f7cf7a', 0.75));
  }));
const sticks = () => group(...[0, 0.13].map(o => mesh(new THREE.CylinderGeometry(0.022, 0.034, 2, 10), clay('#c42b1c', 0.8), [0.28 + o, 0.86, 0.12 - o], [0.25, 0.3 + o, 1.22])));
const strips = (d: Dice, colors: string[], y: number, n = 14, r = 0.55) =>
  many(n, new RoundedBoxGeometry(0.28, 0.035, 0.05, 2, 0.015), 0.6, (o, i) => {
    const [x, z] = spread(i, n, r);
    o.position.set(x, y + dome(r * 1.3, 0.2)(x, z), z);
    o.rotation.set(d(-0.4, 0.4), d(0, 6), d(-0.4, 0.4));
    return colors[i % colors.length];
  });
const scoop = (color: string, p: Vec, r = 0.3) => mesh(lumpy(new THREE.SphereGeometry(r, 32, 24), 0.035, 14), clay(color, 0.4), p);

// ---------------------------------------------------------------- recipes

const curry = (color: string, on: (d: Dice) => THREE.Object3D[], dish: () => THREE.Object3D = () => bowl('#0f5c46')) => (d: Dice) => [dish(), gravy(color), ...on(d)];
const RICE = ['#fffaf0', '#fff3dc', '#fdf0d0'];
const biryani = (d: Dice) => [
  mesh(turned([[0, 0], [0.62, 0], [0.98, 0.26], [0.98, 0.5], [0.8, 0.66], [0.86, 0.74], [0.8, 0.76], [0.74, 0.66], [0.9, 0.46], [0.6, 0.1], [0, 0.08]]), clay('#b5532c', 0.3)),
  heap(d, ['#fff4d8', '#fbe3a4', '#f7a82e', '#fff8ea', '#f2c14b'], { r: 0.78, h: 0.36, y: 0.64 }), herbs(d, 0.98, 10, 0.45),
];
const paneer = '#fff3dc';
const seared = '#f5cf93';

const MENU: Record<string, (d: Dice) => (THREE.Object3D | false)[]> = {
  'Mysore Masala Dosa': d => dosa(d, '#d9772b'),
  'Masala Dosa': d => dosa(d, '#e8a33d'),
  'Chettinad Chicken': curry('#7c2d12', d => [drumstick('#a4491d', [-0.22, 0.66, 0.05], [1.2, 0.4, 0.5]), drumstick('#a4491d', [0.3, 0.64, -0.12], [1.2, -1.9, 0.4], 0.9), herbs(d, 0.58, 10), chilli('#b71c12', [0.1, 0.6, 0.48], [0, 0.4, 0], 0.7)], () => bowl('#2b2b2b')),
  'Rava Upma': d => [plate('#1f7a5c'), heap(d, ['#fbe7a8', '#f7dc8c', '#fdf0c4'], { r: 0.72, h: 0.46, y: 0.08, n: 700, long: 0.4, size: 0.036 }), bits(d, ['#4caf3d', '#f08a24', '#8a4b1d'], 0.12, 26, 0.55, 0.036, 0.46), chilli('#3f9a34', [0.1, 0.58, 0.05], [0.2, 0.5, 0.1], 0.6), lemon([0.72, 0.24, 0.34], [-0.5, 0.4, 0])],
  'Idli Sambar': d => [plate('#f4f1ea', 1.2), ...[[-0.42, 0.2, 0.28], [-0.5, 0.2, -0.34], [0.02, 0.26, -0.05]].map(([x, y, z]) => mesh(new THREE.SphereGeometry(0.36, 36, 24), clay('#fffdf7', 0.2), [x, y, z], [0, 0, 0], [1, 0.45, 1])), katori('#cf6a1c', [0.62, 0.08, 0.28], 0.4), katori('#dff0cf', [0.5, 0.08, -0.52], 0.28), herbs(d, 0.42, 5, 0.12)],
  'Medu Vada': d => [plate('#c4342a', 1.15), ...[[-0.36, 0.23, 0.3, 0], [-0.36, 0.23, -0.36, 0], [-0.2, 0.52, -0.02, 0.25]].map(([x, y, z, t], i) => mesh(lumpy(new THREE.TorusGeometry(0.24, 0.14, 20, 40), 0.03, 14, i), clay('#c97b28', 0.45), [x, y, z], [Math.PI / 2 + t, 0, 0])), katori('#eaf5df', [0.52, 0.08, 0.3], 0.36), katori('#cf6a1c', [0.52, 0.08, -0.4], 0.32), herbs(d, 0.36, 4, 0.1)],
  'Lemon Rice': d => [leaf(), heap(d, ['#ffe14d', '#ffd52e', '#fff0a0'], { r: 0.68, h: 0.48, y: 0.05 }), ...[0, 1, 2, 3, 4].map(i => peanut([Math.cos(i * 1.3) * 0.36, 0.5 - (i % 2) * 0.05, Math.sin(i * 1.3) * 0.36], [0, i, 0.4])), lemon([0.8, 0.2, 0.22], [-0.5, 0.5, 0], 1.1), herbs(d, 0.5, 7, 0.4)],

  'Veg Manchurian': curry('#5a1f10', d => [ring(5, 0.44, 0.6, (p, i) => lump('#8c3516', p, 0.22, i + 1, 0.95)), herbs(d, 0.78, 12, 0.5, ['#7ccb4f', '#4caf3d'])], () => bowl('#e9e2d5')),
  'Kung Pao Chicken': curry('#6d2310', d => [ring(5, 0.46, 0.58, (p, i) => lump('#c26a2c', p, 0.17, i + 2, 0.9)), chilli('#d7261e', [0.2, 0.64, 0.2], [0, 1, 0], 0.7), chilli('#d7261e', [-0.26, 0.64, -0.16], [0, 2.6, 0], 0.7), ...[0, 1, 2, 3].map(i => peanut([Math.cos(i * 1.7 + 0.5) * 0.3, 0.7, Math.sin(i * 1.7 + 0.5) * 0.3], [0, i, 0]))], () => bowl('#1c2f4a')),
  'Chilli Paneer': curry('#a32a12', d => [ring(5, 0.46, 0.6, (p, i) => cube(seared, p, [d(-0.4, 0.4), i, d(-0.3, 0.3)], 0.27)), strips(d, ['#3f9a34', '#d7261e', '#58b03c'], 0.62, 10)], () => bowl('#e9e2d5')),
  'Schezwan Fried Rice': d => [bowl('#1b1b1f'), heap(d, ['#f2843a', '#e8641f', '#f9ab5e'], { h: 0.38, y: 0.5 }), bits(d, ['#4caf3d', '#ffd23e', '#d7261e'], 0.56, 24, 0.6, 0.042, 0.36), chilli('#d7261e', [0, 0.92, 0.05], [0.1, 0.6, 0], 0.75), sticks()],
  'Egg Fried Rice': d => [bowl('#1f6f8b'), heap(d, RICE, { h: 0.38, y: 0.5 }), bits(d, ['#ffc928', '#4caf3d', '#ffda5c', '#f08a24'], 0.56, 34, 0.62, 0.05, 0.36), sticks()],
  'Veg Hakka Noodles': d => [bowl('#c4342a'), noodles(d, '#efb95a', 0.5), strips(d, ['#4caf3d', '#f0632a', '#fff3dc', '#d7261e'], 0.72, 18, 0.5), sticks()],

  'Paneer Biryani': d => [...biryani(d), ring(4, 0.4, 0.98, (p, i) => cube(seared, p, [d(-0.3, 0.3), i, 0.2], 0.24), false)],
  'Egg Biryani': d => [...biryani(d), egg([-0.26, 1.06, 0.18], [0.5, 0.3, 0.2]), egg([0.32, 1.02, -0.06], [0.2, 1.4, -0.4])],
  'Veg Dum Biryani': d => [...biryani(d), bits(d, ['#4caf3d', '#f0762a', '#fff0d0', '#d7261e'], 0.72, 26, 0.6, 0.055, 0.34), herbs(d, 1.04, 8, 0.25)],
  'Mutton Biryani': d => [...biryani(d), ...[[-0.3, 1.02, 0.12], [0.28, 1, -0.16], [0.1, 1.02, 0.34]].map((p, i) => lump('#6b2f17', p as Vec, 0.2, i + 3))],
  'Hyderabadi Chicken Biryani': d => [...biryani(d), drumstick('#b9581f', [-0.12, 1.1, 0.12], [1.1, 0.5, 0.7]), chilli('#3f9a34', [0.36, 1, 0.12], [0, 1.2, 0.2], 0.6)],

  'Pav Bhaji': d => [plate('#f6efe2', 1.2), at(group(bowl('#2b2b2b', 0.95), gravy('#cf3b17'), cube('#ffe36b', [0, 0.6, 0], [0, 0.4, 0], 0.24), herbs(d, 0.56, 10, 0.55)), [0.36, 0.08, 0.05], [0, 0, 0], 0.66), breadBase([-0.62, 0.18, 0.3], [0.33, 0.13, 0.33]), bun('#d98a35', [-0.62, 0.24, 0.3], [0.35, 0.26, 0.35]), breadBase([-0.55, 0.18, -0.4], [0.33, 0.13, 0.33]), bun('#d98a35', [-0.55, 0.24, -0.4], [0.35, 0.26, 0.35])],
  'Vada Pav': () => [board(), breadBase([0, 0.22, 0], [0.66, 0.2, 0.66]), mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.05, 40), clay('#4d9a33', 0.8), [0, 0.35, 0]), mesh(lumpy(new THREE.SphereGeometry(0.56, 40, 28), 0.025, 15), clay('#e09a2f', 0.5), [0, 0.56, 0], [0, 0, 0], [1, 0.6, 1]), bun('#d98a35', [0, 0.72, 0], [0.7, 0.5, 0.7]), chilli('#3f9a34', [0.6, 0.18, 0.5], [0, 0.6, 0], 0.9)],
  'Pani Puri': () => [plate('#f6efe2', 1.25), ring(5, 0.72, 0.36, (p, i) => i > 4 ? group() : at(group(mesh(new THREE.SphereGeometry(0.27, 28, 20, 0, TAU, 0.75, Math.PI), clay('#dc9a3e', 0.4, { side: THREE.DoubleSide })), mesh(new THREE.SphereGeometry(0.19, 20, 12), clay('#8a5a24', 0.4), [0, 0.09, 0], [0, 0, 0], [1, 0.5, 1]), mesh(new THREE.SphereGeometry(0.05, 10, 8), clay('#4caf3d', 0.4), [0.03, 0.2, 0.02])), p)), katori('#5e9b2b', [0, 0.08, 0], 0.4)],
  Dabeli: d => [board(), breadBase([0, 0.22, 0], [0.64, 0.2, 0.64]), mesh(lumpy(new THREE.CylinderGeometry(0.68, 0.68, 0.24, 40), 0.03, 12), clay('#a13d1b', 0.6), [0, 0.42, 0]), many(60, new THREE.SphereGeometry(0.05, 10, 8), 0.8, (o, i) => { o.position.set(Math.cos(i) * 0.69, 0.32 + d(0, 0.22), Math.sin(i) * 0.69); return ['#c2185b', '#f7c948', '#dfa65a'][i % 3]; }), bun('#d98a35', [0, 0.52, 0], [0.68, 0.46, 0.68])],
  'Bhel Puri': d => [bowl('#f7b90f'), heap(d, ['#fff2d2', '#f7d58b', '#ffe9b8', '#e8a33d'], { h: 0.4, y: 0.5, n: 420, long: 0.7, size: 0.05 }), bits(d, ['#d7261e', '#c2185b', '#4caf3d', '#7a3b12'], 0.58, 36, 0.6, 0.04, 0.38), herbs(d, 0.92, 9, 0.35)],
  'Chicken Kathi Roll': d => [board(), ...[-0.32, 0.32].map((z, i) => at(group(mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.95, 36, 1, true), clay('#e8b565', 0.35, { side: THREE.DoubleSide }), [0, 0.32, 0]), mesh(new THREE.CylinderGeometry(0.275, 0.25, 0.85, 36), clay(i ? '#e0115f' : '#ffffff', 0.3), [0, -0.12, 0]), bits(d, ['#a4491d', '#c55a9a', '#58b03c', '#d7261e'], 0.74, 16, 0.19, 0.055, 0.1)), [i * 0.12 - 0.1, 0.4, z], [0, i * 0.2, -Math.PI / 2 + 0.12]))],

  'Sprouts Chaat': d => [bowl('#fffaf0'), heap(d, ['#a7cf5b', '#c6e08a', '#8dbb45'], { h: 0.36, y: 0.5, n: 220, long: 0.3, size: 0.07 }), bits(d, ['#d7261e', '#c55a9a', '#fff0d0'], 0.6, 24, 0.55, 0.045, 0.34), herbs(d, 0.88, 8, 0.4), lemon([0.5, 0.78, 0.32], [-0.4, 0.4, 0])],
  'Paneer Tikka Salad': d => [plate('#fffaf0', 1.2), greens(d, 0.2, 16, 0.75), ring(5, 0.48, 0.42, (p, i) => cube('#f0953c', p, [d(-0.4, 0.4), i, d(-0.3, 0.3)], 0.27)), tomato([0.62, 0.36, 0.34], [0.3, 2.4, 0]), tomato([-0.56, 0.36, 0.44], [0.2, 0.4, 0]), onion([0.1, 0.5, 0.36], 0.16, [1.2, 0.3, 0])],
  'Millet Khichdi': d => [bowl('#0f5c46'), heap(d, ['#f3cf62', '#e9bb45', '#f9e08e'], { h: 0.24, y: 0.5, n: 620, long: 0.2, size: 0.045, gloss: 0.7 }), cube('#ffe98f', [0, 0.78, 0], [0, 0.5, 0], 0.22), herbs(d, 0.7, 10, 0.55), bits(d, ['#f08a24', '#4caf3d'], 0.55, 14, 0.6, 0.045, 0.22)],
  'Grilled Chicken Bowl': d => [bowl('#fffaf0'), heap(d, RICE, { h: 0.2, y: 0.5 }), at(greens(d, 0, 6, 0.26), [-0.42, 0.68, -0.2]), ...[0, 1, 2, 3].map(i => mesh(new RoundedBoxGeometry(0.62, 0.15, 0.16, 3, 0.06), clay(i % 2 ? '#c57a35' : '#b5662a', 0.6), [0.2, 0.74, -0.24 + i * 0.19], [0.15, 0.15, 0.08])), egg([-0.32, 0.78, 0.36], [0.2, 0.4, 0]), tomato([0.05, 0.78, 0.56], [0, 2, 0], 0.9)],
  'Quinoa Salad': d => [bowl('#1f6f8b'), heap(d, ['#f3e2b8', '#e9d29a', '#c98a5a'], { h: 0.3, y: 0.5, n: 760, long: 0.05, size: 0.036 }), at(greens(d, 0, 6, 0.3), [0.4, 0.72, -0.24]), bits(d, ['#4caf3d', '#d7261e', '#ffd23e', '#c2185b'], 0.56, 30, 0.6, 0.055, 0.3), tomato([-0.3, 0.84, 0.24], [0.1, 0.5, 0])],

  Rasmalai: d => [bowl('#f6b7cb', 1, 0.42), gravy('#fff0b8', 0.86, 0.3), ...[[-0.34, 0.4, 0.14], [0.34, 0.4, 0.2], [0.02, 0.4, -0.36]].map(p => mesh(lumpy(new THREE.CylinderGeometry(0.29, 0.3, 0.17, 36, 3), 0.02, 9), clay('#fff7cf', 0.45), p as Vec)), herbs(d, 0.5, 12, 0.5, ['#7db83a', '#e8641f', '#a5cf5d'])],
  'Fruit Custard': d => [bowl('#eaf6ff', 0.95, 0.7), gravy('#ffdc62', 0.84, 0.56), ring(7, 0.5, 0.68, (p, i) => i % 3 === 0 ? mesh(new THREE.SphereGeometry(0.13, 20, 14), clay('#c2185b', 0.9), p) : i % 3 === 1 ? mesh(new THREE.SphereGeometry(0.12, 20, 14), clay('#6fae2e', 0.9), p) : cube('#ff8a1f', p, [0.3, i, 0.2], 0.2)), herbs(d, 0.86, 3, 0.08)],
  'Peanut Chikki': d => [plate('#1f7a5c'), ...[0, 1, 2].map(i => group(mesh(new RoundedBoxGeometry(0.86, 0.13, 0.62, 3, 0.04), clay('#b8691c', 0.95), [-0.1 + i * 0.12, 0.17 + i * 0.16, (i - 1) * 0.1], [0, i * 0.5, 0]))), ...Array.from({ length: 13 }, (_, i) => { const [x, z] = spread(i, 13, 0.32); return peanut([x * 1.1 + 0.14, 0.57, z * 0.8 + 0.1], [0, d(0, 6), 0], 0.95); })],
  'Gulab Jamun': d => [steel(1, 0.44), gravy('#c5661a', 0.86, 0.32), ...[[-0.34, 0.5, 0.16], [0.36, 0.5, 0.12], [0, 0.5, -0.36]].map(p => mesh(new THREE.SphereGeometry(0.31, 36, 26), clay('#7a2f10', 1), p as Vec)), herbs(d, 0.82, 5, 0.3, ['#a5cf5d', '#7db83a'])],
  'Chocolate Brownie': () => [plate('#fffaf0'), mesh(new RoundedBoxGeometry(0.98, 0.42, 0.98, 4, 0.06), clay('#4a2413', 0.35), [0, 0.3, 0], [0, 0.5, 0]), mesh(lumpy(new RoundedBoxGeometry(1.0, 0.08, 1.0, 6, 0.04), 0.02, 9), clay('#2c1208', 1), [0, 0.53, 0], [0, 0.5, 0]), scoop('#fff4dc', [0, 0.8, 0], 0.32), mesh(lumpy(new THREE.SphereGeometry(0.335, 32, 20, 0, TAU, 0, 1), 0.04, 12), clay('#2c1208', 1), [0, 0.8, 0]), mesh(new THREE.SphereGeometry(0.09, 18, 14), clay('#d7153a', 1), [0, 1.18, 0])],

  'Jeera Rice': d => [bowl('#b5532c'), heap(d, RICE, { h: 0.4, y: 0.5 }), many(36, new THREE.CapsuleGeometry(0.014, 0.05, 3, 6), 0.3, (o, i) => { const [x, z] = spread(i, 36, 0.62); o.position.set(x, 0.55 + dome(0.82, 0.4)(x, z), z); o.rotation.set(d(0, 3), d(0, 6), 1.5); return '#6b3f18'; }), herbs(d, 0.92, 8, 0.3)],
  'Chole Bhature': d => [plate('#dfe3e6', 1.25), mesh(lumpy(new THREE.SphereGeometry(0.56, 40, 28), 0.03, 6), clay('#e5a94e', 0.4), [-0.36, 0.42, -0.14], [0, 0, 0.1], [1, 0.62, 0.95]), at(group(steel(1, 0.6), gravy('#8a4413', 0.86, 0.46), ring(6, 0.46, 0.56, p => mesh(new THREE.SphereGeometry(0.15, 16, 12), clay('#c98a45', 0.7), p)), herbs(d, 0.7, 6, 0.4)), [0.56, 0.08, 0.32], [0, 0, 0], 0.48), onion([-0.2, 0.2, 0.62], 0.15), onion([0.04, 0.22, 0.7], 0.12), lemon([-0.55, 0.2, 0.6], [-0.4, 0.3, 0], 0.8)],
  'Dal Makhani': curry('#5e2612', d => [cream(0.52, 0.55), cube('#ffe36b', [0.12, 0.6, 0.06], [0, 0.4, 0], 0.18), herbs(d, 0.57, 7, 0.66)], kadai),
  'Aloo Paratha': d => [plate('#f4f1ea', 1.25), flatbread(0.78, 0.14, '#e3ab55', 1), flatbread(0.76, 0.22, '#e9b765', 2, [0.02, 0, 0.03]), flatbread(0.74, 0.3, '#e3ab55', 3), cube('#ffe36b', [0.05, 0.4, 0.05], [0, 0.4, 0], 0.22), katori('#fffaf0', [0.84, 0.12, 0.5], 0.28), herbs(d, 0.35, 5, 0.4)],
  'Rogan Josh': curry('#8f1f0f', d => [ring(4, 0.42, 0.56, (p, i) => lump('#6b2615', p, 0.22, i + 1, 0.85)), herbs(d, 0.74, 8, 0.45)], () => bowl('#e9e2d5')),
  'Butter Chicken': curry('#ee6f1f', d => [ring(4, 0.42, 0.54, (p, i) => lump('#d9581a', p, 0.21, i + 1, 0.9), false), cream(0.56, 0.62), herbs(d, 0.62, 7, 0.55)], kadai),
  'Paneer Butter Masala': curry('#e8571a', d => [ring(5, 0.45, 0.56, (p, i) => cube(paneer, p, [d(-0.3, 0.3), i, d(-0.3, 0.3)], 0.27)), herbs(d, 0.66, 8, 0.55)], () => bowl('#0f5c46')),
  'Kadai Paneer': curry('#b83a14', d => [ring(5, 0.46, 0.58, (p, i) => cube(paneer, p, [d(-0.3, 0.3), i, 0.2], 0.26)), strips(d, ['#4caf3d', '#d7261e', '#f7b90f'], 0.62, 13)], kadai),

  'Veg Thali': d => [mesh(turned([[0, 0.02], [1.2, 0.02], [1.28, 0.16], [1.24, 0.17], [1.16, 0.06], [0, 0.06]]), metal('#e2e6e9', 0.2)), ...['#e8571a', '#e9bb45', '#4d8a2f', '#fffaf0'].map((c, i) => katori(c, [Math.cos(i * 0.72 - 2.65) * 0.84, 0.06, Math.sin(i * 0.72 - 2.65) * 0.84], 0.29)), at(heap(d, RICE, { r: 0.4, h: 0.3, y: 0.06, n: 260 }), [0.42, 0, 0.42]), flatbread(0.44, 0.1, '#e9b765', 4), at(flatbread(0.42, 0.16, '#e3ab55', 5), [-0.42, 0, 0.42]), mesh(new THREE.SphereGeometry(0.12, 20, 14), clay('#7a2f10', 1), [0.9, 0.17, 0.02])],
  'Fish Fry': d => [leaf(2.6, 1.5), at(fish('#c9641f'), [0, 0.24, 0], [0, 0.15, 0]), onion([-0.35, 0.1, 0.52], 0.16), onion([-0.1, 0.1, 0.56], 0.12), lemon([0.6, 0.2, 0.5], [-0.5, 0.3, 0], 1.1), herbs(d, 0.42, 9, 0.4)],
  'Crab Masala': curry('#c2410f', d => [at(crab(), [0, 0.56, -0.12], [0.12, 0, 0], 1.02), herbs(d, 0.58, 8, 0.7)], () => bowl('#1c2f4a', 1.08)),
  'Prawn Curry': curry('#f08a24', d => [ring(4, 0.42, 0.6, (p, i, a) => prawn(p, [0.15, -a, 0.1], 1.05), false), herbs(d, 0.58, 8, 0.4), chilli('#3f9a34', [0, 0.6, 0], [0, 0.7, 0], 0.55)], () => bowl('#1f6f8b')),
};

function dosa(d: Dice, tone: string) {
  const roll = new THREE.CylinderGeometry(0.33, 0.27, 2.35, 48, 24, true, 0.5, TAU * 0.96);
  lumpy(roll, 0.018, 9, 2);
  const c = new Float32Array(roll.attributes.position.count * 3);
  const [pale, dark, mix] = [new THREE.Color('#f7cf83'), new THREE.Color(tone), new THREE.Color()];
  for (let i = 0; i < c.length / 3; i++) {
    const [x, y, z] = [roll.attributes.position.getX(i), roll.attributes.position.getY(i), roll.attributes.position.getZ(i)];
    mix.copy(pale).lerp(dark, 0.5 + 0.5 * Math.sin(y * 9 + Math.sin(x * 7 + z * 5) * 1.6)).toArray(c, i * 3);
  }
  roll.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return [
    leaf(2.7, 1.7),
    mesh(roll, clay('#fff', 0.5, { vertexColors: true, side: THREE.DoubleSide }), [0, 0.36, -0.2], [0, 0.06, Math.PI / 2]),
    ...[-1, 1].map(s => mesh(lumpy(new THREE.SphereGeometry(0.24, 20, 14), 0.08, 13), clay('#f2c14b', 0.4), [s * 1.02, 0.34, -0.2 - s * 0.06], [0, 0, 0], [0.8, 0.9, 1])),
    katori('#eaf5df', [-0.5, 0.05, 0.52], 0.29), katori('#cf6a1c', [0.12, 0.05, 0.58], 0.31), katori('#c4342a', [0.7, 0.05, 0.5], 0.24), herbs(d, 0.7, 4, 0.12),
  ];
}

function fish(color: string) {
  const skin = clay(color, 0.7);
  return group(
    mesh(lumpy(new THREE.SphereGeometry(0.62, 48, 28), 0.018, 14), skin, [0, 0, 0], [0, 0, 0], [1.3, 0.3, 0.6]),
    ...[-1, 1].map(s => mesh(new THREE.SphereGeometry(0.24, 20, 12), skin, [0.94, 0, s * 0.15], [0, -s * 0.7, 0], [1.1, 0.2, 0.5])),
    ...[-0.25, 0, 0.25].map(x => mesh(tube([[x - 0.06, 0.17, -0.2], [x + 0.04, 0.2, 0], [x - 0.06, 0.17, 0.2]], 0.022, 16), clay('#5b2208', 0.4))),
    mesh(new THREE.SphereGeometry(0.05, 14, 10), clay('#fffaf0', 0.9), [-0.58, 0.12, 0.13]), mesh(new THREE.SphereGeometry(0.026, 12, 8), clay('#111', 1), [-0.6, 0.15, 0.14]),
  );
}

export const DISHES = Object.keys(MENU);
/** "Masala Dosa (Large)" is cooked like "Masala Dosa". */
export const plainName = (dish: string) => dish.split(' (')[0];

export function cook(dish: string): THREE.Group {
  const name = plainName(dish);
  return group(...(MENU[name] ?? MENU['Veg Thali'])(dice(name)));
}
export { chilli, lemon };
