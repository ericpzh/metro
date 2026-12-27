import { BufferAttribute, BufferGeometry, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { blend } from './contact-surface.js';

const { smoothstep } = MathUtils;
const ARMS = [
  { upper: 11, fore: 12, wrist: 13 },
  { upper: 15, fore: 16, wrist: 17 },
];
const WRISTS = [[12, 13], [16, 17]];
export const ELBOW_BEND_HALF = 0.060;

function bindPoint(skeleton, bone) {
  return new Vector3().setFromMatrixPosition(new Matrix4().copy(skeleton.boneInverses[bone]).invert());
}

function mergeSkin(si, sw, a, b, outIdx, outW, k) {
  const map = new Map();
  for (const v of [a, b]) {
    for (let j = 0; j < 4; j++) {
      const w = sw[4 * v + j];
      if (w <= 0) continue;
      const bone = si[4 * v + j];
      map.set(bone, (map.get(bone) ?? 0) + 0.5 * w);
    }
  }
  const top = [...map.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const sum = top.reduce((acc, [, w]) => acc + w, 0) || 1;
  for (let j = 0; j < 4; j++) {
    outIdx[4 * k + j] = top[j]?.[0] ?? 0;
    outW[4 * k + j] = top[j] ? top[j][1] / sum : 0;
  }
}

function armProjection(pos, si, sw, arms) {
  const n = pos.length / 3;
  const side = new Int8Array(n).fill(-1);
  const along = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < arms.length; a++) {
      const { upper, fore, E0, u0, f0 } = arms[a];
      let w = 0;
      for (let j = 0; j < 4; j++) {
        const b = si[4 * i + j];
        if (b === upper || b === fore) w += sw[4 * i + j];
      }
      if (w < 0.85) continue;
      const dx = pos[3 * i] - E0.x, dy = pos[3 * i + 1] - E0.y, dz = pos[3 * i + 2] - E0.z;
      const du = dx * u0.x + dy * u0.y + dz * u0.z;
      const df = dx * f0.x + dy * f0.y + dz * f0.z;
      side[i] = a;
      along[i] = du < 0 ? du : df;
      break;
    }
  }
  return { side, along };
}

