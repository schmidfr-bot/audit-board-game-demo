// Audit Board Game — 3D level (three.js).
// The board and auditor are exported from Blender (assets/*.glb); level content comes from levels/cash.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildOffice, cutDoorway, routeIn, officeCamera } from './office.js';
import { runMeeting, getSample, unlockVoice } from './roleplay.js';
import { takeawayPdf } from './pdf.js';
import { showOverview } from './overview.js';
import { sfx, footsteps, quietMusic, soundButton } from './audio.js';

const L = window.LEVEL;
const N = L.tasks.length;                 // 8 tasks; stations 1..8, START = 0, FINISH = 9
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const POINTS = [100, 60, 30];
const stepName = (station) => (station > N ? L.finishName : L.tasks[station - 1].stepName);
const SPEED = new URLSearchParams(location.search).has('fast') ? 12 : 1;   // ?fast speeds up walking for testing

// ---------- game state ----------
const state = {
  station: 0,            // where the auditor is standing
  task: 0,               // index of the current task (0..N-1)
  attempts: Array(N).fill(0),
  tried: Array(N).fill(null).map(() => new Set()),
  order: [],                                     // display order of each task's choices (shuffled per play)
  solved: false,
  hours: 0,
  phase: 'intro',        // intro | choose | walking | banner | video | task | branch | office | finish
  followUp: null,        // the controller follow-up: null (not reached), { skipped: true }, or the meeting result
  inOffice: false,
};
const OFFICE_FOV = 46;

// ---------- renderer / scene ----------
const canvas = $('#scene');
import { setupGraphics } from './graphics.js';
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
const gfx = setupGraphics(renderer, scene);   // lighting, shadows, backdrop: js/graphics.js

// Blender (x, y, z-up) -> three (x, y-up, -y)
const b2t = (x, y, z = 0) => new THREE.Vector3(x, z, -y);

// ---------- load ----------
let layout, auditor, ring, beacon, overviewPos, overviewQuat;
let mixer = null, anims = {}, current = null;   // set when the character model has animation clips
let rig = null;                                  // code-driven animation for the hand-built auditor
const staff = [];                                // client staff (Marcus, Pat), animated in code
let office = null;                               // the controller's office at the top of the board
const loader = new GLTFLoader();   // models are quantized, so no decoder (or WebAssembly) is needed

// Models ship as base64 GLB inside JSON (some hosts only serve web file types).
async function loadModel(url) {
  const { data } = await (await fetch(url)).json();
  const bin = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return loader.parseAsync(bin.buffer, '');
}

async function load() {
  layout = await (await fetch('assets/layout.json')).json();
  const [board, aud, clients] = await Promise.all([loadModel('assets/board.glb.json'), loadModel('assets/auditor.glb.json'), loadModel('assets/clients.glb.json')]);
  board.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const m = o.material;
    if (m && m.transparent) { o.castShadow = false; m.depthWrite = false; }
    // the light oak texture is authored bright for Blender's lighting; tone it down for the web
    if (m && /Oak_Furniture/.test(m.name)) m.color.set('#c49a6c');
  });
  if (L.controller) cutDoorway(board.scene);
  scene.add(board.scene);
  gfx.fitTo(board.scene, new THREE.Box3(new THREE.Vector3(-16, -2, -7.5), new THREE.Vector3(16, 4, 7.5)));
  addPlaqueLabels();
  clients.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(clients.scene);
  clients.scene.updateMatrixWorld(true);
  if (L.controller) office = buildOffice(scene, clients.scene, L);
  if (office) office.onDoor = () => sfx('door');   // copies Marcus's figure, so build it before he is rigged
  for (const build of [buildMarcus, buildPat]) { const r = build(clients.scene); if (r) staff.push(r); }

  auditor = new THREE.Group();
  aud.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  auditor.add(aud.scene);
  scene.add(auditor);
  rig = buildRig(aud.scene);                 // hand-built auditor: animate her parts in code
  if (rig) { prepLook(aud.scene); applyLook(look); }
  // Rigged characters (e.g. Kenney Mini Characters) ship walk/idle clips; use them if present.
  if (aud.animations && aud.animations.length) {
    mixer = new THREE.AnimationMixer(aud.scene);
    // first matching clip name wins (Quaternius names first, then Kenney's)
    const find = (...names) => { for (const n of names) { const c = aud.animations.find((a) => a.name.toLowerCase() === n); if (c) return c; } };
    for (const [name, keys] of Object.entries({ idle: ['idle_neutral', 'idle'], walk: ['walk'], yes: ['wave', 'emote-yes'], no: ['emote-no'] })) {
      const clip = find(...keys);
      if (clip) anims[name] = mixer.clipAction(clip);
    }
    play('idle');
  }
  placeAt(0);
  auditor.rotation.y = 0.35;                 // start facing the camera, as if greeting the player

  // pulsing ring that marks the next station
  ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.06, 12, 64), new THREE.MeshBasicMaterial({ color: '#f2c14e', transparent: true }));
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
  ring.visible = false;
  beacon = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 24), new THREE.MeshStandardMaterial({ color: '#f2c14e', emissive: '#c98a00', emissiveIntensity: 0.6 }));
  beacon.rotation.x = Math.PI;
  scene.add(beacon);
  beacon.visible = false;

  // overview camera = the Blender render camera
  const c = layout.camera;
  overviewPos = b2t(c.loc[0], c.loc[1], c.loc[2]);
  const qb = new THREE.Quaternion().setFromEuler(new THREE.Euler(c.rot[0], c.rot[1], c.rot[2], 'XYZ'));
  overviewQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2).multiply(qb);
  camera.userData.hfov = 2 * Math.atan(c.sensor / 2 / c.lens);
  camera.position.copy(overviewPos); camera.quaternion.copy(overviewQuat);
  resize();
}

// Run fn with root temporarily at the origin, unrotated (scale kept), so world coords = the model's own space.
function atOrigin(root, fn) {
  const p = root.position.clone(), q = root.quaternion.clone();
  root.position.set(0, 0, 0); root.quaternion.identity(); root.updateMatrixWorld(true);
  const out = fn();
  root.position.copy(p); root.quaternion.copy(q); root.updateMatrixWorld(true);
  return out;
}

// Group parts under a pivot (given in world coords while the root is at the origin) so they can rotate.
function pivotGroup(root, names, x, y, z) {
  const g = new THREE.Group();
  g.position.copy(root.worldToLocal(new THREE.Vector3(x, y, z)));
  root.add(g); g.updateMatrixWorld(true);
  for (const n of names) { const o = root.getObjectByName(n); if (o) g.attach(o); }
  return g;
}

// Swap the stern brows and flat mouth for relaxed brows, a gentle smile and rosy cheeks.
// Sizes come from the head's bounding box, so it works for every hand-built character.
// Returns the names of the new face parts so they can follow the head pivot.
function friendlyFace(root, prefix) {
  const get = (n) => root.getObjectByName(prefix + n);
  const headMesh = get('Head');
  if (!headMesh) return [];
  const box = new THREE.Box3().setFromObject(headMesh), c = box.getCenter(new THREE.Vector3()), h = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const browMat = (get('Brow1') || get('Hair') || headMesh).material, mouthMat = (get('Smile') || headMesh).material;
  for (const n of ['Brow1', 'Brow-1', 'Smile', 'Lash1', 'Lash-1']) { const o = get(n); if (o) o.visible = false; }
  const made = [];
  const add = (name, mesh, x, y, z) => { mesh.name = prefix + name; mesh.position.set(x, y, z); mesh.updateMatrixWorld(true); root.attach(mesh); made.push(mesh.name); };
  for (const sx of [-1, 1]) {
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.343 * h.x, 0.065 * h.x, 0.07 * h.x), browMat);
    brow.rotation.z = -sx * 0.14;                        // outer ends dip slightly: relaxed, not stern
    add(sx < 0 ? 'FaceBrowL' : 'FaceBrowR', brow, c.x + sx * 0.361 * h.x, c.y + 0.491 * h.y, c.z + 0.958 * h.z);
    const blush = new THREE.Mesh(new THREE.CircleGeometry(0.116 * h.x, 20), new THREE.MeshBasicMaterial({ color: '#f29a8c', transparent: true, opacity: 0.5, depthWrite: false }));
    add(sx < 0 ? 'FaceBlushL' : 'FaceBlushR', blush, c.x + sx * 0.523 * h.x, c.y - 0.181 * h.y, c.z + 0.882 * h.z);
  }
  const arc = Math.PI * 0.45;                           // a shallow arc for a gentle smile
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.253 * h.x, 0.036 * h.x, 8, 16, arc), mouthMat);
  smile.rotation.z = -Math.PI / 2 - arc / 2;
  add('FaceSmile', smile, c.x, c.y - 0.181 * h.y, c.z + 0.973 * h.z);
  return made;
}

