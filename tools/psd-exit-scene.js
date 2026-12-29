import * as THREE from 'three'
import { buildStudioPsd } from '../model/src/trains/psd.js'
import { createModelMaterials } from '../game/src/render/models/PieceBuilder.ts'
import { blenderExitStore, tryBuildBlenderExitShell } from '../game/src/render/blenderExits.ts'
import { exitHeaderCanvas } from '../game/src/render/models/pieces/ExitModel.ts'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setSize(1440, 900)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
const scene = new THREE.Scene()
scene.background = new THREE.Color(0xe2e8ed)
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture
scene.environmentIntensity = .7
const key = new THREE.DirectionalLight(0xfff6ed, 2.1)
key.position.set(-6, 10, -7)
key.castShadow = true
key.shadow.mapSize.set(2048, 2048)
Object.assign(key.shadow.camera, {left:-8, right:8, top:8, bottom:-8, near:1, far:32})
key.shadow.camera.updateProjectionMatrix()
key.shadow.normalBias = .005
key.shadow.bias = -.0002
key.shadow.radius = 3
scene.add(key, new THREE.HemisphereLight(0xffffff, 0xc4ceda, 1.1))
const camera = new THREE.PerspectiveCamera(36, 1.6, .05, 160)
const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({color: 0x8695a2}))
floor.rotation.x = -Math.PI / 2
floor.receiveShadow = true
scene.add(floor)
const models = new Map()
window.capture = async name => {
  const [mode, pose] = name.split('-')
  let root
  if (mode === 'full' || mode === 'half') {
    if (!models.has(mode)) models.set(mode, buildStudioPsd({mode, batch:false}))
    const psd = models.get(mode)
    root = psd.root
    psd.setPose({closed:0, opening:.5, open:1}[pose])
    psd.setWarning(pose === 'opening' ? 'opening' : 'off', .05)
    root.updateMatrixWorld(true)
    const centres = psd.psdGroup.children.filter(o => o.name === 'psd-door-glass')
      .map(o => o.getWorldPosition(new THREE.Vector3())).sort((a,b) => a.x-b.x)
    const center = centres[centres.length / 2].clone().lerp(centres[centres.length / 2 - 1], .5)
    const full = mode === 'full'
    center.y = full ? 2.07 : 1.36
    floor.position.y = .615
    const side = pose === 'opening' ? 1 : -1
    camera.position.copy(center).add(new THREE.Vector3(full ? 1.75 : 1.15, full ? .64 : .75, side * (full ? 5.95 : 3.75)))
    camera.lookAt(center)
  } else {
    const covered = name !== 'exit-uncovered-3'
    const bays = covered ? 2 : 3
    const cityStyle = name === 'city-exit-shenzhen' ? 'shenzhen' : 'guangzhou'
    await blenderExitStore.ensurePart('high', name, bays)
    root = tryBuildBlenderExitShell({
      ctx: {mats:createModelMaterials(), owned:[]}, cityStyle, covered, bays,
      targetCentreX:0, targetWidth:bays+2, lengthScale:1, detail:'high',
      bindHeaderTexture(w,h) {
        const map = new THREE.CanvasTexture(exitHeaderCanvas('体育西路', 'A', 'Tiyu Xilu', Math.round(96*w/h), {cityStyle}, 2))
        map.colorSpace = THREE.SRGBColorSpace
        return map
      }
    })
    if (root?.userData.blenderExitSlug !== name) throw Error('Missing ' + name)
    root.rotation.x = -Math.PI/2
    root.traverse(o => {
      if (o.isMesh) o.castShadow = !o.material.transparent
    })
    floor.position.y = -.015
    camera.position.set(covered ? 6 : 7.6, covered ? 4.5 : 7.5, covered ? -11 : -9)
    camera.lookAt(0, covered ? 2.12 : .55, .9)
  }
  scene.add(root)
  let triangles = 0
  root.traverse(o => {if (o.isMesh) triangles += (o.geometry.index ?? o.geometry.attributes.position).count / 3})
  renderer.render(scene, camera)
  scene.remove(root)
  return { triangles, image:renderer.domElement.toDataURL() }
}
