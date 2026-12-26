import * as T from 'three';
import { STAFF_WORK } from '../animation/staff-work.js';

// Faithful Three.js (right-handed Y-up) port of Unity's
// unity/Assets/StationDesigner/Runtime/App/Views/AnimeContactRig.cs and AnimeContact.cs.
//
// Applies live articulated hand/finger posing (28 finger bones: indices 22..49),
// natural wrist orientation, 2-bone arm IK contact (vending keypad, TVM touchscreen,
// lift buttons, QR/card gate readers, escalator handrail, office keyboard typing),
// and arm-only reader reaches on top of the 22-bone baked clips.

const DEG2RAD = Math.PI / 180;
const CLIP_BONE_COUNT = 22;

const _v0 = new T.Vector3();
const _v1 = new T.Vector3();
const _v2 = new T.Vector3();
const _v3 = new T.Vector3();
const _v4 = new T.Vector3();
const _v5 = new T.Vector3();
const _q0 = new T.Quaternion();
const _q1 = new T.Quaternion();
const _q2 = new T.Quaternion();
const _m0 = new T.Matrix4();
const _m1 = new T.Matrix4();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function repeat(t, len) {
  return ((t % len) + len) % len;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function ease(a, b, x) {
  return smoothstep(0, 1, (x - a) / (b - a));
}

// Look first, then let the shoulders follow. The same timing is used when
// scrubbing backwards, with no dependence on the previous rendered frame.
function glance(time, start, end) {
  return ease(start, start + 0.55, time) * ease(end, end - 0.7, time);
}

function waitingPose(action, time) {
  const t = repeat(time, 12);
  const queue = action === 'Queue';
  const scan = at => queue
    ? -0.23 * glance(at, 1.4, 3.7) + 0.14 * glance(at, 6.1, 8.7)
    : 0.36 * glance(at, 1.1, 3.9) - 0.28 * glance(at, 6.3, 9.8);
  const turn = scan(t - 0.16) * 0.22;
  const pitch = queue ? -0.11 * glance(t, 1.25, 3.8) : 0.13 * glance(t, 4.3, 6.1);
  return {
    mode: 'none', amount: 0, turn, lean: 0.012 * Math.sin(t * Math.PI / 2),
    gazeYaw: scan(t) - turn, gazePitch: pitch,
  };
}

// A single five-tap sequence. Move sideways only while the fingertip is
// clear of the panel, then approach along its normal and hold the press.
function panelSequence(time) {
  const beat = clamp((time - 1.1) / 1.55, 0, 5);
  const index = Math.min(Math.floor(beat), 4);
  const phase = (beat - index) * 1.55;
  return {
    index, previous: Math.max(0, index - 1),
    slide: ease(0, 0.36, phase),
    press: ease(0.36, 0.56, phase) * ease(0.94, 0.69, phase),
  };
}

function buttonContact(rig, time, side, target, direction, lift = false) {
  // Use the same planted Idle base as the gate reader. A baked machine
  // reach underneath live IK can raise the opposite hand or re-extend it.
  const amount = lift
    ? ease(0.26, 1.08, time) * ease(3.1, 2.28, time)
    : ease(0.28, 1.26, time) * ease(9.24, 8.3, time);
  const look = glance(time, 0, lift ? 3.05 : 9.3);
  const indicator = lift ? glance(time, 3.2, 7.9) : 0;
  const eyeY = rig.root.position.y + rig.bodyDef.baseHeightMetres - 0.14;
  const dx = target.x - rig.root.position.x, dz = target.z - rig.root.position.z;
  const pitch = Math.atan2(eyeY - target.y, Math.hypot(dx, dz));
  const turn = side * (lift ? 0.28 : -0.075) * amount;
  return {
    mode: 'button', side, target, direction, amount, walkWeight: 0,
    turn, lean: (lift ? 0.015 : 0.045) * amount + 0.01 * look * Math.sin(1.7 * time),
    gazeYaw: Math.atan2(dx, dz) * (lift ? 0.7 : 0.48) * look - turn,
    gazePitch: (0.42 * pitch - 0.065) * look - 0.21 * indicator,
  };
}

/**
 * Right-handed equivalent of Unity's Quaternion.LookRotation(forward, up):
 * aligns local +Z to forward and local +Y as close as possible to up.
 */
function lookRotation(forward, up, out = new T.Quaternion()) {
  const z = _v0.copy(forward);
  if (z.lengthSq() < 1e-10) z.set(0, 0, 1);
  else z.normalize();

  const x = _v1.crossVectors(up, z);
  if (x.lengthSq() < 1e-10) {
    // Fallback up vector if forward is parallel to up
    x.set(1, 0, 0).cross(z);
    if (x.lengthSq() < 1e-10) x.set(0, 0, 1).cross(z);
  }
  x.normalize();
  const y = _v2.crossVectors(z, x).normalize();

  _m0.makeBasis(x, y, z);
  return out.setFromRotationMatrix(_m0);
}

function setWorldQuaternion(bone, worldQuat) {
  if (!bone.parent) {
    bone.quaternion.copy(worldQuat);
    return;
  }
  bone.parent.updateWorldMatrix(true, false);
  bone.parent.getWorldQuaternion(_q0);
  bone.quaternion.copy(_q0.invert().multiply(worldQuat));
}

function getWorldQuaternion(bone, out = new T.Quaternion()) {
  bone.updateWorldMatrix(true, false);
  return bone.getWorldQuaternion(out);
}

function getRigLocalPosition(root, bone, out = new T.Vector3()) {
  bone.updateWorldMatrix(true, false);
  root.updateWorldMatrix(true, false);
  bone.getWorldPosition(out);
  return root.worldToLocal(out);
}

function limbDirections(delta, poleLocal, u, v) {
  const d = clamp(delta.length(), Math.abs(u - v) + 0.001, u + v - 0.001);
  const axis = delta.lengthSq() > 1e-10 ? delta.clone().normalize() : new T.Vector3(0, -1, 0);
  const along = (u * u - v * v + d * d) / (2 * d);

  const bend = poleLocal.clone().addScaledVector(axis, -poleLocal.dot(axis));
  if (bend.lengthSq() < 1e-10) bend.set(0, 0, -1).addScaledVector(axis, axis.z);
  bend.normalize();

  const elbow = axis.clone().multiplyScalar(along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, u * u - along * along)));
  const lower = axis.clone().multiplyScalar(d).sub(elbow);
  return { elbow, lower };
}

