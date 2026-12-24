/** One canvas that draws only while someone can see it. */
import * as THREE from 'three';
import { light } from './kit';

export interface Actor {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  /** Called before every picture, with the time since the last one and in total, in seconds. */
  tick: (passed: number, time: number) => void;
  /** Called when the canvas changes shape. */
  fit?: (aspect: number) => void;
}

export function stage(canvas: HTMLCanvasElement, actor: Actor, { shadow = 3, strength = 1 } = {}): () => void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  light(actor.scene, renderer, { shadow, strength });

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let [frame, last, time, visible] = [0, 0, 0, true];
  const draw = (now: number) => {
    const passed = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += passed;
    actor.tick(passed, time);
    renderer.render(actor.scene, actor.camera);
    next();
  };
  const next = () => {
    cancelAnimationFrame(frame);
    clearTimeout(slow);
    if (!visible || document.hidden) return;
    // Someone who asked for less motion gets a picture that follows what happens, but doesn't move by itself.
    if (still.matches) slow = window.setTimeout(() => (frame = requestAnimationFrame(draw)), 700);
    else frame = requestAnimationFrame(draw);
  };
  let slow = 0;

  const size = new ResizeObserver(([{ contentRect: r }]) => {
    if (!r.width || !r.height) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(r.width, r.height, false);
    if (actor.camera instanceof THREE.PerspectiveCamera) actor.camera.aspect = r.width / r.height;
    actor.fit?.(r.width / r.height);
    actor.camera.updateProjectionMatrix();
    renderer.render(actor.scene, actor.camera); // no empty flash while resizing
  });
  size.observe(canvas);
  const seen = new IntersectionObserver(([e]) => ((visible = e.isIntersecting), next()));
  seen.observe(canvas);
  document.addEventListener('visibilitychange', next);
  next();

  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(slow);
    visible = false;
    size.disconnect();
    seen.disconnect();
    document.removeEventListener('visibilitychange', next);
    actor.scene.traverse(o => o instanceof THREE.Mesh && o.geometry.dispose());
    actor.scene.environment?.dispose();
    renderer.dispose();
  };
}
