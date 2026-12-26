import * as T from 'three';

/**
 * High-resolution, soft-fabric / soft-leather sculpted 3D bag body builders for all 5
 * passenger bag families (`daypack`, `hiking`, `shoulder`, `crossbody`, `handbag`/`purse`).
 *
 * Replaces the legacy 6-ring hexagonal/conical procedural bag bodies with rounded, pillowed
 * anime commuter bags featuring:
 *  - Smooth superellipse & dome silhouettes with natural lower gravity fullness & soft folds
 *  - Real 3D pockets, fold-over flaps, top grab handles, piping, brass clasps & D-ring lugs
 *  - Exact 3D attachment socket coordinates returned directly to `bag-fit.js` so every strap
 *    and handle plugs cleanly into the bag hardware with zero floating gaps.
 *
 * All UVs map onto clean woven/draped/trim/brass regions of `AnimeBagAtlas.png` so existing
 * per-outfit `bagColorHex` tints apply naturally without painted-on low-res artifacts.
 */

const ATLAS_UV = {
  // Clean fine canvas twill weave (neutral light gray, tints cleanly to any bagColorHex)
  canvasWeave: { u0: 0.014, u1: 0.106, v0: 0.770, v1: 0.986 },
  // Soft draped cloth weave with subtle vertical folds & fine herringbone texture
  softFabric: { u0: 0.600, u1: 0.842, v0: 0.660, v1: 0.806 },
  // Smooth structured leather / subtle sheen
  smoothLeather: { u0: 0.478, u1: 0.580, v0: 0.706, v1: 0.818 },
  // Dark charcoal webbing / zipper track / reinforcement trim
  darkTrim: { u0: 0.908, u1: 0.988, v0: 0.872, v1: 0.986 },
  // Warm brass / gold hardware (D-rings, snap clasps, buckles)
  brass: { u0: 0.336, u1: 0.370, v0: 0.584, v1: 0.606 },
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Signed power for smooth superellipse (`p = 2` ellipse, `p = 3..4.5` soft rounded rectangle). */
function spow(v, p) {
  return Math.sign(v) * Math.pow(Math.abs(v), p);
}

function makeWeights(b0, w0, b1 = 0, w1 = 0) {
  const sum = w0 + w1 || 1;
  return { idx: [b0, b1, 0, 0], w: [w0 / sum, w1 / sum, 0, 0] };
}

/** Merge multiple raw part arrays into one combined part object. */
export function mergeRawParts(parts) {
  const positions = [];
  const normals = [];
  const uv0 = [];
  const uv1 = [];
  const skinIndex = [];
  const skinWeight = [];
  const indices = [];

  for (const part of parts) {
    const base = positions.length / 3;
    for (let i = 0; i < part.positions.length; i++) positions.push(part.positions[i]);
    for (let i = 0; i < part.normals.length; i++) normals.push(part.normals[i]);
    for (let i = 0; i < part.uv0.length; i++) uv0.push(part.uv0[i]);
    for (let i = 0; i < part.uv1.length; i++) uv1.push(part.uv1[i]);
    for (let i = 0; i < part.skinIndex.length; i++) skinIndex.push(part.skinIndex[i]);
    for (let i = 0; i < part.skinWeight.length; i++) skinWeight.push(part.skinWeight[i]);
    for (let i = 0; i < part.indices.length; i++) indices.push(base + part.indices[i]);
  }
  return { positions, normals, uv0, uv1, skinIndex, skinWeight, indices };
}

/**
 * Recompute smooth outward vertex normals for a raw mesh part, welding coincident positions
 * across UV seams so cylindrical/pillowed bag bodies have zero seam shading breaks.
 */
function computeSmoothNormals(positions, indices) {
  const vCount = positions.length / 3;
  const acc = new Float64Array(vCount * 3);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  const ab = new T.Vector3(), ac = new T.Vector3(), fn = new T.Vector3();

  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i], i1 = indices[i + 1], i2 = indices[i + 2];
    a.set(positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]);
    b.set(positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]);
    c.set(positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    fn.crossVectors(ab, ac); // area-weighted outward normal
    for (const vi of [i0, i1, i2]) {
      acc[vi * 3] += fn.x;
      acc[vi * 3 + 1] += fn.y;
      acc[vi * 3 + 2] += fn.z;
    }
  }

  // Weld normals across coincident seam vertices
  const byKey = new Map();
  for (let i = 0; i < vCount; i++) {
    const k = `${Math.round(positions[i * 3] * 4000)},${Math.round(positions[i * 3 + 1] * 4000)},${Math.round(positions[i * 3 + 2] * 4000)}`;
    let g = byKey.get(k);
    if (!g) { g = []; byKey.set(k, g); }
    g.push(i);
  }
  const out = new Array(vCount * 3);
  for (const g of byKey.values()) {
    let nx = 0, ny = 0, nz = 0;
    for (const vi of g) {
      nx += acc[vi * 3];
      ny += acc[vi * 3 + 1];
      nz += acc[vi * 3 + 2];
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const vi of g) {
      out[vi * 3] = nx;
      out[vi * 3 + 1] = ny;
      out[vi * 3 + 2] = nz;
    }
  }
  return out;
}

/**
 * Build a closed, smoothly pillowed lofted 3D surface from parametric `evalPoint(u, v)`
 * where `u ∈ [0, 1]` wraps CCW around `+Y` (`x ~ sin(2πu), z ~ cos(2πu)`) and
 * `v ∈ [0, 1]` goes from bottom pole (`0`) to top pole (`1`).
 * Guarantees outward CCW winding (`+u × +v = outward`) and welded smooth normals.
 */
