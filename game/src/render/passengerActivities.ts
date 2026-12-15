import * as THREE from 'three'
import asset from '../assets/passenger-activities.json' with { type: 'json' }
import { decodePassengerBytes } from './passengerAtlas.ts'

import type { ModelDetail } from './detailPolicy.ts'

export type ActivityDetail = ModelDetail | 'full'

function normalizeActivityDetail(detail: ActivityDetail): ModelDetail {
  return detail === 'full' ? 'high' : detail
}

/** Shared bind geometry and bone palettes; no live passenger skeletons. */
const read = (value: string) => decodePassengerBytes(value, asset.encoding)
const matrices = new Float32Array(read(asset.matrices).buffer)
const handModes = (asset as {handModes?: string[]}).handModes?.length ?? 1
export const PASSENGER_ACTIVITY_GARMENTS = asset.library.map(m => [m.hem,m.waist] as const)
const bakedBalanced = asset as typeof asset & { balancedCorners?: number; balancedIndices?: string }
let sharedBase: [THREE.DataTexture, THREE.DataTexture] | undefined
const tierIndices = new Map<ModelDetail, THREE.DataTexture>()
function texture(values: Float32Array | Uint32Array): THREE.DataTexture {
  const height = Math.ceil(values.length / (1024 * 4)), pixels = new Float32Array(1024 * height * 4)
  pixels.set(values)
  const tex = new THREE.DataTexture(pixels, 1024, height, THREE.RGBAFormat, THREE.FloatType)
  tex.needsUpdate = true
  return tex
}
export function releasePassengerActivityTier(detail: ActivityDetail): void {
  const tier = normalizeActivityDetail(detail)
  const tex = tierIndices.get(tier)
  if (!tex) return
  tex.dispose()
  tierIndices.delete(tier)
}
export function disposePassengerActivities(): void {
  sharedBase?.forEach(t => t.dispose())
  sharedBase = undefined
  for (const t of tierIndices.values()) t.dispose()
  tierIndices.clear()
}

/** Camera and picking follow the same seated pelvis as the GPU palette. */
export function passengerActivityOffset(kind: number, time: number, height: number, out: number[]): number[] {
  out[0]=0;out[1]=0;out[2]=0
  if (kind!==1 && kind!==9) return out
  const fit=Math.max(0,Math.min(asset.fits.length-1,(height-.5)*10)),lo=Math.floor(fit),hi=Math.min(asset.fits.length-1,lo+1)
  const frame=Math.max(0,Math.min(asset.samples-1,time/asset.durations[kind]*(asset.samples-1))),a=Math.floor(frame),b=Math.min(asset.samples-1,a+1)
  const index=(f:number,t:number)=>(((f*handModes*(asset.activities.length+3)+kind)*asset.samples+t)*asset.boneCount+asset.rootBone)*16+12
  for(let axis=0;axis<3;axis++) {
    const lower=matrices[index(lo,a)+axis]*(1-(frame-a))+matrices[index(lo,b)+axis]*(frame-a)
    const upper=matrices[index(hi,a)+axis]*(1-(frame-a))+matrices[index(hi,b)+axis]*(frame-a)
    out[axis]=lower*(1-(fit-lo))+upper*(fit-lo)
  }
  return out
}

