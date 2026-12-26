import { Matrix4, Vector3, MathUtils, DynamicDrawUsage } from 'three';

// Height field in the moving torso or head frame, independent of camera and root placement.
class Surface {
  constructor(step, y0, rows, slope) {
    this.drop = slope * step;
    this.step = step;
    this.y0 = y0;
    this.rows = rows;
    this.cols = 81;
    this.data = new Float32Array(this.cols * rows);
  }

  deposit(x, y, depth) {
    // Seed all four neighbours at their exact distance. Rounding to the
    // nearest cell would cause a jump whenever a moving sleeve crosses a cell.
    const u = x / this.step + 40, v = (y - this.y0) / this.step;
    const l = Math.floor(u), t = Math.floor(v);
    for (let row = t; row <= t + 1; row++) {
      for (let col = l; col <= l + 1; col++) {
        if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) continue;
        const i = row * this.cols + col;
        const distance = Math.abs(u - col) + Math.abs(v - row);
        this.data[i] = Math.max(this.data[i], depth - distance * this.drop);
      }
    }
  }

  // Bound the slope of a displacement, so narrow piping and abrupt collar
  // edges lift a section of the lock rather than spiking individual vertices.
  spread() {
    const a = this.data, w = this.cols, drop = this.drop;
    for (let i = w; i < a.length; i++) a[i] = Math.max(a[i], a[i - w] - drop);
    for (let i = a.length - w - 1; i >= 0; i--) a[i] = Math.max(a[i], a[i + w] - drop);
    for (let start = 0; start < a.length; start += w) {
      for (let i = start + 1; i < start + w; i++) a[i] = Math.max(a[i], a[i - 1] - drop);
      for (let i = start + w - 2; i >= start; i--) a[i] = Math.max(a[i], a[i + 1] - drop);
    }
  }

  at(x, y) {
    const u = x / this.step + 40, v = (y - this.y0) / this.step;
    const w = this.cols, a = this.data;
    if (u < 0 || v < 0 || u >= w - 1 || v >= this.rows - 1) return 0;
    const l = Math.floor(u), t = Math.floor(v), i = t * w + l;
    return MathUtils.lerp(MathUtils.lerp(a[i], a[i + 1], u - l),
      MathUtils.lerp(a[i + w], a[i + w + 1], u - l), v - t);
  }
}

// Evaluate skinning relative to a moving bone. The inverse of the *blended*
// transform maps a posed correction back to the vertex consumed by Three.js.
function blend(out, matrices, attributes, i) {
  const indices = attributes.skinIndex.array, weights = attributes.skinWeight.array;
  const e = out.elements;
  e.fill(0);
  for (let k = 4 * i; k < 4 * i + 4; k++) {
    if (!weights[k]) continue;
    const m = matrices[indices[k]].elements;
    for (let j = 0; j < 16; j++) e[j] += m[j] * weights[k];
  }
  return out;
}

