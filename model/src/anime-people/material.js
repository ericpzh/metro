import * as T from 'three';

// Faithful Three.js port of unity/Assets/StationDesigner/Resources/StationAnimePerson.shader
// - Reads sRGB pigment atlases linearly (THREE.NoColorSpace) so alpha = 0.5 hair mask is exact
// - Double-sided ForwardLit pass (with gl_FrontFacing normal flip) so mirrored single-sided
//   garment patches (apron and skirt panels) render cleanly on both sides
// - Supports hairline-safe 3-stop dyed hair recolouring (ApplyAnimeHairDye)
// - Supports modular bag tinting (uTintColor)
// - Crisp two-step cel modulation + warm hemisphere/key lighting
// - Inverted-hull AnimeOutline pass using (1.0 - uv1.y) taper and atlas-tinted ink colour

const ANIME_VERTEX = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>

varying vec2 vUv;
varying vec3 vWorldNormal;
#ifdef CONTACT_MASK
  attribute float clothLayer;
  varying float vLayer;
#endif

void main() {
  vUv = uv;
  #ifdef CONTACT_MASK
    vLayer = clothLayer;
  #endif

  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>

  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>

  vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);

  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;

  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`;

const ANIME_HAIR_DYE_GLSL = /* glsl */ `
vec3 applyAnimeHairDye(vec4 pigment) {
  vec3 c = pigment.rgb;
  float hairMask = clamp(2.0 * (1.0 - pigment.a), 0.0, 1.0);
  if (uRareHair > 0.001 && hairMask > 0.001) {
    float pureHair = smoothstep(0.85, 0.98, hairMask);
    float rawBase = clamp((c.r - 0.044) / 0.111, 0.0, 1.0);
    float baseTone = mix(0.18, rawBase, pureHair);
    float glossBand = clamp((c.r - 0.165) / 0.110, 0.0, 1.0) * pureHair;
    vec3 dyed = mix(uHairShadow, uHairMid, baseTone);
    dyed = mix(dyed, uHairHighlight, glossBand);
    vec3 inkScalp = vec3(0.064, 0.068, 0.102);
    vec3 blended = clamp(c + hairMask * (dyed - inkScalp), 0.0, 1.0);
    c = mix(c, mix(blended, dyed, pureHair), uRareHair);
  }
  return c;
}
`;

const ANIME_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>

uniform sampler2D uAtlas;
uniform vec3 uTintColor;
uniform float uTone;
uniform float uRareHair;
uniform vec3 uHairShadow;
uniform vec3 uHairMid;
uniform vec3 uHairHighlight;
uniform vec3 uLightDir;
uniform sampler2D uLayers;
uniform bool uContactInk;

varying vec2 vUv;
varying vec3 vWorldNormal;

vec3 srgbToLinearApprox(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 linearToSrgbApprox(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}

${ANIME_HAIR_DYE_GLSL}

void main() {
  vec4 pigment = texture2D(uAtlas, vUv);
  vec3 srgb = applyAnimeHairDye(pigment);
  srgb *= uTintColor * uTone;

  vec3 n = normalize(vWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float key = dot(n, normalize(uLightDir));

  // Crisp two-step anime cel modulation on top of the painted atlas shading.
  float cel = 0.92 + 0.085 * smoothstep(-0.08, 0.12, key) + 0.035 * smoothstep(0.52, 0.94, key);
  vec3 albedo = srgbToLinearApprox(clamp(srgb * cel, 0.0, 1.0));

  float wrapKey = clamp(key * 0.5 + 0.5, 0.0, 1.0);
  vec3 skyAmb = mix(vec3(0.36, 0.38, 0.40), vec3(0.46, 0.49, 0.52), clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
  vec3 direct = vec3(0.66, 0.64, 0.60) * (0.62 + 0.38 * wrapKey);
  vec3 sceneLight = min(skyAmb + direct, vec3(1.14));
  vec3 litLinear = albedo * max(sceneLight, vec3(0.18));

  gl_FragColor = vec4(linearToSrgbApprox(clamp(litLinear, 0.0, 1.0)), 1.0);

  // The hull only outlines silhouettes. Mark a visible layer change on
  // one side of the boundary, even when both surfaces have the same depth.
  if (uContactInk) {
    vec2 px = 1.0 / vec2(textureSize(uLayers, 0));
    vec2 uv = gl_FragCoord.xy * px;
    float here = texture2D(uLayers, uv).r;
    float other = max(max(texture2D(uLayers, uv + vec2(px.x, 0)).r,
                          texture2D(uLayers, uv - vec2(px.x, 0)).r),
                      max(texture2D(uLayers, uv + vec2(0, px.y)).r,
                          texture2D(uLayers, uv - vec2(0, px.y)).r));
    vec3 ink = srgb * vec3(0.42, 0.31, 0.37) + vec3(0.053, 0.035, 0.068);
    if (here > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, ink, smoothstep(0.10, 0.19, other - here));
  }

  #include <logdepthbuf_fragment>
  #include <fog_fragment>
}
`;