// ---------- code-driven rig for the hand-built auditor ----------
// Groups her separate parts under pivots (hips, right shoulder, neck) so they can swing.
function buildRig(model) {
  const root = model.getObjectByName('Player_Auditor');
  if (!root || !model.getObjectByName('PC_LegF1')) return null;
  model.updateMatrixWorld(true);
  const pivot = (names, x, y, z) => pivotGroup(root, names, x, y, z);
  const face = friendlyFace(root, 'PC_');
  const head = [...face, 'PC_Head', 'PC_Neck', 'PC_Nose', 'PC_Smile', 'PC_Eye1', 'PC_Eye-1', 'PC_Brow1', 'PC_Brow-1', 'PC_Lash1', 'PC_Lash-1',
    'PC_HairTop', 'PC_HairFrontL', 'PC_HairFrontR', 'PC_HairBackLong', 'PC_HairSide1', 'PC_HairSide-1', 'PC_Earring1', 'PC_Earring-1'];
  return {
    legL: pivot(['PC_LegF-1', 'PC_ShoeF-1', 'PC_Heel-1'], -0.113, 0.53, 0),
    legR: pivot(['PC_LegF1', 'PC_ShoeF1', 'PC_Heel1'], 0.113, 0.53, 0),
    armR: pivot(['PC_ArmR', 'PC_HandR'], 0.33, 1.33, 0),
    head: pivot(head, 0, 1.42, 0),
    mode: 'idle', phase: 0, reaction: null,
  };
}

function updateRig(dt, time) {
  const r = rig;
  const walking = r.mode === 'walk';
  r.phase += dt * (walking ? 9 : 0);
  const s = Math.sin(r.phase);
  const k = 1 - Math.pow(0.001, dt);                       // smoothing toward the target pose
  const ease = (obj, ax, target) => { obj.rotation[ax] += (target - obj.rotation[ax]) * k; };
  ease(r.legL, 'x', walking ? s * 0.55 : 0);
  ease(r.legR, 'x', walking ? -s * 0.55 : 0);
  ease(r.armR, 'x', walking ? -s * 0.45 : Math.sin(time * 1.6) * 0.04);
  ease(r.armR, 'z', walking ? 0.05 : 0.08);
  let hx = walking ? 0 : Math.sin(time * 1.3) * 0.03, hy = walking ? 0 : Math.sin(time * 0.7) * 0.08;
  if (r.reaction) {                                        // nod (yes) or head shake (no)
    r.reaction.t += dt;
    const p = r.reaction.t / 0.9;
    const wave = Math.sin(p * Math.PI * 4) * (1 - p);
    if (r.reaction.name === 'yes') hx = wave * 0.35; else hy = wave * 0.5;
    if (p >= 1) r.reaction = null;
    r.head.rotation.x = hx; r.head.rotation.y = hy;
  } else { ease(r.head, 'x', hx); ease(r.head, 'y', hy); }
}