function subdividePass(geo, arms, s) {
  const attrs = geo.attributes;
  const pos = attrs.position.array;
  const nrm = attrs.normal.array;
  const uv = attrs.uv.array;
  const uv1 = attrs.uv1?.array ?? null;
  const si = attrs.skinIndex.array;
  const sw = attrs.skinWeight.array;
  const idx = geo.index.array;
  const count = attrs.position.count;
  const { side, along } = armProjection(pos, si, sw, arms);

  const edgeMid = new Map();
  const mids = [];
  const edgeKey = (a, b) => (a < b ? a * count + b : b * count + a);
  const markEdge = (a, b) => {
    if (side[a] < 0 || side[a] !== side[b]) return;
    const alA = along[a], alB = along[b];
    if (Math.min(alA, alB) > 0.075 * s || Math.max(alA, alB) < -0.075 * s) return;
    if (Math.abs(alA - alB) <= 0.022 * s) return;
    const key = edgeKey(a, b);
    if (!edgeMid.has(key)) {
      edgeMid.set(key, count + mids.length);
      mids.push([a, b]);
    }
  };
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    markEdge(a, b); markEdge(b, c); markEdge(c, a);
  }
  if (!mids.length) return null;

  const total = count + mids.length;
  const nPos = new Float32Array(total * 3); nPos.set(pos);
  const nNrm = new Float32Array(total * 3); nNrm.set(nrm);
  const nUv = new Float32Array(total * 2); nUv.set(uv);
  const nUv1 = uv1 ? new Float32Array(total * 2) : null; if (nUv1) nUv1.set(uv1);
  const nSi = new Uint16Array(total * 4); nSi.set(si);
  const nSw = new Float32Array(total * 4); nSw.set(sw);

  const morphPos = (geo.morphAttributes.position ?? []).map(attr => {
    const out = new Float32Array(total * 3); out.set(attr.array); return out;
  });
  const morphNrm = (geo.morphAttributes.normal ?? []).map(attr => {
    const out = new Float32Array(total * 3); out.set(attr.array); return out;
  });

  for (let m = 0; m < mids.length; m++) {
    const [a, b] = mids[m], k = count + m;
    for (let c = 0; c < 3; c++) nPos[3 * k + c] = 0.5 * (pos[3 * a + c] + pos[3 * b + c]);
    const nx = nrm[3 * a] + nrm[3 * b], ny = nrm[3 * a + 1] + nrm[3 * b + 1], nz = nrm[3 * a + 2] + nrm[3 * b + 2];
    const nl = Math.hypot(nx, ny, nz) || 1;
    nNrm[3 * k] = nx / nl; nNrm[3 * k + 1] = ny / nl; nNrm[3 * k + 2] = nz / nl;
    nUv[2 * k] = 0.5 * (uv[2 * a] + uv[2 * b]);
    nUv[2 * k + 1] = 0.5 * (uv[2 * a + 1] + uv[2 * b + 1]);
    if (nUv1) {
      nUv1[2 * k] = 0.5 * (uv1[2 * a] + uv1[2 * b]);
      nUv1[2 * k + 1] = 0.5 * (uv1[2 * a + 1] + uv1[2 * b + 1]);
    }
    mergeSkin(si, sw, a, b, nSi, nSw, k);
    for (const mp of morphPos) for (let c = 0; c < 3; c++) mp[3 * k + c] = 0.5 * (mp[3 * a + c] + mp[3 * b + c]);
    for (const mn of morphNrm) for (let c = 0; c < 3; c++) mn[3 * k + c] = 0.5 * (mn[3 * a + c] + mn[3 * b + c]);
  }

  const distSq = (i, j) => (nPos[3 * i] - nPos[3 * j]) ** 2 + (nPos[3 * i + 1] - nPos[3 * j + 1]) ** 2 + (nPos[3 * i + 2] - nPos[3 * j + 2]) ** 2;
  const tris = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const m0 = edgeMid.get(edgeKey(a, b));
    const m1 = edgeMid.get(edgeKey(b, c));
    const m2 = edgeMid.get(edgeKey(c, a));
    const nSplit = (m0 !== undefined) + (m1 !== undefined) + (m2 !== undefined);
    if (nSplit === 0) {
      tris.push(a, b, c);
    } else if (nSplit === 3) {
      tris.push(a, m0, m2, m0, b, m1, m2, m1, c, m0, m1, m2);
    } else if (nSplit === 1) {
      if (m0 !== undefined) tris.push(a, m0, c, m0, b, c);
      else if (m1 !== undefined) tris.push(a, b, m1, a, m1, c);
      else tris.push(a, b, m2, m2, b, c);
    } else {
      // 2 split edges: rotate so the two split edges meet at vertex `p`.
      let p, q, r, mpq, mrp;
      if (m0 !== undefined && m2 !== undefined) { p = a; q = b; r = c; mpq = m0; mrp = m2; }
      else if (m0 !== undefined && m1 !== undefined) { p = b; q = c; r = a; mpq = m1; mrp = m0; }
      else { p = c; q = a; r = b; mpq = m2; mrp = m1; }
      tris.push(p, mpq, mrp);
      // Split quad (mpq, q, r, mrp) along its shorter diagonal.
      if (distSq(mpq, r) <= distSq(mrp, q)) tris.push(mpq, q, r, mpq, r, mrp);
      else tris.push(mpq, q, mrp, q, r, mrp);
    }
  }

  const next = new BufferGeometry();
  next.setAttribute('position', new BufferAttribute(nPos, 3));
  next.setAttribute('normal', new BufferAttribute(nNrm, 3));
  next.setAttribute('uv', new BufferAttribute(nUv, 2));
  if (nUv1) next.setAttribute('uv1', new BufferAttribute(nUv1, 2));
  next.setAttribute('skinIndex', new BufferAttribute(nSi, 4));
  next.setAttribute('skinWeight', new BufferAttribute(nSw, 4));
  next.setIndex(new BufferAttribute(total > 65535 ? new Uint32Array(tris) : new Uint16Array(tris), 1));
  if (morphPos.length) {
    next.morphAttributes.position = morphPos.map(arr => new BufferAttribute(arr, 3));
    next.morphTargetsRelative = geo.morphTargetsRelative;
  }
  if (morphNrm.length) {
    next.morphAttributes.normal = morphNrm.map(arr => new BufferAttribute(arr, 3));
  }
  next.userData = { ...geo.userData };
  return next;
}