function buildClosedLoft(nU, nV, evalPoint, uvRect, boneIdx, { outlineTaper = 0.0 } = {}) {
  const positions = [];
  const uv0 = [];
  const uv1 = [];
  const skinIndex = [];
  const skinWeight = [];
  const indices = [];

  const cols = nU + 1;
  const w = makeWeights(boneIdx, 1);

  for (let j = 0; j <= nV; j++) {
    const v = j / nV;
    for (let k = 0; k <= nU; k++) {
      const u = k / nU;
      const p = evalPoint(u, v);
      positions.push(p.x, p.y, p.z);
      // Mirror u cleanly in [0, 1] across seam so texture is seamless
      const uTex = u <= 0.5 ? u * 2 : (1 - u) * 2;
      uv0.push(lerp(uvRect.u0, uvRect.u1, uTex), lerp(uvRect.v0, uvRect.v1, 1 - v));
      uv1.push(0, outlineTaper);
      skinIndex.push(w.idx[0], w.idx[1], w.idx[2], w.idx[3]);
      skinWeight.push(w.w[0], w.w[1], w.w[2], w.w[3]);
    }
  }

  for (let j = 0; j < nV; j++) {
    const r0 = j * cols;
    const r1 = (j + 1) * cols;
    for (let k = 0; k < nU; k++) {
      const a = r0 + k, b = r0 + k + 1, c = r1 + k, d = r1 + k + 1;
      // Avoid degenerate pole triangles when pole collapses
      if (j > 0) indices.push(a, b, d);
      if (j < nV - 1) indices.push(a, d, c);
    }
  }

  const normals = computeSmoothNormals(positions, indices);
  return { positions, normals, uv0, uv1, skinIndex, skinWeight, indices };
}

/**
 * Build a smooth rounded-box / pillowed pad centered at `center` with half-extents `(hx, hy, hz)`
 * and superellipse exponent `exp` (`0.45..0.68`: higher = rounder pillow, lower = crisper corners).
 * Optional `deformFn(p, nx, ny, nz)` lets callers sculpt pockets, flaps, clasps, or gussets.
 */
function buildPillowedBox(center, hx, hy, hz, uvRect, boneIdx, {
  nU = 28,
  nV = 14,
  expH = 0.62,
  expV = 0.52,
  outlineTaper = 0.0,
  deformFn = null,
} = {}) {
  return buildClosedLoft(nU, nV, (u, v) => {
    const phi = lerp(-Math.PI * 0.5, Math.PI * 0.5, v);
    const theta = u * Math.PI * 2;
    const cPhi = Math.cos(phi);
    const sPhi = Math.sin(phi);
    const rHoriz = Math.pow(Math.max(0, cPhi), expV);
    const sx = spow(Math.sin(theta), expH);
    const sz = spow(Math.cos(theta), expH);
    const sy = spow(sPhi, expV);
    const p = new T.Vector3(
      center.x + hx * rHoriz * sx,
      center.y + hy * sy,
      center.z + hz * rHoriz * sz
    );
    if (deformFn) deformFn(p, rHoriz * sx, sy, rHoriz * sz, u, v);
    return p;
  }, uvRect, boneIdx, { outlineTaper });
}

/**
 * Build a small smooth 3D tube loop (used for top carry grab handle, D-ring hardware loops,
 * and backpack compression straps).
 */