// ---------- step plaques: crisp text drawn to a texture (sharper than modelled 3D letters) ----------
function addPlaqueLabels() {
  const names = ['Start', ...L.tasks.map((t) => t.stepName), L.finishName || 'Finish'];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  (layout.plaques || []).forEach((pl, i) => {
    const text = names[i];
    if (!text) return;
    const [w, , d] = pl.size, PX = 512;                         // texture pixels per metre
    const cw = Math.round(w * PX), ch = Math.round(d * PX);
    const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
    const g = cv.getContext('2d');
    // wrap to at most two lines, then size the font to fill the plaque with a margin
    const words = text.split(' ');
    let lines = [text];
    if (words.length > 1) {
      let best = null;
      for (let k = 1; k < words.length; k++) {
        const a = words.slice(0, k).join(' '), b = words.slice(k).join(' ');
        const longest = Math.max(a.length, b.length);
        if (!best || longest < best.longest) best = { lines: [a, b], longest };
      }
      lines = best.lines;
    }
    const font = (px) => `800 ${px}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    let size = ch * (lines.length > 1 ? 0.36 : 0.5);
    g.font = font(size);
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    size = Math.min(size, size * (cw * 0.86) / widest);
    g.font = font(size);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lh = size * 1.12;
    lines.forEach((l, k) => g.fillText(l, cw / 2, ch / 2 + (k - (lines.length - 1) / 2) * lh));
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    label.rotation.x = -Math.PI / 2;
    label.position.set(pl.center[0], pl.center[1] + pl.size[1] / 2 + 0.003, pl.center[2]);
    label.renderOrder = 1;
    scene.add(label);
  });
}

// ---------- character creator: two builds, skin, hair, facial hair, outfit ----------
const LOOK_OPTIONS = {
  build: [['a', 'Figure A'], ['b', 'Figure B']],
  skin: [['#e9bc96', 'Light'], ['#dba872', 'Light warm'], ['#c98b62', 'Medium'], ['#b5794a', 'Tan'], ['#7b4a2d', 'Brown'], ['#4e2f1f', 'Deep']],
  hairStyle: [['long', 'Long'], ['bob', 'Bob'], ['bun', 'Bun'], ['short', 'Short'], ['buzz', 'Buzz'], ['curly', 'Curly'], ['bald', 'Bald']],
  hairColor: [['#e0bd74', 'Blonde'], ['#a8452a', 'Red'], ['#8a5a32', 'Light brown'], ['#4a2f1d', 'Brown'], ['#1f1a17', 'Black'], ['#b9b5ae', 'Gray']],
  bottom: [['skirt', 'Skirt'], ['pants', 'Pants']],
  collar: [['tie', 'Tie'], ['open', 'Open collar']],
  outfit: [['#b45f3a', 'Rust'], ['#2f4f7a', 'Navy'], ['#3e6b54', 'Green'], ['#5a3d6e', 'Plum'], ['#3a3f47', 'Charcoal'], ['#9a2f3e', 'Burgundy']],
};
const LOOK_DEFAULT = { build: 'a', skin: '#c98b62', hairStyle: 'long', hairColor: '#e0bd74', facialHair: 'none', bottom: 'skirt', collar: 'tie', outfit: '#b45f3a' };
// Ready-made characters: every skin tone in both builds, with a spread of hair and outfits.
const PRESETS = [
  // six looks, each as Figure A and Figure B: skin tone, then hair color
  { build: 'a', skin: '#e9bc96', hairStyle: 'bob', hairColor: '#4a2f1d', bottom: 'skirt', outfit: '#3e6b54' },        // white, brown hair
  { build: 'b', skin: '#e9bc96', hairStyle: 'short', hairColor: '#4a2f1d', collar: 'tie', outfit: '#2f4f7a' },
  { build: 'a', skin: '#e9bc96', hairStyle: 'long', hairColor: '#e0bd74', bottom: 'skirt', outfit: '#b45f3a' },       // white, blonde hair
  { build: 'b', skin: '#e9bc96', hairStyle: 'short', hairColor: '#e0bd74', collar: 'tie', outfit: '#3a3f47' },
  { build: 'a', skin: '#e9bc96', hairStyle: 'bun', hairColor: '#a8452a', bottom: 'pants', outfit: '#2f4f7a' },        // white, red hair
  { build: 'b', skin: '#e9bc96', hairStyle: 'short', hairColor: '#a8452a', collar: 'tie', outfit: '#3e6b54' },
  { build: 'a', skin: '#7b4a2d', hairStyle: 'curly', hairColor: '#1f1a17', bottom: 'skirt', outfit: '#9a2f3e' },      // Black, black hair
  { build: 'b', skin: '#7b4a2d', hairStyle: 'buzz', hairColor: '#1f1a17', collar: 'tie', outfit: '#2f4f7a' },
  { build: 'a', skin: '#dba872', hairStyle: 'long', hairColor: '#1f1a17', bottom: 'pants', outfit: '#5a3d6e' },       // Asian, black hair
  { build: 'b', skin: '#dba872', hairStyle: 'short', hairColor: '#1f1a17', collar: 'tie', outfit: '#3a3f47' },
  { build: 'a', skin: '#b5794a', hairStyle: 'long', hairColor: '#1f1a17', bottom: 'skirt', outfit: '#3a3f47' },       // Indian, black hair
  { build: 'b', skin: '#b5794a', hairStyle: 'short', hairColor: '#1f1a17', collar: 'tie', outfit: '#3e6b54' },
].map((p) => ({ ...LOOK_DEFAULT, ...p }));
let savedLook = null;
try { savedLook = JSON.parse(localStorage.getItem('auditLook') || 'null'); } catch {}
const look = { ...LOOK_DEFAULT, ...(savedLook || {}) };
const saveLook = () => { try { localStorage.setItem('auditLook', JSON.stringify(look)); } catch {} window.SCORM && window.SCORM.saveLook({ ...look }); };
let lookParts = null;

// Build the extra pieces once and remember original shapes. Called while the auditor stands
// at the origin, unrotated, with the rig at rest, so world coords = model coords.
function prepLook(model) {
  const get = (n) => model.getObjectByName('PC_' + n);
  const root = model.getObjectByName('Player_Auditor');
  model.updateMatrixWorld(true);
  const hairMat = get('HairTop').material, skirtMat = get('Skirt').material;
  const pantsMat = skirtMat.clone();
  const place = (mesh, parent, x, y, z) => { mesh.position.set(x, y, z); mesh.updateMatrixWorld(true); parent.attach(mesh); mesh.castShadow = true; return mesh; };
  const bun = place(new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), hairMat), rig.head, 0, 1.98, -0.27);
  const hips = place(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.225, 0.36, 24), pantsMat), root, 0, 0.66, 0);
  const pantL = place(new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.105, 0.5, 16), pantsMat), rig.legL, -0.113, 0.33, 0);
  const pantR = place(new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.105, 0.5, 16), pantsMat), rig.legR, 0.113, 0.33, 0);

  // The hair cap is a full shell that came down over the forehead; cut a smooth hairline into it.
  const cap = get('HairTop');
  const capMat = cap.material.clone();
  capMat.color = hairMat.color;                                   // keep sharing the hair color
  capMat.side = THREE.DoubleSide;                                 // the inside of the cap shows at the hairline
  const rest = { value: cap.matrixWorld.clone() };
  capMat.onBeforeCompile = (sh) => {
    sh.uniforms.uRest = rest;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uRest;\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = (uRest * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float hx = min(1.0, abs(vRest.x) / 0.28);
        if (vRest.z > 0.02 && vRest.y < 1.94 - 0.26 * hx * hx) discard;   // smooth hairline, lower at the temples`);
  };
  capMat.customProgramCacheKey = () => 'hairline';
  cap.material = capMat;
  for (const [n, lowest] of [['HairFrontL', 1.803], ['HairFrontR', 1.743]]) {
    const m = get(n), ws = new THREE.Vector3(); m.parent.getWorldScale(ws);
    m.position.y += (1.94 - lowest) / ws.y;
  }
  const capBox = new THREE.Box3().setFromObject(cap);
  const capRest = { pos: cap.position.clone(), scale: cap.scale.clone(), center: capBox.getCenter(new THREE.Vector3()) };

  // Curly hair: a cloud of small curls over the crown and back of the head.
  const curls = new THREE.Group(); rig.head.add(curls);
  for (let i = 0; i < 46; i++) {
    const th = Math.acos(1 - 2 * ((i + 0.5) / 46));             // even spread over a sphere
    const ph = i * 2.39996;
    const d = new THREE.Vector3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
    const p = new THREE.Vector3(d.x * 0.3, 1.77 + d.y * 0.3, -0.02 + d.z * 0.29);
    const t = Math.min(1, Math.abs(p.x) / 0.28);
    if (p.y < 1.6 || (p.z > 0.0 && p.y < 1.97 - 0.26 * t * t) || (p.z > 0.12 && p.y < 2.0)) continue;   // keep the face clear
    place(new THREE.Mesh(new THREE.SphereGeometry(0.075 + (i % 3) * 0.01, 12, 9), hairMat), curls, p.x, p.y, p.z);
  }

  // Facial hair, on the head pivot so it nods along.
  const beardMat = new THREE.MeshStandardMaterial({ color: '#3a2a1f', roughness: 0.9 });
  const stubbleMat = new THREE.MeshStandardMaterial({ color: '#2a2018', roughness: 1, transparent: true, opacity: 0.38, depthWrite: false });
  const band = (th0, th1) => new THREE.SphereGeometry(1, 36, 12, -0.3, Math.PI + 0.6, th0 * Math.PI, (th1 - th0) * Math.PI);
  const scaled = (mesh, x, y, z) => { mesh.scale.set(x, y, z); return mesh; };     // scale before attaching (attach keeps world size)
  const beard = place(scaled(new THREE.Mesh(band(0.64, 0.97), beardMat), 0.295, 0.31, 0.283), rig.head, 0, 1.742, 0.0);
  const mustacheMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.1, 4, 10), beardMat);
  mustacheMesh.rotation.z = Math.PI / 2;
  const mustache = place(mustacheMesh, rig.head, 0, 1.655, 0.257);
  const stubble = place(scaled(new THREE.Mesh(band(0.6, 0.97), stubbleMat), 0.282, 0.296, 0.27), rig.head, 0, 1.742, 0.0);
  stubble.castShadow = false;

  // Tie (Figure B option): knot and blade over the shirt.
  const tieMat = new THREE.MeshStandardMaterial({ color: '#9b2c2c', roughness: 0.6 });
  const tie = new THREE.Group(); root.add(tie);
  place(new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 0.03), tieMat), tie, 0, 1.372, 0.19);
  place(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.016), tieMat), tie, 0, 1.22, 0.19);

  const hair = {};
  for (const n of ['HairBackLong', 'HairSide1', 'HairSide-1']) {
    const m = get(n), b = new THREE.Box3().setFromObject(m);
    hair[n] = { m, pos: m.position.clone(), scale: m.scale.clone(), top: b.max.y, bottom: b.min.y };
  }
  const torso = get('Torso');
  lookParts = { get, bun, hips, pantL, pantR, hair, cap, capRest, curls, beard, mustache, stubble, beardMat, stubbleMat, tie, tieMat,
    torso, torsoScale: torso.scale.clone(), browScale: get('FaceBrowL') ? get('FaceBrowL').scale.clone() : new THREE.Vector3(1, 1, 1),
    skinMat: get('Head').material, hairMat, browMat: get('Brow1').material, blazerMat: get('Torso').material };
}

