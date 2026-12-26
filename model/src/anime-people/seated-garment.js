import { MathUtils, Matrix3, Quaternion, Vector3 } from 'three';
import { blend, Surface } from './contact-surface.js';

const { smoothstep, lerp } = MathUtils;

// Older dusters use blended hip/thigh weights instead of skirt bones.
// Follow the connected cloth up from a low hip-weighted hem, joining split
// UV seams by bind position. Stop at the waist and never include sleeves.
function coatTails({ source, hip, scale: s }, lower) {
  const { position, skinIndex, skinWeight } = source.attributes;
  const parent = new Map(), seams = new Map(), seeds = [];
  for (const i of lower) {
    const drop = (hip - position.getY(i)) / s;
    if (drop <= 0) continue;
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map(x => Math.round(x * 1e5)).join();
    parent.set(i, seams.get(key) ?? i);
    seams.set(key, i);
    if (drop > 0.21 && skinIndex.getX(i) === 0 && skinWeight.getX(i) > 0.5) seeds.push(i);
  }
  if (!seeds.length) return new Set();
  function root(i) {
    while (parent.get(i) !== i) {
      parent.set(i, parent.get(parent.get(i)));
      i = parent.get(i);
    }
    return i;
  }
  const idx = source.index.array;
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k], j = idx[k % 3 === 2 ? k - 2 : k + 1];
    if (parent.has(i) && parent.has(j)) parent.set(root(i), root(j));
  }
  const hems = new Set(seeds.map(root));
  return new Set([...parent.keys()].filter(i => hems.has(root(i))));
}

export class SeatedGarment {
  constructor(g) {
    this.g = g;
    this.hasMorph = !!g.source.userData.drape;
    this.lower = [];
    this.delta = new Vector3();
    this.inverse = new Matrix3();
    this.lap = new Surface(0.009 * g.scale, -0.16 * g.scale, 90, 0.14);
    const { position, skinIndex } = g.source.attributes;
    for (let i = 0; i < position.count; i++) {
      const b = skinIndex.getX(i);
      if ((b <= 1 || b === 5 || b === 8 || b === 20 || b === 21) &&
          position.getY(i) < g.hip + 0.06 * g.scale) this.lower.push(i);
    }
    this.panels = g.panels.length ? new Set(g.panels) : coatTails(g, this.lower);
    // Closed-front garments (skirts/dresses with SeatedDrape morphs, closed blazers/jackets/vests,
    // and front aprons) stay continuous across x=0 instead of parting open to the outer thighs.
    let centerFront = 0;
    if (!this.hasMorph && g.panels.length) {
      for (const i of g.panels) {
        if (Math.abs(position.getX(i)) < 0.022 * g.scale &&
            position.getZ(i) > 0.04 * g.scale &&
            g.hip - position.getY(i) > 0.03 * g.scale) {
          centerFront++;
        }
      }
    }
    this.closed = this.hasMorph || centerFront >= 4;
  }