function buildTubeArc(pts, radiusX, radiusY, uvRect, boneIdx, { radialSegs = 8, outlineTaper = 0.0 } = {}) {
  const n = pts.length;
  const tangents = [];
  const normals = [];
  const binormals = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    const Tv = next.clone().sub(prev);
    if (Tv.lengthSq() < 1e-10) Tv.set(0, 1, 0);
    else Tv.normalize();
    tangents.push(Tv);
    let Nv;
    if (i === 0) {
      Nv = Math.abs(Tv.y) < 0.85 ? new T.Vector3(0, 1, 0) : new T.Vector3(0, 0, 1);
      Nv.addScaledVector(Tv, -Nv.dot(Tv)).normalize();
    } else {
      // Parallel transport from previous normal
      const prevT = tangents[i - 1];
      const q = new T.Quaternion().setFromUnitVectors(prevT, Tv);
      Nv = normals[i - 1].clone().applyQuaternion(q);
      Nv.addScaledVector(Tv, -Nv.dot(Tv)).normalize();
    }
    normals.push(Nv);
    binormals.push(new T.Vector3().crossVectors(Tv, Nv).normalize());
  }

  const cols = radialSegs + 1;
  const positions = [];
  const uv0 = [];
  const uv1 = [];
  const skinIndex = [];
  const skinWeight = [];
  const indices = [];
  const w = makeWeights(boneIdx, 1);
  const tmp = new T.Vector3();

  for (let i = 0; i < n; i++) {
    const vf = i / Math.max(1, n - 1);
    for (let k = 0; k <= radialSegs; k++) {
      const a = (k / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      tmp.copy(pts[i]).addScaledVector(normals[i], ca * radiusY).addScaledVector(binormals[i], sa * radiusX);
      positions.push(tmp.x, tmp.y, tmp.z);
      uv0.push(lerp(uvRect.u0, uvRect.u1, k / radialSegs), lerp(uvRect.v0, uvRect.v1, vf));
      uv1.push(0, outlineTaper);
      skinIndex.push(w.idx[0], w.idx[1], w.idx[2], w.idx[3]);
      skinWeight.push(w.w[0], w.w[1], w.w[2], w.w[3]);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const r0 = i * cols, r1 = (i + 1) * cols;
    for (let k = 0; k < radialSegs; k++) {
      indices.push(r0 + k, r0 + k + 1, r1 + k + 1, r0 + k, r1 + k + 1, r1 + k);
    }
  }
  const normalsArr = computeSmoothNormals(positions, indices);
  return { positions, normals: normalsArr, uv0, uv1, skinIndex, skinWeight, indices };
}

/**
 * 1) Sculpted Soft-Fabric Commuter Daypack & Technical Hiking Pack
 *    Returns `{ mesh, sockets: { upperLeft, upperRight, lowerLeft, lowerRight }, packFrontZ, packTopY, packBotY, packHalfW }`
 */
export function buildSculptedBackpack(isHiking, s, backSurfaceZ, hipY, shY, backAt) {
  const parts = [];
  const boneIdx = 1; // Chest

  const packHalfW = (isHiking ? 0.132 : 0.126) * s;
  const packHeight = (isHiking ? 0.375 : 0.345) * s;
  const packDepth = (isHiking ? 0.165 : 0.148) * s;
  const packTopY = Math.min(shY + 0.025 * s, hipY + (isHiking ? 0.375 : 0.348) * s);
  const packBotY = packTopY - packHeight;
  const packMidY = 0.5 * (packTopY + packBotY);
  const packFrontZ = backSurfaceZ;
  const packCenterZ = packFrontZ - packDepth * 0.5;
  const packBackZ = packFrontZ - packDepth;

  // Redistribute rings toward mid-back where the fractional height power
  // otherwise leaves a long straight span across waistband and yoke details.
  const mainBody = buildClosedLoft(32, 28, (u, row) => {
    const t = 2 * row - 1;
    const v = 0.5 + 0.5 * spow(t, 2);
    const theta = u * Math.PI * 2;
    const phi = lerp(-Math.PI * 0.5, Math.PI * 0.5, v);
    const cPhi = Math.cos(phi);
    const sPhi = Math.sin(phi);

    // Classic commuter daypack profile:
    //  - Rounded dome arch across top (v > 0.62)
    //  - Slightly fuller, softly gravity-weighted lower belly (v ~ 0.18..0.48)
    //  - Clean rounded bottom gusset (no pointy hexagon!)
    const domeT = smoothstep(0.58, 1.0, v);
    const expH = lerp(0.58, 0.88, domeT); // softer rounded rectangle at base -> smooth circle dome at top
    const expV = lerp(0.46, 0.72, domeT);
    const rHoriz = Math.pow(Math.max(0, cPhi), expV);

    const sx = spow(Math.sin(theta), expH);
    const sz = spow(Math.cos(theta), expH);
    const sy = spow(sPhi, expV);

    // Subtle gravity fullness at bottom half + gentle top taper
    const widthScale = lerp(1.04, 0.88, smoothstep(0.20, 0.88, v));
    // Backpad (cos(theta) > 0, facing wearer's +Z back) stays flatter & ergonomic;
    // rear face (cos(theta) < 0, facing away -Z) pillows out naturally with bottom gravity belly!
    const isFrontPad = sz > 0;
    const depthScale = isFrontPad
      ? lerp(0.84, 0.76, domeT)
      : lerp(1.08, 0.86, smoothstep(0.15, 0.88, v));

    // Gentle fabric tension creases near lower side seams (organic cloth feel, never rigid!)
    const foldWave = Math.sin(theta * 4 + v * 5) * 0.0018 * s * (1 - domeT) * rHoriz;

    const x = packHalfW * widthScale * rHoriz * sx;
    const y = packMidY + (packHeight * 0.5) * sy;
    let z = packCenterZ + (packDepth * 0.5) * depthScale * rHoriz * sz + (isFrontPad ? 0 : foldWave);
    // Only the soft inner panel conforms. Feather into the rounded gusset
    // and dome so the pocket, hardware and outer shell retain their shape.
    if (isFrontPad && backAt) {
      const contact = smoothstep(0.28, 0.85, sz) * smoothstep(0.55, 0.89, rHoriz);
      const surface = backAt(x, y);
      if (surface != null) {
        const pad = Math.min(surface + 0.001 * s, packFrontZ + 0.026 * s);
        z = lerp(z, pad, contact);
      }
    }
    return new T.Vector3(x, y, z);
  }, ATLAS_UV.softFabric, boneIdx);
  parts.push(mainBody);

  // B. 3D Sculpted Lower-Rear Front Zipper Pocket (pillowed soft pouch with rounded corners!)
  const pocketW = packHalfW * 0.76;
  const pocketH = packHeight * 0.25;
  const pocketD = 0.022 * s;
  const pocketY = packBotY + packHeight * 0.26;
  const pocketZ = packBackZ - pocketD * 0.35;
  parts.push(buildPillowedBox(
    new T.Vector3(0, pocketY, pocketZ),
    pocketW, pocketH * 0.5, pocketD,
    ATLAS_UV.canvasWeave, boneIdx,
    {
      nU: 24, nV: 12, expH: 0.52, expV: 0.48,
      deformFn: (p, nx, ny, nz) => {
        // Curve slightly to hug the rounded pack rear face
        p.z += (nx * nx) * 0.012 * s;
        // Soft bottom puff
        if (ny < 0 && nz < 0) p.z -= 0.004 * s * Math.abs(ny);
      },
    }
  ));

  // C. Crisp 3D Zipper Welt Strip across top of pocket + main dome zipper track
  parts.push(buildPillowedBox(
    new T.Vector3(0, pocketY + pocketH * 0.36, pocketZ - pocketD * 0.85),
    pocketW * 0.90, 0.0045 * s, 0.004 * s,
    ATLAS_UV.darkTrim, boneIdx,
    { nU: 16, nV: 6, expH: 0.45, expV: 0.45, outlineTaper: 0.6 }
  ));

  // D. 3D Top Carry Grab Loop (curved webbing handle on top of the dome!)
  const grabPts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const ang = lerp(-Math.PI * 0.46, Math.PI * 0.46, t);
    grabPts.push(new T.Vector3(
      Math.sin(ang) * 0.036 * s,
      packTopY - 0.012 * s + Math.cos(ang) * 0.034 * s,
      packCenterZ + 0.012 * s
    ));
  }
  parts.push(buildTubeArc(grabPts, 0.0065 * s, 0.0038 * s, ATLAS_UV.darkTrim, boneIdx, { radialSegs: 8 }));

  // E. 3D Reinforced Lower-Side Strap Anchor Tabs (triangle gusset loops protruding cleanly from
  //    lower-left & lower-right corners so lower shoulder straps physically connect INTO them!)
  const lowerTabY = packBotY + 0.048 * s;
  const lowerTabZ = packFrontZ - packDepth * 0.30; // firmly embedded in the pack side-front gusset!
  const lowerTabX = packHalfW * 0.94;
  for (const side of [1, -1]) {
    parts.push(buildPillowedBox(
      new T.Vector3(side * (lowerTabX + 0.006 * s), lowerTabY, lowerTabZ + 0.010 * s),
      0.014 * s, 0.018 * s, 0.022 * s,
      ATLAS_UV.darkTrim, boneIdx,
      {
        nU: 14, nV: 8, expH: 0.55, expV: 0.55,
        deformFn: (p, nx, ny, nz) => {
          // Taper forward into the strap connection socket
          if (nz > 0) p.y = lerp(p.y, lowerTabY, 0.25 * nz);
        },
      }
    ));
  }

  // F. Hiking-only extras: Soft draped top lid hood + twin compression webbing straps + twin side pockets
  if (isHiking) {
    const lidCenterY = packTopY - 0.015 * s;
    const lidCenterZ = packCenterZ - 0.014 * s;
    const lidHx = packHalfW * 1.02;
    const lidHy = 0.056 * s;
    const lidHz = packDepth * 0.56;
    const lidExpH = 0.62;
    const lidExpV = 0.55;

    // Draped rounded top lid hood
    parts.push(buildPillowedBox(
      new T.Vector3(0, lidCenterY, lidCenterZ),
      lidHx, lidHy, lidHz,
      ATLAS_UV.canvasWeave, boneIdx,
      {
        nU: 28, nV: 12, expH: lidExpH, expV: lidExpV,
        deformFn: (p, nx, ny, nz) => {
          if (nz < 0) p.y -= 0.018 * s * (-nz);
        },
      }
    ));

    // Exact helper for a point on the lid's outer rear-top silhouette at normalized xFrac
    const evalLidSurface = (side, xFrac, phi) => {
      // Solve theta on the rear (-Z) half where spow(sin(theta), lidExpH) ≈ xFrac
      const sinT = Math.pow(clamp(xFrac, 0, 0.99), 1 / lidExpH);
      const cosT = -Math.sqrt(Math.max(0, 1 - sinT * sinT)); // rear half (-Z)
      const cPhi = Math.cos(phi);
      const sPhi = Math.sin(phi);
      const rH = Math.pow(Math.max(0, cPhi), lidExpV);
      const sx = spow(sinT, lidExpH);
      const sz = spow(cosT, lidExpH);
      const sy = spow(sPhi, lidExpV);
      const nz = rH * sz;
      const x = side * lidHx * rH * sx;
      const y = lidCenterY + lidHy * sy - (nz < 0 ? 0.018 * s * (-nz) : 0);
      const z = lidCenterZ + lidHz * nz;
      return new T.Vector3(x, y, z);
    };

    // Exact helper for the main pack's rear surface Z at (x = side*strapX, y)
    const evalPackRearZ = (strapX, y) => {
      const sy = clamp((y - packMidY) / (packHeight * 0.5), -0.96, 0.96);
      const v = clamp(0.5 + 0.5 * Math.asin(spow(sy, 1 / 0.55)) / (Math.PI * 0.5), 0.05, 0.95);
      const domeT = smoothstep(0.58, 1.0, v);
      const expH = lerp(0.58, 0.88, domeT);
      const expV = lerp(0.46, 0.72, domeT);
      const phi = lerp(-Math.PI * 0.5, Math.PI * 0.5, v);
      const rH = Math.pow(Math.max(0, Math.cos(phi)), expV);
      const widthScale = lerp(1.04, 0.88, smoothstep(0.20, 0.88, v));
      const depthScale = lerp(1.08, 0.86, smoothstep(0.15, 0.88, v));
      const sx = clamp(Math.abs(strapX) / Math.max(1e-5, packHalfW * widthScale * rH), 0, 0.98);
      const sinT = Math.pow(sx, 1 / expH);
      const cosT = -Math.sqrt(Math.max(0, 1 - sinT * sinT));
      return packCenterZ + (packDepth * 0.5) * depthScale * rH * spow(cosT, expH);
    };

    // Twin rounded side utility/water-bottle pockets + flush surface-hugging lid compression straps
    for (const side of [1, -1]) {
      parts.push(buildPillowedBox(
        new T.Vector3(side * (packHalfW + 0.012 * s), packBotY + packHeight * 0.32, packCenterZ - 0.012 * s),
        0.024 * s, 0.062 * s, 0.044 * s,
        ATLAS_UV.canvasWeave, boneIdx,
        { nU: 18, nV: 10, expH: 0.62, expV: 0.52 }
      ));

      const strapX = packHalfW * 0.44;
      const xFrac = strapX / lidHx;
      const compPts = [];
      // 1) Start embedded cleanly inside top crown of the lid (zero floating top end!)
      const pTop0 = evalLidSurface(side, xFrac, 1.18);
      compPts.push(new T.Vector3(side * strapX, pTop0.y - 0.005 * s, pTop0.z + 0.014 * s));
      // 2) Hug smoothly over the curved top & rear face of the lid hood
      for (let i = 0; i <= 7; i++) {
        const phi = lerp(1.12, -0.52, i / 7);
        const pLid = evalLidSurface(side, xFrac, phi);
        // Offset 2.5 mm outward along lid curve normal so webbing sits flush on top of canvas
        const outY = Math.max(0, Math.sin(phi)) * 0.0025 * s;
        const outZ = -Math.max(0.2, Math.cos(phi)) * 0.0025 * s;
        compPts.push(new T.Vector3(side * strapX, pLid.y + outY, pLid.z + outZ));
      }
      // 3) Drop snugly below lid overhang onto the main pack rear face and embed cleanly inside!
      const lidLip = compPts[compPts.length - 1];
      const botY = packTopY - 0.145 * s;
      const midY = lerp(lidLip.y, botY, 0.45);
      const midZ = evalPackRearZ(strapX, midY) - 0.0025 * s;
      const botZ = evalPackRearZ(strapX, botY) - 0.0015 * s;
      compPts.push(new T.Vector3(side * strapX, midY, Math.min(midZ, lerp(lidLip.z, midZ, 0.7))));
      compPts.push(new T.Vector3(side * strapX, botY + 0.008 * s, botZ));
      // Final point tucked firmly 10 mm inside the main pack rear canvas (zero floating tail!)
      compPts.push(new T.Vector3(side * strapX, botY, botZ + 0.012 * s));

      parts.push(buildTubeArc(compPts, 0.0085 * s, 0.0030 * s, ATLAS_UV.darkTrim, boneIdx, { radialSegs: 6 }));

      // Brass buckle seated flush right on the compression strap below the lid lip!
      const bucklePt = compPts[compPts.length - 3];
      parts.push(buildPillowedBox(
        new T.Vector3(bucklePt.x, bucklePt.y, bucklePt.z - 0.003 * s),
        0.0105 * s, 0.0095 * s, 0.0045 * s,
        ATLAS_UV.brass, boneIdx,
        { nU: 12, nV: 6, expH: 0.42, expV: 0.42, outlineTaper: 0.5 }
      ));
    }
  }

  // Exact strap connection sockets (embedded right inside the pack upper back & lower side tabs!)
  const upperY = packTopY - 0.032 * s;
  const upperZ = packFrontZ - 0.026 * s;
  const upperX = packHalfW * 0.64;
  const lowerSocketZ = lowerTabZ + 0.014 * s;
  const lowerSocketX = lowerTabX + 0.008 * s;

  return {
    mesh: mergeRawParts(parts),
    packFrontZ,
    packTopY,
    packBotY,
    packHalfW,
    sockets: {
      upperLeft: new T.Vector3(upperX, upperY, upperZ),
      upperRight: new T.Vector3(-upperX, upperY, upperZ),
      lowerLeft: new T.Vector3(lowerSocketX, lowerTabY, lowerSocketZ),
      lowerRight: new T.Vector3(-lowerSocketX, lowerTabY, lowerSocketZ),
    },
  };
}