// Watertight adaptive subdivision for coarse sleeve spans across the elbow
// (e.g. a single 14 cm upper-arm-to-forearm band with only one ring at 0 cm).
// Returns `source` untouched when elbows already have fine rings.
export function refineElbows(source, skeleton, s) {
  const arms = ARMS.map(({ upper, fore, wrist }) => {
    const S0 = bindPoint(skeleton, upper);
    const E0 = bindPoint(skeleton, fore);
    const W0 = bindPoint(skeleton, wrist);
    return { upper, fore, E0, u0: E0.clone().sub(S0).normalize(), f0: W0.clone().sub(E0).normalize() };
  });
  let cur = source;
  for (let pass = 0; pass < 2; pass++) {
    const next = subdividePass(cur, arms, s);
    if (!next) break;
    if (cur !== source) cur.dispose();
    cur = next;
  }
  return cur;
}

// Smooth C1 bent-cylinder elbow arc plus rotational wrist hinge slerp.
// Inside [-L, +L] around each elbow, the sleeve centerline follows a
// quadratic Bezier from the upper arm through the elbow to the forearm while
// each ring rotates by slerp(Q_upper, Q_fore, u). That eliminates both the
// 1-ring 90-deg outer elbow spike and inner-crease volume collapse, while
// matching rigid upper-arm / forearm transforms exactly at +/-L.
export class ElbowBender {
  constructor(source, skeleton, s) {
    const L = this.half = ELBOW_BEND_HALF * s;
    const { position, skinIndex, skinWeight } = source.attributes;
    const count = position.count;
    this.arms = ARMS.map(({ upper, fore, wrist }) => {
      const S0 = bindPoint(skeleton, upper);
      const E0 = bindPoint(skeleton, fore);
      const W0 = bindPoint(skeleton, wrist);
      const u0 = E0.clone().sub(S0).normalize();
      const f0 = W0.clone().sub(E0).normalize();
      const Pa0 = E0.clone().addScaledVector(u0, -L);
      const Pb0 = E0.clone().addScaledVector(f0, L);
      const index = [], uArr = [], rx = [], ry = [], rz = [];
      const q = new Vector3();
      for (let i = 0; i < count; i++) {
        let w = 0;
        for (let k = 4 * i; k < 4 * i + 4; k++) {
          const b = skinIndex.array[k];
          if (b === upper || b === fore) w += skinWeight.array[k];
        }
        if (w < 0.90) continue;
        q.fromBufferAttribute(position, i);
        const dx = q.x - E0.x, dy = q.y - E0.y, dz = q.z - E0.z;
        const du = dx * u0.x + dy * u0.y + dz * u0.z;
        const df = dx * f0.x + dy * f0.y + dz * f0.z;
        const along = du < 0 ? du : df;
        if (Math.abs(along) >= L) continue;
        const axis = along < 0 ? u0 : f0;
        index.push(i);
        uArr.push((along + L) / (2 * L));
        rx.push(dx - along * axis.x);
        ry.push(dy - along * axis.y);
        rz.push(dz - along * axis.z);
      }
      return {
        upper, fore, E0, Pa0, Pb0,
        index: Int32Array.from(index),
        u: Float32Array.from(uArr),
        rx: Float32Array.from(rx),
        ry: Float32Array.from(ry),
        rz: Float32Array.from(rz),
      };
    });

    // Mixed-weight wrist rings keep a rotational hinge slerp so gripped wrists
    // never pinch flat.
    const wIdx = [], wP = [], wC = [], wW = [];
    for (let i = 0; i < count; i++) {
      for (const [p, c] of WRISTS) {
        let wp = 0, wc = 0;
        for (let k = 4 * i; k < 4 * i + 4; k++) {
          if (skinIndex.array[k] === p) wp += skinWeight.array[k];
          if (skinIndex.array[k] === c) wc += skinWeight.array[k];
        }
        if (wp + wc < 0.95 || wc < 0.02 || wp < 0.02) continue;
        wIdx.push(i); wP.push(p); wC.push(c); wW.push(wc / (wp + wc));
        break;
      }
    }
    this.wrists = {
      index: Int32Array.from(wIdx),
      parent: Int8Array.from(wP),
      child: Int8Array.from(wC),
      weight: Float32Array.from(wW),
    };
  }

