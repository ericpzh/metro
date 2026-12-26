import * as THREE from 'three'
import { ANIME_META as meta } from './animeCrowdMeta.ts'
import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import type { ModelDetail } from './detailPolicy.ts'
import { ANIME_ATLAS_WIDTH, animeCrowdAssets, type GpuMeshPool } from './animeCrowdAssets.ts'

export type AnimeDrawKind = 'outfit' | 'hair' | 'bag' | 'staff'

const HAIR_SWATCH_COUNT = meta.hairColors.length
const HAIR_SHADOWS = meta.hairColors.map(c => new THREE.Vector3(c.shadow[0], c.shadow[1], c.shadow[2]))
const HAIR_MIDS = meta.hairColors.map(c => new THREE.Vector3(c.mid[0], c.mid[1], c.mid[2]))
const HAIR_HIGHLIGHTS = meta.hairColors.map(c => new THREE.Vector3(c.highlight[0], c.highlight[1], c.highlight[2]))
const BODY_IDLE_FRAMES = meta.bodies.map(b => b.clips.Idle.startFrame)
const SHEET_COUNT = meta.outfitSheets.length
const HAIR_SHEET_COUNT = meta.hairSheets?.length ?? 0
const STAFF_CLIP_COUNT = meta.staffClipNames.length
const STAFF_SAMPLES = meta.staffSamples
const STAFF_DURATIONS = meta.staffClipNames.map(name => meta.staffClips.woman[name].duration)
const STAFF_START_WOMAN = meta.staffClipNames.map(name => meta.staffClips.woman[name].startFrame)
const STAFF_START_MAN = meta.staffClipNames.map(name => meta.staffClips.man[name].startFrame)
const STAFF_DRAPE_WOMAN = meta.staffClipNames.map(name => meta.staffClips.woman[name].sitDrape)
const STAFF_DRAPE_MAN = meta.staffClipNames.map(name => meta.staffClips.man[name].sitDrape)
const STAFF_LOOP_FLAGS = meta.staffClipNames.map(name => (meta.staffClips.woman[name].loop ? 1 : 0))

export interface AnimeMaterialBinding {
  kind: AnimeDrawKind
  detail: ModelDetail
  city: CityStyle
  uniforms: Record<string, { value: unknown }>
  syncTextures(): void
  setCity(city: CityStyle): void
  setStaffTime(seconds: number): void
  dispose(): void
}

const bindings = new WeakMap<THREE.Material, AnimeMaterialBinding>()

export function getAnimeMaterialBinding(material: THREE.Material): AnimeMaterialBinding | undefined {
  return bindings.get(material)
}

export function setAnimeMaterialCity(material: THREE.Material, city: unknown): boolean {
  const b = bindings.get(material)
  if (!b) return false
  const normalized = normalizeCityStyle(city)
  if (b.city === normalized) return false
  b.setCity(normalized)
  return true
}

export function setAnimeMaterialStaffTime(material: THREE.Material, seconds: number): void {
  bindings.get(material)?.setStaffTime(seconds)
}

function resolvePool(kind: AnimeDrawKind, detail: ModelDetail): GpuMeshPool {
  if (kind === 'staff') {
    return animeCrowdAssets.getStaffTier(detail)?.staff ?? animeCrowdAssets.getPlaceholderPool()
  }
  const tier = animeCrowdAssets.getCrowdTier(detail)
  if (!tier) return animeCrowdAssets.getPlaceholderPool()
  return kind === 'outfit' ? tier.outfits : kind === 'hair' ? tier.hairs : tier.bags
}

function maxCornersFor(kind: AnimeDrawKind, detail: ModelDetail): number {
  const t = meta.tiers[detail]
  return (kind === 'outfit' ? t.outfits.maxTriangles
    : kind === 'hair' ? t.hairs.maxTriangles
    : kind === 'bag' ? t.bags.maxTriangles
    : t.staff.maxTriangles) * 3
}

/**
 * Create a GPU-skinned, vertex-pulled MeshBasicMaterial port of `StationAnimePerson.shader`.
 *
 * Uses MeshBasicMaterial + onBeforeCompile so Three.js's built-in `clippingPlanes`
 * (`SectionSystem` cutaway), `instanceMatrix`, `instanceColor`, and opaque depth-writing
 * work seamlessly with zero station-light washout and exact sRGB anime cel shading.
 */
