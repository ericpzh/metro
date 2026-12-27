import * as T from 'three';
import {
  createAnimePersonMaterial,
  createAnimeOutlineMaterial,
  applyHairSwatchToMaterial,
  applyTintHexToMaterial,
  bakeAtlasForGltf,
} from './material.js';
import { hairColorByKey } from './generator.js';
import { AnimeContactRig } from './contact-rig.js';
import { GarmentContact } from './garment-contact.js';
import { HairContact } from './hair-contact.js';
import { fitBagGeometryToOutfit } from './bag-fit.js';
import { BagArmContact } from './bag-arm-pose.js';
import { BagContact } from './bag-contact.js';

export const ANIME_MESH_MAGIC = 0x4d504e41; // "ANPM"
export const ANIME_MESH_VERSION = 2;

/**
 * Parse a compact binary anime mesh (.mesh.bin) exported by AnimePeopleWebExporter.cs
 * into a right-handed Three.js BufferGeometry with 50-bone skinning attributes.
 */
export function parseAnimeMeshBinary(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const magic = view.getUint32(0, true);
  if (magic !== ANIME_MESH_MAGIC) {
    throw new Error(`Invalid anime mesh magic: 0x${magic.toString(16)}`);
  }
  const version = view.getUint32(4, true);
  if (version !== 1 && version !== ANIME_MESH_VERSION) {
    throw new Error(`Unsupported anime mesh version: ${version}`);
  }
  const vCount = view.getUint32(8, true);
  const iCount = view.getUint32(12, true);

  let offset = 16;
  const positions = new Float32Array(arrayBuffer, offset, vCount * 3);
  offset += vCount * 3 * 4;
  const normals = new Float32Array(arrayBuffer, offset, vCount * 3);
  offset += vCount * 3 * 4;
  const uv0 = new Float32Array(arrayBuffer, offset, vCount * 2);
  offset += vCount * 2 * 4;
  const uv1 = new Float32Array(arrayBuffer, offset, vCount * 2);
  offset += vCount * 2 * 4;
  const skinIdxBytes = new Uint8Array(arrayBuffer, offset, vCount * 4);
  offset += vCount * 4;
  const skinWeights = new Float32Array(arrayBuffer, offset, vCount * 4);
  offset += vCount * 4 * 4;
  const indices = new Uint32Array(arrayBuffer, offset, iCount);

  const skinIndices = new Uint16Array(vCount * 4);
  for (let i = 0; i < skinIdxBytes.length; i++) skinIndices[i] = skinIdxBytes[i];

  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new T.BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv0), 2));
  geometry.setAttribute('uv1', new T.BufferAttribute(new Float32Array(uv1), 2));
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(new Float32Array(skinWeights), 4));
  geometry.setIndex(new T.BufferAttribute(new Uint32Array(indices), 1));
  if (version === 2) {
    offset += iCount * 4;
    const frames = view.getUint32(offset, true);
    offset += 4;
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [];
    geometry.morphAttributes.normal = [];
    const stops = geometry.userData.drape = [];
    for (let f = 0; f < frames; f++) {
      stops.push(view.getFloat32(offset, true));
      offset += 4;
      const dp = new Float32Array(vCount * 3);
      const dn = new Float32Array(vCount * 3);
      for (;;) {
        const i = view.getInt32(offset, true);
        offset += 4;
        if (i === -1) break;
        if (i < 0 || i >= vCount) throw new Error('Skirt vertex outside mesh');
        dp.set(new Float32Array(arrayBuffer, offset, 3), i * 3);
        dn.set(new Float32Array(arrayBuffer, offset + 12, 3), i * 3);
        offset += 24;
      }
      geometry.morphAttributes.position.push(new T.BufferAttribute(dp, 3));
      geometry.morphAttributes.normal.push(new T.BufferAttribute(dn, 3));
    }
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export class AnimePeopleAssetStore {
  constructor(baseUrl = './anime-people/', { maxAnisotropy = 1, versions = null } = {}) {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.maxAnisotropy = Math.max(1, Number(maxAnisotropy) || 1);
    this.versions = versions || null;
    this.manifest = null;
    this.geometries = new Map();
    this.textures = new Map();
    this.clipBuffers = new Map();
    this.textureLoader = new T.TextureLoader();
  }

  setVersions(versions) {
    this.versions = versions && typeof versions === 'object' ? versions : null;
  }

  _urlFor(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    const v = this.versions?.[`anime-people/${clean}`];
    const base = `${this.baseUrl}${clean}`;
    return v ? `${base}?v=${encodeURIComponent(v)}` : base;
  }

  async loadManifest() {
    if (this.manifest) return this.manifest;
    const res = await fetch(this._urlFor('manifest.json'));
    if (!res.ok) throw new Error(`Failed to load anime-people manifest (${res.status})`);
    this.manifest = await res.json();
    return this.manifest;
  }

  async loadGeometry(relPath) {
    if (this.geometries.has(relPath)) return this.geometries.get(relPath);
    const promise = fetch(this._urlFor(relPath))
      .then(r => {
        if (!r.ok) throw new Error(`Failed to fetch mesh ${relPath} (${r.status})`);
        return r.arrayBuffer();
      })
      .then(buf => parseAnimeMeshBinary(buf));
    this.geometries.set(relPath, promise);
    return promise;
  }

  async loadGeometryUrl(url, { bustCache = false } = {}) {
    const cacheKey = `url:${url}`;
    if (!bustCache && this.geometries.has(cacheKey)) return this.geometries.get(cacheKey);
    const fetchUrl = bustCache ? `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}` : url;
    const promise = fetch(fetchUrl, { cache: bustCache ? 'no-store' : 'default' })
      .then(r => {
        if (!r.ok) throw new Error(`Failed to fetch mesh ${url} (${r.status})`);
        return r.arrayBuffer();
      })
      .then(buf => parseAnimeMeshBinary(buf));
    this.geometries.set(cacheKey, promise);
    return promise;
  }

  async loadTexture(relPath) {
    if (this.textures.has(relPath)) return this.textures.get(relPath);
    // Shipped Blender 5.3 character atlases (outfits, staff, per-cut hair, bags) are 2048x2048
    // with generous >=16 px UV padding; keep mipmaps off only for the legacy 256x64 hair ramp.
    const highRes = !String(relPath || '').endsWith('AnimeHairRamp.png');
    const promise = this._loadTextureAbsolute(this._urlFor(relPath), { highRes });
    this.textures.set(relPath, promise);
    return promise;
  }

  async loadTextureUrl(url, { bustCache = false } = {}) {
    const cacheKey = `url:${url}`;
    if (!bustCache && this.textures.has(cacheKey)) return this.textures.get(cacheKey);
    const fetchUrl = bustCache ? `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}` : url;
    const promise = this._loadTextureAbsolute(fetchUrl, { highRes: true });
    this.textures.set(cacheKey, promise);
    return promise;
  }

  _loadTextureAbsolute(fullUrl, { highRes = false } = {}) {
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        fullUrl,
        tex => {
          tex.flipY = false;
          // Critical: preserve raw sRGB pigment values and alpha = 0.5 hair mask!
          tex.colorSpace = T.NoColorSpace;
          tex.wrapS = T.ClampToEdgeWrapping;
          tex.wrapT = T.ClampToEdgeWrapping;
          if (highRes) {
            // Blender 2048x2048 atlases carry generous >=16 px UV padding; bilinear sharpest-mip
            // + 16x anisotropic filtering keeps stripes, seams, and cel lines razor-sharp without
            // trilinear k+1 mip softening.
            tex.generateMipmaps = true;
            tex.minFilter = T.LinearMipmapNearestFilter;
            tex.magFilter = T.LinearFilter;
            tex.anisotropy = this.maxAnisotropy;
          } else {
            // Legacy procedural atlases pack patches with a 2 px pad; disable mipmaps so
            // coarse mip levels do not bleed dark gutter pixels across face/garment seams.
            tex.generateMipmaps = false;
            tex.minFilter = T.LinearFilter;
            tex.magFilter = T.LinearFilter;
          }
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        err => reject(err instanceof Error ? err : new Error(`Failed to load texture ${fullUrl}`))
      );
    });
  }

  async loadClipBuffer(bodyKey) {
    if (this.clipBuffers.has(bodyKey)) return this.clipBuffers.get(bodyKey);
    const manifest = await this.loadManifest();
    const body = manifest.bodies.find(b => b.key === bodyKey);
    if (!body) throw new Error(`Unknown body: ${bodyKey}`);
    const promise = fetch(this._urlFor(body.clipsFile))
      .then(r => {
        if (!r.ok) throw new Error(`Failed to fetch clips ${body.clipsFile} (${r.status})`);
        return r.arrayBuffer();
      });
    this.clipBuffers.set(bodyKey, promise);
    return promise;
  }
}

