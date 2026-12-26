import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { drawCityTrainAtlas } from '../../../game/src/render/cityBranding.ts';
import { drawNanjingLogo } from '../../../game/src/render/nanjingBranding.ts';
import { drawChongqingTrainBadge } from '../../../game/src/render/chongqingBranding.ts';

const CAR_GAP = 0.55;
const CABIN_FLOOR_Y = 0.62;
const CAB_ACCENT_WHITE_MIX = 0.514;
const RAIL_GAUGE = 1.435;

/** Harmonise Type B's lower cab accent strip with any line colour in sRGB space. */
function deriveCabAccent(hex) {
  const c = new THREE.Color(hex);
  const rgb = { r: 0, g: 0, b: 0 };
  c.getRGB(rgb, THREE.SRGBColorSpace);
  return new THREE.Color().setRGB(
    rgb.r + (1 - rgb.r) * CAB_ACCENT_WHITE_MIX,
    rgb.g + (1 - rgb.g) * CAB_ACCENT_WHITE_MIX,
    rgb.b + (1 - rgb.b) * CAB_ACCENT_WHITE_MIX,
    THREE.SRGBColorSpace,
  );
}

/** Build track rails, sleepers, and platform edge guide in glTF Y-up space. */
function createTrackAndPlatformGuides() {
  const group = new THREE.Group();
  group.name = 'StudioTrackPlatformGuides';

  const trackLen = 84;
  // Subtle studio ground plane below rails (wheel flange bottoms sit near Y = -0.70)
  const ballast = new THREE.Mesh(
    new THREE.PlaneGeometry(trackLen, 12),
    new THREE.MeshStandardMaterial({ color: 0xc2cbc8, roughness: 0.92, metalness: 0.0 }),
  );
  ballast.rotation.x = -Math.PI / 2;
  ballast.position.y = -0.72;
  group.add(ballast);

  // Two 1435mm gauge rails at wheel-bottom contact height
  const railMat = new THREE.MeshStandardMaterial({ color: 0x5c676e, roughness: 0.35, metalness: 0.85 });
  const railGeo = new THREE.BoxGeometry(trackLen, 0.14, 0.068);
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(0, -0.63, s * (RAIL_GAUGE / 2));
    group.add(rail);
  }

  // Concrete sleepers every 0.65m
  const sleeperMat = new THREE.MeshStandardMaterial({ color: 0x8e9896, roughness: 0.9, metalness: 0.0 });
  const sleeperGeo = new THREE.BoxGeometry(0.24, 0.12, 2.3);
  const sleeperCount = Math.floor(trackLen / 0.7);
  const sleepers = new THREE.InstancedMesh(sleeperGeo, sleeperMat, sleeperCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < sleeperCount; i++) {
    dummy.position.set(-trackLen / 2 + 0.35 + i * 0.7, -0.70, 0);
    dummy.updateMatrix();
    sleepers.setMatrixAt(i, dummy.matrix);
  }
  group.add(sleepers);

  // Platform deck along glTF -Z (which corresponds to Blender +Y platform door bank!)
  const platGroup = new THREE.Group();
  platGroup.name = 'PlatformEdgeGuide';
  const deckMat = new THREE.MeshStandardMaterial({ color: 0xd9dfd9, roughness: 0.85, metalness: 0.0 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xe6b800, roughness: 0.65, metalness: 0.0 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(trackLen, 1.34, 3.2), deckMat);
  deck.position.set(0, CABIN_FLOOR_Y - 0.67, -(1.6 + 0.06));
  platGroup.add(deck);
  const tactile = new THREE.Mesh(new THREE.BoxGeometry(trackLen, 0.012, 0.30), yellowMat);
  tactile.position.set(0, CABIN_FLOOR_Y + 0.006, -0.45);
  platGroup.add(tactile);
  group.add(platGroup);

  group.userData.platformGroup = platGroup;
  return group;
}

