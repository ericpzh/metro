import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {solveLimb} from '../src/animation/interactions.js';
import {createInteractionEquipment} from '../src/interaction-equipment.js';

test('limb contact preserves lengths and reaches reachable targets',()=>{
 const root=new THREE.Bone(),mid=new THREE.Bone(),end=new THREE.Bone();root.add(mid);mid.add(end);mid.position.y=-.3;end.position.y=-.25;
 const parent=new THREE.Group();parent.rotation.y=.6;parent.scale.setScalar(.8);parent.add(root);
 const target=new THREE.Vector3(.17,-.2,.15);solveLimb(root,mid,end,target,new THREE.Vector3(1,0,0));
 assert(end.getWorldPosition(new THREE.Vector3()).distanceTo(target)<1e-6);
 assert.equal(mid.position.length(),.3);assert.equal(end.position.length(),.25);
 solveLimb(root,mid,end,new THREE.Vector3(4,3,2),new THREE.Vector3(1,0,0));
 assert(root.matrixWorld.elements.every(Number.isFinite));assert(end.getWorldPosition(new THREE.Vector3()).length()<=.4401);
});

test('lift interaction equipment uses the glass elevator with animated landing and cabin doors',()=>{
 const prevDoc=globalThis.document;
 const noop=()=>{};
 const ctx2d=()=>new Proxy({measureText:t=>({width:String(t).length*8}),createLinearGradient:()=>({addColorStop:noop}),createRadialGradient:()=>({addColorStop:noop})},{get:(o,k)=>k in o?o[k]:noop});
 globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>ctx2d()})};
 try{
  const scene=new THREE.Scene();
  const eq=createInteractionEquipment(scene);
  eq.select('lift');
  const landingLeaves=[],cabinLeaves=[];
  let shaftGlass=0,cabinGlass=0,steelPanels=0,previewArrows=0;
  eq.root.traverse(n=>{
   if(!n.isMesh||!n.visible)return;
   if(n.name==='landing-door-leaf')landingLeaves.push(n);
   if(n.name==='cabin-door-leaf')cabinLeaves.push(n);
   if(n.name==='shaft-glass')shaftGlass++;
   if(n.name==='cabin-glass')cabinGlass++;
   if(n.name==='lift-steel-panel')steelPanels++;
   if(n.name==='preview-direction-arrow')previewArrows++;
  });
  assert.equal(landingLeaves.length,4,'expected 4 visible telescoping landing glass door leaves');
  assert.equal(cabinLeaves.length,4,'expected 4 visible telescoping cabin glass door leaves');
  assert(shaftGlass>0&&cabinGlass>0,'expected glazed shaft and cabin glass panes');
  assert.equal(steelPanels,0,'steel shaft cladding should not be used for the lift preview');
  assert.equal(previewArrows,0,'placement preview arrow should not appear in the model studio');

  const minInnerGap=leaves=>{
   eq.root.updateMatrixWorld(true);
   const xs=leaves.map(l=>Math.abs(l.getWorldPosition(new THREE.Vector3()).x));
   return Math.min(...xs);
  };
  eq.update('lift',0);
  const openLanding=minInnerGap(landingLeaves),openCabin=minInnerGap(cabinLeaves);
  eq.update('lift',5.4);
  const closedLanding=minInnerGap(landingLeaves),closedCabin=minInnerGap(cabinLeaves);
  eq.update('lift',9.0);
  const reopenLanding=minInnerGap(landingLeaves),reopenCabin=minInnerGap(cabinLeaves);

  assert(openLanding>closedLanding+.35,'landing doors should open widely at t = 0');
  assert(openCabin>closedCabin+.35,'cabin doors should open widely at t = 0');
  assert(closedLanding<.22&&closedCabin<.22,'landing and cabin inner door leaves should meet at center when closed');
  assert(Math.abs(reopenLanding-openLanding)<1e-4&&Math.abs(reopenCabin-openCabin)<1e-4,'doors should reopen cleanly by t = 9');
 }finally{
  globalThis.document=prevDoc;
 }
});
