import * as T from 'three';

const _mFrame = new T.Matrix4();
const _mRigInv = new T.Matrix4();
const _mSkin = new T.Matrix4();
const _vP = new T.Vector3();
const _vSh = new T.Vector3();
const _vElb = new T.Vector3();
const _vWri = new T.Vector3();
const _vAxis = new T.Vector3();
const _vTmp1 = new T.Vector3();
const _vTmp2 = new T.Vector3();
const _vTmp3 = new T.Vector3();
const _qTmp = new T.Quaternion();
const _qTmp2 = new T.Quaternion();
const _qParent = new T.Quaternion();
const _eTmp = new T.Euler();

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

function setBoneWorldQuaternion(bone, worldQuat) {
  if (!bone.parent) {
    bone.quaternion.copy(worldQuat);
    return;
  }
  bone.parent.updateWorldMatrix(true, false);
  bone.parent.getWorldQuaternion(_qParent);
  bone.quaternion.copy(_qParent.invert().multiply(worldQuat));
}

function solveTwoBoneArmIk(root, a, mid, end, targetRigLocal, poleRigLocal, weight) {
  if (weight <= 1e-4) return;
  root.updateMatrixWorld(true);
  _mRigInv.copy(root.matrixWorld).invert();
  const aPos = new T.Vector3().setFromMatrixPosition(a.matrixWorld).applyMatrix4(_mRigInv);
  const delta = targetRigLocal.clone().sub(aPos);
  const u = mid.position.length();
  const v = end.position.length();
  const d = clamp(delta.length(), Math.abs(u - v) + 0.002, u + v - 0.002);
  const axis = delta.lengthSq() > 1e-10 ? delta.clone().normalize() : new T.Vector3(0, -1, 0);
  const along = (u * u - v * v + d * d) / (2 * d);

  const bend = poleRigLocal.clone().addScaledVector(axis, -poleRigLocal.dot(axis));
  if (bend.lengthSq() < 1e-10) bend.set(0, 0, -1).addScaledVector(axis, axis.z);
  bend.normalize();

  const elbow = axis.clone().multiplyScalar(along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, u * u - along * along)));
  const lower = axis.clone().multiplyScalar(d).sub(elbow);

  const rootWorldQ = new T.Quaternion();
  root.getWorldQuaternion(rootWorldQ);

  const midDir = mid.position.clone().normalize();
  const elbowDir = elbow.clone().normalize();
  const qUpperGoal = rootWorldQ.clone().multiply(new T.Quaternion().setFromUnitVectors(midDir, elbowDir));
  const qUpperCur = new T.Quaternion();
  a.getWorldQuaternion(qUpperCur);
  qUpperCur.slerp(qUpperGoal, weight);
  setBoneWorldQuaternion(a, qUpperCur);
  a.updateMatrixWorld(true);

  const endDir = end.position.clone().normalize();
  const lowerDir = lower.clone().normalize();
  const qLowerGoal = rootWorldQ.clone().multiply(new T.Quaternion().setFromUnitVectors(endDir, lowerDir));
  const qLowerCur = new T.Quaternion();
  mid.getWorldQuaternion(qLowerCur);
  qLowerCur.slerp(qLowerGoal, weight);
  setBoneWorldQuaternion(mid, qLowerCur);
  mid.updateMatrixWorld(true);
}

const X_AXIS = new T.Vector3(1, 0, 0);
const Z_AXIS = new T.Vector3(0, 0, 1);

/**
 * Natural bag pose & contact physics across locomotion AND seated poses:
 *
 *  A) Idle & Walking (`crossbody-left/right`, `shoulder-left/right`):
 *     Damp the walking swing and lead with the wrist. Share lateral
 *     clearance between shoulder and elbow, then refine against the strap.
 *
 *  B) Seated on bench (`Sit`, `Toilet`):
 *     1) Side bags (`crossbody-*`, `shoulder-*`): tilts the bag inward toward the torso at
 *        the top (~32-36 deg) while landing its bottom edge flush ON TOP OF the bench slats
 *        (`minY >= benchTopY + 2 mm`), clear of the hip/thigh/skirt, with straps anchored.
 *     2) Handheld bags (`handbag-*`, `purse-*`): smoothly places the bag beside the outer
 *        thigh/skirt resting ON TOP OF the bench slats (`minY >= benchTopY + 2 mm`) via
 *        2-bone arm IK while keeping the handle locked inside the curled-finger grip tunnel
 *        (zero thigh/leg/skirt/bench collision).
 */