// Shape changes are measured in model space, so do them with the auditor at the origin, unrotated, head at rest.
function applyLook(lk) {
  if (!lookParts) return;
  const p = auditor.position.clone(), ry = auditor.rotation.y, hr = rig.head.rotation.clone();
  auditor.position.set(0, 0, 0); auditor.rotation.y = 0; rig.head.rotation.set(0, 0, 0); auditor.updateMatrixWorld(true);
  try { applyLookAtRest(lk); } finally {
    auditor.position.copy(p); auditor.rotation.y = ry; rig.head.rotation.copy(hr); auditor.updateMatrixWorld(true);
  }
}
function applyLookAtRest(lk) {
  const P = lookParts, get = P.get, B = lk.build === 'b', st = lk.hairStyle;
  P.skinMat.color.set(lk.skin);
  P.hairMat.color.set(lk.hairColor);
  P.browMat.color.set(lk.hairColor).multiplyScalar(0.7);
  P.beardMat.color.set(lk.hairColor).multiplyScalar(0.85);
  P.stubbleMat.color.set(lk.hairColor).multiplyScalar(0.55);
  P.blazerMat.color.set(lk.outfit);
  P.tieMat.color.set(lk.outfit === '#9a2f3e' ? '#2f4f7a' : '#9b2c2c');
  // hair
  for (const h of Object.values(P.hair)) { h.m.position.copy(h.pos); h.m.scale.copy(h.scale); }
  const longish = st === 'long' || st === 'bob';
  for (const n of ['HairBackLong', 'HairSide1', 'HairSide-1']) P.hair[n].m.visible = longish;
  // bangs: both for the longer styles, one low swoop for a side part, none for short crops
  get('HairFrontL').visible = ['long', 'bob', 'bun'].includes(st);
  get('HairFrontR').visible = ['long', 'bob', 'bun', 'sidepart'].includes(st);
  const fr = get('HairFrontR');                 // a side part: one flatter swoop across the top
  if (!P.frontR) P.frontR = { scale: fr.scale.clone(), pos: fr.position.clone() };
  fr.scale.copy(P.frontR.scale); fr.position.copy(P.frontR.pos);
  if (st === 'sidepart') { fr.scale.y *= 0.55; fr.scale.x *= 1.15; }
  P.bun.visible = st === 'bun';
  P.curls.visible = st === 'curly';
  P.cap.visible = st !== 'bald';
  P.cap.scale.copy(P.capRest.scale); P.cap.position.copy(P.capRest.pos);
  if (st === 'buzz') {                          // a close crop: shrink the cap toward the head
    P.cap.scale.multiplyScalar(0.975); P.cap.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(P.cap).getCenter(new THREE.Vector3());
    const ws = new THREE.Vector3(); P.cap.parent.getWorldScale(ws);
    P.cap.position.add(P.capRest.center.clone().sub(c).divide(ws));
  }
  if (st === 'bob') {                           // shorten to chin length, keeping the top edge where it is
    const chin = 1.5;
    for (const h of Object.values(P.hair)) {
      const f = Math.min(1, (h.top - chin) / (h.top - h.bottom));
      h.m.scale.y = h.scale.y * f;
      h.m.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(h.m);
      const ws = new THREE.Vector3(); h.m.parent.getWorldScale(ws);
      h.m.position.y += (h.top - b.max.y) / ws.y;
    }
  }
  for (const n of ['Earring1', 'Earring-1']) { const e = get(n); if (e) e.visible = !B && !['short', 'buzz', 'bald'].includes(st); }
  // build
  P.torso.scale.copy(P.torsoScale);
  if (B) P.torso.scale.x *= 1.08;
  for (const n of ['FaceBlushL', 'FaceBlushR']) { const c = get(n); if (c) c.visible = !B; }
  for (const n of ['FaceBrowL', 'FaceBrowR']) { const b = get(n); if (b) { b.scale.copy(P.browScale); if (B) b.scale.y *= 1.35; } }
  const fh = 'none';                            // facial hair is turned off for now
  P.beard.visible = fh === 'beard';
  P.mustache.visible = fh === 'beard' || fh === 'mustache';
  P.stubble.visible = fh === 'stubble';
  const pants = B || lk.bottom === 'pants';
  get('Skirt').visible = !pants;
  for (const n of ['LegF1', 'LegF-1', 'Heel1', 'Heel-1']) get(n).visible = !pants;
  P.hips.visible = P.pantL.visible = P.pantR.visible = pants;
  const tie = B && lk.collar === 'tie';
  P.tie.visible = tie;
  get('Lanyard').visible = !tie;
}

// Render a head-and-shoulders portrait of each preset, using the real scene behind her.
function makePortraits() {
  const cam = new THREE.PerspectiveCamera(22, canvas.width / canvas.height, 0.1, 100);
  const a = auditor.position, yaw = auditor.rotation.y;
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  cam.position.copy(a).addScaledVector(fwd, 4.9).add(new THREE.Vector3(0, 1.85, 0));
  cam.lookAt(a.x, a.y + 1.58, a.z);
  const out = document.createElement('canvas'); out.width = out.height = 192;
  const g = out.getContext('2d');
  const urls = PRESETS.map((p) => {
    applyLook(p);
    renderer.render(scene, cam);
    const side = Math.min(canvas.width, canvas.height) * 0.62;
    g.drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2 - side * 0.04, side, side, 0, 0, 192, 192);
    return out.toDataURL('image/jpeg', 0.85);
  });
  applyLook(look);
  return urls;
}

const sameLook = (a, b) => Object.keys(LOOK_DEFAULT).every((k) => {
  if (k === 'facialHair') return true;
  if (k === 'collar') return a.build !== 'b' || a[k] === b[k];
  if (k === 'bottom') return a.build === 'b' || a[k] === b[k];
  return a[k] === b[k];
});

function buildPicker(portraits) {
  const grid = $('#picker-grid');
  grid.innerHTML = PRESETS.map((p, i) => `<button class="preset" data-i="${i}" aria-label="Character ${i + 1}"><img src="${portraits[i]}" alt=""></button>`).join('');
  const opts = $('#picker-options');
  const groups = [['build', 'Build', 'chip'], ['skin', 'Skin tone', 'swatch'], ['hairStyle', 'Hair style', 'chip'], ['hairColor', 'Hair color', 'swatch'],
['bottom', 'Outfit', 'chip', 'a'], ['collar', 'Collar', 'chip', 'b'], ['outfit', 'Jacket color', 'swatch']];
  opts.innerHTML = groups.map(([key, label, kind, only]) => `
    <div class="pick-group" data-only="${only || ''}"><div class="pick-label">${label}</div><div class="pick-row" role="radiogroup" aria-label="${label}">
      ${LOOK_OPTIONS[key].map(([v, name]) => `<button class="pick ${kind}" role="radio" data-key="${key}" data-v="${v}" title="${name}" aria-label="${name}"${kind === 'swatch' ? ` style="--c:${v}"` : ''}>${kind === 'chip' ? name : ''}</button>`).join('')}
    </div></div>`).join('');
  const sync = () => {
    opts.querySelectorAll('.pick').forEach((b) => { const on = look[b.dataset.key] === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    opts.querySelectorAll('.pick-group').forEach((g) => { g.hidden = !!g.dataset.only && g.dataset.only !== look.build; });
    grid.querySelectorAll('.preset').forEach((b) => b.classList.toggle('on', sameLook(look, PRESETS[b.dataset.i])));
  };
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('.preset'); if (!b) return;
    Object.assign(look, PRESETS[b.dataset.i]);
    applyLook(look); sync(); saveLook();
  });
  opts.addEventListener('click', (e) => {
    const b = e.target.closest('.pick'); if (!b) return;
    look[b.dataset.key] = b.dataset.v;
    applyLook(look); sync(); saveLook();
  });
  $('#btn-customize').addEventListener('click', () => {
    const open = opts.hidden;
    opts.hidden = !open;
    $('#btn-customize').setAttribute('aria-expanded', open);
    $('#btn-customize').textContent = open ? 'Hide options' : 'Customize';
  });
  sync();
}

function showPicker() {
  $('#intro').hidden = true;
  $('#picker').hidden = false;
  state.phase = 'pick';
  camGoal.mode = 'follow';
  auditor.userData.turnTo = 0.35;
}

// Returning players (a saved look) can start straight away; first-timers choose a character first.
function setIntroButtons() {
  const returning = !!localStorage.getItem('auditLook');
  $('#btn-pick').hidden = returning;
  $('#btn-quick').hidden = !returning;
  $('#btn-change').hidden = !returning;
}

// ---------- client staff: friendly faces and small idle loops ----------
const headParts = (p) => ['Head', 'Nose', 'Eye1', 'Eye-1', 'Brow1', 'Brow-1', 'Smile', 'Fringe', 'HairCap', 'HairRing'].map((n) => p + n);