function solveTwoBoneIk(root, a, mid, end, targetLocal, poleLocal, weight) {
  if (weight <= 1e-4) return;
  const aPos = getRigLocalPosition(root, a, new T.Vector3());
  const { elbow, lower } = limbDirections(targetLocal.clone().sub(aPos), poleLocal,
    mid.position.length(), end.position.length());
  const rootWorldQ = getWorldQuaternion(root, new T.Quaternion());

  // Rotate upper bone (a) so mid.position aligns with elbow in rig space
  const midDir = mid.position.clone().normalize();
  const elbowDir = elbow.clone().normalize();
  const qUpperGoal = rootWorldQ.clone().multiply(new T.Quaternion().setFromUnitVectors(midDir, elbowDir));
  const qUpperCur = getWorldQuaternion(a, new T.Quaternion());
  qUpperCur.slerp(qUpperGoal, weight);
  setWorldQuaternion(a, qUpperCur);
  a.updateWorldMatrix(false, true);

  // Rotate mid bone so end.position aligns with lower in rig space
  const endDir = end.position.clone().normalize();
  const lowerDir = lower.clone().normalize();
  const qLowerGoal = rootWorldQ.clone().multiply(new T.Quaternion().setFromUnitVectors(endDir, lowerDir));
  const qLowerCur = getWorldQuaternion(mid, new T.Quaternion());
  qLowerCur.slerp(qLowerGoal, weight);
  setWorldQuaternion(mid, qLowerCur);
  mid.updateWorldMatrix(false, true);
}

class ArticulatedHand {
  /**
   * @param {AnimeContactRig} rig
   * @param {number} threeSide  +1 for Left hand (+X in Three.js RH), -1 for Right hand (-X in Three.js RH)
   * @param {number} armIndex   11 (LeftArm) or 15 (RightArm)
   * @param {number} firstFinger 22 (LeftThumb) or 36 (RightThumb)
   */
  constructor(rig, threeSide, armIndex, firstFinger) {
    this.rig = rig;
    this.side = threeSide; // +1 = Left (+X), -1 = Right (-X)
    this.start = firstFinger;
    this.b = rig.bones;
    this.arm = this.b[armIndex];
    this.fore = this.b[armIndex + 1];
    this.wrist = this.b[armIndex + 2];
    this.carry = this.b[armIndex + 3];
    this.carryRest = this.carry.position.clone();

    // Index -> Little vector in Wrist local space
    const across = this.b[this.start + 11].position.clone()
      .sub(this.b[this.start + 2].position)
      .normalize();
    // Right-handed curl axis: +across for Left (+1), -across for Right (-1)
    this.axis = across.clone().multiplyScalar(this.side);
    const along = this.b[this.start + 3].position.clone().normalize();
    this.palmIn = new T.Vector3().crossVectors(this.axis, along).normalize();
    this.frame = lookRotation(along, across, new T.Quaternion()).invert();
    this.tip = this.b[this.start + 4].position.clone().multiplyScalar(0.24 / 0.30);
    this.relaxed = false;
  }

  orient(forward, across) {
    return lookRotation(forward, across, new T.Quaternion()).multiply(this.frame);
  }

  flex(offset, degrees) {
    this.b[this.start + offset].quaternion.setFromAxisAngle(this.axis, degrees * DEG2RAD);
  }

  grip() {
    // Oppose the thumb cleanly across the front of the handle onto the curled index finger
    // instead of flexing it outward into empty air around the 4-finger curl axis.
    const qOpp0 = new T.Quaternion().setFromAxisAngle(this.palmIn, -this.side * 14 * DEG2RAD);
    const qFlx0 = new T.Quaternion().setFromAxisAngle(this.axis, 8 * DEG2RAD);
    this.b[this.start].quaternion.copy(qOpp0).multiply(qFlx0);
    const qOpp1 = new T.Quaternion().setFromAxisAngle(this.palmIn, -this.side * 22 * DEG2RAD);
    const qFlx1 = new T.Quaternion().setFromAxisAngle(this.axis, 6 * DEG2RAD);
    this.b[this.start + 1].quaternion.copy(qOpp1).multiply(qFlx1);
    for (let j = 0; j < 4; j++) {
      const i = 2 + 3 * j;
      this.flex(i, 50 + 3 * j);
      this.flex(i + 1, 74 + 2 * j);
      this.flex(i + 2, 42 + 2 * j);
    }
  }

  washCup() {
    // Gently cupped open fingers for washing under the faucet (matching Unity AnimeContactRig.WashCup).
    const qOpp0 = new T.Quaternion().setFromAxisAngle(this.palmIn, -this.side * 10 * DEG2RAD);
    const qFlx0 = new T.Quaternion().setFromAxisAngle(this.axis, 12 * DEG2RAD);
    this.b[this.start].quaternion.copy(qOpp0).multiply(qFlx0);
    const qOpp1 = new T.Quaternion().setFromAxisAngle(this.palmIn, -this.side * 12 * DEG2RAD);
    const qFlx1 = new T.Quaternion().setFromAxisAngle(this.axis, 10 * DEG2RAD);
    this.b[this.start + 1].quaternion.copy(qOpp1).multiply(qFlx1);
    for (let j = 0; j < 4; j++) {
      const i = 2 + 3 * j;
      this.flex(i, 16 + 2 * j);
      this.flex(i + 1, 26 + 3 * j);
      this.flex(i + 2, 14 + 2 * j);
    }
    this.relaxed = false;
  }

  paymentGrip(phone) {
    const basis = this.orient(new T.Vector3(0, 0, 1), new T.Vector3(this.side, 0, 0)).invert();
    this.flex(0, 23);
    this.flex(1, 12);
    const up = new T.Vector3(0, 1, 0).applyQuaternion(basis);
    this.b[this.start + 1].quaternion.premultiply(new T.Quaternion().setFromAxisAngle(up, this.side * 43 * DEG2RAD));
    for (let j = 0; j < 4; j++) {
      const i = 2 + 3 * j;
      const support = j < (phone ? 3 : 2);
      this.flex(i, support ? 5 : 50);
      this.flex(i + 1, support ? 5 : 72);
      this.flex(i + 2, support ? 1 : 32);
    }
    const scale = this.b[this.start + 3].position.length() / 0.032;
    const centre = new T.Vector3(-this.side * (phone ? 0.012 : 0.021), -0.014, 0.065)
      .multiplyScalar(scale).applyQuaternion(basis);
    centre.add(new T.Vector3(0, phone ? -0.005 : -0.001, phone ? 0.0735 : 0.043).applyQuaternion(basis));
    return { basis, centre };
  }

