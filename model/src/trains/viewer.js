import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { drawCityTrainAtlas } from '../../../game/src/render/cityBranding.ts';
import { bindTrainCityPaint } from '../../../game/src/render/trainCityLivery.ts';
import { drawNanjingLogo } from '../../../game/src/render/nanjingBranding.ts';
import { drawChongqingTrainBadge } from '../../../game/src/render/chongqingBranding.ts';
import {
  drawTrainGangwayScreen,
  drawTrainNetworkMap,
  drawTrainRouteScreen,
  drawTrainTvScreen,
  TRAIN_GANGWAY_SCREEN_H,
  TRAIN_GANGWAY_SCREEN_W,
  TRAIN_MAP_SCREEN_H,
  TRAIN_MAP_SCREEN_W,
  TRAIN_ROUTE_SCREEN_H,
  TRAIN_ROUTE_SCREEN_W,
  TRAIN_TV_SCREEN_H,
  TRAIN_TV_SCREEN_W,
} from '../../../game/src/render/trainScreenArt.ts';
import { cityLineMapSlug } from '../../../game/src/render/lineMapCity.ts';
import { createTrackAndPlatformGuides } from './track.js';
import { buildStudioPsd } from './psd.js';
import { evaluateDoorWarningLights } from './sound-events.js';
import { bindDriverCab, StudioDriver } from './driver.js';

const LINEMAP_URLS = import.meta.glob('../../../game/src/assets/linemaps/*.{jpg,png}', {
  eager: true,
  query: '?url',
  import: 'default',
});

function resolveCityLineMapUrl(city) {
  const slug = cityLineMapSlug(city);
  for (const [path, url] of Object.entries(LINEMAP_URLS)) {
    if ((path.split('/').pop() || '').replace(/\.(?:jpg|png)$/i, '') === slug) return url;
  }
  return null;
}

const CAR_GAP = 0.25;
const CAB_ACCENT_WHITE_MIX = 0.514;
const DISPLAY_MATERIALS = new Set(['cabinRouteArtwork', 'cabinTvArtwork', 'cabinGangwayArtwork', 'cabinNetworkMap', 'driverCabDisplay']);
const WARN_AMBER_OFF = new THREE.Color(0x5c4310);
const WARN_AMBER_ON = new THREE.Color(0xffcb2b);
const WARN_AMBER_EMISSIVE = new THREE.Color(0xffb000);
const WARN_RED_OFF = new THREE.Color(0x4f1110);
const WARN_RED_ON = new THREE.Color(0xff3b28);
const WARN_RED_EMISSIVE = new THREE.Color(0xff1e0e);
const WARN_EXT_OFF = new THREE.Color(0x4a1c14);
const WARN_BLACK = new THREE.Color(0x000000);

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

export class TrainViewport {
  constructor(container, { onCameraChange } = {}) {
    this.container = container;
    this.onCameraChange = onCameraChange || null;
    this.loader = new GLTFLoader();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd5e0dd);
    this.scene.fog = new THREE.Fog(0xd5e0dd, 210, 440);

