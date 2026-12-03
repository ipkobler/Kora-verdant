// Verdant's 3D body: a generated figure (no model file, no licence) built from simple shapes. Each region takes the colour of its zone.
// It draws only when something changes (a drag, a tap, the first few seconds of slow turning), so it stays light on a phone.
import * as THREE from './vendor/three.module.min.js';

const PARTS = {   // id -> builders. Units are metres, y up, the figure about 1.75 tall. Pieces share radii where they meet so the body reads as one shape.
  head: g => { add(g, new THREE.SphereGeometry(0.118, 32, 24), 0, 1.66, 0, [1, 1.14, 1.04]); add(g, new THREE.CylinderGeometry(0.05, 0.058, 0.13, 18), 0, 1.525, 0); },
  chest: g => { add(g, new THREE.CylinderGeometry(0.185, 0.15, 0.26, 36), 0, 1.33, 0, [1.12, 1, 0.7]); [-1, 1].forEach(sd => add(g, new THREE.SphereGeometry(0.062, 18, 14), sd * 0.215, 1.43, 0)); },
  torso: g => { add(g, new THREE.CylinderGeometry(0.15, 0.135, 0.2, 36), 0, 1.1, 0, [1.12, 1, 0.72]); },
  waist: g => { add(g, new THREE.CylinderGeometry(0.135, 0.14, 0.15, 36), 0, 0.925, 0, [1.12, 1, 0.74]); },
  hips: g => { add(g, new THREE.CylinderGeometry(0.14, 0.165, 0.2, 36), 0, 0.75, 0, [1.14, 1, 0.76]); },
  arms: g => { [-1, 1].forEach(sd => { const arm = new THREE.Group(); arm.position.set(sd * 0.25, 1.42, 0); arm.rotation.z = sd * 0.09; add(arm, new THREE.CapsuleGeometry(0.046, 0.26, 8, 16), 0, -0.18, 0); add(arm, new THREE.CapsuleGeometry(0.038, 0.25, 8, 16), 0, -0.5, 0); add(arm, new THREE.SphereGeometry(0.046, 16, 12), 0, -0.71, 0); g.add(arm); }); },
  legs: g => { [-1, 1].forEach(sd => { const leg = new THREE.Group(); leg.position.set(sd * 0.082, 0.66, 0); add(leg, new THREE.CapsuleGeometry(0.07, 0.3, 8, 18), 0, -0.2, 0); add(leg, new THREE.CapsuleGeometry(0.05, 0.32, 8, 18), 0, -0.55, 0); add(leg, new THREE.BoxGeometry(0.09, 0.05, 0.2), 0, -0.78, 0.04); g.add(leg); }); },
};
function add(group, geo, x, y, z, scale) { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 })); m.position.set(x, y, z); if (scale) m.scale.set(...scale); group.add(m); return m; }

export async function mount(host, colors, { onPick, build = 22 } = {}) {
  let renderer; try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }); } catch { throw new Error('No WebGL.'); }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'A 3D figure of a body. The list under it has the same information.'); host.replaceChildren(canvas);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.5)); const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1.5, 2.5, 2.5); scene.add(sun);
  const rig = new THREE.Group(); scene.add(rig); const body = new THREE.Group(); rig.add(body);
  const wide = Math.max(0.88, Math.min(1.22, 0.95 + (build - 22) * 0.012));   // a gentle nudge in girth with BMI; illustrative only
  body.scale.set(wide, 1, wide);
  const meshes = []; const owner = new Map();
  for (const [id, make] of Object.entries(PARTS)) { const g = new THREE.Group(); make(g); g.traverse(m => { if (m.isMesh) { m.material.color.set(colors[id] || '#6c7a88'); m.userData.region = id; meshes.push(m); } }); body.add(g); owner.set(id, g); }
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.37, 64), new THREE.MeshBasicMaterial({ color: 0x88aabb, transparent: true, opacity: 0.35, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = -0.1; body.add(ring);
  body.position.y = -0.88; camera.position.set(0, 0.02, 3.9); camera.lookAt(0, 0.02, 0);
  let yaw = 0.35, pitch = 0.05, selected = null, spinUntil = performance.now() + 5000, raf = 0, dead = false, lastDraw = 0;
  const paint = () => { for (const m of meshes) { const on = m.userData.region === selected; m.material.emissive.set(on ? m.material.color : 0x000000); m.material.emissiveIntensity = on ? 0.55 : 0; } };
  const draw = () => { rig.rotation.y = yaw; rig.rotation.x = pitch; renderer.render(scene, camera); };
  const size = () => { const w = host.clientWidth || 300, hh = host.clientHeight || 360; renderer.setSize(w, hh, false); camera.aspect = w / hh; camera.updateProjectionMatrix(); draw(); };
  const tick = t => { raf = 0; if (dead) return; if (t < spinUntil && !document.hidden) { if (t - lastDraw > 33) { yaw += 0.012; lastDraw = t; draw(); } raf = requestAnimationFrame(tick); } };
  const kick = () => { if (!raf && !dead) raf = requestAnimationFrame(tick); };
  // drag to turn, tap to pick
  let down = null, moved = 0;
  const pd = e => { down = { x: e.clientX, y: e.clientY }; moved = 0; spinUntil = 0; canvas.setPointerCapture?.(e.pointerId); };
  const pm = e => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; down = { x: e.clientX, y: e.clientY }; moved += Math.abs(dx) + Math.abs(dy); yaw += dx * 0.011; pitch = Math.max(-0.35, Math.min(0.35, pitch + dy * 0.004)); draw(); };
  const pu = e => { if (!down) return; down = null; if (moved < 8) { const r = canvas.getBoundingClientRect(), ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera); const hit = ray.intersectObjects(meshes, false)[0]; if (hit) onPick?.(hit.object.userData.region); } };
  const pc = () => { down = null; };
  canvas.addEventListener('pointerdown', pd); canvas.addEventListener('pointermove', pm); canvas.addEventListener('pointerup', pu); canvas.addEventListener('pointercancel', pc);
  const ro = new ResizeObserver(size); ro.observe(host); const vis = () => { if (!document.hidden) kick(); }; document.addEventListener('visibilitychange', vis);
  size(); paint(); draw(); kick();
  return {
    select(id) { selected = id; paint(); draw(); },
    destroy() { dead = true; if (raf) cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', vis); canvas.removeEventListener('pointerdown', pd); canvas.removeEventListener('pointermove', pm); canvas.removeEventListener('pointerup', pu); canvas.removeEventListener('pointercancel', pc);
      scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); renderer.dispose(); renderer.forceContextLoss?.(); },
  };
}
