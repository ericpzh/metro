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
  constructor(baseUrl = './anime-people/') {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.manifest = null;
    this.geometries = new Map();
    this.textures = new Map();
    this.clipBuffers = new Map();
    this.textureLoader = new T.TextureLoader();
  }

  async loadManifest() {
    if (this.manifest) return this.manifest;
    const res = await fetch(`${this.baseUrl}manifest.json`);
    if (!res.ok) throw new Error(`Failed to load anime-people manifest (${res.status})`);
    this.manifest = await res.json();
    return this.manifest;
  }

  async loadGeometry(relPath) {
    if (this.geometries.has(relPath)) return this.geometries.get(relPath);
    const promise = fetch(`${this.baseUrl}${relPath}`)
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
    const promise = this._loadTextureAbsolute(`${this.baseUrl}${relPath}`);
    this.textures.set(relPath, promise);
    return promise;
  }

  async loadTextureUrl(url, { bustCache = false } = {}) {
    const cacheKey = `url:${url}`;
    if (!bustCache && this.textures.has(cacheKey)) return this.textures.get(cacheKey);
    const fetchUrl = bustCache ? `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}` : url;
    const promise = this._loadTextureAbsolute(fetchUrl);
    this.textures.set(cacheKey, promise);
    return promise;
  }

  _loadTextureAbsolute(fullUrl) {
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        fullUrl,
        tex => {
          tex.flipY = false;
          // Critical: preserve raw sRGB pigment values and alpha = 0.5 hair mask!
          tex.colorSpace = T.NoColorSpace;
          tex.wrapS = T.ClampToEdgeWrapping;
          tex.wrapT = T.ClampToEdgeWrapping;
          // Atlases pack patches with a 2 px pad; disabling mipmaps prevents coarse
          // mip levels from bleeding adjacent dark/empty gutter pixels across the
          // face-centerline and garment UV seams.
          tex.generateMipmaps = false;
          tex.minFilter = T.LinearFilter;
          tex.magFilter = T.LinearFilter;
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
    const promise = fetch(`${this.baseUrl}${body.clipsFile}`)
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
    this._applyToken = 0;
  }

  _clearMeshes() {
    for (const m of [this.bodyMesh, this.bodyOutline, this.hairMesh, this.hairOutline, this.bagMesh, this.bagOutline]) {
      if (m) this.root.remove(m);
    }
    this.bodyMesh = this.bodyOutline = this.hairMesh = this.hairOutline = this.bagMesh = this.bagOutline = null;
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
        : this.store.loadTexture(manifest.sharedTextures.hairRamp),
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

    this.bodyMesh = this._makeSkinned(bodyGeo, this.bodyMat, 'AnimeBody', true);
    this.bodyOutline = this._makeSkinned(bodyGeo, this.bodyOutlineMat, 'AnimeBodyOutline', false);
    this.bodyOutline.visible = this.showOutline;

    if (hairGeo) {
      this.hairMesh = this._makeSkinned(hairGeo, this.hairMat, 'AnimeHair', true);
      this.hairOutline = this._makeSkinned(hairGeo, this.hairOutlineMat, 'AnimeHairOutline', false);
      this.hairOutline.visible = this.showOutline;
    }

    if (bagGeo && bagTex) {
      for (const m of [this.bagMat, this.bagOutlineMat]) {
        m.uniforms.uAtlas.value = bagTex;
        applyHairSwatchToMaterial(m, null);
        applyTintHexToMaterial(m, spec.bagColorHex ?? '#ffffff');
      }
      this.bagMesh = this._makeSkinned(bagGeo, this.bagMat, 'AnimeBag', true);
      this.bagOutline = this._makeSkinned(bagGeo, this.bagOutlineMat, 'AnimeBagOutline', false);
      this.bagOutline.visible = this.showOutline;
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

  sampleClip(clipName, time, contact = null) {
    if (!this.clipBuffer || !this.bones.length) return { t: 0, duration: 1 };
    const meta = this.clipMap.get(clipName) ?? this.bodyDef.clips[0];
    if (!meta) return { t: 0, duration: 1 };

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

    // Reset non-hip positions and finger rotations to bind pose
    for (let i = 1; i < this.bones.length; i++) {
      this.bones[i].position.copy(this.bindPositions[i]);
    }
    for (let i = clipBones; i < this.bones.length; i++) {
      this.bones[i].quaternion.identity();
    }

    // Hips position lerp
    this.bones[0].position.set(
      floats[base0] + (floats[base1] - floats[base0]) * alpha,
      floats[base0 + 1] + (floats[base1 + 1] - floats[base0 + 1]) * alpha,
      floats[base0 + 2] + (floats[base1 + 2] - floats[base0 + 2]) * alpha
    );

    // 22 core bone quaternion slerp
    for (let b = 0; b < clipBones; b++) {
      const o0 = base0 + 3 + b * 4;
      const o1 = base1 + 3 + b * 4;
      _qA.set(floats[o0], floats[o0 + 1], floats[o0 + 2], floats[o0 + 3]);
      _qB.set(floats[o1], floats[o1 + 1], floats[o1 + 2], floats[o1 + 3]);
      _qOut.copy(_qA).slerp(_qB, alpha);
      this.bones[b].quaternion.copy(_qOut);
    }

    this.root.updateMatrixWorld(true);

    // Apply Unity's live AnimeContactRig / StationStaffWorkPoser layer (28 finger bones + wrist orient + 2-bone IK).
    if (this.contactRig) {
      this.contactRig.hidePayment();
      if (contact?.mode === 'office-typing') {
        this.contactRig.applyOfficeTyping(contact.time ?? time, contact.task ?? 'office');
      } else if (contact?.mode === 'staff-work') {
        this.contactRig.applyStaffWork(contact.task, contact.time ?? time);
      } else if (contact?.mode === 'stairs') {
        this.contactRig.applyStairs(contact);
      } else {
        const neutral = clipName === 'Idle' || clipName.startsWith('Walk');
        this.contactRig.apply(contact, neutral);
      }
    }

    const held = /^(?:handbag|purse)-(left|right)$/.exec(this.currentSpec?.bagId);
    if (held && this.contactRig) {
      const hand = this.contactRig[held[1]];
      if (!(contact?.amount > 0 && contact.side === hand.side && contact.mode !== 'stairs')) {
        hand.grip();
        hand.wrist.updateWorldMatrix(false, true);
      }
    }
    if (this.bodyMesh?.geometry.userData.drape) this._seatSkirt(meta.name);
    return { t, duration, loop: meta.loop };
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
      const m = new T.SkinnedMesh(srcMesh.geometry, mat);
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