const _qA = new T.Quaternion();
const _qB = new T.Quaternion();
const _qOut = new T.Quaternion();
const _qTmp = new T.Quaternion();
const _qLTh = new T.Quaternion();
const _qLLg = new T.Quaternion();
const _qRTh = new T.Quaternion();
const _qRLg = new T.Quaternion();
const _vTmp1 = new T.Vector3();
const _vTmp2 = new T.Vector3();
const _vTmp3 = new T.Vector3();
const _eSkirt = new T.Euler(0, 0, 0, 'YXZ');

const SKIRT_FRONT_BONE = 20;
const SKIRT_BACK_BONE = 21;
const SKIRT_BAND_COUNT = 6;
const SKIRT_OMEGA = 7.8; // Natural fabric gravity-pendulum frequency (rad/s) for retraction inertia
const SKIRT_ZETA = 0.80; // Smooth slightly-damped retraction without stiff snapping

function percentileSorted(arr, p) {
  if (!arr.length) return 0;
  arr.sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(arr.length - 1, Math.floor((arr.length - 1) * p)));
  return arr[idx];
}

function stepSkirtChannel(state, req, dt) {
  // Unilateral leg-to-cloth contact + gravity inertia:
  // 1) Leg must physically reach & push past the resting skirt before req > 0.
  // 2) While pushing (req >= pos), cloth rides flush on the leg immediately (zero poke-through).
  // 3) When the leg retracts (req < pos), cloth falls back smoothly under gravity + inertia,
  //    clamped >= req so the leg can never pierce the cloth on the way back.
  if (req >= state.pos) {
    const pushVel = dt > 1e-4 ? (req - state.pos) / dt : 0;
    state.pos = req;
    state.vel = Math.max(0, Math.min(2.2, pushVel * 0.22));
    return;
  }
  const acc = -SKIRT_OMEGA * SKIRT_OMEGA * state.pos - 2 * SKIRT_ZETA * SKIRT_OMEGA * state.vel;
  state.vel += acc * dt;
  state.pos += state.vel * dt;
  if (state.pos < req) {
    state.pos = req;
    if (state.vel < 0) state.vel = 0;
  }
  if (state.pos < 1e-4 && req <= 1e-4 && Math.abs(state.vel) < 1e-3) {
    state.pos = 0;
    state.vel = 0;
  }
}

/**
 * Interactive 3D Anime Person actor composed of a shared 50-bone skeleton plus
 * modular Body/Outfit, Hair, and optional Bag SkinnedMeshes with cel shading & outline.
 */
export class AnimeCharacterRig {
  constructor(store) {
    this.store = store;
    this.root = new T.Group();
    this.root.name = 'AnimePerson';
    this.bodyKey = null;
    this.bodyDef = null;
    this.bones = [];
    this.bindPositions = [];
    this.skeleton = null;
    this.skeletonHelper = null;
    this.contactRig = null;
    this.clipBuffer = null;
    this.clipMap = new Map();
    this.currentSpec = null;
    this.showOutline = true;
    this.showSkeleton = false;

    this.bodyMat = createAnimePersonMaterial();
    this.hairMat = createAnimePersonMaterial();
    this.bagMat = createAnimePersonMaterial();
    this.bodyOutlineMat = createAnimeOutlineMaterial();
    this.hairOutlineMat = createAnimeOutlineMaterial();
    this.bagOutlineMat = createAnimeOutlineMaterial();

    this.bodyMesh = null;
    this.bodyOutline = null;
    this.hairMesh = null;
    this.hairOutline = null;
    this.bagMesh = null;
    this.bagOutline = null;
    this._ownedBagGeo = null;
    this._applyToken = 0;
    this._skirtProfile = null;
    this._skirtState = null;
  }

  _clearMeshes() {
    this.garmentContact?.dispose();
    this.garmentContact = null;
    this.hairContact?.geometry.dispose();
    this.hairContact = null;
    this.bagArmContact = null;
    this.bagContact = null;
    for (const m of [this.bodyMesh, this.bodyOutline, this.hairMesh, this.hairOutline, this.bagMesh, this.bagOutline]) {
      if (m) this.root.remove(m);
    }
    if (this._ownedBagGeo) {
      this._ownedBagGeo.dispose();
      this._ownedBagGeo = null;
    }
    this.bodyMesh = this.bodyOutline = this.hairMesh = this.hairOutline = this.bagMesh = this.bagOutline = null;
    this._skirtProfile = null;
    this._skirtState = null;
  }

  _clearRig() {
    this.contactRig?.dispose();
    this._clearMeshes();
    if (this.skeletonHelper) {
      this.skeletonHelper.dispose();
      this.skeletonHelper = null;
    }
    if (this.bones.length && this.bones[0].parent === this.root) {
      this.root.remove(this.bones[0]);
    }
    this.bones = [];
    this.bindPositions = [];
    this.skeleton = null;
    this.contactRig = null;
    this.bodyKey = null;
    this.bodyDef = null;
    this.clipBuffer = null;
    this.clipMap.clear();
  }

