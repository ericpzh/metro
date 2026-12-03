import * as THREE from 'three';
import { smooth, solveLimb } from '../animation/interactions.js';
import { createSoftActivityPoser } from './activities.js';
import { relaxedArmTarget } from './relaxed-arms.js';

// Targets in the worker's rig space: lateral, height above floor, forward.
// A target is at the wrist, leaving the end of the hand over the control.
const gesture = (time, start, end) => smooth(start, start + .45, time) * (1 - smooth(end - .45, end, time));
const taps = (time, start, beats, interval) => {
  const beat = (time - start) / interval;
  return beat > 0 && beat < beats ? Math.sin(Math.PI * (beat % 1)) ** 2 : 0;
};

export const STAFF_WORK = {
  screeningDesk: { duration: 8, seated: true, pose(t, aim, c) {
    const check = gesture(t, .5, 4.3);
    c.head.rotation.x = .20 * check;
    c.head.rotation.y = .36 * gesture(t, 4.6, 7.2);
    aim(-1, [-.09, .87 - .033 * taps(t, 1.2, 5, .34), .22], check);
    aim(1, [.23, .87 - .03 * taps(t, 2.2, 2, .5), .23], check);
  } },
  scanner: { duration: 7, pose(t, aim, c) {
    const guide = gesture(t, 1, 4.9);
    c.chest.rotation.x = .22 * guide;
    c.head.rotation.x = .26 * guide;
    c.head.rotation.y = -.33 * guide;
    aim(1, [.27 + .25 * smooth(2, 4, t), .91, .38], guide);
    aim(-1, [-.18, 1.08, .26], guide * .8);
  } },
  detector: { duration: 7, pose(t, aim, c) {
    const wave = gesture(t, 1.4, 4.7);
    c.head.rotation.y = -.40 * gesture(t, .4, 2) + .42 * gesture(t, 4.5, 6.5);
    aim(1, [.35 - .20 * smooth(2, 3.9, t), 1.24, .34 + .12 * smooth(2, 3.9, t)], wave);
  } },
  ticketBooth: { duration: 8, pose(t, aim, c) {
    const terminal = gesture(t, .5, 3.8), handover = gesture(t, 3.8, 6.6);
    c.head.rotation.x = .23 * terminal;
    c.chest.rotation.x = .11 * handover;
    aim(-1, [-.12, 1.12 - .035 * taps(t, 1.1, 5, .35), .32], terminal);
    aim(1, [.08, 1.13 + .09 * handover, .49], handover);
  } },
  helpDesk: { duration: 9, pose(t, aim, c) {
    const explain = gesture(t, .7, 3.8), point = gesture(t, 4, 7);
    c.head.rotation.y = .53 * point;
    c.chest.rotation.y = .15 * point;
    aim(-1, [-.13, 1.11 + .06 * taps(t, 1.2, 3, .59), .34], explain);
    aim(1, [.37 + .25 * point, 1.32, .23], point);
  } },
  driver: { duration: 9, seated: true, pose(t, aim, c) {
    const panel = gesture(t, 1, 5.4), check = gesture(t, 5.4, 8.4);
    c.chest.rotation.x = .17 * panel;
    c.head.rotation.x = .29 * panel;
    c.head.rotation.y = .38 * check;
    aim(-1, [-.17, .95, .44], .8 + .2 * panel);
    aim(1, [.10, .92 - .047 * taps(t, 2.1, 2, .65), .48], panel);
  } },
  expressDriver: { duration: 9, seated: true, pose(t, aim, c) {
    const panel = gesture(t, 1, 5.4), check = gesture(t, 5.4, 8.4);
    c.chest.rotation.x = .31 * panel;
    c.head.rotation.x = .31 * panel;
    c.head.rotation.y = .40 * check;
    aim(-1, [-.18, .93, .27], .85);
    aim(1, [.09, .95 - .04 * taps(t, 2.1, 2, .65), .65], panel);
  } },
  checkout: { duration: 8, pose(t, aim, c) {
    const scan = gesture(t, .7, 3.7), register = gesture(t, 3.6, 6.8);
    c.head.rotation.x = .29 * (scan + register);
    c.chest.rotation.x = .11 * scan;
    aim(1, [.37 - .22 * smooth(1.6, 2.8, t), 1.14, .54], scan);
    aim(-1, [.01, 1.16 - .038 * taps(t, 4.2, 4, .38), .45], register);
  } },
  counter: { duration: 8, pose(t, aim, c) {
    const serve = gesture(t, .6, 4.2), check = gesture(t, 4.4, 7);
    c.chest.rotation.x = .17 * serve;
    c.head.rotation.x = .19 * serve + .27 * check;
    aim(1, [.17, 1.14, .35 + .19 * smooth(1.7, 3.3, t)], serve);
    aim(-1, [-.13, 1.13 - .036 * taps(t, 5, 3, .41), .36], check);
  } },
  office: { duration: 8, seated: true, pose(t, aim, c) {
    const typing = gesture(t, .5, 6.9), mouse = gesture(t, 3.8, 6.5);
    c.head.rotation.x = .20 * typing;
    c.head.rotation.y = .22 * mouse - .16 * gesture(t, .5, 3.6);
    aim(-1, [-.08, .87 - .035 * taps(t, 1, 9, .49), .23], typing);
    aim(1, [.13 + .09 * mouse, .87 - .032 * taps(t, 1.16, 9, .49), .23 + .026 * mouse], typing);
  } },
  cabinet: { duration: 9, pose(t, aim, c) {
    const inspect = gesture(t, .6, 2.6), adjust = gesture(t, 2.6, 7.7);
    c.head.rotation.x = -.29 * inspect + .09 * adjust;
    c.chest.rotation.x = .11 * adjust;
    aim(1, [.18 + .04 * taps(t, 3.6, 4, .66), 1.27 + .04 * taps(t, 3.4, 4, .66), .37], adjust);
    aim(-1, [-.17, 1.41, .35], adjust);
  } },
  inspection: { duration: 9, pose(t, aim, c) {
    const inspect = gesture(t, .7, 4.1), check = gesture(t, 4.4, 7.8);
    c.head.rotation.x = .33 * inspect - .22 * check;
    c.head.rotation.y = .5 * check;
    aim(-1, [-.16, .99, .34], inspect);
    aim(1, [-.02, 1.02 + .045 * taps(t, 1.7, 3, .50), .34], inspect);
  } },
  bin: { duration: 5, pose(t, aim, c) {
    const wipe = gesture(t, 1, 4);
    c.chest.rotation.x = .45 * wipe;
    c.head.rotation.x = .25 * wipe;
    aim(1, [.15 + .15 * Math.sin((t - 1) * Math.PI * 2 / 1.3), .94, .49], wipe);
    aim(-1, [-.21, 1, .38], wipe);
  } },
  door: { duration: .9, pose(t, aim, c) {
    const push = smooth(0, .38, t) * (1 - smooth(.62, .9, t));
    c.chest.rotation.x = .16 * push;
    c.head.rotation.x = .13 * push;
    aim(1, [.16, 1.14, .46], push);
  } },
};