export function activityShader(detail: ActivityDetail, staffWork = ''): { uniforms: Record<string, { value: THREE.DataTexture }>; source: string } {
  if (!sharedBase) sharedBase = [texture(new Float32Array(read(asset.data).buffer)), texture(matrices)]
  const tier = normalizeActivityDetail(detail)
  const useBalanced = tier === 'balanced' && bakedBalanced.balancedIndices !== undefined && bakedBalanced.balancedCorners !== undefined
  const stride = tier === 'low' ? asset.lowCorners : useBalanced ? bakedBalanced.balancedCorners! : asset.corners
  const rawIndices = tier === 'low' ? asset.lowIndices : useBalanced ? bakedBalanced.balancedIndices! : asset.indices
  let indexTex = tierIndices.get(tier)
  if (!indexTex) {
    indexTex = texture(new Uint32Array(read(rawIndices).buffer))
    tierIndices.set(tier, indexTex)
  }
  const texel = (name: string, rows: number) => `vec4 ${name}At(float pixel) { return texture2D(${name}, vec2((mod(pixel,1024.0)+.5)/1024.0,(floor(pixel/1024.0)+.5)/${rows.toFixed(1)})); }`
  return {
    uniforms: { activityData: { value: sharedBase[0] }, activityMatrices: { value: sharedBase[1] }, activityIndices: { value: indexTex } },
    source: `
      attribute vec4 passengerActivity;
      attribute vec2 passengerGarment;
      uniform sampler2D activityData;
      uniform sampler2D activityMatrices;
      uniform sampler2D activityIndices;
      bool passengerUsesActivityRig() {
        ${staffWork ? 'if (passengerActivity.x < 0.0) return true;' : ''}
        return passengerActivity.x>.5 && passengerActivity.x!=12.0 && passengerActivity.x!=13.0;
      }
      ${staffWork}
      ${texel('activityData', sharedBase[0].image.height)}
      ${texel('activityMatrices', sharedBase[1].image.height)}
      ${texel('activityIndices', indexTex.image.height)}
      float activityVertex() {
        float corner = passengerOutfit * ${stride.toFixed(1)} + (passengerVertex < ${stride.toFixed(1)} ? passengerVertex : 0.0);
        vec4 packed = activityIndicesAt(floor(corner / 4.0));
        return packed[int(mod(corner,4.0))];
      }
      mat4 activityMatrix(float rig, float action, float frame, float bone) {
        float a=floor(frame), b=min(a+1.0,${(asset.samples-1).toFixed(1)}), blend=fract(frame);
        if(action>=${asset.activities.length.toFixed(1)}) b=mod(a+1.0,${asset.samples.toFixed(1)});
        float start=(rig*${(asset.activities.length+3).toFixed(1)}+action)*${(asset.samples*asset.boneCount*4).toFixed(1)}+bone*4.0;
        float px=start+a*${(asset.boneCount*4).toFixed(1)}, py=start+b*${(asset.boneCount*4).toFixed(1)};
        return mat4(mix(activityMatricesAt(px),activityMatricesAt(py),blend),
          mix(activityMatricesAt(px+1.0),activityMatricesAt(py+1.0),blend),
          mix(activityMatricesAt(px+2.0),activityMatricesAt(py+2.0),blend),
          mix(activityMatricesAt(px+3.0),activityMatricesAt(py+3.0),blend));
      }
      mat4 activityBone(float rig, float bone) {
        ${staffWork ? 'if (passengerActivity.x < 0.0) return staffWorkBone(bone);' : ''}
        float action = passengerActivity.x;
        float phase = passengerActivity.y / ${Math.max(...asset.durations).toFixed(1)};
        ${asset.durations.map((d, i) => `if (abs(action-${i.toFixed(1)})<.1) phase=passengerActivity.y/${d.toFixed(1)};`).join('\n')}
        float frame = clamp(phase,0.0,1.0)*${(asset.samples - 1).toFixed(1)};
        // Gate and door gestures leave locomotion on the travel-driven walk.
        bool arms = bone>=9.0&&bone<=14.0;
        if ((action==5.0||action==6.0||action==11.0)&&!arms) {
          action=${asset.activities.length.toFixed(1)}+mod(passengerActivity.w,3.0);
          frame=mod(passengerActivity.z,1.0)*${asset.samples.toFixed(1)};
        }
        float height=length(instanceMatrix[2].xyz);
        float fit=clamp((height-.5)*10.0,0.0,${(asset.fits.length-1).toFixed(1)});
        float hand=clamp(floor(passengerActivity.w/3.0),0.0,${(handModes-1).toFixed(1)});
        float lower=(rig*${asset.fits.length.toFixed(1)}+floor(fit))*${handModes.toFixed(1)}+hand;
        float upper=(rig*${asset.fits.length.toFixed(1)}+min(floor(fit)+1.0,${(asset.fits.length-1).toFixed(1)}))*${handModes.toFixed(1)}+hand;
        return activityMatrix(lower,action,frame,bone)*(1.0-fract(fit))+activityMatrix(upper,action,frame,bone)*fract(fit);
      }
      vec3 activityPosition(bool normal) {
        float vertex=activityVertex()*4.0;
        vec4 bind=activityDataAt(vertex), weights=activityDataAt(vertex+2.0), bones=activityDataAt(vertex+3.0);
        vec4 source=normal ? vec4(activityDataAt(vertex+1.0).xyz,0.0) : vec4(bind.xyz,1.0);
        // The skirt is the source skin with an inner-thigh bridge. Its source
        // leg weights handle walking and seating without a separate shell warp.
        vec3 p=vec3(0.0);
        for(int i=0;i<4;i++) if(weights[i]>.00001) p+=(activityBone(bind.w,bones[i])*source).xyz*weights[i];
        return vec3(p.z,p.x,p.y);
      }
      float activityRegion() { return activityDataAt(activityVertex()*4.0+1.0).w; }
    `,
  }
}
