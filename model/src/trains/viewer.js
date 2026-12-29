import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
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
import { pantographElbowDirection } from '../../../game/src/render/models/pieces/TrainPantograph.ts';
import { createTrackAndPlatformGuides } from './track.js';
import { buildStudioPsd } from './psd.js';
import { evaluateDoorWarningLights } from './sound-events.js';
import { bindDriverCab, StudioDriver } from './driver.js';
import {
  applyUnderSeatOcclusion,
  classifyTrainMeshShadow,
  computeInteriorLightPositions,
  computeKeyLightDirection,
  computeShadowFrustum,
  DEFAULT_LIGHTING_PRESET,
  DEFAULT_SUN_AZIMUTH_DEG,
  extractCeilingLightStrips,
  resolveLightingPreset,
} from './lighting.js';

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
    RectAreaLightUniformsLib.init();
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
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
    const isNarrowViewport = Math.min(window.innerWidth || 1280, window.innerHeight || 720) <= 640;
    this.shadowMapSize = isNarrowViewport ? Math.min(2048, maxTex) : Math.min(4096, maxTex);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxDistance = 320;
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
    this.scene.environmentIntensity = 0.68;
    room.dispose();
    pmrem.dispose();

    this.lightingPreset = DEFAULT_LIGHTING_PRESET;
    this.sunAzimuthDeg = DEFAULT_SUN_AZIMUTH_DEG;
    this.shadowsEnabled = true;
    this._shadowsDirty = true;
    this.darkOverride = false;
    this.trainOffsetX = 0;
    this._cutaway = false;
    this._underSeatAoStrength = { value: 1.0 };

    this.hemiLight = new THREE.HemisphereLight(0xf4f9ff, 0x6f7c78, 0.44);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff8ee, 1.85);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.keyLight.shadow.bias = -0.0002;
    this.keyLight.shadow.normalBias = 0.016;
    this.keyLight.shadow.radius = 2.2;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.fillLight = new THREE.DirectionalLight(0xcfe4ff, 0.56);
    this.fillLight.position.set(-22, 13, 24);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xf7fbff, 0.42);
    this.rimLight.position.set(-8, 12, 28);
    this.scene.add(this.rimLight);

    // Per-train dynamic interior saloon lights & headlight/taillight rigs move
    // with the train without polluting `modelRoot` bounding boxes or wireframes.
    this.trainLightsRoot = new THREE.Group();
    this.trainLightsRoot.name = 'TrainDynamicLightsRoot';
    this.scene.add(this.trainLightsRoot);

    // Fixed pool of 3 downward shadow-casting in-car ceiling SpotLights (1 per
    // car in a 3-car consist, or 3 spanning a single car). Lighting is strictly
    // fixed to the train geometry — never dependent on camera position.
    const interiorShadowSize = isNarrowViewport ? 512 : 1024;
    this._interiorShadowSpots = [];
    for (let i = 0; i < 3; i++) {
      const spot = new THREE.SpotLight(0xfff9ee, 0, 19.0, Math.PI * 0.45, 0.56, 1.18);
      spot.name = `TrainInteriorCeilingSpot_${i}`;
      spot.castShadow = true;
      spot.shadow.mapSize.set(interiorShadowSize, interiorShadowSize);
      spot.shadow.camera.near = 0.18;
      spot.shadow.camera.far = 11.5;
      spot.shadow.bias = -0.00022;
      spot.shadow.normalBias = 0.006;
      spot.shadow.radius = 2.0;
      spot.visible = false;
      this.trainLightsRoot.add(spot);
      this.trainLightsRoot.add(spot.target);
      this._interiorShadowSpots.push({ light: spot, active: false });
    }

    this._dynamicLampGroup = new THREE.Group();
    this._dynamicLampGroup.name = 'TrainDynamicLampsAndFills';
    this.trainLightsRoot.add(this._dynamicLampGroup);

    this._ceilingStripLights = [];
    this._interiorFillSpots = [];
    this._headSpotLights = [];
    this._tailSpotLights = [];
    this._beamCones = [];
    this._lampMaterials = { head: [], tail: [] };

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
    this._applyLighting();
  }

  _applyLighting() {
    const preset = resolveLightingPreset(this.lightingPreset);
    const useDark = this.darkOverride;
    const bgHex = useDark ? preset.darkBackground : preset.background;
    this.scene.background = new THREE.Color(bgHex);
    if (this.scene.fog) {
      this.scene.fog.color.setHex(bgHex);
      const span = Math.max(0, this.currentBounds.max.x - this.currentBounds.min.x);
      const fogScale = span > 90 ? span / 84 : 1;
      this.scene.fog.near = preset.fogNear * fogScale;
      this.scene.fog.far = preset.fogFar * fogScale;
    }

    this.renderer.toneMappingExposure = preset.exposure;
    this.scene.environmentIntensity = preset.environmentIntensity;

    this.hemiLight.color.setHex(preset.hemi.sky);
    this.hemiLight.groundColor.setHex(preset.hemi.ground);
    this.hemiLight.intensity = preset.hemi.intensity;

    this.keyLight.color.setHex(preset.key.color);
    this.keyLight.intensity = preset.key.intensity;
    this.keyLight.shadow.bias = preset.shadowBias;
    this.keyLight.shadow.radius = preset.shadowRadius;
    this.keyLight.castShadow = true;
    const shadowIntensity = this.shadowsEnabled ? 1.0 : 0.0;
    this.keyLight.shadow.intensity = shadowIntensity;

    this.fillLight.color.setHex(preset.fill.color);
    this.fillLight.intensity = preset.fill.intensity;
    this.fillLight.position.set(...preset.fill.position);

    this.rimLight.color.setHex(preset.rim.color);
    this.rimLight.intensity = preset.rim.intensity;
    this.rimLight.position.set(...preset.rim.position);

    for (const slot of this._interiorShadowSpots) {
      slot.light.color.setHex(preset.interior.color);
      slot.light.distance = preset.interior.distance;
      slot.light.decay = preset.interior.decay;
      slot.light.angle = preset.interior.angle;
      slot.light.penumbra = preset.interior.penumbra;
      slot.light.intensity = (!this._cutaway && slot.active) ? preset.interior.spotIntensity : 0;
      slot.light.visible = !this._cutaway && slot.active && preset.interior.spotIntensity > 0.01;
      slot.light.castShadow = true;
      slot.light.shadow.intensity = shadowIntensity;
    }
    for (const strip of this._ceilingStripLights) {
      strip.color.setHex(preset.interior.color);
      strip.intensity = this._cutaway ? 0 : preset.interior.stripIntensity;
      strip.visible = !this._cutaway && preset.interior.stripIntensity > 0.01;
    }
    for (const rec of this._interiorFillSpots) {
      const isSaloon = rec.role === 'saloon';
      rec.light.color.setHex(preset.interior.color);
      rec.light.decay = preset.interior.decay;
      rec.light.distance = isSaloon ? preset.interior.distance : 7.5;
      rec.light.angle = isSaloon ? preset.interior.angle : Math.PI * 0.42;
      rec.light.penumbra = isSaloon ? preset.interior.penumbra : 0.62;
      rec.light.intensity = this._cutaway ? 0 : (isSaloon ? preset.interior.spotIntensity : preset.interior.cabSpotIntensity);
      rec.light.visible = !this._cutaway && rec.light.intensity > 0.01;
    }
    for (const spot of this._headSpotLights) {
      spot.intensity = preset.lamps.headSpotIntensity;
      spot.visible = preset.lamps.headSpotIntensity > 0.01;
    }
    for (const spot of this._tailSpotLights) {
      spot.intensity = preset.lamps.tailSpotIntensity;
      spot.visible = preset.lamps.tailSpotIntensity > 0.01;
    }
    for (const cone of this._beamCones) {
      cone.visible = preset.lamps.beamOpacity > 0.005;
      if (cone.material?.uniforms?.uOpacity) {
        cone.material.uniforms.uOpacity.value = preset.lamps.beamOpacity;
      }
    }
    for (const mat of this._lampMaterials.head) {
      if (mat.emissive) mat.emissive.setHex(0xfff5d8);
      if ('emissiveIntensity' in mat) mat.emissiveIntensity = preset.lamps.headEmissive;
    }
    for (const mat of this._lampMaterials.tail) {
      if (mat.emissive) mat.emissive.setHex(0xff2318);
      if ('emissiveIntensity' in mat) mat.emissiveIntensity = preset.lamps.tailEmissive;
    }

    this._updateKeyShadowFrustum();
  }

  _updateKeyShadowFrustum() {
    const preset = resolveLightingPreset(this.lightingPreset);
    const dir = computeKeyLightDirection(this.sunAzimuthDeg, preset.key.elevationDeg);
    const frustum = computeShadowFrustum(this.currentBounds, dir, {
      trainOffsetX: this.trainOffsetX,
      mapSize: this.shadowMapSize,
      distance: preset.key.distance,
      includePlatform: this.guides.visible,
    });
    this.keyLight.position.copy(frustum.position);
    this.keyLight.target.position.copy(frustum.target);
    this.keyLight.target.updateMatrixWorld();

    const cam = this.keyLight.shadow.camera;
    cam.left = frustum.left;
    cam.right = frustum.right;
    cam.top = frustum.top;
    cam.bottom = frustum.bottom;
    cam.near = frustum.near;
    cam.far = frustum.far;
    cam.updateProjectionMatrix();
    this.keyLight.shadow.normalBias = frustum.normalBias;
    this.markShadowsDirty();
  }

  markShadowsDirty() {
    this._shadowsDirty = true;
  }

  _hasUnprimedShadowLight() {
    if (!this.keyLight.shadow.map) return true;
    for (const slot of this._interiorShadowSpots) {
      if (slot.light.visible && !slot.light.shadow.map) return true;
    }
    return false;
  }

  _syncShadowUpdate() {
    if (this.shadowsEnabled) {
      if (this._shadowsDirty || this._hasUnprimedShadowLight()) {
        this.renderer.shadowMap.needsUpdate = true;
        this._shadowsDirty = false;
      }
    } else if (this._hasUnprimedShadowLight()) {
      // Prime depth shadow maps once so sampler2DShadow always binds a valid
      // depth texture and toggling shadows on later triggers zero recompiles.
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  _clearTrainLights() {
    for (const cone of this._beamCones) {
      cone.geometry?.dispose?.();
      cone.material?.dispose?.();
    }
    for (const slot of this._interiorShadowSpots) {
      slot.light.visible = false;
      slot.light.intensity = 0;
      slot.active = false;
    }
    this._ceilingStripLights = [];
    this._interiorFillSpots = [];
    this._headSpotLights = [];
    this._tailSpotLights = [];
    this._beamCones = [];
    this._lampMaterials = { head: [], tail: [] };
    this._dynamicLampGroup.clear();
  }

  _createHeadlightBeamCone(length = 12.5, nearRadius = 0.12, farRadius = 1.65) {
    const geo = new THREE.CylinderGeometry(nearRadius, farRadius, length, 24, 1, true);
    // Align cone so tip sits at local origin and opens toward +X
    geo.translate(0, -length * 0.5, 0);
    geo.rotateZ(Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xfff4d4) },
        uOpacity: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float axial = pow(clamp(vUv.y, 0.0, 1.0), 1.55) * (1.0 - smoothstep(0.90, 1.0, vUv.y));
          float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.25);
          float alpha = axial * edge * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'train-headlight-beam';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    return mesh;
  }

  _rebuildTrainLights() {
    this._clearTrainLights();
    this.trainLightsRoot.position.x = this.trainOffsetX;

    // 1. True linear face area lights (`RectAreaLight`) seated directly along
    //    every `cabin-light-strip*` diffuser bar in the loaded train, radiating
    //    downward and slightly outward so the adjacent upper cant-rail wall is
    //    brightest near the bar and falls off naturally toward windows & seats.
    const stripSpecs = extractCeilingLightStrips(this.modelRoot);
    for (const s of stripSpecs) {
      const area = new THREE.RectAreaLight(0xfffaf0, 0, s.width, s.height);
      area.position.set(s.x, s.y, s.z);
      area.rotation.set(s.rotX, 0, 0);
      this._dynamicLampGroup.add(area);
      this._ceilingStripLights.push(area);
    }

    // 2. Fixed shadow-casting ceiling SpotLights (1 per car in 3-car consist,
    //    or 3 along a single car) + cab luminaires for crisp interior shadows.
    const fixtures = computeInteriorLightPositions(this.currentBounds, this.currentStock);
    let shadowIdx = 0;
    for (const f of fixtures) {
      if (f.castShadow && shadowIdx < this._interiorShadowSpots.length) {
        const slot = this._interiorShadowSpots[shadowIdx++];
        slot.active = true;
        slot.light.position.set(f.x, f.y, f.z);
        slot.light.target.position.set(f.x, 0.62, 0);
        slot.light.target.updateMatrixWorld();
      } else {
        const spot = new THREE.SpotLight(0xfffaf0, 0, 7.5, Math.PI * 0.42, 0.62, 1.2);
        spot.position.set(f.x, f.y, f.z);
        spot.target.position.set(f.x, 0.62, 0);
        this._dynamicLampGroup.add(spot);
        this._dynamicLampGroup.add(spot.target);
        this._interiorFillSpots.push({ role: f.role, light: spot });
      }
    }

    // 2. Collect headlight & taillight materials and anchor lamp emitters
    const headBox = new THREE.Box3();
    const tailBox = new THREE.Box3();
    const headMats = new Set();
    const tailMats = new Set();
    const cityBeams = [new THREE.Box3(), new THREE.Box3()];
    const tmpBox = new THREE.Box3();

    this.modelRoot.updateMatrixWorld(true);
    const invRoot = this.modelRoot.matrixWorld.clone().invert();
    this.modelRoot.traverse(o => {
      if (!o.isMesh || (o.userData.cabFront && !o.visible)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      let hasHead = false;
      let hasTail = false;
      for (const m of mats) {
        if (!m) continue;
        if (m.name === 'headlight') { headMats.add(m); hasHead = true; }
        else if (m.name === 'taillight') { tailMats.add(m); hasTail = true; }
      }
      // Upper markers glow independently of the lower projector positions.
      if (o.name === 'city-cab-marker') return;
      if (hasHead && o.name === 'city-cab-head') {
        const toRoot = invRoot.clone().multiply(o.matrixWorld);
        const positions = o.geometry.attributes.position;
        const v = new THREE.Vector3();
        for (let i = 0; i < positions.count; i++) {
          v.fromBufferAttribute(positions, i).applyMatrix4(toRoot);
          cityBeams[v.z < 0 ? 0 : 1].expandByPoint(v);
        }
      }
      if (hasHead || hasTail) {
        tmpBox.setFromObject(o);
        if (!tmpBox.isEmpty()) {
          tmpBox.applyMatrix4(invRoot);
          if (hasHead) headBox.union(tmpBox);
          if (hasTail) tailBox.union(tmpBox);
        }
      }
    });

    this._lampMaterials.head = [...headMats];
    this._lampMaterials.tail = [...tailMats];

    const center = this.currentBounds.getCenter(new THREE.Vector3());
    if (!headBox.isEmpty()) {
      const hc = headBox.getCenter(new THREE.Vector3());
      const dirSign = hc.x >= center.x ? 1 : -1;
      const frontX = dirSign > 0 ? headBox.max.x + 0.05 : headBox.min.x - 0.05;
      // Main lower headlamps sit near headBox.min.y (upper marker lights sit high on the roof brow)
      const lampY = Math.min(hc.y, headBox.min.y + 0.16);
      const spot = new THREE.SpotLight(0xfff4d6, 0, 46, Math.PI * 0.23, 0.58, 1.35);
      spot.position.set(frontX, lampY, hc.z);
      spot.target.position.set(frontX + dirSign * 18, -0.75, hc.z);
      this._dynamicLampGroup.add(spot);
      this._dynamicLampGroup.add(spot.target);
      this._headSpotLights.push(spot);

      const lampSpanZ = Math.max(0.4, headBox.max.z - headBox.min.z);
      const beamZs = cityBeams.every(box => !box.isEmpty())
        ? cityBeams.map(box => box.getCenter(new THREE.Vector3()).z)
        : lampSpanZ > 0.7 ? [headBox.min.z + 0.16, headBox.max.z - 0.16] : [hc.z];
      for (const bz of beamZs) {
        const cone = this._createHeadlightBeamCone(12.5, 0.11, 1.55);
        cone.position.set(frontX, lampY, bz);
        cone.rotation.y = dirSign > 0 ? 0 : Math.PI;
        cone.rotation.z = dirSign > 0 ? -0.11 : 0.11;
        this._dynamicLampGroup.add(cone);
        this._beamCones.push(cone);
      }
    }

    if (!tailBox.isEmpty()) {
      const tc = tailBox.getCenter(new THREE.Vector3());
      const dirSign = tc.x >= center.x ? 1 : -1;
      const backX = dirSign > 0 ? tailBox.max.x + 0.16 : tailBox.min.x - 0.16;
      const tailY = Math.min(tc.y, tailBox.min.y + 0.16);
      // Outward-only SpotLight (never omnidirectional PointLight) so taillight
      // glow illuminates only the track behind the train and never leaks into the cabin.
      const tailSpot = new THREE.SpotLight(0xff291c, 0, 18.0, Math.PI * 0.24, 0.72, 1.45);
      tailSpot.position.set(backX, tailY, tc.z);
      tailSpot.target.position.set(backX + dirSign * 14, -0.75, tc.z);
      this._dynamicLampGroup.add(tailSpot);
      this._dynamicLampGroup.add(tailSpot.target);
      this._tailSpotLights.push(tailSpot);
    }
  }

  setShadowsEnabled(enabled) {
    this.shadowsEnabled = Boolean(enabled);
    this._underSeatAoStrength.value = this.shadowsEnabled ? 1.0 : 0.0;
    const shadowIntensity = this.shadowsEnabled ? 1.0 : 0.0;
    this.keyLight.shadow.intensity = shadowIntensity;
    for (const slot of this._interiorShadowSpots) {
      slot.light.shadow.intensity = shadowIntensity;
    }
  }

  setLightingPreset(presetId) {
    this.lightingPreset = resolveLightingPreset(presetId).id;
    this._applyLighting();
    return this.lightingPreset;
  }

  setSunAzimuth(deg) {
    const wrapped = ((Math.round(Number(deg)) % 360) + 360) % 360;
    this.sunAzimuthDeg = Number.isFinite(wrapped) ? wrapped : DEFAULT_SUN_AZIMUTH_DEG;
    this._updateKeyShadowFrustum();
    return this.sunAzimuthDeg;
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
    this.darkOverride = Boolean(isDark);
    this._applyLighting();
  }

  setGuidesVisible(visible, stockWidth = 3.0, cars = 3) {
    this.guides.visible = visible;
    this.psdWrap.visible = visible;
    this.guides.userData.setPlatformCars?.(cars);
    const pg = this.guides.userData.platformGroup;
    if (pg) {
      // Position platform edge just outside half-width on glTF -Z (+Y Blender bank)
      pg.position.z = -(stockWidth * 0.5 + 0.07);
    }
    this._updateKeyShadowFrustum();
  }

  setPsdConfig(config) {
    this._psdConfig = config ? { ...config } : null;
    if (this.studioPsd) {
      this.psdWrap.remove(this.studioPsd.root);
      this.studioPsd.dispose();
      this.studioPsd = null;
      this.markShadowsDirty();
    }
    if (!config || config.mode === 'none') return;
    const built = buildStudioPsd(config);
    if (!built) return;
    this.studioPsd = built;
    this.psdWrap.add(built.root);
    this.markShadowsDirty();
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
    this.trainOffsetX = 0;
    this.modelRoot.position.x = 0;
    this.trainLightsRoot.position.x = 0;
    this._clearTrainLights();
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

  async _fetchGlbBuffer(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);
    return res.arrayBuffer();
  }

  /**
   * Load either a single part GLB or assemble a multi-car consist (3-car or 6-car) from modular parts.
   * Deduplicates identical GLB URLs so repeated middle cars, gangways, roofs, and pantographs
   * are fetched over the network only once.
   * items = [{ url, x, rotY }]
   */
  async loadAssembly(items, { stockSpec, liveryHex, city = 'guangzhou', lineId = '1', wireframe, cutaway, doorPhase, doorBank, onProgress } = {}) {
    const seq = (this._loadSeq = (this._loadSeq || 0) + 1);
    const uniqueUrls = [...new Set(items.map(it => it.url))];
    const total = uniqueUrls.length;
    let done = 0;
    const reportFetch = () => {
      if (seq !== this._loadSeq) return;
      onProgress?.({ phase: 'fetch', done, total });
    };
    reportFetch();

    let loaded;
    if (total < items.length && typeof this.loader.parseAsync === 'function' && typeof fetch === 'function') {
      const bufferMap = new Map(await Promise.all(
        uniqueUrls.map(async u => {
          const buf = await this._fetchGlbBuffer(u);
          done++;
          reportFetch();
          return [u, buf];
        }),
      ));
      if (seq !== this._loadSeq) return null;
      onProgress?.({ phase: 'assemble', done: total, total });
      loaded = await Promise.all(items.map(async item => ({
        item,
        gltf: await this.loader.parseAsync(bufferMap.get(item.url).slice(0), ''),
      })));
    } else {
      const seenDone = new Set();
      loaded = await Promise.all(items.map(async item => {
        const gltf = await this.loadGlb(item.url);
        if (!seenDone.has(item.url)) {
          seenDone.add(item.url);
          done++;
          reportFetch();
        }
        return { item, gltf };
      }));
      if (seq !== this._loadSeq) return null;
      onProgress?.({ phase: 'assemble', done: total, total });
    }

    if (seq !== this._loadSeq) return null;
    this.clearModel();
    this.currentStock = stockSpec || null;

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
          const shadowFlags = classifyTrainMeshShadow(o);
          o.castShadow = shadowFlags.castShadow;
          o.receiveShadow = shadowFlags.receiveShadow;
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
    applyUnderSeatOcclusion(this.modelRoot, this._underSeatAoStrength);
    this.currentBounds = new THREE.Box3().setFromObject(this.modelRoot);
    this.driverCab = bindDriverCab(this.modelRoot, stockSpec?.width ?? 3);
    // Include the generated hinge tracks in the closed car section before
    // applying the city profile. Leave the moving human rig independent.
    if (stockSpec?.cls) this.repaintCityPaint = bindTrainCityPaint(this.modelRoot, stockSpec.cls);
    if (this.driverCab) {
      for (const panel of this.driverCab.panels || []) {
        panel.hardware?.frame?.traverse?.(o => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = true;
        });
      }
      this.driver ??= new StudioDriver();
      this.modelRoot.add(this.driver.rig.root);
    }
    this.currentMeta = { triangles, meshes, doors, clips: [...clipNames].sort() };

    if (liveryHex) this.applyLivery(liveryHex);
    this.applyCityStyle(city, lineId, liveryHex || '#edcf3b', false);
    this.setWireframe(Boolean(wireframe));
    this.setCutaway(Boolean(cutaway));
    this.setDoorPose(doorPhase || 0, doorBank || 'plus');
    this.setDoorWarningState('off', 0, doorBank || 'plus');

    this._rebuildTrainLights();
    this._applyLighting();

    return this.currentMeta;
  }

  applyCityStyle(city = 'guangzhou', lineId = '1', liveryHex = '#edcf3b', refreshLights = true) {
    const changedFront = this.repaintCityPaint?.(city, liveryHex);
    if (changedFront && refreshLights) {
      this._rebuildTrainLights();
      this._applyLighting();
      this.setWireframe(this._wireframe);
    }
    // Type D uses crisp sculpted geometry for window masks & livery stripes; never project
    // side band textures onto Type D's curved nose flank even if Vite cached an older JSON module.
    if (this.currentStock === 'D' && this.modelRoot) {
      this.modelRoot.traverse(o => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m?.userData?.trainCityPaint && m.map) {
            m.map.dispose();
            m.map = null;
            m.needsUpdate = true;
          }
        }
      });
    }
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
    this._cutaway = Boolean(enabled);
    this.modelRoot.traverse(o => {
      if (!o.isMesh) return;
      const n = o.name.toLowerCase();
      if (
        n.includes('roof') ||
        n.includes('ceiling') ||
        n.includes('pantograph') ||
        (n.includes('ac') && !o.userData.cabFront) ||
        n.includes('cabin-light') ||
        n.includes('cabin-ring-light') ||
        n.includes('metro-light-housings') ||
        n.includes('driver-cab-light')
      ) {
        o.visible = !this._cutaway;
      }
    });
    this._applyLighting();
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
      leaves.push({ cx, side, outerZ, topY: box.max.y, isD: /^TrainD/i.test(node.name || '') });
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
    const bezelGeo = new THREE.SphereGeometry(1, 18, 12);
    const lensGeo = new THREE.SphereGeometry(1, 18, 12);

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
        const express = a.isD || b.isD || this.currentStock === 'D';
        i += 2;
        // On Type D, the drum bodyside curves inward sharply above the door track;
        // seat the lamp flush onto the curved upper shoulder (z=2.71 m, |Y|=1.535 m, 28 deg tilt)
        // instead of floating out at the door-waist radius.
        const tilt = express ? 0.49 : 0;
        const lampY = express ? 2.71 : topY + 0.052;
        const lampZ = express ? side * 1.535 : outerZ + side * 0.008;
        const nY = Math.sin(tilt);
        const nZ = side * Math.cos(tilt);

        const bezel = new THREE.Mesh(bezelGeo, bezelMat);
        bezel.name = 'train-door-warn-bezel';
        bezel.scale.set(0.082, 0.026, 0.014);
        bezel.position.set(cx, lampY, lampZ);
        if (tilt) bezel.rotation.x = -side * tilt;
        bezel.castShadow = false;
        bezel.receiveShadow = true;
        lampGroup.add(bezel);

        const lens = new THREE.Mesh(lensGeo, lensMat);
        lens.name = 'train-door-warn-lens';
        lens.scale.set(0.064, 0.018, 0.016);
        lens.position.set(cx, lampY + nY * 0.006, lampZ + nZ * 0.006);
        if (tilt) lens.rotation.x = -side * tilt;
        lens.castShadow = false;
        lens.receiveShadow = false;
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
    this.trainOffsetX = offset;
    this.modelRoot.position.x = offset;
    this.trainLightsRoot.position.x = offset;
    this._updateKeyShadowFrustum();
  }

  setDoorPose(phase, bank = 'plus') {
    const p = Math.max(0, Math.min(1, phase));
    const changed = p !== this._lastDoorPhase || bank !== this._lastDoorBank;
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
    if (changed) this.markShadowsDirty();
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
    if (kind === 'pantograph' || kind === 'collector-shoe' || kind === 'mark' || kind === 'roof-plain' || kind === 'roof-well' || kind === 'gangway') {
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
      case 'interior': {
        // Inside passenger saloon looking cleanly down the aisle, clear of center stanchions.
        // For even-car consists (e.g. 6-car), c.x sits inside the middle gangway bellows, so
        // offset by +0.5 car length to center inside the forward-middle saloon car.
        const carLen = this.currentStock?.length || 0;
        const approxCars = carLen > 0 ? Math.max(1, Math.round(s.x / carLen)) : 1;
        const ix = c.x + (approxCars >= 2 && approxCars % 2 === 0 ? carLen * 0.5 : 0);
        return {
          eye: new THREE.Vector3(ix - 3.35, 1.88, -0.34),
          target: new THREE.Vector3(ix + 4.8, 1.40, 0.16),
        };
      }
      case 'bogie': {
        const bx = kind === 'cab' ? noseX - noseSign * 4.5 : -4.2;
        return {
          eye: new THREE.Vector3(bx + 2.4, 0.35, -3.2),
          target: new THREE.Vector3(bx, -0.05, -0.2),
        };
      }
      case 'pantograph': {
        let pantoCenter = null;
        this.modelRoot.traverse(node => {
          if (!node.isMesh) return;
          const nm = (node.name || '').toLowerCase();
          if (!nm.includes('pantograph') && !nm.includes('panto')) return;
          const ctr = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
          if (!pantoCenter || noseSign * (ctr.x - pantoCenter.x) > 0) pantoCenter = ctr;
        });
        const px = pantoCenter ? pantoCenter.x : (kind === 'cab' ? noseX - noseSign * (s.x * 0.65) : c.x);
        return {
          eye: new THREE.Vector3(px + 3.2, 4.4, -3.4),
          target: new THREE.Vector3(px, 3.15, 0),
        };
      }
      case 'gangway': {
        let gangwayCenter = null;
        this.modelRoot.traverse(node => {
          if (!node.isMesh) return;
          if (!/intercar-gangway/i.test(node.name || '')) return;
          const ctr = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
          if (!gangwayCenter || Math.abs(ctr.x - c.x) < Math.abs(gangwayCenter.x - c.x)) {
            gangwayCenter = ctr;
          }
        });
        if (gangwayCenter) {
          return {
            eye: new THREE.Vector3(gangwayCenter.x + 2.0, 2.0, -3.8),
            target: new THREE.Vector3(gangwayCenter.x, 1.6, 0),
          };
        }
        return {
          eye: new THREE.Vector3(b.min.x + 2.0, 2.0, -3.8),
          target: new THREE.Vector3(b.min.x + 0.1, 1.6, 0),
        };
      }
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
    this._syncShadowUpdate();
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
    this._syncShadowUpdate();
    this.renderer.render(this.scene, this.camera);
  }
}