export class HairContact {
  constructor(hair, outfit, skeleton, hasHat, height) {
    this.geometry = hair.clone();
    this.geometry.attributes.position.setUsage(DynamicDrawUsage);
    this.source = hair.attributes;
    this.outfit = outfit.attributes;
    this.skeleton = skeleton;
    this.matrices = skeleton.bones.map(() => new Matrix4());
    this.frame = new Matrix4();
    this.skin = new Matrix4();
    this.point = new Vector3();
    const headY = -skeleton.boneInverses[2].elements[13];
    const scale = this.scale = height / 1.644;
    this.headY = headY;
    this.hairIds = [];
    this.capIds = [];
    this.edgeSamples = [];
    this.clothIds = [];
    // Unwrap the torso like a sash: up the front, over a semicircle
    // centred below the shoulder, then down the back. Neighbours near z=0
    // lift together instead of being pulled toward opposite sides.
    this.axis = headY - 0.12 * scale;
    this.radius = 0.12 * scale;
    this.cloth = new Surface(0.006 * scale, -0.55 * scale, 186, 0.54);
    this.lift = new Surface(0.006 * scale, -0.55 * scale, 186, 0.25);
    this.posed = new Float32Array(this.source.position.array.length);
    // Staged two-zone atlases put head skin on the left and accessories
    // on the right. The cap is rigid on Head, so sample its roof only once.
    const headSize = height - headY;
    const rim = headY + headSize * 0.61;
    let innerRadius = Infinity, closedCrown = false;
    const roof = new Surface(headSize * 0.018, -headSize * 0.75, 84, 1.25);
    const { position, skinIndex, skinWeight, uv } = this.outfit;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      if (hasHat && y > rim && uv.getX(i) > 0.5 && skinIndex.getX(i) === 2 && skinWeight.getX(i) > 0.99) {
        roof.deposit(x, z, y - rim);
        // The sweatband has a vertical inner return, invisible to a top-down height field.
        const r = Math.hypot(x, z);
        if (r < 0.25 * headSize && y > rim + 0.25 * headSize) closedCrown = true;
        if (y < rim + 0.15 * headSize && r > 0.36 * headSize) innerRadius = Math.min(innerRadius, r);
      }
      if (y < headY - 0.45 * scale || y > headY + 0.10 * scale || Math.abs(x) > 0.28 * scale) continue;
      // Only torso/shoulder-seam cloth (Hips, Chest) belongs in the torso height field.
      // Free arm sleeves (LeftArm/RightArm) cantilever forward into empty air during
      // reaching poses (e.g. StaffCheckout) and would project as a solid chest wall.
      let weight = 0;
      for (let k = i * 4; k < i * 4 + 4; k++) {
        const b = skinIndex.array[k];
        if (b === 0 || b === 1) weight += skinWeight.array[k];
      }
      if (weight > 0.35) this.clothIds.push(i);
    }
    if (closedCrown || Number.isFinite(innerRadius)) {
      // An open visor constrains the band only.
      if (closedCrown) {
        roof.spread();
        this.roof = roof;
      }
      this.rim = rim;
      this.innerRadius = innerRadius - 0.004 * scale;
    }
    for (let i = 0; i < this.source.position.count; i++) {
      const y = this.source.position.getY(i);
      if (y < headY + 0.10 * scale) this.hairIds.push(i);
      if (this.rim && y > rim - 0.04 * scale) this.capIds.push(i);
    }
    // Long, low-poly locks can bridge right through a hood even when
    // both ends clear it. Sample the interiors of their longer edges too.
    const indices = hair.index.array;
    const active = new Set(this.hairIds);
    const seen = new Set();
    const a = new Vector3(), b = new Vector3();
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k], j = indices[k % 3 === 2 ? k - 2 : k + 1];
      if (!active.has(i) || !active.has(j)) continue;
      const key = Math.min(i, j) * this.source.position.count + Math.max(i, j);
      if (seen.has(key)) continue;
      seen.add(key);
      a.fromBufferAttribute(this.source.position, i);
      b.fromBufferAttribute(this.source.position, j);
      const steps = Math.ceil(a.distanceTo(b) / (0.016 * scale));
      for (let n = 1; n < steps; n++) this.edgeSamples.push(3 * i, 3 * j, n / steps);
    }
  }

  relativeTo(bone) {
    const { bones, boneInverses } = this.skeleton;
    this.frame.multiplyMatrices(bones[bone].matrixWorld, boneInverses[bone]).invert();
    for (let i = 0; i < bones.length; i++) {
      this.matrices[i].multiplyMatrices(this.frame, bones[i].matrixWorld).multiply(boneInverses[i]);
    }
  }

  arc(y, z) {
    const dy = y - this.axis;
    if (dy > 0) return this.radius * Math.atan2(z, dy);
    return Math.sign(z) * (this.radius * Math.PI / 2 - dy);
  }

  sample(x, y, z) {
    const arc = this.arc(y, z);
    const r = Math.hypot(Math.max(0, y - this.axis), z);
    const depth = this.cloth.at(x, arc);
    if (depth > 0) this.lift.deposit(x, arc, depth + 0.014 * this.scale - r);
  }

  update() {
    const { point: p, skin, source, outfit, cloth, lift, matrices, scale, posed } = this;
    const dst = this.geometry.attributes.position;
    // Recompute from immutable bind positions on every sample, including seeks.
    dst.array.set(source.position.array);
    if (this.hairIds.length) {
      this.relativeTo(1);
      cloth.data.fill(0);
      lift.data.fill(0);
      for (const i of this.clothIds) {
        p.fromBufferAttribute(outfit.position, i).applyMatrix4(blend(skin, matrices, outfit, i));
        const depth = Math.hypot(Math.max(0, p.y - this.axis), p.z);
        cloth.deposit(p.x, this.arc(p.y, p.z), depth);
      }
      cloth.spread();
      for (const i of this.hairIds) {
        p.fromBufferAttribute(source.position, i).applyMatrix4(blend(skin, matrices, source, i));
        p.toArray(posed, 3 * i);
        this.sample(p.x, p.y, p.z);
      }
      const samples = this.edgeSamples;
      for (let k = 0; k < samples.length; k += 3) {
        const i = samples[k], j = samples[k + 1], t = samples[k + 2];
        this.sample(MathUtils.lerp(posed[i], posed[j], t),
          MathUtils.lerp(posed[i + 1], posed[j + 1], t),
          MathUtils.lerp(posed[i + 2], posed[j + 2], t));
      }
      lift.spread();
      for (const i of this.hairIds) {
        p.fromArray(posed, 3 * i);
        const loose = 1 - MathUtils.smoothstep(source.position.getY(i) - this.headY, 0.038 * scale, 0.10 * scale);
        const push = lift.at(p.x, this.arc(p.y, p.z)) * loose;
        if (push <= 0) continue;
        const dy = Math.max(0, p.y - this.axis);
        const ratio = push / Math.max(0.035 * scale, Math.hypot(dy, p.z));
        p.y += ratio * dy;
        p.z += ratio * p.z;
        p.applyMatrix4(blend(skin, matrices, source, i).invert());
        dst.setXYZ(i, p.x, p.y, p.z);
      }
    }
    if (this.capIds.length) {
      this.relativeTo(2);
      for (const i of this.capIds) {
        p.fromBufferAttribute(dst, i).applyMatrix4(blend(skin, matrices, source, i));
        const r = Math.hypot(p.x, p.z);
        const excess = Math.max(0, r - this.innerRadius);
        const tuck = MathUtils.smoothstep(p.y - this.rim, -0.04 * scale, 0);
        if (excess > 0 && tuck > 0) {
          const factor = 1 - tuck * excess / r;
          p.x *= factor;
          p.z *= factor;
        }
        const limit = this.roof ? this.rim + this.roof.at(p.x, p.z) - 0.006 * scale : Infinity;
        if (p.y <= limit && !excess) continue;
        p.y = Math.min(p.y, limit);
        p.applyMatrix4(skin.invert());
        dst.setXYZ(i, p.x, p.y, p.z);
      }
    }
    dst.needsUpdate = true;
  }
}