  apply(mesh, g, inverse) {
    const { skeleton, matrices, frame, skin, source } = g;
    const { bones, boneInverses } = skeleton;
    const dst = mesh.geometry.attributes.position;
    frame.copy(mesh.matrixWorld).invert();
    for (const b of [11, 12, 13, 15, 16, 17]) {
      matrices[b].multiplyMatrices(frame, bones[b].matrixWorld).multiply(boneInverses[b]);
    }
    const Pa = new Vector3(), E = new Vector3(), Pb = new Vector3(), inDir = new Vector3();
    const C = new Vector3(), rVec = new Vector3(), cur = new Vector3(), d = new Vector3();
    const qu = new Quaternion(), qf = new Quaternion(), qr = new Quaternion();
    let changed = false;

    for (const arm of this.arms) {
      if (!arm.index.length) continue;
      const mu = matrices[arm.upper], mf = matrices[arm.fore];
      qu.setFromRotationMatrix(mu);
      qf.setFromRotationMatrix(mf);
      if (qu.dot(qf) < 0) qf.set(-qf.x, -qf.y, -qf.z, -qf.w);
      const theta = 2 * Math.acos(MathUtils.clamp(Math.abs(qu.dot(qf)), 0, 1));
      const amount = smoothstep(theta, 0.25, 0.85);
      if (amount <= 1e-4) continue;
      Pa.copy(arm.Pa0).applyMatrix4(mu);
      E.copy(arm.E0).applyMatrix4(mu);
      Pb.copy(arm.Pb0).applyMatrix4(mf);
      // Inward bend bisector and centerline arc radius at the apex.
      // Any sleeve vertex deeper than R_arc on the inner crease would cross
      // the center of curvature and flip; softly cap only that excess.
      inDir.addVectors(Pa, Pb).addScaledVector(E, -2);
      const inLen = inDir.length();
      if (inLen > 1e-6) inDir.divideScalar(inLen);
      const rArc = this.half / Math.max(0.2, Math.tan(0.5 * theta));
      const maxIn = 0.72 * rArc;
      const { index, u: uArr, rx, ry, rz } = arm;
      for (let n = 0; n < index.length; n++) {
        const i = index[n], u = uArr[n], om = 1 - u;
        C.set(
          om * om * Pa.x + 2 * u * om * E.x + u * u * Pb.x,
          om * om * Pa.y + 2 * u * om * E.y + u * u * Pb.y,
          om * om * Pa.z + 2 * u * om * E.z + u * u * Pb.z,
        );
        qr.copy(qu).slerp(qf, u);
        rVec.set(rx[n], ry[n], rz[n]).applyQuaternion(qr);
        const proj = rVec.dot(inDir);
        if (proj > maxIn && inLen > 1e-6) {
          const wMid = Math.sin(Math.PI * u);
          rVec.addScaledVector(inDir, -(proj - maxIn) * 0.65 * wMid);
        }
        rVec.add(C);
        mesh.getVertexPosition(i, cur);
        d.subVectors(rVec, cur).multiplyScalar(amount);
        if (d.lengthSq() < 1e-12) continue;
        d.applyMatrix3(inverse.setFromMatrix4(blend(skin, matrices, source.attributes, i)).invert());
        dst.setXYZ(i, dst.getX(i) + d.x, dst.getY(i) + d.y, dst.getZ(i) + d.z);
        changed = true;
      }
    }

    // Rotational hinge slerp on mixed-weight wrists.
    const { index, parent, child, weight } = this.wrists;
    if (index.length) {
      const rot = new Map(), joint = new Map();
      for (const [p, c] of WRISTS) {
        const qp = new Quaternion().setFromRotationMatrix(matrices[p]);
        const qc = new Quaternion().setFromRotationMatrix(matrices[c]);
        rot.set(c, qc.multiply(qp.invert()));
        joint.set(c, new Vector3().setFromMatrixPosition(bones[c].matrixWorld).applyMatrix4(frame));
      }
      const q = new Vector3(), pp = new Vector3(), pc = new Vector3(), id = new Quaternion();
      for (let n = 0; n < index.length; n++) {
        const i = index[n], w = weight[n];
        q.fromBufferAttribute(dst, i);
        pp.copy(q).applyMatrix4(matrices[parent[n]]);
        pc.copy(q).applyMatrix4(matrices[child[n]]);
        const J = joint.get(child[n]);
        qr.copy(id).slerp(rot.get(child[n]), w);
        d.copy(pp).sub(J).applyQuaternion(qr).add(J).sub(pp.lerp(pc, w));
        if (d.lengthSq() < 1e-12) continue;
        d.applyMatrix3(inverse.setFromMatrix4(blend(skin, matrices, source.attributes, i)).invert());
        dst.setXYZ(i, q.x + d.x, q.y + d.y, q.z + d.z);
        changed = true;
      }
    }
    if (changed) dst.needsUpdate = true;
  }
}
