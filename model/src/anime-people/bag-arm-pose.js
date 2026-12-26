import * as T from 'three';

const _mFrame = new T.Matrix4();
const _mSkin = new T.Matrix4();
const _vP = new T.Vector3();
const _vSh = new T.Vector3();
const _vElb = new T.Vector3();
const _vWri = new T.Vector3();
const _vAxis = new T.Vector3();
const _qTmp = new T.Quaternion();
const _qParent = new T.Quaternion();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function blendSkinMatrix(out, matrices, skinIndex, skinWeight, vi) {
  const o = out.elements;
  o.fill(0);
  const base = vi * 4;
  const si = skinIndex.array;
  const sw = skinWeight.array;
  for (let k = 0; k < 4; k++) {
    const w = sw[base + k];
    if (w <= 0) continue;
    const m = matrices[si[base + k]].elements;
    for (let j = 0; j < 16; j++) o[j] += m[j] * w;
  }
  return out;
}

function rotateArmInHips(chestQuat, arm, hipsAxis, angle) {
  if (Math.abs(angle) < 1e-5) return;
  _vAxis.copy(hipsAxis).applyQuaternion(_qTmp.copy(chestQuat).invert());
  arm.quaternion.premultiply(_qTmp.setFromAxisAngle(_vAxis, angle));
  arm.updateMatrixWorld(true);
}

function rotateForeInHips(chestQuat, arm, fore, hipsAxis, angle) {
  if (Math.abs(angle) < 1e-5) return;
  _qParent.copy(chestQuat).multiply(arm.quaternion);
  _vAxis.copy(hipsAxis).applyQuaternion(_qParent.invert());
  fore.quaternion.premultiply(_qTmp.setFromAxisAngle(_vAxis, angle));
  fore.updateMatrixWorld(true);
}

const X_AXIS = new T.Vector3(1, 0, 0);
const Z_AXIS = new T.Vector3(0, 0, 1);

/**
 * Natural 2-link outside-of-bag carry for side-slung bags (`crossbody-left/right` and
 * `shoulder-left/right`) during Idle & walking animations:
 *
 *  1) Massively damps the bag-side walking swing (~22% amplitude around ~-3.5 deg) so the arm
 *     stays calmly alongside the bag while the opposite arm swings freely.
 *  2) Upper arm (`arm`) clears the strap and positions the elbow just outside the bag's upper
 *     corner without over-abducting into mid-air.
 *  3) Forearm (`fore`) drops straight down vertically at the elbow and hugs inward until the
 *     inner sleeve cuff and relaxed palm actually rest flush against the outer face of the bag
 *     (zero floating air gap, zero bag or strap piercing).
 */
export class BagArmContact {
  constructor(bodyGeo, bagGeo, bagId, skeleton, hipY) {
    this.bodyGeo = bodyGeo;
    this.bagGeo = bagGeo;
    this.bagId = bagId;
    this.skeleton = skeleton;
    this.hipY = hipY;
    this.scale = hipY / 0.972;

    const m = /^(crossbody|shoulder)-(left|right)$/.exec(bagId || '');
    this.enabled = Boolean(m);
    if (!this.enabled) return;

    this.kind = m[1]; // 'crossbody' | 'shoulder'
    this.sideName = m[2]; // 'left' | 'right'
    this.side = this.sideName === 'left' ? 1 : -1;
    this.armBoneIdx = this.side > 0 ? 11 : 15;
    this.foreBoneIdx = this.side > 0 ? 12 : 16;
    this.wristBoneIdx = this.side > 0 ? 13 : 17;

    this.matrices = skeleton.bones.map(() => new T.Matrix4());

    // Split bag-side vertices into upper-arm vs forearm/wrist/hand for 2-link clearance
    const si = bodyGeo.attributes.skinIndex;
    const sw = bodyGeo.attributes.skinWeight;
    const pos = bodyGeo.attributes.position;
    const bArm = this.side > 0 ? 11 : 15;
    const bMax = this.side > 0 ? 14 : 18;
    const fMin = this.side > 0 ? 22 : 36;
    const fMax = this.side > 0 ? 35 : 49;

    this.armVerts = [];
    this.upperVerts = [];
    this.foreVerts = [];
    for (let i = 0; i < pos.count; i++) {
      let wArmAll = 0;
      let wUpper = 0;
      let wFore = 0;
      const base = i * 4;
      for (let k = 0; k < 4; k++) {
        const b = si.array[base + k];
        const w = sw.array[base + k];
        if (b === bArm) { wArmAll += w; wUpper += w; }
        else if ((b > bArm && b <= bMax) || (b >= fMin && b <= fMax)) { wArmAll += w; wFore += w; }
      }
      if (wArmAll >= 0.45) {
        this.armVerts.push(i);
        if (wUpper >= 0.35) this.upperVerts.push(i);
        if (wFore >= 0.45) this.foreVerts.push(i);
      }
    }

    // Precompute bag-side vertices + triangle centroids for dense surface coverage
    const bagPos = bagGeo.attributes.position;
    const bagIdx = bagGeo.index ? bagGeo.index.array : null;
    this.strapStartVert = bagGeo.userData?.bagFitMeta?.strapStartVert ?? bagPos.count;
    this.bagSideVerts = [];
    const inSide = new Uint8Array(bagPos.count);
    for (let i = 0; i < bagPos.count; i++) {
      if (this.side * bagPos.getX(i) >= 0.03 * this.scale) {
        this.bagSideVerts.push(i);
        inSide[i] = 1;
      }
    }
    this.bagTriCentroids = [];
    if (bagIdx) {
      for (let t = 0; t < bagIdx.length; t += 3) {
        const i0 = bagIdx[t], i1 = bagIdx[t + 1], i2 = bagIdx[t + 2];
        if (inSide[i0] && inSide[i1] && inSide[i2]) {
          this.bagTriCentroids.push(i0, i1, i2);
        }
      }
    }

    const maxSamples = this.bagSideVerts.length + this.bagTriCentroids.length / 3;
    this.bagSamples = new Float32Array(maxSamples * 4);
    this.posedBagVerts = new Float32Array(bagPos.count * 3);
  }