export class TrainViewport {
  constructor(container, { onCameraChange } = {}) {
    this.container = container;
    this.onCameraChange = onCameraChange || null;
    this.loader = new GLTFLoader();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd5e0dd);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.03, 300);
    this.camera.position.set(16, 4.2, -9.5);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxDistance = 140;
    this.controls.minDistance = 0.25;
    this.controls.target.set(2, 1.65, 0);
    this.controls.update();

    this._suppressSync = false;
    this.controls.addEventListener('change', () => {
      if (!this._suppressSync && this.onCameraChange) {
        this.onCameraChange(this.camera.position, this.controls.target);
      }
    });

    // The metal seat pans, handrails and control bezels need broad reflected
    // light sources. Keep one prefiltered room per viewport across model swaps.
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(room, 0.025);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.78;
    room.dispose();
    pmrem.dispose();
    const hemi = new THREE.HemisphereLight(0xf6fbff, 0x7c8a86, 0.48);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff9f0, 1.25);
    key.position.set(18, 26, -16);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xd9ecff, 0.85);
    fill.position.set(-16, 12, 18);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 0.55);
    rim.position.set(0, 10, 22);
    this.scene.add(rim);

    // Subtle interior point light helper for inspecting driver cab / passenger saloon
    this.cabLight = new THREE.PointLight(0xfffdf5, 0.7, 12);
    this.cabLight.position.set(10, 2.5, 0);
    this.scene.add(this.cabLight);

    this.guides = createTrackAndPlatformGuides();
    this.scene.add(this.guides);

    this.modelRoot = new THREE.Group();
    this.modelRoot.name = 'LoadedTrainRoot';
    this.scene.add(this.modelRoot);

    this.mixers = [];
    this.doorActions = []; // { mixer, plusAction, minusAction }
    this.currentBounds = new THREE.Box3(new THREE.Vector3(-11, -0.7, -1.5), new THREE.Vector3(13, 3.3, 1.5));
    this.currentStock = null;
    this.currentMeta = { triangles: 0, meshes: 0, doors: 0, clips: [] };
    this.camFlight = null;
    this._moveForward = new THREE.Vector3();
    this._moveRight = new THREE.Vector3();
    this._moveDelta = new THREE.Vector3();
    this._cityTextures = this._createCityMarkTextures();
    this._cityKey = '';

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1.05 ? Math.min(54, Math.round(40 / Math.max(0.74, aspect))) : 40;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  setDarkTheme(isDark) {
    this.scene.background = new THREE.Color(isDark ? 0x182026 : 0xd5e0dd);
  }

  setGuidesVisible(visible, stockWidth = 3.0) {
    this.guides.visible = visible;
    const pg = this.guides.userData.platformGroup;
    if (pg) {
      // Position platform edge just outside half-width on glTF -Z (+Y Blender bank)
      pg.position.z = -(stockWidth * 0.5 + 0.07);
    }
  }

  _createCityMarkTextures() {
    const makeTex = (w, h) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const tex = new THREE.CanvasTexture(canvas);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      return { canvas, ctx: canvas.getContext('2d'), tex };
    };
    return {
      trainMark: makeTex(384, 150),
      nanjingTrainMark: makeTex(256, 256),
      chongqingTrainMark: makeTex(256, 256),
    };
  }

  clearModel() {
    for (const m of this.mixers) m.stopAllAction();
    this.mixers = [];
    this.doorActions = [];
    const retained = new Set([
      this._cityTextures.trainMark.tex,
      this._cityTextures.nanjingTrainMark.tex,
      this._cityTextures.chongqingTrainMark.tex,
    ]);
    this.modelRoot.traverse(obj => {
      if (obj.isMesh) {
        obj.geometry?.dispose?.();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          for (const texture of new Set(Object.values(mat).filter(v => v?.isTexture))) {
            if (!retained.has(texture)) texture.dispose();
          }
          mat.dispose?.();
        }
      }
    });
    this.modelRoot.clear();
  }

  loadGlb(url) {
    return new Promise((resolve, reject) => {
      this.loader.load(url, gltf => resolve(gltf), undefined, err => reject(err));
    });
  }

  /**
   * Load either a single part GLB or assemble a full 3-car consist from modular parts.
   * items = [{ url, x, rotY }]
   */
  async loadAssembly(items, { stockSpec, liveryHex, city = 'guangzhou', lineId = '1', wireframe, cutaway, doorPhase, doorBank } = {}) {
    this.clearModel();
    this.currentStock = stockSpec || null;

    const loaded = await Promise.all(items.map(async item => ({ item, gltf: await this.loadGlb(item.url) })));

    let triangles = 0;
    let meshes = 0;
    let doors = 0;
    const clipNames = new Set();

    for (const { item, gltf } of loaded) {
      const wrap = new THREE.Group();
      wrap.position.set(item.x || 0, item.y || 0, item.z || 0);
      wrap.rotation.y = item.rotY || 0;
      wrap.add(gltf.scene);
      this.modelRoot.add(wrap);

      gltf.scene.traverse(o => {
        if (/^Train[A-Z0-9]+Door\d+$/i.test(o.name)) doors++;
        if (o.isMesh) {
          if (o.material.map) o.material.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
          meshes++;
          const g = o.geometry;
          triangles += Math.round((g.index ? g.index.count : g.attributes.position.count) / 3);
        }
      });

      if (gltf.animations && gltf.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(gltf.scene);
        let plusAction = null;
        let minusAction = null;
        for (const clip of gltf.animations) {
          clipNames.add(clip.name);
          const action = mixer.clipAction(clip);
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          action.enabled = true;
          action.play();
          action.paused = true;
          if (clip.name === 'OpenPlus') plusAction = action;
          else if (clip.name === 'OpenMinus') minusAction = action;
        }
        this.mixers.push(mixer);
        this.doorActions.push({ mixer, plusAction, minusAction });
      }
    }

    this.modelRoot.updateMatrixWorld(true);
    this.currentBounds = new THREE.Box3().setFromObject(this.modelRoot);
    this.currentMeta = { triangles, meshes, doors, clips: [...clipNames].sort() };

    if (liveryHex) this.applyLivery(liveryHex);
    this.applyCityStyle(city, lineId, liveryHex || '#edcf3b');
    this.setWireframe(Boolean(wireframe));
    this.setCutaway(Boolean(cutaway));
    this.setDoorPose(doorPhase || 0, doorBank || 'plus');

    // Place interior helper light near front cab
    const center = this.currentBounds.getCenter(new THREE.Vector3());
    this.cabLight.position.set(this.currentBounds.max.x - 1.4, 2.35, center.z);

    return this.currentMeta;
  }

  applyCityStyle(city = 'guangzhou', lineId = '1', liveryHex = '#edcf3b') {
    const key = `${city}|${lineId}|${liveryHex}`;
    if (this._cityKey !== key) {
      this._cityKey = key;
      const tm = this._cityTextures.trainMark;
      tm.ctx.clearRect(0, 0, tm.canvas.width, tm.canvas.height);
      drawCityTrainAtlas(tm.ctx, tm.canvas.width, tm.canvas.height, city);
      tm.tex.needsUpdate = true;

      const nm = this._cityTextures.nanjingTrainMark;
      nm.ctx.clearRect(0, 0, nm.canvas.width, nm.canvas.height);
      if (city === 'nanjing') drawNanjingLogo(nm.ctx, nm.canvas.width / 2, nm.canvas.height / 2, nm.canvas.height - 12);
      nm.tex.needsUpdate = true;

      const cm = this._cityTextures.chongqingTrainMark;
      cm.ctx.clearRect(0, 0, cm.canvas.width, cm.canvas.height);
      if (city === 'chongqing') drawChongqingTrainBadge(cm.ctx, lineId, liveryHex, cm.canvas.width, cm.canvas.height);
      cm.tex.needsUpdate = true;
    }

    this.modelRoot.traverse(o => {
      if (!o.isMesh) return;
      const n = (o.name || '').toLowerCase();
      if (n.includes('beijing-cab-mark')) o.visible = city === 'beijing';
      else if (n.includes('chengdu-cab-mark')) o.visible = city === 'chengdu';
      else if (n.includes('chongqing-cab-mark')) o.visible = city === 'chongqing';
      else if (n.includes('nanjing-side-mark')) o.visible = city === 'nanjing';
      else if (n.endsWith('-cab-mark') || n.includes('-cab-mark.')) {
        o.visible = city !== 'beijing' && city !== 'chengdu' && city !== 'chongqing' && city !== 'nanjing';
      }

      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.name === 'trainMark' && m.map !== this._cityTextures.trainMark.tex) {
          m.map = this._cityTextures.trainMark.tex;
          m.transparent = true;
          m.needsUpdate = true;
        } else if (m.name === 'nanjingTrainMark' && m.map !== this._cityTextures.nanjingTrainMark.tex) {
          m.map = this._cityTextures.nanjingTrainMark.tex;
          m.transparent = true;
          m.needsUpdate = true;
        } else if (m.name === 'chongqingTrainMark' && m.map !== this._cityTextures.chongqingTrainMark.tex) {
          m.map = this._cityTextures.chongqingTrainMark.tex;
          m.transparent = true;
          m.needsUpdate = true;
        }
      }
    });
  }

  applyLivery(hex) {
    const mainColor = new THREE.Color(hex);
    const accentColor = deriveCabAccent(hex);
    this.modelRoot.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.name === 'lineLivery') {
          m.color.copy(mainColor);
          m.needsUpdate = true;
        } else if (m.name === 'bCabAccent') {
          m.color.copy(accentColor);
          m.needsUpdate = true;
        }
      }
    });
  }

  setWireframe(enabled) {
    this.modelRoot.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m) m.wireframe = enabled;
      }
    });
  }

  setCutaway(enabled) {
    this.modelRoot.traverse(o => {
      if (!o.isMesh) return;
      const n = o.name.toLowerCase();
      if (
        n.includes('roof') ||
        n.includes('ceiling') ||
        n.includes('pantograph') ||
        n.includes('ac') ||
        n.includes('cabin-light') ||
        n.includes('cabin-ring-light') ||
        n.includes('driver-cab-light')
      ) {
        o.visible = !enabled;
      }
    });
  }

  setDoorPose(phase, bank = 'plus') {
    const p = Math.max(0, Math.min(1, phase));
    for (const rec of this.doorActions) {
      const plusT = (bank === 'plus' || bank === 'both') ? p : 0;
      const minusT = (bank === 'minus' || bank === 'both') ? p : 0;
      if (rec.plusAction) {
        rec.plusAction.time = plusT * rec.plusAction.getClip().duration;
        rec.plusAction.weight = 1;
      }
      if (rec.minusAction) {
        rec.minusAction.time = minusT * rec.minusAction.getClip().duration;
        rec.minusAction.weight = 1;
      }
      rec.mixer.update(0);
    }
  }

  /** Compute camera eye & target in glTF Y-up space for each Class 700/0 inspection preset. */
  getCameraPreset(presetName, kind = 'cab', lamp = 'head') {
    const b = this.currentBounds;
    const c = b.getCenter(new THREE.Vector3());
    const s = b.getSize(new THREE.Vector3());
    const span = Math.max(s.x, s.y, s.z, 2.0);
    const noseSign = lamp === 'tail' ? -1 : 1;
    const noseX = noseSign > 0 ? b.max.x : b.min.x;

    // For shared small parts (pantograph, marks, roof-plain/well, gangway)
    if (kind === 'pantograph' || kind === 'mark' || kind === 'roof-plain' || kind === 'roof-well' || kind === 'gangway') {
      if (presetName === 'side') {
        return { eye: new THREE.Vector3(c.x, c.y + 0.15, -Math.max(span * 1.9, 3.0)), target: c.clone() };
      }
      return {
        eye: new THREE.Vector3(c.x + span * 1.05, c.y + span * 0.55, -span * 1.05),
        target: c.clone(),
      };
    }

    switch (presetName) {
      case 'cab-nose':
        return {
          eye: new THREE.Vector3(noseX + noseSign * 5.2, 2.35, -4.4),
          target: new THREE.Vector3(noseX - noseSign * 3.0, 1.55, 0),
        };
      case 'overview':
        return {
          eye: new THREE.Vector3(c.x + span * 0.55, Math.max(span * 0.28, 5.5), -span * 0.72),
          target: new THREE.Vector3(c.x, 1.4, 0),
        };
      case 'side':
        return {
          eye: new THREE.Vector3(c.x, 1.9, -Math.max(s.x * 0.92, 16.0)),
          target: new THREE.Vector3(c.x, 1.5, 0),
        };
      case 'driver-door':
        return {
          eye: new THREE.Vector3(noseX - noseSign * 1.3, 1.85, -3.6),
          target: new THREE.Vector3(noseX - noseSign * 1.55, 1.68, -1.1),
        };
      case 'driver-cab':
        // Inside driver cab looking forward over wrap-around console & windscreen (Class 700/0 POV)
        if (this.currentStock === 'D') {
          return {
            eye: new THREE.Vector3(noseX - noseSign * 3.55, 2.50, 0.0),
            target: new THREE.Vector3(noseX - noseSign * 2.10, 1.96, 0.0),
          };
        }
        return {
          eye: new THREE.Vector3(noseX - noseSign * 2.48, 2.02, 0.0),
          target: new THREE.Vector3(noseX - noseSign * 1.15, 1.44, 0.0),
        };
      case 'doorway': {
        const dx = kind === 'cab' ? noseX - noseSign * 5.2 : 0;
        return {
          eye: new THREE.Vector3(dx, 1.68, -3.55),
          target: new THREE.Vector3(dx, 1.62, -1.2),
        };
      }
      case 'interior':
        // Inside passenger saloon looking along the aisle
        return {
          eye: new THREE.Vector3(c.x - 4.2, 1.95, 0.0),
          target: new THREE.Vector3(c.x + 4.5, 1.55, 0.0),
        };
      case 'bogie': {
        const bx = kind === 'cab' ? noseX - noseSign * 4.5 : -4.2;
        return {
          eye: new THREE.Vector3(bx + 2.4, 0.35, -3.2),
          target: new THREE.Vector3(bx, -0.05, -0.2),
        };
      }
      case 'pantograph': {
        const px = kind === 'cab' ? noseX - noseSign * (s.x * 0.65) : c.x;
        return {
          eye: new THREE.Vector3(px + 3.2, 4.4, -3.4),
          target: new THREE.Vector3(px, 3.15, 0),
        };
      }
      case 'gangway':
        return {
          eye: new THREE.Vector3(b.min.x + 2.0, 2.0, -3.8),
          target: new THREE.Vector3(b.min.x + 0.1, 1.6, 0),
        };
      case 'coupler':
        return {
          eye: new THREE.Vector3(noseX + noseSign * 2.4, 0.65, -2.1),
          target: new THREE.Vector3(noseX - noseSign * 0.25, 0.25, 0),
        };
      default:
        return {
          eye: new THREE.Vector3(c.x + span * 0.7, 3.6, -span * 0.6),
          target: c.clone(),
        };
    }
  }

  flyToPreset(presetName, kind, lamp, immediate = false) {
    const { eye, target } = this.getCameraPreset(presetName, kind, lamp);
    if (immediate) {
      this.camFlight = null;
      this._suppressSync = true;
      this.camera.position.copy(eye);
      this.controls.target.copy(target);
      this.controls.update();
      this._suppressSync = false;
      if (this.onCameraChange) this.onCameraChange(this.camera.position, this.controls.target);
      return;
    }
    this.camFlight = {
      startEye: this.camera.position.clone(),
      endEye: eye,
      startTarget: this.controls.target.clone(),
      endTarget: target,
      t: 0,
      duration: 0.42,
    };
  }

  copyCameraFrom(pos, target) {
    this._suppressSync = true;
    this.camFlight = null;
    this.camera.position.copy(pos);
    this.controls.target.copy(target);
    this.controls.update();
    this._suppressSync = false;
  }

  snapshotDataUrl() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  moveByInput(forward, right, up, dt, boost = false) {
    if (!forward && !right && !up) return false;
    this.camFlight = null;

    this.camera.getWorldDirection(this._moveForward);
    this._moveForward.y = 0;
    if (this._moveForward.lengthSq() < 1e-6) this._moveForward.set(0, 0, -1);
    else this._moveForward.normalize();

    this._moveRight.crossVectors(this._moveForward, this.camera.up).normalize();

    const dist = this.camera.position.distanceTo(this.controls.target);
    const baseSpeed = Math.min(18, Math.max(2.5, dist * 0.55));
    const speed = baseSpeed * (boost ? 2.5 : 1);

    this._moveDelta.set(0, 0, 0);
    if (forward) this._moveDelta.addScaledVector(this._moveForward, forward);
    if (right) this._moveDelta.addScaledVector(this._moveRight, right);
    if (up) this._moveDelta.y += up;
    if (this._moveDelta.lengthSq() > 1) this._moveDelta.normalize();
    this._moveDelta.multiplyScalar(speed * dt);

    this.camera.position.add(this._moveDelta);
    this.controls.target.add(this._moveDelta);
    if (this.onCameraChange) this.onCameraChange(this.camera.position, this.controls.target);
    return true;
  }

  tick(dt) {
    if (this.camFlight) {
      this.camFlight.t = Math.min(1, this.camFlight.t + dt / this.camFlight.duration);
      const u = 1 - Math.pow(1 - this.camFlight.t, 3);
      this.camera.position.lerpVectors(this.camFlight.startEye, this.camFlight.endEye, u);
      this.controls.target.lerpVectors(this.camFlight.startTarget, this.camFlight.endTarget, u);
      if (this.camFlight.t >= 1) this.camFlight = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

export function buildThreeCarAssemblyItems(stock, power, baseUrlForFile, stockSpec) {
  const s = stock.toLowerCase();
  const L = stockSpec.length;
  const halfLen = (L - CAR_GAP) / 2;
  const mountOffset = halfLen - 2.0;
  // 3-car consist: car 0 (trail at -L), car 1 (mid at 0), car 2 (lead at +L)
  // Roof well gap in cab-lead is at -mountOffset, cab-trail at +mountOffset, mid at -mountOffset.
  const roofFile = power === 'catenary' ? `train-${s}-roof-well.glb` : `train-${s}-roof-plain.glb`;
  const plainFile = `train-${s}-roof-plain.glb`;
  const items = [
    { url: baseUrlForFile(`train-${s}-cab-trail.glb`), x: -L, rotY: 0 },
    { url: baseUrlForFile(`train-${s}-mid.glb`), x: 0, rotY: 0 },
    { url: baseUrlForFile(`train-${s}-cab-lead.glb`), x: L, rotY: 0 },
    { url: baseUrlForFile(`train-${s}-gangway.glb`), x: -L / 2, rotY: 0 },
    { url: baseUrlForFile(`train-${s}-gangway.glb`), x: L / 2, rotY: 0 },
    // Car 0 (trail): well at -L + mountOffset
    { url: baseUrlForFile(roofFile), x: -L + mountOffset, rotY: 0 },
    // Car 1 (mid): plain roof in 3-car consist (pantographs sit on cab cars)
    { url: baseUrlForFile(plainFile), x: -mountOffset, rotY: 0 },
    // Car 2 (lead): well at +L - mountOffset
    { url: baseUrlForFile(roofFile), x: L - mountOffset, rotY: 0 },
  ];
  if (power === 'catenary') {
    items.push(
      { url: baseUrlForFile('pantograph.glb'), x: -L + mountOffset, rotY: 0 },
      { url: baseUrlForFile('pantograph.glb'), x: L - mountOffset, rotY: Math.PI },
    );
  }
  return items;
}