// Marcus sits at his desk, typing in bursts and glancing at his screen.
function buildMarcus(sceneRoot) {
  const root = sceneRoot.getObjectByName('Client_Marcus'), p = 'Client_Marcus_';
  if (!root || !root.getObjectByName(p + 'Head')) return null;
  return atOrigin(root, () => {
    const face = friendlyFace(root, p);
    const head = pivotGroup(root, [...face, ...headParts(p)], 0, 1.43, 0);
    const armL = pivotGroup(root, [p + 'ArmF-1', p + 'Hand-1'], -0.29, 1.03, 0.08);
    const armR = pivotGroup(root, [p + 'ArmF1', p + 'Hand1'], 0.29, 1.03, 0.08);
    return {
      update(dt, t) {
        const burst = Math.sin(t * 0.55) > -0.35;                 // types for a while, then pauses
        const k = burst ? 1 : 0;
        armL.rotation.x = -k * Math.max(0, Math.sin(t * 17)) * 0.07;
        armR.rotation.x = -k * Math.max(0, Math.sin(t * 17 + 1.9)) * 0.07;
        head.rotation.x = 0.06 + (burst ? Math.sin(t * 2.2) * 0.02 : -0.05);   // eyes on the screen; looks up when pausing
        head.rotation.y = burst ? Math.sin(t * 0.8) * 0.05 : Math.sin(t * 0.9) * 0.18;
      },
    };
  });
}

// Pat stands by the cafe, sipping coffee every few seconds.
function buildPat(sceneRoot) {
  const root = sceneRoot.getObjectByName('Client_Pat'), p = 'Client_Pat_';
  if (!root || !root.getObjectByName(p + 'Head')) return null;
  return atOrigin(root, () => {
    const face = friendlyFace(root, p);
    const head = pivotGroup(root, [...face, ...headParts(p)], 0, 1.43, 0);
    const arm = pivotGroup(root, [p + 'Arm1', p + 'Hand1', p + 'Mug', p + 'MugHandle', p + 'Coffee'], 0.35, 1.3, 0);
    arm.rotation.order = 'YXZ';                                   // raise forward first, then swing toward the mouth
    const CYCLE = 7;
    return {
      update(dt, t) {
        const c = (t + 2) % CYCLE;                                // sip: raise 0.8s, hold 1.2s, lower 0.8s
        const lift = c < 0.8 ? c / 0.8 : c < 2 ? 1 : c < 2.8 ? 1 - (c - 2) / 0.8 : 0;
        const e = lift * lift * (3 - 2 * lift);
        arm.rotation.x = -1.35 * e;
        arm.rotation.y = -0.45 * e;
        head.rotation.x = -0.12 * e + (1 - e) * Math.sin(t * 1.1) * 0.03;     // tips back slightly to sip
        head.rotation.y = (1 - e) * Math.sin(t * 0.45) * 0.15;               // otherwise looks around the office
      },
    };
  });
}

// play a one-off reaction (nod / head shake), then settle back into idle
function react(name) {
  if (rig) { rig.reaction = { name, t: 0 }; return; }
  const a = anims[name];
  if (!a) return;
  a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false;
  play(name, 0.15);
  const back = (e) => { if (e.action === a) { mixer.removeEventListener('finished', back); current = null; play('idle'); } };
  mixer.addEventListener('finished', back);
}

function play(name, fade = 0.25) {
  if (rig) rig.mode = name;
  const next = anims[name];
  if (!next || next === current) return;
  next.reset().fadeIn(fade).play();
  if (current) current.fadeOut(fade);
  current = next;
}

// ---------- path helpers ----------
const stationPos = (i) => { const s = layout.stations[i]; return b2t(s[0], s[1], layout.padTop); };
// where the auditor stands on a pad: just in front of the station prop
const standPos = (i) => stationPos(i).add(new THREE.Vector3(i === 0 ? 0 : -0.15, 0, i === 0 ? 0 : 0.55));
function placeAt(i) { auditor.position.copy(standPos(i)); }
// turn the auditor toward the next station on the path
function faceNext() {
  const i = Math.min(state.station + 1, N + 1);
  const d = standPos(i).sub(auditor.position);
  auditor.rotation.y = Math.atan2(d.x, d.z);
}
function pathBetween(a, b) {
  const xa = layout.stations[a][0], xb = layout.stations[b][0];
  const pts = [standPos(a)];
  for (const [x, y] of layout.path) if (x > xa + 0.05 && x < xb - 0.05) pts.push(b2t(x, y, layout.padTop));
  pts.push(standPos(b));
  return new THREE.CatmullRomCurve3(pts);
}

// ---------- camera ----------
const camGoal = { pos: new THREE.Vector3(), look: new THREE.Vector3(), mode: 'overview' };
const camLook = new THREE.Vector3();
function followGoal() {
  if (state.phase === 'pick') {                              // close-up for the character creator; she stands left of the panel
    const a = auditor.position, wide = window.innerWidth > 760;
    const off = wide ? 1.25 : 0;
    camGoal.look.set(a.x + off * 0.75, a.y + 1.2, a.z);
    camGoal.pos.set(a.x + off * 0.75 + 0.3, a.y + 2.0, a.z + 4.6);
    return;
  }
  const p = state.phase === 'choose'
    ? auditor.position.clone().lerp(standPos(state.station + 1), 0.5)
    : auditor.position;
  const panelOpen = !$('#panel').hidden && window.innerWidth > 760;
  // keep the auditor left of centre when the challenge panel is open
  const shift = panelOpen ? 2.6 : 0;
  camGoal.look.set(p.x + shift, p.y + 0.8, p.z - 0.6);
  const back = state.phase === 'choose' ? 1.35 : 1;
  camGoal.pos.set(p.x + shift - 0.6, p.y + 7.5 * back, p.z + 9.5 * back);
}

// ---------- walking ----------
let walk = null;
function walkTo(target, onArrive) {
  startWalk(pathBetween(state.station, target), onArrive, target);
}
// walk along any list of points (used for the trip to the controller's office)
function walkAlong(points, onArrive) {
  startWalk(new THREE.CatmullRomCurve3(points, false, 'centripetal'), onArrive, null);
}
function startWalk(curve, onArrive, target) {
  const len = curve.getLength();
  walk = { curve, t: 0, dur: Math.max(1.2, len / 3.2) / SPEED, onArrive, target };
  state.phase = 'walking';
  ring.visible = false;
  camGoal.mode = 'follow';
  play('walk');
  footsteps(true);
}

// ---------- UI ----------
function updateHud() {
  $('#hud-task').textContent = `${Math.min(state.task + 1, N)} / ${N}`;
  $('#hud-attempts').textContent = state.attempts.reduce((a, b) => a + b, 0);
  $('#hud-hours').textContent = state.hours.toFixed(1);
}

function renderSteps() {
  const el = $('#steps');
  el.innerHTML = '<div class="st-title">TODAY\'S STEPS</div>' + L.tasks.map((t, i) => {
    const cls = i < state.task ? 'done' : i === state.task ? 'now' : '';
    return `<div class="st ${cls}"><i>${i < state.task ? '✓' : i + 1}</i><span>${esc(t.stepName)}</span></div>`;
  }).join('');
  el.hidden = false;
}

// Ask the player to walk to the next station (button or click on the board).
function chooseNext() {
  state.phase = 'choose';
  camGoal.mode = 'follow';
  const next = state.station + 1;
  $('#prompt-name').textContent = next > N ? `Finish · ${stepName(next)}` : `Step ${next} · ${stepName(next)}`;
  $('#btn-go').textContent = next > N ? 'Finish the day' : (next === 1 ? 'Begin step' : 'Continue');
  $('#prompt').hidden = false;
  renderSteps();
}

function goNext() {
  if (state.phase !== 'choose') return;
  $('#prompt').hidden = true;
  const next = state.station + 1;
  walkTo(next, next > N ? showDayOverview : showBanner);
}

