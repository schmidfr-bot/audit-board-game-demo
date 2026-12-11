// The controller's office: a small room at the top of the board, behind the back glass wall.
// Built in code from simple shapes so it can be swapped for a Blender model later.
// A doorway is cut into the glass wall with a shader, and a sliding glass door opens as the auditor walks up.
import * as THREE from 'three';

// Office layout in three.js world units (metres). The board's back glass wall runs along z = -6.5.
const X = -4.2;                     // centre line of the office and both doors
const WALL_Z = -6.5;                // the board's glass wall
const FRONT = -7.6, BACK = -11.4;   // office front (glass) and back wall
const LEFT = X - 2.8, RIGHT = X + 2.8;
const H = 2.6;                      // office wall height
const DOOR_W = 1.2;

// Route from station 4 to the office, around the desks on the board (checked against a height map).
export function routeIn(from) {
  return [from,
    new THREE.Vector3(-3.85, 0, -1.4), new THREE.Vector3(-3.75, 0, -2.6), new THREE.Vector3(-3.3, 0, -3.5),
    new THREE.Vector3(-3.5, 0, -4.5), new THREE.Vector3(X, 0, -5.5), new THREE.Vector3(X, 0, WALL_Z),
    new THREE.Vector3(X, 0, FRONT), new THREE.Vector3(X - 0.2, 0, -8.6), new THREE.Vector3(X - 0.3, 0, -9.35)];
}
// framed so the auditor and Dana sit left of the meeting panel
export const officeCamera = { pos: new THREE.Vector3(X + 2.5, 2.7, -7.75), look: new THREE.Vector3(X + 0.6, 0.9, -10.6) };

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
function box(parent, w, h, d, x, y, z, m, shadow = true) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z); b.castShadow = shadow; b.receiveShadow = true;
  parent.add(b); return b;
}
function cyl(parent, rt, rb, h, x, y, z, m, seg = 20) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  c.position.set(x, y, z); c.castShadow = true; c.receiveShadow = true;
  parent.add(c); return c;
}
function textPlate(text, w, h, { bg = '#2e4a3f', fg = '#ffffff', weight = 800, scale = 0.5 } = {}) {
  const PX = 400, cv = document.createElement('canvas');
  cv.width = Math.round(w * PX); cv.height = Math.round(h * PX);
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height);
  const lines = text.split('\n');
  let size = cv.height * scale / lines.length;
  g.font = `${weight} ${size}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  const widest = Math.max(...lines.map((l) => g.measureText(l).width));
  size = Math.min(size, size * cv.width * 0.88 / widest);
  g.font = `${weight} ${size}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, cv.width / 2, cv.height / 2 + (i - (lines.length - 1) / 2) * size * 1.2));
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
}

// Dana's whiteboard: one hand-drawn bar (coffee consumed, off the chart) and a sticky note
function whiteboard(w, h) {
  const PX = 520, cv = document.createElement('canvas');
  cv.width = Math.round(w * PX); cv.height = Math.round(h * PX);
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  const font = (px, wt = 700) => { g.font = `${wt} ${px}px "Segoe Print", "Comic Sans MS", "Bradley Hand", "Segoe UI", Arial, sans-serif`; };
  g.fillStyle = '#fbfcfb'; g.fillRect(0, 0, W, H);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const x0 = W * 0.1, y0 = H * 0.72, top = H * 0.12;
  g.strokeStyle = '#27323a'; g.lineWidth = 7;                                   // axes
  g.beginPath(); g.moveTo(x0, top - 10); g.lineTo(x0, y0); g.lineTo(W * 0.42, y0); g.stroke();
  const c1 = W * 0.26, bw = W * 0.15;
  g.fillStyle = '#7b4a2a'; g.fillRect(c1 - bw / 2, top, bw, y0 - top); g.strokeRect(c1 - bw / 2, top, bw, y0 - top);   // coffee: off the chart
  g.beginPath(); g.moveTo(c1, top - 14); g.lineTo(c1, top - 46); g.moveTo(c1 - 16, top - 30); g.lineTo(c1, top - 48); g.lineTo(c1 + 16, top - 30); g.stroke();
  g.fillStyle = '#27323a'; g.textAlign = 'center'; g.textBaseline = 'top';
  font(H * 0.095); g.fillText('Coffee', c1, y0 + 12); g.fillText('Consumed', c1, y0 + 12 + H * 0.105);
  // sticky note, a little crooked
  g.save(); g.translate(W * 0.71, H * 0.42); g.rotate(-0.07);
  const n = H * 0.52;
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(-n / 2 + 8, -n / 2 + 10, n, n);
  g.fillStyle = '#ffe66b'; g.fillRect(-n / 2, -n / 2, n, n);
  g.fillStyle = '#3a3320'; g.textBaseline = 'middle'; font(n * 0.17);
  ['Balance', 'sheet', 'looks good!'].forEach((l, i) => g.fillText(l, 0, (i - 1) * n * 0.24));
  g.restore();
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.18 }));
}