  _updateMatrices() {
    const { bones, boneInverses } = this.skeleton;
    _mFrame.multiplyMatrices(bones[0].matrixWorld, boneInverses[0]).invert();
    for (let i = 0; i < bones.length; i++) {
      this.matrices[i].multiplyMatrices(_mFrame, bones[i].matrixWorld).multiply(boneInverses[i]);
    }
  }

  _samplePosedBag() {
    const bagPos = this.bagGeo.attributes.position;
    const bagSi = this.bagGeo.attributes.skinIndex;
    const bagSw = this.bagGeo.attributes.skinWeight;
    const pv = this.posedBagVerts;
    const samples = this.bagSamples;

    let minY = Infinity, maxY = -Infinity;
    let bodyMaxX = -Infinity, bodyMaxY = -Infinity;

    for (let idx = 0; idx < this.bagSideVerts.length; idx++) {
      const i = this.bagSideVerts[idx];
      _vP.fromBufferAttribute(bagPos, i)
        .applyMatrix4(blendSkinMatrix(_mSkin, this.matrices, bagSi, bagSw, i));
      pv[i * 3] = _vP.x;
      pv[i * 3 + 1] = _vP.y;
      pv[i * 3 + 2] = _vP.z;
    }

    let nSamples = 0;
    for (let idx = 0; idx < this.bagSideVerts.length; idx++) {
      const i = this.bagSideVerts[idx];
      const x = pv[i * 3], y = pv[i * 3 + 1], z = pv[i * 3 + 2];
      const isStrap = i >= this.strapStartVert ? 1 : 0;
      const o = nSamples * 4;
      samples[o] = x;
      samples[o + 1] = y;
      samples[o + 2] = z;
      samples[o + 3] = isStrap;
      nSamples++;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (!isStrap) {
        if (this.side * x > bodyMaxX) bodyMaxX = this.side * x;
        if (y > bodyMaxY) bodyMaxY = y;
      }
    }

    const tc = this.bagTriCentroids;
    for (let k = 0; k < tc.length; k += 3) {
      const i0 = tc[k], i1 = tc[k + 1], i2 = tc[k + 2];
      const o = nSamples * 4;
      samples[o] = (pv[i0 * 3] + pv[i1 * 3] + pv[i2 * 3]) / 3;
      samples[o + 1] = (pv[i0 * 3 + 1] + pv[i1 * 3 + 1] + pv[i2 * 3 + 1]) / 3;
      samples[o + 2] = (pv[i0 * 3 + 2] + pv[i1 * 3 + 2] + pv[i2 * 3 + 2]) / 3;
      samples[o + 3] = i0 >= this.strapStartVert ? 1 : 0;
      nSamples++;
    }

    return { nSamples, minY, maxY, bodyMaxX, bodyMaxY };
  }

