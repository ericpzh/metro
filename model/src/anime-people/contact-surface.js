import { MathUtils } from 'three';

// Height field in the moving bone frame, independent of camera and root placement.
export class Surface {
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
export function blend(out, matrices, attributes, i) {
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