export class BagArmContact {
  constructor(bodyGeo, bagGeo, bagId, skeleton, hipY) {
    this.bodyGeo = bodyGeo;
    this.bagGeo = bagGeo;
    this.bagId = bagId;
    this.skeleton = skeleton;
    this.hipY = hipY;
    this.scale = hipY / 0.972;

    const mSide = /^(crossbody|shoulder)-(left|right)$/.exec(bagId || '');
    const mHand = /^(handbag|purse)-(left|right)$/.exec(bagId || '');
    this.sideBag = Boolean(mSide);
    this.handheldBag = Boolean(mHand);
    this.enabled = this.sideBag || this.handheldBag;
    if (!this.enabled) return;

    const m = mSide || mHand;
    this.kind = m[1]; // 'crossbody' | 'shoulder' | 'handbag' | 'purse'
    this.sideName = m[2]; // 'left' | 'right'
    this.side = this.sideName === 'left' ? 1 : -1;
    this.armBoneIdx = this.side > 0 ? 11 : 15;
    this.foreBoneIdx = this.side > 0 ? 12 : 16;
    this.wristBoneIdx = this.side > 0 ? 13 : 17;
    this.carryBoneIdx = this.side > 0 ? 14 : 18;

    this.matrices = skeleton.bones.map(() => new T.Matrix4());
    this.rigMatrices = skeleton.bones.map(() => new T.Matrix4());

    // Split bag-side arm vertices + collect lower-body (non-arm) vertices for seated clearance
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
    this.seatBodyVerts = [];
    for (let i = 0; i < pos.count; i++) {
      let wArmAll = 0;
      let wUpper = 0;
      let wFore = 0;
      let wSeat = 0;
      const base = i * 4;
      for (let k = 0; k < 4; k++) {
        const b = si.array[base + k];
        const w = sw.array[base + k];
        if (b === bArm) { wArmAll += w; wUpper += w; }
        else if ((b > bArm && b <= bMax) || (b >= fMin && b <= fMax)) { wArmAll += w; wFore += w; }
        if (b === 0 || b === 1 || b === 5 || b === 6 || b === 8 || b === 9 || b === 20 || b === 21) {
          wSeat += w;
        }
      }
      if (wArmAll >= 0.45) {
        this.armVerts.push(i);
        if (wUpper >= 0.35) this.upperVerts.push(i);
        if (wFore >= 0.45) this.foreVerts.push(i);
      } else if (wSeat >= 0.55) {
        this.seatBodyVerts.push(i);
      }
    }

    // Precompute bag-side vertices + body/strap split + bind-space local bounds
    const bagPos = bagGeo.attributes.position;
    const bagIdx = bagGeo.index ? bagGeo.index.array : null;
    this.bodyVertEnd = this.sideBag
      ? (bagGeo.userData?.bagFitMeta?.strapStartVert ?? bagPos.count)
      : (bagGeo.userData?.bagFitMeta?.handleStartVert ?? bagPos.count);
    this.strapStartVert = this.bodyVertEnd;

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

    // Precompute handheld bag local bounds in Carry bone space (for exact bench/thigh placement)
    if (this.handheldBag) {
      const carryInv = skeleton.boneInverses[this.carryBoneIdx];
      let minY = Infinity, maxY = -Infinity;
      let minSX = Infinity, maxSX = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < this.bodyVertEnd; i++) {
        _vP.fromBufferAttribute(bagPos, i).applyMatrix4(carryInv);
        if (_vP.y < minY) minY = _vP.y;
        if (_vP.y > maxY) maxY = _vP.y;
        const sx = this.side * _vP.x;
        if (sx < minSX) minSX = sx;
        if (sx > maxSX) maxSX = sx;
        if (_vP.z < minZ) minZ = _vP.z;
        if (_vP.z > maxZ) maxZ = _vP.z;
      }
      this.carryBagLocalBounds = { minY, maxY, minSX, maxSX, minZ, maxZ };
    }