    this.baseFov = 40;
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.03, 900);
    this.camera.position.set(16, 4.2, -9.5);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxDistance = 180;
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

    this.psdWrap = new THREE.Group();
    this.psdWrap.name = 'StudioPsdWrap';
    this.scene.add(this.psdWrap);
    this.studioPsd = null;
    this._psdConfig = null;
    this._lastDoorPhase = 0;
    this._lastDoorBank = 'plus';
    this._lastWarnMode = 'off';
    this._lastWarnTime = 0;
    this._wireframe = false;

    this.modelRoot = new THREE.Group();
    this.modelRoot.name = 'LoadedTrainRoot';
    this.scene.add(this.modelRoot);

    this.mixers = [];
    this.doorActions = []; // { mixer, plusAction, minusAction }
    this.doorWarningMats = { amber: [], red: [], extPlus: null, extMinus: null };
    this.currentBounds = new THREE.Box3(new THREE.Vector3(-11, -0.7, -1.5), new THREE.Vector3(13, 3.3, 1.5));
    this.currentStock = null;
    this.currentMeta = { triangles: 0, meshes: 0, doors: 0, clips: [] };
    this.camFlight = null;
    this._moveForward = new THREE.Vector3();
    this._moveRight = new THREE.Vector3();
    this._moveDelta = new THREE.Vector3();
    this._cityTextures = this._createCityMarkTextures();
    this._cityKey = '';
    this._lineMapImages = new Map();
    this._lineMapLoading = new Set();

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
  }

  _applyFov() {
    const aspect = this.camera.aspect || 1;
    const base = this.baseFov;
    this.camera.fov = aspect < 1.05
      ? Math.min(Math.max(54, base), Math.round(base / Math.max(0.74, aspect)))
      : base;
    this.camera.updateProjectionMatrix();
  }

  setFov(fov) {
    const clamped = Math.max(15, Math.min(90, Math.round(Number(fov) || 40)));
    this.baseFov = clamped;
    this._applyFov();
    return clamped;
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this._applyFov();
    this.renderer.setSize(w, h, false);
  }

  setDarkTheme(isDark) {
    const bg = isDark ? 0x182026 : 0xd5e0dd;
    this.scene.background = new THREE.Color(bg);
    if (this.scene.fog) this.scene.fog.color.setHex(bg);
  }

  setGuidesVisible(visible, stockWidth = 3.0) {
    this.guides.visible = visible;
    this.psdWrap.visible = visible;
    const pg = this.guides.userData.platformGroup;
    if (pg) {
      // Position platform edge just outside half-width on glTF -Z (+Y Blender bank)
      pg.position.z = -(stockWidth * 0.5 + 0.07);
    }
  }

  setPsdConfig(config) {
    this._psdConfig = config ? { ...config } : null;
    if (this.studioPsd) {
      this.psdWrap.remove(this.studioPsd.root);
      this.studioPsd.dispose();
      this.studioPsd = null;
    }
    if (!config || config.mode === 'none') return;
    const built = buildStudioPsd(config);
    if (!built) return;
    this.studioPsd = built;
    this.psdWrap.add(built.root);
    if (this._wireframe) {
      built.root.traverse(o => {
        if (!o.isMesh) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m && 'wireframe' in m) m.wireframe = true;
        }
      });
    }
    const plusOpen = (this._lastDoorBank === 'plus' || this._lastDoorBank === 'both') ? this._lastDoorPhase : 0;
    built.setPose(plusOpen);
    const plusWarn = (this._lastDoorBank === 'plus' || this._lastDoorBank === 'both') ? this._lastWarnMode : 'off';
    built.setWarning(plusWarn, this._lastWarnTime);
  }

  _createCityMarkTextures() {
    const makeTex = (w, h, flipY = true) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const tex = new THREE.CanvasTexture(canvas);
      tex.flipY = flipY;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      return { canvas, ctx: canvas.getContext('2d'), tex };
    };
    return {
      trainMark: makeTex(384, 150, true),
      nanjingTrainMark: makeTex(256, 256, true),
      chongqingTrainMark: makeTex(256, 256, true),
      // Blender cabin screens have upright v=1-top UVs which glTF exports with v_gltf=0 at top.
      cabinRouteArtwork: makeTex(TRAIN_ROUTE_SCREEN_W, TRAIN_ROUTE_SCREEN_H, false),
      cabinTvArtwork: makeTex(TRAIN_TV_SCREEN_W, TRAIN_TV_SCREEN_H, false),
      cabinGangwayArtwork: makeTex(TRAIN_GANGWAY_SCREEN_W, TRAIN_GANGWAY_SCREEN_H, false),
      cabinNetworkMap: makeTex(TRAIN_MAP_SCREEN_W, TRAIN_MAP_SCREEN_H, false),
    };
  }

  clearModel() {
    this.repaintCityPaint = null;
    this.driver?.pose(null);
    this.driver?.rig.root.removeFromParent();
    this.driverCab = null;
    for (const m of this.mixers) m.stopAllAction();
    this.mixers = [];
    this.doorActions = [];
    this.modelRoot.position.x = 0;
    const retained = new Set([
      this._cityTextures.trainMark.tex,
      this._cityTextures.nanjingTrainMark.tex,
      this._cityTextures.chongqingTrainMark.tex,
      this._cityTextures.cabinRouteArtwork.tex,
      this._cityTextures.cabinTvArtwork.tex,
      this._cityTextures.cabinGangwayArtwork.tex,
      this._cityTextures.cabinNetworkMap.tex,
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
    this.doorWarningMats = { amber: [], red: [], extPlus: null, extMinus: null };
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

      const doorLeafNodes = [];
      gltf.scene.traverse(o => {
        if (/^Train[A-Z0-9]+Door\d+$/i.test(o.name)) {
          doors++;
          doorLeafNodes.push(o);
        }
        if (o.isMesh) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          const isDoorIndicator = (o.name || '').toLowerCase().includes('metro-door-indicators')
            || (o.parent?.name || '').toLowerCase().includes('metro-door-indicators');
          if (isDoorIndicator) {
            const cloned = mats.map(m => {
              if (!m) return m;
              if (m.name === 'cabButtonAmber') {
                const c = m.clone();
                this.doorWarningMats.amber.push(c);
                return c;
              }
              if (m.name === 'cabEmergencyRed') {
                const c = m.clone();
                this.doorWarningMats.red.push(c);
                return c;
              }
              return m;
            });
            o.material = Array.isArray(o.material) ? cloned : cloned[0];
          }
          for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
            if (!mat) continue;
            if (mat.map) mat.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
            // Diffuse the studio softboxes on anti-glare display covers. The
            // surrounding stainless bezels still reflect the full environment.
            if (DISPLAY_MATERIALS.has(mat.name)) {
              mat.roughness = 0.62;
              mat.envMapIntensity = 0.2;
            }
          }
          meshes++;
          const g = o.geometry;
          triangles += Math.round((g.index ? g.index.count : g.attributes.position.count) / 3);
        }
      });

      if (doorLeafNodes.length > 0) {
        this._attachExteriorDoorLamps(wrap, doorLeafNodes);
      }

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
    if (stockSpec?.cls) this.repaintCityPaint = bindTrainCityPaint(this.modelRoot, stockSpec.cls);
    this.currentBounds = new THREE.Box3().setFromObject(this.modelRoot);
    this.driverCab = bindDriverCab(this.modelRoot, stockSpec?.width ?? 3);
    if (this.driverCab) {
      this.driver ??= new StudioDriver();
      this.modelRoot.add(this.driver.rig.root);
    }
    this.currentMeta = { triangles, meshes, doors, clips: [...clipNames].sort() };

    if (liveryHex) this.applyLivery(liveryHex);
    this.applyCityStyle(city, lineId, liveryHex || '#edcf3b');
    this.setWireframe(Boolean(wireframe));
    this.setCutaway(Boolean(cutaway));
    this.setDoorPose(doorPhase || 0, doorBank || 'plus');
    this.setDoorWarningState('off', 0, doorBank || 'plus');

    // Place interior helper light near front cab
    const center = this.currentBounds.getCenter(new THREE.Vector3());
    this.cabLight.position.set(this.currentBounds.max.x - 1.4, 2.35, center.z);

    return this.currentMeta;
  }

  applyCityStyle(city = 'guangzhou', lineId = '1', liveryHex = '#edcf3b') {
    this.repaintCityPaint?.(city, liveryHex);
    if (this.driverCab) this.driver.dress(city).catch(err => console.error('Train driver', err));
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

      const screenOpts = { city, lineId, colour: liveryHex };
      const rt = this._cityTextures.cabinRouteArtwork;
      rt.ctx.clearRect(0, 0, rt.canvas.width, rt.canvas.height);
      drawTrainRouteScreen(rt.ctx, rt.canvas.width, rt.canvas.height, screenOpts);
      rt.tex.needsUpdate = true;

      const tv = this._cityTextures.cabinTvArtwork;
      tv.ctx.clearRect(0, 0, tv.canvas.width, tv.canvas.height);
      drawTrainTvScreen(tv.ctx, tv.canvas.width, tv.canvas.height, screenOpts);
      tv.tex.needsUpdate = true;

      const gw = this._cityTextures.cabinGangwayArtwork;
      gw.ctx.clearRect(0, 0, gw.canvas.width, gw.canvas.height);
      drawTrainGangwayScreen(gw.ctx, gw.canvas.width, gw.canvas.height, screenOpts);
      gw.tex.needsUpdate = true;

      const repaintMap = (img) => {
        const nm = this._cityTextures.cabinNetworkMap;
        nm.ctx.clearRect(0, 0, nm.canvas.width, nm.canvas.height);
        drawTrainNetworkMap(nm.ctx, nm.canvas.width, nm.canvas.height, { ...screenOpts, lineMapImage: img || null });
        nm.tex.needsUpdate = true;
      };
      const cachedMapImg = this._lineMapImages.get(city) || null;
      repaintMap(cachedMapImg);
      if (!cachedMapImg && !this._lineMapLoading.has(city)) {
        const mapUrl = resolveCityLineMapUrl(city);
        if (mapUrl) {
          this._lineMapLoading.add(city);
          const img = new Image();
          img.onload = () => {
            this._lineMapLoading.delete(city);
            this._lineMapImages.set(city, img);
            if (this._cityKey.startsWith(`${city}|`)) repaintMap(img);
          };
          img.onerror = () => { this._lineMapLoading.delete(city); };
          img.src = mapUrl;
        }
      }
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
        } else if (
          (m.name === 'cabinRouteArtwork' || m.name === 'cabinTvArtwork' || m.name === 'cabinGangwayArtwork' || m.name === 'cabinNetworkMap')
          && m.map !== this._cityTextures[m.name].tex
        ) {
          const tex = this._cityTextures[m.name].tex;
          m.map = tex;
          if (m.emissiveMap !== undefined) m.emissiveMap = tex;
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
    this._wireframe = Boolean(enabled);
    for (const target of [this.modelRoot, this.psdWrap]) {
      target.traverse(o => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m) m.wireframe = this._wireframe;
        }
      });
    }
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
        n.includes('metro-light-housings') ||
        n.includes('driver-cab-light')
      ) {
        o.visible = !enabled;
      }
    });
  }

  _attachExteriorDoorLamps(wrap, doorLeafNodes) {
    wrap.updateMatrixWorld(true);
    const invWrap = wrap.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    const leaves = [];
    for (const node of doorLeafNodes) {
      box.setFromObject(node);
      if (box.isEmpty()) continue;
      box.applyMatrix4(invWrap);
      const cx = (box.min.x + box.max.x) * 0.5;
      const cz = (box.min.z + box.max.z) * 0.5;
      const side = cz < 0 ? -1 : 1; // glTF -Z = Blender +Y (OpenPlus / platform side)
      const outerZ = side < 0 ? box.min.z : box.max.z;
      leaves.push({ cx, side, outerZ, topY: box.max.y });
    }
    if (leaves.length === 0) return;

    if (!this.doorWarningMats.extPlus) {
      this.doorWarningMats.extPlus = new THREE.MeshStandardMaterial({
        name: 'trainDoorWarnExtPlus',
        color: WARN_EXT_OFF.clone(),
        emissive: WARN_BLACK.clone(),
        emissiveIntensity: 0,
        roughness: 0.22,
        metalness: 0.05,
      });
    }
    if (!this.doorWarningMats.extMinus) {
      this.doorWarningMats.extMinus = new THREE.MeshStandardMaterial({
        name: 'trainDoorWarnExtMinus',
        color: WARN_EXT_OFF.clone(),
        emissive: WARN_BLACK.clone(),
        emissiveIntensity: 0,
        roughness: 0.22,
        metalness: 0.05,
      });
    }
    const bezelMat = new THREE.MeshStandardMaterial({
      name: 'trainDoorWarnBezel',
      color: 0x242930,
      roughness: 0.42,
      metalness: 0.25,
    });
    const bezelGeo = new THREE.SphereGeometry(1, 14, 10);
    const lensGeo = new THREE.SphereGeometry(1, 14, 10);

    // Pair adjacent leaves on each side into passenger doorway centres; skip unpaired
    // single crew/driver doors (e.g. Type D cab-end doors have no passenger alarm lamp).
    const lampGroup = new THREE.Group();
    lampGroup.name = 'train-door-warning-lamps';
    for (const side of [-1, 1]) {
      const sideLeaves = leaves.filter(l => l.side === side).sort((a, b) => a.cx - b.cx);
      const lensMat = side < 0 ? this.doorWarningMats.extPlus : this.doorWarningMats.extMinus;
      for (let i = 0; i < sideLeaves.length; ) {
        const a = sideLeaves[i];
        const b = sideLeaves[i + 1];
        if (!b || Math.abs(b.cx - a.cx) >= 1.25) {
          i += 1;
          continue;
        }
        const cx = (a.cx + b.cx) * 0.5;
        const topY = Math.max(a.topY, b.topY);
        const outerZ = side < 0 ? Math.min(a.outerZ, b.outerZ) : Math.max(a.outerZ, b.outerZ);
        i += 2;
        const lampY = topY + 0.052;
        const lampZ = outerZ + side * 0.008;
        const bezel = new THREE.Mesh(bezelGeo, bezelMat);
        bezel.name = 'train-door-warn-bezel';
        bezel.scale.set(0.082, 0.026, 0.014);
        bezel.position.set(cx, lampY, lampZ);
        lampGroup.add(bezel);

        const lens = new THREE.Mesh(lensGeo, lensMat);
        lens.name = 'train-door-warn-lens';
        lens.scale.set(0.064, 0.018, 0.016);
        lens.position.set(cx, lampY, lampZ + side * 0.006);
        lampGroup.add(lens);
      }
    }
    wrap.add(lampGroup);
  }

  setDoorWarningState(mode = 'off', timeS = 0, bank = 'plus') {
    this._lastWarnMode = mode;
    this._lastWarnTime = timeS;
    this._lastDoorBank = bank;
    const flash = evaluateDoorWarningLights(mode, timeS);
    const applyLens = (mat, active, onColor, offColor, emissiveColor, intensity) => {
      if (!mat) return;
      if (active) {
        mat.color.copy(onColor);
        mat.emissive.copy(emissiveColor);
        mat.emissiveIntensity = intensity;
      } else {
        mat.color.copy(offColor);
        mat.emissive.copy(WARN_BLACK);
        mat.emissiveIntensity = 0;
      }
    };
    for (const m of this.doorWarningMats.amber) {
      applyLens(m, flash.amber > 0.5, WARN_AMBER_ON, WARN_AMBER_OFF, WARN_AMBER_EMISSIVE, flash.urgent ? 2.4 : 2.1);
    }
    for (const m of this.doorWarningMats.red) {
      applyLens(m, flash.red > 0.5, WARN_RED_ON, WARN_RED_OFF, WARN_RED_EMISSIVE, 3.0);
    }
    const plusOn = flash.on && (bank === 'plus' || bank === 'both');
    const minusOn = flash.on && (bank === 'minus' || bank === 'both');
    const extColor = flash.urgent ? WARN_RED_ON : WARN_AMBER_ON;
    const extEmissive = flash.urgent ? WARN_RED_EMISSIVE : WARN_AMBER_EMISSIVE;
    const extIntensity = flash.urgent ? 3.2 : 2.2;
    applyLens(this.doorWarningMats.extPlus, plusOn, extColor, WARN_EXT_OFF, extEmissive, extIntensity);
    applyLens(this.doorWarningMats.extMinus, minusOn, extColor, WARN_EXT_OFF, extEmissive, extIntensity);
    if (this.studioPsd) {
      const psdWarn = (bank === 'plus' || bank === 'both') ? mode : 'off';
      this.studioPsd.setWarning(psdWarn, timeS);
    }
  }

  setTrainOffset(x = 0) {
    const offset = Number.isFinite(x) ? x : 0;
    this.modelRoot.position.x = offset;
    this.cabLight.position.x = this.currentBounds.max.x - 1.4 + offset;
  }

  setDoorPose(phase, bank = 'plus') {
    const p = Math.max(0, Math.min(1, phase));
    this._lastDoorPhase = p;
    this._lastDoorBank = bank;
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
    if (this.studioPsd) {
      const plusT = (bank === 'plus' || bank === 'both') ? p : 0;
      this.studioPsd.setPose(plusT);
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
        if (this.driverCab) {
          const side = this.driverBank === 'minus' ? -1 : 1;
          const x = this.driverCab.panels.find(p => p.side === side).x;
          return {
            eye: new THREE.Vector3(x + .95, 2.02, -side * (this.driverCab.halfWidth + 4.2)),
            target: new THREE.Vector3(x, 1.55, -side * this.driverCab.halfWidth),
          };
        }
        return {
          eye: new THREE.Vector3(noseX - noseSign * 1.3, 1.85, -3.6),
          target: new THREE.Vector3(noseX - noseSign * 1.55, 1.68, -1.1),
        };
      case 'driver-cab': {
        // Use the same named cushion that anchors the Unity driver. The two
        // offset cabs are mirrored, including in three-car assembly previews.
        let seat = null;
        this.modelRoot.traverse(node => {
          if (!node.isMesh || !node.name.startsWith('driver-cab-seat')) return;
          const center = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
          if (!seat || noseSign * (center.x - seat.x) > 0) seat = center;
        });
        if (seat) {
          return {
            eye: seat.clone().add(new THREE.Vector3(-noseSign * .09, .88, 0)),
            target: seat.clone().add(new THREE.Vector3(noseSign * 1.2, .30, 0)),
          };
        }
        return {
          eye: new THREE.Vector3(noseX - noseSign * 2.48, 2.02, 0.0),
          target: new THREE.Vector3(noseX - noseSign * 1.15, 1.44, 0.0),
        };
      }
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
