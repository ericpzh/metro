import * as THREE from 'three';
import { AnimeCharacterRig, AnimePeopleAssetStore } from '../anime-people/loader.js';
import { generateAnimePerson } from '../anime-people/generator.js';
import { driverMotion, crewHingeAxis, crewHingeOffset, CREW_RETURN_SHARE } from '../../../game/src/render/driverMotion.ts';
import { crewHinges } from '../../../game/src/render/crewHinges.ts';

export function stationDriverProgress(phase, fraction) {
  switch (phase) {
    case 'berth-hold': return fraction;
    case 'opening': case 'boarding': case 'closing-warn': case 'closing': return 1;
    case 'depart-hold': return Math.max(0, 1 - fraction / CREW_RETURN_SHARE);
    default: return 0;
  }
}

// Bind once at the berth, before the assembly moves. The GLBs are Y-up with
// the platform on -Z. D has two single leaves outside the passenger clips.
export function bindDriverCab(root, width, stock) {
  const panels = [];
  let seat;
  root.traverse(node => {
    if (node.name.startsWith('cabin-door-leaf-warnings') &&
        /^TrainDCab(LeadDoor1[23]|TrailDoor0[01])$/.test(node.parent?.name)) node.visible = false;
    if (node.name === 'driver-cab-seat') {
      const center = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
      if (!seat || center.x > seat.x) seat = center;
    }
    const express = /^TrainDCab(LeadDoor1[23]|TrailDoor0[01])$/.test(node.name);
    if (!express && !/^metro-crew-door-(plus|minus)$/.test(node.name)) return;
    const box = new THREE.Box3().setFromObject(node);
    panels.push({ node, box, express });
  });
  if (!seat || !panels.length) return null;
  seat.y -= .427;
  const steel = new THREE.MeshStandardMaterial({ color: 0x87939c, metalness: .62, roughness: .35 });
  const cover = new THREE.MeshStandardMaterial({ color: 0xc2c9cc, metalness: .32, roughness: .42 });
  const white = new THREE.MeshStandardMaterial({ color: 0xececeb, roughness: .59 });
  for (const panel of panels) {
    const { node, box } = panel;
    const center = box.getCenter(new THREE.Vector3());
    panel.side = center.z < 0 ? 1 : -1;
    panel.x = center.x;
    panel.nose = center.x < 0 ? -1 : 1;
    panel.hinge = new THREE.Group();
    panel.hinge.name = 'CrewHinge';
    panel.closedZ = -panel.side * crewHingeAxis(panel.express, Math.abs(center.z));
    const edge = panel.nose > 0 ? box.min.x : box.max.x;
    panel.hinge.position.set(edge + panel.nose * crewHingeOffset(), center.y, panel.closedZ);
    root.add(panel.hinge);
    panel.hinge.attach(node);
    panel.hardware = crewHinges(panel.express, panel.side, steel, panel.express || stock === 'L' ? white : cover);
    panel.hardware.frame.scale.x = panel.nose;
    panel.hardware.frame.position.set(panel.hinge.position.x, 0, panel.closedZ);
    panel.hardware.frame.rotation.x = -Math.PI / 2;
    panel.hardware.bindPivot(delta => {
      const shift = panel.side * delta;
      panel.closedZ += shift;
      panel.hinge.position.z += shift;
      panel.hardware.frame.position.z += shift;
      node.position.z -= shift;
    });
    root.add(panel.hardware.frame);
  }
  // Prefer the leading cab for a consist. A standalone rear module can
  // still demonstrate the same door cycle in its own nose coordinates.
  panels.sort((a, b) => b.nose - a.nose);
  return { seat, panels, halfWidth: width / 2 };
}

export class StudioDriver {
  constructor() {
    this.store = new AnimePeopleAssetStore('./anime-people/');
    this.rig = new AnimeCharacterRig(this.store);
    this.rig.setShowOutline(false);
    this.rig.root.visible = false;
    this.versions = import.meta.env?.VITE_STUDIO_HOSTED === '1'
      ? fetch('./r2-versions.json').then(r => r.json()).catch(() => null) : null;
  }

  async dress(city) {
    if (city === this.city) return;
    this.city = city;
    this.store.setVersions(await this.versions);
    const manifest = await this.store.loadManifest();
    if (city !== this.city) return;
    await this.rig.applySpec(generateAnimePerson(manifest, { type: 'staff', city, role: 'driver', seed: 17 }));
    if (this.lastPose) this.pose(...this.lastPose);
  }

  pose(cab, phase, fraction, bank, time) {
    const rig = this.rig;
    this.lastPose = cab ? [cab, phase, fraction, bank, time] : null;
    rig.root.visible = Boolean(cab && phase !== 'idle' && phase !== 'done' && rig.currentSpec);
    if (!cab) return;
    const side = bank === 'minus' ? -1 : 1;
    const panel = cab.panels.find(p => p.side === side);
    if (!panel) return;
    const { seat } = cab;
    const p = driverMotion(stationDriverProgress(phase, fraction), phase === 'depart-hold',
      panel.express, side, panel.nose * seat.x, -seat.z, seat.y, panel.nose * panel.x, cab.halfWidth);
    for (const leaf of cab.panels) {
      leaf.hinge.position.z = leaf.closedZ + (leaf === panel ? side * p.pull : 0);
      leaf.hinge.rotation.y = leaf === panel ? -panel.nose * side * p.swing : 0;
      leaf.hardware.pose(leaf === panel ? p.pull : 0, leaf === panel ? p.swing : 0);
    }
    if (!rig.root.visible) return;
    rig.root.position.set(panel.nose * p.x, p.z, -p.y);
    rig.root.rotation.y = panel.nose * Math.PI / 2 + panel.nose * p.yaw;
    if (p.doorTime >= 0) {
      rig.sampleClip('Wait', 0, { mode: 'staff-work', task: 'door', time: p.doorTime });
      return;
    }
    if (p.rise < 1) {
      rig.sampleClip('Sit', 5, { mode: 'staff-work', task: panel.express ? 'expressDriver' : 'driver', time });
      if (p.rise === 0) return;
      this.seated ??= rig.bones.map(() => new THREE.Object3D());
      rig.bones.forEach((bone, i) => {
        this.seated[i].position.copy(bone.position);
        this.seated[i].quaternion.copy(bone.quaternion);
      });
    }
    rig.sampleClip('Walk', 0, { amount: 0, walkWeight: p.gait, walkTime: p.distance / 1.15 });
    if (p.rise < 1) rig.bones.forEach((bone, i) => {
      bone.position.lerp(this.seated[i].position, 1 - p.rise);
      bone.quaternion.slerp(this.seated[i].quaternion, 1 - p.rise);
    });
  }
}