  async _ensureBody(bodyKey, scene) {
    if (this.bodyKey === bodyKey && this.skeleton) return;
    const manifest = await this.store.loadManifest();
    const bodyDef = manifest.bodies.find(b => b.key === bodyKey);
    if (!bodyDef) throw new Error(`Unknown body: ${bodyKey}`);

    const clipBuffer = await this.store.loadClipBuffer(bodyKey);
    this._clearRig();

    this.bodyKey = bodyKey;
    this.bodyDef = bodyDef;
    this.clipBuffer = clipBuffer;
    this.clipMap.clear();
    for (const c of bodyDef.clips) this.clipMap.set(c.name, c);

    this.bones = bodyDef.bones.map(b => {
      const bone = new T.Bone();
      bone.name = b.name;
      bone.position.set(b.pos[0], b.pos[1], b.pos[2]);
      return bone;
    });
    this.bindPositions = bodyDef.bones.map(b => new T.Vector3(b.pos[0], b.pos[1], b.pos[2]));

    for (let i = 0; i < bodyDef.bones.length; i++) {
      const parentIdx = bodyDef.bones[i].parent;
      if (parentIdx < 0) this.root.add(this.bones[i]);
      else this.bones[parentIdx].add(this.bones[i]);
    }

    // Compute pure rig-local bindInverses at origin so Side-by-Side (±0.46 m) or moving-root
    // positions never leak into boneInverses when switching bodies mid-session.
    const savedPos = this.root.position.clone();
    const savedRot = this.root.rotation.clone();
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
    this.skeleton = new T.Skeleton(this.bones);
    this.bindInverses = this.skeleton.boneInverses.map(m => m.clone());
    this.root.position.copy(savedPos);
    this.root.rotation.copy(savedRot);
    this.root.updateMatrixWorld(true);
    this.contactRig = new AnimeContactRig(this.root, this.bones);

    this.skeletonHelper = new T.SkeletonHelper(this.bones[0]);
    this.skeletonHelper.visible = this.showSkeleton;
    if (scene) scene.add(this.skeletonHelper);
  }

  _makeSkinned(geometry, material, name, castShadow = true) {
    const mesh = new T.SkinnedMesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    // Always pass explicit identity bindMatrix so Three.js never calls
    // skeleton.calculateInverses() while the bones are posed mid-animation.
    if (this.bindInverses) {
      for (let i = 0; i < this.bindInverses.length; i++) {
        this.skeleton.boneInverses[i].copy(this.bindInverses[i]);
      }
    }
    mesh.bind(this.skeleton, new T.Matrix4());
    this.root.add(mesh);
    return mesh;
  }

  async applySpec(spec, scene = null, overrides = null) {
    const token = ++this._applyToken;
    const manifest = await this.store.loadManifest();
    await this._ensureBody(spec.body, scene);
    if (token !== this._applyToken) return;

    // Resolve body mesh + atlas
    let bodyMeshRel, bodyAtlasRel;
    if (spec.type === 'staff') {
      const entry = manifest.staffCities[spec.city]?.[spec.role]?.[spec.body];
      if (!entry) throw new Error(`Missing staff uniform ${spec.city}/${spec.role}/${spec.body}`);
      bodyMeshRel = manifest.staffMeshes[entry.meshIndex];
      bodyAtlasRel = entry.atlas;
    } else {
      const entry = manifest.outfitMeshes.find(o => o.body === spec.body && o.outfitId === spec.outfitId)
        || (overrides?.outfitMeshUrl
          ? manifest.outfitMeshes.find(o => o.body === spec.body && o.outfitId === 'tee-shorts')
          : null);
      if (!entry && !overrides?.outfitMeshUrl) throw new Error(`Missing outfit ${spec.body}/${spec.outfitId}`);
      bodyMeshRel = entry?.mesh ?? null;
      bodyAtlasRel = entry?.atlas ?? null;
    }

    // Resolve hair mesh (prefer hatCompressed when requested)
    let hairEntry = manifest.hairs.find(
      h => h.body === spec.body && h.cutIndex === spec.cutIndex && h.hatCompressed === Boolean(spec.hatCompressed)
    );
    if (!hairEntry) {
      hairEntry = manifest.hairs.find(
        h => h.body === spec.body && h.cutIndex === spec.cutIndex && !h.hatCompressed
      );
    }

    // Resolve optional bag mesh
    const bagEntry = spec.type === 'passenger' && spec.bagId && spec.bagId !== 'none'
      ? manifest.bagMeshes.find(b => b.body === spec.body && b.bagId === spec.bagId)
      : null;

    const bust = Boolean(overrides?.bustCache);
    // Load everything in parallel (applying optional staged Blender candidate overrides)
    const [bodyGeo, bodyTex, hairGeo, hairTex, bagGeo, bagTex] = await Promise.all([
      overrides?.outfitMeshUrl
        ? this.store.loadGeometryUrl(overrides.outfitMeshUrl, { bustCache: bust })
        : this.store.loadGeometry(bodyMeshRel),
      overrides?.outfitAtlasUrl
        ? this.store.loadTextureUrl(overrides.outfitAtlasUrl, { bustCache: bust })
        : this.store.loadTexture(bodyAtlasRel),
      overrides?.hairMeshUrl
        ? this.store.loadGeometryUrl(overrides.hairMeshUrl, { bustCache: bust })
        : (hairEntry ? this.store.loadGeometry(hairEntry.mesh) : Promise.resolve(null)),
      overrides?.hairAtlasUrl
        ? this.store.loadTextureUrl(overrides.hairAtlasUrl, { bustCache: bust })
        : this.store.loadTexture(hairEntry?.atlas || manifest.sharedTextures.hairRamp),
      bagEntry ? this.store.loadGeometry(bagEntry.mesh) : Promise.resolve(null),
      bagEntry ? this.store.loadTexture(manifest.sharedTextures.bagAtlas) : Promise.resolve(null),
    ]);
    if (token !== this._applyToken) return;

    this._clearMeshes();

    const swatch = hairColorByKey(manifest, spec.hairColor);
    for (const m of [this.bodyMat, this.bodyOutlineMat]) {
      m.uniforms.uAtlas.value = bodyTex;
      applyHairSwatchToMaterial(m, swatch);
      applyTintHexToMaterial(m, '#ffffff');
    }

    for (const m of [this.hairMat, this.hairOutlineMat]) {
      m.uniforms.uAtlas.value = hairTex;
      applyHairSwatchToMaterial(m, swatch);
      applyTintHexToMaterial(m, '#ffffff');
    }

    this._skirtProfile = this._analyzeSkirtGeometry(bodyGeo);
    this.garmentContact = new GarmentContact(bodyGeo, this.skeleton, this.bindPositions[0].y, this._skirtProfile);
    const fittedBody = this.garmentContact?.geometry ?? bodyGeo;
    this.bodyMesh = this._makeSkinned(fittedBody, this.bodyMat, 'AnimeBody', true);
    this.bodyOutline = this._makeSkinned(fittedBody, this.bodyOutlineMat, 'AnimeBodyOutline', false);
    this.bodyOutline.visible = this.showOutline;
    this._skirtState = this._skirtProfile ? this._createSkirtState() : null;

    if (hairGeo) {
      this.hairContact = new HairContact(hairGeo, fittedBody, this.skeleton,
        spec.hatCompressed, this.bodyDef.baseHeightMetres);
      this.root.updateMatrixWorld(true);
      this.hairContact.update();
      const fittedHair = this.hairContact?.geometry ?? hairGeo;
      this.hairMesh = this._makeSkinned(fittedHair, this.hairMat, 'AnimeHair', true);
      this.hairOutline = this._makeSkinned(fittedHair, this.hairOutlineMat, 'AnimeHairOutline', false);
      this.hairOutline.visible = this.showOutline;
    }

    if (bagGeo && bagTex) {
      for (const m of [this.bagMat, this.bagOutlineMat]) {
        m.uniforms.uAtlas.value = bagTex;
        applyHairSwatchToMaterial(m, null);
        applyTintHexToMaterial(m, spec.bagColorHex ?? '#ffffff');
      }
      let finalBagGeo = bagGeo;
      if (overrides?.outfitMeshUrl || spec.type === 'passenger') {
        finalBagGeo = fitBagGeometryToOutfit(bagGeo, bodyGeo, spec.bagId, this.bones, this.bindPositions);
        this._ownedBagGeo = finalBagGeo;
      }
      finalBagGeo.setAttribute('clothLayer', new T.BufferAttribute(new Float32Array(finalBagGeo.attributes.position.count).fill(4), 1));
      this.bagMesh = this._makeSkinned(finalBagGeo, this.bagMat, 'AnimeBag', true);
      this.bagOutline = this._makeSkinned(finalBagGeo, this.bagOutlineMat, 'AnimeBagOutline', false);
      this.bagOutline.visible = this.showOutline;
      this.bagArmContact = new BagArmContact(fittedBody, finalBagGeo, spec.bagId, this.skeleton, this.bindPositions[0].y);
      if (finalBagGeo.userData.bagFitMeta?.strapRings) {
        this.bagContact = new BagContact(this.garmentContact, finalBagGeo, this.bagArmContact.side);
      }
    }

    this.currentSpec = { ...spec };
  }