const OUTLINE_VERTEX = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>

attribute vec2 uv1;
uniform float uOutlineWidth;

varying vec2 vUv;
varying float vFade;

void main() {
  vUv = uv;

  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>

  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>

  vec3 n = normalize(objectNormal);
  // Unity TurnaroundPassenger stores outline taper in uv1.y (0 = full outline, 1 = none).
  float taper = 1.0 - clamp(uv1.y, 0.0, 1.0);
  vec4 mvBase = modelViewMatrix * vec4(transformed, 1.0);
  float dist = length(mvBase.xyz);
  float distFade = 1.0 - smoothstep(14.0, 26.0, dist);
  vFade = distFade * taper;
  vec3 extruded = transformed + n * (uOutlineWidth * taper * distFade);

  vec4 mvPosition = modelViewMatrix * vec4(extruded, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`;

const OUTLINE_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>

uniform sampler2D uAtlas;
uniform vec3 uTintColor;
uniform float uTone;
uniform float uRareHair;
uniform vec3 uHairShadow;
uniform vec3 uHairMid;
uniform vec3 uHairHighlight;

varying vec2 vUv;
varying float vFade;

${ANIME_HAIR_DYE_GLSL}

void main() {
  if (vFade <= 0.01) discard;
  vec4 pigment = texture2D(uAtlas, vUv);
  vec3 c = applyAnimeHairDye(pigment);
  c *= uTintColor * uTone;
  // Matches StationAnimePerson.shader's soft dark-ink outline tint derived from the atlas colour.
  vec3 inkSrgb = clamp(c * vec3(0.42, 0.31, 0.37) + vec3(0.053, 0.035, 0.068), 0.0, 1.0);
  gl_FragColor = vec4(inkSrgb, 1.0);
  #include <logdepthbuf_fragment>
  #include <fog_fragment>
}
`;

export function createAnimePersonMaterial(texture = null) {
  return new T.ShaderMaterial({
    uniforms: T.UniformsUtils.merge([
      T.UniformsLib.fog,
      {
        uAtlas: { value: texture },
        uTintColor: { value: new T.Color(1, 1, 1) },
        uTone: { value: 1.0 },
        uRareHair: { value: 0.0 },
        uHairShadow: { value: new T.Vector3(0.212, 0.114, 0.078) },
        uHairMid: { value: new T.Vector3(0.431, 0.247, 0.161) },
        uHairHighlight: { value: new T.Vector3(0.678, 0.451, 0.322) },
        uLightDir: { value: new T.Vector3(-0.45, 0.72, 0.53).normalize() },
        uLayers: { value: null },
        uContactInk: { value: false },
      },
    ]),
    vertexShader: ANIME_VERTEX,
    fragmentShader: ANIME_FRAGMENT,
    fog: true,
    side: T.DoubleSide,
  });
}

// A depth-tested, single-channel mask of the visible clothes, hands and
// luggage. Reuse the main vertex shader so skinning and seated morphs match.
export function createContactInkPass() {
  const mask = new T.WebGLRenderTarget(1, 1, {
    format: T.RedFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter,
  });
  const material = new T.ShaderMaterial({
    defines: { CONTACT_MASK: 1 },
    vertexShader: ANIME_VERTEX,
    fragmentShader: `varying float vLayer;
      void main() { gl_FragColor = vec4(vLayer * 0.2, 0.0, 0.0, 1.0); }`,
    side: T.DoubleSide,
  });
  const size = new T.Vector2(), black = new T.Color(0);
  const layer = 1;
  return (renderer, scene, camera, rigs) => {
    let enabled = false;
    for (const rig of rigs) {
      const active = rig.root.visible && rig.showOutline && !!rig.bodyMesh;
      rig.bodyMat.uniforms.uContactInk.value = active;
      if (!active) continue;
      enabled = true;
      rig.bodyMat.uniforms.uLayers.value = mask.texture;
      rig.bodyMesh.layers.enable(layer);
      rig.bagMesh?.layers.enable(layer);
    }
    if (!enabled) return;
    renderer.getDrawingBufferSize(size);
    mask.setSize(size.x, size.y);
    const { background, overrideMaterial } = scene;
    const original = camera.layers.mask, target = renderer.getRenderTarget();
    try {
      camera.layers.set(layer);
      scene.background = black;
      scene.overrideMaterial = material;
      renderer.setRenderTarget(mask);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(target);
      scene.overrideMaterial = overrideMaterial;
      scene.background = background;
      camera.layers.mask = original;
    }
  };
}

export function createAnimeOutlineMaterial(texture = null) {
  return new T.ShaderMaterial({
    uniforms: T.UniformsUtils.merge([
      T.UniformsLib.fog,
      {
        uAtlas: { value: texture },
        uTintColor: { value: new T.Color(1, 1, 1) },
        uTone: { value: 1.0 },
        uRareHair: { value: 0.0 },
        uHairShadow: { value: new T.Vector3(0.212, 0.114, 0.078) },
        uHairMid: { value: new T.Vector3(0.431, 0.247, 0.161) },
        uHairHighlight: { value: new T.Vector3(0.678, 0.451, 0.322) },
        uOutlineWidth: { value: 0.00175 },
      },
    ]),
    vertexShader: OUTLINE_VERTEX,
    fragmentShader: OUTLINE_FRAGMENT,
    fog: true,
    side: T.BackSide,
  });
}

export function applyHairSwatchToMaterial(material, swatch) {
  if (!material?.uniforms) return;
  if (!swatch || !swatch.dyed) {
    material.uniforms.uRareHair.value = 0.0;
    return;
  }
  material.uniforms.uRareHair.value = 1.0;
  material.uniforms.uHairShadow.value.set(swatch.shadow[0], swatch.shadow[1], swatch.shadow[2]);
  material.uniforms.uHairMid.value.set(swatch.mid[0], swatch.mid[1], swatch.mid[2]);
  material.uniforms.uHairHighlight.value.set(swatch.highlight[0], swatch.highlight[1], swatch.highlight[2]);
}

export function applyTintHexToMaterial(material, hex) {
  if (!material?.uniforms) return;
  const c = new T.Color(hex ?? '#ffffff');
  // Keep sRGB numeric tint to match StationAnimePerson.shader's sRGB space
  const r = ((c.getHex() >> 16) & 0xff) / 255;
  const g = ((c.getHex() >> 8) & 0xff) / 255;
  const b = (c.getHex() & 0xff) / 255;
  material.uniforms.uTintColor.value.setRGB(r, g, b);
}

/**
 * CPU mirror of ApplyAnimeHairDye for baking dyed hair & bag tint into a standard
 * MeshStandardMaterial texture when exporting a standalone GLB from the lab.
 */
export function bakeAtlasForGltf(texture, swatch, tintHex = '#ffffff') {
  const img = texture?.image;
  if (!img) return null;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  const tint = new T.Color(tintHex ?? '#ffffff').getHex();
  const tr = ((tint >> 16) & 0xff) / 255;
  const tg = ((tint >> 8) & 0xff) / 255;
  const tb = (tint & 0xff) / 255;
  const dyed = Boolean(swatch?.dyed);
  const sh = swatch?.shadow ?? [0, 0, 0];
  const md = swatch?.mid ?? [0, 0, 0];
  const hi = swatch?.highlight ?? [0, 0, 0];

  const smoothstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] / 255;
    let g = d[i + 1] / 255;
    let b = d[i + 2] / 255;
    const a = d[i + 3] / 255;
    if (dyed) {
      const hairMask = Math.max(0, Math.min(1, 2 * (1 - a)));
      if (hairMask > 0.001) {
        const pureHair = smoothstep(0.85, 0.98, hairMask);
        const rawBase = Math.max(0, Math.min(1, (r - 0.044) / 0.111));
        const baseTone = 0.18 + (rawBase - 0.18) * pureHair;
        const glossBand = Math.max(0, Math.min(1, (r - 0.165) / 0.110)) * pureHair;
        let dr = sh[0] + (md[0] - sh[0]) * baseTone;
        let dg = sh[1] + (md[1] - sh[1]) * baseTone;
        let db = sh[2] + (md[2] - sh[2]) * baseTone;
        dr += (hi[0] - dr) * glossBand;
        dg += (hi[1] - dg) * glossBand;
        db += (hi[2] - db) * glossBand;
        const br = Math.max(0, Math.min(1, r + hairMask * (dr - 0.064)));
        const bg = Math.max(0, Math.min(1, g + hairMask * (dg - 0.068)));
        const bb = Math.max(0, Math.min(1, b + hairMask * (db - 0.102)));
        r = br + (dr - br) * pureHair;
        g = bg + (dg - bg) * pureHair;
        b = bb + (db - bb) * pureHair;
      }
    }
    d[i] = Math.round(Math.max(0, Math.min(1, r * tr)) * 255);
    d[i + 1] = Math.round(Math.max(0, Math.min(1, g * tg)) * 255);
    d[i + 2] = Math.round(Math.max(0, Math.min(1, b * tb)) * 255);
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  const out = new T.CanvasTexture(canvas);
  out.flipY = false;
  out.colorSpace = T.SRGBColorSpace;
  out.needsUpdate = true;
  return out;
}
