import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bindDriverCab, StudioDriver } from '../src/trains/driver.js';

for (const bank of ['plus', 'minus']) {
  test('Type D driver door swings inward and resets on ' + bank, () => {
    const root = new THREE.Group();
    function add(name, x, z) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(.8, 2, .08));
      mesh.name = name;
      mesh.position.set(x, 1.517, z);
      root.add(mesh);
    }
    add('driver-cab-seat', 6.85, 0);
    add('TrainDCabLeadDoor12', 4.75, -1.55);
    add('TrainDCabLeadDoor13', 4.75, 1.55);
    add('TrainDCabTrailDoor00', -4.75, 1.55);
    add('TrainDCabTrailDoor01', -4.75, -1.55);
    const label = name => {
      const warning = new THREE.Group();
      warning.name = 'cabin-door-leaf-warnings_13';
      root.getObjectByName(name).add(warning);
      return warning;
    };
    add('TrainDCabLeadDoor10', 2.75, 1.55);
    const crew = label('TrainDCabLeadDoor13');
    const passenger = label('TrainDCabLeadDoor10');
    const cab = bindDriverCab(root, 3.1);
    assert.equal(crew.visible, false);
    assert.equal(passenger.visible, true);
    const side = bank === 'plus' ? 1 : -1;
    const leaf = cab.panels.find(p => p.side === side);
    const opposite = cab.panels.find(p => p.nose > 0 && p !== leaf);
    const rear = cab.panels.find(p => p.nose < 0 && p.side === side);
    assert.equal(cab.panels.length, 4);
    assert.equal(rear.hinge.position.x, -leaf.hinge.position.x);
    assert.equal(rear.hardware.frame.scale.x, -1);
    const driver = Object.create(StudioDriver.prototype);
    driver.rig = { root: new THREE.Group() };
    const pose = (phase, t) => {
      driver.pose(cab, phase, t, bank, 0);
      assert.equal(rear.hinge.rotation.y, 0);
      assert.equal(rear.hinge.position.z, rear.closedZ);
      assert.equal(opposite.hinge.rotation.y, 0);
      assert.equal(opposite.hinge.position.z, opposite.closedZ);
      return leaf.node.getWorldPosition(new THREE.Vector3());
    };
    const closed = pose('idle', 0);
    const { frame } = leaf.hardware;
    const pins = frame.getObjectByName('CrewHingePins');
    const straps = frame.getObjectByName('CrewHingeStraps');
    const lever = frame.getObjectByName('CrewHingeLever');
    const mount = frame.position.clone();
    const bracket = new THREE.Vector3(.027, side * .086, 1.515);
    const attachment = leaf.node.worldToLocal(straps.localToWorld(bracket.clone()));
    for (const phase of ['berth-hold', 'depart-hold']) {
      for (let i = 0; i <= 100; ++i) {
        pose(phase, i / 100);
        assert.ok(frame.position.equals(mount));
        const roller = pins.worldToLocal(lever.localToWorld(new THREE.Vector3(-.023, 0, -.098)));
        assert.ok(Math.abs(roller.y) < 1e-6, 'roller stays centred in slot');
        assert.ok(roller.z - 2.29 > .04 && roller.z - 2.29 < .075);
        const door = leaf.node.localToWorld(attachment.clone());
        assert.ok(straps.localToWorld(bracket.clone()).distanceTo(door) < 1e-6, 'bracket stays fastened');
      }
    }
    // Driver walks from seat to door while leaf remains completely shut.
    const walkingToDoor = pose('berth-hold', .25);
    assert.ok(walkingToDoor.equals(closed), 'door stays closed while driver gets up and walks to it');
    // Driver unseats leaf halfway at progress 0.48, clears jamb at 0.52, and swings open through 0.70.
    const halfway = pose('berth-hold', .48);
    assert.equal(halfway.x, closed.x);
    assert.ok(Math.abs(halfway.z - closed.z - side * .065) < 1e-6);
    const clear = pose('berth-hold', .52);
    assert.equal(clear.x, closed.x);
    assert.ok(Math.abs(clear.z - closed.z - side * .13) < 1e-6);
    const pivot = leaf.hinge.position.clone();
    const partial = pose('berth-hold', .61);
    assert.ok(Math.abs(partial.z) < Math.abs(clear.z));
    for (const phase of ['opening', 'boarding', 'closing-warn', 'closing']) {
      const open = pose(phase, .5);
      assert.ok(Math.abs(open.x - pivot.x - .06) < 1e-6);
      assert.ok(Math.abs(open.z - pivot.z - side * .390) < 1e-6);
      assert.ok(leaf.hinge.position.equals(pivot));
    }
    assert.ok(pose('depart-hold', .39 * .75).distanceTo(partial) < 1e-6);
    assert.ok(pose('depart-hold', .52 * .75).distanceTo(halfway) < 1e-6);
    assert.ok(pose('depart-hold', .75 * .75).equals(closed), 'door closes before driver walks back to seat');
    assert.ok(pose('depart-hold', .75).equals(closed), 'driver finishes returning before launch pause');
    assert.ok(pose('depart-hold', 1).equals(closed));
    assert.ok(pose('berth-hold', .61).equals(partial));
    assert.ok(pose('idle', 0).equals(closed));
  });
}