  setShowOutline(visible) {
    this.showOutline = Boolean(visible);
    if (this.bodyOutline) this.bodyOutline.visible = this.showOutline;
    if (this.hairOutline) this.hairOutline.visible = this.showOutline;
    if (this.bagOutline) this.bagOutline.visible = this.showOutline;
  }

  setShowSkeleton(visible) {
    this.showSkeleton = Boolean(visible);
    if (this.skeletonHelper) this.skeletonHelper.visible = this.showSkeleton;
  }

  clipDuration(clipName) {
    return this.clipMap.get(clipName)?.duration ?? 1.12;
  }

  clipIsLoop(clipName) {
    return Boolean(this.clipMap.get(clipName)?.loop);
  }

  _samplePoseIntoBones(meta, time, blend = 1) {
    const duration = meta.duration;
    const t = meta.loop
      ? (((time % duration) + duration) % duration)
      : Math.max(0, Math.min(duration, time));

    const clipBones = this.store.manifest.clipBoneCount;
    const strideFloats = 3 + clipBones * 4;
    const floats = new Float32Array(this.clipBuffer, meta.byteOffset, meta.byteLength / 4);

    const exactFrame = (t / duration) * meta.steps;
    const f0 = Math.min(meta.steps, Math.floor(exactFrame));
    const f1 = Math.min(meta.steps, f0 + 1);
    const alpha = exactFrame - f0;

    const base0 = f0 * strideFloats;
    const base1 = f1 * strideFloats;

    const hx = floats[base0] + (floats[base1] - floats[base0]) * alpha;
    const hy = floats[base0 + 1] + (floats[base1 + 1] - floats[base0 + 1]) * alpha;
    const hz = floats[base0 + 2] + (floats[base1 + 2] - floats[base0 + 2]) * alpha;
    if (blend >= 1) {
      this.bones[0].position.set(hx, hy, hz);
    } else {
      _vTmp1.set(hx, hy, hz);
      this.bones[0].position.lerp(_vTmp1, blend);
    }

    for (let b = 0; b < clipBones; b++) {
      const o0 = base0 + 3 + b * 4;
      const o1 = base1 + 3 + b * 4;
      _qA.set(floats[o0], floats[o0 + 1], floats[o0 + 2], floats[o0 + 3]);
      _qB.set(floats[o1], floats[o1 + 1], floats[o1 + 2], floats[o1 + 3]);
      _qOut.copy(_qA).slerp(_qB, alpha);
      if (blend >= 1) {
        this.bones[b].quaternion.copy(_qOut);
      } else {
        this.bones[b].quaternion.slerp(_qOut, blend);
      }
    }

    return { t, floats, strideFloats };
  }

  sampleClip(clipName, time, contact = null) {
    if (!this.clipBuffer || !this.bones.length) return { t: 0, duration: 1 };
    const meta = this.clipMap.get(clipName) ?? this.bodyDef.clips[0];
    if (!meta) return { t: 0, duration: 1 };

    const duration = meta.duration;
    const t = meta.loop
      ? (((time % duration) + duration) % duration)
      : Math.max(0, Math.min(duration, time));

    const clipBones = this.store.manifest.clipBoneCount;

    // Reset non-hip positions and finger rotations to bind pose
    for (let i = 1; i < this.bones.length; i++) {
      this.bones[i].position.copy(this.bindPositions[i]);
    }
    for (let i = clipBones; i < this.bones.length; i++) {
      this.bones[i].quaternion.identity();
    }

    let poseMeta = meta;
    let poseSample;
    if (contact && Number.isFinite(contact.walkWeight)) {
      const walkWeight = T.MathUtils.clamp(contact.walkWeight, 0, 1);
      const idleMeta = this.clipMap.get('Idle') ?? meta;
      const walkMeta = this.clipMap.get('Walk') ?? meta;
      if (walkWeight <= 1e-4) {
        poseMeta = idleMeta;
        poseSample = this._samplePoseIntoBones(idleMeta, 0, 1);
      } else if (walkWeight >= 1 - 1e-4) {
        poseMeta = walkMeta;
        poseSample = this._samplePoseIntoBones(walkMeta, contact.walkTime ?? 0, 1);
      } else {
        this._samplePoseIntoBones(idleMeta, 0, 1);
        poseMeta = walkMeta;
        poseSample = this._samplePoseIntoBones(walkMeta, contact.walkTime ?? 0, walkWeight);
      }
    } else {
      poseSample = this._samplePoseIntoBones(meta, t, 1);
    }

    this.root.updateMatrixWorld(true);

    const poseName = poseMeta.name;
    // Free swings yield to clothing before IK takes ownership of targeted hands.
    const stairs = contact?.mode === 'stairs';
    // Passengers shift weight with both hands down. Staff use a frozen
    // Wait sample too, but their work targets own the arms.
    const waiting = /^(Wait|Queue)(_|$)/.test(poseName) && contact?.mode !== 'staff-work';
    const neutral = waiting || poseName === 'Idle' || poseName.startsWith('Walk');
    const freeSwing = this.garmentContact && (stairs || neutral);
    // Stair IK changes both knees and the pelvis after the walking sample.
    if (stairs) this.contactRig.applyStairs(contact);
    if (freeSwing) {
      this.garmentContact.fit(this.contactRig, stairs);
      if (this._skirtProfile) {
        this._clearSkirtSwing(this.contactRig.left);
        this._clearSkirtSwing(this.contactRig.right);
      }
    } else {
      this.garmentContact?.reset();
    }

    // Apply Unity's live AnimeContactRig / StationStaffWorkPoser layer (28 finger bones + wrist orient + 2-bone IK).
    if (this.contactRig) {
      this.contactRig.hidePayment();
      if (contact?.mode === 'office-typing') {
        this.contactRig.applyOfficeTyping(contact.time ?? time, contact.task ?? 'office');
      } else if (contact?.mode === 'staff-work') {
        this.contactRig.applyStaffWork(contact.task, contact.time ?? time);
      } else if (!stairs) {
        this.contactRig.apply(contact, neutral);
      }
    }

    // Keep the relaxed arm outside the bag and strap through the stride.
    this.bagContact?.fit(freeSwing);
    this.bagArmContact?.fit(this.contactRig, poseName, contact);

    const isWash = /^Wash/.test(poseName);
    const held = /^(?:handbag|purse)-(left|right)$/.exec(this.currentSpec?.bagId);
    if (isWash && this.contactRig) {
      this.contactRig.applyWash(poseName);
    } else if (held && this.contactRig) {
      const hand = this.contactRig[held[1]];
      if (!(contact?.amount > 0 && contact.side === hand.side && contact.mode !== 'stairs')) {
        hand.grip();
        hand.wrist.updateWorldMatrix(false, true);
      }
    }
    if (freeSwing) this.garmentContact.clearHands(this.contactRig, contact);
    const seated = this.garmentContact && /^(Sit|Toilet)/.test(poseName);
    if (this._skirtProfile && !freeSwing && !seated) {
      const seatHandledByMorph = Boolean(this.bodyMesh?.geometry.userData.drape) && /^(Sit|Toilet)/.test(poseName);
      if (!seatHandledByMorph) {
        this._solveSkirtContactPhysics(poseMeta, poseSample.floats, poseSample.strideFloats, poseSample.t);
      }
    }
    if (this.bodyMesh?.geometry.userData.drape) this._seatSkirt(poseName);
    if (seated) {
      this.root.updateMatrixWorld(true);
      this.garmentContact.sit(this.bodyMesh, poseName, contact, held ? this.bagArmContact?.side : null);
    }
    // Seated bag contact physics (side bags lean inward on bench surface; handheld bags rest
    // cleanly beside the outer thigh/skirt on the bench with handle locked in curled grip).
    this.bagArmContact?.fitSeated(this.root, this.contactRig, poseName, this.bodyMesh, contact);
    if (seated) {
      this.root.updateMatrixWorld(true);
      this.garmentContact.finishSit(this.bodyMesh);
    }
    this.bagArmContact?.fitWash(this.root, poseName);
    if (this.hairContact) {
      this.root.updateMatrixWorld(true);
      this.hairContact.update();
    }
    return { t, duration, loop: meta.loop };
  }