  /**
   * Computes required lateral outward rotation around `pivotY` (shoulder or elbow) so
   * `verts` clear bag/strap samples cleanly by `xMarginBody` / `xMarginStrap`.
   */
  _measureClearanceAngle(verts, pivotY, minReach, fadeReach, bagInfo, xMarginBody, xMarginStrap, yCore, yTol, zCore, zTol, allowStrap = true) {
    const bodyPos = this.bodyGeo.attributes.position;
    const bodySi = this.bodyGeo.attributes.skinIndex;
    const bodySw = this.bodyGeo.attributes.skinWeight;
    const samples = this.bagSamples;
    const nSamples = bagInfo.nSamples;
    const s = this.scale;
    const side = this.side;

    let reqAng = 0;
    for (let ai = 0; ai < verts.length; ai++) {
      const vi = verts[ai];
      _vP.fromBufferAttribute(bodyPos, vi)
        .applyMatrix4(blendSkinMatrix(_mSkin, this.matrices, bodySi, bodySw, vi));
      const px = _vP.x, py = _vP.y, pz = _vP.z;
      if (py < bagInfo.minY - yTol || py > bagInfo.maxY + yTol) continue;

      const reach = pivotY - py;
      if (reach <= minReach) continue;
      const reachFade = smoothstep(minReach, fadeReach, reach);

      const spx = side * px;
      let maxNeedX = 0;

      for (let bi = 0; bi < nSamples; bi++) {
        const o = bi * 4;
        const isStrap = samples[o + 3] > 0.5;
        if (isStrap && !allowStrap) continue;
        const dy = Math.abs(samples[o + 1] - py);
        if (dy >= yTol) continue;
        const dz = Math.abs(samples[o + 2] - pz);
        if (dz >= zTol) continue;
        const sqx = side * samples[o];
        const margin = isStrap ? xMarginStrap : xMarginBody;

        if (spx < sqx + margin) {
          const wy = dy <= yCore ? 1 : (1 - smoothstep(yCore, yTol, dy));
          const wz = dz <= zCore ? 1 : (1 - smoothstep(zCore, zTol, dz));
          const w = wy * wz;
          const relax = (1 - w) * 0.075 * s;
          const needX = ((sqx + margin) - spx) - relax;
          if (needX > maxNeedX) maxNeedX = needX;
        }
      }

      if (maxNeedX > 0) {
        const ang = Math.atan2(maxNeedX * reachFade, Math.max(fadeReach, reach));
        if (ang > reqAng) reqAng = ang;
      }
    }
    return reqAng;
  }

