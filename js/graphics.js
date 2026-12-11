// Audit Board Game — rendering quality: lighting, shadows, tone mapping, backdrop.
// Kept apart from game3d.js so the look can be tuned without touching game logic.
//   ?gfx=low   uses a smaller shadow map (for slow laptops)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const param = new URLSearchParams(location.search).get('gfx');

export function setupGraphics(renderer, scene) {
  const low = param === 'low';
  const caps = renderer.capabilities;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps the board's authored colors, rolls off bright highlights
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // ---- backdrop: soft studio gradient instead of a flat color, plus haze so far-off buildings recede
  const bg = document.createElement('canvas'); bg.width = 2; bg.height = 512;
  const g = bg.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#c9d7de'); grad.addColorStop(0.55, '#e6ebe9'); grad.addColorStop(1, '#d8d2c8');
  g.fillStyle = grad; g.fillRect(0, 0, 2, 512);
  const bgTex = new THREE.CanvasTexture(bg); bgTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = bgTex;
  scene.fog = new THREE.Fog('#dfe5e6', 48, 95);

  // ---- image-based light (reflections, soft fill)
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;
  pmrem.dispose();

  // ---- key light: warm "afternoon window" sun, lower so furniture casts readable shadows
  const sun = new THREE.DirectionalLight('#fff0dc', 5.5);
  sun.position.set(-12, 20, 14);
  sun.castShadow = true;
  const size = low ? 2048 : Math.min(4096, caps.maxTextureSize);
  sun.shadow.mapSize.set(size, size);
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.025;
  scene.add(sun, sun.target);
  // cool fill from the opposite side so shadowed faces are not flat gray
  const fill = new THREE.DirectionalLight('#cfe0ff', 0.6);
  fill.position.set(14, 10, -8);
  scene.add(fill);
  scene.add(new THREE.HemisphereLight('#f4f7ff', '#a89880', 0.35));

  return {
    sun,
    // Called once the board is loaded: aim the sun's shadow box tightly at the board, sharpen textures.
    // box = the playable board in world space (the model also holds far-off buildings, which would blur the shadows)
    fitTo(object, box) {
      const center = box.getCenter(new THREE.Vector3());
      const radius = box.getSize(new THREE.Vector3()).length() / 2;
      const dir = sun.position.clone().sub(sun.target.position).normalize();
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(dir, radius * 2);
      const cam = sun.shadow.camera;
      Object.assign(cam, { left: -radius, right: radius, top: radius * 0.62, bottom: -radius * 0.62, near: radius * 0.5, far: radius * 3.5 });
      cam.updateProjectionMatrix();
      // a big invisible floor that only shows the board's shadow, so the board sits on something
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(radius * 8, radius * 8), new THREE.ShadowMaterial({ color: '#4a4036', opacity: 0.18 }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(center.x, box.min.y - 0.01, center.z);
      floor.receiveShadow = true;
      scene.add(floor);
      const aniso = caps.getMaxAnisotropy();
      object.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of [].concat(o.material)) {
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) if (m[k]) { m[k].anisotropy = aniso; m[k].needsUpdate = true; }
        }
      });
    },
  };
}
