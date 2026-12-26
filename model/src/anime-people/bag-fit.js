import * as T from 'three';
import {
  buildSculptedBackpack,
  buildSculptedShoulderTote,
  buildSculptedCrossbodySatchel,
  buildSculptedHandheldBag,
  mergeRawParts,
} from './bag-mesh.js';

/**
 * Outfit-adaptive Layer-5 bag & strap fitting for Blender Phase 2/3 outfits.
 *
 * Synthesizes sculpted soft-fabric/leather 3D bag bodies (`bag-mesh.js`) paired with smooth,
 * untangled, parallel-transported 3D strap ribbons & curled-finger handles anchored directly
 * into each bag's 3D hardware lugs/tabs:
 *  - Crossbody & shoulder straps: 2-pass exact triangle surface raycasting + width probing +
 *    unilateral tension smoothing, untangled Bishop/parallel-transport frames (zero twist!),
 *    strictly separated non-crossing front/back Z lanes on shoulder totes, and direct socket
 *    embedding into 3D brass D-rings.
 *  - Backpacks (`daypack`, `hiking`): soft pillowed dome pack seated flush on the outfit back +
 *    closed-loop left/right harness straps plugged directly into both upper pack corners and
 *    3D lower-side reinforcement tabs (zero floating strap ends, zero sleeve clipping).
 *  - Handbags & purses: structured soft-leather body + smooth tubular leather handle cradled
 *    inside the curled-finger grip tunnel and anchored cleanly into top brass handle lugs.
 */