/**
 * 2) Sculpted Soft-Slouch Fabric Shoulder Tote (`shoulder-left`, `shoulder-right`)
 *    Flat rounded top opening (ZERO pyramid cone!), soft pillowed canvas body with subtle
 *    slouch drape, plus 3D front & rear side-gusset strap anchor lugs!
 */
export function buildSculptedShoulderTote(side, s, centerX, topY, centerZ) {
  const parts = [];
  const boneIdx = 19; // Satchel

  const toteH = 0.224 * s;
  const halfW = 0.036 * s; // slim soft-slouch profile hugging the hip
  const halfD = 0.102 * s; // width along Z (front-to-back)
  const midY = topY - toteH * 0.5;

  // A. Soft pillowed fabric tote body (32 x 18) with slightly wider pinched top & soft slouch base
  const body = buildClosedLoft(32, 18, (u, v) => {
    const theta = u * Math.PI * 2;
    const phi = lerp(-Math.PI * 0.5, Math.PI * 0.5, v);
    const cPhi = Math.cos(phi);
    const sPhi = Math.sin(phi);

    // Superellipse transitions: crisp soft-rounded base -> fuller belly -> softly pinched top lip!
    const expH = lerp(0.54, 0.44, v);
    const expV = lerp(0.42, 0.34, v); // flat rounded top opening (NO pyramid cone!)
    const rHoriz = Math.pow(Math.max(0, cPhi), expV);

    const sx = spow(Math.sin(theta), expH);
    const sz = spow(Math.cos(theta), expH);
    const sy = spow(sPhi, expV);

    // Natural canvas tote silhouette: slightly narrower at top gusset thickness, gently wider along Z
    const xScale = lerp(1.06, 0.72, smoothstep(0.35, 0.96, v));
    const zScale = lerp(0.92, 1.05, smoothstep(0.15, 0.85, v));
    // Gentle soft-fabric slouch dip at center of top edge + organic vertical drape folds on outer wall
    const topDip = -0.010 * s * smoothstep(0.80, 1.0, v) * (1 - sz * sz);
    const drape = Math.sin(theta * 5 + 0.4) * 0.0022 * s * Math.sin(v * Math.PI) * rHoriz;

    const x = centerX + (halfW * xScale * rHoriz * sx) + drape;
    const y = midY + (toteH * 0.5) * sy + topDip;
    const z = centerZ + (halfD * zScale * rHoriz * sz);
    return new T.Vector3(x, y, z);
  }, ATLAS_UV.softFabric, boneIdx);
  parts.push(body);

  // B. Crisp top rim piping / bound opening edge around the top opening
  const rimPts = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const sx = spow(Math.sin(a), 0.46);
    const sz = spow(Math.cos(a), 0.46);
    const dip = -0.010 * s * (1 - sz * sz);
    rimPts.push(new T.Vector3(
      centerX + halfW * 0.74 * sx,
      topY - 0.008 * s + dip,
      centerZ + halfD * 1.02 * sz
    ));
  }
  parts.push(buildTubeArc(rimPts, 0.0038 * s, 0.0042 * s, ATLAS_UV.canvasWeave, boneIdx, { radialSegs: 6, outlineTaper: 0.4 }));

  // C. Subtle 3D outer slip pocket on the outward-facing face of the tote
  parts.push(buildPillowedBox(
    new T.Vector3(centerX + side * (halfW * 0.95), midY - 0.018 * s, centerZ),
    0.008 * s, toteH * 0.25, halfD * 0.62,
    ATLAS_UV.canvasWeave, boneIdx,
    { nU: 20, nV: 10, expH: 0.48, expV: 0.48, outlineTaper: 0.3 }
  ));

  // D. 3D Front & Rear Side-Gusset Strap Anchor Lugs + Brass D-Rings!
  const lugY = topY - 0.014 * s;
  const frontLugZ = centerZ + halfD * 0.96;
  const backLugZ = centerZ - halfD * 0.96;
  for (const lz of [frontLugZ, backLugZ]) {
    // Sewn leather anchor tab
    parts.push(buildPillowedBox(
      new T.Vector3(centerX, lugY - 0.006 * s, lz),
      0.012 * s, 0.016 * s, 0.009 * s,
      ATLAS_UV.darkTrim, boneIdx,
      { nU: 12, nV: 8, expH: 0.45, expV: 0.45 }
    ));
    // Brass D-ring loop on top of tab (strap enters right into this ring!)
    const ringPts = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ringPts.push(new T.Vector3(
        centerX + Math.sin(a) * 0.009 * s,
        lugY + 0.006 * s + Math.cos(a) * 0.007 * s,
        lz + (lz > centerZ ? 0.003 : -0.003) * s
      ));
    }
    parts.push(buildTubeArc(ringPts, 0.0028 * s, 0.0028 * s, ATLAS_UV.brass, boneIdx, { radialSegs: 6, outlineTaper: 0.5 }));
  }

  return {
    mesh: mergeRawParts(parts),
    halfW,
    halfD,
    topY,
    botY: topY - toteH,
    sockets: {
      frontLug: new T.Vector3(centerX, lugY + 0.006 * s, frontLugZ + 0.002 * s),
      backLug: new T.Vector3(centerX, lugY + 0.006 * s, backLugZ - 0.002 * s),
    },
  };
}

