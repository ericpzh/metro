import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  generateCityPlate,
  paintForMaterial,
} from '../../../game/src/sim/parkedVehicles.ts';
import { drawLicensePlate } from '../../../game/src/render/licensePlate.ts';
import {
  classifyVehicleMeshShadow,
  computeKeyLightDirection,
  computeVehicleLampRig,
  computeVehicleShadowFrustum,
  DEFAULT_LIGHTING_PRESET,
  DEFAULT_SUN_AZIMUTH_DEG,
  resolveVehicleLightingPreset,
  vehicleAmberIsNonEmissive,
} from './lighting.js';

const HEAD_EMISSIVE_COLOR = new THREE.Color(0xf4f8ff);
const TAIL_EMISSIVE_COLOR = new THREE.Color(0xff0812);
const AMBER_EMISSIVE_COLOR = new THREE.Color(0xff9b14);
const BLACK_COLOR = new THREE.Color(0x000000);

const TURNTABLE_RAD_PER_SEC = (Math.PI * 2) / 18;
const DRIVE_SPEED_MPS = 5.5;

/**
 * Normalize an incoming vehicle GLB scene into Y-up, -Z-forward, ground-seated (Y = 0) space.
 * Ultra GLBs already include a root `-Math.PI / 2` X rotation (upAxis = 'Y').
 * Game tiers (`high`, `balanced`, `low`) are raw Z-up (upAxis = 'Z') and receive `-Math.PI / 2` X rotation.
 */
export function normalizeVehicleUpAxis(sceneRoot, upAxis = 'Y') {
  const wrap = new THREE.Group();
  wrap.name = 'VehicleBasisWrap';
  if (upAxis === 'Z') {
    wrap.rotation.x = -Math.PI / 2;
  }
  wrap.add(sceneRoot);
  return wrap;
}

export class VehicleViewport {
  constructor(container, { onCameraChange } = {}) {
    this.container = container;
    this.onCameraChange = onCameraChange || null;
    this.loader = new GLTFLoader();
    this.textureLoader = new THREE.TextureLoader();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd5e0dd);
    this.scene.fog = new THREE.Fog(0xd5e0dd, 28, 92);