  relax(swing) {
    this.carry.position.copy(this.carryRest);
    // Always set relaxed curl because loader.sampleClip resets finger bones to identity each frame
    this.flex(0, 11);
    this.flex(1, 8);
    for (let j = 0; j < 4; j++) {
      const i = 2 + 3 * j;
      this.flex(i, 5 + 2 * j);
      this.flex(i + 1, 13 + 4 * j);
      this.flex(i + 2, 5 + 2 * j);
    }
    this.relaxed = true;

    if (!swing) return;
    const wristPos = getRigLocalPosition(this.rig.root, this.wrist, new T.Vector3());
    const forePos = getRigLocalPosition(this.rig.root, this.fore, new T.Vector3());
    const dir = wristPos.sub(forePos).normalize().lerp(new T.Vector3(0, -1, 0), 0.22).normalize();
    const keepCarry = getWorldQuaternion(this.carry, new T.Quaternion());
    const rootWorldQ = getWorldQuaternion(this.rig.root, new T.Quaternion());
    const wristGoal = rootWorldQ.multiply(this.orient(dir, new T.Vector3(this.side * 0.4, 0, -1)));
    setWorldQuaternion(this.wrist, wristGoal);
    this.wrist.updateWorldMatrix(false, true);
    setWorldQuaternion(this.carry, keepCarry);
  }

  padInWristSpace(digit) {
    // Compute the fingertip pad position in Wrist local space after current finger flexes
    this.wrist.updateWorldMatrix(true, true);
    const endBone = this.b[this.start + 4 + digit * 3];
    const localTip = digit === 0 ? this.tip : endBone.position.clone().multiplyScalar(0.8);
    const worldTip = endBone.localToWorld(localTip.clone());
    return this.wrist.worldToLocal(worldTip);
  }

  // Interpolate from the sampled local rotations. A straight line between
  // wrist positions can cross a fully extended elbow and flip its bend plane.
  // Positive lead bends the elbow first, negative lead delays extension.
  blendReach(goal, pole, amount, elbowLead, shoulderDelay = 0) {
    const upper = this.arm.quaternion.clone();
    const lower = this.fore.quaternion.clone();
    solveTwoBoneIk(this.rig.root, this.arm, this.fore, this.wrist, goal, pole, 1);
    this.arm.quaternion.slerp(upper, (1 - amount) * (1 + shoulderDelay * amount));
    this.fore.quaternion.slerp(lower, (1 - amount) * (1 - elbowLead * amount));
  }