/**
 * 3) Sculpted Soft Flap-Over Crossbody Messenger Satchel (`crossbody-left`, `crossbody-right`)
 *    Rounded pillowed satchel + real 3D draped fold-over front flap + 3D brass snap clasp +
 *    3D side D-ring hardware lugs so both strap ends connect solidly into the hardware!
 */
export function buildSculptedCrossbodySatchel(side, s, centerX, topY, centerZ) {
  const parts = [];
  const boneIdx = 19; // Satchel

  const bagH = 0.166 * s;
  const halfW = 0.030 * s; // slim commuter satchel hugging the hip
  const halfD = 0.088 * s; // front-to-back length
  const midY = topY - bagH * 0.5;

  // A. Rounded-rectangle pillowed satchel main compartment (flat rounded top, ZERO cone!)
  parts.push(buildPillowedBox(
    new T.Vector3(centerX, midY, centerZ),
    halfW, bagH * 0.5, halfD,
    ATLAS_UV.softFabric, boneIdx,
    {
      nU: 30, nV: 16, expH: 0.50, expV: 0.36,
      deformFn: (p, nx, ny, nz) => {
        // Gentle fullness toward bottom belly, slightly flatter inner wall resting on hip
        if (side * nx < 0) p.x = lerp(p.x, centerX, 0.14);
        if (ny < 0) p.x += side * 0.003 * s * Math.abs(ny) * (side * nx > 0 ? 1 : -0.3);
      },
    }
  ));

  // B. Real 3D Draped Fold-Over Front Flap wrapping over the top and down the outer side!
  const flapThick = 0.008 * s;
  const flapPts = [];
  const nFlapU = 18; // along Z (length of bag)
  const nFlapV = 12; // wrapping over top -> down outer face
  const fPos = [], fUv0 = [], fUv1 = [], fSi = [], fSw = [], fIdx = [];
  const wSat = makeWeights(boneIdx, 1);

  // Build double-sided solid draped flap shell
  const evalFlap = (u, v, isInner) => {
    const zLocal = lerp(-halfD * 0.96, halfD * 0.96, u);
    const zFrac = Math.abs(zLocal) / (halfD * 0.96);
    // Softly curved bottom flap hem (slightly pointed V-dip in middle, rounded corners at edges)
    const hemDrop = lerp(bagH * 0.62, bagH * 0.44, Math.pow(zFrac, 1.8));
    // Parametric wrap: v=0 at inner-top back hinge -> v=0.35 over outer-top edge -> v=1.0 at flap hem
    let lx, ly;
    if (v <= 0.35) {
      const t = v / 0.35;
      lx = lerp(-side * halfW * 0.45, side * (halfW + 0.004 * s), t);
      ly = topY + 0.003 * s + Math.sin(t * Math.PI) * 0.005 * s;
    } else {
      const t = (v - 0.35) / 0.65;
      lx = side * (halfW + 0.005 * s + Math.sin(t * Math.PI) * 0.003 * s);
      ly = lerp(topY + 0.002 * s, topY - hemDrop, t);
    }
    const off = isInner ? -flapThick * 0.5 : flapThick * 0.5;
    const nx = v <= 0.35 ? 0 : side;
    const ny = v <= 0.35 ? 1 : 0;
    return new T.Vector3(centerX + lx + nx * off, ly + ny * off, centerZ + zLocal);
  };

  // Outer surface + inner surface stitched around perimeter
  const colsF = nFlapU + 1;
  const rowsF = nFlapV + 1;
  for (const isInner of [false, true]) {
    const base = fPos.length / 3;
    for (let j = 0; j < rowsF; j++) {
      const v = j / nFlapV;
      for (let k = 0; k < colsF; k++) {
        const u = k / nFlapU;
        const p = evalFlap(u, v, isInner);
        fPos.push(p.x, p.y, p.z);
        fUv0.push(lerp(ATLAS_UV.canvasWeave.u0, ATLAS_UV.canvasWeave.u1, u), lerp(ATLAS_UV.canvasWeave.v0, ATLAS_UV.canvasWeave.v1, v));
        fUv1.push(0, isInner ? 0.95 : 0.0);
        fSi.push(wSat.idx[0], wSat.idx[1], wSat.idx[2], wSat.idx[3]);
        fSw.push(wSat.w[0], wSat.w[1], wSat.w[2], wSat.w[3]);
      }
    }
    for (let j = 0; j < nFlapV; j++) {
      for (let k = 0; k < nFlapU; k++) {
        const a = base + j * colsF + k;
        const b = a + 1;
        const c = a + colsF;
        const d = c + 1;
        // Flip winding on side < 0 or inner shell so normals always point outward!
        const flip = (side < 0) !== isInner;
        if (!flip) fIdx.push(a, c, d, a, d, b);
        else fIdx.push(a, d, c, a, b, d);
      }
    }
  }
  // Stitch flap bottom hem & side edges so the flap has real clean 3D edge thickness
  const innerBase = rowsF * colsF;
  const addRimQuad = (a0, b0, a1, b1, flip) => {
    if (!flip) fIdx.push(a0, b0, b1, a0, b1, a1);
    else fIdx.push(a0, b1, b0, a0, a1, b1);
  };
  const rimFlip = side < 0;
  for (let k = 0; k < nFlapU; k++) {
    // Bottom hem (j = nFlapV)
    const o0 = nFlapV * colsF + k;
    addRimQuad(o0, o0 + 1, innerBase + o0, innerBase + o0 + 1, !rimFlip);
  }
  for (let j = 0; j < nFlapV; j++) {
    // Rear edge (k = 0) and Front edge (k = nFlapU)
    const r0 = j * colsF, r1 = (j + 1) * colsF;
    addRimQuad(r0, r1, innerBase + r0, innerBase + r1, rimFlip);
    const f0 = j * colsF + nFlapU, f1 = (j + 1) * colsF + nFlapU;
    addRimQuad(f0, f1, innerBase + f0, innerBase + f1, !rimFlip);
  }
  parts.push({
    positions: fPos,
    normals: computeSmoothNormals(fPos, fIdx),
    uv0: fUv0, uv1: fUv1, skinIndex: fSi, skinWeight: fSw, indices: fIdx,
  });

  // C. 3D Brass Snap Clasp Button centered on the flap hem
  parts.push(buildPillowedBox(
    new T.Vector3(centerX + side * (halfW + 0.010 * s), topY - bagH * 0.56, centerZ),
    0.0055 * s, 0.011 * s, 0.011 * s,
    ATLAS_UV.brass, boneIdx,
    { nU: 16, nV: 8, expH: 0.92, expV: 0.72, outlineTaper: 0.3 }
  ));

  // D. 3D Front & Rear Side Hardware D-Ring Attachment Lugs (strap plugs right inside these!)
  const lugY = topY - 0.014 * s;
  const frontLugZ = centerZ + halfD * 0.96;
  const backLugZ = centerZ - halfD * 0.96;
  for (const lz of [frontLugZ, backLugZ]) {
    parts.push(buildPillowedBox(
      new T.Vector3(centerX, lugY - 0.006 * s, lz),
      0.011 * s, 0.015 * s, 0.009 * s,
      ATLAS_UV.darkTrim, boneIdx,
      { nU: 12, nV: 8, expH: 0.45, expV: 0.45 }
    ));
    const ringPts = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ringPts.push(new T.Vector3(
        centerX + Math.sin(a) * 0.0085 * s,
        lugY + 0.006 * s + Math.cos(a) * 0.0065 * s,
        lz + (lz > centerZ ? 0.003 : -0.003) * s
      ));
    }
    parts.push(buildTubeArc(ringPts, 0.0026 * s, 0.0026 * s, ATLAS_UV.brass, boneIdx, { radialSegs: 6, outlineTaper: 0.5 }));
  }

  return {
    mesh: mergeRawParts(parts),
    halfW,
    halfD,
    topY,
    botY: topY - bagH,
    sockets: {
      frontLug: new T.Vector3(centerX, lugY + 0.006 * s, frontLugZ + 0.002 * s),
      backLug: new T.Vector3(centerX, lugY + 0.006 * s, backLugZ - 0.002 * s),
    },
  };
}