// Exact canonical strap UV rectangles in model/public/anime-people/textures/AnimeBagAtlas.png
const STRAP_UVS = {
  daypackLeft: { u0: 0.406, u1: 0.463, v0: 0.758, v1: 0.992 },
  daypackRight: { u0: 0.338, u1: 0.394, v0: 0.758, v1: 0.992 },
  shoulder: { u0: 0.906, u1: 0.959, v0: 0.500, v1: 0.851 },
  crossbody: { u0: 0.006, u1: 0.059, v0: 0.393, v1: 0.744 },
  handbag: { u0: 0.332, u1: 0.373, v0: 0.584, v1: 0.742 },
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

/** Kept exported for external tools/tests inspecting legacy bag meshes. */
export function decomposeBagParts(geo) {
  const pos = geo.getAttribute('position');
  const idx = geo.getIndex();
  const n = pos.count;
  const pArr = pos.array;
  const adj = Array.from({ length: n }, () => []);

  if (idx) {
    const iArr = idx.array;
    for (let i = 0; i < iArr.length; i += 3) {
      const a = iArr[i], b = iArr[i + 1], c = iArr[i + 2];
      adj[a].push(b, c);
      adj[b].push(a, c);
      adj[c].push(a, b);
    }
  }
  const byPos = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pArr[i * 3] * 2000)},${Math.round(pArr[i * 3 + 1] * 2000)},${Math.round(pArr[i * 3 + 2] * 2000)}`;
    let grp = byPos.get(k);
    if (!grp) { grp = []; byPos.set(k, grp); }
    grp.push(i);
  }
  for (const grp of byPos.values()) {
    for (let i = 1; i < grp.length; i++) {
      adj[grp[0]].push(grp[i]);
      adj[grp[i]].push(grp[0]);
    }
  }

  const vis = new Uint8Array(n);
  const compOfVert = new Int32Array(n).fill(-1);
  const comps = [];
  for (let i = 0; i < n; i++) {
    if (vis[i]) continue;
    const cid = comps.length;
    const q = [i];
    vis[i] = 1;
    const verts = [];
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    while (q.length) {
      const u = q.pop();
      compOfVert[u] = cid;
      verts.push(u);
      const x = pArr[u * 3], y = pArr[u * 3 + 1], z = pArr[u * 3 + 2];
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
      for (const nb of adj[u]) {
        if (!vis[nb]) { vis[nb] = 1; q.push(nb); }
      }
    }
    comps.push({ id: cid, verts, min, max });
  }
  return { comps, compOfVert };
}

/**
 * Exact triangle ray-surface prober over an outfit's torso/shoulder/hip/skirt shell
 * (excluding head/neck/hands and excluding hanging outer sleeves so straps hug the
 * torso and never snag onto arms). Also tracks the posed-Idle hanging sleeve envelope.
 */
class OutfitSurface {
  constructor(bodyGeo, bindPositions) {
    this.hipY = bindPositions[0]?.y ?? 0.972;
    this.s = this.hipY / 0.972;
    this.chestY = this.hipY + (bindPositions[1]?.y ?? 0.135 * this.s);
    this.shY = this.chestY + (bindPositions[11]?.y ?? 0.196 * this.s);
    this.armX = Math.abs(bindPositions[11]?.x ?? 0.118 * this.s);

    const pos = bodyGeo.getAttribute('position');
    const si = bodyGeo.getAttribute('skinIndex');
    const sw = bodyGeo.getAttribute('skinWeight');
    const idx = bodyGeo.getIndex();
    const pArr = pos.array;
    const siArr = si.array;
    const swArr = sw.array;
    const vCount = pos.count;

    const vIsTorso = new Uint8Array(vCount);
    const vIsArm = new Uint8Array(vCount);
    const yLo = this.hipY - 0.36 * this.s;
    const yHi = this.shY + 0.14 * this.s;

    for (let i = 0; i < vCount; i++) {
      const x = pArr[i * 3], y = pArr[i * 3 + 1];
      if (y < yLo || y > yHi) continue;
      let wTorso = 0, wArm = 0, wHead = 0, wLeg = 0;
      for (let k = 0; k < 4; k++) {
        const b = siArr[i * 4 + k];
        const w = swArr[i * 4 + k];
        if (b === 0 || b === 1 || b === 20 || b === 21) wTorso += w;
        else if (b === 11 || b === 12 || b === 15 || b === 16) wArm += w;
        else if (b === 2) wHead += w;
        else if (b === 5 || b === 6 || b === 8 || b === 9) wLeg += w;
      }
      if (wHead > 0.55 && y > this.shY + 0.075 * this.s) continue;
      const isShoulderCap = wArm > 0.2 && y >= this.shY - 0.025 * this.s && Math.abs(x) <= this.armX + 0.045 * this.s;
      if (wTorso >= 0.40 || isShoulderCap || (wLeg >= 0.40 && y >= this.hipY - 0.24 * this.s)) {
        vIsTorso[i] = 1;
      }
      if (wArm >= 0.50 && y < this.shY + 0.03 * this.s) {
        vIsArm[i] = 1;
      }
    }

    const tris = [];
    const aabbs = [];
    const iArr = idx ? idx.array : null;
    const triCount = iArr ? (iArr.length / 3) : (vCount / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = iArr ? iArr[t * 3] : t * 3;
      const i1 = iArr ? iArr[t * 3 + 1] : t * 3 + 1;
      const i2 = iArr ? iArr[t * 3 + 2] : t * 3 + 2;
      if (vIsTorso[i0] + vIsTorso[i1] + vIsTorso[i2] < 2) continue;
      const ax = pArr[i0 * 3], ay = pArr[i0 * 3 + 1], az = pArr[i0 * 3 + 2];
      const bx = pArr[i1 * 3], by = pArr[i1 * 3 + 1], bz = pArr[i1 * 3 + 2];
      const cx = pArr[i2 * 3], cy = pArr[i2 * 3 + 1], cz = pArr[i2 * 3 + 2];
      tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      aabbs.push(
        Math.min(ax, bx, cx), Math.max(ax, bx, cx),
        Math.min(ay, by, cy), Math.max(ay, by, cy),
        Math.min(az, bz, cz), Math.max(az, bz, cz)
      );
    }
    this.tris = new Float32Array(tris);
    this.aabbs = new Float32Array(aabbs);
    this.triCount = tris.length / 9;

    // Estimate posed-Idle hanging sleeve envelope (rotating bind arm down ~15.5 deg around shoulder)
    const dropAngle = 15.5 * Math.PI / 180;
    const cosD = Math.cos(dropAngle), sinD = Math.sin(dropAngle);
    this.armBands = [];
    const nBands = 16;
    const armYTop = this.shY + 0.03 * this.s;
    const armYBot = this.hipY - 0.16 * this.s;
    for (let b = 0; b < nBands; b++) {
      this.armBands.push({ minX: Infinity, maxX: 0, minZ: Infinity, maxZ: -Infinity });
    }
    for (let i = 0; i < vCount; i++) {
      if (!vIsArm[i]) continue;
      const x0 = pArr[i * 3], y0 = pArr[i * 3 + 1], z0 = pArr[i * 3 + 2];
      const side = x0 >= 0 ? 1 : -1;
      const dx = side * x0 - this.armX;
      const dy = y0 - this.shY;
      const rx = dx * cosD + dy * sinD;
      const ry = -dx * sinD + dy * cosD;
      const px = this.armX + rx;
      const py = this.shY + ry;
      const bi = Math.floor(((armYTop - py) / (armYTop - armYBot)) * nBands);
      if (bi < 0 || bi >= nBands) continue;
      const band = this.armBands[bi];
      if (px < band.minX) band.minX = px;
      if (px > band.maxX) band.maxX = px;
      if (z0 < band.minZ) band.minZ = z0;
      if (z0 > band.maxZ) band.maxZ = z0;
    }
    this.armYTop = armYTop;
    this.armYBot = armYBot;
  }

  idleArmAtY(y) {
    const n = this.armBands.length;
    const bi = clamp(Math.floor(((this.armYTop - y) / (this.armYTop - this.armYBot)) * n), 0, n - 1);
    const b = this.armBands[bi];
    if (!Number.isFinite(b.minX)) {
      return { minX: this.armX * 0.90, maxX: this.armX * 1.55, minZ: -0.052 * this.s, maxZ: 0.052 * this.s };
    }
    return b;
  }

  queryZ(x, y, frontSign) {
    const tris = this.tris, aabbs = this.aabbs, n = this.triCount;
    let best = frontSign > 0 ? -Infinity : Infinity;
    let hit = false;
    for (let t = 0; t < n; t++) {
      const a6 = t * 6;
      if (x < aabbs[a6] - 1e-5 || x > aabbs[a6 + 1] + 1e-5 || y < aabbs[a6 + 2] - 1e-5 || y > aabbs[a6 + 3] + 1e-5) continue;
      const i9 = t * 9;
      const ax = tris[i9], ay = tris[i9 + 1], az = tris[i9 + 2];
      const bx = tris[i9 + 3], by = tris[i9 + 4], bz = tris[i9 + 5];
      const cx = tris[i9 + 6], cy = tris[i9 + 7], cz = tris[i9 + 8];
      const v0x = bx - ax, v0y = by - ay;
      const v1x = cx - ax, v1y = cy - ay;
      const det = v0x * v1y - v1x * v0y;
      if (Math.abs(det) < 1e-10) continue;
      const inv = 1 / det;
      const dx = x - ax, dy = y - ay;
      const u = (dx * v1y - v1x * dy) * inv;
      if (u < -1e-4 || u > 1.0001) continue;
      const v = (v0x * dy - dx * v0y) * inv;
      if (v < -1e-4 || u + v > 1.0001) continue;
      const z = az + u * (bz - az) + v * (cz - az);
      if (frontSign > 0 ? z > best : z < best) { best = z; hit = true; }
    }
    return hit ? best : null;
  }

  queryTopY(x, z, yMin = this.chestY + 0.04 * this.s) {
    const tris = this.tris, aabbs = this.aabbs, n = this.triCount;
    let best = -Infinity;
    let hit = false;
    for (let t = 0; t < n; t++) {
      const a6 = t * 6;
      if (aabbs[a6 + 3] < yMin) continue;
      if (x < aabbs[a6] - 1e-5 || x > aabbs[a6 + 1] + 1e-5 || z < aabbs[a6 + 4] - 1e-5 || z > aabbs[a6 + 5] + 1e-5) continue;
      const i9 = t * 9;
      const ax = tris[i9], ay = tris[i9 + 1], az = tris[i9 + 2];
      const bx = tris[i9 + 3], by = tris[i9 + 4], bz = tris[i9 + 5];
      const cx = tris[i9 + 6], cy = tris[i9 + 7], cz = tris[i9 + 8];
      const v0x = bx - ax, v0z = bz - az;
      const v1x = cx - ax, v1z = cz - az;
      const det = v0x * v1z - v1x * v0z;
      if (Math.abs(det) < 1e-10) continue;
      const inv = 1 / det;
      const dx = x - ax, dz = z - az;
      const u = (dx * v1z - v1x * dz) * inv;
      if (u < -1e-4 || u > 1.0001) continue;
      const v = (v0x * dz - dx * v0z) * inv;
      if (v < -1e-4 || u + v > 1.0001) continue;
      const y = ay + u * (by - ay) + v * (cy - ay);
      if (y >= yMin && y > best) { best = y; hit = true; }
    }
    return hit ? best : null;
  }

  queryRadial(y, dx, dz) {
    const tris = this.tris, aabbs = this.aabbs, n = this.triCount;
    let best = 0;
    let hit = false;
    for (let t = 0; t < n; t++) {
      const a6 = t * 6;
      if (y < aabbs[a6 + 2] - 1e-5 || y > aabbs[a6 + 3] + 1e-5) continue;
      const i9 = t * 9;
      const ax = tris[i9], ay = tris[i9 + 1], az = tris[i9 + 2];
      const e1x = tris[i9 + 3] - ax, e1y = tris[i9 + 4] - ay, e1z = tris[i9 + 5] - az;
      const e2x = tris[i9 + 6] - ax, e2y = tris[i9 + 7] - ay, e2z = tris[i9 + 8] - az;
      const px = -dz * e2y;
      const py = dz * e2x - dx * e2z;
      const pz = dx * e2y;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-10) continue;
      const inv = 1 / det;
      const tx = -ax, ty = y - ay, tz = -az;
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < -1e-4 || u > 1.0001) continue;
      const qx = ty * e1z - tz * e1y;
      const qy = tz * e1x - tx * e1z;
      const qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dz * qz) * inv;
      if (v < -1e-4 || u + v > 1.0001) continue;
      const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (dist > 0.02 * this.s && dist > best) { best = dist; hit = true; }
    }
    return hit ? best : null;
  }

  maxSideXInBox(side, yMin, yMax, zMin, zMax) {
    const tris = this.tris, n = this.triCount;
    let best = 0;
    for (let t = 0; t < n; t++) {
      const i9 = t * 9;
      for (let k = 0; k < 3; k++) {
        const vx = tris[i9 + k * 3];
        const vy = tris[i9 + k * 3 + 1];
        const vz = tris[i9 + k * 3 + 2];
        if (vy >= yMin && vy <= yMax && vz >= zMin && vz <= zMax) {
          const sx = side * vx;
          if (sx > best) best = sx;
        }
      }
    }
    return best;
  }

  probeAlongNormal(ox, oy, oz, nx, ny, nz, bx, by, bz, hw, edge = 0.70) {
    const offsets = [-edge * hw, 0, edge * hw];
    let bestD = -Infinity;
    let anyHit = false;
    const tris = this.tris, aabbs = this.aabbs, n = this.triCount;
    const backStart = 0.16 * this.s;
    const maxForward = 0.24 * this.s;

    for (const off of offsets) {
      const rx = ox + bx * off - nx * backStart;
      const ry = oy + by * off - ny * backStart;
      const rz = oz + bz * off - nz * backStart;
      const ex = rx + nx * (backStart + maxForward);
      const ey = ry + ny * (backStart + maxForward);
      const ez = rz + nz * (backStart + maxForward);
      const rMinX = Math.min(rx, ex), rMaxX = Math.max(rx, ex);
      const rMinY = Math.min(ry, ey), rMaxY = Math.max(ry, ey);
      const rMinZ = Math.min(rz, ez), rMaxZ = Math.max(rz, ez);

      for (let t = 0; t < n; t++) {
        const a6 = t * 6;
        if (rMaxX < aabbs[a6] || rMinX > aabbs[a6 + 1] ||
            rMaxY < aabbs[a6 + 2] || rMinY > aabbs[a6 + 3] ||
            rMaxZ < aabbs[a6 + 4] || rMinZ > aabbs[a6 + 5]) continue;
        const i9 = t * 9;
        const ax = tris[i9], ay = tris[i9 + 1], az = tris[i9 + 2];
        const e1x = tris[i9 + 3] - ax, e1y = tris[i9 + 4] - ay, e1z = tris[i9 + 5] - az;
        const e2x = tris[i9 + 6] - ax, e2y = tris[i9 + 7] - ay, e2z = tris[i9 + 8] - az;
        const px = ny * e2z - nz * e2y;
        const py = nz * e2x - nx * e2z;
        const pz = nx * e2y - ny * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-10) continue;
        const inv = 1 / det;
        const tx = rx - ax, ty = ry - ay, tz = rz - az;
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < -1e-4 || u > 1.0001) continue;
        const qx = ty * e1z - tz * e1y;
        const qy = tz * e1x - tx * e1z;
        const qz = tx * e1y - ty * e1x;
        const v = (nx * qx + ny * qy + nz * qz) * inv;
        if (v < -1e-4 || u + v > 1.0001) continue;
        const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (dist >= 0 && dist <= backStart + maxForward) {
          const dRel = dist - backStart;
          if (dRel > bestD) { bestD = dRel; anyHit = true; }
        }
      }
    }
    return anyHit ? bestD : null;
  }
}

function smoothUpperEnvelope(minVal, pin, iterations = 36) {
  const n = minVal.length;
  const cur = Float64Array.from(minVal);
  const nxt = new Float64Array(n);
  for (let it = 0; it < iterations; it++) {
    nxt[0] = cur[0];
    nxt[n - 1] = cur[n - 1];
    for (let i = 1; i < n - 1; i++) {
      if (pin && pin[i]) {
        nxt[i] = cur[i];
      } else {
        const avg = 0.25 * cur[i - 1] + 0.50 * cur[i] + 0.25 * cur[i + 1];
        nxt[i] = avg > minVal[i] ? avg : minVal[i];
      }
    }
    cur.set(nxt);
  }
  return cur;
}

function smoothVec3Array(pts, iterations = 4, pinEnds = 1) {
  const n = pts.length;
  const out = pts.map(p => p.clone());
  const tmp = pts.map(p => p.clone());
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < n; i++) {
      if (i < pinEnds || i >= n - pinEnds) {
        tmp[i].copy(out[i]);
      } else {
        tmp[i].set(
          0.25 * out[i - 1].x + 0.50 * out[i].x + 0.25 * out[i + 1].x,
          0.25 * out[i - 1].y + 0.50 * out[i].y + 0.25 * out[i + 1].y,
          0.25 * out[i - 1].z + 0.50 * out[i].z + 0.25 * out[i + 1].z
        );
      }
    }
    for (let i = 0; i < n; i++) out[i].copy(tmp[i]);
  }
  return out;
}

function projectPolylineToOutfit(basePtsIn, guideNIn, pin, surf, hw, clear, {
  extraFloorFn = null,
  endFadeRings = 5,
  envelopeIters1 = 36,
  envelopeIters2 = 20,
  smooth3DIters = 4,
  skipEndProbe = 1,
} = {}) {
  const n = basePtsIn.length;
  const basePts = smoothVec3Array(basePtsIn, 4, 1);
  const smoothN = smoothVec3Array(guideNIn, 8, 1).map(v => v.normalize());

  const runPass = (pts, iters) => {
    const minD = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (pin[i]) {
        minD[i] = 0;
        continue;
      }
      const p = pts[i];
      const Nv = smoothN[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(n - 1, i + 1)];
      const Tv = next.clone().sub(prev);
      if (Tv.lengthSq() < 1e-10) Tv.set(0, 1, 0);
      else Tv.normalize();
      const Bv = new T.Vector3().crossVectors(Tv, Nv);
      if (Bv.lengthSq() < 1e-10) Bv.set(1, 0, 0);
      else Bv.normalize();

      const endDist = Math.min(i, n - 1 - i);
      const endFade = smoothstep(0, endFadeRings, endDist);
      let dFloor = -0.06 * surf.s;

      if (endDist >= skipEndProbe) {
        const hitD = surf.probeAlongNormal(p.x, p.y, p.z, Nv.x, Nv.y, Nv.z, Bv.x, Bv.y, Bv.z, hw);
        if (hitD !== null) {
          dFloor = Math.max(dFloor, hitD + clear * endFade);
        }
      } else {
        dFloor = 0;
      }
      if (extraFloorFn) {
        const ef = extraFloorFn(p, Nv, i, n);
        if (ef !== null && ef > dFloor) dFloor = ef;
      }
      minD[i] = dFloor;
    }
    const solved = smoothUpperEnvelope(minD, pin, iters);
    return pts.map((p, i) => p.clone().addScaledVector(smoothN[i], solved[i]));
  };

  const pass1 = runPass(basePts, envelopeIters1);
  const relaxed = smoothVec3Array(pass1, smooth3DIters, 1);
  const finalPts = runPass(relaxed, envelopeIters2);
  return { pts: finalPts, normals: smoothN };
}

/**
 * Compute twist-free, parallel-transported (Bishop) frames along `centerPts` that stay
 * smoothly aligned with the outward clothing surface `guideNormals` while clamping frame
 * roll per step (`<= maxRollRad`) and smoothing roll across the entire strap — eliminating
 * corkscrew twists & Möbius-strip pinches!
 */
function buildUntangledFrames(centerPts, guideNormals, maxRollDeg = 5.5) {
  const n = centerPts.length;
  const tangents = [];
  for (let i = 0; i < n; i++) {
    const prev = centerPts[Math.max(0, i - 1)];
    const next = centerPts[Math.min(n - 1, i + 1)];
    const Tv = next.clone().sub(prev);
    if (Tv.lengthSq() < 1e-12) Tv.set(0, 1, 0);
    else Tv.normalize();
    tangents.push(Tv);
  }

  // 1. Pure parallel transport (zero intrinsic twist!) starting from ring 0's projected guide normal
  const ptN = [];
  const ptB = [];
  {
    const n0 = guideNormals[0].clone().addScaledVector(tangents[0], -guideNormals[0].dot(tangents[0]));
    if (n0.lengthSq() < 1e-8) n0.set(0, 0, 1).addScaledVector(tangents[0], -tangents[0].z);
    n0.normalize();
    ptN.push(n0);
    ptB.push(new T.Vector3().crossVectors(tangents[0], n0).normalize());
  }
  const qStep = new T.Quaternion();
  for (let i = 1; i < n; i++) {
    qStep.setFromUnitVectors(tangents[i - 1], tangents[i]);
    const ni = ptN[i - 1].clone().applyQuaternion(qStep);
    ni.addScaledVector(tangents[i], -ni.dot(tangents[i])).normalize();
    ptN.push(ni);
    ptB.push(new T.Vector3().crossVectors(tangents[i], ni).normalize());
  }

  // 2. Measure continuous unwrapped roll angle from ptN[i] toward guideNormals[i]
  const roll = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const g = guideNormals[i].clone().addScaledVector(tangents[i], -guideNormals[i].dot(tangents[i]));
    if (g.lengthSq() < 1e-6) {
      roll[i] = i > 0 ? roll[i - 1] : 0;
      continue;
    }
    g.normalize();
    let ang = Math.atan2(g.dot(ptB[i]), g.dot(ptN[i]));
    if (i > 0) {
      // Unwrap to stay continuous with roll[i-1] (never jump by ±2π or flip 180°!)
      while (ang - roll[i - 1] > Math.PI) ang -= Math.PI * 2;
      while (ang - roll[i - 1] < -Math.PI) ang += Math.PI * 2;
    }
    roll[i] = ang;
  }

  // 3. Smooth roll heavily + clamp max slope per ring so the ribbon lies flat without EVER twisting!
  const tmpRoll = new Float64Array(n);
  for (let it = 0; it < 18; it++) {
    tmpRoll[0] = roll[0];
    tmpRoll[n - 1] = roll[n - 1];
    for (let i = 1; i < n - 1; i++) {
      tmpRoll[i] = 0.25 * roll[i - 1] + 0.50 * roll[i] + 0.25 * roll[i + 1];
    }
    roll.set(tmpRoll);
  }
  const maxStep = maxRollDeg * Math.PI / 180;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < n; i++) {
      const diff = roll[i] - roll[i - 1];
      if (diff > maxStep) roll[i] = roll[i - 1] + maxStep;
      else if (diff < -maxStep) roll[i] = roll[i - 1] - maxStep;
    }
    for (let i = n - 2; i >= 0; i--) {
      const diff = roll[i] - roll[i + 1];
      if (diff > maxStep) roll[i] = roll[i + 1] + maxStep;
      else if (diff < -maxStep) roll[i] = roll[i + 1] - maxStep;
    }
  }

  const normals = [];
  const binormals = [];
  for (let i = 0; i < n; i++) {
    const cr = Math.cos(roll[i]), sr = Math.sin(roll[i]);
    const Nv = ptN[i].clone().multiplyScalar(cr).addScaledVector(ptB[i], sr).normalize();
    const Bv = new T.Vector3().crossVectors(tangents[i], Nv).normalize();
    normals.push(Nv);
    binormals.push(Bv);
  }
  return { tangents, normals, binormals };
}

/**
 * Sweep a clean, untangled, beveled-rectangle 3D strap ribbon (or round leather tube) along `centerPts`.
 */
function buildStrapRibbonMesh(centerPts, guideNormals, halfWidth, thickness, uvRect, weightFn, {
  isTube = false,
  capEnds = true,
  radialSegs = 8,
  maxRollDeg = 5.5,
} = {}) {
  const n = centerPts.length;
  const { tangents, normals, binormals } = buildUntangledFrames(centerPts, guideNormals, maxRollDeg);

  const profile = [];
  if (isTube) {
    const segs = Math.max(8, radialSegs);
    for (let k = 0; k <= segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      profile.push({ b: sa * halfWidth, n: ca * (thickness * 0.5), nb: sa, nn: ca, uFrac: k / segs, taper: 0.0 });
    }
  } else {
    const hw = halfWidth;
    const th = thickness;
    const bev = Math.min(hw * 0.16, th * 0.30);
    const rawPts = [
      { n: th, b: 0, nn: 1, nb: 0, u: 0.50, taper: 0.0 },
      { n: th, b: hw - bev, nn: 0.96, nb: 0.28, u: 0.72, taper: 0.0 },
      { n: th - bev, b: hw, nn: 0.30, nb: 0.95, u: 0.80, taper: 0.0 },
      { n: bev, b: hw, nn: -0.30, nb: 0.95, u: 0.88, taper: 0.45 },
      { n: 0, b: hw - bev, nn: -0.96, nb: 0.28, u: 0.96, taper: 0.95 },
      { n: 0, b: -(hw - bev), nn: -0.96, nb: -0.28, u: 0.04, taper: 0.95 },
      { n: bev, b: -hw, nn: -0.30, nb: -0.95, u: 0.12, taper: 0.45 },
      { n: th - bev, b: -hw, nn: 0.30, nb: -0.95, u: 0.20, taper: 0.0 },
      { n: th, b: -(hw - bev), nn: 0.96, nb: -0.28, u: 0.28, taper: 0.0 },
      { n: th, b: 0, nn: 1, nb: 0, u: 0.50, taper: 0.0 },
    ];
    for (const rp of rawPts) {
      const nl = Math.hypot(rp.nn, rp.nb) || 1;
      profile.push({ b: rp.b, n: rp.n, nb: rp.nb / nl, nn: rp.nn / nl, uFrac: rp.u, taper: rp.taper });
    }
  }

  const arc = new Float64Array(n);
  for (let i = 1; i < n; i++) arc[i] = arc[i - 1] + centerPts[i].distanceTo(centerPts[i - 1]);
  const totalLen = Math.max(1e-5, arc[n - 1]);

  const cols = profile.length;
  const positions = [];
  const outNormals = [];
  const uv0 = [];
  const uv1 = [];
  const skinIndex = [];
  const skinWeight = [];
  const indices = [];

  const tmpP = new T.Vector3();
  const tmpN = new T.Vector3();

  for (let i = 0; i < n; i++) {
    const c = centerPts[i];
    const Nv = normals[i];
    const Bv = binormals[i];
    const vFrac = arc[i] / totalLen;
    const vCoord = lerp(uvRect.v0, uvRect.v1, vFrac);
    const { idx: wIdx, w: wVal } = weightFn(c, vFrac, i);

    for (let k = 0; k < cols; k++) {
      const pr = profile[k];
      tmpP.copy(c).addScaledVector(Bv, pr.b).addScaledVector(Nv, pr.n);
      tmpN.set(0, 0, 0).addScaledVector(Bv, pr.nb).addScaledVector(Nv, pr.nn).normalize();
      positions.push(tmpP.x, tmpP.y, tmpP.z);
      outNormals.push(tmpN.x, tmpN.y, tmpN.z);
      uv0.push(lerp(uvRect.u0, uvRect.u1, pr.uFrac), vCoord);
      uv1.push(0, pr.taper);
      skinIndex.push(wIdx[0], wIdx[1], wIdx[2], wIdx[3]);
      skinWeight.push(wVal[0], wVal[1], wVal[2], wVal[3]);
    }
  }

  for (let i = 0; i < n - 1; i++) {
    const row0 = i * cols;
    const row1 = (i + 1) * cols;
    for (let k = 0; k < cols - 1; k++) {
      const v00 = row0 + k, v01 = row0 + k + 1, v10 = row1 + k, v11 = row1 + k + 1;
      indices.push(v00, v01, v11, v00, v11, v10);
    }
  }

  if (capEnds) {
    for (const endIdx of [0, n - 1]) {
      const isStart = endIdx === 0;
      const c = centerPts[endIdx];
      const Nv = normals[endIdx];
      const Tv = tangents[endIdx];
      const capN = Tv.clone().multiplyScalar(isStart ? -1 : 1);
      const midOff = isTube ? 0 : thickness * 0.5;
      const centerVert = positions.length / 3;
      const vCoord = isStart ? uvRect.v0 : uvRect.v1;
      const { idx: wIdx, w: wVal } = weightFn(c, isStart ? 0 : 1, endIdx);
      positions.push(c.x + Nv.x * midOff, c.y + Nv.y * midOff, c.z + Nv.z * midOff);
      outNormals.push(capN.x, capN.y, capN.z);
      uv0.push(lerp(uvRect.u0, uvRect.u1, 0.5), vCoord);
      uv1.push(0, 1.0);
      skinIndex.push(wIdx[0], wIdx[1], wIdx[2], wIdx[3]);
      skinWeight.push(wVal[0], wVal[1], wVal[2], wVal[3]);

      const row = endIdx * cols;
      for (let k = 0; k < cols - 1; k++) {
        if (isStart) indices.push(centerVert, row + k + 1, row + k);
        else indices.push(centerVert, row + k, row + k + 1);
      }
    }
  }

  return { positions, normals: outNormals, uv0, uv1, skinIndex, skinWeight, indices };
}

function rawPartsToGeometry(parts, meta = null) {
  const merged = mergeRawParts(parts);
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.Float32BufferAttribute(merged.positions, 3));
  out.setAttribute('normal', new T.Float32BufferAttribute(merged.normals, 3));
  out.setAttribute('uv', new T.Float32BufferAttribute(merged.uv0, 2));
  out.setAttribute('uv1', new T.Float32BufferAttribute(merged.uv1, 2));
  out.setAttribute('skinIndex', new T.Uint16BufferAttribute(merged.skinIndex, 4));
  out.setAttribute('skinWeight', new T.Float32BufferAttribute(merged.skinWeight, 4));
  out.setIndex(merged.indices);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  if (meta) out.userData.bagFitMeta = meta;
  return out;
}

function makeWeights(b0, w0, b1 = 0, w1 = 0) {
  const sum = w0 + w1 || 1;
  return { idx: [b0, b1, 0, 0], w: [w0 / sum, w1 / sum, 0, 0] };
}

function computeBindWorldPositions(bones, bindPositions) {
  const world = [];
  for (let i = 0; i < bindPositions.length; i++) {
    const parent = bones?.[i]?.parent;
    const parentIdx = parent && bones.indexOf(parent);
    if (parentIdx >= 0 && world[parentIdx]) {
      world.push(world[parentIdx].clone().add(bindPositions[i]));
    } else {
      world.push(bindPositions[i].clone());
    }
  }
  return world;
}

function roundStrapContacts(pts, normals, first = 1, last = pts.length - 1) {
  const nTotal = pts.length;
  // Round sharp trim contacts and spread the lost clearance across the
  // neighboring rings, keeping the webbing taut over pockets and collars.
  const rounded = smoothVec3Array(pts, 6);
  const lift = pts.map((p, i) => Math.max(0, p.dot(normals[i]) - rounded[i].dot(normals[i])));
  for (let i = first; i < last; i++) {
    let height = 0;
    for (let j = Math.max(1, i - 5); j <= Math.min(nTotal - 2, i + 5); j++) {
      height = Math.max(height, lift[j] * smoothstep(6, 0, Math.abs(i - j)));
    }
    pts[i].copy(rounded[i]).addScaledVector(normals[i], height * smoothstep(0, 4, Math.min(i, nTotal - 1 - i)));
  }
}

// A loaded strap bridges hollows in the waist. Work from each fixed ring
// toward the shoulder, retaining the outer contact points as supports.
function tensionSideStrap(pts, normals, count, surf) {
  roundStrapContacts(pts, normals, count - 6, pts.length - count + 6);
  for (const sign of [1, -1]) {
    const at = i => pts[sign > 0 ? i : pts.length - 1 - i];
    const supports = [0];
    for (let i = 1; i < count; i++) {
      const end = at(i);
      if (end.y <= at(i - 1).y) break; // Start of the shoulder crest
      while (supports.length > 1) {
        const a = at(supports.at(-2)), b = at(supports.at(-1));
        const chord = lerp(a.z, end.z, (b.y - a.y) / (end.y - a.y));
        if (sign * (b.z - chord) > 0) break;
        supports.pop();
      }
      supports.push(i);
    }
    for (let k = 1; k < supports.length; k++) {
      const lo = supports[k - 1], hi = supports[k];
      const a = at(lo), b = at(hi);
      for (let i = lo + 1; i < hi; i++) {
        const p = at(i);
        p.z = lerp(a.z, b.z, (p.y - a.y) / (b.y - a.y));
      }
    }
  }

  // Distribute ring movement over the free span when the bag swings or
  // settles on a bench, keeping the shoulder arch attached to the chest.
  const ringY = pts[0].y;
  return p => {
    const t = clamp((p.y - ringY) / (surf.chestY + 0.055 * surf.s - ringY), 0, 1);
    return makeWeights(19, 1 - t, 1, t);
  };
}

/**
 * 1) Crossbody Messenger Satchel (`crossbody-left`, `crossbody-right`)
 *    Soft flap-over satchel + 3D brass D-rings + smooth untangled diagonal strap anchored
 *    directly inside both front & rear hardware D-rings!
 */
function fitCrossbodyBag(surf, bagId) {
  const side = bagId.endsWith('-left') ? 1 : -1;
  const s = surf.s;

  const topY = surf.hipY - 0.006 * s;
  // Seat slim satchel snugly just below the waistline so the forearm drops vertically onto the flap
  const bagCenterZ = -0.072 * s;
  const halfW = 0.030 * s;
  const halfD = 0.088 * s;

  // Seat satchel snugly against upper-hip/waist (clear of coat/skirt hem without flying sideways)
  const hipOuterX = surf.maxSideXInBox(side, topY - 0.14 * s, topY + 0.03 * s, bagCenterZ - halfD, bagCenterZ + halfD);
  const innerX = clamp(Math.max(0.126 * s, hipOuterX + 0.002 * s), 0.126 * s, 0.172 * s);
  const seatedCenterX = side * (innerX + halfW);

  const satchel = buildSculptedCrossbodySatchel(side, s, seatedCenterX, topY, bagCenterZ);
  const { frontLug, backLug } = satchel.sockets;

  const shStrapX = clamp(surf.armX * 0.62, 0.068 * s, 0.110 * s);
  const oppX = -side * shStrapX;
  const hw = 0.013 * s;
  const thick = 0.0040 * s;
  const clear = 0.0018 * s;

  const shTopY = surf.queryTopY(oppX, 0, surf.shY - 0.02 * s) ?? (surf.shY + 0.042 * s);
  const shEntryY = shTopY - 0.036 * s;
  const shFrontZ = surf.queryZ(oppX, shEntryY, 1) ?? 0.068 * s;
  const shBackZ = surf.queryZ(oppX, shEntryY, -1) ?? -0.068 * s;

  const nFront = 30, nOver = 12, nBack = 30;
  const nTotal = nFront + nOver + nBack;
  const basePts = [];
  const guideN = [];
  const pin = new Uint8Array(nTotal);

  // Start embedded cleanly inside front brass D-ring, rising straight up before crossing chest!
  const frontAnchor = frontLug.clone().add(new T.Vector3(0, -0.004 * s, 0));
  const backAnchor = backLug.clone().add(new T.Vector3(0, -0.004 * s, 0));

  for (let i = 0; i < nFront; i++) {
    const t = i / (nFront - 1);
    const x = lerp(frontAnchor.x, oppX, Math.pow(t, 0.96));
    const y = lerp(frontAnchor.y, shEntryY, t);
    const z = lerp(frontAnchor.z, shFrontZ, Math.pow(t, 0.85));
    const sideBlend = 1 - smoothstep(0.0, 0.25, t);
    const Nv = new T.Vector3(side * 0.35 * sideBlend, 0.22 * smoothstep(0.76, 1.0, t), 1.0 - 0.10 * sideBlend).normalize();
    basePts.push(new T.Vector3(x, y, z));
    guideN.push(Nv);
    if (i === 0) pin[i] = 1;
  }

  for (let i = 0; i < nOver; i++) {
    const u = (i + 1) / (nOver + 1);
    const ang = lerp(0.18 * Math.PI, 0.82 * Math.PI, u);
    const z = lerp(shFrontZ, shBackZ, u);
    const y = shEntryY + (shTopY - shEntryY) * Math.sin(u * Math.PI);
    basePts.push(new T.Vector3(oppX, y, z));
    guideN.push(new T.Vector3(0, Math.sin(ang), Math.cos(ang)).normalize());
  }

  for (let i = 0; i < nBack; i++) {
    const t = i / (nBack - 1);
    const x = lerp(oppX, backAnchor.x, Math.pow(t, 1.04));
    const y = lerp(shEntryY, backAnchor.y, t);
    const z = lerp(shBackZ, backAnchor.z, Math.pow(t, 1.15));
    const sideBlend = smoothstep(0.75, 1.0, t);
    const Nv = new T.Vector3(side * 0.35 * sideBlend, 0.22 * (1 - smoothstep(0.0, 0.24, t)), -(1.0 - 0.10 * sideBlend)).normalize();
    basePts.push(new T.Vector3(x, y, z));
    guideN.push(Nv);
    if (i === nBack - 1) pin[nFront + nOver + i] = 1;
  }

  // Crossbody strap hugs the torso/ribs inboard of the bag-side arm cleanly (no outward arm-bulge).
  const { pts: finalPts, normals: finalN } = projectPolylineToOutfit(basePts, guideN, pin, surf, hw, clear, {
    extraFloorFn: null,
    endFadeRings: 5,
    envelopeIters1: 36,
    envelopeIters2: 20,
    smooth3DIters: 4,
    skipEndProbe: 2,
  });
  finalPts[0].copy(frontAnchor);
  finalPts[nTotal - 1].copy(backAnchor);

  const weightFn = tensionSideStrap(finalPts, finalN, nFront, surf);
  const strap = buildStrapRibbonMesh(finalPts, finalN, hw, thick, STRAP_UVS.crossbody, weightFn, { maxRollDeg: 5.0 });
  const strapStartVert = satchel.mesh.positions.length / 3;
  return rawPartsToGeometry([satchel.mesh, strap], {
    strapStartVert,
    strapRings: nTotal,
    strapCols: 10,
    sockets: { frontLug, backLug },
    strapEnds: [finalPts[0].clone(), finalPts[nTotal - 1].clone()],
  });
}

/**
 * 2) Soft Fabric Shoulder Tote (`shoulder-left`, `shoulder-right`)
 *    Slouchy soft-canvas tote + 3D brass D-rings + strictly non-crossing, untangled
 *    front & rear shoulder straps anchored directly inside the tote's 3D D-rings!
 */
function fitShoulderBag(surf, bagId) {
  const side = bagId.endsWith('-left') ? 1 : -1;
  const s = surf.s;

  const topY = surf.hipY - 0.006 * s;
  // Seat slim tote snugly just below the waistline so the forearm drops vertically onto its outer wall,
  // while keeping frontLugZ > +0.05*s and backLugZ < -0.15*s (Zsep > 65 mm, non-crossing!).
  const bagCenterZ = -0.046 * s;
  const halfW = 0.036 * s;
  const halfD = 0.102 * s;

  const hipOuterX = surf.maxSideXInBox(side, topY - 0.14 * s, topY + 0.03 * s, bagCenterZ - halfD, bagCenterZ + halfD);
  const innerX = clamp(Math.max(0.128 * s, hipOuterX + 0.002 * s), 0.128 * s, 0.174 * s);
  const seatedCenterX = side * (innerX + halfW);

  const tote = buildSculptedShoulderTote(side, s, seatedCenterX, topY, bagCenterZ);
  const { frontLug, backLug } = tote.sockets;

  const shStrapX = clamp(surf.armX * 0.62, 0.066 * s, 0.108 * s);
  const shX = side * shStrapX;
  const hw = 0.0128 * s;
  const thick = 0.0040 * s;
  const clear = 0.0018 * s;

  const shTopY = surf.queryTopY(shX, 0, surf.shY - 0.02 * s) ?? (surf.shY + 0.042 * s);
  const shEntryY = shTopY - 0.046 * s;
  const shFrontZ = Math.max(0.068 * s, surf.queryZ(shX, shEntryY, 1) ?? 0.075 * s);
  const shBackZ = Math.min(-0.068 * s, surf.queryZ(shX, shEntryY, -1) ?? -0.075 * s);

  const nFront = 28, nOver = 12, nBack = 28;
  const nTotal = nFront + nOver + nBack;
  const basePts = [];
  const guideN = [];
  const pin = new Uint8Array(nTotal);

  const frontAnchor = frontLug.clone().add(new T.Vector3(0, -0.004 * s, 0));
  const backAnchor = backLug.clone().add(new T.Vector3(0, -0.004 * s, 0));

  // 1) Front strand: strictly in FRONT Z lane (z >= +0.05*s!) from front D-ring straight up to front shoulder!
  for (let i = 0; i < nFront; i++) {
    const t = i / (nFront - 1);
    const y = lerp(frontAnchor.y, shEntryY, t);
    const armEnv = surf.idleArmAtY(y);
    const safeInboardX = Math.max(shStrapX, armEnv.minX - hw * 1.15);
    const rawAbsX = lerp(Math.abs(frontAnchor.x), shStrapX, Math.pow(t, 0.58));
    const clampedAbsX = lerp(rawAbsX, Math.min(rawAbsX, safeInboardX), smoothstep(0.14, 0.48, t));
    const x = side * clampedAbsX;

    // Monotonic front Z lane hugging the chest inboard of the arm (never crosses rear strand!)
    const z = lerp(frontAnchor.z, shFrontZ, Math.pow(t, 0.80));
    // Consistent forward-facing normal (+Z) all the way up -> ZERO 90-deg twist!
    const Nv = new T.Vector3(side * 0.22 * (1 - smoothstep(0, 0.45, t)), 0.20 * smoothstep(0.75, 1.0, t), 0.96).normalize();
    basePts.push(new T.Vector3(x, y, z));
    guideN.push(Nv);
    if (i === 0) pin[i] = 1;
  }

  // 2) Smooth arch over same shoulder crest (front +Z -> top +Y -> back -Z)
  for (let i = 0; i < nOver; i++) {
    const u = (i + 1) / (nOver + 1);
    const ang = lerp(0.18 * Math.PI, 0.82 * Math.PI, u);
    const z = lerp(shFrontZ, shBackZ, u);
    const y = shEntryY + (shTopY - shEntryY) * Math.sin(u * Math.PI);
    basePts.push(new T.Vector3(shX, y, z));
    guideN.push(new T.Vector3(0, Math.sin(ang), Math.cos(ang)).normalize());
  }

  // 3) Rear strand: strictly in REAR Z lane (z <= -0.06*s!) from back shoulder straight down into rear D-ring!
  for (let i = 0; i < nBack; i++) {
    const t = i / (nBack - 1);
    const y = lerp(shEntryY, backAnchor.y, t);
    const armEnv = surf.idleArmAtY(y);
    const safeInboardX = Math.max(shStrapX, armEnv.minX - hw * 0.90);
    const rawAbsX = lerp(shStrapX, Math.abs(backAnchor.x), Math.pow(t, 1.35));
    const clampedAbsX = lerp(Math.min(rawAbsX, safeInboardX), rawAbsX, smoothstep(0.45, 0.82, t));
    const x = side * clampedAbsX;

    const z = lerp(shBackZ, backAnchor.z, t);
    // Consistent rearward-facing normal (-Z) all the way down -> ZERO twist!
    const Nv = new T.Vector3(side * 0.22 * smoothstep(0.55, 1.0, t), 0.20 * (1 - smoothstep(0, 0.25, t)), -0.96).normalize();
    basePts.push(new T.Vector3(x, y, z));
    guideN.push(Nv);
    if (i === nBack - 1) pin[nFront + nOver + i] = 1;
  }

  // Gentle non-crossing Z lane guard (keeps front >= +36mm, rear <= -36mm so straps never
  // pinch or cross even over concave waist hollows, while staying flush with zero rear bow!)
  const extraFloorFn = (p, Nv, i) => {
    const endFade = Math.min(smoothstep(0, 4, i), smoothstep(nTotal - 1, nTotal - 5, i));
    if (endFade <= 1e-3) return null;
    if (i < nFront && Nv.z > 0.35) {
      return lerp(-0.04 * s, (0.036 * s - p.z) / Nv.z, endFade);
    }
    if (i >= nFront + nOver && Nv.z < -0.35) {
      return lerp(-0.04 * s, (-0.036 * s - p.z) / Nv.z, endFade);
    }
    return null;
  };

  const { pts: finalPts, normals: finalN } = projectPolylineToOutfit(basePts, guideN, pin, surf, hw, clear, {
    extraFloorFn,
    endFadeRings: 5,
    envelopeIters1: 34,
    envelopeIters2: 18,
    smooth3DIters: 4,
    skipEndProbe: 2,
  });
  finalPts[0].copy(frontAnchor);
  finalPts[nTotal - 1].copy(backAnchor);

  const weightFn = tensionSideStrap(finalPts, finalN, nFront, surf);
  const strap = buildStrapRibbonMesh(finalPts, finalN, hw, thick, STRAP_UVS.shoulder, weightFn, { maxRollDeg: 4.5 });
  const strapStartVert = tote.mesh.positions.length / 3;
  return rawPartsToGeometry([tote.mesh, strap], {
    strapStartVert,
    strapRings: nTotal,
    strapCols: 10,
    sockets: { frontLug, backLug },
    strapEnds: [finalPts[0].clone(), finalPts[nTotal - 1].clone()],
    frontMinZ: Math.min(...finalPts.slice(0, nFront).map(p => p.z)),
    backMaxZ: Math.max(...finalPts.slice(nFront + nOver).map(p => p.z)),
  });
}

/**
 * 3) Soft Pillowed Commuter Daypack & Hiking Pack (`daypack`, `hiking`)
 *    Sculpted rounded-dome canvas pack + 3D front pocket, top grab loop, and 3D lower-side
 *    anchor tabs + untangled closed-loop harness straps plugged directly into all 4 sockets!
 */
function fitBackpack(surf, bagId) {
  const isHiking = bagId === 'hiking';
  const s = surf.s;

  // Measure outfit back surface across the pack footprint to seat pack flush on back!
  const probeHalfW = 0.115 * s;
  const probeYLo = surf.hipY + 0.03 * s;
  const probeYHi = Math.min(surf.shY + 0.01 * s, surf.hipY + 0.34 * s);
  const back = [];
  for (const fx of [-0.65, -0.32, 0, 0.32, 0.65]) {
    for (const fy of [0.15, 0.38, 0.62, 0.85]) {
      const bz = surf.queryZ(fx * probeHalfW, lerp(probeYLo, probeYHi, fy), -1);
      if (bz !== null && bz < -0.04 * s) back.push(bz);
    }
  }
  // A projecting waistband or hood should only compress the local padding.
  back.sort((a, b) => a - b);
  const backSurfaceZ = back[Math.floor(back.length / 2)] ?? -0.092 * s;

  const pack = buildSculptedBackpack(isHiking, s, backSurfaceZ, surf.hipY, surf.shY,
    (x, y) => surf.queryZ(x, y, -1));
  const shStrapX = clamp(surf.armX * 0.62, 0.064 * s, 0.106 * s);
  const hw = 0.015 * s;
  const thick = 0.0044 * s;
  const clear = 0.0020 * s;

  const builtStraps = [];
  const strapEnds = [];

  for (const side of [1, -1]) {
    const shX = side * shStrapX;
    const shTopY = surf.queryTopY(shX, 0, surf.shY - 0.02 * s) ?? (surf.shY + 0.042 * s);
    const shEntryY = shTopY - 0.036 * s;
    const shFrontZ = surf.queryZ(shX, shEntryY, 1) ?? 0.068 * s;
    const shBackZ = surf.queryZ(shX, shEntryY, -1) ?? -0.072 * s;

    // Exact 3D socket anchors embedded inside the sculpted pack upper back & lower-side anchor tabs!
    const upperAnchor = side > 0 ? pack.sockets.upperLeft : pack.sockets.upperRight;
    const lowerAnchor = side > 0 ? pack.sockets.lowerLeft : pack.sockets.lowerRight;

    const chestEndY = Math.max(pack.packBotY + 0.088 * s, surf.hipY + 0.082 * s);
    const chestArmEnv = surf.idleArmAtY(chestEndY);
    const chestEndAbsX = clamp(Math.min(shStrapX * 1.15, chestArmEnv.minX - hw * 1.15), shStrapX * 0.92, surf.armX * 0.78);
    const chestEndX = side * chestEndAbsX;
    const chestEndZ = Math.max(0.055 * s, (surf.queryZ(chestEndX, chestEndY, 1) ?? 0.095 * s) + clear);

    const angStartD = Math.atan2(chestEndAbsX, chestEndZ);
    const angEndD = Math.atan2(Math.abs(lowerAnchor.x), lowerAnchor.z);

    const nA = 7, nB = 12, nC = 22, nD = 20;
    const nTotal = nA + nB + nC + nD;
    const basePts = [];
    const guideN = [];
    const pin = new Uint8Array(nTotal);

    // A: upper pack socket -> back shoulder entry
    for (let i = 0; i < nA; i++) {
      const t = i / nA;
      const p = upperAnchor.clone().lerp(new T.Vector3(shX, shEntryY, shBackZ), t);
      p.y += Math.sin(t * Math.PI) * 0.005 * s;
      basePts.push(p);
      guideN.push(new T.Vector3(0, 0.55 + 0.35 * t, -0.82 + 0.35 * t).normalize());
      if (i === 0) pin[i] = 1;
    }

    // B: over shoulder arch (back -> top -> front)
    for (let i = 0; i < nB; i++) {
      const u = i / (nB - 1);
      const ang = lerp(0.84 * Math.PI, 0.16 * Math.PI, u);
      const z = lerp(shBackZ, shFrontZ, u);
      const y = shEntryY + (shTopY - shEntryY) * Math.sin(u * Math.PI);
      basePts.push(new T.Vector3(shX, y, z));
      guideN.push(new T.Vector3(0, Math.sin(ang), Math.cos(ang)).normalize());
    }

    // C: down front chest (strictly inboard of hanging arm)
    for (let i = 0; i < nC; i++) {
      const t = (i + 1) / nC;
      const y = lerp(shEntryY, chestEndY, t);
      const armEnv = surf.idleArmAtY(y);
      const targetAbsX = lerp(shStrapX, chestEndAbsX, smoothstep(0, 1, t));
      const safeAbsX = Math.min(targetAbsX, armEnv.minX - hw * 1.15);
      const x = side * Math.max(shStrapX * 0.85, safeAbsX);
      const z = lerp(shFrontZ, chestEndZ, t);
      const turnSide = smoothstep(0.60, 1.0, t);
      const Nv = new T.Vector3(
        side * Math.sin(angStartD) * turnSide,
        0.16 * (1 - smoothstep(0, 0.25, t)),
        lerp(1.0, Math.cos(angStartD), turnSide)
      ).normalize();
      basePts.push(new T.Vector3(x, y, z));
      guideN.push(Nv);
    }

    // D: smooth radial wrap under the armpit along side ribcage -> directly INTO lower-side pack tab!
    const rStartD = Math.hypot(chestEndAbsX, chestEndZ);
    const rEndD = Math.hypot(lowerAnchor.x, lowerAnchor.z);
    for (let i = 0; i < nD; i++) {
      const t = (i + 1) / nD;
      const y = lerp(chestEndY, lowerAnchor.y, smoothstep(0, 1, t));
      const ang = lerp(angStartD, angEndD, t);
      const dirX = side * Math.sin(ang);
      const dirZ = Math.cos(ang);
      const rHit = surf.queryRadial(y, dirX, dirZ);
      let r = rHit !== null ? (rHit + clear) : lerp(rStartD, rEndD, t);
      r = lerp(r, rStartD, 1 - smoothstep(0.0, 0.22, t));
      r = lerp(r, rEndD, smoothstep(0.68, 1.0, t));

      let px = dirX * r;
      let pz = dirZ * r;
      if (i === nD - 1) {
        px = lowerAnchor.x;
        pz = lowerAnchor.z;
      }
      basePts.push(new T.Vector3(px, y, pz));
      guideN.push(new T.Vector3(dirX, 0, dirZ).normalize());
      if (i === nD - 1) pin[nA + nB + nC + i] = 1;
    }

    const { pts: finalPts, normals: finalN } = projectPolylineToOutfit(basePts, guideN, pin, surf, hw, clear, {
      endFadeRings: 3,
      envelopeIters1: 34,
      envelopeIters2: 18,
      smooth3DIters: 4,
      skipEndProbe: 2,
    });
    // Relax the actual ribbon against the outer garment. Probe across
    // its transported width, including the downhill edge on each shoulder.
    for (let pass = 0; pass < 2; pass++) {
      const { binormals } = buildUntangledFrames(finalPts, finalN);
      const floors = finalPts.map((p, i) => {
        if (i < 2 || i >= nTotal - 2) return 0;
        const n = finalN[i], b = binormals[i];
        const hit = surf.probeAlongNormal(p.x, p.y, p.z, n.x, n.y, n.z, b.x, b.y, b.z, hw, 1);
        return hit === null ? 0 : Math.max(-0.012 * s, hit + clear);
      });
      const anchors = finalPts.map(p => p.clone());
      for (let it = 0; it < 18; it++) {
        for (let i = 1; i < nTotal - 1; i++) {
          const p = finalPts[i], n = finalN[i];
          p.lerp(finalPts[i - 1], 1 / 3).lerp(finalPts[i + 1], 0.25);
          const deficit = anchors[i].dot(n) + floors[i] - p.dot(n);
          if (deficit > 0) p.addScaledVector(n, deficit);
        }
      }
    }
    roundStrapContacts(finalPts, finalN);
    // Ensure the last 3 rings curve seamlessly right INTO the sculpted lower-side anchor tab!
    finalPts[0].copy(upperAnchor);
    finalPts[nTotal - 1].copy(lowerAnchor);
    finalPts[nTotal - 2].lerp(lowerAnchor, 0.35);

    const uvRect = side > 0 ? STRAP_UVS.daypackLeft : STRAP_UVS.daypackRight;
    builtStraps.push(buildStrapRibbonMesh(finalPts, finalN, hw, thick, uvRect, () => makeWeights(1, 1), { maxRollDeg: 5.5 }));
    strapEnds.push([finalPts[0].clone(), finalPts[nTotal - 1].clone()]);
  }

  const strapStartVert = pack.mesh.positions.length / 3;
  return rawPartsToGeometry([pack.mesh, ...builtStraps], {
    strapStartVert,
    strapRings: 61,
    strapCols: 10,
    packFrontZ: pack.packFrontZ,
    sockets: pack.sockets,
    strapEnds,
  });
}

/**
 * 4) Structured Soft-Leather Handbag / Purse (`handbag-left/right`, `purse-left/right`)
 *    Sculpted trapezoidal leather bag + brass clasp & top handle lugs + smooth tubular handle
 *    cradled cleanly inside the curled-finger grip tunnel!
 */
function fitHandheldBag(bones, bindPositions, bagId) {
  const side = bagId.endsWith('-left') ? 1 : -1;
  const carryBoneIdx = side > 0 ? 14 : 18;
  const wristBoneIdx = side > 0 ? 13 : 17;
  const isSmall = bagId.startsWith('purse-');

  const worldBind = computeBindWorldPositions(bones, bindPositions);
  const carryBind = worldBind[carryBoneIdx];
  const wristBind = worldBind[wristBoneIdx];
  const handScale = carryBind.distanceTo(wristBind) / 0.0785;

  // Exact curled-finger hollow grip tunnel in Carry space
  const gripX = carryBind.x - side * 0.0185 * handScale;
  const gripY = carryBind.y + 0.0075 * handScale;
  const gripZ = carryBind.z;
  const handleRadius = (isSmall ? 0.0040 : 0.0046) * handScale;

  // Hang sculpted leather bag cleanly below the curled fingers, slightly outward to clear leg/skirt
  const targetBodyX = gripX + side * (isSmall ? 0.012 : 0.016) * handScale;
  const drop = (isSmall ? 0.076 : 0.095) * handScale;
  const bodyTopY = gripY - drop;

  const bag = buildSculptedHandheldBag(side, isSmall, handScale, targetBodyX, bodyTopY, gripZ, carryBoneIdx);
  const { frontLug, backLug } = bag.sockets;
  const lugZHalf = Math.abs(frontLug.z - gripZ);
  const fingerClearZ = 0.034 * handScale;

  const nLeg = 18;
  const nBar = 16;
  const centerPts = [];
  const guideN = [];

  // 1) Front leg: anchored INSIDE front top brass lug -> curves up cleanly outside index finger
  for (let i = 0; i < nLeg; i++) {
    const t = i / nLeg;
    const belowFingers = 1 - smoothstep(0.0, 0.72, t);
    const x = lerp(gripX, frontLug.x, belowFingers);
    const y = lerp(frontLug.y - 0.004 * handScale, gripY, Math.sin(t * Math.PI * 0.5));
    const z = gripZ + lerp(lugZHalf, fingerClearZ, Math.pow(t, 1.35));
    centerPts.push(new T.Vector3(x, y, z));
    guideN.push(new T.Vector3(side * 0.15, Math.sin(t * Math.PI * 0.5), Math.cos(t * Math.PI * 0.5)).normalize());
  }

  // 2) Straight horizontal grip bar inside the curled fingers
  for (let i = 0; i < nBar; i++) {
    const u = i / (nBar - 1);
    const z = gripZ + lerp(fingerClearZ, -fingerClearZ, u);
    const y = gripY + 0.0012 * handScale * Math.sin(u * Math.PI);
    centerPts.push(new T.Vector3(gripX, y, z));
    guideN.push(new T.Vector3(0, 1, 0));
  }

  // 3) Rear leg: exits behind pinky -> anchored INSIDE rear top brass lug
  for (let i = 0; i < nLeg; i++) {
    const t = (i + 1) / nLeg;
    const belowFingers = smoothstep(0.28, 1.0, t);
    const x = lerp(gripX, backLug.x, belowFingers);
    const y = lerp(gripY, backLug.y - 0.004 * handScale, 1 - Math.cos(t * Math.PI * 0.5));
    const z = gripZ - lerp(fingerClearZ, lugZHalf, Math.pow(t, 0.74));
    centerPts.push(new T.Vector3(x, y, z));
    guideN.push(new T.Vector3(side * 0.15, Math.cos(t * Math.PI * 0.5), -Math.sin(t * Math.PI * 0.5)).normalize());
  }

  const smoothN = smoothVec3Array(guideN, 4, 1).map(v => v.normalize());
  const handle = buildStrapRibbonMesh(
    centerPts,
    smoothN,
    handleRadius,
    handleRadius * 2.0,
    STRAP_UVS.handbag,
    () => makeWeights(carryBoneIdx, 1),
    { isTube: true, radialSegs: 10, capEnds: true, maxRollDeg: 8.0 }
  );

  const handleStartVert = bag.mesh.positions.length / 3;
  return rawPartsToGeometry([bag.mesh, handle], {
    handleStartVert,
    sockets: { frontLug, backLug },
    strapEnds: [centerPts[0].clone(), centerPts[centerPts.length - 1].clone()],
  });
}

/**
 * Main entry point: returns a newly allocated, sculpted & outfit-fitted BufferGeometry for
 * any of the 10 modular bags (`daypack`, `hiking`, `shoulder-left/right`, `crossbody-left/right`,
 * `handbag-left/right`, `purse-left/right`). Caller owns and disposes the returned geometry.
 */
export function fitBagGeometryToOutfit(bagGeo, bodyGeo, bagId, bones, bindPositions) {
  if (!bagGeo || !bodyGeo || !bagId) return bagGeo ? bagGeo.clone() : null;
  if (/^(?:handbag|purse)-/.test(bagId)) {
    return fitHandheldBag(bones, bindPositions, bagId);
  }
  const surf = new OutfitSurface(bodyGeo, bindPositions);
  if (surf.triCount < 16) return bagGeo.clone();
  if (bagId === 'daypack' || bagId === 'hiking') {
    return fitBackpack(surf, bagId);
  }
  if (bagId.startsWith('crossbody-')) {
    return fitCrossbodyBag(surf, bagId);
  }
  if (bagId.startsWith('shoulder-')) {
    return fitShoulderBag(surf, bagId);
  }
  return bagGeo.clone();
}