  reach(targetLocal, dirLocal, amount, kind, time = 0) {
    if (amount <= 1e-4) return;
    const isType = kind === 'type';
    const isRail = kind === 'rail';
    const isPress = kind === 'button';
    this.relaxed = false;

    if (isRail) {
      // Light natural grip cupping the rounded 102 mm rubber belt (1:1 port of Unity AnimeContactRig.cs).
      this.flex(0, lerp(11, 20, amount));
      this.flex(1, lerp(8, 22, amount));
      for (let j = 0; j < 4; j++) {
        const i = 2 + 3 * j;
        const c = 11 + 1.8 * j;
        this.flex(i, lerp(5 + 2 * j, c, amount));
        this.flex(i + 1, lerp(13 + 4 * j, c * 1.50, amount));
        this.flex(i + 2, lerp(5 + 2 * j, c * 0.85, amount));
      }

      const sh = getRigLocalPosition(this.rig.root, this.arm, new T.Vector3());
      const armLen = this.fore.position.length() + this.wrist.position.length();
      const handScale = this.b[this.start + 2].position.length() / 0.074;
      const isChild = armLen < 0.42;

      const railDir = dirLocal.clone().normalize();
      const railNorm = new T.Vector3(0, 1, 0).addScaledVector(railDir, -railDir.y);
      if (railNorm.lengthSq() < 1e-6) railNorm.set(0, 1, 0);
      railNorm.normalize();

      // Slide from shoulder Z forward along the handrail line to a relaxed natural reach.
      const tToSh = Math.abs(railDir.z) > 0.1 ? (sh.z - targetLocal.z) / railDir.z : 0;
      const p0 = targetLocal.clone().addScaledVector(railDir, tToSh);
      p0.x -= this.side * 0.008;

      const upFrac = clamp01((railDir.y + 0.5) / 1.0);
      const targetReach = lerp(isChild ? 0.96 : 0.94, 0.82, upFrac) * armLen;
      const wOff = p0.clone().sub(sh);
      wOff.x -= this.side * 0.020 * handScale;
      wOff.addScaledVector(railNorm, 0.018 * handScale);
      const bCoef = 2 * wOff.dot(railDir);
      const cCoef = wOff.lengthSq() - targetReach * targetReach;
      const disc = bCoef * bCoef - 4 * cCoef;
      let s = disc >= 0 ? (-bCoef + Math.sqrt(disc)) * 0.5 : -bCoef * 0.5;
      s = clamp(s, lerp(0.14, isChild ? -0.04 : 0.14, upFrac), lerp(0.40, 0.37, upFrac));
      const palmAlong = 0.050 * handScale;
      const palmTarget = p0.clone().addScaledVector(railDir, s + palmAlong * 0.75);

      // Angle the hand naturally across the top of the belt (wider on descent, straighter uphill).
      const approach = palmTarget.clone().sub(sh);
      approach.addScaledVector(railNorm, -approach.dot(railNorm));
      if (approach.lengthSq() > 1e-6) approach.normalize();
      else approach.copy(railDir);
      const outComp = clamp(approach.x * this.side, lerp(0.28, 0.16, upFrac), lerp(0.46, 0.34, upFrac));
      const fwdComp = Math.sqrt(Math.max(0.01, 1 - outComp * outComp));
      const handFwd = railDir.clone().multiplyScalar(fwdComp).addScaledVector(new T.Vector3(this.side, 0, 0), outComp);
      handFwd.addScaledVector(railNorm, -handFwd.dot(railNorm)).normalize();
      const palmUp = railNorm.clone().addScaledVector(new T.Vector3(this.side, 0, 0), 0.08).normalize();
      const handAcross = new T.Vector3().crossVectors(palmUp, handFwd).normalize().multiplyScalar(this.side);
      const railRot = this.orient(handFwd, handAcross);

      // Seat the palm directly atop the belt crown so curved fingertips cup the outer shoulder.
      const railPad = handFwd.clone().multiplyScalar(palmAlong).addScaledVector(railNorm, -0.018 * handScale);
      const railGoal = palmTarget.clone().sub(railPad);

      // Keep the elbow naturally down-and-back between shoulder and rail on descent, clear of glass uphill.
      const above = clamp01((railGoal.y - sh.y + 0.04) / 0.12);
      const downBias = clamp01((0.05 - railDir.y) / 0.30);
      const poleX = (lerp(-0.20, -0.78, upFrac) - 0.25 * above * downBias) * this.side;
      const poleY = lerp(-0.75, -1.00, upFrac);
      const poleZ = lerp(-1.00, -0.50, upFrac);
      const railPole = new T.Vector3(poleX, poleY, poleZ);

      const keepRailCarry = getWorldQuaternion(this.carry, new T.Quaternion());
      solveTwoBoneIk(this.rig.root, this.arm, this.fore, this.wrist, railGoal, railPole, amount);
      const rootWorldQ = getWorldQuaternion(this.rig.root, new T.Quaternion());
      const wristCur = getWorldQuaternion(this.wrist, new T.Quaternion());
      const wristTarget = rootWorldQ.multiply(railRot);
      wristCur.slerp(wristTarget, amount);
      setWorldQuaternion(this.wrist, wristCur);
      this.wrist.updateWorldMatrix(false, true);
      setWorldQuaternion(this.carry, keepRailCarry);
      return;
    }

    this.flex(0, lerp(11, 23, amount));
    this.flex(1, lerp(8, 22, amount));
    for (let j = 0; j < 4; j++) {
      const i = 2 + 3 * j;
      const phase = repeat(time * 1.28 - this.side * 0.137 - j * 0.25, 1);
      const tap = Math.pow(Math.max(0, Math.cos(phase * 2 * Math.PI)), 10);
      const curl = isType ? (17 + 9 * tap)
        : isPress ? (j === 0 ? 0 : 42 + 3 * j)
          : 5;
      this.flex(i, lerp(5 + 2 * j, curl, amount));
      this.flex(i + 1, lerp(13 + 4 * j, isType ? (31 - 5 * tap) : curl * 1.38, amount));
      this.flex(i + 2, lerp(5 + 2 * j, isType ? 16 : curl * 0.64, amount));
    }

    const pole = new T.Vector3(this.side * 0.31, -1, -0.55);
    const forward = dirLocal.clone().normalize();
    const indexPad = this.padInWristSpace(0);
    if (isPress) {
      // Fold the elbow on the way up so the hand clears the lower console
      // before it extends. The offset vanishes at both ends of the reach.
      const tuck = 4 * amount * (1 - amount);
      targetLocal.addScaledVector(dirLocal, -0.17 * tuck);
      targetLocal.y -= 0.16 * tuck;
      // First solve to the fingertip with a straight wrist, then allow a
      // little flex toward the panel normal. Re-solve to the true wrist
      // below so the pad still lands exactly on the selected control.
      const delta = targetLocal.clone().sub(getRigLocalPosition(this.rig.root, this.arm));
      const { lower } = limbDirections(delta, pole, this.fore.position.length(),
        this.wrist.position.length() + indexPad.length());
      forward.lerp(lower.normalize(), 0.7).normalize();
    }
    // In RH: cross(up, forward) = (+1,0,0) for forward=(0,0,1).
    // Multiplying by this.side (+1 Left, -1 Right) points Index->Little outward toward the pinky!
    const across = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), forward).multiplyScalar(this.side);
    if (across.lengthSq() < 1e-6) across.set(this.side, 0, 0);
    const rot = this.orient(forward, across);

    let pad = indexPad.applyQuaternion(rot);
    if (isType) {
      let lowest = pad.y;
      for (let j = 1; j < 4; j++) {
        const p = this.padInWristSpace(j).applyQuaternion(rot);
        if (p.y < lowest) lowest = p.y;
      }
      pad = new T.Vector3(0, lowest - 0.005, pad.z);
    }

    if (kind === 'reader' || kind === 'phone') {
      const phone = kind === 'phone';
      const { basis, centre } = this.paymentGrip(phone);
      this.rig.showPayment(this.wrist, basis, centre, phone);
      // Local -Y is the display. Only spin in the reader plane to follow the arm.
      const along = targetLocal.clone().sub(getRigLocalPosition(this.rig.root, this.arm)).projectOnPlane(forward);
      lookRotation(along, forward, rot).multiply(basis.clone().invert());
      pad = new T.Vector3(0, 0, phone ? 0.058 : 0.021).applyQuaternion(basis).add(centre).applyQuaternion(rot);
    }
    const goal = targetLocal.clone().sub(pad);

    const keepCarry = getWorldQuaternion(this.carry, new T.Quaternion());
    if (isPress) {
      // Let the forearm fold before the shoulder extends, especially on
      // high screens where a wide swing would hit the machine cabinet.
      this.blendReach(goal, pole, amount, 0.4, 0.95);
    } else {
      solveTwoBoneIk(this.rig.root, this.arm, this.fore, this.wrist, goal, pole, amount);
    }

    const rootWorldQ = getWorldQuaternion(this.rig.root, new T.Quaternion());
    const wristCur = getWorldQuaternion(this.wrist, new T.Quaternion());
    const wristTarget = rootWorldQ.multiply(rot);
    wristCur.slerp(wristTarget, amount);
    setWorldQuaternion(this.wrist, wristCur);
    this.wrist.updateWorldMatrix(false, true);
    setWorldQuaternion(this.carry, keepCarry);
    if (kind === 'reader' || kind === 'phone') {
      // Free the fingers for payment. Hang a held bag from the crook
      // of the arm so its body stays on the passenger side of the fascia.
      const hook = this.fore.getWorldPosition(new T.Vector3())
        .lerp(this.wrist.getWorldPosition(new T.Vector3()), .30);
      hook.y += .024;
      this.carry.position.lerp(this.carry.parent.worldToLocal(hook), amount);
    }
  }
}

