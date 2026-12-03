// Verdant's 3D body: a smooth grey figure generated in code (no model file, no licence), with a coloured measurement band for each region and
// a label for each band. It draws only when something changes (a drag, a tap, a few seconds of slow turning), so it stays light on a phone.
import * as THREE from './vendor/three.module.min.js';

const NS = 'http://www.w3.org/2000/svg';
const smooth = pts => new THREE.SplineCurve(pts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(70);
const TORSO = [[0.001, 0.69], [0.11, 0.69], [0.165, 0.73], [0.19, 0.81], [0.193, 0.88], [0.172, 0.95], [0.146, 1.02], [0.15, 1.09], [0.16, 1.17], [0.172, 1.26], [0.178, 1.34], [0.176, 1.40], [0.15, 1.45], [0.09, 1.49], [0.056, 1.52], [0.05, 1.56], [0.001, 1.56]];
const prof = y => { const p = TORSO; for (let i = 1; i < p.length; i++) if (y <= p[i][1]) { const [r0, y0] = p[i - 1], [r1, y1] = p[i]; return r0 + ((y - y0) / (y1 - y0)) * (r1 - r0); } return 0.05; };
const BAND = { head: [1.715, 0.108, 1.0], chest: [1.33], torso: [1.14], waist: [1.02], hips: [0.86] };   // region -> [y, radius?]

export async function mount(host, info, { onPick, build = 22, theme = 'dark' } = {}) {
  let renderer; try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }); } catch { throw new Error('No WebGL.'); }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'A 3D figure of a body with coloured bands. The list under it has the same information.');
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 1.9)); const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(1.2, 2.2, 3); scene.add(sun);
  const rig = new THREE.Group(), body = new THREE.Group(); scene.add(rig); rig.add(body);
  body.scale.set(Math.max(0.9, Math.min(1.22, 0.96 + (build - 22) * 0.012)), 1, Math.max(0.9, Math.min(1.22, 0.96 + (build - 22) * 0.012)));   // a gentle nudge in girth with BMI; illustrative only
  const skin = new THREE.MeshStandardMaterial({ color: theme === 'light' ? 0xaab5c0 : 0xcdd5dd, roughness: 0.78, metalness: 0 });
  const add = (parent, geo, x, y, z, sc) => { const m = new THREE.Mesh(geo, skin); m.position.set(x, y, z); if (sc) m.scale.set(...sc); parent.add(m); return m; };

  // the figure: one lathed torso, neck and head, then tapered limbs joined with round joints
  const torso = add(body, new THREE.LatheGeometry(smooth(TORSO), 48), 0, 0, 0, [1, 1, 0.62]);
  add(body, new THREE.CylinderGeometry(0.047, 0.055, 0.1, 24), 0, 1.58, 0);
  add(body, new THREE.SphereGeometry(0.1, 36, 28), 0, 1.69, 0.004, [0.92, 1.2, 1.02]);
  const arms = [], legs = [];
  for (const sd of [-1, 1]) {
    add(body, new THREE.SphereGeometry(0.056, 22, 16), sd * 0.19, 1.395, 0, [1, 1, 0.9]);
    const arm = new THREE.Group(); arm.position.set(sd * 0.205, 1.395, 0); arm.rotation.z = sd * 0.2; body.add(arm); arms.push(arm);
    add(arm, new THREE.CylinderGeometry(0.047, 0.037, 0.29, 24), 0, -0.145, 0); add(arm, new THREE.SphereGeometry(0.037, 18, 14), 0, -0.29, 0);
    add(arm, new THREE.CylinderGeometry(0.037, 0.027, 0.26, 24), 0, -0.42, 0); add(arm, new THREE.SphereGeometry(0.036, 18, 14), 0, -0.6, 0, [0.85, 1.55, 0.6]);
    const leg = new THREE.Group(); leg.position.set(sd * 0.09, 0.74, 0); leg.rotation.z = sd * 0.035; body.add(leg); legs.push(leg);
    add(leg, new THREE.CylinderGeometry(0.1, 0.06, 0.38, 28), 0, -0.19, 0); add(leg, new THREE.SphereGeometry(0.06, 20, 16), 0, -0.38, 0);
    add(leg, new THREE.CylinderGeometry(0.058, 0.036, 0.34, 28), 0, -0.55, 0); add(leg, new THREE.SphereGeometry(0.036, 16, 12), 0, -0.72, 0); add(leg, new THREE.SphereGeometry(0.04, 18, 12), 0, -0.745, 0.045, [1, 0.55, 2.3]);
  }
  const floor = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.345, 72), new THREE.MeshBasicMaterial({ color: 0x88aabb, transparent: true, opacity: 0.4, side: THREE.DoubleSide })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.005; body.add(floor);

  // bands: a thin coloured ring round each region, plus an invisible, easier-to-hit volume for taps
  const bands = {}, picks = [], anchors = {};
  const band = (id, parent, y, rx, rz, color) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rx, rx, 0.014, 64, 1, true), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })); m.scale.z = rz / rx; m.position.y = y; parent.add(m); (bands[id] ||= []).push(m); return m; };
  const pick = (id, geo, parent, x, y, z, sc) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false })); m.position.set(x, y, z); if (sc) m.scale.set(...sc); m.userData.region = id; parent.add(m); picks.push(m); };
  const col = id => info[id]?.color || '#6c7a88';
  band('head', body, 1.715, 0.101, 0.098, col('head')); band('chest', body, 1.33, prof(1.33) + 0.004, (prof(1.33) + 0.004) * 0.62, col('chest')); band('torso', body, 1.14, prof(1.14) + 0.004, (prof(1.14) + 0.004) * 0.62, col('torso'));
  band('waist', body, 1.02, prof(1.02) + 0.004, (prof(1.02) + 0.004) * 0.62, col('waist')); band('hips', body, 0.86, prof(0.86) + 0.004, (prof(0.86) + 0.004) * 0.62, col('hips'));
  for (const arm of arms) band('arms', arm, -0.13, 0.05, 0.05, col('arms')); for (const leg of legs) band('legs', leg, -0.14, 0.09, 0.09, col('legs'));
  pick('head', new THREE.SphereGeometry(0.135, 14, 10), body, 0, 1.69, 0, [1, 1.2, 1]);
  const slab = (id, y0, y1) => pick(id, new THREE.CylinderGeometry(0.23, 0.23, y1 - y0, 20), body, 0, (y0 + y1) / 2, 0, [1, 1, 0.8]);
  slab('chest', 1.24, 1.47); slab('torso', 1.08, 1.24); slab('waist', 0.95, 1.08); slab('hips', 0.7, 0.95);
  for (const arm of arms) pick('arms', new THREE.CylinderGeometry(0.075, 0.06, 0.62, 12), arm, 0, -0.3, 0);
  for (const leg of legs) pick('legs', new THREE.CylinderGeometry(0.115, 0.07, 0.8, 12), leg, 0, -0.4, 0);
  body.position.y = -0.88; camera.position.set(0, 0.02, 3.9); camera.lookAt(0, 0.02, 0);

  // labels and leader lines (plain DOM and SVG over the canvas)
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'lead'); svg.setAttribute('aria-hidden', 'true');
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ids = Object.keys(info), pills = {}, lines = {};
  for (const id of ids) {
    const b = mk('button', 'pill'); b.type = 'button'; b.append(mk('strong', '', info[id].label), mk('span', '', info[id].words)); b.firstChild.style.color = col(id); b.addEventListener('click', e => { e.stopPropagation(); onPick?.(id); }); pills[id] = b;
    const l = document.createElementNS(NS, 'line'); l.setAttribute('stroke', col(id)); l.setAttribute('stroke-width', '1.5'); l.setAttribute('stroke-linecap', 'round'); svg.append(l); lines[id] = l;
  }
  host.replaceChildren(canvas, svg, ...ids.map(i => pills[i]));
  const proj = (v, w, h) => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * w, y: (1 - p.y) / 2 * h }; };

  let yaw = 0.35, pitch = 0.05, selected = null, spinUntil = performance.now() + 5000, raf = 0, dead = false, lastDraw = 0;
  const SIDE = { head: 'R', chest: 'R', waist: 'R', legs: 'R', arms: 'L', torso: 'L', hips: 'L' };   // which side each label sits on
  const label = () => {
    const w = host.clientWidth || 300, h = host.clientHeight || 360, PW = 100, PH = 34, side = { L: [], R: [] }, sc = new THREE.Vector3(); body.getWorldScale(sc);
    for (const id of ids) {
      const k = SIDE[id] || 'R', cands = bands[id].map(b => { const c = new THREE.Vector3(); b.getWorldPosition(c); const rx = b.geometry.parameters.radiusTop * sc.x, pa = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.quaternion).multiplyScalar(rx);
        const l = proj(c.clone().sub(pa), w, h), r = proj(c.clone().add(pa), w, h); return { l, r, mid: proj(c, w, h) }; });
      const best = cands.reduce((m, c) => (k === 'L' ? c.l.x < m.l.x : c.r.x > m.r.x) ? c : m);
      side[k].push({ id, a: k === 'L' ? (best.l.x < best.r.x ? best.l : best.r) : (best.r.x > best.l.x ? best.r : best.l), y: best.mid.y });
    }
    for (const k of ['L', 'R']) {
      const arr = side[k].sort((a, b) => a.y - b.y); let last = -1e9;
      for (const it of arr) { it.ty = Math.max(it.y, last + PH + 4); last = it.ty; }
      const over = last + PH / 2 - h; if (over > 0) for (const it of arr) it.ty -= over;
      for (const it of arr) { const x = k === 'L' ? 4 : w - PW - 4, p = pills[it.id], ty = Math.max(2, it.ty - PH / 2);
        p.style.left = x + 'px'; p.style.top = ty + 'px'; p.style.width = PW + 'px'; p.classList.toggle('on', it.id === selected);
        const ln = lines[it.id]; ln.setAttribute('x1', it.a.x.toFixed(1)); ln.setAttribute('y1', it.a.y.toFixed(1)); ln.setAttribute('x2', (k === 'L' ? x + PW : x).toFixed(1)); ln.setAttribute('y2', (ty + PH / 2).toFixed(1)); ln.setAttribute('opacity', it.id === selected ? '1' : '0.7'); }
    }
  };
  const paint = () => { for (const [id, list] of Object.entries(bands)) for (const m of list) m.scale.y = id === selected ? 2.6 : 1; };
  const draw = () => { rig.rotation.y = yaw; rig.rotation.x = pitch; rig.updateMatrixWorld(true); renderer.render(scene, camera); label(); };
  const size = () => { const w = host.clientWidth || 300, hh = host.clientHeight || 360; renderer.setSize(w, hh, false); camera.aspect = w / hh; camera.updateProjectionMatrix(); svg.setAttribute('viewBox', `0 0 ${w} ${hh}`); draw(); };
  const tick = t => { raf = 0; if (dead) return; if (t < spinUntil && !document.hidden) { if (t - lastDraw > 33) { yaw += 0.012; lastDraw = t; draw(); } raf = requestAnimationFrame(tick); } };
  const kick = () => { if (!raf && !dead) raf = requestAnimationFrame(tick); };
  let down = null, moved = 0;
  const pd = e => { down = { x: e.clientX, y: e.clientY }; moved = 0; spinUntil = 0; canvas.setPointerCapture?.(e.pointerId); };
  const pm = e => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; down = { x: e.clientX, y: e.clientY }; moved += Math.abs(dx) + Math.abs(dy); yaw += dx * 0.011; pitch = Math.max(-0.3, Math.min(0.3, pitch + dy * 0.004)); draw(); };
  const pu = e => { if (!down) return; down = null; if (moved < 8) { const r = canvas.getBoundingClientRect(), ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera); const hit = ray.intersectObjects(picks, false)[0]; if (hit) onPick?.(hit.object.userData.region); } };
  const pc = () => { down = null; };
  canvas.addEventListener('pointerdown', pd); canvas.addEventListener('pointermove', pm); canvas.addEventListener('pointerup', pu); canvas.addEventListener('pointercancel', pc);
  const ro = new ResizeObserver(size); ro.observe(host); const vis = () => { if (!document.hidden) kick(); }; document.addEventListener('visibilitychange', vis);
  size(); paint(); draw(); kick();
  return {
    select(id) { selected = id; paint(); draw(); },
    destroy() { dead = true; if (raf) cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', vis); canvas.removeEventListener('pointerdown', pd); canvas.removeEventListener('pointermove', pm); canvas.removeEventListener('pointerup', pu); canvas.removeEventListener('pointercancel', pc);
      scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== skin) o.material.dispose(); } }); skin.dispose(); renderer.dispose(); renderer.forceContextLoss?.(); },
  };
}