// Cut a door-sized hole in the board's back wall (glass, frames and base strip) without touching the Blender file.
export function cutDoorway(boardRoot) {
  const lo = new THREE.Vector3(X - DOOR_W / 2 + 0.02, 0.02, WALL_Z - 0.4), hi = new THREE.Vector3(X + DOOR_W / 2 - 0.02, 2.3, WALL_Z + 0.4);
  const seen = new Set();
  boardRoot.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || seen.has(m)) continue;
      seen.add(m);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        if (prev) prev(sh, r);
        sh.uniforms.uHoleLo = { value: lo }; sh.uniforms.uHoleHi = { value: hi };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vHoleW;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoleW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vHoleW;\nuniform vec3 uHoleLo;\nuniform vec3 uHoleHi;')
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (all(greaterThan(vHoleW, uHoleLo)) && all(lessThan(vHoleW, uHoleHi))) discard;');
      };
      const key = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : null;
      m.customProgramCacheKey = () => (key ? key() : '') + '|doorway';
      m.needsUpdate = true;
    }
  });
}

export function buildOffice(scene, clientsScene, L) {
  const C = L.controller;
  const g = new THREE.Group(); g.name = 'ControllerOffice';
  scene.add(g);
  const wallM = mat('#efe9df'), accentM = mat('#8fa89a'), trimM = mat('#2a2d31', { roughness: 0.5 });
  const woodM = mat('#7a5236', { roughness: 0.65 }), lightWoodM = mat('#c49a6c'), floorM = mat('#b08a63', { roughness: 0.9 });
  const glassM = new THREE.MeshStandardMaterial({ color: '#cfe3ea', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.1, depthWrite: false });
  const fabricM = mat('#3e6b54'), metalM = mat('#9aa3ab', { metalness: 0.6, roughness: 0.4 }), screenM = mat('#1d2730', { roughness: 0.3, emissive: '#1b3a4a', emissiveIntensity: 0.35 });

  // floor, rug and walls
  const W = RIGHT - LEFT, D = FRONT - BACK, cz = (FRONT + BACK) / 2;
  box(g, W, 0.04, D, X, 0.0, cz, floorM, false);
  box(g, 2.6, 0.012, 2.0, X, 0.03, -9.4, mat('#d8cfbf'), false);
  box(g, W + 0.12, H, 0.12, X, H / 2, BACK - 0.06, accentM);                    // back wall (sage)
  box(g, 0.12, H, D, LEFT - 0.06, H / 2, cz, wallM);                             // side walls
  box(g, 0.12, H, D, RIGHT + 0.06, H / 2, cz, wallM);
  // glass front with a doorway in the middle
  const side = (W - DOOR_W) / 2;
  for (const s of [-1, 1]) {
    const cx = X + s * (DOOR_W / 2 + side / 2);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(side, H - 0.12, 0.03), glassM);
    pane.position.set(cx, (H - 0.12) / 2 + 0.06, FRONT); g.add(pane);
    box(g, 0.06, H, 0.08, X + s * DOOR_W / 2, H / 2, FRONT, trimM);              // door jambs
    box(g, side, 0.08, 0.08, cx, 0.04, FRONT, trimM);                           // base rail
    box(g, 0.06, H, 0.08, X + s * (W / 2), H / 2, FRONT, trimM);                // corner posts
  }
  box(g, W, 0.1, 0.1, X, H, FRONT, trimM);                                      // header
  const sign = textPlate(`${C.title.toUpperCase()}\n${C.name}`, 1.1, 0.32, { scale: 0.62 });
  sign.position.set(X - 1.75, 1.55, FRONT + 0.035); g.add(sign);                // name plaque on the glass, left of the door

  // whiteboard on the back wall, left of Dana where the meeting camera sees all of it: her bar graph and a sticky note
  box(g, 1.42, 0.97, 0.04, X - 1.5, 1.62, BACK + 0.01, trimM, false);
  const wb = whiteboard(1.3, 0.85); wb.position.set(X - 1.5, 1.62, BACK + 0.035); g.add(wb);
  box(g, 0.8, 0.03, 0.07, X - 1.5, 1.12, BACK + 0.05, trimM, false);            // marker tray
  // framed chart on the back wall, to her other side
  box(g, 0.9, 0.7, 0.03, X + 1.1, 1.6, BACK + 0.02, trimM, false);
  const chart = textPlate('FY2026\nclose', 0.8, 0.6, { bg: '#f6f2ea', fg: '#2e4a3f', scale: 0.5 });
  chart.position.set(X + 1.1, 1.6, BACK + 0.04); g.add(chart);

  // desk with monitor, papers and nameplate (Dana faces the door, +z)
  const DZ = -10.25;
  box(g, 1.9, 0.06, 0.85, X, 0.76, DZ, woodM);
  box(g, 0.06, 0.73, 0.8, X - 0.9, 0.365, DZ, woodM);
  box(g, 0.06, 0.73, 0.8, X + 0.9, 0.365, DZ, woodM);
  box(g, 1.8, 0.5, 0.04, X, 0.48, DZ + 0.38, woodM);                            // modesty panel on the visitor side
  const mon = new THREE.Group(); mon.position.set(X + 0.62, 0, DZ - 0.15); mon.rotation.y = 0.85; g.add(mon);   // monitor: its screen (local -z) faces Dana's chair
  const danaScreenM = screenM.clone();
  box(mon, 0.62, 0.38, 0.03, 0, 1.1, 0, danaScreenM);
  box(mon, 0.66, 0.42, 0.02, 0, 1.1, 0.02, trimM);
  box(mon, 0.06, 0.2, 0.06, 0, 0.88, 0.02, trimM);
  box(g, 0.45, 0.02, 0.15, X + 0.2, 0.8, DZ - 0.02, trimM);                    // keyboard
  for (let i = 0; i < 4; i++) box(g, 0.3, 0.012, 0.4, X - 0.5 + i * 0.008, 0.8 + i * 0.012, DZ + 0.05, mat(i % 2 ? '#ffffff' : '#f4efe4'), false);
  cyl(g, 0.045, 0.04, 0.1, X - 0.75, 0.84, DZ + 0.15, mat('#2f4f7a'));         // mug
  const plate = textPlate(C.name, 0.42, 0.09, { bg: '#2a2d31', fg: '#f2c14e', scale: 0.6 });
  plate.position.set(X - 0.1, 0.84, DZ + 0.4); plate.rotation.x = -0.35; g.add(plate);

  // Dana's chair, and two guest chairs facing the desk
  const chair = (x, z, ry, color) => {
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = ry; g.add(c);
    const f = mat(color);
    box(c, 0.5, 0.08, 0.5, 0, 0.47, 0, f);
    box(c, 0.5, 0.55, 0.07, 0, 0.8, -0.24, f);
    cyl(c, 0.03, 0.03, 0.4, 0, 0.25, 0, metalM, 10);
    for (let k = 0; k < 5; k++) { const a = k * Math.PI * 2 / 5; box(c, 0.05, 0.03, 0.3, Math.sin(a) * 0.13, 0.04, Math.cos(a) * 0.13, metalM).rotation.y = a; }
    return c;
  };
  chair(X, -10.95, 0, '#2f3b45');
  chair(X - 0.95, -9.25, Math.PI + 0.25, '#3e6b54');
  chair(X + 1.05, -9.25, Math.PI - 0.25, '#3e6b54');

  // bookshelf with binders (left wall) and filing cabinet (right)
  box(g, 0.4, 1.9, 1.4, LEFT + 0.22, 0.95, -10.3, lightWoodM);
  const binderColors = ['#2e4a3f', '#b45f3a', '#2f4f7a', '#f2c14e', '#5a3d6e', '#3a3f47'];
  for (let shelf = 0; shelf < 3; shelf++) {
    box(g, 0.38, 0.03, 1.36, LEFT + 0.24, 0.45 + shelf * 0.55, -10.3, woodM, false);
    for (let i = 0; i < 9; i++) box(g, 0.28, 0.4, 0.09, LEFT + 0.26, 0.67 + shelf * 0.55, -10.88 + i * 0.13, mat(binderColors[(i + shelf * 2) % 6]), false);
  }
  box(g, 0.55, 1.3, 0.6, RIGHT - 0.32, 0.65, -10.9, mat('#8d969e', { metalness: 0.3, roughness: 0.5 }));
  for (let i = 0; i < 3; i++) box(g, 0.2, 0.03, 0.02, RIGHT - 0.32, 0.35 + i * 0.4, -10.59, trimM, false);
  // plant in the front corner
  cyl(g, 0.22, 0.17, 0.42, RIGHT - 0.4, 0.21, FRONT - 0.45, mat('#c7653e'));
  for (const [dx, dy, dz, r] of [[0, 0.75, 0, 0.3], [0.12, 0.95, 0.05, 0.22], [-0.1, 0.9, -0.08, 0.2], [0.02, 1.12, 0, 0.16]]) {
    const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat('#4f7f4a', { flatShading: true }));
    leaf.position.set(RIGHT - 0.4 + dx, dy, FRONT - 0.45 + dz); leaf.castShadow = true; g.add(leaf);
  }

  // warm light inside the room
  const lamp = new THREE.PointLight('#ffe2b8', 6, 7, 1.6);
  lamp.position.set(X, 2.3, -9.6); g.add(lamp);

  // sliding glass door in the board's back wall
  const door = new THREE.Group(); g.add(door);
  box(door, 0.08, 2.4, 0.14, X - DOOR_W / 2 - 0.04, 1.2, WALL_Z, trimM);
  box(door, 0.08, 2.4, 0.14, X + DOOR_W / 2 + 0.04, 1.2, WALL_Z, trimM);
  box(door, DOOR_W + 0.16, 0.1, 0.14, X, 2.35, WALL_Z, trimM);
  const leaves = [-1, 1].map((s) => {
    const leaf = new THREE.Group(); leaf.position.set(X + s * DOOR_W / 4, 0, WALL_Z + 0.09); door.add(leaf);
    const p = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W / 2 - 0.02, 2.26, 0.025), glassM); p.position.y = 1.16; leaf.add(p);
    box(leaf, DOOR_W / 2, 0.05, 0.04, 0, 0.04, 0, trimM, false);
    box(leaf, 0.04, 0.4, 0.05, -s * (DOOR_W / 4 - 0.06), 1.05, 0.03, metalM, false);   // handle
    return { leaf, s, closed: X + s * DOOR_W / 4 };
  });
  const doorSign = textPlate(`${C.title.toUpperCase()}  ›`, 0.9, 0.16, { bg: '#2e4a3f', fg: '#ffffff', scale: 0.6 });
  doorSign.position.set(X, 2.56, WALL_Z + 0.1); g.add(doorSign);

  const dana = buildDana(clientsScene, g, X, DZ - 0.7, danaScreenM);
  let open = 0, wasNear = false;
  return {
    group: g,
    dana,
    update(dt, t, auditorPos) {
      const near = auditorPos && Math.abs(auditorPos.x - X) < 1.6 && Math.abs(auditorPos.z - WALL_Z) < 1.8;
      if (near && !wasNear && this.onDoor) this.onDoor();          // sound hook (set in game3d.js)
      wasNear = near;
      open += ((near ? 1 : 0) - open) * Math.min(1, dt * 4);
      for (const l of leaves) l.leaf.position.x = l.closed + l.s * open * (DOOR_W / 2 - 0.05);
      if (dana) dana.update(dt, t);
    },
  };
}