    // Precompute side-bag pivot (top-inner corner in Satchel bone local space) for smooth seated lean
    if (this.sideBag) {
      const satInv = skeleton.boneInverses[19];
      let maxY = -Infinity, sumX = 0, sumZ = 0, cnt = 0;
      for (let i = 0; i < this.bodyVertEnd; i++) {
        _vP.fromBufferAttribute(bagPos, i).applyMatrix4(satInv);
        if (_vP.y > maxY) maxY = _vP.y;
        sumX += _vP.x;
        sumZ += _vP.z;
        cnt++;
      }
      this.satchelPivotLocal = new T.Vector3(
        cnt ? sumX / cnt : this.side * 0.16 * this.scale,
        Number.isFinite(maxY) ? maxY : 0,
        cnt ? sumZ / cnt : -0.05 * this.scale
      );
    }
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

  // Preserve targeted hands and the stair pose.
  fit(contactRig, clipName, contact = null) {
    if (!this.sideBag || !contactRig) return;
    if (!(clipName === 'Idle' || clipName.startsWith('Walk') || /^(Wait|Queue)(_|$)/.test(clipName))) return;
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
      const restPitch = 0.155;
      const clipMidPitch = -0.10;
      const targetPitch = restPitch + (curPitch - clipMidPitch) * 0.22;
      const dPitch = targetPitch - curPitch;
      if (Math.abs(dPitch) > 1e-4) {
        rotateArmInHips(chestQ, arm, X_AXIS, -dPitch);
      }
    }

    // Share the lateral reach across both arm segments.
    this._updateMatrices();
    _vSh.setFromMatrixPosition(arm.matrixWorld).applyMatrix4(_mFrame);
    _vElb.setFromMatrixPosition(fore.matrixWorld).applyMatrix4(_mFrame);
    const shX = side * _vSh.x;
    const reach = bagInfo.bodyMaxX + 0.018 * s - shX;
    const armLen = _vSh.distanceTo(_vElb);
    const target = Math.asin(clamp(0.73 * reach / armLen, 0, 0.64));
    const current = Math.asin(clamp((side * _vElb.x - shX) / armLen, -1, 1));
    rotateArmInHips(chestQ, arm, Z_AXIS, side * (target - current));
    let totalArmAbd = 0;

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

    // Aim just outside the satchel, then refine against cuffs and straps.
    this._updateMatrices();
    _vElb.setFromMatrixPosition(fore.matrixWorld).applyMatrix4(_mFrame);
    _vWri.setFromMatrixPosition(wrist.matrixWorld).applyMatrix4(_mFrame);
    // Let the hand lead the elbow slightly, clearing the front rim
    // without lifting the whole upper arm sideways.
    const pitch = Math.atan2(_vWri.z - _vElb.z, _vElb.y - _vWri.y);
    rotateForeInHips(chestQ, arm, fore, X_AXIS, (pitch - 0.41) * 0.78);
    this._updateMatrices();
    _vWri.setFromMatrixPosition(wrist.matrixWorld).applyMatrix4(_mFrame);
    const dy = Math.max(0.05 * s, _vElb.y - _vWri.y);
    const currentFore = Math.atan2(side * (_vWri.x - _vElb.x), dy);
    const aim = Math.atan2(shX + reach - side * _vElb.x, dy);
    rotateForeInHips(chestQ, arm, fore, Z_AXIS, side * (aim - currentFore));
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
      const step = Math.min(reqFore, 0.045 - totalForeOut);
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

  _updateRigMatrices(root) {
    root.updateMatrixWorld(true);
    _mRigInv.copy(root.matrixWorld).invert();
    const { bones, boneInverses } = this.skeleton;
    for (let i = 0; i < bones.length; i++) {
      this.rigMatrices[i].multiplyMatrices(_mRigInv, bones[i].matrixWorld).multiply(boneInverses[i]);
    }
  }