export class AnimeContactRig {
  hidePayment() {
    if (this.payment) this.payment.visible = false;
  }

  showPayment(wrist, basis, centre, phone) {
    const name = phone ? 'Phone' : 'Transit card';
    this.props ??= new Map();
    if (!this.props.has(name)) {
      const group = new T.Group();
      group.name = name;
      const plate = (w, h, l, y, z, color) => {
        const mesh = new T.Mesh(new T.BoxGeometry(w, h, l), new T.MeshBasicMaterial({ color }));
        mesh.position.set(0, y, z);
        group.add(mesh);
      };
      if (phone) {
        plate(.073, .010, .147, 0, 0, 0x21293a);
        plate(.064, .001, .137, -.005, 0, 0xeffaf8);
        plate(.032, .003, .021, .006, .053, 0x627895);
        plate(.014, .002, .014, .008, .053, 0x21293a);
      } else {
        plate(.054, .002, .086, 0, 0, 0x13a2b1);
        plate(.053, .0024, .009, 0, .028, 0xeffaf8);
      }
      this.props.set(name, group);
    }
    const prop = this.payment = this.props.get(name);
    if (prop.parent !== wrist) wrist.add(prop);
    prop.visible = true;
    prop.position.copy(centre);
    prop.quaternion.copy(basis);
  }

  dispose() {
    this.props?.forEach(group => {
      group.removeFromParent();
      for (const mesh of group.children) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    });
  }

  constructor(root, bones) {
    this.root = root;
    this.bones = bones;
    this.hips = bones[0];
    this.chest = bones[1];
    this.head = bones[2];
    this.hipHeight = this.hips.position.y;
    this.strideScale = this.hipHeight * 699 / (412 * 1.70);
    this.ankle = getRigLocalPosition(root, bones[7], new T.Vector3()).y;
    this.left = new ArticulatedHand(this, 1, 11, CLIP_BONE_COUNT);        // +X Left hand
    this.right = new ArticulatedHand(this, -1, 15, CLIP_BONE_COUNT + 14); // -X Right hand
  }

  /**
   * Apply relaxed hand poses and optional live IK contact on top of the sampled 22-bone clip.
   * @param {object|null} contact  { mode: 'button'|'reader'|'phone'|'rail'|'type', side: +1(left)|-1(right), target: Vector3 (world), direction: Vector3 (world), amount: 0..1, time?: number }
   * @param {boolean} neutral      true during Walk/Idle so wrists align naturally with arm swing
   */
  apply(contact, neutral) {
    this.hidePayment();
    if (contact?.gazeYaw != null) {
      this.chest.rotateY(contact.turn).rotateX(contact.lean);
      this.head.rotateY(contact.gazeYaw).rotateX(contact.gazePitch - 0.6 * contact.lean);
    }
    this.left.relax(neutral);
    this.right.relax(neutral);
    if (!contact || contact.amount <= 1e-4) {
      this.root.updateMatrixWorld(true);
      return;
    }

    this.root.updateMatrixWorld(true);
    const targetLocal = this.root.worldToLocal(contact.target.clone());
    const invRootQ = getWorldQuaternion(this.root, new T.Quaternion()).invert();
    const dirLocal = contact.mode === 'reader' || contact.mode === 'phone'
      ? contact.direction.clone().applyMatrix3(new T.Matrix3().setFromMatrix4(this.root.matrixWorld).transpose()).normalize()
      : contact.direction.clone().applyQuaternion(invRootQ).normalize();

    const hand = contact.side > 0 ? this.left : this.right;
    hand.reach(targetLocal, dirLocal, contact.amount, contact.mode, contact.time ?? 0);
    this.root.updateMatrixWorld(true);
  }

  applyWash(clipName = 'Wash') {
    const leftOnly = clipName.endsWith('_Left');
    const rightOnly = clipName.endsWith('_Right');
    if (!rightOnly) this.left.washCup();
    if (!leftOnly) this.right.washCup();
    this.root.updateMatrixWorld(true);
  }

  /**
   * Animated two-hand keyboard typing (port of AnimeContactRig.Staff for Office,
   * ScreeningDesk, TicketBooth, and HelpDesk).
   */
  applyOfficeTyping(seconds, task = 'office') {
    this.left.relax(false);
    this.right.relax(false);
    const duration = task === 'helpDesk' ? 9 : 8;
    const t = repeat(seconds, duration);
    const typing = smoothstep(0.15, 0.7, t) * (1 - smoothstep(duration - 0.75, duration - 0.1, t));
    if (typing <= 1e-4) {
      this.root.updateMatrixWorld(true);
      return;
    }
    const centre = task === 'screeningDesk'
      ? new T.Vector3(0.02, 0.810, 0.247)
      : (task === 'ticketBooth' || task === 'helpDesk')
        ? new T.Vector3(-0.04, 0.789, 0.245)
        : new T.Vector3(-0.07, 0.790, 0.243);
    for (const s of [-1, 1]) {
      const targetLocal = new T.Vector3(
        centre.x + 0.068 * s + 0.011 * Math.sin(6 * t + s),
        centre.y + 0.004 * (1 + Math.cos(t * 15 + s)),
        centre.z + 0.014 * Math.sin(t * 5 + s)
      );
      const dirLocal = new T.Vector3(-s * 0.14, -0.07, 1).normalize();
      (s > 0 ? this.left : this.right).reach(targetLocal, dirLocal, typing, 'type', t);
    }
    this.root.updateMatrixWorld(true);
  }