  /**
   * Layer-5 bag surface clearance for layered Blender Phase 2/3 outerwear (coats, hoodies, scarves):
   * delegates to bag-fit.js for smooth outfit-conforming straps and finger-cradled handbag handles.
   */
  _fitBagGeometryToOutfit(bagGeo, bodyGeo, bagId) {
    return fitBagGeometryToOutfit(bagGeo, bodyGeo, bagId, this.bones, this.bindPositions);
  }

  _createSkirtState() {
    return {
      clipName: null,
      lastTime: -1,
      fl: { pos: 0, vel: 0 },
      fr: { pos: 0, vel: 0 },
      bl: { pos: 0, vel: 0 },
      br: { pos: 0, vel: 0 },
    };
  }

  _clearSkirtSwing({ side, arm, wrist }) {
    // Work in hips space so turning the scene or leaning the chest preserves clearance.
    const hips = this.bones[0];
    const shoulder = hips.worldToLocal(_vTmp1.setFromMatrixPosition(arm.matrixWorld));
    const palm = hips.worldToLocal(_vTmp2.setFromMatrixPosition(wrist.matrixWorld));
    const { skirtHalfWidth } = this._skirtProfile;
    // Scale the thumb allowance with the forearm. Child hands are proportionally
    // larger than their leg length suggests. Relax the swing past the skirt front.
    const margin = 0.20 * wrist.position.length();
    const target = skirtHalfWidth + margin * (1 - 0.65 * T.MathUtils.smoothstep(
      Math.abs(palm.z), 0.45 * skirtHalfWidth, skirtHalfWidth,
    ));
    if (side * palm.x >= target || palm.y > 0) return;
    const reach = shoulder.y - palm.y;
    const dx = side * (palm.x - shoulder.x);
    const angle = Math.asin(T.MathUtils.clamp((target - side * shoulder.x) / Math.hypot(dx, reach), -1, 1))
      - Math.atan2(dx, reach);
    const axis = _vTmp3.set(0, 0, 1).applyQuaternion(_qTmp.copy(this.bones[1].quaternion).invert());
    arm.quaternion.premultiply(_qTmp.setFromAxisAngle(axis, side * T.MathUtils.clamp(angle, 0, 0.25)));
    arm.updateMatrixWorld(true);
  }