  fit(mesh, clip, contact, bagSide) {
    const { g, panels, closed, hasMorph, delta, inverse } = this;
    const { skeleton, matrices, frame, scale: s, point: p, hip, source, skin } = g;
    const { bones, boneInverses } = skeleton;
    const axis = delta.copy(bones[6].position).applyQuaternion(bones[5].quaternion);
    const bend = Math.atan2(axis.z, -axis.y);
    const settle = smoothstep(bend, 0.58, 1.48);
    if (bend <= 0.39 && !panels.size) return false;
    // Move free hands around the thighs as they approach the lap. Finish
    // at the authored seated pose and leave bag-side IK in control.
    const approach = smoothstep(bend, 0.48, 1.18) * (1 - smoothstep(bend, 1.39, 1.57));
    const swing = approach + (panels.size ? 0.94 * (1 - smoothstep(bend, 0.52, 1.12)) : 0);
    if (swing > 0) {
      for (const i of [11, 15]) {
        const side = i === 11 ? 1 : -1;
        if (contact?.side === side || bagSide === side) continue;
        const outward = new Vector3(0, 0, side).applyQuaternion(bones[1].quaternion.clone().invert());
        bones[i].quaternion.premultiply(new Quaternion().setFromAxisAngle(outward, 0.255 * swing));
        const up = new Vector3(-1, 0, 0).applyQuaternion(bones[1].quaternion.clone().multiply(bones[i].quaternion).invert());
        bones[i + 1].quaternion.premultiply(new Quaternion().setFromAxisAngle(up, 0.30 * approach));
        bones[i].updateMatrixWorld(true);
      }
    }
    const toilet = clip.startsWith('Toilet');
    const seat = contact?.seatHeight ?? (toilet ? 0.411 : 0.490);
    const front = contact?.seatFront ?? (toilet ? -0.055 : 0.105);
    const origin = bones[0].position;
    const length = bones[6].position.length();
    const radius = bones[5].position.x;
    const breadth = Math.max(0, radius - 0.064 * s);
    const thighY = origin.y + bones[5].position.y;
    const dst = mesh.geometry.attributes.position, src = source.attributes.position;
    frame.copy(mesh.matrixWorld).invert();
    for (let i = 0; i < bones.length; i++) {
      matrices[i].multiplyMatrices(frame, bones[i].matrixWorld).multiply(boneInverses[i]);
    }
    // Only invert displacements. getVertexPosition includes the current
    // relative morph, which the renderer will add to the base position.
    const correct = (i, dx, dy, dz) => {
      delta.set(dx, dy, dz);
      if (delta.lengthSq() < 1e-14) return;
      inverse.setFromMatrix4(blend(skin, matrices, source.attributes, i)).invert();
      delta.applyMatrix3(inverse);
      dst.setXYZ(i, src.getX(i) + delta.x, src.getY(i) + delta.y, src.getZ(i) + delta.z);
    };
    const { lap } = this;
    lap.data.fill(0);
    for (const i of this.lower) {
      const panel = panels.has(i);
      mesh.getVertexPosition(i, p);
      const x = src.getX(i), z = src.getZ(i), drop = hip - src.getY(i);
      const ax = Math.abs(x), side = Math.sign(x);
      const along = p.z - origin.z;
      const t = MathUtils.clamp(along / length, 0, 1);
      const width = radius + lerp(0.101, 0.067, t) * s;
      let X = p.x, Y = p.y, Z = p.z;
      if (panel) {
        // Wrap cross sections around the lap. Use a common map for all
        // layers, with the original radial distance controlling their order.
        const waist = lerp(0.085, hasMorph ? 0.038 : 0.034, smoothstep(z / s, 0.015, 0.075));
        const amount = smoothstep(bend, hasMorph ? 0.50 : 0.22, hasMorph ? 1.09 : 1.27) * smoothstep(drop, -0.015 * s, waist * s);
        const r = Math.hypot(x, z);
        const cos = z / Math.max(r, 1e-6);
        const progress = MathUtils.clamp(drop / length, 0, 1);
        const edge = radius + (0.100 - 0.043 * progress) * s + breadth;
        const depth = r - (0.14 + 0.061 * progress) * s;
        const sideArc = Math.sqrt(Math.max(0, 1 - cos * cos));
        const span = edge * Math.pow(sideArc, 0.73) + ax * 0.10 + depth * sideArc * 0.32;
        const face = smoothstep(cos, -0.41, 0.74);
        const top = thighY + (0.085 - 0.022 * progress) * s + breadth + depth * 0.15 +
          (closed ? (hasMorph ? 0 : 0.009 * s) : 0.016 * s * (1 - smoothstep(progress, 0.1, 0.48)));
        const bottom = seat + 0.006 * s - depth * 0.045 + (1 - settle) *
          Math.max(0, thighY - seat - 0.105 * s - drop * Math.cos(bend));
        const height = lerp(bottom, top - Math.cos(bend) * Math.min(drop, length) + 0.023 * s * Math.sin(2 * bend), face);
        const back = 1 - smoothstep(cos, -0.8, 0.25);
        const behind = Math.min((0.28 + 0.30 * settle) * length, drop - 0.18 * s - 0.36 * Math.min(drop, 0.20 * s));
        const reach = lerp(Math.max(drop, 0.087 * s), behind, back);
        const knee = closed ? smoothstep(drop / length, 0.97, 1.21) * smoothstep(cos, -0.68, 0.30) : 0;
        const spread = closed ? span : span + (edge + 0.054 * s - span) * face * 0.78;
        // Blended thigh weights on unboned coat tails lag behind the
        // stepping leg during the first part of the descent.
        if (!g.panels.length) {
          X += side * 0.047 * s * smoothstep(ax / s, 0.045, 0.105) * smoothstep(drop / s, 0, 0.12);
        }
        X = lerp(X, origin.x + side * spread, amount);
        Y = lerp(Y, height - (closed ? 0 : Math.max(0, drop - length) * face), amount * (1 - knee));
        Z = lerp(Z, origin.z + Math.min(length + 0.042 * s, reach * (closed ? 1 : 0.78) * Math.sin(bend) + Math.max(0, z) * Math.cos(bend)), amount * (1 - knee));
        // The unsupported rear fold must pass behind the thigh before
        // tucking under it, especially on a shallow seat.
        if (hasMorph && drop > 0 && back > 0) {
          const tuck = smoothstep(bend, 0.52, 0.77) * (1 - smoothstep(bend, 0.95, 1.22));
          Z -= 0.042 * s * tuck * back * smoothstep(drop / length, 0.35, 0.85) *
            smoothstep(Z - front, 0, 0.085 * s);
        }
        if (closed && knee > 0) {
          Y -= amount * knee * smoothstep(ax, width - 0.072 * s, width + 0.048 * s) *
            Math.min(0.082 * s, Math.max(0, Y - seat) * 0.68);
        }
      } else {
        // Linear skinning collapses the front crease between the pelvis and
        // thigh and leaves a crest at the first fully thigh-weighted ring.
        const crease = (closed ? smoothstep(bend, 1.37, 1.56) : smoothstep(bend, 0.90, 1.34)) * smoothstep(drop, -0.035 * s, 0.06 * s) *
          (1 - smoothstep(drop / length, 0.54, 0.82)) * smoothstep(z, 0, 0.063 * s);
        const top = thighY + z * 0.90 * Math.sin(bend) - drop * Math.cos(bend);
        Y = lerp(Y, top, crease);
        Z = lerp(Z, origin.z + 0.069 * s + drop * 0.72 * Math.sin(bend), crease);
      }
      // Beyond the leading edge, long hems are free to hang beside the calf.
      const support = smoothstep(front - Z, (panel ? -0.065 : -0.12) * s, 0) *
        (panel ? 1 : smoothstep(bend, 0.39, 0.72));
      const under = panels.size && !panel;
      const clearance = under ? (0.019 + 0.021 * (1 - settle)) * s : 0.002;
      // Compress rather than flatten stacked folds into a single plane.
      const gap = seat + clearance - Y;
      Y += support * 0.5 * (gap + Math.hypot(gap, 0.008 * s));
      if (panel || drop > 0.04 * s) {
        lap.deposit(X - origin.x, Z - origin.z, Y - thighY);
      }
      correct(i, X - p.x, Y - p.y, Z - p.z);
    }
    // Ease the underside of a loose sleeve onto the lap without rotating
    // the wrist away from its authored contact or disturbing bag IK.
    if (bend > 1.28) {
      lap.spread();
      // Raise the whole relaxed hand about the elbow. Testing only cuff
      // vertices leaves curled fingertips and thumbs below the fabric.
      for (const [index, hand] of g.hands.entries()) {
        const side = index ? -1 : 1;
        if (contact?.side === side || bagSide === side) continue;
        const fore = bones[index ? 16 : 12];
        const elbow = new Vector3().setFromMatrixPosition(fore.matrixWorld).applyMatrix4(frame);
        const parent = new Quaternion().setFromRotationMatrix(frame.clone().multiply(fore.parent.matrixWorld)).invert();
        const lift = new Vector3(-1, 0, 0).applyQuaternion(parent);
        const open = new Vector3(0, side, 0).applyQuaternion(parent);
        const amount = smoothstep(bend, 1.28, 1.48);
        let spread = 0;
        for (const i of hand) {
          mesh.getVertexPosition(i, p);
          spread = Math.max(spread, (0.012 * s - side * (p.x - origin.x)) / Math.max(0.10 * s, p.z - elbow.z));
        }
        fore.quaternion.premultiply(new Quaternion().setFromAxisAngle(open, amount * Math.min(spread, 0.25)));
        fore.updateMatrixWorld(true);
        for (let pass = 0; pass < 2; pass++) {
          let angle = 0;
          for (const i of hand) {
            mesh.getVertexPosition(i, p);
            const height = lap.at(p.x - origin.x, p.z - origin.z);
            if (!height) continue;
            const gap = thighY + height + 0.010 * s - p.y;
            angle = Math.max(angle, gap / Math.max(0.10 * s, p.z - elbow.z));
          }
          if (!angle) break;
          fore.quaternion.premultiply(new Quaternion().setFromAxisAngle(lift, amount * Math.min(angle, 0.28)));
          fore.updateMatrixWorld(true);
        }
        for (const k of [index ? 16 : 12, index ? 17 : 13]) {
          matrices[k].multiplyMatrices(frame, bones[k].matrixWorld).multiply(boneInverses[k]);
        }
      }
      for (const arm of g.arms) for (const i of arm) {
        mesh.getVertexPosition(i, p);
        const height = lap.at(p.x - origin.x, p.z - origin.z);
        if (!height) continue;
        const gap = thighY + height + 0.014 * s - p.y;
        if (gap <= 0) continue;
        correct(i, 0, gap * smoothstep(bend, 1.28, 1.44) * smoothstep(p.y - thighY, -0.024 * s, 0.02 * s), 0);
      }
    }
    dst.needsUpdate = true;
    return true;
  }
}