/**
 * 4) Sculpted Structured Soft-Leather Handbag / Purse (`handbag-left/right`, `purse-left/right`)
 *    Clean trapezoidal leather tote/clutch with flat rounded zip top (zero cone!), subtle front
 *    accent panel + 3D brass clasp + 3D top handle anchor lugs!
 */
export function buildSculptedHandheldBag(side, isSmall, handScale, centerX, topY, centerZ, carryBoneIdx) {
  const parts = [];
  const bagH = (isSmall ? 0.118 : 0.162) * handScale;
  const halfW = (isSmall ? 0.028 : 0.038) * handScale;
  const halfD = (isSmall ? 0.076 : 0.112) * handScale;
  const midY = topY - bagH * 0.5;

  // A. Structured soft-leather trapezoidal body (wider gently at base, sleek rounded zip top)
  parts.push(buildClosedLoft(32, 16, (u, v) => {
    const theta = u * Math.PI * 2;
    const phi = lerp(-Math.PI * 0.5, Math.PI * 0.5, v);
    const cPhi = Math.cos(phi);
    const sPhi = Math.sin(phi);
    const expH = lerp(0.48, 0.44, v);
    const expV = lerp(0.38, 0.34, v);
    const rHoriz = Math.pow(Math.max(0, cPhi), expV);
    const sx = spow(Math.sin(theta), expH);
    const sz = spow(Math.cos(theta), expH);
    const sy = spow(sPhi, expV);
    // Gentle structured trapezoid: slightly slimmer at the top zip, fuller at the base
    const xScale = lerp(1.06, 0.70, smoothstep(0.20, 0.96, v));
    const zScale = lerp(1.04, 0.88, smoothstep(0.25, 0.96, v));
    return new T.Vector3(
      centerX + halfW * xScale * rHoriz * sx,
      midY + (bagH * 0.5) * sy,
      centerZ + halfD * zScale * rHoriz * sz
    );
  }, ATLAS_UV.smoothLeather, carryBoneIdx));

  // B. Crisp top zipper trim bar + 3D brass clasp on outer face
  parts.push(buildPillowedBox(
    new T.Vector3(centerX, topY - 0.002 * handScale, centerZ),
    0.005 * handScale, 0.004 * handScale, halfD * 0.82,
    ATLAS_UV.darkTrim, carryBoneIdx,
    { nU: 16, nV: 6, expH: 0.45, expV: 0.45, outlineTaper: 0.6 }
  ));
  parts.push(buildPillowedBox(
    new T.Vector3(centerX + side * (halfW * 0.92), topY - bagH * 0.32, centerZ),
    0.005 * handScale, 0.0095 * handScale, 0.011 * handScale,
    ATLAS_UV.brass, carryBoneIdx,
    { nU: 14, nV: 8, expH: 0.85, expV: 0.70, outlineTaper: 0.3 }
  ));

  // C. Front & Rear 3D Leather+Brass Handle Attachment Lugs on top!
  const lugZ = halfD * 0.56;
  const lugY = topY - 0.004 * handScale;
  for (const lz of [centerZ + lugZ, centerZ - lugZ]) {
    parts.push(buildPillowedBox(
      new T.Vector3(centerX, lugY, lz),
      0.010 * handScale, 0.009 * handScale, 0.009 * handScale,
      ATLAS_UV.brass, carryBoneIdx,
      { nU: 12, nV: 6, expH: 0.55, expV: 0.55, outlineTaper: 0.4 }
    ));
  }

  return {
    mesh: mergeRawParts(parts),
    halfW,
    halfD,
    topY,
    botY: topY - bagH,
    sockets: {
      frontLug: new T.Vector3(centerX, lugY + 0.002 * handScale, centerZ + lugZ),
      backLug: new T.Vector3(centerX, lugY + 0.002 * handScale, centerZ - lugZ),
    },
  };
}