  _analyzeSkirtGeometry(geo) {
    if (!geo || this.bindPositions.length < 22) return null;
    const pos = geo.getAttribute('position');
    const si = geo.getAttribute('skinIndex');
    const sw = geo.getAttribute('skinWeight');
    if (!pos || !si || !sw) return null;

    const hipY = this.bindPositions[0].y;
    const s = hipY / 0.972;
    const sfY = hipY + this.bindPositions[SKIRT_FRONT_BONE].y;
    const sbY = hipY + this.bindPositions[SKIRT_BACK_BONE].y;
    const pThL = this.bindPositions[5];
    const pKnRel = this.bindPositions[6];
    const pFtRel = this.bindPositions[7];
    const thighLen = pKnRel.length();
    const shinLen = pFtRel.length();

    // 1. Detect whether this garment actually uses SkirtFront / SkirtBack bones
    let skirtCount = 0;
    let yMin = Infinity;
    let yMax = -Infinity;
    const skirtVerts = [];
    let skirtHalfWidth = 0;
    const siArr = si.array;
    const swArr = sw.array;
    const posArr = pos.array;
    for (let i = 0; i < pos.count; i++) {
      let wSF = 0;
      let wSB = 0;
      const base4 = i * 4;
      for (let k = 0; k < 4; k++) {
        const b = siArr[base4 + k];
        const w = swArr[base4 + k];
        if (b === SKIRT_FRONT_BONE) wSF += w;
        else if (b === SKIRT_BACK_BONE) wSB += w;
      }
      if (wSF + wSB >= 0.16) {
        const vx = posArr[i * 3];
        const vy = posArr[i * 3 + 1];
        const vz = posArr[i * 3 + 2];
        // Only the waist-to-fingertip span matters, even for a floor-length skirt.
        if (vy >= hipY - 0.30 * s && vy < hipY) skirtHalfWidth = Math.max(skirtHalfWidth, Math.abs(vx));
        skirtCount++;
        if (vy < yMin) yMin = vy;
        if (vy > yMax) yMax = vy;
        skirtVerts.push(vx, vy, vz, wSF, wSB);
      }
    }
    if (skirtCount < 24 || yMin >= hipY - 0.04 * s) return null;

    const topY = Math.min(yMax, hipY - 0.02 * s);
    const botY = yMin;
    const spanY = Math.max(0.08 * s, topY - botY);

    // 2. Measure actual rest-pose leg front/back radii along the leg from mesh vertices
    //    so contact adapts cleanly to woman/girl/man/boy and bare legs vs jeans under a coat!
    const legBands = Array.from({ length: SKIRT_BAND_COUNT }, () => ({ f: [], b: [] }));
    const hipTopWorldY = hipY + pThL.y;
    for (let i = 0; i < pos.count; i++) {
      const base4 = i * 4;
      let wLeg = 0;
      for (let k = 0; k < 4; k++) {
        const b = siArr[base4 + k];
        if (b === 5 || b === 6 || b === 8 || b === 9) wLeg += swArr[base4 + k];
      }
      if (wLeg < 0.45) continue;
      const vy = posArr[i * 3 + 1];
      if (vy < botY - 0.05 * s || vy > topY + 0.04 * s) continue;
      const vz = posArr[i * 3 + 2];
      const bi = Math.max(0, Math.min(SKIRT_BAND_COUNT - 1, Math.floor(((topY - vy) / spanY) * SKIRT_BAND_COUNT)));
      if (vz >= 0) legBands[bi].f.push(vz);
      else legBands[bi].b.push(-vz);
    }

    // 3. Bucket skirt vertices into SKIRT_BAND_COUNT vertical bands to get exact front/back rest clearance
    //    Sample strictly across the thigh swing corridor (|x| <= 0.10*s) and exclude inner lining / side
    //    seams so rest clearance measures the actual skirt curtain in front of and behind the legs.
    const bands = [];
    const xEffFrontVals = [];
    const xEffBackVals = [];
    for (let bi = 0; bi < SKIRT_BAND_COUNT; bi++) {
      const hi = topY - (bi / SKIRT_BAND_COUNT) * spanY;
      const lo = topY - ((bi + 1) / SKIRT_BAND_COUNT) * spanY;
      const midY = 0.5 * (hi + lo);
      const zFLeft = [];
      const zFRight = [];
      const zBLeft = [];
      const zBRight = [];
      let wSFSum = 0, wSFCnt = 0;
      let wSBSum = 0, wSBCnt = 0;

      for (let p = 0; p < skirtVerts.length; p += 5) {
        const vx = skirtVerts[p];
        const vy = skirtVerts[p + 1];
        if (vy > hi + 0.014 * s || vy < lo - 0.014 * s) continue;
        const vz = skirtVerts[p + 2];
        const wSF = skirtVerts[p + 3];
        const wSB = skirtVerts[p + 4];
        const ax = Math.abs(vx);
        if (wSF >= 0.30 && vz > 0.068 * s && ax >= 0.062 * s && ax <= 0.125 * s) {
          if (vx > 0) zFLeft.push(vz);
          else zFRight.push(vz);
          wSFSum += wSF;
          wSFCnt++;
          if (bi >= SKIRT_BAND_COUNT - 2) xEffFrontVals.push(ax);
        }
        if (wSB >= 0.30 && vz < -0.068 * s && ax >= 0.062 * s && ax <= 0.125 * s) {
          if (vx > 0) zBLeft.push(vz);
          else zBRight.push(vz);
          wSBSum += wSB;
          wSBCnt++;
          if (bi >= SKIRT_BAND_COUNT - 2) xEffBackVals.push(ax);
        }
      }

      const defaultRF = T.MathUtils.lerp(0.072 * s, 0.052 * s, (bi + 0.5) / SKIRT_BAND_COUNT);
      const defaultRB = T.MathUtils.lerp(0.078 * s, 0.054 * s, (bi + 0.5) / SKIRT_BAND_COUNT);
      const rLegFront = legBands[bi].f.length >= 4 ? Math.min(0.095 * s, percentileSorted(legBands[bi].f, 0.96)) : defaultRF;
      const rLegBack = legBands[bi].b.length >= 4 ? Math.min(0.102 * s, percentileSorted(legBands[bi].b, 0.96)) : defaultRB;
      const avgWSF = wSFCnt ? (wSFSum / wSFCnt) : 0;
      const avgWSB = wSBCnt ? (wSBSum / wSBCnt) : 0;

      bands.push({
        y: midY,
        dyHip: midY - hipY,
        // Per-side curtain coverage so open-slit skirts (e.g. sage-stone left slit) NEVER kick out
        // into empty air when the exposed leg swings forward through the slit!
        hasFrontL: zFLeft.length >= 3 && avgWSF >= 0.38,
        zFrontRestL: zFLeft.length >= 3 ? percentileSorted(zFLeft, 0.50) : 0.12 * s,
        hasFrontR: zFRight.length >= 3 && avgWSF >= 0.38,
        zFrontRestR: zFRight.length >= 3 ? percentileSorted(zFRight, 0.50) : 0.12 * s,
        wSF: Math.max(0.38, avgWSF),
        hasBackL: zBLeft.length >= 3 && avgWSB >= 0.38,
        zBackRestL: zBLeft.length >= 3 ? percentileSorted(zBLeft, 0.50) : -0.12 * s,
        hasBackR: zBRight.length >= 3 && avgWSB >= 0.38,
        zBackRestR: zBRight.length >= 3 ? percentileSorted(zBRight, 0.50) : -0.12 * s,
        wSB: Math.max(0.38, avgWSB),
        rLegFront,
        rLegBack,
      });
    }

    const hemY = botY;
    // Inner-front thigh crest (~0.048*s) where advancing knee/shin first contacts the skirt curtain
    const xEffFront = 0.048 * s;
    const xEffBack = 0.052 * s;
    const leverHemFront = Math.max(0.14 * s, (sfY - hemY) * (bands[bands.length - 1]?.wSF ?? 0.88));
    const leverHemBack = Math.max(0.14 * s, (sbY - hemY) * (bands[bands.length - 1]?.wSB ?? 0.88));

    return {
      s,
      hipY,
      hipTopWorldY,
      skirtHalfWidth,
      sfY,
      sbY,
      hemY,
      thighLen,
      shinLen,
      xEffFront,
      xEffBack,
      leverHemFront,
      leverHemBack,
      bands,
    };
  }

  _sampleBoneQuat(floats, strideFloats, meta, timeSec, boneIdx, out) {
    const duration = meta.duration;
    const t = meta.loop
      ? (((timeSec % duration) + duration) % duration)
      : Math.max(0, Math.min(duration, timeSec));
    const exactFrame = (t / duration) * meta.steps;
    const f0 = Math.min(meta.steps, Math.floor(exactFrame));
    const f1 = Math.min(meta.steps, f0 + 1);
    const alpha = exactFrame - f0;
    const o0 = f0 * strideFloats + 3 + boneIdx * 4;
    const o1 = f1 * strideFloats + 3 + boneIdx * 4;
    _qA.set(floats[o0], floats[o0 + 1], floats[o0 + 2], floats[o0 + 3]);
    _qB.set(floats[o1], floats[o1 + 1], floats[o1 + 2], floats[o1 + 3]);
    return out.copy(_qA).slerp(_qB, alpha);
  }