    this.baseFov = 38;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.04, 300);
    this.camera.position.set(-4.6, 1.95, -5.2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      logarithmicDepthBuffer: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
    const isNarrow = Math.min(window.innerWidth || 1280, window.innerHeight || 720) <= 640;
    this.shadowMapSize = isNarrow ? Math.min(2048, maxTex) : Math.min(4096, maxTex);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.65;
    this.controls.maxDistance = 42;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.target.set(0, 0.72, 0);
    this.controls.update();

    this._suppressSync = false;
    this.controls.addEventListener('change', () => {
      if (!this._suppressSync && this.onCameraChange) {
        this.onCameraChange(this.camera.position, this.controls.target);
      }
    });

    // Broad Studio IBL for glossy clearcoat paint, chrome trim, and glass reflections.
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(room, 0.03);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.88;
    room.dispose();
    pmrem.dispose();

    this.lightingPreset = DEFAULT_LIGHTING_PRESET;
    this.sunAzimuthDeg = DEFAULT_SUN_AZIMUTH_DEG;
    this.shadowsEnabled = true;
    this._shadowsDirty = true;
    this.lampsEnabled = false;
    this.roadVisible = true;
    this._wireframe = false;

    this.motionMode = 'static'; // 'static' | 'turntable' | 'drive'
    this.motionPaused = false;
    this._turntableYaw = 0;
    this._roadScrollZ = 0;
    this._lastShadowSpinYaw = 0;

    this.hemiLight = new THREE.HemisphereLight(0xf4f9ff, 0x6f7c78, 0.56);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff8ee, 1.95);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.keyLight.shadow.bias = -0.00018;
    this.keyLight.shadow.normalBias = 0.012;
    this.keyLight.shadow.radius = 2.4;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.fillLight = new THREE.DirectionalLight(0xcfe4ff, 0.62);
    this.fillLight.position.set(-10, 7.5, -10);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xf4f9ff, 0.48);
    this.rimLight.position.set(-6, 6.5, 11);
    this.scene.add(this.rimLight);

    // Stage floor + road markings that catch both directional shadows and night headlamp beams.
    this._stage = this._createStage();
    this.scene.add(this._stage.group);

    // Rotating turntable assembly holding both the vehicle mesh and its 3D lamp rig
    // so headlamp cones and rear crimson taillight pools rotate with the vehicle.
    this.turntableRoot = new THREE.Group();
    this.turntableRoot.name = 'VehicleTurntableRoot';
    this.scene.add(this.turntableRoot);

    this.modelRoot = new THREE.Group();
    this.modelRoot.name = 'LoadedVehicleRoot';
    this.turntableRoot.add(this.modelRoot);

    this.lampRigGroup = new THREE.Group();
    this.lampRigGroup.name = 'VehicleLampRigGroup';
    this.turntableRoot.add(this.lampRigGroup);

    this._headSpotLights = [];
    this._tailSpotLights = [];
    this._beamCones = [];
    this._headGlowSprites = [];
    this._tailGlowSprites = [];
    this._headGlowTexture = null;
    this._tailGlowTexture = null;
    this._taxiRoofLight = null;
    this._lampMaterials = { head: [], tail: [], amber: [] };
    this._plateMaterials = [];
    this._plateTexture = null;
    this._plateCanvas = null;
    this._riderAtlasCache = new Map();
    this._glbCache = new Map();

    this._axlePivots = [];
    this._loadedKey = '';
    this._activeVariant = 'mpv';
    this._activeCity = 'guangzhou';
    this._activeTier = 'ultra';
    this._activeHasLamps = true;
    this._lastPlateInfo = null;

    this.currentBounds = new THREE.Box3(
      new THREE.Vector3(-1.1, 0, -2.5),
      new THREE.Vector3(1.1, 1.65, 2.5),
    );
    this.currentMeta = { triangles: 0, meshes: 0, clips: [], upAxis: 'Y' };
    this.camFlight = null;
    this._moveForward = new THREE.Vector3();
    this._moveRight = new THREE.Vector3();
    this._moveDelta = new THREE.Vector3();

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
    this._applyLighting();
  }

  _createStage() {
    const group = new THREE.Group();
    group.name = 'VehicleRoadStage';

    // Large circular architectural showroom ground plane fading cleanly into fog
    const floorGeo = new THREE.CircleGeometry(72, 96);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      name: 'vehicleStageFloor',
      color: 0xc8d3cf,
      roughness: 0.84,
      metalness: 0.04,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.name = 'vehicle-stage-floor';
    floor.position.y = -0.002;
    floor.receiveShadow = true;
    floor.castShadow = false;
    group.add(floor);

    // Subtle recessed showroom plinth ring around the vehicle
    const ringGroup = new THREE.Group();
    ringGroup.name = 'vehicle-stage-rings';
    const outerRingMat = new THREE.MeshStandardMaterial({
      color: 0x9fb0aa,
      roughness: 0.68,
      metalness: 0.14,
      transparent: true,
      opacity: 0.72,
    });
    const outerRingGeo = new THREE.RingGeometry(3.45, 3.52, 96);
    outerRingGeo.rotateX(-Math.PI / 2);
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.position.y = 0.001;
    outerRing.receiveShadow = true;
    ringGroup.add(outerRing);

    const innerRingGeo = new THREE.RingGeometry(6.15, 6.20, 96);
    innerRingGeo.rotateX(-Math.PI / 2);
    const innerRing = new THREE.Mesh(innerRingGeo, outerRingMat);
    innerRing.position.y = 0.001;
    innerRing.receiveShadow = true;
    ringGroup.add(innerRing);
    group.add(ringGroup);

    // Road lane markings for Drive mode (scroll along +Z while vehicle drives forward toward -Z)
    const roadGroup = new THREE.Group();
    roadGroup.name = 'vehicle-road-markings';
    const laneMat = new THREE.MeshStandardMaterial({
      color: 0xf0f4f6,
      roughness: 0.78,
      metalness: 0.02,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    // Edge lines left/right of the vehicle lane
    const edgeGeo = new THREE.PlaneGeometry(0.11, 44);
    edgeGeo.rotateX(-Math.PI / 2);
    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(edgeGeo, laneMat);
      edge.position.set(side * 2.15, 0.002, 0);
      edge.receiveShadow = true;
      roadGroup.add(edge);
    }

    // Center dashed stripes that scroll seamlessly in Drive mode
    const dashGroup = new THREE.Group();
    const dashGeo = new THREE.PlaneGeometry(0.10, 1.85);
    dashGeo.rotateX(-Math.PI / 2);
    const dashSpacing = 4.5;
    for (let i = -7; i <= 7; i++) {
      const dash = new THREE.Mesh(dashGeo, laneMat);
      dash.position.set(0, 0.002, i * dashSpacing);
      dash.receiveShadow = true;
      dashGroup.add(dash);
    }
    roadGroup.add(dashGroup);
    group.add(roadGroup);

    return {
      group,
      floor,
      floorMat,
      ringGroup,
      outerRingMat,
      roadGroup,
      dashGroup,
      laneMat,
      dashSpacing,
    };
  }

  _updateStageScale() {
    const size = this.currentBounds.getSize(new THREE.Vector3());
    const radius = Math.max(2.2, Math.hypot(size.x, size.z) * 0.56);
    const scale = Math.max(0.55, Math.min(2.1, radius / 3.2));
    this._stage.ringGroup.scale.set(scale, 1, scale);
    const laneHalfW = Math.max(1.55, size.x * 0.5 + 0.95);
    const edges = this._stage.roadGroup.children;
    if (edges[0]) edges[0].position.x = -laneHalfW;
    if (edges[1]) edges[1].position.x = laneHalfW;
  }

  _getGlowTexture(kind) {
    if (kind === 'head' && this._headGlowTexture) return this._headGlowTexture;
    if (kind === 'tail' && this._tailGlowTexture) return this._tailGlowTexture;
    if (typeof document === 'undefined') return null;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    if (kind === 'head') {
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      grad.addColorStop(0.18, 'rgba(235, 246, 255, 0.78)');
      grad.addColorStop(0.45, 'rgba(185, 222, 255, 0.28)');
      grad.addColorStop(0.75, 'rgba(145, 198, 255, 0.06)');
      grad.addColorStop(1.0, 'rgba(145, 198, 255, 0.0)');
    } else {
      grad.addColorStop(0.0, 'rgba(255, 92, 92, 1.0)');
      grad.addColorStop(0.20, 'rgba(255, 24, 34, 0.78)');
      grad.addColorStop(0.48, 'rgba(230, 8, 20, 0.28)');
      grad.addColorStop(0.76, 'rgba(195, 0, 12, 0.06)');
      grad.addColorStop(1.0, 'rgba(180, 0, 10, 0.0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    if (kind === 'head') this._headGlowTexture = tex;
    else this._tailGlowTexture = tex;
    return tex;
  }

  _createLampGlowSprite(kind) {
    const tex = this._getGlowTexture(kind);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: kind === 'head' ? 0xf6fbff : 0xff1a28,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.name = kind === 'head' ? 'vehicle-headlight-glow' : 'vehicle-taillight-glow';
    sprite.renderOrder = 2;
    return sprite;
  }

  _createHeadlightBeamCone(length = 8.6, nearRadius = 0.095, farRadius = 1.38) {
    const geo = new THREE.CylinderGeometry(nearRadius, farRadius, length, 24, 1, true);
    // Align cone so narrow tip sits at local origin and opens forward along -Z
    geo.translate(0, -length * 0.5, 0);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        uColor: { value: new THREE.Color(0xeef6ff) },
        uOpacity: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vCamDist;
        varying float vWorldY;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldY = worldPos.y;
          vec4 mvPos = viewMatrix * worldPos;
          vCamDist = length(mvPos.xyz);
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
        varying float vCamDist;
        varying float vWorldY;
        void main() {
          float axial = pow(clamp(vUv.y, 0.0, 1.0), 0.95) * (1.0 - smoothstep(0.96, 1.0, vUv.y));
          float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.05);
          float camFade = smoothstep(0.40, 1.35, vCamDist);
          float groundFade = smoothstep(0.0, 0.08, vWorldY);
          float alpha = axial * edge * camFade * groundFade * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'vehicle-headlight-beam';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    return mesh;
  }

  _clearLampRig() {
    for (const item of this._beamCones) {
      item.mesh.geometry?.dispose?.();
      item.mesh.material?.dispose?.();
    }
    for (const item of this._headGlowSprites) {
      item.sprite.material?.dispose?.();
    }
    for (const item of this._tailGlowSprites) {
      item.sprite.material?.dispose?.();
    }
    this._headSpotLights = [];
    this._tailSpotLights = [];
    this._beamCones = [];
    this._headGlowSprites = [];
    this._tailGlowSprites = [];
    this._taxiRoofLight = null;
    this.lampRigGroup.clear();
  }

  /**
   * Scan actual `lamp` and `tail` vertices inside the loaded vehicle in turntable-local
   * Y-up coordinates so headlight SpotLights and volumetric cones originate from the
   * exact physical headlight/taillight lenses of every vehicle.
   */
  _measureLampAnchors() {
    this.turntableRoot.updateMatrixWorld(true);
    const invRoot = this.turntableRoot.matrixWorld.clone().invert();
    const b = this.currentBounds;
    const size = b.getSize(new THREE.Vector3());
    const frontCutZ = b.min.z + Math.min(0.75, size.z * 0.24);
    const rearCutZ = b.max.z - Math.min(0.75, size.z * 0.24);
    const maxLampY = b.min.y + Math.min(1.42, Math.max(0.95, size.y * 0.78));
    // Exclude low rear bumper reflectors (y < ~0.52 m on cars/vans) when finding primary taillight bars
    const minPrimaryTailY = b.min.y + Math.min(0.58, size.y * 0.38);

    const headLeft = new THREE.Box3();
    const headRight = new THREE.Box3();
    const headAll = new THREE.Box3();
    const tailLeft = new THREE.Box3();
    const tailRight = new THREE.Box3();
    const tailLeftFallback = new THREE.Box3();
    const tailRightFallback = new THREE.Box3();
    const tailAll = new THREE.Box3();
    const v = new THREE.Vector3();
    const toLocal = new THREE.Matrix4();

    this.modelRoot.traverse(o => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const hasLamp = mats.some(m => m?.name === 'lamp');
      const hasTail = mats.some(m => m?.name === 'tail');
      if (!hasLamp && !hasTail) return;

      toLocal.copy(invRoot).multiply(o.matrixWorld);
      const pos = o.geometry.attributes.position;
      const step = Math.max(1, Math.floor(pos.count / 900));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(toLocal);
        if (hasLamp && v.z <= frontCutZ && v.y <= maxLampY) {
          headAll.expandByPoint(v);
          if (v.x < -0.08) headLeft.expandByPoint(v);
          else if (v.x > 0.08) headRight.expandByPoint(v);
        }
        if (hasTail && v.z >= rearCutZ && v.y <= maxLampY) {
          tailAll.expandByPoint(v);
          if (v.x < -0.08) {
            tailLeftFallback.expandByPoint(v);
            if (v.y >= minPrimaryTailY) tailLeft.expandByPoint(v);
          } else if (v.x > 0.08) {
            tailRightFallback.expandByPoint(v);
            if (v.y >= minPrimaryTailY) tailRight.expandByPoint(v);
          }
        }
      }
    });

    const centerOf = box => (box.isEmpty() ? null : box.getCenter(new THREE.Vector3()));
    return {
      headLeft: centerOf(headLeft),
      headRight: centerOf(headRight),
      headCenter: centerOf(headAll),
      tailLeft: centerOf(tailLeft) || centerOf(tailLeftFallback),
      tailRight: centerOf(tailRight) || centerOf(tailRightFallback),
      tailCenter: centerOf(tailAll),
    };
  }

  _rebuildLampRig() {
    this._clearLampRig();
    const measured = this._measureLampAnchors();
    const rig = computeVehicleLampRig(this.currentBounds, this._activeVariant, measured);
    this._activeHasLamps = rig.hasLamps;

    for (const spec of rig.headSpots) {
      const spot = new THREE.SpotLight(0xf2f7ff, 0, 26, 0.68, 0.92, 1.35);
      spot.position.set(spec.position.x, spec.position.y, spec.position.z);
      spot.target.position.set(spec.target.x, spec.target.y, spec.target.z);
      spot.castShadow = false;
      this.lampRigGroup.add(spot);
      this.lampRigGroup.add(spot.target);
      this._headSpotLights.push({ light: spot, spec });
    }

    for (const spec of rig.beams) {
      const cone = this._createHeadlightBeamCone(spec.length, spec.nearRadius, spec.farRadius);
      cone.position.set(spec.position.x, spec.position.y, spec.position.z);
      cone.rotation.x = -spec.pitchDownRad;
      this.lampRigGroup.add(cone);
      this._beamCones.push({ mesh: cone, spec });
    }

    for (const spec of rig.headGlows || []) {
      const sprite = this._createLampGlowSprite('head');
      sprite.position.set(spec.position.x, spec.position.y, spec.position.z);
      sprite.scale.set(spec.scaleX, spec.scaleY, 1);
      this.lampRigGroup.add(sprite);
      this._headGlowSprites.push({ sprite, spec });
    }

    for (const spec of rig.tailSpots) {
      const spot = new THREE.SpotLight(0xff1420, 0, 10, 0.85, 0.95, 1.55);
      spot.position.set(spec.position.x, spec.position.y, spec.position.z);
      spot.target.position.set(spec.target.x, spec.target.y, spec.target.z);
      spot.castShadow = false;
      this.lampRigGroup.add(spot);
      this.lampRigGroup.add(spot.target);
      this._tailSpotLights.push({ light: spot, spec });
    }

    for (const spec of rig.tailGlows || []) {
      const sprite = this._createLampGlowSprite('tail');
      sprite.position.set(spec.position.x, spec.position.y, spec.position.z);
      sprite.scale.set(spec.scaleX, spec.scaleY, 1);
      this.lampRigGroup.add(sprite);
      this._tailGlowSprites.push({ sprite, spec });
    }

    if (rig.taxiRoofGlow) {
      const pt = new THREE.PointLight(rig.taxiRoofGlow.color, 0, rig.taxiRoofGlow.distance, 1.8);
      pt.position.set(rig.taxiRoofGlow.position.x, rig.taxiRoofGlow.position.y, rig.taxiRoofGlow.position.z);
      this.lampRigGroup.add(pt);
      this._taxiRoofLight = pt;
    }

    this._applyLampState();
  }

  _applyLampState() {
    const preset = resolveVehicleLightingPreset(this.lightingPreset);
    const active = this.lampsEnabled && this._activeHasLamps;
    const lp = preset.lamps;
    const skipAmberEmissive = vehicleAmberIsNonEmissive(this._activeVariant);

    for (const mat of this._lampMaterials.head) {
      if (mat.emissive) mat.emissive.copy(active ? HEAD_EMISSIVE_COLOR : BLACK_COLOR);
      if ('emissiveIntensity' in mat) mat.emissiveIntensity = active ? Math.min(2.2, lp.headEmissive * 0.45) : 0;
      if (mat.toneMapped !== !active) {
        mat.toneMapped = !active;
        mat.needsUpdate = true;
      }
    }
    for (const mat of this._lampMaterials.tail) {
      if (mat.emissive) mat.emissive.copy(active ? TAIL_EMISSIVE_COLOR : BLACK_COLOR);
      if ('emissiveIntensity' in mat) mat.emissiveIntensity = active ? Math.min(1.55, lp.tailEmissive * 0.52) : 0;
      if (mat.toneMapped !== !active) {
        mat.toneMapped = !active;
        mat.needsUpdate = true;
      }
    }
    for (const mat of this._lampMaterials.amber) {
      const glowAmber = active && !skipAmberEmissive;
      if (mat.emissive) mat.emissive.copy(glowAmber ? AMBER_EMISSIVE_COLOR : BLACK_COLOR);
      if ('emissiveIntensity' in mat) mat.emissiveIntensity = glowAmber ? Math.min(1.6, lp.amberEmissive * 0.62) : 0;
      if (mat.toneMapped !== !glowAmber) {
        mat.toneMapped = !glowAmber;
        mat.needsUpdate = true;
      }
    }

    for (const item of this._headSpotLights) {
      const intensity = active ? lp.headSpotIntensity * item.spec.intensityScale : 0;
      item.light.intensity = intensity;
      item.light.distance = lp.headSpotDistance * item.spec.distanceScale;
      item.light.angle = lp.headSpotAngle * item.spec.angleScale;
      item.light.visible = intensity > 0.01;
    }

    for (const item of this._beamCones) {
      const opacity = active ? lp.beamOpacity * item.spec.opacityScale : 0;
      item.mesh.visible = opacity > 0.004;
      if (item.mesh.material?.uniforms?.uOpacity) {
        item.mesh.material.uniforms.uOpacity.value = opacity;
      }
    }

    for (const item of this._headGlowSprites) {
      const opacity = active ? (lp.headGlowOpacity ?? 0.8) * item.spec.opacityScale : 0;
      item.sprite.visible = opacity > 0.01;
      item.sprite.material.opacity = opacity;
    }

    for (const item of this._tailSpotLights) {
      const intensity = active ? lp.tailSpotIntensity * item.spec.intensityScale : 0;
      item.light.intensity = intensity;
      item.light.distance = lp.tailSpotDistance * item.spec.distanceScale;
      item.light.visible = intensity > 0.01;
    }

    for (const item of this._tailGlowSprites) {
      const opacity = active ? (lp.tailGlowOpacity ?? 0.75) * item.spec.opacityScale : 0;
      item.sprite.visible = opacity > 0.01;
      item.sprite.material.opacity = opacity;
    }

    if (this._taxiRoofLight) {
      const intensity = active ? lp.taxiRoofGlow : 0;
      this._taxiRoofLight.intensity = intensity;
      this._taxiRoofLight.visible = intensity > 0.01;
    }
  }

  _applyLighting() {
    const preset = resolveVehicleLightingPreset(this.lightingPreset);
    this.scene.background = new THREE.Color(preset.background);
    if (this.scene.fog) {
      this.scene.fog.color.setHex(preset.background);
      this.scene.fog.near = preset.fogNear;
      this.scene.fog.far = preset.fogFar;
    }
    this.renderer.toneMappingExposure = preset.exposure;
    this.scene.environmentIntensity = preset.environmentIntensity;

    this.hemiLight.color.setHex(preset.hemi.sky);
    this.hemiLight.groundColor.setHex(preset.hemi.ground);
    this.hemiLight.intensity = preset.hemi.intensity;

    this.keyLight.color.setHex(preset.key.color);
    this.keyLight.intensity = preset.key.intensity;

    this.fillLight.color.setHex(preset.fill.color);
    this.fillLight.intensity = preset.fill.intensity;
    this.fillLight.position.set(...preset.fill.position);

    this.rimLight.color.setHex(preset.rim.color);
    this.rimLight.intensity = preset.rim.intensity;
    this.rimLight.position.set(...preset.rim.position);

    this._stage.floorMat.color.setHex(preset.stage.floorColor);
    this._stage.floorMat.roughness = preset.stage.roughness;
    this._stage.floorMat.metalness = preset.stage.metalness;
    this._stage.outerRingMat.color.setHex(preset.stage.ringColor);
    this._stage.laneMat.opacity = preset.stage.roadMarkOpacity;
    this._stage.roadGroup.visible = this.roadVisible && this.motionMode === 'drive';
    this._stage.ringGroup.visible = this.roadVisible && this.motionMode !== 'drive';
    this._stage.floor.visible = this.roadVisible;

    this._applyLampState();
    this._updateKeyShadowFrustum();
  }

  _updateKeyShadowFrustum() {
    const preset = resolveVehicleLightingPreset(this.lightingPreset);
    const dir = computeKeyLightDirection(this.sunAzimuthDeg, preset.key.elevationDeg);
    const frustum = computeVehicleShadowFrustum(this.currentBounds, dir, {
      mapSize: this.shadowMapSize,
      distance: preset.key.distance,
    });
    this.keyLight.position.set(frustum.position.x, frustum.position.y, frustum.position.z);
    this.keyLight.target.position.set(frustum.target.x, frustum.target.y, frustum.target.z);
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

  _syncShadowUpdate() {
    if (this.shadowsEnabled) {
      if (this._shadowsDirty || !this.keyLight.shadow.map) {
        this.renderer.shadowMap.needsUpdate = true;
        this._shadowsDirty = false;
      }
    } else if (!this.keyLight.shadow.map) {
      // Prime depth map once so toggling shadows on later causes zero WebGL shader recompiles.
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  setShadowsEnabled(enabled) {
    this.shadowsEnabled = Boolean(enabled);
    // Keep renderer.shadowMap.enabled = true and keyLight.castShadow = true to avoid
    // shader recompiles; modulate shadow.intensity cleanly between 1.0 and 0.0.
    this.keyLight.shadow.intensity = this.shadowsEnabled ? 1.0 : 0.0;
    if (this.shadowsEnabled) this.markShadowsDirty();
  }

  setLightingPreset(presetId) {
    const preset = resolveVehicleLightingPreset(presetId);
    this.lightingPreset = preset.id;
    this._applyLighting();
    return preset;
  }

  setLampsEnabled(enabled) {
    this.lampsEnabled = Boolean(enabled);
    this._applyLampState();
    return this.lampsEnabled;
  }

  setSunAzimuth(deg) {
    const wrapped = ((Math.round(Number(deg)) % 360) + 360) % 360;
    this.sunAzimuthDeg = Number.isFinite(wrapped) ? wrapped : DEFAULT_SUN_AZIMUTH_DEG;
    this._updateKeyShadowFrustum();
    return this.sunAzimuthDeg;
  }

  setRoadVisible(visible) {
    this.roadVisible = Boolean(visible);
    this._stage.floor.visible = this.roadVisible;
    this._stage.roadGroup.visible = this.roadVisible && this.motionMode === 'drive';
    this._stage.ringGroup.visible = this.roadVisible && this.motionMode !== 'drive';
    this.markShadowsDirty();
  }

  setWireframe(enabled) {
    this._wireframe = Boolean(enabled);
    this.modelRoot.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m) m.wireframe = this._wireframe;
      }
    });
  }

  setMotionMode(mode) {
    const next = (mode === 'static' || mode === 'turntable' || mode === 'drive') ? mode : 'static';
    this.motionMode = next;
    if (next !== 'turntable') {
      this._turntableYaw = 0;
      this.turntableRoot.rotation.y = 0;
      this.markShadowsDirty();
    }
    this._stage.roadGroup.visible = this.roadVisible && next === 'drive';
    this._stage.ringGroup.visible = this.roadVisible && next !== 'drive';
    return next;
  }

  setMotionPaused(paused) {
    this.motionPaused = Boolean(paused);
    return this.motionPaused;
  }

  _applyFov() {
    const aspect = this.camera.aspect || 1;
    const base = this.baseFov;
    this.camera.fov = aspect < 1.08
      ? Math.min(Math.max(54, base), Math.round(base / Math.max(0.68, aspect)))
      : base;
    this.camera.updateProjectionMatrix();
  }

  setFov(fov) {
    this.baseFov = Math.max(18, Math.min(82, Number(fov) || 38));
    this._applyFov();
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.camera.aspect = w / h;
    this._applyFov();
    this.renderer.setSize(w, h, false);
  }

  _disposeCurrentModel() {
    this.modelRoot.traverse(o => {
      if (o.isMesh) {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m) continue;
          // Do not dispose shared cached rider atlas or current live plate texture prematurely
          if (m.map && m.map !== this._plateTexture && ![...this._riderAtlasCache.values()].includes(m.map)) {
            m.map.dispose?.();
          }
          m.dispose?.();
        }
      }
    });
    this.modelRoot.clear();
    this._axlePivots = [];
    this._lampMaterials = { head: [], tail: [], amber: [] };
    this._plateMaterials = [];
  }

  async _getRiderAtlas(url) {
    if (!url) return null;
    if (this._riderAtlasCache.has(url)) return this._riderAtlasCache.get(url);
    const tex = await this.textureLoader.loadAsync(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4);
    this._riderAtlasCache.set(url, tex);
    return tex;
  }

  async _fetchGlbBuffer(url, forceReload = false) {
    if (!forceReload && this._glbCache.has(url)) {
      return this._glbCache.get(url);
    }
    const resp = await fetch(url, forceReload ? { cache: 'no-store' } : undefined);
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    const buf = await resp.arrayBuffer();
    this._glbCache.set(url, buf);
    return buf;
  }

  /**
   * Apply variant paint overrides, 12-city bus liveries, and fresh city GA 36-2018 license plate
   * to the currently loaded model without reloading geometry.
   */
  applyAppearance({ variant, city, plateSeed }) {
    this._activeVariant = variant;
    this._activeCity = city;

    this.modelRoot.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.userData.baseHex === undefined && m.color) {
          m.userData.baseHex = m.color.getHex();
        }
        const overrideHex = paintForMaterial(variant, m.name, city);
        if (overrideHex !== undefined && m.color) {
          m.color.setHex(overrideHex);
        } else if (m.name !== 'plate' && m.userData.baseHex !== undefined && m.color) {
          m.color.setHex(m.userData.baseHex);
        }
      }
    });

    const plate = generateCityPlate(variant, city, plateSeed);
    this._lastPlateInfo = plate;
    if (plate && this._plateMaterials.length > 0) {
      if (!this._plateCanvas) {
        this._plateCanvas = document.createElement('canvas');
        this._plateCanvas.width = 512;
        this._plateCanvas.height = 160;
      }
      const ctx = this._plateCanvas.getContext('2d');
      if (ctx) {
        drawLicensePlate(
          ctx,
          this._plateCanvas.width,
          this._plateCanvas.height,
          plate.style,
          plate.code,
          plate.province,
          plate.cityLetter,
        );
      }
      if (!this._plateTexture) {
        this._plateTexture = new THREE.CanvasTexture(this._plateCanvas);
        this._plateTexture.colorSpace = THREE.SRGBColorSpace;
        this._plateTexture.flipY = false;
        this._plateTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4);
      } else {
        this._plateTexture.needsUpdate = true;
      }
      for (const m of this._plateMaterials) {
        m.map = this._plateTexture;
        m.color.setHex(0xffffff);
        m.roughness = 0.42;
        m.metalness = 0.08;
        m.needsUpdate = true;
      }
    }

    this._rebuildLampRig();
    this.markShadowsDirty();
    return plate;
  }

  /**
   * Load (or hot-update if body+tier is already resident) a vehicle GLB.
   */
  async loadVehicle({
    url,
    body,
    variant,
    city,
    tier,
    upAxis = 'Y',
    riderAtlasUrl = null,
    plateSeed = 1,
    forceReload = false,
  }) {
    const cacheKey = `${tier}:${body}:${url}`;
    if (!forceReload && this._loadedKey === cacheKey && this.modelRoot.children.length > 0) {
      const plate = this.applyAppearance({ variant, city, plateSeed });
      return {
        meta: this.currentMeta,
        plate,
        reusedGeometry: true,
      };
    }

    const buf = await this._fetchGlbBuffer(url, forceReload);
    const gltf = await this.loader.parseAsync(buf.slice(0), '');
    const riderAtlas = (tier !== 'ultra' && riderAtlasUrl)
      ? await this._getRiderAtlas(riderAtlasUrl)
      : null;

    this._disposeCurrentModel();
    this._loadedKey = cacheKey;
    this._activeTier = tier;
    this._activeVariant = variant;
    this._activeCity = city;

    const basisWrap = normalizeVehicleUpAxis(gltf.scene, upAxis);

    const headMats = new Set();
    const tailMats = new Set();
    const amberMats = new Set();
    const plateMats = new Set();
    const wheelPivots = [];
    let triangles = 0;
    let meshes = 0;

    // Collect named Ultra axle pivots (Axle0, Axle1, ...) and game-tier axle meshes
    const gameAxleMeshes = [];
    basisWrap.traverse(node => {
      if (/^Axle\d+$/i.test(node.name || '')) {
        const radius = Math.max(0.18, Math.abs(node.position.z || 0.34));
        wheelPivots.push({ node, radius });
      }
      if (!node.isMesh) return;
      meshes += 1;
      const geo = node.geometry;
      if (geo) {
        triangles += geo.index ? Math.round(geo.index.count / 3) : Math.round((geo.attributes.position?.count || 0) / 3);
      }

      const shadowCfg = classifyVehicleMeshShadow(node);
      node.castShadow = shadowCfg.castShadow;
      node.receiveShadow = shadowCfg.receiveShadow;

      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.userData.baseHex === undefined && m.color) {
          m.userData.baseHex = m.color.getHex();
        }
        m.wireframe = this._wireframe;
        if (m.name === 'rider' && riderAtlas) {
          m.map = riderAtlas;
          m.needsUpdate = true;
        } else if (m.name === 'plate') {
          plateMats.add(m);
        } else if (m.name === 'lamp') {
          headMats.add(m);
        } else if (m.name === 'tail') {
          tailMats.add(m);
        } else if (m.name === 'amber') {
          // Skip amber meshes that belong to wheel axle nodes (brake calipers on sedan/SUV)
          let p = node.parent;
          let inAxle = false;
          while (p) {
            if (/^Axle\d+$/i.test(p.name || '')) { inAxle = true; break; }
            p = p.parent;
          }
          if (!inAxle) amberMats.add(m);
        }
      }

      if (node.userData?.axle && typeof node.userData.axle.y === 'number') {
        gameAxleMeshes.push(node);
      }
    });

    // Reparent game-tier rolling meshes (moped-rider / bicycle-rider) around their axle pivot
    // so Drive mode smoothly rotates their wheels too.
    if (gameAxleMeshes.length > 0 && wheelPivots.length === 0) {
      const grouped = new Map();
      for (const mesh of gameAxleMeshes) {
        const key = `${mesh.userData.axle.y.toFixed(4)}:${mesh.userData.axle.radius.toFixed(4)}`;
        if (!grouped.has(key)) grouped.set(key, { axle: mesh.userData.axle, meshes: [] });
        grouped.get(key).meshes.push(mesh);
      }
      for (const { axle, meshes: groupMeshes } of grouped.values()) {
        const parent = groupMeshes[0].parent;
        const pivot = new THREE.Group();
        pivot.name = `GameAxle_${axle.y.toFixed(2)}`;
        pivot.position.set(0, axle.y, axle.radius);
        parent.add(pivot);
        for (const m of groupMeshes) {
          m.geometry.translate(0, -axle.y, -axle.radius);
          pivot.add(m);
        }
        wheelPivots.push({ node: pivot, radius: Math.max(0.18, axle.radius) });
      }
    }

    this._axlePivots = wheelPivots;
    this._lampMaterials = {
      head: [...headMats],
      tail: [...tailMats],
      amber: [...amberMats],
    };
    this._plateMaterials = [...plateMats];

    this.modelRoot.add(basisWrap);
    this.modelRoot.position.set(0, 0, 0);
    this.turntableRoot.updateMatrixWorld(true);

    // Seat tyre contact patch cleanly on Y = 0 and center horizontally on X/Z
    const rawBox = new THREE.Box3().setFromObject(this.modelRoot);
    if (!rawBox.isEmpty()) {
      const cx = (rawBox.min.x + rawBox.max.x) * 0.5;
      const cz = (rawBox.min.z + rawBox.max.z) * 0.5;
      this.modelRoot.position.set(-cx, -rawBox.min.y, -cz);
    }

    // Measure final turntable-local bounds with rotation reset temporarily
    const savedYaw = this.turntableRoot.rotation.y;
    this.turntableRoot.rotation.y = 0;
    this.turntableRoot.updateMatrixWorld(true);
    this.currentBounds = new THREE.Box3().setFromObject(this.modelRoot);
    this.turntableRoot.rotation.y = savedYaw;
    this.turntableRoot.updateMatrixWorld(true);

    this.currentMeta = {
      triangles,
      meshes,
      clips: (gltf.animations || []).map(a => a.name),
      upAxis,
    };

    this._updateStageScale();
    const plate = this.applyAppearance({ variant, city, plateSeed });
    this._updateKeyShadowFrustum();

    return {
      meta: this.currentMeta,
      plate,
      reusedGeometry: false,
    };
  }

  /**
   * Compute inspection camera eye & target in Y-up, -Z-forward vehicle coordinates.
   * Front of vehicle faces -Z; driver side is -X; rear is +Z.
   */
  getCameraPreset(presetName) {
    const b = this.currentBounds;
    const c = b.getCenter(new THREE.Vector3());
    const s = b.getSize(new THREE.Vector3());
    const span = Math.max(s.x, s.y, s.z, 1.8);
    const dist = Math.max(2.9, span * 1.48);

    switch (presetName) {
      case 'front-3q':
        return {
          eye: new THREE.Vector3(c.x - dist * 0.66, Math.max(1.18, s.y * 0.84 + dist * 0.14), c.z - dist * 0.82),
          target: new THREE.Vector3(c.x, c.y * 0.88, c.z - s.z * 0.04),
        };
      case 'rear-3q':
        return {
          eye: new THREE.Vector3(c.x + dist * 0.66, Math.max(1.22, s.y * 0.88 + dist * 0.14), c.z + dist * 0.82),
          target: new THREE.Vector3(c.x, c.y * 0.88, c.z + s.z * 0.04),
        };
      case 'side':
        return {
          eye: new THREE.Vector3(c.x - Math.max(3.2, s.z * 1.38 + 0.8), Math.max(0.92, c.y * 1.04), c.z),
          target: new THREE.Vector3(c.x, c.y * 0.94, c.z),
        };
      case 'front':
        return {
          eye: new THREE.Vector3(c.x, Math.max(0.95, s.y * 0.64), b.min.z - Math.max(2.2, Math.max(s.x, s.y) * 1.65)),
          target: new THREE.Vector3(c.x, s.y * 0.46, b.min.z + s.z * 0.12),
        };
      case 'rear':
        return {
          eye: new THREE.Vector3(c.x, Math.max(0.98, s.y * 0.66), b.max.z + Math.max(2.2, Math.max(s.x, s.y) * 1.65)),
          target: new THREE.Vector3(c.x, s.y * 0.48, b.max.z - s.z * 0.12),
        };
      case 'windshield': {
        const wsZ = b.min.z + s.z * 0.30;
        const wsY = b.min.y + s.y * 0.72;
        const closeDist = Math.max(1.55, s.x * 1.08);
        return {
          eye: new THREE.Vector3(c.x - closeDist * 0.62, wsY + Math.max(0.42, s.y * 0.24), wsZ - closeDist * 0.88),
          target: new THREE.Vector3(c.x, wsY - 0.05, wsZ + s.z * 0.04),
        };
      }
      case 'top':
        return {
          eye: new THREE.Vector3(c.x - 0.05, Math.max(4.6, span * 1.72), c.z - span * 0.38),
          target: new THREE.Vector3(c.x, c.y * 0.5, c.z),
        };
      default:
        return this.getCameraPreset('front-3q');
    }
  }

  flyToPreset(presetName, immediate = false) {
    if (this._turntableYaw !== 0) {
      this._turntableYaw = 0;
      this.turntableRoot.rotation.y = 0;
      this._lastShadowSpinYaw = 0;
      this.markShadowsDirty();
    }
    const { eye, target } = this.getCameraPreset(presetName);
    if (immediate) {
      this.camFlight = null;
      this._suppressSync = true;
      this.camera.position.copy(eye);
      this.controls.target.copy(target);
      this.controls.update();
      this._suppressSync = false;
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
    const baseSpeed = Math.min(12, Math.max(1.8, dist * 0.6));
    const speed = baseSpeed * (boost ? 2.4 : 1);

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
    if (!this.motionPaused) {
      if (this.motionMode === 'turntable') {
        this._turntableYaw = (this._turntableYaw + TURNTABLE_RAD_PER_SEC * dt) % (Math.PI * 2);
        this.turntableRoot.rotation.y = this._turntableYaw;
        if (Math.abs(this._turntableYaw - this._lastShadowSpinYaw) > 0.008) {
          this._lastShadowSpinYaw = this._turntableYaw;
          this.markShadowsDirty();
        }
      } else if (this.motionMode === 'drive') {
        const dist = DRIVE_SPEED_MPS * dt;
        for (const p of this._axlePivots) {
          p.node.rotation.x -= dist / p.radius;
        }
        this._roadScrollZ = (this._roadScrollZ + dist) % this._stage.dashSpacing;
        this._stage.dashGroup.position.z = this._roadScrollZ;
      }
    }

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

  getDebugState() {
    const activeHeadSpots = this._headSpotLights.filter(s => s.light.visible).length;
    const activeTailSpots = this._tailSpotLights.filter(s => s.light.visible).length;
    const activeBeams = this._beamCones.filter(b => b.mesh.visible).length;
    return {
      variant: this._activeVariant,
      city: this._activeCity,
      tier: this._activeTier,
      lighting: this.lightingPreset,
      lampsEnabled: this.lampsEnabled,
      hasLamps: this._activeHasLamps,
      shadowsEnabled: this.shadowsEnabled,
      shadowIntensity: this.keyLight.shadow.intensity,
      sunAzimuthDeg: this.sunAzimuthDeg,
      motionMode: this.motionMode,
      motionPaused: this.motionPaused,
      roadVisible: this.roadVisible,
      wireframe: this._wireframe,
      activeHeadSpots,
      activeTailSpots,
      activeBeams,
      taxiRoofGlowActive: Boolean(this._taxiRoofLight?.visible),
      axleCount: this._axlePivots.length,
      plate: this._lastPlateInfo,
      meta: this.currentMeta,
      bounds: {
        min: this.currentBounds.min.toArray(),
        max: this.currentBounds.max.toArray(),
      },
    };
  }
}