  /**
   * Port of Unity's StationStaffWorkPoser.ApplyOverlay + AnimeContactRig.Staff:
   * applies all 14 staff work animations on top of the sampled Sit / Wait base clip.
   */
  applyStaffWork(task, seconds) {
    const def = STAFF_WORK[task];
    if (!def) {
      this.left.relax(false);
      this.right.relax(false);
      this.root.updateMatrixWorld(true);
      return;
    }
    const duration = def.duration ?? 8;
    const isOneShot = task === 'bin' || task === 'door';
    const t = isOneShot ? clamp(seconds, 0, duration) : repeat(seconds, duration);
    this.left.relax(false);
    this.right.relax(false);

    const targets = { left: null, right: null };
    const rigProxy = {
      chest: { rotation: { x: 0, y: 0 } },
      head: { rotation: { x: 0, y: 0 } },
    };
    const aim = (side, pt, amount) => {
      if (side > 0) targets.left = { target: new T.Vector3(pt[0], pt[1], pt[2]), amount };
      else targets.right = { target: new T.Vector3(pt[0], pt[1], pt[2]), amount };
    };
    def.pose(t, aim, rigProxy);

    // Staff sample a fixed frame of Sit/Wait. Keep the breath periodic at the
    // loop boundary and let the shoulders follow a fraction of each glance.
    const breath = isOneShot ? 0 : Math.sin(4 * Math.PI * t / duration) * 0.012;
    const { x: pitch, y: turn } = rigProxy.head.rotation;
    const follow = turn * 0.17;
    this.chest.rotation.set(rigProxy.chest.rotation.x + breath, rigProxy.chest.rotation.y + follow, 0);
    this.head.rotation.set(pitch - breath * 0.7, turn - follow, 0);
    this.root.updateMatrixWorld(true);

    for (const hand of [this.left, this.right]) {
      const entry = hand.side > 0 ? targets.left : targets.right;
      if (!entry || entry.amount <= 1e-4) continue;
      // Seated hands must rise clear of the lap before straightening.
      const goalBend = new T.Vector3(hand.side * 0.28, -1, -0.22).normalize();
      hand.blendReach(entry.target, goalBend, entry.amount, def.seated ? -0.5 : 0.35);
    }

    if (task === 'office' || task === 'screeningDesk' || task === 'ticketBooth' || task === 'helpDesk') {
      this.applyOfficeTyping(t, task);
    } else {
      this.root.updateMatrixWorld(true);
    }
  }

  /**
   * Port of Unity's AnimeContactRig.Stairs: fluid walking stair gait swinging each foot
   * directly from X-1 to X+1 in one continuous diagonal arc (clamped at flight ends)
   * with upright tread-level pelvis, subtle walking bob, and gentle ball-of-foot pitch.
   */
  applyStairs(c) {
    this.left.relax(true);
    this.right.relax(true);
    const steps = Math.max(2, Math.round(Math.abs(c.rise) / (1 / 6)));
    const pitch = c.run / steps;
    const rise = c.rise / steps;
    const stepH = Math.abs(rise);
    const u = c.along / pitch;
    const weight = ease(-0.38, -0.10, Math.min(c.along, c.run - c.along));
    if (weight <= 1e-4) {
      this.root.updateMatrixWorld(true);
      return;
    }

    const scale = this.strideScale;
    const uShift = rise > 0 ? 0.30 : 0.0;
    const toeLen = 0.056 + 0.128 * scale;
    const heelLen = 0.022 + 0.036 * scale;
    const toeClear = toeLen + 0.028;
    const heelClear = heelLen + 0.028;
    const inset = rise > 0
      ? Math.min(pitch * 0.5 - 0.055 * scale, pitch - toeClear)
      : Math.max(pitch * 0.5 + 0.035 * scale, heelClear + 0.088);

    const goalFor = (foot) => {
      // foot 0 = Left (+X in RH), foot 1 = Right (-X in RH)
      const uEff = u + uShift;
      const phase = repeat(uEff - foot, 2);
      const index = Math.floor((uEff - foot) / 2) * 2 + foot;
      const swing = clamp01(phase - 1);
      const advance = rise > 0 ? ease(0.14, 0.94, swing) : ease(0.0, 0.92, swing);
      const before = clamp(index + (rise > 0 ? 1 : 0), 0, steps);
      const after = clamp(index + 2 + (rise > 0 ? 1 : 0), 0, steps);
      const alongFoot = (index + 2 * advance) * pitch + inset;
      const z = alongFoot - c.along;

      let vert;
      let footPitch;
      let arc;
      const slopeWeight = clamp01(Math.abs(after - before) * 0.5);
      if (rise > 0) {
        // Roll off the trailing toe before advancing. A rounded start to
        // the lift avoids yanking the pelvis up when the leg is extended.
        const lift = swing + 0.045 * Math.max(0, 1 - Math.abs(phase - 1) / 0.18) ** 2;
        vert = 1 - Math.pow(1 - lift, 2.2);
        const pushOff = ease(0.45, 0.95, phase) * (1 - ease(1.02, 1.45, phase));
        footPitch = pushOff * 0.36 * slopeWeight;
        arc = 0.045 * Math.sin(Math.PI * lift);
      } else {
        vert = ease(0, 1, swing ** 1.45);
        // The planted foot finishes the pitch of the preceding swing.
        // At a landing the next stride has a different number of risers.
        const previousSlope = (before - clamp(index - 2, 0, steps)) * 0.5;
        footPitch = 0.32 * (ease(1.48, 1.90, phase) * slopeWeight
          + (1 - ease(0, 0.45, phase)) * previousSlope);
        arc = 0.034 * Math.sin(Math.PI * ease(0, 1, swing));
      }

      const stepVal = lerp(before, after, vert);
      const ankleLift = Math.max(0, toeLen * Math.sin(footPitch) - this.ankle * (1 - Math.cos(footPitch)));
      const y = c.startY + stepVal * rise + arc + ankleLift;
      return {
        pos: new T.Vector3(
          (foot === 0 ? 1 : -1) * 0.079 * scale,
          y - this.root.position.y + 0.006 + this.ankle,
          z
        ),
        pitchRad: footPitch,
      };
    };

    const lGoal = goalFor(0);
    const rGoal = goalFor(1);

    const b = this.bones;
    const bobPhase = repeat(u + uShift, 1);
    const treadBias = (rise > 0 ? 0.5 + uShift + 0.12 : 0.52) * stepH;
    const targetPelvisY = this.hipHeight + treadBias - (0.022 - 0.012 * Math.sin(Math.PI * bobPhase) ** 2) * this.strideScale;
    this.hips.position.y = lerp(this.hips.position.y, targetPelvisY, weight);
    this.root.updateMatrixWorld(true);

    for (let i = 0; i < 2; i++) {
      const h = 5 + i * 3;
      const hipPos = getRigLocalPosition(this.root, b[h], new T.Vector3());
      const goal = i === 0 ? lGoal.pos : rGoal.pos;
      const delta = hipPos.sub(goal);
      const length = (b[h + 1].position.length() + b[h + 2].position.length()) * 0.988;
      const drop = delta.y - Math.sqrt(Math.max(0, length * length - delta.x * delta.x - delta.z * delta.z));
      // Ease into the reach limit instead of hitting a hard stop each
      // time the supporting leg changes. Stay inside both legs' reach.
      const band = 0.045 * scale;
      const softDrop = Math.max(0, drop) + Math.max(0, band - Math.abs(drop)) ** 2 / (4 * band);
      this.hips.position.y -= weight * softDrop;
    }
    this.root.updateMatrixWorld(true);

    const rootWorldQ = getWorldQuaternion(this.root, new T.Quaternion());
    const xAxis = new T.Vector3(1, 0, 0);
    for (let i = 0; i < 2; i++) {
      const h = 5 + i * 3;
      const g = i === 0 ? lGoal : rGoal;
      solveTwoBoneIk(this.root, b[h], b[h + 1], b[h + 2], g.pos, new T.Vector3(0, 0, 1), weight);
      const footQ = getWorldQuaternion(b[h + 2], new T.Quaternion());
      const pitchQ = new T.Quaternion().setFromAxisAngle(xAxis, g.pitchRad);
      const goalQ = rootWorldQ.clone().multiply(pitchQ);
      footQ.slerp(goalQ, weight);
      setWorldQuaternion(b[h + 2], footQ);
    }

    // Layer weight transfer onto Walk above the hips. Phase zero plants
    // the left foot (+X), then the shoulders settle over it at midstance.
    const phase = Math.PI * (u + uShift);
    const load = Math.sin(phase - 0.18);
    const turn = Math.cos(phase - 0.24);
    const drive = Math.cos(2 * phase - (rise > 0 ? 0.55 : 1.65));
    const gain = DEG2RAD * weight * ease(-0.15, pitch, Math.min(c.along, c.run - c.along));
    const lean = gain * (rise > 0 ? 4.6 + 1.05 * drive : 1.1 + 0.65 * drive);
    const sway = -gain * (rise > 0 ? 1.45 : 1.15) * load;
    const twist = gain * 1.35 * turn;
    b[1].rotateX(lean).rotateY(twist).rotateZ(sway);
    // Keep the gaze steady and slightly downhill. Let the arms hang under
    // the shoulders without pitching the whole swing back with the chest.
    b[2].rotateZ(-0.8 * sway).rotateY(-0.75 * twist)
      .rotateX(gain * (rise > 0 ? 1.5 : 5) - 0.85 * lean);
    for (const arm of [b[11], b[15]]) arm.rotateZ(-0.65 * sway).rotateX(-0.8 * lean);
    this.root.updateMatrixWorld(true);
  }
}