  _computeSkirtContactDemand(lThighQ, lLegQ, rThighQ, rLegQ) {
    const prof = this._skirtProfile;
    const s = prof.s;
    const margin = 0.0085 * s;

    const evalLeg = (isLeft, thighIdx, legIdx, footIdx, qThigh, qLeg) => {
      // Hips-local 3D leg polyline: hip -> knee -> ankle
      const pTh = _vTmp1.copy(this.bindPositions[thighIdx]);
      const pKn = _vTmp2.copy(this.bindPositions[legIdx]).applyQuaternion(qThigh).add(pTh);
      _qTmp.copy(qThigh).multiply(qLeg);
      const pFt = _vTmp3.copy(this.bindPositions[footIdx]).applyQuaternion(_qTmp).add(pKn);

      let reqF = 0;
      let reqB = 0;

      // Thigh pitch forward from straight down (-Y toward +Z)
      const thDy = -(pKn.y - pTh.y);
      const thDz = pKn.z - pTh.z;
      const thighPitch = Math.atan2(thDz, Math.max(1e-4, thDy));
      const rScaleTh = Math.sqrt(Math.max(0.35, Math.cos(Math.min(1.25, Math.abs(thighPitch)))));

      // Shin pitch
      const shDy = -(pFt.y - pKn.y);
      const shDz = pFt.z - pKn.z;
      const shinPitch = Math.atan2(shDz, Math.max(1e-4, shDy));
      const rScaleSh = Math.sqrt(Math.max(0.35, Math.cos(Math.min(1.25, Math.abs(shinPitch)))));

      for (let bi = 0; bi < prof.bands.length; bi++) {
        const band = prof.bands[bi];
        const dy = band.dyHip; // Hips-local Y of this skirt band
        let zAxis = 0;
        let rF = band.rLegFront;
        let rB = band.rLegBack;
        let valid = false;

        if (pTh.y > pKn.y + 0.05 * s && dy <= pTh.y - 0.04 * s && dy >= pKn.y) {
          const tSeg = (dy - pTh.y) / (pKn.y - pTh.y);
          zAxis = pTh.z + tSeg * (pKn.z - pTh.z);
          rF = band.rLegFront * rScaleTh;
          rB = band.rLegBack * rScaleTh;
          valid = true;
        } else if (pKn.y > pFt.y + 0.05 * s && dy < pKn.y && dy >= pFt.y) {
          const tSeg = (dy - pKn.y) / (pFt.y - pKn.y);
          zAxis = pKn.z + tSeg * (pFt.z - pKn.z);
          rF = band.rLegFront * rScaleSh;
          rB = band.rLegBack * rScaleSh;
          valid = true;
        }

        if (valid) {
          const hasF = isLeft ? band.hasFrontL : band.hasFrontR;
          const zFRest = isLeft ? band.zFrontRestL : band.zFrontRestR;
          if (hasF) {
            // Unilateral flush contact: never kick out before the leg actually closes the rest gap!
            const restMarginF = Math.min(margin, Math.max(0.002 * s, (zFRest - (pTh.z + band.rLegFront)) * 0.60));
            const penF = (zAxis + rF + restMarginF) - zFRest;
            if (penF > 0) {
              const lever = Math.max(0.11 * s, (prof.sfY - band.y) * band.wSF);
              const ang = Math.atan2(penF, lever);
              if (ang > reqF) reqF = ang;
            }
          }
          const hasB = isLeft ? band.hasBackL : band.hasBackR;
          const zBRest = isLeft ? band.zBackRestL : band.zBackRestR;
          if (hasB) {
            const restMarginB = Math.min(margin, Math.max(0.002 * s, ((-zBRest) - (-pTh.z + band.rLegBack)) * 0.60));
            const penB = zBRest - (zAxis - rB - restMarginB);
            if (penB > 0) {
              const lever = Math.max(0.11 * s, (prof.sbY - band.y) * band.wSB);
              const ang = Math.atan2(penB, lever);
              if (ang > reqB) reqB = ang;
            }
          }
        }
      }

      // High-knee / seated drape (Sit / Toilet / steep stairs where thigh lifts > ~40 deg):
      // smoothly lay SkirtFront cleanly on top of the raised horizontal thigh with zero poke-through!
      const hasAnyFront = prof.bands.some((b) => (isLeft ? b.hasFrontL : b.hasFrontR));
      if (hasAnyFront && thighPitch > 0.68) {
        const seatT = T.MathUtils.smoothstep(thighPitch, 0.68, 1.45);
        const seatAng = T.MathUtils.lerp(reqF, Math.min(1.52, thighPitch * 0.96), seatT);
        if (seatAng > reqF) reqF = seatAng;
      }

      return {
        reqF: Math.min(1.52, Math.max(0, reqF)),
        reqB: Math.min(0.68, Math.max(0, reqB)),
      };
    };

    const left = evalLeg(true, 5, 6, 7, lThighQ, lLegQ);
    const right = evalLeg(false, 8, 9, 10, rThighQ, rLegQ);
    return { fl: left.reqF, fr: right.reqF, bl: left.reqB, br: right.reqB };
  }

  _solveSkirtContactPhysics(meta, floats, strideFloats, t) {
    const prof = this._skirtProfile;
    const st = this._skirtState;
    if (!prof || !st) return;

    const liveDemand = this._computeSkirtContactDemand(
      this.bones[5].quaternion,
      this.bones[6].quaternion,
      this.bones[8].quaternion,
      this.bones[9].quaternion
    );

    let dt = -1;
    if (st.clipName === meta.name && st.lastTime >= 0) {
      dt = t - st.lastTime;
      if (meta.loop && dt < -meta.duration * 0.5) dt += meta.duration;
    }

    if (dt === 0) {
      // Paused at exact same timestamp — keep steady-state solved angle!
    } else if (dt > 0 && dt <= 0.08) {
      // Continuous playback: integrate in small sub-steps for crisp stability
      const subSteps = Math.max(1, Math.min(4, Math.ceil(dt / (1 / 60))));
      const subDt = dt / subSteps;
      for (let i = 0; i < subSteps; i++) {
        stepSkirtChannel(st.fl, liveDemand.fl, subDt);
        stepSkirtChannel(st.fr, liveDemand.fr, subDt);
        stepSkirtChannel(st.bl, liveDemand.bl, subDt);
        stepSkirtChannel(st.br, liveDemand.br, subDt);
      }
    } else {
      // Scrubbed, jumped, or switched clip: deterministically pre-roll 0.50 s of inertia!
      st.fl.pos = st.fl.vel = 0;
      st.fr.pos = st.fr.vel = 0;
      st.bl.pos = st.bl.vel = 0;
      st.br.pos = st.br.vel = 0;
      const preRollSteps = 30;
      const stepDt = 1 / 60;
      for (let k = preRollSteps; k >= 1; k--) {
        const ts = t - k * stepDt;
        if (!meta.loop && ts < 0) continue;
        this._sampleBoneQuat(floats, strideFloats, meta, ts, 5, _qLTh);
        this._sampleBoneQuat(floats, strideFloats, meta, ts, 6, _qLLg);
        this._sampleBoneQuat(floats, strideFloats, meta, ts, 8, _qRTh);
        this._sampleBoneQuat(floats, strideFloats, meta, ts, 9, _qRLg);
        const d = this._computeSkirtContactDemand(_qLTh, _qLLg, _qRTh, _qRLg);
        stepSkirtChannel(st.fl, d.fl, stepDt);
        stepSkirtChannel(st.fr, d.fr, stepDt);
        stepSkirtChannel(st.bl, d.bl, stepDt);
        stepSkirtChannel(st.br, d.br, stepDt);
      }
      stepSkirtChannel(st.fl, liveDemand.fl, stepDt);
      stepSkirtChannel(st.fr, liveDemand.fr, stepDt);
      stepSkirtChannel(st.bl, liveDemand.bl, stepDt);
      stepSkirtChannel(st.br, liveDemand.br, stepDt);
    }

    st.clipName = meta.name;
    st.lastTime = t;

    // Combine Left & Right contact states into SkirtFront (pitch + subtle asymmetric yaw so the
    // advancing thigh crest at |x| ~= 0.048*s always stays cleanly covered without kicking out early!)
    const fMax = Math.max(st.fl.pos, st.fr.pos);
    const fDiff = st.fr.pos - st.fl.pos; // > 0 when Right leg pushes more -> +yaw pushes x<0 forward
    const yawRatioF = Math.min(3.8, prof.leverHemFront / Math.max(0.045 * prof.s, prof.xEffFront));
    const maxYawF = 0.14; // ~8 deg subtle cloth twist without stealing forward pitch from the knee crest
    const yawF = T.MathUtils.clamp(0.35 * fDiff * yawRatioF, -maxYawF, maxYawF);
    // Guarantee advancing inner-thigh crest receives 100% of fMax clearance:
    const pitchF = Math.max(0.5 * (st.fl.pos + st.fr.pos), fMax - Math.abs(yawF) / Math.max(1.0, yawRatioF));

    const bMax = Math.max(st.bl.pos, st.br.pos);
    const bDiff = st.bl.pos - st.br.pos; // > 0 when Left leg kicks back -> +yaw pushes x>0 backward
    const yawRatioB = Math.min(2.6, prof.leverHemBack / Math.max(0.06 * prof.s, prof.xEffBack));
    const maxYawB = 0.16;
    const yawB = T.MathUtils.clamp(0.45 * bDiff * yawRatioB, -maxYawB, maxYawB);
    const pitchB = Math.max(0.5 * (st.bl.pos + st.br.pos), bMax - Math.abs(yawB) / Math.max(1.0, yawRatioB));

    _eSkirt.set(-pitchF, yawF, 0, 'YXZ');
    this.bones[SKIRT_FRONT_BONE].quaternion.setFromEuler(_eSkirt);
    // For deep seated poses (pitchF > 0.75 rad, e.g. Sit/Toilet), lift SkirtFront pivot slightly
    // to compensate for 90-deg LBS volume collapse so upper thighs stay cleanly draped under the skirt.
    // Zero offset during Idle / Walk / WalkFast (where pitchF <= ~0.35 rad).
    const seatLift = T.MathUtils.smoothstep(pitchF, 0.75, 1.38);
    this.bones[SKIRT_FRONT_BONE].position.copy(this.bindPositions[SKIRT_FRONT_BONE]);
    if (seatLift > 1e-4) {
      this.bones[SKIRT_FRONT_BONE].position.y += 0.036 * prof.s * seatLift;
      this.bones[SKIRT_FRONT_BONE].position.z += 0.024 * prof.s * seatLift;
    }
    _eSkirt.set(pitchB, yawB, 0, 'YXZ');
    this.bones[SKIRT_BACK_BONE].quaternion.setFromEuler(_eSkirt);

    this.bones[SKIRT_FRONT_BONE].updateMatrixWorld(true);
    this.bones[SKIRT_BACK_BONE].updateMatrixWorld(true);
  }