export function buildConsistAssemblyItems(stock, cars, power, baseUrlForFile, stockSpec) {
  const s = stock.toLowerCase();
  const L = stockSpec.length;
  const halfLen = (L - CAR_GAP) / 2;
  const mountOffset = halfLen - 2.0;
  const count = Math.max(2, Number(cars) || 3);
  const carX = c => (c - (count - 1) / 2) * L;
  const wellFile = `train-${s}-roof-well.glb`;
  const plainFile = `train-${s}-roof-plain.glb`;
  const items = [];

  for (let c = 0; c < count; c++) {
    const x = carX(c);
    const carFile = c === 0
      ? `train-${s}-cab-trail.glb`
      : c === count - 1
        ? `train-${s}-cab-lead.glb`
        : `train-${s}-mid.glb`;
    items.push({ url: baseUrlForFile(carFile), x, rotY: 0 });

    const wellLocalX = c === 0 ? mountOffset : -mountOffset;
    const panDir = pantographElbowDirection(stock, count, c);
    const elbowDir = power === 'catenary' ? panDir : 0;
    if (elbowDir !== 0) {
      items.push({ url: baseUrlForFile(wellFile), x: x + wellLocalX, rotY: 0 });
      items.push({ url: baseUrlForFile('pantograph.glb'), x: x + wellLocalX, rotY: elbowDir < 0 ? Math.PI : 0 });
    } else {
      items.push({ url: baseUrlForFile(plainFile), x: x + wellLocalX, rotY: 0 });
      if (power === 'third-rail' && panDir !== 0) {
        const panLocalX = (c > 0 && c < count - 1) ? (panDir < 0 ? mountOffset : -mountOffset) : wellLocalX;
        const shoeLocalX = Math.sign(panLocalX) * (Math.abs(panLocalX) - 0.925);
        items.push({ url: baseUrlForFile('collector-shoe.glb'), x: x + shoeLocalX, rotY: 0 });
      }
    }
  }
  for (let c = 0; c < count - 1; c++) {
    items.push({ url: baseUrlForFile(`train-${s}-gangway.glb`), x: (carX(c) + carX(c + 1)) / 2, rotY: 0 });
  }
  return items;
}

export function buildThreeCarAssemblyItems(stock, power, baseUrlForFile, stockSpec) {
  return buildConsistAssemblyItems(stock, 3, power, baseUrlForFile, stockSpec);
}