/**
 * Sync the base Walk clip's arm-swing cycle 1:1 with the stair step cadence:
 * one full 2-step stair cycle (left + right step) equals one full Walk clip cycle,
 * with contralateral arm swing (Right arm forward when Left foot lands forward).
 */
export function stairWalkTime(c, clipDuration = 1.12) {
  if (clipDuration <= 0 || !c || !(c.run > 1e-4)) return 0;
  const steps = Math.max(2, Math.round(Math.abs(c.rise) / (1 / 6)));
  const pitch = c.run / steps;
  const uEff = c.along / pitch + (c.rise > 0 ? 0.30 : 0.0);
  return repeat(uEff * 0.5, 1) * clipDuration;
}

/**
 * Resolve live contact targets against the model lab's real Three.js station equipment props
 * (port of Unity's AnimeContact.Resolve for Vending, Ticket, Lift, QR, Card, and Escalator).
 */
export function resolveLabContact(actionId, time, rig, equipment, spec, handSuffix) {
  const isChild = spec.body === 'boy' || spec.body === 'girl';
  const defaultSide = handSuffix === '_Left' ? 1 : handSuffix === '_Right' ? -1 : null;
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);

  if (actionId === 'Wait' || actionId === 'Queue') return waitingPose(actionId, time);

  if (actionId === 'StairsUp' || actionId === 'StairsDown') {
    const ascending = actionId === 'StairsUp';
    const run = 3.5;
    const rise = ascending ? 2.5 : -2.5;
    const startY = ascending ? 0 : 2.5;
    const duration = 5.2;
    const clampedT = clamp(time, 0, duration);
    const along = lerp(-0.15, run + 0.15, clampedT / duration);
    const frac = clamp01(along / run);
    const y = startY + frac * rise;
    const z = ascending ? along - run * 0.5 : run * 0.5 - along;
    rig.root.position.set(0, y, z);
    rig.root.rotation.set(0, ascending ? 0 : Math.PI, 0);
    const contact = {
      mode: 'stairs',
      run,
      rise,
      along,
      startY,
    };
    contact.walkTime = stairWalkTime(contact, 1.12);
    return contact;
  }

  if (actionId === 'QR' || actionId === 'Card') {
    const isQr = actionId === 'QR';
    const progress = ease(3.8, 7.2, time);
    const travel = lerp(-0.15, 1.55, progress);
    rig.root.position.set(-0.04, 0, travel);
    const amount = ease(0.4, 1.4, time) * ease(4.2, 3.3, time);
    const walked = 1.70 * progress;
    const stride = Math.max(0.4, (rig.contactRig?.strideScale ?? 1) * 1.288);
    const walkTime = (walked / stride) * 1.12;
    const walkWeight = ease(3.8, 4.15, time) * ease(7.2, 6.85, time);
    // Gate reader sits on +X side of the aisle (character's Left in RH) or -X side (Right)
    const side = defaultSide ?? -1;
    const normal = isQr ? new T.Vector3(0, 0, -1) : new T.Vector3(0, .170, -.232).normalize();
    const target = new T.Vector3(side * .34, isQr ? .688 : .845, .85 - (isQr ? .7495 : .68224));
    // Use the actual approach-side decal when the gate is displayed.
    if (equipment?.root?.visible) {
      equipment.root.updateMatrixWorld(true);
      const name = isQr ? 'gate-qr-window' : 'reader-sticker';
      equipment.root.traverse(panel => {
        if (panel.name !== name) return;
        const centre = panel.getWorldPosition(new T.Vector3());
        if (centre.z > .85) return;
        target.copy(centre);
        target.x = side * Math.abs(target.x);
        normal.set(0, 0, 1).applyNormalMatrix(new T.Matrix3().getNormalMatrix(panel.matrixWorld));
      });
    }
    target.addScaledVector(normal, isQr ? .08 : .016);
    return {
      mode: isQr ? 'phone' : 'reader',
      side,
      target,
      direction: normal,
      amount,
      walkWeight,
      walkTime,
    };
  }

  if (!equipment?.root?.visible) return null;
  equipment.root.updateMatrixWorld(true);

  if (actionId === 'Vending') {
    // Query real keypad-button meshes from VendingModel in equipment.root
    const keys = [];
    equipment.root.traverse(n => {
      if (n.isMesh && n.name === 'keypad-button') {
        const box = new T.Box3().setFromObject(n);
        const center = box.getCenter(new T.Vector3());
        center.z = box.min.z; // front face of the button facing -Z toward character
        keys.push(center);
      }
    });

    const { index: keyIdx, previous: prevIdx, slide, press } = panelSequence(time);

    let tip;
    let centreX = -0.2655;
    if (keys.length >= 6) {
      // Deterministic 5-key sequence across the actual keypad buttons
      const seed = spec.seed ?? 1;
      const pick = k => keys[(k * 3 + seed) % keys.length];
      tip = pick(prevIdx).clone().lerp(pick(keyIdx), slide);
      centreX = keys.reduce((sum, key) => sum + key.x, 0) / keys.length;
    } else {
      const pick = i => i === 4 ? [3, 2] : [(i + 1) % 3, i % 3];
      const [x0, y0] = pick(prevIdx), [x1, y1] = pick(keyIdx);
      tip = new T.Vector3(centreX - (lerp(x0, x1, slide) - 1.5) * 0.036,
        1.047 - lerp(y0, y1, slide) * 0.032, 0.48);
    }

    const dir = new T.Vector3(0, 0, 1);
    const desiredGap = isChild ? 0.38 : 0.41;
    const side = defaultSide ?? -1;
    rig.root.position.set(centreX - side * 0.12, 0, tip.z - desiredGap);
    const target = tip.clone().addScaledVector(dir, -0.043 * (1 - press));
    // Character's Right hand (-1) reaches the keypad on the right panel unless Left hand forced
    return buttonContact(rig, time, side, target, dir);
  }

  if (actionId === 'Ticket') {
    const { index, previous, slide, press } = panelSequence(time);
    // Find TVM screen mesh if present
    let screenCenter = new T.Vector3(0.08, 1.12, 0.56);
    let slope = 0.15;
    equipment.root.traverse(n => {
      if (n.isMesh && (n.name === 'tvm-screen' || n.name === 'screen')) {
        const box = new T.Box3().setFromObject(n);
        screenCenter = box.getCenter(new T.Vector3());
        const size = box.getSize(new T.Vector3());
        if (size.y > 0) slope = size.z / size.y;
      }
    });
    const dir = new T.Vector3(0, -slope, 1).normalize();
    const desiredGap = 0.42;
    const side = defaultSide ?? -1;
    rig.root.position.set(screenCenter.x - side * 0.10, 0, screenCenter.z - desiredGap);
    const offsetX = lerp(Math.sin(previous * 2.1), Math.sin(index * 2.1), slide) * 0.05;
    const offsetY = lerp(Math.cos(previous * 1.7), Math.cos(index * 1.7), slide) * 0.04;
    const target = screenCenter.clone()
      .add(new T.Vector3(offsetX, offsetY, slope * offsetY))
      .addScaledVector(dir, -0.04 * (1 - press));
    return buttonContact(rig, time, side, target, dir);
  }

  if (actionId === 'Lift') {
    const floorY = 0.1015;
    const side = defaultSide ?? 1;
    const press = ease(1.1, 1.45, time) * ease(2.3, 1.9, time);
    if (side > 0) {
      // Main Car Operating Panel on +X cabin wall beside the front glass door (lift shifted to z = -0.35).
      // Adult presses floor button '2' (wy = 1.46); child presses lower door button (wy = 1.08).
      const tip = new T.Vector3(0.662, isChild ? 1.08 : 1.46, 0.205);
      const dir = new T.Vector3(0.90, 0, 0.44).normalize();
      rig.root.position.set(isChild ? 0.24 : 0.20, floorY, isChild ? -0.02 : -0.05);
      const target = tip.clone().addScaledVector(dir, -0.04 * (1 - press));
      return buttonContact(rig, time, side, target, dir, true);
    }
    // Tilted accessible operating panel on -X cabin wall.
    const tip = new T.Vector3(-0.609, 1.075, -0.10);
    const dir = new T.Vector3(-0.90, -0.38, 0.22).normalize();
    rig.root.position.set(isChild ? -0.20 : -0.18, floorY, isChild ? -0.20 : -0.22);
    const target = tip.clone().addScaledVector(dir, -0.04 * (1 - press));
    return buttonContact(rig, time, side, target, dir, true);
  }

  if (
    actionId === 'Escalator' ||
    actionId === 'EscalatorLeft' ||
    actionId === 'EscalatorDown' ||
    actionId === 'EscalatorDownLeft'
  ) {
    const descending = actionId === 'EscalatorDown' || actionId === 'EscalatorDownLeft';
    const isLeft = actionId === 'EscalatorLeft' || actionId === 'EscalatorDownLeft';
    const sampleT = descending ? Math.max(0, 10 - time) : time;
    const anchors = equipment.anchors('escalator', sampleT, new T.Vector3(1, isChild ? 0.75 : 1, 1));
    if (!anchors?.foot || !anchors?.rail) return null;
    rig.root.position.set(0, anchors.foot[1], anchors.foot[2]);
    rig.root.rotation.set(0, descending ? Math.PI : 0, 0);
    const side = defaultSide ?? (isLeft ? 1 : -1);
    const railWorldX = (descending ? -side : side) > 0 ? Math.abs(anchors.rail[0]) : -Math.abs(anchors.rail[0]);
    const railTarget = new T.Vector3(railWorldX, anchors.rail[1], anchors.rail[2]);
    const tangent = anchors.railTangent
      ? new T.Vector3(...anchors.railTangent).normalize()
      : new T.Vector3(0, 0.5, 0.866);
    if (descending) tangent.negate();
    const amount = ease(0.2, 1.0, time) * ease(9.8, 8.8, time);
    return { mode: 'rail', side, target: railTarget, direction: tangent, amount };
  }

  return null;
}
