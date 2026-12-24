/** Shared clay, light and small helpers for everything in 3D. All of it is built from code: there are no model files. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type Vec = [number, number, number];

/** The same dish always looks the same, so its scattered parts come from a fixed sequence. */
export function dice(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (min = 0, max = 1) => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
    return min + (((h ^= h >>> 16) >>> 0) / 4294967296) * (max - min);
  };
}

const clays = new Map<string, THREE.MeshPhysicalMaterial>();
/** Soft clay by default; `gloss` 1 is wet and shiny. Cached, because a scene reuses the same few colours. */
export function clay(color: THREE.ColorRepresentation, gloss = 0.35, more: THREE.MeshPhysicalMaterialParameters = {}): THREE.MeshPhysicalMaterial {
  const key = `${new THREE.Color(color).getHexString()}|${gloss}|${JSON.stringify(more)}`;
  let made = clays.get(key);
  if (!made) clays.set(key, (made = new THREE.MeshPhysicalMaterial({ color, roughness: 0.82 - gloss * 0.62, clearcoat: gloss * 0.7, clearcoatRoughness: 0.3, sheen: 0.12, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff'), 0.5), ...more })));
  return made;
}
export const metal = (color: THREE.ColorRepresentation, roughness = 0.25) => clay(color, 0, { metalness: 1, roughness, sheen: 0, clearcoat: 0 });

export function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, at: Vec = [0, 0, 0], turn: Vec = [0, 0, 0], scale: number | Vec = 1): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...at);
  m.rotation.set(...turn);
  typeof scale === 'number' ? m.scale.setScalar(scale) : m.scale.set(...scale);
  m.castShadow = m.receiveShadow = true;
  return m;
}

export function group(...parts: (THREE.Object3D | null | undefined | false)[]): THREE.Group {
  const g = new THREE.Group();
  for (const p of parts) if (p) g.add(p);
  return g;
}

export function at<T extends THREE.Object3D>(o: T, position: Vec, turn: Vec = [0, 0, 0], scale = 1): T {
  o.position.set(...position);
  o.rotation.set(...turn);
  o.scale.multiplyScalar(scale);
  return o;
}

/** Many copies of one small thing, drawn in one go. */
export function many(count: number, geometry: THREE.BufferGeometry, gloss: number, place: (o: THREE.Object3D, i: number) => THREE.ColorRepresentation): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geometry, clay('#fff', gloss, { sheen: 0 }), count);
  const o = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    o.position.set(0, 0, 0);
    o.rotation.set(0, 0, 0);
    o.scale.setScalar(1);
    m.setColorAt(i, color.set(place(o, i)));
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  }
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** A shape turned on a potter's wheel, from [radius, height] points. */
export const turned = (points: [number, number][], segments = 64) =>
  new THREE.LatheGeometry(new THREE.SplineCurve(points.map(p => new THREE.Vector2(...p))).getPoints(points.length * 8), segments);

export const tube = (points: Vec[], radius: number, segments = 40, closed = false) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), closed), segments, radius, 10, closed);

/** Pushes a surface in and out a little, so that it looks made by hand. */
export function lumpy<T extends THREE.BufferGeometry>(geometry: T, amount: number, scale = 2, seed = 0): T {
  const p = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * scale + seed) * Math.cos(v.y * scale * 1.3 + seed * 2) + Math.sin(v.z * scale * 0.9 + v.x * scale * 0.5 + seed * 3) * 0.6;
    v.multiplyScalar(1 + n * amount);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function light(scene: THREE.Scene, renderer: THREE.WebGLRenderer, { shadow = 3, strength = 1 } = {}) {
  const maker = new THREE.PMREMGenerator(renderer);
  scene.environment = maker.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42 * strength;
  maker.dispose();
  const sun = new THREE.DirectionalLight('#fff1dc', 2.15 * strength);
  sun.position.set(3.5, 7, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 6;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -shadow, right: shadow, top: shadow, bottom: -shadow, near: 0.5, far: 30 });
  const back = new THREE.DirectionalLight('#ffd0e4', 1.1 * strength);
  back.position.set(-4, 3, -4);
  scene.add(sun, back);
  return sun;
}
