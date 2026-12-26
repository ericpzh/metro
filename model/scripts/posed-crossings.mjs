import { Ray, Vector3 } from 'three';

const hit = new Vector3(), ray = new Ray(), diff = new Vector3();
function crosses(a, b, c, d, e) {
  const length = diff.subVectors(b, a).length();
  ray.set(a, diff.normalize());
  return ray.intersectTriangle(c, d, e, false, hit) && hit.distanceToSquared(a) < length * length;
}

function intersect(a, b, c, d, e, f) {
  return crosses(a, b, d, e, f) || crosses(b, c, d, e, f) || crosses(c, a, d, e, f)
    || crosses(d, e, a, b, c) || crosses(e, f, a, b, c) || crosses(f, d, a, b, c);
}

// Broad phase uses 25 mm cells. Stop after the first hit per triangle.
function visit(mesh, position, ids, callback) {
  const indices = mesh.geometry.index.array, vertices = [];
  for (const i of ids) {
    vertices[i] = position === mesh.geometry.attributes.position && mesh.morphTargetInfluences?.some(w => w)
      ? mesh.getVertexPosition(i, new Vector3())
      : mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(position, i));
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = vertices[indices[i]], b = vertices[indices[i + 1]], c = vertices[indices[i + 2]];
    if (!a || !b || !c) continue;
    const x0 = Math.floor(40 * Math.min(a.x, b.x, c.x)), x1 = Math.floor(40 * Math.max(a.x, b.x, c.x));
    const y0 = Math.floor(40 * Math.min(a.y, b.y, c.y)), y1 = Math.floor(40 * Math.max(a.y, b.y, c.y));
    const z0 = Math.floor(40 * Math.min(a.z, b.z, c.z)), z1 = Math.floor(40 * Math.max(a.z, b.z, c.z));
    cells: for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          if (callback(x + 100 * y + 10000 * z, a, b, c)) break cells;
        }
      }
    }
  }
}

// Build once per pose. A triangle is counted once even if it spans several cells.
// Only faces with all three vertices in the supplied set participate.
export function posedCrossings(obstacleMesh, obstacleIds) {
  const cells = new Map();
  visit(obstacleMesh, obstacleMesh.geometry.attributes.position, obstacleIds, (id, a, b, c) => {
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push(a, b, c);
  });
  return (mesh, ids, position = mesh.geometry.attributes.position) => {
    let n = 0;
    visit(mesh, position, ids, (id, a, b, c) => {
      const tris = cells.get(id);
      if (!tris) return false;
      for (let i = 0; i < tris.length; i += 3) {
        if (intersect(a, b, c, tris[i], tris[i + 1], tris[i + 2])) {
          n++;
          return true;
        }
      }
      return false;
    });
    return n;
  };
}
