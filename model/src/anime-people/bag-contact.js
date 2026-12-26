import { DynamicDrawUsage, MathUtils, Matrix3, Quaternion, Ray, Vector3 } from 'three';
import { blend } from './contact-surface.js';

// Fit after the thigh and coat have moved, before the arm follows the bag.
// The bag bone carries its sockets and the weighted ends of both ribbons.
export class BagContact {
  constructor(garment, geometry, side) {
    this.g = garment;
    this.attributes = geometry.attributes;
    this.side = side;
    const { strapStartVert, strapCols, strapRings } = geometry.userData.bagFitMeta;
    this.start = strapStartVert;
    this.cols = strapCols;
    this.rows = strapRings;
    if (side) this.anchor = geometry.userData.bagFitMeta.sockets.frontLug;
    const position = this.attributes.position;
    this.bind = position.array.slice();
    position.setUsage(DynamicDrawUsage);
    this.offsets = new Float32Array(strapRings);
    this.directions = Array.from(this.offsets, () => new Vector3());

    const { source, hip, scale: s } = garment;
    const { position: pos, skinIndex } = source.attributes;
    this.points = [];
    this.tris = [];
    for (let i = 0; i < pos.count; i++) {
      const b = skinIndex.getX(i), y = (pos.getY(i) - hip) / s;
      if (y > -0.16 && y < 0.62 && (b <= 1 || b === 20 || b === 21 || b === 5 || b === 8)) {
        this.points[i] = new Vector3();
      }
    }
    const idx = source.index.array;
    for (let k = 0; k < idx.length; k += 3) {
      const a = this.points[idx[k]], b = this.points[idx[k + 1]], c = this.points[idx[k + 2]];
      if (a && b && c) this.tris.push({ a, b, c });
    }
  }

  fit(active) {
    const { g, attributes, side, points } = this;
    const { matrices, scale: s, skin } = g;
    const pos = attributes.position;
    if (!active && !this.active) return;
    pos.array.set(this.bind);
    pos.needsUpdate = true;
    this.active = active;
    if (!active) return;

    if (side) this.fitSatchel();

    for (let i = 0; i < points.length; i++) {
      if (points[i]) points[i].copy(g.posed(i));
    }
    for (const t of this.tris) {
      t.lo = Math.min(t.a.y, t.b.y, t.c.y);
      t.hi = Math.max(t.a.y, t.b.y, t.c.y);
    }
    // Each bevelled ribbon ends in two extra centre vertices for its caps.
    for (let base = this.start; base < pos.count; base += this.cols * this.rows + 2) {
      this.fitRibbon(base, skin, matrices, s);
    }
  }

  fitSatchel() {
    const { g, side, start, attributes: { position } } = this;
    const { matrices, skeleton, scale: s } = g;
    const satchel = skeleton.bones[19], surface = g.sides[side > 0 ? 0 : 1];
    const update = () => {
      satchel.updateMatrixWorld(true);
      matrices[19].multiplyMatrices(g.frame, satchel.matrixWorld).multiply(skeleton.boneInverses[19]);
    };
    // Lean along the flare instead of suspending the rim away from the
    // waist. Rotate about the lug and remeasure the entire curved shell.
    const pivot = this.anchor.clone().applyMatrix4(matrices[19]);
    for (let pass = 0; pass < 2; pass++) {
      let move = 0, rim = 0;
      for (let i = 0; i < start; i++) {
        const p = g.point.fromBufferAttribute(position, i).applyMatrix4(matrices[19]);
        const gap = surface.at(p.z, p.y) + 0.012 * s - side * p.x;
        move = Math.max(move, gap);
        if (p.y > pivot.y - 0.045 * s) rim = Math.max(rim, gap);
      }
      if (pass === 0) {
        const angle = Math.min(0.35, (move - rim) / (0.135 * s));
        satchel.quaternion.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), side * angle));
        update();
        satchel.position.add(pivot.clone().sub(this.anchor.clone().applyMatrix4(matrices[19])));
      } else {
        satchel.position.x += side * move;
      }
      update();
    }
  }

  fitRibbon(base, skin, matrices, s) {
    const { attributes, cols, rows, offsets, directions } = this;
    const { position, normal } = attributes;
    const ray = new Ray(), hit = new Vector3(), inverse = new Matrix3();
    const reach = 0.045 * s;
    offsets.fill(0);
    for (let row = 1; row < rows - 1; row++) {
      const first = base + row * cols;
      blend(skin, matrices, attributes, first);
      const n = directions[row].fromBufferAttribute(normal, first).transformDirection(skin);
      ray.direction.copy(n).negate();
      // Probe the centre and both bevels. Move a whole section,
      // preserving its bevels, UV seams and width even on a narrow lapel.
      for (const col of [0, 3, 6]) {
        ray.origin.fromBufferAttribute(position, first + col).applyMatrix4(skin).addScaledVector(n, reach);
        const clearance = (col === 0 ? 0.010 : 0.006) * s;
        const y = ray.origin.y, end = y - n.y * (reach + clearance);
        const lo = Math.min(y, end), hi = Math.max(y, end);
        for (const t of this.tris) {
          if (t.hi < lo || t.lo > hi) continue;
          if (!ray.intersectTriangle(t.a, t.b, t.c, false, hit)) continue;
          const gap = reach + clearance - hit.distanceTo(ray.origin);
          offsets[row] = Math.max(offsets[row], gap);
        }
      }
      n.applyMatrix3(inverse.setFromMatrix4(skin).invert());
    }
    // Tension the free spans over local high points with both lugs fixed.
    for (let pass = 0; pass < 14; pass++) {
      for (let i = 1; i < rows - 1; i++) {
        offsets[i] = Math.max(offsets[i], (offsets[i - 1] + offsets[i + 1]) * 0.5);
      }
    }
    for (let i = 1; i < rows - 1; i++) {
      const d = directions[i].multiplyScalar(offsets[i] * MathUtils.smoothstep(Math.min(i, rows - 1 - i), 0, 3));
      for (let j = base + i * cols; j < base + (i + 1) * cols; j++) {
        position.setXYZ(j, position.getX(j) + d.x, position.getY(j) + d.y, position.getZ(j) + d.z);
      }
    }
  }
}