  // Match AnimeSkirtDrape.Apply. Interpolate the two neighbouring Unity
  // frames only, with the unposed skirt as the implicit first frame.
  _seatSkirt(clip) {
    const b = this.bones;
    const stops = this.bodyMesh.geometry.userData.drape;
    const weights = this.bodyMesh.morphTargetInfluences;
    this.bodyOutline.morphTargetInfluences = weights;
    weights.fill(0);
    if (!/^(Sit|Toilet)/.test(clip)) return;
    const axis = b[6].position.clone().applyQuaternion(b[5].quaternion)
      .add(b[9].position.clone().applyQuaternion(b[8].quaternion));
    const pitch = T.MathUtils.clamp(Math.atan2(axis.z, -axis.y) * 2 / Math.PI, 0, 1);
    const i = stops.findIndex(t => t >= pitch);
    if (i < 0) weights[weights.length - 1] = 1;
    else {
      const from = stops[i - 1] ?? 0;
      weights[i] = (pitch - from) / (stops[i] - from);
      if (i > 0) weights[i - 1] = 1 - weights[i];
    }
    b[20].quaternion.identity();
    b[21].quaternion.identity();
    const settle = T.MathUtils.smoothstep(pitch, .58, .94);
    const child = b[6].position.length() < .36;
    for (const side of [1, -1]) {
      const fore = side === 1 ? 12 : 16;
      const hand = side === 1 ? 'left' : 'right';
      const bag = this.currentSpec.bagId;
      const held = bag === 'purse-' + hand || bag === 'handbag-' + hand;
      if (held && this.bagArmContact?.handheldBag) continue;
      const lift = (child ? 8 : 2) + (held ? 6 : 0);
      const shoulder = b[1].quaternion.clone().multiply(b[fore - 1].quaternion);
      const axis = new T.Vector3(1, 0, 0).applyQuaternion(shoulder.clone().invert());
      b[fore].quaternion.premultiply(new T.Quaternion().setFromAxisAngle(axis, -lift * settle * Math.PI / 180));
      if (held) {
        const target = shoulder.multiply(b[fore].quaternion).multiply(b[fore + 1].quaternion).invert()
          .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), side * Math.PI / 2));
        b[fore + 2].quaternion.slerp(target, settle);
      }
    }
    this.root.updateMatrixWorld(true);
  }

  /**
   * Build a clean glTF-exportable clone of the current posed character with
   * MeshStandardMaterials (baking any dyed hair / bag tint into standard sRGB textures).
   */
  buildGltfExportScene() {
    if (!this.currentSpec || !this.skeleton) return null;
    const manifest = this.store.manifest;
    const swatch = hairColorByKey(manifest, this.currentSpec.hairColor);
    const exportRoot = new T.Group();
    exportRoot.name = `anime-${this.currentSpec.type}-${this.currentSpec.body}`;

    const clonedBones = this.bones.map(b => {
      const cb = new T.Bone();
      cb.name = b.name;
      cb.position.copy(b.position);
      cb.quaternion.copy(b.quaternion);
      return cb;
    });
    for (let i = 0; i < this.bodyDef.bones.length; i++) {
      const p = this.bodyDef.bones[i].parent;
      if (p < 0) exportRoot.add(clonedBones[i]);
      else clonedBones[p].add(clonedBones[i]);
    }
    exportRoot.updateMatrixWorld(true);
    const skel = new T.Skeleton(
      clonedBones,
      (this.bindInverses ?? this.skeleton.boneInverses).map(m => m.clone())
    );

    const addPart = (srcMesh, tex, partSwatch, tintHex, name) => {
      if (!srcMesh) return;
      const bakedTex = bakeAtlasForGltf(tex, partSwatch, tintHex);
      const mat = new T.MeshStandardMaterial({
        map: bakedTex,
        roughness: 0.85,
        metalness: 0.0,
        side: T.DoubleSide,
      });
      const dynamic = (srcMesh === this.hairMesh && this.hairContact) || srcMesh === this.bagMesh ||
        this.garmentContact?.owns(srcMesh.geometry);
      const geometry = dynamic ? srcMesh.geometry.clone() : srcMesh.geometry;
      if (dynamic) geometry.deleteAttribute('clothLayer');
      const m = new T.SkinnedMesh(geometry, mat);
      if (srcMesh.morphTargetInfluences) m.morphTargetInfluences = srcMesh.morphTargetInfluences.slice();
      m.name = name;
      m.bind(skel, new T.Matrix4());
      exportRoot.add(m);
    };

    addPart(this.bodyMesh, this.bodyMat.uniforms.uAtlas.value, swatch, '#ffffff', 'Body');
    addPart(this.hairMesh, this.hairMat.uniforms.uAtlas.value, swatch, '#ffffff', 'Hair');
    addPart(this.bagMesh, this.bagMat.uniforms.uAtlas.value, null, this.currentSpec.bagColorHex, 'Bag');
    return exportRoot;
  }
}