// Big step title before the challenge details appear.
let bannerTimer = null;
function showBanner() {
  state.phase = 'banner';
  sfx('arrive');
  $('#banner-step').textContent = `STEP ${state.task + 1} OF ${N}`;
  $('#banner-name').textContent = L.tasks[state.task].stepName;
  $('#banner').hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(closeBanner, 3200);
}
function closeBanner() {
  if (state.phase !== 'banner') return;
  clearTimeout(bannerTimer);
  $('#banner').hidden = true;
  const v = L.tasks[state.task].video;
  if (v) showVideo(v, showTask); else showTask();
}

// A short clip before the challenge (task.video). If the file can't play, go straight to the task.
function showVideo(v, then) {
  state.phase = 'video';
  quietMusic('video');
  const box = $('#video');
  box.innerHTML = `<div class="video-card">
      <div class="video-head"><span class="pill">STEP ${state.task + 1} · VIDEO</span><b>${esc(v.title)}</b></div>
      <video id="clip" src="${esc(v.src)}" playsinline controls preload="auto"></video>
      <div class="video-foot"><small>${esc(v.caption || '')}</small><button class="primary" id="clip-go">Continue</button></div>
    </div>`;
  box.hidden = false;
  const clip = $('#clip');
  let done = false;
  const go = () => { if (done) return; done = true; clip.pause(); quietMusic('video', false); box.hidden = true; box.innerHTML = ''; then(); };
  $('#clip-go').addEventListener('click', go);
  clip.addEventListener('error', go);
  clip.addEventListener('ended', () => { $('#clip-go').textContent = 'Continue to the task'; $('#clip-go').focus(); });
  clip.play().catch(() => {});                  // autoplay may be blocked; the controls are there
}

function showTask() {
  state.phase = 'task';
  state.solved = false;
  const t = L.tasks[state.task];
  const panel = $('#panel');
  const keys = ['A', 'B', 'C'];
  const rows = t.rows.map((r) => `<div class="row ${r[3] || ''}"><span>${esc(r[0])}</span><span>${esc(r[1])}</span><span>${esc(r[2])}</span></div>`).join('');
  panel.innerHTML = `
    <div class="tags"><span class="pill">STEP ${state.task + 1} · ${esc(t.stepName).toUpperCase()}</span><span class="pill warn">CHALLENGE</span></div>
    <h2>${esc(t.title)}</h2>
    <p class="scenario">${esc(t.scenario)}</p>
    <div class="doc-card">
      <div class="doc-head"><strong>${esc(t.docTitle)}</strong><span>Workpaper</span></div>
      <div class="row head"><span>${esc(t.cols[0])}</span><span>${esc(t.cols[1])}</span><span>${esc(t.cols[2])}</span></div>
      ${rows}
    </div>
    <p class="doc-note">${esc(t.note)}</p>
    <p class="question">${esc(t.question)}</p>
    <div class="choices">${state.order[state.task].map((i, k) => `<button class="choice" data-i="${i}"><span class="key">${keys[k]}</span><span>${esc(t.choices[i][0])}</span></button>`).join('')}</div>
    <div id="fb"></div>`;
  panel.hidden = false;
  panel.scrollTop = 0;
  panel.querySelectorAll('.choice').forEach((b) => b.addEventListener('click', () => pick(Number(b.dataset.i))));
}

function pick(i) {
  if (state.solved) return;
  const t = L.tasks[state.task];
  const c = t.choices[i];
  const tried = state.tried[state.task];
  if (tried.has(i)) return;
  tried.add(i);
  state.attempts[state.task]++;
  if (!c[1]) state.hours += 0.5;
  react(c[1] ? 'yes' : 'no');
  sfx(c[1] ? 'right' : 'wrong');
  const last = state.task === N - 1;
  document.querySelectorAll('.choice').forEach((b) => {
    const j = Number(b.dataset.i);
    b.classList.remove('bad');
    if (j === i) b.classList.add(c[1] ? 'ok' : 'bad');
    else if (tried.has(j)) b.classList.add('tried');
    if (c[1] || tried.has(j)) b.disabled = true;
  });
  const n = state.attempts[state.task];
  $('#fb').innerHTML = c[1]
    ? `<div class="feedback ok"><div><strong>${n === 1 ? 'Good call. Right on the first try.' : 'Good call.'}</strong><p>${esc(c[2])}</p></div>
       <button class="primary" id="fb-btn">${last ? 'Finish the day' : 'Next task'}</button></div>
       <div class="attempt-note">Solved in ${n} attempt${n > 1 ? 's' : ''}.</div>`
    : `<div class="feedback bad"><div><strong>Not quite.</strong><p>${esc(c[2])}</p></div>
       <button class="danger" id="fb-btn">Try again</button></div>
       <div class="attempt-note">Attempt ${n}. A wrong answer adds 0.5 hours.</div>`;
  updateHud();
  const btn = $('#fb-btn');
  if (c[1]) {
    state.solved = true;
    state.hours += 1;
    updateHud();
    const offer = t.followUp && L.controller && !state.followUp;
    if (offer) btn.textContent = 'Next';
    btn.addEventListener('click', offer ? showBranch : advance);
  } else {
    btn.addEventListener('click', () => { $('#fb').innerHTML = ''; document.querySelectorAll('.choice.bad').forEach((b) => { b.classList.remove('bad'); b.classList.add('tried'); }); });
  }
  btn.focus();
}

// ---------- the controller follow-up (a branch after a task with `followUp`) ----------
function showBranch() {
  state.phase = 'branch';
  const C = L.controller, S = L.senior, panel = $('#panel');
  panel.innerHTML = `
    <div class="tags"><span class="pill">OPTIONAL · FOLLOW-UP</span></div>
    <div class="senior-note big"><div class="avatar">${esc(S.name[0])}</div><div><b>${esc(S.name)}, your senior</b><p>${esc(C.branch.senior)}</p></div></div>
    <div class="branch">
      <button class="primary" id="br-go">${esc(C.branch.go)}</button>
      <button class="ghost" id="br-skip">${esc(C.branch.skip)}</button>
    </div>`;
  panel.hidden = false; panel.scrollTop = 0;
  $('#br-go').addEventListener('click', goToOffice);
  $('#br-skip').addEventListener('click', () => { state.followUp = { skipped: true }; advance(); });
  getSample();                                   // start asking for Claude now, so the meeting is ready on arrival
  $('#br-go').focus();
}

function goToOffice() {
  unlockVoice();
  $('#panel').hidden = true;
  state.inOffice = true;
  quietMusic('meeting');                         // fade the music out on the walk up, so it never sits under Dana's voice
  walkAlong(routeIn(auditor.position.clone()), () => {
    state.phase = 'office';
    auditor.userData.turnTo = Math.PI + 0.15;    // face Dana across the desk
    $('#steps').hidden = true;
    camGoal.mode = 'fixed';
    camera.fov = OFFICE_FOV; camera.updateProjectionMatrix();
    office.dana && office.dana.setMode('listen');
    setTimeout(() => runMeeting({ L, panel: $('#panel'), dana: office.dana, onExit: leaveOffice }), 700 / SPEED);
  });
}

function leaveOffice(result) {
  state.followUp = result;
  $('#panel').hidden = true;
  office.dana && office.dana.setMode('work');
  resize();                                      // back to the board's lens
  camGoal.mode = 'follow';
  const back = routeIn(standPos(state.station)).reverse();
  back[0] = auditor.position.clone();
  walkAlong(back, () => {
    state.inOffice = false;
    $('#steps').hidden = false;
    auditor.position.copy(standPos(state.station));
    auditor.userData.turnTo = 0.35;
    quietMusic('meeting', false);
    advance();
  });
}

function advance() {
  $('#panel').hidden = true;
  state.task++;
  updateHud();
  chooseNext();
}

// Day overview: the last stop, a click-through map of the whole day (js/overview.js), then the debrief.
function showDayOverview() {
  state.phase = 'overview';
  camGoal.mode = 'overview';
  $('#steps').hidden = true;
  showOverview({ L, state, box: $('#overview'), onDone: showResults });
}

