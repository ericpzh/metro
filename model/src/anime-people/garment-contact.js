import { BufferAttribute, DynamicDrawUsage, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { garmentLayers } from './garment-layers.js';
import { Surface, blend } from './contact-surface.js';
import { refineElbows } from './elbow-smooth.js';
import { SeatedGarment } from './seated-garment.js';

// In the hips' bind frame, a posed thigh can displace a patch of cloth
// without pitching the whole front or lifting the opposite hem.
export class GarmentContact {
  constructor(source, skeleton, hip, profile) {
    const s = this.scale = hip / 0.972;
    this.rawSource = source;
    source = refineElbows(source, skeleton, s);
    this.source = source;
    this.geometry = source.clone();
    this.geometry.attributes.position.setUsage(DynamicDrawUsage);
    this.skeleton = skeleton;
    this.hip = hip;
    this.matrices = skeleton.bones.map(() => new Matrix4());
    this.skin = new Matrix4();
    this.frame = new Matrix4();
    this.point = new Vector3();
    this.core = [];
    this.arms = [[], []];
    this.hands = [[], []];
    this.sides = [1, -1].map(() => new Surface(0.008 * s, hip - 0.34 * s, 86, 0.45));
    this.legs = [];
    this.panels = [];
    if (profile) {
      // Long cloth bridges the bend from thigh to shin. Spread knee contact
      // across that bend, keeping short pleats close to the advancing thigh.
      const dropLen = hip - profile.hemY;
      this.hemY = profile.hemY;
      this.shortCoat = dropLen < 0.118 * s;
      const overKnee = MathUtils.smoothstep(dropLen / profile.thighLen, 1, 1.2);
      this.depth = new Surface(0.008 * s, hip - 0.96 * s, 125, MathUtils.lerp(1.2, 0.75, overKnee));
      this.push = new Surface(0.008 * s, hip - 0.96 * s, 125, 0.55);
    }
    const { position, skinIndex, skinWeight } = source.attributes;
    const { legs, drop } = garmentLayers(source, hip, s);
    const layers = new Float32Array(position.count).fill(2);
    for (const i of legs) layers[i] = 1;
    this.geometry.setAttribute('clothLayer', new BufferAttribute(layers, 1));
    for (let i = 0; i < position.count; i++) {
      const b = skinIndex.getX(i), y = (position.getY(i) - hip) / s;
      if (b === 12 || b === 16 || b === 11 || b === 15) {
        this.arms[b < 15 ? 0 : 1].push(i);
      }
      if (b === 13 || b === 17 || b >= 22) {
        this.hands[b === 13 || (b >= 22 && b < 36) ? 0 : 1].push(i);
      }
      // Fade the arm ID into the welded shoulder, avoiding an ink seam.
      if ((b >= 11 && b <= 18) || b >= 22) layers[i] += 1 - MathUtils.smoothstep(y, 0.12, 0.24);
      const leg = b >= 5 && b <= 10;
      const cloth = b <= 1 || b === 20 || b === 21;
      if (y > -0.35 && y < 0.27 && (leg || cloth)) this.core.push(i);
      if (!profile || y > 0.02) continue;
      // Keep complete shin edges. Their lower endpoints can be below the
      // bind hem even when a bent knee brings the edge inside the dress.
      if (leg) this.legs.push(i);
      if (!cloth) continue;
      for (let k = 4 * i; k < 4 * i + 4; k++) {
        if ((skinIndex.array[k] === 20 || skinIndex.array[k] === 21) && skinWeight.array[k] > 0) {
          this.panels.push(i);
          break;
        }
      }
    }
    if (!profile && drop > 0 && drop < 0.20 && legs.length) {
      const under = new Set(legs);
      const outer = this.core.filter(i => !under.has(i) && position.getY(i) < hip + 0.015 * s);
      const inner = legs.filter(i => position.getY(i) > hip - (drop + 0.16) * s);
      this.coat = { inner, outer, drop: drop * s };
    }
    if (this.push) {
      this.samples = new Float32Array(position.array.length);
      this.legEdges = edges(source, this.legs, s);
      this.minY = profile.hemY - (this.shortCoat ? 0.022 : 0.05) * s;
      // Suppressed outlines also mark inset linings and turned returns.
      // They follow the exterior but must not inflate it by their full inset.
      this.shell = this.panels.filter(i => source.attributes.uv1.getY(i) < 0.99);
      this.panelEdges = edges(source, this.shell.length ? this.shell : this.panels, s);
    }
  }

  owns(geo) {
    return geo === this.geometry && geo !== this.source;
  }

  dispose() {
    if (this.owns(this.geometry)) this.geometry.dispose();
    if (this.source !== this.rawSource) this.source.dispose();
  }

  reset() {
    if (!this.active) return;
    const pos = this.geometry.attributes.position;
    pos.array.set(this.source.attributes.position.array);
    pos.needsUpdate = true;
    this.active = false;
  }

  posed(i) {
    const attrs = this.geometry.attributes;
    return this.point.fromBufferAttribute(attrs.position, i)
      .applyMatrix4(blend(this.skin, this.matrices, attrs, i));
  }

  sit(mesh, clip, contact, bagSide) {
    this.seated ??= new SeatedGarment(this);
    this.active = this.seated.fit(mesh, clip, contact, bagSide);
  }

  // After bag and hand IK: keep bent elbows and wrists round.
  finishSit(mesh) {
    if (!this.active || !this.seated) return;
    mesh.updateMatrixWorld(true);
    this.seated.bendJoints(mesh);
  }

  fit(rig, stairs = false) {
    // Skirts restore the bind array in drape(). Trousers and hip-weighted
    // coats also need to release seated corrections on the first free swing.
    if (!this.push) this.reset();
    const { bones, boneInverses } = this.skeleton;
    if (this.push) {
      for (const i of [20, 21]) {
        bones[i].quaternion.identity();
        bones[i].updateMatrixWorld(true);
      }
    }
    this.frame.multiplyMatrices(bones[0].matrixWorld, boneInverses[0]).invert();
    for (let i = 0; i < bones.length; i++) {
      this.matrices[i].multiplyMatrices(this.frame, bones[i].matrixWorld).multiply(boneInverses[i]);
    }
    if (this.push) this.drape(stairs);
    if (this.coat && !stairs) this.fitJacket();
    for (const side of this.sides) side.data.fill(0);
    for (const i of this.core) {
      const p = this.posed(i);
      this.sides[p.x > 0 ? 0 : 1].deposit(p.z, p.y, Math.abs(p.x));
    }
    for (const surface of this.sides) surface.spread();
    this.clearArm(rig.left, 0, this.arms[0]);
    this.clearArm(rig.right, 1, this.arms[1]);
  }

  // The wrist and fingers are posed after the sleeve and bag. Check the
  // final grip against the same side field, yielding to equipment targets.
  clearHands(rig, contact) {
    const { bones, boneInverses } = this.skeleton;
    for (let i = 11; i < bones.length; i++) {
      this.matrices[i].multiplyMatrices(this.frame, bones[i].matrixWorld).multiply(boneInverses[i]);
    }
    for (const [index, hand] of [rig.left, rig.right].entries()) {
      if (contact?.amount > 0 && contact.side === hand.side) continue;
      this.clearArm(hand, index, this.hands[index]);
    }
  }

  // Hip-weighted jacket hems and thigh-weighted trousers must share the
  // same bend while they overlap. Blend back into the authored gait below
  // the hem. The inverse skin transform keeps pockets and UV splits together.
  fitJacket() {
    const { inner, outer, drop } = this.coat;
    const { hip, scale: s, matrices, source, skin } = this;
    const src = source.attributes.position, dst = this.geometry.attributes.position;
    const fit = (ids, covered) => {
      for (const i of ids) {
        const x = src.getX(i), y = src.getY(i), z = src.getZ(i);
        const d = hip - y;
        const weight = MathUtils.smoothstep(d, -0.012 * s, 0.022 * s) *
          (1 - MathUtils.smoothstep(d, drop + 0.018 * s, drop + 0.15 * s));
        if (!weight) continue;
        const left = MathUtils.smoothstep(x, -0.055 * s, 0.055 * s);
        const swing = MathUtils.lerp(matrices[8].elements[6], matrices[5].elements[6], left);
        const ease = covered ? 0.94 : 1.025;
        const p = this.posed(i);
        p.x = MathUtils.lerp(p.x, x * ease, weight);
        p.y = MathUtils.lerp(p.y, y, weight);
        p.z = MathUtils.lerp(p.z, z * ease - swing * d * 0.58, weight);
        p.applyMatrix4(skin.invert());
        dst.setXYZ(i, p.x, p.y, p.z);
      }
    };
    fit(outer, false);
    fit(inner, true);
    this.active = true;
    dst.needsUpdate = true;
  }

  clearArm({ arm, side }, index, vertices) {
    const surface = this.sides[index], s = this.scale;
    const shoulder = new Vector3().setFromMatrixPosition(arm.matrixWorld).applyMatrix4(this.frame);
    let angle = 0;
    for (const i of vertices) {
      const p = this.posed(i);
      const reach = shoulder.y - p.y;
      if (reach < 0.17 * s) continue; // welded armhole, not free cloth
      const gap = surface.at(p.z, p.y) + 0.015 * s - side * p.x;
      angle = Math.max(angle, gap / reach);
    }
    if (!angle) return;
    const q = new Quaternion();
    const axis = new Vector3(0, 0, 1).applyQuaternion(q.copy(this.skeleton.bones[1].quaternion).invert());
    arm.quaternion.premultiply(q.setFromAxisAngle(axis, side * Math.min(angle, 0.25)));
    arm.updateMatrixWorld(true);
  }

  drape(stairs) {
    const dst = this.geometry.attributes.position, src = this.source.attributes.position;
    dst.array.set(src.array);
    for (const i of this.legs) this.posed(i).toArray(this.samples, 3 * i);
    this.project(0, 2, stairs);
    this.project(2, 0, stairs);
    this.active = true;
    dst.needsUpdate = true;
  }

  // First clear the side seams, then use the resulting panel width to
  // find the front and rear folds actually touched by a leg.
  project(axis, across, stairs = false) {
    const { depth, push, scale: s, hip, shortCoat } = this;
    const dst = this.geometry.attributes.position.array;
    const lateral = axis === 0;
    // Short blazers/jackets/vests (<12 cm below hip) follow the upper thigh closely
    // without the long-skirt stair blowout that hinges hems horizontally below the belt.
    const stairLong = stairs && !shortCoat;
    // Steep thigh angles put the knee crest between two panel rows.
    // Spread contact across that interval and release closer to the waist.
    const margin = (shortCoat
      ? (lateral ? 0.012 : (stairs ? 0.015 : 0.013))
      : (lateral ? (stairLong ? 0.024 : 0.016) : (stairLong ? 0.034 : 0.020))) * s;
    const drop = depth.drop;
    if (stairLong) depth.drop = depth.step * (lateral ? 0.25 : 0.63);
    const pushDrop = push.drop;
    if (stairLong && !lateral) push.drop = push.step * 0.73;
    const rampLo = shortCoat ? 0.012 * s : (stairLong ? -0.012 * s : 0);
    const rampHi = shortCoat ? Math.min(0.088 * s, Math.max(0.036 * s, (hip - this.hemY) * 0.85)) : (stairLong ? 0.023 : 0.075) * s;
    for (const sign of [1, -1]) {
      depth.data.fill(0);
      push.data.fill(0);
      sampleEdges(this.legEdges, this.samples, (x, y, z) => {
        if (y < this.minY) return;
        depth.deposit(lateral ? z : x, y, sign * (lateral ? x : z));
      });
      depth.spread();
      sampleEdges(this.panelEdges, dst, (x, y, z) => {
        const u = lateral ? z : x, r = sign * (lateral ? x : z);
        if (lateral ? r > 0.08 * s && Math.abs(u) < (stairLong ? 0.093 : 0.058) * s : r > 0.038 * s) {
          push.deposit(u, y, depth.at(u, y) + margin - r);
        }
      });
      push.spread();
      // Relax the field over neighbouring pleats. A narrow leg crest should
      // support a continuous fold across adjacent rings.
      const a = push.data, w = push.cols;
      for (let pass = 0; pass < 4; pass++) {
        depth.data.set(a);
        const b = depth.data;
        for (let i = w; i < a.length - w; i++) {
          a[i] = (b[i - 1] + b[i + 1] + b[i - w] + b[i + w] + 2 * b[i]) / 6;
        }
      }
      for (const i of this.panels) {
        const u = dst[i * 3 + across], y = dst[i * 3 + 1], r = sign * dst[i * 3 + axis];
        if (r <= 0) continue;
        const shift = push.at(u, y) * MathUtils.smoothstep(hip - y, rampLo, rampHi);
        dst[i * 3 + axis] += sign * shift * MathUtils.smoothstep(r, 0, (lateral ? 0.12 : 0.06) * s);
      }
    }
    depth.drop = drop;
    push.drop = pushDrop;
  }
}

// Fix subdivision counts in the bind pose so the sample pattern cannot
// switch between frames as cloth stretches.
function edges(source, ids, scale) {
  const indices = source.index.array, pos = source.attributes.position;
  const a = new Vector3(), b = new Vector3();
  const active = new Set(ids), result = [], seen = new Set();
  for (let k = 0; k < indices.length; k++) {
    const i = indices[k], j = indices[k % 3 === 2 ? k - 2 : k + 1];
    if (!active.has(i) || !active.has(j)) continue;
    const key = Math.min(i, j) * pos.count + Math.max(i, j);
    if (seen.has(key)) continue;
    seen.add(key);
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, j);
    result.push(3 * i, 3 * j, Math.ceil(a.distanceTo(b) / (0.008 * scale)));
  }
  return result;
}

function sampleEdges(edges, a, visit) {
  for (let k = 0; k < edges.length; k += 3) {
    const i = edges[k], j = edges[k + 1];
    const dx = a[j] - a[i], dy = a[j + 1] - a[i + 1], dz = a[j + 2] - a[i + 2];
    const n = edges[k + 2];
    for (let m = 0; m < n; m++) {
      const t = (m + 0.5) / n;
      visit(a[i] + dx * t, a[i + 1] + dy * t, a[i + 2] + dz * t);
    }
  }
}
