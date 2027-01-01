import { finishFrame } from './finishFrame.ts'
import { Color, MeshStandardMaterial } from 'three'
import { injectRoomNightField } from './roomNightField.ts'

const varyings = /* glsl */ `
varying vec3 vLatticeFace;
varying vec3 vLatticeX;
varying vec3 vLatticeY;
`

const latticeRelief = /* glsl */ `
vec3 latticeBandIntegral(vec3 phase, vec3 width) {
  return floor(phase) * width + min(fract(phase), width);
}

vec3 latticeBand(vec3 phase, vec3 width, vec3 radius) {
  return clamp((latticeBandIntegral(phase + radius, width) -
    latticeBandIntegral(phase - radius, width)) / (2.0 * radius), 0.0, 1.0);
}

uniform vec3 latticeTint;
uniform float latticeCrosswise;
void applyLattice(vec3 eye, vec3 geometricNormal, vec3 vertexShade, inout vec3 albedo,
  inout vec3 surfaceNormal, inout float roughness, inout float metalness) {
  // Two runners and a diagonal form a repeating pair of open triangular bays.
  bool crosswise = latticeCrosswise > 0.5;
  vec3 cycle = vec3(vLatticeFace.xy, crosswise ? vLatticeFace.x + vLatticeFace.y : vLatticeFace.x - vLatticeFace.y);
  vec3 radius = max(vec3(0.001), 0.5 * fwidth(cycle));
  float facing = dot(eye, geometricNormal);
  if (!gl_FrontFacing || facing <= 0.0) return;

  vec3 axisX = normalize(vLatticeX);
  vec3 axisY = normalize(vLatticeY);
  vec2 recess = -vec2(dot(eye, axisX), dot(eye, axisY)) * 0.13 /
    (vec2(length(vLatticeX), length(vLatticeY)) * max(0.025, facing));
  vec3 sweep = clamp(vec3(recess, crosswise ? recess.x + recess.y : recess.x - recess.y), -1.0, 1.0);
  vec3 width = vec3(0.048, 0.048, 0.048 * sqrt(2.0));
  vec3 phase = fract(cycle + width * 0.5);
  vec3 front = latticeBand(phase, width, radius);
  vec3 covered = latticeBand(phase + max(vec3(0.0), sweep), min(vec3(1.0), width + abs(sweep)), radius);
  float face = 1.0 - (1.0 - front.x) * (1.0 - front.y) * (1.0 - front.z);
  float metal = 1.0 - (1.0 - covered.x) * (1.0 - covered.y) * (1.0 - covered.z);
  float side = max(0.0, metal - face);
  vec3 sideWeight = max(vec3(0.0), covered - front) * -sign(sweep);
  vec3 sideNormal = sideWeight.x * axisX + sideWeight.y * axisY +
    sideWeight.z * normalize(crosswise ? axisX + axisY : axisX - axisY);
  surfaceNormal = normalize(surfaceNormal * (1.0 - 0.8 * side) + sideNormal);
  albedo = vertexShade * (vec3(0.016, 0.017, 0.020) * (1.0 - metal) + latticeTint * (face + 0.63 * side));
  roughness = mix(0.85, roughness, metal);
  metalness *= metal;
}
`

/** Draw the sides of the metal runners into a backed recess on a flat underside. */
export class TriangularLatticeMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    shader.uniforms.latticeTint = { value: new Color(this.userData.latticeTint) }
    shader.uniforms.latticeCrosswise = { value: this.userData.latticeCrosswise ? 1.0 : 0.0 }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${finishFrame}${varyings}`)
      .replace('#include <project_vertex>', `
        bool latticeIsWall = abs(normal.z) < 0.5;
        vec3 latticeAcross = latticeIsWall && abs(normal.x) > abs(normal.y)
          ? vec3(0.0, 1.0, 0.0)
          : vec3(1.0, 0.0, 0.0);
        vec3 latticeUp = latticeIsWall ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vLatticeFace = vec3(dot(position, latticeAcross), dot(position, latticeUp), normal.z);
        applyFinishFrame(vLatticeFace, latticeAcross, latticeUp);
        mat3 latticeToView = mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          latticeToView *= mat3(instanceMatrix);
        #endif
        #ifdef USE_BATCHING
          latticeToView *= mat3(batchingMatrix);
        #endif
        vLatticeX = latticeToView * latticeAcross;
        vLatticeY = latticeToView * latticeUp;
        #include <project_vertex>
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${varyings}\n${latticeRelief}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 latticeEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        vec3 latticeShade = vec3(1.0);
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          latticeShade = vColor.rgb;
        #endif
        applyLattice(latticeEye, nonPerturbedNormal, latticeShade, diffuseColor.rgb, normal, roughnessFactor, metalnessFactor);
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    return this.userData.latticeCrosswise ? 'station-triangular-lattice-cross' : 'station-triangular-lattice'
  }
}
