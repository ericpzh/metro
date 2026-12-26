// Split a joined ANPM mesh by cloth construction, not by its dominant bone.
// Trouser waistbands and jacket hems can both be entirely hip weighted.
// Rejoin UV splits by bind position before looking for a continuous path
// from each hem to the chest or to the lower thigh.
export function garmentLayers(source, hip, scale) {
  const { position, skinIndex } = source.attributes;
  const parent = new Int32Array(position.count);
  const seams = new Map();
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map(x => Math.round(x * 1e5)).join();
    parent[i] = seams.get(key) ?? i;
    seams.set(key, i);
  }
  const indices = source.index.array;
  for (let k = 0; k < indices.length; k += 3) {
    const r = root(indices[k]);
    parent[root(indices[k + 1])] = r;
    parent[root(indices[k + 2])] = r;
  }
  const parts = new Map();
  for (let i = 0; i < parent.length; i++) {
    const id = root(i), bone = skinIndex.getX(i);
    if (!parts.has(id)) parts.set(id, { min: Infinity, max: -Infinity, indices: [], leg: false });
    const part = parts.get(id);
    part.indices.push(i);
    if (bone > 10 && bone !== 20 && bone !== 21) continue;
    const y = (position.getY(i) - hip) / scale;
    part.min = Math.min(y, part.min);
    part.max = Math.max(y, part.max);
    if (bone >= 5 && bone <= 10 && y < -0.17) part.leg = true;
  }
  const legs = [];
  let drop = 0;
  for (const part of parts.values()) {
    if (part.leg && part.max < 0.15) legs.push(...part.indices);
    else if (part.max > 0.15 && part.min < -0.025) {
      drop = Math.max(drop, -part.min);
    }
  }
  return { legs, drop };
}