export function createAnimeCrowdMaterial(
  kind: AnimeDrawKind,
  detail: ModelDetail = 'high',
  initialCity: CityStyle = 'guangzhou',
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    transparent: false,
    opacity: 1,
    depthWrite: true,
    side: THREE.DoubleSide,
  })

  let city = normalizeCityStyle(initialCity)
  const pool0 = resolvePool(kind, detail)
  const maxCorners = maxCornersFor(kind, detail)

  const sharedUniforms: Record<string, { value: unknown }> = {
    uClips: { value: animeCrowdAssets.getClipsTexture() },
    uVerts: { value: pool0.vertTex },
    uIndices: { value: pool0.indexTex },
    uPartOffsets: { value: pool0.offsetTex },
    uMaxCorners: { value: maxCorners },
    uPoolReady: { value: animeCrowdAssets.isClipsReady() && resolvePool(kind, detail) !== animeCrowdAssets.getPlaceholderPool() ? 1 : 0 },
    uLightDir: { value: new THREE.Vector3(-0.45, 0.53, 0.72).normalize() },
    uHairShadows: { value: HAIR_SHADOWS },
    uHairMids: { value: HAIR_MIDS },
    uHairHighlights: { value: HAIR_HIGHLIGHTS },
    uStaffWorkTime: { value: 0 },
  }

  if (kind === 'outfit') {
    for (let s = 0; s < SHEET_COUNT; s++) {
      sharedUniforms[`uSheet${s}`] = { value: animeCrowdAssets.getOutfitSheet(s) }
    }
  } else if (kind === 'staff') {
    sharedUniforms.uStaffSheet = { value: animeCrowdAssets.getStaffCitySheet(city) }
  } else if (kind === 'hair') {
    sharedUniforms.uHairRamp = { value: animeCrowdAssets.getHairRamp() }
    for (let s = 0; s < HAIR_SHEET_COUNT; s++) {
      sharedUniforms[`uHairSheet${s}`] = { value: animeCrowdAssets.getHairSheet(s) }
    }
  } else {
    sharedUniforms.uBagAtlas = { value: animeCrowdAssets.getBagAtlas() }
  }

  const syncTextures = () => {
    const pool = resolvePool(kind, detail)
    sharedUniforms.uClips.value = animeCrowdAssets.getClipsTexture()
    sharedUniforms.uVerts.value = pool.vertTex
    sharedUniforms.uIndices.value = pool.indexTex
    sharedUniforms.uPartOffsets.value = pool.offsetTex
    sharedUniforms.uMaxCorners.value = pool.maxCorners
    sharedUniforms.uPoolReady.value =
      animeCrowdAssets.isClipsReady() && pool !== animeCrowdAssets.getPlaceholderPool() ? 1 : 0
    if (kind === 'outfit') {
      for (let s = 0; s < SHEET_COUNT; s++) {
        sharedUniforms[`uSheet${s}`].value = animeCrowdAssets.getOutfitSheet(s)
      }
    } else if (kind === 'staff') {
      sharedUniforms.uStaffSheet.value = animeCrowdAssets.getStaffCitySheet(city)
    } else if (kind === 'hair') {
      sharedUniforms.uHairRamp.value = animeCrowdAssets.getHairRamp()
      for (let s = 0; s < HAIR_SHEET_COUNT; s++) {
        sharedUniforms[`uHairSheet${s}`].value = animeCrowdAssets.getHairSheet(s)
      }
    } else {
      sharedUniforms.uBagAtlas.value = animeCrowdAssets.getBagAtlas()
    }
  }

  // Trigger background fetch in browser (no-op in Node tests)
  animeCrowdAssets.ensureClips()
  animeCrowdAssets.ensureSharedTextures()
  if (kind === 'staff') {
    animeCrowdAssets.ensureStaffTier(detail)
    animeCrowdAssets.ensureStaffCitySheet(city)
  } else {
    animeCrowdAssets.ensureCrowdTier(detail)
    if (kind === 'outfit') animeCrowdAssets.ensureOutfitSheets()
    if (kind === 'hair') animeCrowdAssets.ensureHairSheets()
  }

  const unsubscribe = animeCrowdAssets.subscribe(syncTextures)

  const binding: AnimeMaterialBinding = {
    kind,
    detail,
    get city() { return city },
    set city(v: CityStyle) { city = v },
    uniforms: sharedUniforms,
    syncTextures,
    setCity(next: CityStyle) {
      city = normalizeCityStyle(next)
      animeCrowdAssets.ensureStaffCitySheet(city)
      syncTextures()
    },
    setStaffTime(seconds: number) {
      sharedUniforms.uStaffWorkTime.value = seconds
    },
    dispose() {
      unsubscribe()
    },
  }
  bindings.set(material, binding)

  const origDispose = material.dispose.bind(material)
  material.dispose = () => {
    binding.dispose()
    origDispose()
  }

  const isStaff = kind === 'staff'
  const isOutfit = kind === 'outfit'
  const isHair = kind === 'hair'
  const isBag = kind === 'bag'

  const sheetUniformDecls = isOutfit
    ? Array.from({ length: SHEET_COUNT }, (_, s) => `uniform sampler2D uSheet${s};`).join('\n')
    : isStaff
      ? 'uniform sampler2D uStaffSheet;'
      : isHair
        ? ['uniform sampler2D uHairRamp;', ...Array.from({ length: HAIR_SHEET_COUNT }, (_, s) => `uniform sampler2D uHairSheet${s};`)].join('\n')
        : 'uniform sampler2D uBagAtlas;'

  const samplePigmentGlsl = isOutfit
    ? `
      vec2 clampedUv = clamp(vAnimeUv, vec2(0.5 / 512.0), vec2(511.5 / 512.0));
      vec2 tileUv = (vAnimeTile.xy + clampedUv) * 0.25;
      int sheet = int(vAnimeTile.z + 0.5);
      vec4 pigment = vec4(1.0);
      ${Array.from({ length: SHEET_COUNT }, (_, s) =>
        `${s === 0 ? 'if' : 'else if'} (sheet == ${s}) pigment = texture2D(uSheet${s}, tileUv);`,
      ).join('\n      ')}
      else pigment = texture2D(uSheet0, tileUv);
      if (vAnimeTile.z < 0.0) {
        bool phone = vAnimeTile.z > -5.5;
        float stripe = step(0.78, vAnimeUv.y) * step(vAnimeUv.y, 0.88);
        pigment = vec4(phone ? vec3(.13,.16,.23) : mix(vec3(.075,.635,.694), vec3(.94,.98,.97), stripe), 1.);
      }
    `
    : isStaff
      ? `
      vec2 clampedUv = clamp(vAnimeUv, vec2(0.5 / 512.0), vec2(511.5 / 512.0));
      vec2 tileUv = (vAnimeTile.xy + clampedUv) * 0.25;
      vec4 pigment = texture2D(uStaffSheet, tileUv);
    `
      : isHair
        ? (HAIR_SHEET_COUNT > 0
          ? `
      vec4 pigment = texture2D(uHairRamp, clamp(vAnimeUv, vec2(0.002), vec2(0.998)));
      if (vAnimeTile.z >= 0.0) {
        vec2 clampedUv = clamp(vAnimeUv, vec2(0.5 / 512.0), vec2(511.5 / 512.0));
        vec2 tileUv = (vAnimeTile.xy + clampedUv) * 0.25;
        int hSheet = int(vAnimeTile.z + 0.5);
        ${Array.from({ length: HAIR_SHEET_COUNT }, (_, s) =>
          `${s === 0 ? 'if' : 'else if'} (hSheet == ${s}) pigment = texture2D(uHairSheet${s}, tileUv);`,
        ).join('\n        ')}
        else pigment = texture2D(uHairSheet0, tileUv);
      }
    `
          : 'vec4 pigment = texture2D(uHairRamp, clamp(vAnimeUv, vec2(0.002), vec2(0.998)));')
        : 'vec4 pigment = texture2D(uBagAtlas, clamp(vAnimeUv, vec2(0.001), vec2(0.999)));'

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedUniforms)
    // Expose legacy uniform name for station-staff test inspection
    shader.uniforms.staffWorkTime = sharedUniforms.uStaffWorkTime

    shader.vertexShader = `
      attribute float passengerVertex;
      attribute vec4 passengerPose;
      attribute vec4 passengerActivity;
      attribute vec4 animePart;
      attribute vec4 animeTile;

      uniform sampler2D uClips;
      uniform highp isampler2D uVerts;
      uniform highp usampler2D uIndices;
      uniform highp isampler2D uPartOffsets;
      uniform int uMaxCorners;
      uniform float uPoolReady;
      uniform float uStaffWorkTime;

      varying vec2 vAnimeUv;
      varying vec3 vAnimeNormal;
      varying vec3 vAnimeTile;
      varying float vAnimeHairColor;
      varying float vAnimeTone;

      const int ANIME_BONE_COUNT = ${meta.boneCount};
      const int ANIME_IDLE_FRAMES[4] = int[4](${BODY_IDLE_FRAMES.join(', ')});
      ${isStaff || isHair ? `
      const float STAFF_DURATIONS[${STAFF_CLIP_COUNT}] = float[${STAFF_CLIP_COUNT}](${STAFF_DURATIONS.map(d => d.toFixed(3)).join(', ')});
      const int STAFF_START_W[${STAFF_CLIP_COUNT}] = int[${STAFF_CLIP_COUNT}](${STAFF_START_WOMAN.join(', ')});
      const int STAFF_START_M[${STAFF_CLIP_COUNT}] = int[${STAFF_CLIP_COUNT}](${STAFF_START_MAN.join(', ')});
      const float STAFF_DRAPE_W[${STAFF_CLIP_COUNT}] = float[${STAFF_CLIP_COUNT}](${STAFF_DRAPE_WOMAN.map(d => d.toFixed(3)).join(', ')});
      const float STAFF_DRAPE_M[${STAFF_CLIP_COUNT}] = float[${STAFF_CLIP_COUNT}](${STAFF_DRAPE_MAN.map(d => d.toFixed(3)).join(', ')});
      const int STAFF_LOOP[${STAFF_CLIP_COUNT}] = int[${STAFF_CLIP_COUNT}](${STAFF_LOOP_FLAGS.join(', ')});
      ` : ''}

      void fetchBoneRows(int frame, int bone, out vec4 r0, out vec4 r1, out vec4 r2) {
        int base = (frame * ANIME_BONE_COUNT + bone) * 3;
        r0 = texelFetch(uClips, ivec2(base & ${ANIME_ATLAS_WIDTH - 1}, base >> 10), 0);
        r1 = texelFetch(uClips, ivec2((base + 1) & ${ANIME_ATLAS_WIDTH - 1}, (base + 1) >> 10), 0);
        r2 = texelFetch(uClips, ivec2((base + 2) & ${ANIME_ATLAS_WIDTH - 1}, (base + 2) >> 10), 0);
      }

      void blendBone(int fA, int fB, float alpha, int bone, out vec4 r0, out vec4 r1, out vec4 r2) {
        vec4 a0, a1, a2, b0, b1, b2;
        fetchBoneRows(fA, bone, a0, a1, a2);
        if (alpha <= 0.0001 || fA == fB) {
          r0 = a0; r1 = a1; r2 = a2;
          return;
        }
        fetchBoneRows(fB, bone, b0, b1, b2);
        r0 = mix(a0, b0, alpha);
        r1 = mix(a1, b1, alpha);
        r2 = mix(a2, b2, alpha);
      }

      void sampleAnimatedBone(int bone, int bodyIdx, out vec4 r0, out vec4 r1, out vec4 r2) {
        float actMode = passengerActivity.w;
        int wA = int(passengerPose.x + 0.5);
        int wB = int(passengerPose.y + 0.5);
        float wAlpha = passengerPose.z;
        float wWeight = passengerPose.w;

        ${isStaff || isHair ? `
        if (passengerActivity.x < -0.5) {
          int clipIdx = clamp(int(-1.0 - passengerActivity.x + 0.5), 0, ${STAFF_CLIP_COUNT - 1});
          float dur = STAFF_DURATIONS[clipIdx];
          float localT = passengerActivity.z > 0.5
            ? clamp(passengerActivity.y, 0.0, dur)
            : mod(uStaffWorkTime + passengerActivity.y, dur);
          float fExact = clamp(localT / max(dur, 0.001), 0.0, 1.0) * ${(STAFF_SAMPLES - 1).toFixed(1)};
          int f0 = int(floor(fExact));
          int f1 = min(f0 + 1, ${STAFF_SAMPLES - 1});
          int baseStart = bodyIdx == 1 ? STAFF_START_M[clipIdx] : STAFF_START_W[clipIdx];
          blendBone(baseStart + f0, baseStart + f1, fract(fExact), bone, r0, r1, r2);
          return;
        }
        ` : ''}

        bool isRailMode = actMode >= 32.0;
        bool isUpperOverlay = !isRailMode && actMode >= 2.5;
        bool isFullActivity = isRailMode || (actMode >= 0.5 && !isUpperOverlay);
        bool isUpperBone = (bone == 2) || (bone >= 11 && bone <= 18) || (bone >= 22);

        if (isFullActivity || (isUpperOverlay && isUpperBone)) {
          int aA = int(passengerActivity.x + 0.5);
          int aB = int(passengerActivity.y + 0.5);
          blendBone(aA, aB, passengerActivity.z, bone, r0, r1, r2);
          return;
        }

        if (wWeight <= 0.001) {
          fetchBoneRows(ANIME_IDLE_FRAMES[clamp(bodyIdx, 0, 3)], bone, r0, r1, r2);
          return;
        }
        blendBone(wA, wB, wAlpha, bone, r0, r1, r2);
        if (wWeight < 0.999) {
          vec4 i0, i1, i2;
          fetchBoneRows(ANIME_IDLE_FRAMES[clamp(bodyIdx, 0, 3)], bone, i0, i1, i2);
          r0 = mix(i0, r0, wWeight);
          r1 = mix(i1, r1, wWeight);
          r2 = mix(i2, r2, wWeight);
        }
      }

      ${isOutfit ? `
      // Correct the baked plane for passenger scale and lane axis. Rotate the
      // entire grip around its sampled wrist to preserve finger contact.
      const vec3 WRIST_ORIGINS[8] = vec3[8](${meta.bodies.flatMap(body => body.wristOrigins.map(p => 'vec3(' + p.join(',') + ')')).join(',')});
      const vec3 SHOULDER_ORIGINS[8] = vec3[8](
        vec3(-0.118, 1.303, 0.0), vec3(0.118, 1.303, 0.0),
        vec3(-0.16567, 1.42, 0.0), vec3(0.16567, 1.42, 0.0),
        vec3(-0.10554, 0.983, 0.0), vec3(0.10554, 0.983, 0.0),
        vec3(-0.0994, 0.937, 0.0), vec3(0.0994, 0.937, 0.0)
      );
      void alignPayment(int body, int joint, inout vec3 pos, inout vec3 norm) {
        #ifdef USE_INSTANCING
        int mode = int(passengerActivity.w + .5);
        bool left = (mode & 1) != 0;
        int wrist = left ? 13 : 17;
        if (joint != wrist && (joint < 22 || (joint < 36) != left)) return;
        vec3 src = (mode & 8) != 0 ? vec3(0., .9427645, -.3334593)
          : (mode & 2) != 0 ? vec3(0., .5910622, -.806626) : vec3(0., 0., -1.);
        vec3 lane = (mode & 16) != 0 ? vec3(0.,1.,0.) : vec3(1.,0.,0.);
        if (dot(lane, instanceMatrix[0].xyz) < 0.) lane = -lane;
        vec3 worldN = lane * src.z + vec3(0.,0.,src.y);
        vec3 dst = normalize((transpose(mat3(instanceMatrix)) * worldN).yzx);
        vec3 axis = cross(src, dst);
        vec4 origin = vec4(WRIST_ORIGINS[2 * body + (left ? 1 : 0)], 1.);
        vec4 a,b,c;
        sampleAnimatedBone(wrist, body, a,b,c);
        vec3 pivot = vec3(dot(a,origin),dot(b,origin),dot(c,origin));
        float k = 1. / (1. + dot(src,dst));
        vec3 turn = cross(axis,pos - pivot);
        pos += turn + k * cross(axis,turn);
        turn = cross(axis,norm);
        norm += turn + k * cross(axis,turn);
        #endif
      }
      // Compensate per-passenger height/width/depth instance scaling on escalator
      // handrail rides so every body and scale places its palm cleanly atop the belt.
      void alignRail(int body, ivec4 bones, vec4 weights, inout vec3 pos) {
        #ifdef USE_INSTANCING
        int mode = int(floor(passengerActivity.w));
        float amount = clamp(fract(passengerActivity.w) / 0.99, 0.0, 1.0);
        if (amount <= 0.001) return;
        bool left = (mode & 1) != 0;
        bool down = (mode & 2) != 0;
        bool wide = (mode & 4) != 0;
        float armW = 0.0;
        float handW = 0.0;
        for (int k = 0; k < 4; k++) {
          float w = weights[k];
          if (w <= 0.0001) continue;
          int j = bones[k];
          if (left) {
            if (j == 11 || j == 12) armW += w;
            else if (j == 13 || j == 14 || (j >= 22 && j <= 35)) { armW += w; handW += w; }
          } else {
            if (j == 15 || j == 16) armW += w;
            else if (j == 17 || j == 18 || (j >= 36 && j <= 49)) { armW += w; handW += w; }
          }
        }
        if (armW <= 0.001) return;
        int shBone = left ? 11 : 15;
        int wrBone = left ? 13 : 17;
        int idx = 2 * body + (left ? 1 : 0);
        vec4 sa, sb, sc, wa, wb, wc;
        sampleAnimatedBone(shBone, body, sa, sb, sc);
        sampleAnimatedBone(wrBone, body, wa, wb, wc);
        vec4 shO = vec4(SHOULDER_ORIGINS[idx], 1.0);
        vec4 wrO = vec4(WRIST_ORIGINS[idx], 1.0);
        vec3 sh = vec3(dot(sa, shO), dot(sb, shO), dot(sc, shO));
        vec3 wr = vec3(dot(wa, wrO), dot(wb, wrO), dot(wc, wrO));
        vec3 armVec = wr - sh;
        float armLenSq = max(dot(armVec, armVec), 1e-4);
        float along = clamp(dot(pos - sh, armVec) / armLenSq, 0.0, 1.0);
        float blend = clamp(mix(along * armW, 1.0, clamp(handW, 0.0, 1.0)), 0.0, 1.0) * amount;
        float sx = max(length(instanceMatrix[0].xyz), 0.2);
        float sy = max(length(instanceMatrix[1].xyz), 0.2);
        float sz = max(length(instanceMatrix[2].xyz), 0.2);
        float side = left ? 1.0 : -1.0;
        float slope = down ? -0.57735027 : 0.57735027;
        float railXBaked = wide ? 0.365 : 0.360;
        float railXTarget = wide ? 0.370 : 0.360;
        float railYBaked = 1.1893416;
        float railYTarget = 1.1933416;
        float deltaX = side * (railXTarget - railXBaked * sy) / sy;
        float deltaY = (railYTarget - railYBaked * sz + slope * wr.z * (sx - sz)) / sz;
        pos.x += deltaX * blend;
        pos.y += deltaY * blend;
        #endif
      }
      ` : ''}

      void skinVertex(vec3 pos, vec3 norm, ivec4 bones, vec4 weights, int bodyIdx, out vec3 outPos, out vec3 outNorm) {
        vec4 p4 = vec4(pos, 1.0);
        outPos = vec3(0.0);
        outNorm = vec3(0.0);
        for (int k = 0; k < 4; k++) {
          float w = weights[k];
          if (w <= 0.0001) continue;
          vec4 r0, r1, r2;
          int joint = bones[k];
          vec4 point = p4;
          vec3 normalDir = norm;
          ${kind === 'outfit' ? `
          if (joint >= 22 && (joint < 36 ? animeTile.w > 0.5 : animeTile.w < -0.5)) {
            fetchBoneRows(${meta.totalFrames - meta.bodies.length} + bodyIdx, joint, r0, r1, r2);
            point.xyz = vec3(dot(r0, p4), dot(r1, p4), dot(r2, p4));
            normalDir = vec3(dot(r0.xyz, norm), dot(r1.xyz, norm), dot(r2.xyz, norm));
            joint = joint < 36 ? 13 : 17;
          }` : ''}
          sampleAnimatedBone(joint, bodyIdx, r0, r1, r2);
          vec3 p = vec3(dot(r0, point), dot(r1, point), dot(r2, point));
          vec3 n = vec3(dot(r0.xyz, normalDir), dot(r1.xyz, normalDir), dot(r2.xyz, normalDir));
          ${isOutfit ? 'if (passengerActivity.w >= 4. && passengerActivity.w < 32.) alignPayment(bodyIdx, joint, p, n);' : ''}
          outPos += p * w;
          outNorm += n * w;
        }
        ${isOutfit ? 'if (passengerActivity.w >= 32.0) alignRail(bodyIdx, bones, weights, outPos);' : ''}
        float nLen = length(outNorm);
        outNorm = nLen > 1e-5 ? outNorm / nLen : vec3(0.0, 1.0, 0.0);
      }
    ` + shader.vertexShader

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      vec3 transformed = vec3(0.0);
      vec3 objectNormal = vec3(0.0, 0.0, 1.0);
      vAnimeUv = vec2(0.0);
      vAnimeTile = animeTile.xyz;
      vAnimeHairColor = animePart.z;
      vAnimeTone = animePart.w;

      if (uPoolReady > 0.5 && animePart.x >= 0.0) {
        int partIdx = int(animePart.x + 0.5);
        int bodyIdx = int(animePart.y + 0.5);
        int corner = partIdx * uMaxCorners + int(passengerVertex + 0.5);
        int idxTexel = corner >> 2;
        uvec4 idxQuad = texelFetch(uIndices, ivec2(idxTexel & ${ANIME_ATLAS_WIDTH - 1}, idxTexel >> 10), 0);
        int lane = corner & 3;
        int localVert = int(lane == 0 ? idxQuad.x : lane == 1 ? idxQuad.y : lane == 2 ? idxQuad.z : idxQuad.w);

        ivec4 offQuad = texelFetch(uPartOffsets, ivec2(partIdx >> 2, 0), 0);
        int offLane = partIdx & 3;
        int vertOffset = offLane == 0 ? offQuad.x : offLane == 1 ? offQuad.y : offLane == 2 ? offQuad.z : offQuad.w;
        int vBase = (vertOffset + localVert) * 4;

        ivec4 t0 = texelFetch(uVerts, ivec2(vBase & ${ANIME_ATLAS_WIDTH - 1}, vBase >> 10), 0);
        ivec4 t1 = texelFetch(uVerts, ivec2((vBase + 1) & ${ANIME_ATLAS_WIDTH - 1}, (vBase + 1) >> 10), 0);
        ivec4 t2 = texelFetch(uVerts, ivec2((vBase + 2) & ${ANIME_ATLAS_WIDTH - 1}, (vBase + 2) >> 10), 0);
        ivec4 t3 = texelFetch(uVerts, ivec2((vBase + 3) & ${ANIME_ATLAS_WIDTH - 1}, (vBase + 3) >> 10), 0);

        vec3 bindPos = vec3(t0.xyz) / 4096.0;
        vec3 drapeDelta = vec3(t0.w, t1.w, t2.z) / 4096.0;
        vec3 bindNorm = vec3(t1.xyz) / 32767.0;
        vAnimeUv = vec2(t2.xy) / 32767.0;

        ivec4 bones = ivec4(t2.w & 63, t2.w >> 6, t3.x & 63, t3.x >> 6);
        vec4 weights = vec4(t3.y & 127, t3.y >> 7, t3.z & 127, t3.z >> 7) / 127.0;

        float sitDrape = 0.0;
        ${isOutfit ? `
        if (passengerActivity.w >= 1.0 && passengerActivity.w < 2.5) {
          sitDrape = clamp(passengerActivity.w - 1.0, 0.0, 1.0);
        }
        ` : isStaff ? `
        if (passengerActivity.x < -0.5) {
          int sClip = clamp(int(-1.0 - passengerActivity.x + 0.5), 0, ${STAFF_CLIP_COUNT - 1});
          sitDrape = bodyIdx == 1 ? STAFF_DRAPE_M[sClip] : STAFF_DRAPE_W[sClip];
        }
        ` : ''}
        bindPos += drapeDelta * sitDrape;

        vec3 skinnedPos, skinnedNorm;
        skinVertex(bindPos, bindNorm, bones, weights, bodyIdx, skinnedPos, skinnedNorm);

        // Convert Y-up (+Z forward, +X left, +Y up) -> Z-up station space (+X forward, +Y left, +Z up)
        transformed = vec3(skinnedPos.z, skinnedPos.x, skinnedPos.y);
        objectNormal = vec3(skinnedNorm.z, skinnedNorm.x, skinnedNorm.y);
        ${isOutfit ? `
        // Non-selected prop triangles collapse to a point inside the actor.
        if (t3.w < 0) {
          vAnimeTile.z = float(t3.w);
          if (passengerActivity.w >= 32.0 || (int(passengerActivity.w + 0.5) & 7) != -t3.w) transformed = vec3(0.0);
        }` : ''}
      }

      #include <defaultnormal_vertex>
      vec3 animeWorldN = objectNormal;
      #ifdef USE_INSTANCING
        animeWorldN = mat3(instanceMatrix) * animeWorldN;
      #endif
      vAnimeNormal = normalize(mat3(modelMatrix) * animeWorldN);
      `,
    )

    shader.fragmentShader = `
      ${sheetUniformDecls}
      uniform vec3 uLightDir;
      uniform vec3 uHairShadows[${HAIR_SWATCH_COUNT}];
      uniform vec3 uHairMids[${HAIR_SWATCH_COUNT}];
      uniform vec3 uHairHighlights[${HAIR_SWATCH_COUNT}];

      varying vec2 vAnimeUv;
      varying vec3 vAnimeNormal;
      varying vec3 vAnimeTile;
      varying float vAnimeHairColor;
      varying float vAnimeTone;

      vec3 animeSrgbToLinear(vec3 c) {
        return pow(max(c, vec3(0.0)), vec3(2.2));
      }
      vec3 animeLinearToSrgb(vec3 c) {
        return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
      }

      vec3 applyAnimeHairDye(vec4 pigment, int dyeIdx) {
        vec3 c = pigment.rgb;
        if (dyeIdx <= 0) return c;
        float hairMask = clamp(2.0 * (1.0 - pigment.a), 0.0, 1.0);
        if (hairMask > 0.001) {
          int idx = clamp(dyeIdx, 0, ${HAIR_SWATCH_COUNT - 1});
          float pureHair = smoothstep(0.85, 0.98, hairMask);
          float rawBase = clamp((c.r - 0.044) / 0.111, 0.0, 1.0);
          float baseTone = mix(0.18, rawBase, pureHair);
          float glossBand = clamp((c.r - 0.165) / 0.110, 0.0, 1.0) * pureHair;
          vec3 dyed = mix(uHairShadows[idx], uHairMids[idx], baseTone);
          dyed = mix(dyed, uHairHighlights[idx], glossBand);
          vec3 inkScalp = vec3(0.064, 0.068, 0.102);
          vec3 blended = clamp(c + hairMask * (dyed - inkScalp), 0.0, 1.0);
          c = mix(blended, dyed, pureHair);
        }
        return c;
      }
    ` + shader.fragmentShader

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      ${samplePigmentGlsl}
      vec3 animeSrgb = ${isBag ? 'pigment.rgb' : 'applyAnimeHairDye(pigment, int(vAnimeHairColor + 0.5))'};
      ${isBag ? `
      #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR )
        animeSrgb *= vColor.rgb;
      #endif
      ` : ''}
      animeSrgb *= vAnimeTone;

      vec3 n = normalize(vAnimeNormal) * (gl_FrontFacing ? 1.0 : -1.0);
      float key = dot(n, normalize(uLightDir));
      float cel = 0.92 + 0.085 * smoothstep(-0.08, 0.12, key) + 0.035 * smoothstep(0.52, 0.94, key);
      vec3 albedo = animeSrgbToLinear(clamp(animeSrgb * cel, 0.0, 1.0));
      float wrapKey = clamp(key * 0.5 + 0.5, 0.0, 1.0);
      vec3 skyAmb = mix(vec3(0.36, 0.38, 0.40), vec3(0.46, 0.49, 0.52), clamp(n.z * 0.5 + 0.5, 0.0, 1.0));
      vec3 direct = vec3(0.66, 0.64, 0.60) * (0.62 + 0.38 * wrapKey);
      vec3 sceneLight = min(skyAmb + direct, vec3(1.14));
      vec3 litLinear = albedo * max(sceneLight, vec3(0.18));
      // MeshBasicMaterial with outputColorSpace = SRGBColorSpace expects linear rgb in diffuseColor
      diffuseColor.rgb = clamp(litLinear, 0.0, 1.0);
      `,
    )
  }

  material.customProgramCacheKey = () => `anime-people-${meta.recipeSha256}-${kind}-${detail}`
  return material
}