  _sampleBagBodyRigLocal(root) {
    this._updateRigMatrices(root);
    const bagPos = this.bagGeo.attributes.position;
    const bagSi = this.bagGeo.attributes.skinIndex;
    const bagSw = this.bagGeo.attributes.skinWeight;
    const pv = this.posedBagVerts;
    const side = this.side;
    let minY = Infinity, maxY = -Infinity;
    let minSX = Infinity, maxSX = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.bodyVertEnd; i++) {
      _vP.fromBufferAttribute(bagPos, i)
        .applyMatrix4(blendSkinMatrix(_mSkin, this.rigMatrices, bagSi, bagSw, i));
      pv[i * 3] = _vP.x;
      pv[i * 3 + 1] = _vP.y;
      pv[i * 3 + 2] = _vP.z;
      if (_vP.y < minY) minY = _vP.y;
      if (_vP.y > maxY) maxY = _vP.y;
      const sx = side * _vP.x;
      if (sx < minSX) minSX = sx;
      if (sx > maxSX) maxSX = sx;
      if (_vP.z < minZ) minZ = _vP.z;
      if (_vP.z > maxZ) maxZ = _vP.z;
    }
    return { minY, maxY, minSX, maxSX, minZ, maxZ };
  }

  /**
   * Computes exact lateral intrusion (in +side*X) of posed bag body vertices against the
   * posed + morphed seated body/legs/skirt (`seatBodyVerts`) in rig-local space.
   */
  _measureSeatedBodyPushX(bodyMesh, bagBounds, margin, includeArm = false) {
    const bodyPos = this.bodyGeo.attributes.position;
    const bodySi = this.bodyGeo.attributes.skinIndex;
    const bodySw = this.bodyGeo.attributes.skinWeight;
    const morphPos = this.bodyGeo.morphAttributes?.position;
    const morphInf = bodyMesh?.morphTargetInfluences;
    const pv = this.posedBagVerts;
    const side = this.side;
    const s = this.scale;
    const yTol = 0.022 * s;
    const zTol = 0.026 * s;
    const yLo = bagBounds.minY - yTol;
    const yHi = bagBounds.maxY + yTol;
    const zLo = bagBounds.minZ - zTol;
    const zHi = bagBounds.maxZ + zTol;

    // Collect relevant seated body vertices once (on the bag side & overlapping Y/Z range)
    const bodyPts = [];
    const appendVerts = (list) => {
      for (let k = 0; k < list.length; k++) {
        const vi = list[k];
        _vP.fromBufferAttribute(bodyPos, vi);
        if (morphPos && morphInf) {
          for (let m = 0; m < morphPos.length; m++) {
            const mw = morphInf[m];
            if (mw > 1e-4) {
              _vP.x += morphPos[m].getX(vi) * mw;
              _vP.y += morphPos[m].getY(vi) * mw;
              _vP.z += morphPos[m].getZ(vi) * mw;
            }
          }
        }
        _vP.applyMatrix4(blendSkinMatrix(_mSkin, this.rigMatrices, bodySi, bodySw, vi));
        if (_vP.y < yLo || _vP.y > yHi || _vP.z < zLo || _vP.z > zHi) continue;
        if (side * _vP.x < 0.02 * s) continue;
        bodyPts.push(_vP.x, _vP.y, _vP.z);
      }
    };
    appendVerts(this.seatBodyVerts);
    if (includeArm) appendVerts(this.armVerts);

    let maxPush = 0;
    for (let i = 0; i < this.bodyVertEnd; i++) {
      const bx = pv[i * 3], by = pv[i * 3 + 1], bz = pv[i * 3 + 2];
      const sbx = side * bx;
      for (let j = 0; j < bodyPts.length; j += 3) {
        if (Math.abs(bodyPts[j + 1] - by) > yTol) continue;
        if (Math.abs(bodyPts[j + 2] - bz) > zTol) continue;
        const need = (side * bodyPts[j] + margin) - sbx;
        if (need > maxPush) maxPush = need;
      }
    }
    return maxPush;
  }

  /**
   * Measures the outer lateral extent (`max side*x`) of the seated hips/thighs/skirt
   * in the bench-to-waist corridor for clean handheld bag placement beside the thigh.
   */
  _measureSeatedOuterThighX(bodyMesh, benchTopY, hipsY) {
    const bodyPos = this.bodyGeo.attributes.position;
    const bodySi = this.bodyGeo.attributes.skinIndex;
    const bodySw = this.bodyGeo.attributes.skinWeight;
    const morphPos = this.bodyGeo.morphAttributes?.position;
    const morphInf = bodyMesh?.morphTargetInfluences;
    const side = this.side;
    const s = this.scale;
    let maxSX = 0.12 * s;
    for (let k = 0; k < this.seatBodyVerts.length; k++) {
      const vi = this.seatBodyVerts[k];
      _vP.fromBufferAttribute(bodyPos, vi);
      if (morphPos && morphInf) {
        for (let m = 0; m < morphPos.length; m++) {
          const mw = morphInf[m];
          if (mw > 1e-4) {
            _vP.x += morphPos[m].getX(vi) * mw;
            _vP.y += morphPos[m].getY(vi) * mw;
            _vP.z += morphPos[m].getZ(vi) * mw;
          }
        }
      }
      _vP.applyMatrix4(blendSkinMatrix(_mSkin, this.rigMatrices, bodySi, bodySw, vi));
      if (_vP.y < benchTopY - 0.04 || _vP.y > hipsY + 0.12 * s) continue;
      if (_vP.z < -0.32 * s || _vP.z > 0.28 * s) continue;
      const sx = side * _vP.x;
      if (sx > maxSX) maxSX = sx;
    }
    return maxSX;
  }

  /**
   * Seated bag physics (runs right AFTER seated skirt drape & contactRig):
   *  - Side bags (`crossbody-*`, `shoulder-*`): bottom rests cleanly ON TOP OF the bench
   *    surface (`minY = benchTopY + 2 mm`) while leaning inward toward the torso (~32-36 deg),
   *    pushed cleanly outside hips/thighs/skirt with straps attached to the brass D-rings.
   *  - Handheld bags (`handbag-*`, `purse-*`): smoothly guided beside the outer thigh/skirt
   *    resting ON TOP OF the bench surface (`minY = benchTopY + 2 mm`) via 2-bone arm IK,
   *    keeping the handle locked inside the curled-finger grip tunnel with zero leg/bench clash.
   */
  fitSeated(root, contactRig, clipName, bodyMesh, contact = null) {
    if (!this.enabled || !root) return;
    if (!/^(Sit|Toilet)/.test(clipName || '')) return;
    if (contact && (contact.mode === 'office-typing' || contact.mode === 'staff-work')) return;

    const bones = this.skeleton.bones;
    // Compute smooth seated progression [0..1] from posed thighs (tracks sit-down & stand-up!)
    _vTmp1.copy(bones[6].position).applyQuaternion(bones[5].quaternion);
    _vTmp2.copy(bones[9].position).applyQuaternion(bones[8].quaternion);
    _vTmp1.add(_vTmp2);
    const thighPitch = clamp(Math.atan2(_vTmp1.z, -_vTmp1.y) * 2 / Math.PI, 0, 1);
    const seatBlend = smoothstep(0.28, 0.92, thighPitch);
    if (seatBlend <= 1e-4) return;

    const isToilet = /^Toilet/.test(clipName);
    const benchTopY = Number.isFinite(contact?.seatHeight)
      ? contact.seatHeight
      : (isToilet ? 0.411 : 0.490);
    const s = this.scale;
    const side = this.side;

    // ── A) Side Bags (`crossbody-*`, `shoulder-*`): Lean Inward on Bench Surface ─────────
    if (this.sideBag) {
      const sat = bones[19];
      const hips = bones[0];
      const satRestPos = sat.position.clone();
      const satRestQuat = sat.quaternion.clone();

      // Rotate Satchel around rig +Z by +side*leanAngle so bottom swings outward onto the bench
      // and top leans inward toward the torso, pivoting around the upper bag near the D-rings.
      const leanAngle = (this.kind === 'shoulder' ? 0.72 : 0.56) * seatBlend;
      const hipsWorldQ = new T.Quaternion();
      const rootWorldQ = new T.Quaternion();
      root.updateMatrixWorld(true);
      hips.getWorldQuaternion(hipsWorldQ);
      root.getWorldQuaternion(rootWorldQ);
      const hipsInRigQ = rootWorldQ.clone().invert().multiply(hipsWorldQ);
      const invHipsInRigQ = hipsInRigQ.clone().invert();

      const axisInHips = Z_AXIS.clone().applyQuaternion(invHipsInRigQ);
      const qLeanHips = new T.Quaternion().setFromAxisAngle(axisInHips, side * leanAngle);
      sat.quaternion.copy(qLeanHips).multiply(satRestQuat);

      // Compensate position so rotation pivots smoothly around the upper bag lugs
      const pivOffset = this.satchelPivotLocal.clone();
      const pivRot = pivOffset.clone().applyQuaternion(qLeanHips);
      sat.position.copy(satRestPos).add(pivOffset).sub(pivRot);

      // Measure posed tilted bag in rig-local space and land bottom flush on bench surface!
      let bounds = this._sampleBagBodyRigLocal(root);
      const targetMinY = benchTopY + 0.002;
      const liftY = Math.max(0, targetMinY - bounds.minY) * seatBlend;
      // Keep rear edge on top of the seat surface (bench Z in [-0.375, +0.115], toilet Z in [-0.485, -0.055])
      const rearLimit = Number.isFinite(contact?.seatBack)
        ? contact.seatBack + 0.023
        : (isToilet ? -0.462 : -0.352);
      const shiftZ = Math.min(0.06 * s, Math.max(0, rearLimit - bounds.minZ)) * seatBlend;
      if (liftY > 1e-4 || shiftZ > 1e-4) {
        const deltaHips = _vTmp3.set(0, liftY, shiftZ).applyQuaternion(invHipsInRigQ);
        sat.position.add(deltaHips);
        bounds = this._sampleBagBodyRigLocal(root);
      }

      // Push outward along +side*X just enough so tilted upper bag leans cleanly against hip/thigh/skirt/arm
      const pushX = clamp(this._measureSeatedBodyPushX(bodyMesh, bounds, 0.006 * s, true), 0, 0.14 * s) * seatBlend;
      if (pushX > 1e-4) {
        const deltaX = _vTmp3.set(side * pushX, 0, 0).applyQuaternion(invHipsInRigQ);
        sat.position.add(deltaX);
        bounds = this._sampleBagBodyRigLocal(root);
      }

      // Final exact bench floor clamp after lateral shift
      if (bounds.minY < targetMinY - 0.0005) {
        const extraY = (targetMinY - bounds.minY) * seatBlend;
        sat.position.add(_vTmp3.set(0, extraY, 0).applyQuaternion(invHipsInRigQ));
      }
      sat.updateMatrixWorld(true);
      return;
    }

    // ── B) Handheld Bags (`handbag-*`, `purse-*`): Rest Beside Thigh on Bench Surface ───
    if (this.handheldBag && contactRig) {
      const arm = bones[this.armBoneIdx];
      const fore = bones[this.foreBoneIdx];
      const wrist = bones[this.wristBoneIdx];
      const carry = bones[this.carryBoneIdx];

      this._updateRigMatrices(root);
      const hipsPos = new T.Vector3().setFromMatrixPosition(bones[0].matrixWorld).applyMatrix4(_mRigInv);
      const outerThighX = this._measureSeatedOuterThighX(bodyMesh, benchTopY, hipsPos.y);

      // Gentle resting lean (~3 deg) inward at top so bag sits solidly upright beside the thigh
      const rootWorldQ = new T.Quaternion();
      root.getWorldQuaternion(rootWorldQ);
      const leanZ = side * 0.045;
      const yawY = -side * 0.08;
      _eTmp.set(0, yawY, leanZ, 'YXZ');
      const qTargetRig = new T.Quaternion().setFromEuler(_eTmp);
      const qTargetWorld = rootWorldQ.clone().multiply(qTargetRig);

      // Rotate precomputed carry-local bag bounds by qTargetRig to get exact target carry coords
      const lb = this.carryBagLocalBounds;
      let rotMinY = Infinity, rotMinSX = Infinity;
      for (const cx of [side * lb.minSX, side * lb.maxSX]) {
        for (const cy of [lb.minY, lb.maxY]) {
          for (const cz of [lb.minZ, lb.maxZ]) {
            _vTmp1.set(cx, cy, cz).applyQuaternion(qTargetRig);
            if (_vTmp1.y < rotMinY) rotMinY = _vTmp1.y;
            const sx = side * _vTmp1.x;
            if (sx < rotMinSX) rotMinSX = sx;
          }
        }
      }

      const targetMinY = benchTopY + 0.002;
      const targetCarryY = targetMinY - rotMinY;
      // Seat cleanly outside the thigh/skirt and comfortably on top of the seat surface
      const desiredCarryAbsX = clamp(outerThighX + 0.014 * s - rotMinSX, 0.15 * s, 0.32);
      const targetCarryZ = clamp(hipsPos.z + 0.205 * s, isToilet ? -0.24 : -0.14, 0.04);

      // Pitch the hand around the grip while the bag hangs upright.
      const handQ = qTargetRig.clone().multiply(new T.Quaternion().setFromAxisAngle(X_AXIS, -1.45));
      const handWorld = rootWorldQ.clone().multiply(handQ);
      const counterRotation = handWorld.clone().invert().multiply(qTargetWorld);
      const grip = new T.Vector3(-side * 0.0185, 0.0075, 0).multiplyScalar(carry.position.length() / 0.0785);
      const carryOffsetRig = carry.position.clone().add(grip).applyQuaternion(handQ)
        .sub(grip.clone().applyQuaternion(qTargetRig));
      const targetWrist = new T.Vector3(
        side * desiredCarryAbsX - carryOffsetRig.x,
        targetCarryY - carryOffsetRig.y,
        targetCarryZ - carryOffsetRig.z
      );
      const pole = new T.Vector3(side * 0.05, -0.85, -0.6).normalize();

      // Solve 2-bone arm IK + align wrist & curled fingers (keeping carry locked to wrist!)
      const carryBind = carry.position.clone();
      const applyHandPose = (wTarget) => {
        solveTwoBoneArmIk(root, arm, fore, wrist, wTarget, pole, seatBlend);
        const curWristQ = new T.Quaternion();
        wrist.getWorldQuaternion(curWristQ);
        curWristQ.slerp(handWorld, seatBlend);
        setBoneWorldQuaternion(wrist, curWristQ);
        carry.quaternion.identity().slerp(counterRotation, seatBlend);
        carry.position.copy(carryBind).add(grip).sub(grip.clone().applyQuaternion(carry.quaternion));
        contactRig[this.sideName]?.grip();
        wrist.updateWorldMatrix(false, true);
      };

      applyHandPose(targetWrist);

      // Iterative exact bench & thigh/skirt clearance polish (up to 3 passes)
      for (let pass = 0; pass < 3; pass++) {
        const bounds = this._sampleBagBodyRigLocal(root);
        let dx = 0, dy = 0;
        if (bounds.minY < targetMinY - 0.0005) {
          dy = (targetMinY - bounds.minY) * seatBlend;
        }
        const pushX = clamp(this._measureSeatedBodyPushX(bodyMesh, bounds, 0.006 * s), 0, 0.10 * s) * seatBlend;
        if (pushX > 0.0008) dx = side * pushX;
        if (Math.abs(dx) < 0.0008 && Math.abs(dy) < 0.0008) break;
        targetWrist.x += dx;
        targetWrist.y += dy;
        applyHandPose(targetWrist);
      }
      root.updateMatrixWorld(true);
    }
  }

  /**
   * Hand-washing bag placement: transport handheld bags (`handbag-*`, `purse-*`) upright
   * onto the flat black-marble vanity wing beside the oval sink basin (`DECK_TOP = 0.820 m`)
   * so both hands stay completely free under the faucet.
   */
  fitWash(root, clipName, deckTopY = 0.820) {
    if (!this.handheldBag || !root || !/^Wash/.test(clipName || '')) return;
    const carry = this.skeleton.bones[this.carryBoneIdx];
    const wrist = this.skeleton.bones[this.wristBoneIdx];
    if (!carry || !wrist || !this.carryBagLocalBounds) return;

    root.updateMatrixWorld(true);
    const rootWorldQ = new T.Quaternion();
    root.getWorldQuaternion(rootWorldQ);

    const yaw = -this.side * 0.14;
    _eTmp.set(0, yaw, 0, 'YXZ');
    const qTargetRig = new T.Quaternion().setFromEuler(_eTmp);
    const qTargetWorld = rootWorldQ.clone().multiply(qTargetRig);

    const targetCarryRig = new T.Vector3(
      this.side * 0.385,
      deckTopY + 0.001 - this.carryBagLocalBounds.minY,
      0.43,
    );
    const targetCarryWorld = root.localToWorld(targetCarryRig);

    setBoneWorldQuaternion(carry, qTargetWorld);
    carry.position.copy(wrist.worldToLocal(targetCarryWorld));
    carry.updateMatrixWorld(true);
  }
}