// Dana: a copy of Marcus's seated figure, restyled (hair, bun, blazer), seated behind her desk.
function buildDana(clientsScene, parent, x, z, screenMat) {
  const src = clientsScene.getObjectByName('Client_Marcus');
  if (!src) return null;
  const root = src.clone(true);
  const p = 'Client_Marcus_';
  root.position.set(0, 0, 0); root.quaternion.identity(); root.updateMatrixWorld(true);
  const colors = { top: '#5a3d6e', hair: '#4a2f1d', skin: '#c98b62', bot: '#2a2d31', tie: '#f6f2ea' };
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    o.castShadow = true; o.receiveShadow = true;
    const key = Object.keys(colors).find((k) => o.material.name === p + k);
    if (key) o.material.color.set(colors[key]);
  });
  const tie = root.getObjectByName(p + 'Tie'); if (tie) tie.visible = false;
  // hidden chair leg stub from Marcus's group, if any
  const cylStub = root.getObjectByName('Cylinder'); if (cylStub) cylStub.visible = false;

  // measure, then sit her so her hips rest on the chair seat (~0.5 m) and her feet are on the floor
  const box3 = new THREE.Box3().setFromObject(root);
  const head = root.getObjectByName(p + 'Head');
  const hb = new THREE.Box3().setFromObject(head), hc = hb.getCenter(new THREE.Vector3()), hs = hb.getSize(new THREE.Vector3());
  const hairM = root.getObjectByName(p + 'HairCap').material;
  // a bun and longer hair at the back of the head
  const bun = new THREE.Mesh(new THREE.SphereGeometry(hs.x * 0.26, 16, 12), hairM);
  bun.position.set(hc.x, hc.y + hs.y * 0.28, hc.z - hs.z * 0.52); root.attach(bun);
  // back hair is a shell over the rear of the head only, so nothing hangs over her eyes or brows
  const back = new THREE.Mesh(new THREE.SphereGeometry(hs.x * 0.54, 24, 14, Math.PI * 0.94, Math.PI * 1.12, 0, Math.PI * 0.68), hairM);
  back.scale.set(1, 1.15, 0.9);
  back.position.set(hc.x, hc.y + hs.y * 0.06, hc.z - hs.z * 0.1); root.attach(back);
  for (const m of [bun, back]) m.castShadow = true;

  // a mouth that opens while she speaks: the smile bar stays for a closed mouth, a dark oval takes over when open
  const smile = root.getObjectByName(p + 'Smile');
  let mouth = null;
  if (smile) {
    const sb = new THREE.Box3().setFromObject(smile), sc = sb.getCenter(new THREE.Vector3()), ss = sb.getSize(new THREE.Vector3());
    mouth = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 12), new THREE.MeshStandardMaterial({ color: '#4a1f24', roughness: 0.8 }));
    mouth.userData.w = ss.x * 0.62; mouth.userData.h = ss.x * 0.5;
    mouth.scale.set(mouth.userData.w, 0.001, 0.012);
    mouth.position.set(sc.x, sc.y - ss.y * 0.5, sb.max.z + 0.002); mouth.visible = false; root.attach(mouth);
  }
  // Marcus's hair cap comes down to eye level; tip it back so Dana's hairline sits above her brows
  const capG = new THREE.Group(); capG.position.copy(root.worldToLocal(hc.clone())); root.add(capG); capG.updateMatrixWorld(true);
  capG.attach(root.getObjectByName(p + 'HairCap')); capG.rotation.x = -0.24;
  const headNames = ['Head', 'Nose', 'Eye1', 'Eye-1', 'Brow1', 'Brow-1', 'Smile', 'Fringe'].map((n) => p + n);
  const pivot = (names, extra, px, py, pz) => {
    const g = new THREE.Group(); g.position.copy(root.worldToLocal(new THREE.Vector3(px, py, pz))); root.add(g); g.updateMatrixWorld(true);
    for (const n of names) { const o = root.getObjectByName(n); if (o) g.attach(o); }
    for (const o of extra) g.attach(o);
    return g;
  };
  const headG = pivot(headNames, mouth ? [bun, back, capG, mouth] : [bun, back, capG], 0, hc.y - hs.y * 0.45, hc.z);
  const armL = pivot([p + 'ArmF-1', p + 'Hand-1'], [], -0.29, 1.03, 0.08);
  const armR = pivot([p + 'ArmF1', p + 'Hand1'], [], 0.29, 1.03, 0.08);

  // seat her: thighs on the chair seat (0.52 m); her feet sink out of sight behind the desk panel
  const thigh = root.getObjectByName(p + 'Thigh1');
  const seatY = thigh ? 0.52 - new THREE.Box3().setFromObject(thigh).min.y : -box3.min.y;
  root.position.set(x, seatY, z);
  parent.add(root);
  const eyes = ['Eye1', 'Eye-1'].map((n) => root.getObjectByName(p + n)).filter(Boolean);
  const eyeY = eyes.map((e) => e.scale.y), baseRz = root.rotation.z;
  const state = { mode: 'work', talk: 0, nod: 0, level: null, open: 0, screen: 0, turn: 0 };
  const baseRy = root.rotation.y, glow0 = screenMat ? screenMat.emissiveIntensity : 0;
  return {
    root,
    headPos: () => new THREE.Vector3(x, seatY + hc.y, z),
    setMode(m) { state.mode = m; },          // work | listen | talk
    nod() { state.nod = 1; },
    checkScreen(secs = 16) { state.screen = secs; },   // turn to the monitor and read from it for a while (the December statement)
    setLevel(v) { state.level = v; },         // 0..1 loudness of the playing recording, or null when there is none
    update(dt, t) {
      const work = state.mode === 'work';
      const burst = work && Math.sin(t * 0.55) > -0.35;
      armL.rotation.x = burst ? -Math.max(0, Math.sin(t * 17)) * 0.07 : armL.rotation.x * 0.9;
      armR.rotation.x = burst ? -Math.max(0, Math.sin(t * 17 + 1.9)) * 0.07
        : state.mode === 'talk' ? -0.25 - Math.sin(t * 3.1) * 0.12 : armR.rotation.x * 0.9;   // gestures while talking
      let hx = work ? 0.06 + (burst ? Math.sin(t * 2.2) * 0.02 : -0.05) : -0.04;
      let hy = work ? Math.sin(t * 0.8) * 0.05 : Math.sin(t * 0.6) * 0.06;
      if (state.mode === 'talk') { hx += Math.sin(t * 7) * 0.035; hy += Math.sin(t * 2.3) * 0.08; }
      if (state.nod > 0) { state.nod = Math.max(0, state.nod - dt / 0.9); hx += Math.sin((1 - state.nod) * Math.PI * 4) * 0.25 * state.nod; }
      // checking the statement: she turns to her monitor, types for a moment, then reads from the screen
      if (state.screen > 0) state.screen = Math.max(0, state.screen - dt);
      const looking = state.screen > 0 && !work;
      state.turn += ((looking ? 1 : 0) - state.turn) * Math.min(1, dt * 4);
      if (state.turn > 0.01) {
        hy = hy * (1 - state.turn) + (0.62 + Math.sin(t * 1.3) * 0.04) * state.turn;
        hx += (0.07 + Math.sin(t * 0.9) * 0.02) * state.turn;
        if (looking && state.screen > 12.5) { armL.rotation.x = -Math.max(0, Math.sin(t * 17)) * 0.07; armR.rotation.x = -Math.max(0, Math.sin(t * 17 + 1.9)) * 0.07; }
      }
      root.rotation.y = baseRy + 0.3 * state.turn;
      if (screenMat) screenMat.emissiveIntensity = glow0 + 1.1 * state.turn;
      headG.rotation.x += (hx - headG.rotation.x) * Math.min(1, dt * 8);
      headG.rotation.y += (hy - headG.rotation.y) * Math.min(1, dt * 8);
      // while she talks: a small bounce and sway; always: a blink every few seconds
      state.talk += ((state.mode === 'talk' ? 1 : 0) - state.talk) * Math.min(1, dt * 6);
      root.position.y = seatY + Math.abs(Math.sin(t * 5.2)) * 0.014 * state.talk;
      root.rotation.z = baseRz + Math.sin(t * 2.6) * 0.022 * state.talk;
      // mouth: follows the recording's loudness; with no recording it flaps in a speech-like rhythm
      if (mouth) {
        const fake = Math.max(0, Math.sin(t * 13) * 0.6 + Math.sin(t * 7.3) * 0.4) * (Math.sin(t * 2.1) > -0.7 ? 1 : 0);
        const want = state.mode !== 'talk' ? 0 : state.level !== null ? state.level : fake * 0.8;
        state.open += (want - state.open) * Math.min(1, dt * 22);
        const o = state.open;
        mouth.visible = o > 0.06; smile.visible = !mouth.visible;
        mouth.scale.set(mouth.userData.w * (1 - o * 0.18), Math.max(0.001, mouth.userData.h * o), 0.012);
      }
      const blink = (t % 3.7) < 0.13 ? 0.12 : 1;
      eyes.forEach((e, i) => { e.scale.y = eyeY[i] * blink; });
    },
  };
}