  /**
   * Runs right after `contactRig.apply()` on free-swing clips (`Idle`, `Walk*`):
   *  1) Massively damps bag-side walk swing (~22% amplitude right beside the bag).
   *  2) Positions upper arm (`arm`) just outside the strap and bag's upper outer edge.
   *  3) Drops forearm (`fore`) vertically at the elbow and hugs it inward so the cuff
   *     and relaxed hand actually rest flush against the outer face of the bag!
   */
  fit(contactRig, clipName, contact = null) {
    if (!this.enabled || !contactRig) return;
    if (!(clipName === 'Idle' || clipName.startsWith('Walk'))) return;
    if (contact && contact.mode !== 'none') {
      if (contact.mode === 'stairs' || contact.mode === 'office-typing' || contact.mode === 'staff-work') return;
      if (contact.amount > 0 && contact.side === this.side) return;
    }

    const bones = this.skeleton.bones;
    const chestQ = bones[1].quaternion;
    const arm = bones[this.armBoneIdx];
    const fore = bones[this.foreBoneIdx];
    const wrist = bones[this.wristBoneIdx];
    const s = this.scale;
    const side = this.side;

    // Sample posed bag ONCE per frame
    this._updateMatrices();
    const bagInfo = this._samplePosedBag();

    // ── Stage 1: Massively Reduced Natural Swing Right Beside the Bag ──────────────────
    if (clipName.startsWith('Walk')) {
      _vSh.setFromMatrixPosition(arm.matrixWorld).applyMatrix4(_mFrame);
      _vElb.setFromMatrixPosition(fore.matrixWorld).applyMatrix4(_mFrame);
      const armDy = Math.max(0.05 * s, _vSh.y - _vElb.y);
      const curPitch = Math.atan2(_vElb.z - _vSh.z, armDy);
      const restPitch = -0.06;
      const clipMidPitch = -0.10;
      const targetPitch = restPitch + (curPitch - clipMidPitch) * 0.22;
      const dPitch = targetPitch - curPitch;
      if (Math.abs(dPitch) > 1e-4) {
        rotateArmInHips(chestQ, arm, X_AXIS, -dPitch);
      }
    }

    // ── Stage 2: Upper Arm (`arm`) Seats Elbow Directly Above Outer Bag Wall ───────────
    // Place the elbow center directly outside `bagInfo.bodyMaxX` by the forearm's inner radius
    // (~3.2 cm) so the forearm can drop STRAIGHT DOWN VERTICALLY right against the outer bag
    // without needing to flare outward at the wrist!
    this._updateMatrices();
    _vSh.setFromMatrixPosition(arm.matrixWorld).applyMatrix4(_mFrame);
    _vElb.setFromMatrixPosition(fore.matrixWorld).applyMatrix4(_mFrame);
    const armLenY = Math.max(0.10 * s, _vSh.y - _vElb.y);
    const curElbX = side * _vElb.x;
    const targetElbX = bagInfo.bodyMaxX + 0.036 * s;
    let totalArmAbd = 0;
    if (targetElbX > curElbX) {
      const initAbd = clamp(Math.atan2(targetElbX - curElbX, armLenY), 0, 0.44);
      rotateArmInHips(chestQ, arm, Z_AXIS, side * initAbd);
      totalArmAbd += initAbd;
    }

    // Fine upper-arm clearance against the strap and upper bag rim
    const yCore = 0.010 * s;
    const yTol = 0.022 * s;
    const zCore = 0.014 * s;
    const zTol = 0.056 * s;
    for (let pass = 0; pass < 3; pass++) {
      this._updateMatrices();
      _vSh.setFromMatrixPosition(arm.matrixWorld).applyMatrix4(_mFrame);
      const req = this._measureClearanceAngle(
        this.upperVerts, _vSh.y, 0.12 * s, 0.18 * s,
        bagInfo, 0.004 * s, 0.007 * s, yCore, yTol, zCore, zTol, true
      );
      if (req < 1e-4) break;
      const step = Math.min(req, 0.48 - totalArmAbd);
      if (step <= 1e-4) break;
      rotateArmInHips(chestQ, arm, Z_AXIS, side * step);
      totalArmAbd += step;
    }

    // ── Stage 3: Forearm (`fore`) Drops Straight Down & Touches Outer Bag Face ─────────
    // Rotate forearm INWARD at the elbow to dead-vertical (-1.5 deg hug) so the sleeve cuff
    // and relaxed hand sit flush right against the outer face of the bag!
    this._updateMatrices();
    _vElb.setFromMatrixPosition(fore.matrixWorld).applyMatrix4(_mFrame);
    _vWri.setFromMatrixPosition(wrist.matrixWorld).applyMatrix4(_mFrame);
    const curForeAbd = Math.atan2(side * (_vWri.x - _vElb.x), Math.max(0.05 * s, _vElb.y - _vWri.y));
    const targetInwardForeAbd = -0.05; // slightly inward so outward contact stop kisses the bag!
    const dropInward = clamp(curForeAbd - targetInwardForeAbd, 0, 0.65);
    if (dropInward > 1e-4) {
      rotateForeInHips(chestQ, arm, fore, Z_AXIS, -side * dropInward);
    }

    // Re-align relaxed wrist & fingers cleanly along the vertical forearm
    contactRig[this.sideName]?.relax(true);

    // Push forearm back out JUST enough (tiny 5 mm contact margin, ignoring upper-elbow
    // vertices within 5.5 cm of the elbow pivot so we never lever-fling the hand outward!)
    let totalForeOut = 0;
    for (let pass = 0; pass < 5; pass++) {
      this._updateMatrices();
      _vElb.setFromMatrixPosition(fore.matrixWorld).applyMatrix4(_mFrame);
      const reqFore = this._measureClearanceAngle(
        this.foreVerts, _vElb.y, 0.055 * s, 0.11 * s,
        bagInfo, 0.0055 * s, 0.007 * s, 0.011 * s, 0.024 * s, 0.016 * s, 0.048 * s, true
      );
      if (reqFore < 1e-4) break;
      const step = Math.min(reqFore, 0.30 - totalForeOut);
      if (step <= 1e-4) break;
      rotateForeInHips(chestQ, arm, fore, Z_AXIS, side * step);
      totalForeOut += step;
    }

    // If upper-forearm right near the elbow still grazes the bag top, nudge `arm` (keeping
    // `fore` vertical by counter-rotating `fore` by `-step`!) so the forearm NEVER flares out!
    for (let pass = 0; pass < 4; pass++) {
      this._updateMatrices();
      _vSh.setFromMatrixPosition(arm.matrixWorld).applyMatrix4(_mFrame);
      const reqAll = this._measureClearanceAngle(
        this.armVerts, _vSh.y, 0.12 * s, 0.18 * s,
        bagInfo, 0.0055 * s, 0.007 * s, 0.011 * s, 0.024 * s, 0.016 * s, 0.048 * s, true
      );
      if (reqAll < 1e-4) break;
      const step = Math.min(reqAll, 0.64 - totalArmAbd);
      if (step <= 1e-4) break;
      rotateArmInHips(chestQ, arm, Z_AXIS, side * step);
      rotateForeInHips(chestQ, arm, fore, Z_AXIS, -side * step);
      totalArmAbd += step;
    }
  }
}