export function createStaffWorkPoser(character) {
  const { body, limbs } = character;
  const basePose = createSoftActivityPoser(character);
  const wrists = limbs.map(({ fore, wrist }) => {
    const target = new THREE.Object3D();
    target.position.copy(wrist);
    fore.add(target);
    return target;
  });
  return (clip, time) => {
    basePose(clip.seated ? 'sit' : 'wait', clip.seated ? 5 : 0, { seatHeight: .49 });
    body.position.set(0, 0, 0);
    character.head.rotation.set(0, 0, 0);
    character.chest.rotation.set(0, 0, 0);
    body.updateMatrixWorld(true);
    const rest = limbs.map((limb, i) => {
      const wrist = clip.seated ? wrists[i].getWorldPosition(new THREE.Vector3()) : relaxedArmTarget(character, limb);
      const shoulder = limb.arm.getWorldPosition(new THREE.Vector3());
      const axis = wrist.clone().sub(shoulder).normalize();
      const elbow = limb.fore.getWorldPosition(new THREE.Vector3()).sub(shoulder);
      return { wrist, bend: elbow.addScaledVector(axis, -elbow.dot(axis)).normalize() };
    });
    const targets = [];
    clip.pose(time, (side, point, amount) => targets.push({ side, point, amount }), character);
    body.updateMatrixWorld(true);
    for (const { side, point, amount } of targets) {
      if (amount === 0) continue;
      const i = limbs.findIndex(limb => limb.s === side);
      const { arm, fore } = limbs[i];
      const target = rest[i].wrist.lerp(new THREE.Vector3(...point), amount);
      const bend = rest[i].bend.lerp(new THREE.Vector3(side * .28, -1, -.22).normalize(), amount);
      solveLimb(arm, fore, wrists[i], target, bend);
    }
    body.updateMatrixWorld(true);
    body.skeleton.update();
    return wrists;
  };
}