// End-of-day debrief: the senior's notes, the score (tasks plus the controller follow-up), lessons, and a PDF takeaway.
function debriefData() {
  const C = L.controller, S = L.senior || { name: 'Your senior', title: 'Senior' };
  const pts = state.attempts.map((a) => POINTS[Math.min(a, 3) - 1] || 0);
  const fu = state.followUp;
  const fuPts = C ? (fu && !fu.skipped ? fu.score : 0) : null;            // skipping the follow-up earns no points
  const items = N + (C ? 1 : 0);
  const score = Math.round(((pts.reduce((a, b) => a + b, 0) + (fuPts || 0)) / (items * 100)) * 100);
  const first = state.attempts.filter((a) => a === 1).length;
  const total = state.attempts.reduce((a, b) => a + b, 0);
  const grade = score >= 90 ? 'Review-ready: excellent judgment.' : score >= 75 ? 'Solid day: a few notes from your senior.' : score >= 60 ? 'Good effort: review the lessons below.' : 'Worth another run: replay to lock it in.';
  const missed = L.tasks.map((t, i) => [t, i]).filter(([, i]) => state.attempts[i] > 1);
  const open = score >= 90 ? 'Great first day. I could follow your work without calling you.' : score >= 75 ? 'Good day overall. A few things to tighten up before tomorrow.' : 'You got through the day. Let’s go over a few things before tomorrow.';
  const fuText = !C ? '' : !fu ? '' : fu.skipped ? C.skipNote : fu.feedback;
  const fuLine = !C ? '' : !fu || fu.skipped
    ? `Skipped. You kept moving without asking ${C.first} about the $2,000, so ${S.name} followed up at review. 0 of 100 points.`
    : `You met with ${C.first}. ${fu.found ? 'You found the real cause: an unrecorded $2,000 petty cash check.' : 'The real cause was still open when you left: an unrecorded $2,000 petty cash check.'} ${fu.score} of 100 points.`;
  return { C, S, pts, fu, fuPts, score, first, total, grade, missed, open, fuText, fuLine };
}

function showResults() {
  if (state.phase !== 'finish') sfx('finish');
  state.phase = 'finish';
  camGoal.mode = 'overview';
  $('#steps').hidden = true;
  const d = debriefData();
  const color = (a) => (a === 1 ? '#16a34a' : a === 2 ? '#d97706' : '#dc2626');
  const fuRow = d.C ? `<tr class="fu"><td><span class="dot" style="background:${d.fu && !d.fu.skipped ? (d.fuPts >= 75 ? '#16a34a' : '#d97706') : '#dc2626'}"></span>Follow-up with ${esc(d.C.first)}</td><td class="n">${d.fu && !d.fu.skipped ? 'Met' : 'Skipped'}</td><td class="n">${d.fuPts}</td></tr>` : '';
  $('#results').innerHTML = `
    <div class="card debrief">
      <span class="pill ok">END OF DAY DEBRIEF</span>
      <h1>Cash is ready for review.</h1>
      <div class="senior-note big"><div class="avatar">${esc(d.S.name[0])}</div><div><b>${esc(d.S.name)}, your senior</b><p id="db-note"></p></div></div>
      <div class="score-ring"><div class="big">${d.score}%</div><div class="grade">${d.grade}<br><small style="color:#6b737c;font-weight:500">Full credit on the first try, partial credit on retries${d.C ? ', plus the follow-up with the controller' : ''}.</small></div></div>
      <div class="kpis">
        <div><small>Right first try</small><b>${d.first} / ${N}</b></div>
        <div><small>Total attempts</small><b>${d.total}</b></div>
        <div><small>Hours used</small><b>${state.hours.toFixed(1)} / ${L.hoursBudget.toFixed(1)}</b></div>
      </div>
      ${d.missed.length ? `<h3>Worth another look</h3><ul class="lessons">${d.missed.map(([t, i]) => `<li><b>${esc(t.stepName)}.</b> ${esc(L.lessons[i])}</li>`).join('')}</ul>` : ''}
      <h3>Task breakdown</h3>
      <table class="breakdown"><thead><tr><th>Task</th><th style="text-align:center">Attempts</th><th style="text-align:center">Points</th></tr></thead><tbody>
        ${L.tasks.map((t, i) => `<tr><td><span class="dot" style="background:${color(state.attempts[i])}"></span>${i + 1}. ${esc(t.station)}</td><td class="n">${state.attempts[i]}</td><td class="n">${d.pts[i]}</td></tr>`).join('')}
        ${fuRow}
      </tbody></table>
      <h3>What you practiced today</h3>
      <ul class="lessons">${L.lessons.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <div class="debrief-actions">
        <button class="primary" id="btn-pdf">Download your takeaway (PDF)</button>
        ${L.overview ? '<button class="ghost" id="btn-overview">Review the day overview</button>' : ''}
        <button class="ghost" id="btn-replay">Play the day again</button>
        <button class="ghost" id="btn-exit">Exit</button>
      </div>
      <p class="pdf-note" id="pdf-note"></p>
    </div>`;
  $('#db-note').textContent = [d.open, d.fuText].filter(Boolean).join(' ');
  $('#results').hidden = false;
  window.SCORM && window.SCORM.complete(d.score);       // report completion and score to the LMS, when there is one
  $('#btn-replay').addEventListener('click', () => reset());
  if ($('#btn-overview')) $('#btn-overview').addEventListener('click', () => {
    $('#results').hidden = true;
    showOverview({ L, state, box: $('#overview'), onDone: () => { $('#results').hidden = false; }, doneLabel: 'Back to your debrief' });
  });
  $('#btn-pdf').addEventListener('click', () => downloadTakeaway(d));
  $('#btn-exit').addEventListener('click', () => exitGame(d));
}

// Exit at the end of the day. In an LMS: save completion and score, end the session and close the course window
// (if the LMS doesn't let the window close, the done screen below stays). Anywhere else: a done screen with a way back to the start.
function exitGame(d) {
  const inLms = !!(window.SCORM && window.SCORM.active);
  if (inLms) { window.SCORM.complete(d.score); window.SCORM.exit(); }
  $('#results').innerHTML = `
    <div class="card small done-card">
      <span class="pill ok">DAY COMPLETE</span>
      <h1>You're done for today.</h1>
      <p class="lead">Final score: <b>${d.score}%</b>. ${inLms ? 'Your result has been saved. You can close this window.' : 'Nice work. Come back any time to play the day again.'}</p>
      ${inLms ? '' : '<div class="debrief-actions"><button class="primary" id="btn-start-over">Back to the start</button></div>'}
    </div>`;
  if (!inLms) $('#btn-start-over').addEventListener('click', () => reset(true));
}

