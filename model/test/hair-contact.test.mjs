import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferGeometry, Float32BufferAttribute, Skeleton } from 'three';
import { HairContact } from '../src/anime-people/hair-contact.js';

function geometry(points, bone) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points.flat(), 3));
  g.setAttribute('skinIndex', new Float32BufferAttribute(points.flatMap(() => [bone, 0, 0, 0]), 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(points.flatMap(() => [1, 0, 0, 0]), 4));
  g.setAttribute('uv', new Float32BufferAttribute(points.flatMap(() => [0.7, 0]), 2));
  g.setIndex([0, 1, 2]);
  return g;
}

function skeleton() {
  const bones = Array.from({ length: 5 }, () => new Bone());
  bones[0].add(bones[1]);
  bones[1].add(bones[2]);
  bones[2].position.y = 1.372;
  bones[2].add(bones[3], bones[4]);
  bones[0].updateMatrixWorld(true);
  return new Skeleton(bones);
}

test('posed shoulder contact is continuous around the top, reversible and isolated per rig', () => {
  const hair = geometry([[0, 1.35, -0.002], [0, 1.35, 0.002], [0.006, 1.35, 0]], 4);
  const original = hair.attributes.position.array.slice();
  const hood = geometry([[0, 1.37, 0], [0.006, 1.37, 0], [0, 1.37, 0.005]], 1);
  const rig = skeleton();
  const solver = new HairContact(hair, hood, rig, false, 1.644);
  solver.update();
  const fitted = solver.geometry.attributes.position;
  const reference = fitted.array.slice();
  assert.ok(fitted.getY(0) > 1.37 && fitted.getY(1) > 1.37);
  assert.ok(Math.abs(fitted.getZ(1) - fitted.getZ(0)) < 0.007);
  rig.bones[4].position.y = 0.08;
  rig.bones[0].updateMatrixWorld(true);
  solver.update();
  assert.deepEqual(fitted.array, original);
  rig.bones[4].position.y = 0;
  rig.bones[0].updateMatrixWorld(true);
  solver.update();
  assert.deepEqual(fitted.array, reference);
  assert.deepEqual(hair.attributes.position.array, original);
});

test('a closed cap constrains both rim and crown while an open visor leaves the top free', () => {
  const hair = geometry([[0, 1.69, 0], [0.14, 1.57, 0], [0, 1.47, 0.12]], 2);
  for (const closed of [true, false]) {
    const band = geometry([[0.13, 1.56, 0], [-0.13, 1.56, 0], closed ? [0, 1.66, 0] : [0, 1.56, 0.14]], 2);
    const solver = new HairContact(hair, band, skeleton(), true, 1.644);
    solver.update();
    const fitted = solver.geometry.attributes.position;
    assert.ok(fitted.getX(1) < 0.13);
    if (closed) assert.ok(fitted.getY(0) < 1.66);
    else assert.equal(fitted.getY(0), hair.attributes.position.getY(0));
    assert.equal(fitted.getZ(2), hair.attributes.position.getZ(2));
  }
});
