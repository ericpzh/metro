import { MathUtils, Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { blend, Surface } from './contact-surface.js';
import { ElbowBender } from './elbow-smooth.js';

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
    this.lap = new Surface(0.009 * g.scale, -0.16 * g.scale, 90, 0.20);
    const { position, skinIndex } = g.source.attributes;
    for (let i = 0; i < position.count; i++) {
      const b = skinIndex.getX(i);
      if ((b <= 1 || b === 5 || b === 8 || b === 20 || b === 21) &&
          position.getY(i) < g.hip + 0.06 * g.scale) this.lower.push(i);
    }
    this.panels = g.panels.length ? new Set(g.panels) : coatTails(g, this.lower);
    // Closed-front garments (skirts/dresses with SeatedDrape morphs, closed blazers/jackets/vests,
    // and front aprons) stay continuous across x=0 instead of parting open to the outer thighs.
    // Detected coat tails can include an unboned skirt sewn to the hem; it
    // closes the front just the same and must not be split at x=0.
    let centerFront = 0;
    if (!this.hasMorph) {
      for (const i of this.panels) {
        if (Math.abs(position.getX(i)) < 0.022 * g.scale &&
            position.getZ(i) > 0.04 * g.scale &&
            g.hip - position.getY(i) > 0.03 * g.scale) {
          centerFront++;
        }
      }
    }
    this.closed = this.hasMorph || centerFront >= 4;
    this.elbowBender = new ElbowBender(g.source, g.skeleton, g.scale);
    this.buildConstraints();
  }

  // Every seated correction is a guess at a target shape. Before it reaches
  // the mesh, the guess is reconciled with the cloth itself:
  //  - welds: vertices split only by UV seams share one position (no tears);
  //  - edges: each edge stays within a band around its bind and skinned
  //    lengths, so the atlas neither smears (stretch) nor crushes to paper.
  // Edges to vertices outside the corrected set anchor the boundary.
  buildConstraints() {
    const { source, scale: s, skeleton } = this.g;
    const position = source.attributes.position;
    // Knees are not retargeted, but skinning stretches their front by up to
    // 1.7x when seated. They join the relaxation so the band is shared.
    const knee = new Matrix4().copy(skeleton.boneInverses[6]).invert().elements[13];
    const { skinIndex } = source.attributes;
    this.extra = [];
    for (let i = 0; i < position.count; i++) {
      const b = skinIndex.getX(i), y = position.getY(i);
      if ((b === 6 || b === 9) && y > knee - 0.10 * s && y < knee + 0.14 * s) this.extra.push(i);
    }
    const free = [...this.lower, ...this.extra];
    this.movable = free.length;
    const slot = new Int32Array(position.count).fill(-1);
    free.forEach((i, k) => { slot[i] = k; });
    const anchors = new Map(), pairs = new Map();
    const idx = source.index.array;
    for (let t = 0; t < idx.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const i = idx[t + e], j = idx[t + (e + 1) % 3];
        if (slot[i] < 0 && slot[j] < 0) continue;
        const key = i < j ? i * position.count + j : j * position.count + i;
        if (pairs.has(key)) continue;
        for (const v of [i, j]) if (slot[v] < 0 && !anchors.has(v)) anchors.set(v, free.length + anchors.size);
        pairs.set(key, [i, j]);
      }
    }
    // Welds by bind position, among corrected vertices only.
    const welds = new Map();
    for (const i of free) {
      const key = [position.getX(i), position.getY(i), position.getZ(i)].map(x => Math.round(x * 1e5)).join();
      const group = welds.get(key);
      if (!group) welds.set(key, [i]);
      else {
        pairs.set(-pairs.size - 1, [group[0], i, 0]);
        group.push(i);
      }
    }
    this.weldGroups = [...welds.values()].filter(g => g.length > 1).map(g => Int32Array.from(g, i => slot[i]));
    this.anchors = [...anchors.keys()];
    const list = [...pairs.values()];
    this.edgeA = new Int32Array(list.length);
    this.edgeB = new Int32Array(list.length);
    this.edgeBind = new Float32Array(list.length);
    const at = i => slot[i] >= 0 ? slot[i] : anchors.get(i);
    list.forEach(([i, j, weld], e) => {
      this.edgeA[e] = at(i);
      this.edgeB[e] = at(j);
      this.edgeBind[e] = weld === 0 ? -1 : Math.hypot(position.getX(i) - position.getX(j),
        position.getY(i) - position.getY(j), position.getZ(i) - position.getZ(j));
    });
    const n = free.length + this.anchors.length;
    this.skinned = new Float32Array(3 * n);
    this.target = new Float32Array(3 * n);
    this.support = new Float32Array(this.lower.length);
    this.edge = new Float32Array(this.lower.length);
    this.weight = new Float32Array(this.lower.length);
    // Panel targets wrap the lap on purpose. Under a closed skirt the legs
    // and shorts must keep their skinned layering, so they stay put too.
    const under = this.closed && this.panels.size > 0;
    this.fixed = Uint8Array.from(free, i => this.panels.has(i) || under ? 1 : 0);
    this.minStep = 0.0002 * s;
    // Open fronts are fitted after the cloth beneath them: visit the other
    // corrected vertices first, then the panels against their envelope.
    this.order = Int32Array.from(this.lower.keys()).sort((a, b) =>
      Number(this.panels.has(this.lower[a])) - Number(this.panels.has(this.lower[b])));
    this.firstPanel = this.order.findIndex(k => this.panels.has(this.lower[k]));
    this.knees = [];
    for (let i = 0; i < position.count; i++) {
      const b = skinIndex.getX(i);
      if ((b === 6 || b === 9) && position.getY(i) > this.g.hip - 0.5 * s) this.knees.push(i);
    }
    this.underTop = new Surface(0.009 * s, -0.16 * s, 90, 0.14);
    this.underSide = [new Surface(0.012 * s, -0.25 * s, 50, 0.45), new Surface(0.012 * s, -0.25 * s, 50, 0.45)];
  }

  // Gauss-Seidel strain limiting. Only edges outside their band move, so
  // intended folds and the lap wrap survive while extreme strain is undone.
  relax(iterations = 10) {
    const { edgeA, edgeB, edgeBind, skinned: P, target: T, movable } = this;
    const lo = new Float32Array(edgeA.length), hi = new Float32Array(edgeA.length);
    const cap = 1.3;
    for (let e = 0; e < edgeA.length; e++) {
      if (edgeBind[e] < 0) continue;
      const a = 3 * edgeA[e], b = 3 * edgeB[e];
      const skin = Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]);
      lo[e] = Math.min(0.72 * edgeBind[e], 0.9 * skin);
      // Skinning stretch beyond the cap is spread over neighbouring rings.
      hi[e] = Math.max(1.3 * edgeBind[e], Math.min(1.12 * skin, cap * edgeBind[e]));
    }
    for (let pass = 0; pass < iterations; pass++) {
      let moved = 0;
      for (let e = 0; e < edgeA.length; e++) {
        const ka = edgeA[e], kb = edgeB[e];
        const a = 3 * ka, b = 3 * kb;
        const dx = T[b] - T[a], dy = T[b + 1] - T[a + 1], dz = T[b + 2] - T[a + 2];
        const L = Math.hypot(dx, dy, dz);
        const weld = edgeBind[e] < 0;
        let goal;
        if (weld) goal = 0;
        else if (L > hi[e]) goal = hi[e];
        else if (L < lo[e]) goal = lo[e];
        else continue;
        if (L < 1e-9) continue;
        // Panel targets wrap the lap on purpose and stay put, except to
        // close seams. Limiting their strain crumpled long open coats.
        const wa = ka < movable && (weld || !this.fixed[ka]) ? 1 : 0;
        const wb = kb < movable && (weld || !this.fixed[kb]) ? 1 : 0;
        if (!wa && !wb) continue;
        const c = (L - goal) / (L * (wa + wb));
        T[a] += wa * c * dx; T[a + 1] += wa * c * dy; T[a + 2] += wa * c * dz;
        T[b] -= wb * c * dx; T[b + 1] -= wb * c * dy; T[b + 2] -= wb * c * dz;
        moved = Math.max(moved, Math.abs(L - goal));
      }
      if (moved < this.minStep) break;
    }
    // Close every seam exactly; the iterations above only approach it.
    for (const group of this.weldGroups) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (const k of group) sum += T[3 * k + c];
        for (const k of group) T[3 * k + c] = sum / group.length;
      }
    }
  }

  // Height and side envelopes of the cloth and legs beneath open fronts,
  // from the targets computed so far, in the same frame as the lap field.
  envelope(mesh, count, origin, thighY) {
    const { underTop: top, underSide: sides, target: T, order, point: p } = { ...this, point: this.g.point };
    top.data.fill(0);
    for (const side of sides) side.data.fill(0);
    const put = (x, y, z) => {
      top.deposit(x - origin.x, z - origin.z, y - thighY);
      sides[x >= origin.x ? 0 : 1].deposit(z - origin.z, y - thighY, Math.abs(x - origin.x));
    };
    for (let n = 0; n < count; n++) {
      const k = order[n];
      put(T[3 * k], T[3 * k + 1], T[3 * k + 2]);
    }
    for (const i of this.knees) {
      mesh.getVertexPosition(i, p);
      put(p.x, p.y, p.z);
    }
    top.spread();
    for (const side of sides) side.spread();
  }

  fit(mesh, clip, contact, bagSide) {
    this.bendAmount = 0;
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
    const { lap, skinned: P, target: T, support: S, edge: U, weight: W, lower } = this;
    lap.data.fill(0);
    for (let k = 0; k < this.anchors.length; k++) {
      mesh.getVertexPosition(this.anchors[k], p);
      const o = 3 * (this.movable + k);
      P[o] = T[o] = p.x; P[o + 1] = T[o + 1] = p.y; P[o + 2] = T[o + 2] = p.z;
    }
    for (let k = 0; k < this.extra.length; k++) {
      mesh.getVertexPosition(this.extra[k], p);
      const o = 3 * (lower.length + k);
      P[o] = T[o] = p.x; P[o + 1] = T[o + 1] = p.y; P[o + 2] = T[o + 2] = p.z;
    }
    for (let n = 0; n < lower.length; n++) {
      const k = this.order[n];
      if (n === this.firstPanel && !closed) this.envelope(mesh, n, origin, thighY);
      const i = lower[k];
      const panel = panels.has(i);
      mesh.getVertexPosition(i, p);
      P[3 * k] = p.x; P[3 * k + 1] = p.y; P[3 * k + 2] = p.z;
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
        // Open fronts wrap the outer thigh and rest on its top edge. Parting
        // them past the outer thigh left stiff wings with the lining
        // exposed; wrapping them inward would cover the skirt or fly below.
        const spread = closed ? span : Math.max(span, 0.45 * radius + 0.5 * ax);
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
        // Open fronts wrap like a skirt, then rest on whatever is beneath
        // them: lifted onto the lap or pushed just outside the thigh and
        // skirt, whichever is nearer. Outer layers keep a larger offset.
        if (!closed && amount > 0) {
          const c = 0.008 * s + Math.min(0.022 * s, Math.max(0, depth) * 0.6);
          const w = this.underSide[side > 0 ? 0 : 1].at(Z - origin.z, Y - thighY);
          const h = this.underTop.at(X - origin.x, Z - origin.z);
          const out = w + c - side * (X - origin.x), up = h + c - (Y - thighY);
          if (w > 0 && out > 0 && (h <= 0 || up > 0)) {
            const push = h > 0 ? smoothstep(up - out, -0.01 * s, 0.01 * s) : 1;
            const full = smoothstep(amount, 0, 0.5);
            X += side * out * push * full;
            Y += Math.max(0, up) * (1 - push) * full;
          }
        }
      } else {
        // Linear skinning collapses the front crease between the pelvis and
        // thigh and leaves a crest at the first fully thigh-weighted ring.
        // The remap compresses cloth along the thigh; relax() below limits
        // that strain so stripes on trousers and coat hems do not smear.
        const crease = (closed ? smoothstep(bend, 1.37, 1.56) : smoothstep(bend, 0.90, 1.34)) * smoothstep(drop, -0.035 * s, 0.06 * s) *
          (1 - smoothstep(drop / length, 0.54, 0.82)) * smoothstep(z, 0, 0.063 * s);
        const top = thighY + z * 0.90 * Math.sin(bend) - drop * Math.cos(bend);
        Y = lerp(Y, top, crease);
        Z = lerp(Z, origin.z + 0.069 * s + drop * 0.72 * Math.sin(bend), crease);
      }
      // Beyond the leading edge, long hems are free to hang beside the calf.
      const under = panels.size && !panel;
      const clearance = under ? (0.019 + 0.021 * (1 - settle)) * s : 0.002;
      // Compress rather than flatten stacked folds into a single plane.
      // Support is applied once, after relaxation, from the final position.
      S[k] = clearance;
      U[k] = (panel ? -0.065 : -0.12) * s;
      W[k] = panel ? 1 : smoothstep(bend, 0.39, 0.72);
      T[3 * k] = X; T[3 * k + 1] = Y; T[3 * k + 2] = Z;
    }
    if (this.lower.length) this.relax();
    for (let k = 0; k < lower.length; k++) {
      const i = lower[k];
      // Relaxation can move cloth across the seat edge, so the soft seat
      // support follows from the final position.
      const X = T[3 * k], Z = T[3 * k + 2];
      const support = smoothstep(front - Z, U[k], 0) * W[k];
      const gap = seat + S[k] - T[3 * k + 1];
      const Y = T[3 * k + 1] + support * 0.5 * (gap + Math.hypot(gap, 0.008 * s));
      if (panels.has(i) || hip - src.getY(i) > 0.04 * s) {
        lap.deposit(X - origin.x, Z - origin.z, Y - thighY);
      }
      correct(i, X - P[3 * k], Y - P[3 * k + 1], Z - P[3 * k + 2]);
    }
    for (let k = lower.length; k < this.movable; k++) {
      correct(this.extra[k - lower.length], T[3 * k] - P[3 * k], T[3 * k + 1] - P[3 * k + 1], T[3 * k + 2] - P[3 * k + 2]);
    }
    // Raise free seated arms cleanly with bone rotations so sleeve, cuff,
    // wrist and hand always stay locked to the skeleton (never lifting
    // sleeve vertices off their own bone or flattening the wrist).
    if (bend > 1.28) {
      lap.spread();
      const amount = smoothstep(bend, 1.28, 1.48);
      for (const [index, hand] of g.hands.entries()) {
        const side = index ? -1 : 1;
        if (contact?.side === side || bagSide === side) continue;
        const upper = bones[index ? 15 : 11];
        const fore = bones[index ? 16 : 12];
        const sleeve = g.arms[index].filter(i => source.attributes.skinIndex.getX(i) === (index ? 16 : 12));
        const shoulder = new Vector3().setFromMatrixPosition(upper.matrixWorld).applyMatrix4(frame);
        const uParent = new Quaternion().setFromRotationMatrix(frame.clone().multiply(upper.parent.matrixWorld)).invert();
        const uOut = new Vector3(0, 0, side).applyQuaternion(uParent);
        const uLift = new Vector3(-1, 0, 0).applyQuaternion(uParent);

        // Spread hands slightly off the center line if needed.
        const elbow0 = new Vector3().setFromMatrixPosition(fore.matrixWorld).applyMatrix4(frame);
        const fParent0 = new Quaternion().setFromRotationMatrix(frame.clone().multiply(fore.parent.matrixWorld)).invert();
        const open = new Vector3(0, side, 0).applyQuaternion(fParent0);
        let spread = 0;
        for (const i of hand) {
          mesh.getVertexPosition(i, p);
          spread = Math.max(spread, (0.012 * s - side * (p.x - origin.x)) / Math.max(0.10 * s, p.z - elbow0.z));
        }
        if (spread > 0) {
          fore.quaternion.premultiply(new Quaternion().setFromAxisAngle(open, amount * Math.min(spread, 0.25)));
          fore.updateMatrixWorld(true);
        }

        // First clear the proximal forearm sleeve if it dips into the lap/coat
        // right near the elbow (where rotating the forearm alone has little
        // lever arm). Use a small forward/up pitch on the upper arm plus gentle
        // abduction compensated by inward forearm yaw so the hand stays
        // naturally over the thigh instead of sticking out to the side.
        for (let pass = 0; pass < 2; pass++) {
          const elbow = new Vector3().setFromMatrixPosition(fore.matrixWorld).applyMatrix4(frame);
          let proxGap = 0;
          for (const i of sleeve) {
            mesh.getVertexPosition(i, p);
            if (p.y < thighY - 0.024 * s || p.z - elbow.z > 0.12 * s) continue;
            const height = lap.at(p.x - origin.x, p.z - origin.z);
            if (!height) continue;
            proxGap = Math.max(proxGap, thighY + height + 0.010 * s - p.y);
          }
          if (proxGap <= 0.001 * s) break;
          const upperLen = Math.max(0.15 * s, shoulder.distanceTo(elbow));
          const pitch = amount * Math.min(0.24, proxGap / (upperLen * 0.55));
          const abduct = amount * Math.min(0.13, proxGap / (upperLen * 1.0));
          upper.quaternion.premultiply(new Quaternion().setFromAxisAngle(uOut, abduct));
          upper.quaternion.premultiply(new Quaternion().setFromAxisAngle(uLift, pitch));
          upper.updateMatrixWorld(true);
          const fParent = new Quaternion().setFromRotationMatrix(frame.clone().multiply(fore.parent.matrixWorld)).invert();
          const fDown = new Vector3(1, 0, 0).applyQuaternion(fParent);
          const fIn = new Vector3(0, -side, 0).applyQuaternion(fParent);
          fore.quaternion.premultiply(new Quaternion().setFromAxisAngle(fDown, pitch * 0.65));
          fore.quaternion.premultiply(new Quaternion().setFromAxisAngle(fIn, abduct * 0.85));
          fore.updateMatrixWorld(true);
        }

        // Now raise the forearm about the elbow so both the distal sleeve
        // and the entire hand (including curled fingertips/thumbs) clear the lap.
        const elbow = new Vector3().setFromMatrixPosition(fore.matrixWorld).applyMatrix4(frame);
        const fParent = new Quaternion().setFromRotationMatrix(frame.clone().multiply(fore.parent.matrixWorld)).invert();
        const lift = new Vector3(-1, 0, 0).applyQuaternion(fParent);
        for (let pass = 0; pass < 3; pass++) {
          let angle = 0;
          for (const i of hand) {
            mesh.getVertexPosition(i, p);
            const height = lap.at(p.x - origin.x, p.z - origin.z);
            if (!height) continue;
            const gap = thighY + height + 0.010 * s - p.y;
            angle = Math.max(angle, gap / Math.max(0.10 * s, p.z - elbow.z));
          }
          for (const i of sleeve) {
            mesh.getVertexPosition(i, p);
            if (p.y < thighY - 0.024 * s) continue;
            const height = lap.at(p.x - origin.x, p.z - origin.z);
            if (!height) continue;
            const gap = thighY + height + 0.011 * s - p.y;
            angle = Math.max(angle, gap / Math.max(0.08 * s, p.z - elbow.z));
          }
          if (angle <= 0) break;
          fore.quaternion.premultiply(new Quaternion().setFromAxisAngle(lift, amount * Math.min(angle, 0.28)));
          fore.updateMatrixWorld(true);
        }
        for (const k of [index ? 15 : 11, index ? 16 : 12, index ? 17 : 13]) {
          matrices[k].multiplyMatrices(frame, bones[k].matrixWorld).multiply(boneInverses[k]);
        }
      }
    }
    dst.needsUpdate = true;
    this.bendAmount = bend > 1.28 ? smoothstep(bend, 1.28, 1.44) : 0;
    return true;
  }

  // Smooth C1 bent-cylinder elbow arc and rotational wrist hinge slerp.
  // Runs last, after bag and hand IK have settled all arm bones.
  bendJoints(mesh) {
    if (!this.bendAmount) return;
    this.elbowBender.apply(mesh, this.g, this.inverse);
  }
}