async function downloadTakeaway(d) {
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const bytes = takeawayPdf({
    title: `${L.day[0] + L.day.slice(1).toLowerCase()} · ${L.title.split('·').pop().trim()}`,
    subtitle: L.subtitle,
    score: d.score, status: 'Completed', grade: d.grade, date,
    first: `${d.first} / ${N}`, attempts: d.total, hours: `${state.hours.toFixed(1)} / ${L.hoursBudget.toFixed(1)}`,
    seniorName: d.S.name, seniorNote: [d.open, d.fuText].filter(Boolean).join(' '),
    followUp: d.fuLine || 'Not part of this level.',
    revisit: d.missed.map(([t, i]) => `${t.stepName}: ${L.lessons[i]}`),
    lessons: L.lessons,
    tasks: [...L.tasks.map((t, i) => [`${i + 1}. ${t.station}`, `${state.attempts[i]} attempt${state.attempts[i] === 1 ? '' : 's'}`, `${d.pts[i]} pts`]),
      ...(d.C ? [[`Follow-up with ${d.C.first}`, d.fu && !d.fu.skipped ? 'Met' : 'Skipped', `${d.fuPts} pts`]] : [])],
  });
  const filename = `Audit-Game-${L.id}-takeaway.pdf`;
  const note = $('#pdf-note');
  // In a Claude artifact, files go through the downloads capability; elsewhere a normal browser download works.
  let downloads = null;
  try { downloads = window.claude && window.claude.use ? await Promise.race([window.claude.use('downloads'), new Promise((r) => setTimeout(() => r(null), 3000))]) : null; } catch {}
  if (downloads) {
    try { await downloads.save({ filename, data: new Blob([bytes], { type: 'application/pdf' }) }); note.textContent = 'Saved.'; }
    catch (e) { note.textContent = e && e.code === 'declined' ? '' : 'The download didn’t go through. Try again.'; }
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function reset(toIntro = false) {
  Object.assign(state, { station: 0, task: 0, attempts: Array(N).fill(0), tried: Array(N).fill(null).map(() => new Set()), order: dealChoiceOrder(), solved: false, hours: 0, phase: 'intro', followUp: null, inOffice: false });
  $('#results').hidden = true;
  $('#overview').hidden = true;
  $('#prompt').hidden = true; $('#banner').hidden = true;
  placeAt(0); auditor.rotation.y = 0.35; play('idle');
  updateHud();
  if (toIntro) {                         // back to the title screen (Exit on the website)
    $('#hud').hidden = true; $('#steps').hidden = true;
    camGoal.mode = 'overview';
    try { setIntroButtons(); } catch {}
    $('#intro').hidden = false;
    return;
  }
  start();
}

// Shuffle answer order each play. The correct answer's slot is dealt from a balanced deck
// (A, B and C equally often, never the same letter more than twice in a row), so position gives nothing away.
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function dealChoiceOrder() {
  let slots;
  do {
    slots = shuffle(L.tasks.map((_, i) => i % 3));
  } while (slots.some((v, i) => i >= 2 && v === slots[i - 1] && v === slots[i - 2]));
  return L.tasks.map((t, ti) => {
    const right = t.choices.findIndex((c) => c[1]);
    const wrong = shuffle(t.choices.map((_, i) => i).filter((i) => i !== right));
    wrong.splice(Math.min(slots[ti], wrong.length), 0, right);
    return wrong;
  });
}
state.order = dealChoiceOrder();

function start() {
  saveLook();
  $('#intro').hidden = true;
  $('#picker').hidden = true;
  $('#hud').hidden = false;
  updateHud();
  chooseNext();
}

// ---------- loop ----------
const clock = new THREE.Clock();
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;

  if (walk) {
    walk.t = Math.min(1, walk.t + dt / walk.dur);
    const e = walk.t < 0.5 ? 2 * walk.t * walk.t : 1 - Math.pow(-2 * walk.t + 2, 2) / 2;
    const p = walk.curve.getPointAt(e);
    const tan = walk.curve.getTangentAt(e);
    auditor.position.copy(p);
    if (!anims.walk) auditor.position.y += Math.abs(Math.sin(rig ? rig.phase : time * 11)) * 0.05;   // step bob
    const yaw = Math.atan2(tan.x, tan.z);                            // model faces +Z after export
    auditor.rotation.y += (((yaw - auditor.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 8);
    auditor.rotation.z = anims.walk ? 0 : Math.sin(rig ? rig.phase : time * 11) * 0.03;
    if (walk.t >= 1) {
      auditor.rotation.z = 0;
      play('idle');
      if (walk.target !== null) {
        auditor.position.copy(standPos(walk.target));
        state.station = walk.target;
        auditor.userData.turnTo = 0.35;        // turn to face the player so reactions read
      } else auditor.position.copy(walk.curve.getPointAt(1));
      footsteps(false);
      const done = walk.onArrive; walk = null; done();
    }
  }

  {
    const target = state.phase === 'choose' ? state.station + 1 : state.station;
    ring.visible = state.phase === 'task' || state.phase === 'choose';
    beacon.visible = state.phase === 'choose';
    ring.position.copy(stationPos(target)); ring.position.y += 0.02;
    beacon.position.copy(stationPos(target)); beacon.position.y += 2.4 + Math.sin(time * 4) * 0.18;
    beacon.rotation.y = time * 2;
    const s = 1 + Math.sin(time * 3) * 0.05; ring.scale.set(s, s, 1);
    ring.material.opacity = 0.6 + Math.sin(time * 3) * 0.3;
  }

  // camera easing
  const k = 1 - Math.pow(0.02, dt);
  if (window.__camPeek) {                                    // test hook: hold the camera on a given spot
    camera.position.fromArray(window.__camPeek[0]); camera.lookAt(new THREE.Vector3().fromArray(window.__camPeek[1]));
  } else if (camGoal.mode === 'fixed') {           // the controller's office: frame the auditor and Dana, left of the panel
    camGoal.pos.copy(officeCamera.pos); camGoal.look.copy(officeCamera.look);
    camera.position.lerp(camGoal.pos, k);
    camLook.lerp(camGoal.look, k);
    camera.lookAt(camLook);
  } else if (camGoal.mode === 'follow') {
    followGoal();
    camera.position.lerp(camGoal.pos, k);
    camLook.lerp(camGoal.look, k);
    camera.lookAt(camLook);
  } else {
    camera.position.lerp(overviewPos, k);
    camera.quaternion.slerp(overviewQuat, k);
    camLook.copy(camera.position).add(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(30));
  }

  if (!walk && auditor.userData.turnTo !== undefined) {
    const diff = ((auditor.userData.turnTo - auditor.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    auditor.rotation.y += diff * Math.min(1, dt * 5);
    if (Math.abs(diff) < 0.01) auditor.userData.turnTo = undefined;
  }
  if (mixer) mixer.update(dt);
  if (rig) updateRig(dt, time);
  for (const st of staff) st.update(dt, time);
  if (office) office.update(dt, time, auditor.position);
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // match the Blender render framing horizontally; keep at least ~32° vertical so phones still see the board
  const hfov = camera.userData.hfov || 0.8;
  camera.fov = THREE.MathUtils.radToDeg(Math.max(2 * Math.atan(Math.tan(hfov / 2) / camera.aspect), 0.55));
  if (state.phase === 'office') camera.fov = OFFICE_FOV;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

$('#btn-start').addEventListener('click', start);
soundButton($('#btn-sound-hud'));
$('#btn-go').addEventListener('click', goNext);
$('#banner').addEventListener('click', closeBanner);
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPt = new THREE.Vector3();
function nearNext(ev) {
  if (state.phase !== 'choose') return false;
  ndc.set((ev.clientX / window.innerWidth) * 2 - 1, -(ev.clientY / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -layout.padTop);
  if (!ray.ray.intersectPlane(ground, groundPt)) return false;
  return groundPt.distanceTo(stationPos(state.station + 1)) < 1.4;
}
canvas.addEventListener('click', (ev) => { if (nearNext(ev)) goNext(); });
canvas.addEventListener('pointermove', (ev) => { canvas.style.cursor = nearNext(ev) ? 'pointer' : 'default'; });
load().then(() => {
  if (SPEED > 1) window.__game = { THREE, scene, camera, state, auditor, debriefData, takeawayPdf, showDayOverview, showResults, get dana() { return office && office.dana; } };   // test hook (?fast only)
  camLook.set(0, 0, 0);
  $('#loading').hidden = true;
  $('#intro').hidden = false;
  buildPicker(makePortraits());
  try { setIntroButtons(); } catch {}
  $('#btn-pick').addEventListener('click', showPicker);
  $('#btn-change').addEventListener('click', showPicker);
  $('#btn-quick').addEventListener('click', start);
  $('#btn-pick-back').addEventListener('click', () => { $('#picker').hidden = true; $('#intro').hidden = false; state.phase = 'intro'; camGoal.mode = 'overview'; });
  // index.html#overview opens the day overview straight away (sample results), for reviewing it without playing the day
  if (location.hash === '#overview' && L.overview) {
    $('#intro').hidden = true; $('#hud').hidden = false;
    state.attempts = Array(N).fill(1); state.task = N; state.station = N + 1; placeAt(N + 1);
    if (L.controller) state.followUp = { score: 100, found: true, feedback: '' };
    updateHud(); showDayOverview();
  }
  tick();
}).catch((err) => {
  console.error(err);
  $('#loading').innerHTML = '<div class="card small"><p>Couldn\'t load the 3D office. If you opened this file directly, run it from a local web server or the hosted link instead.</p></div>';
});
