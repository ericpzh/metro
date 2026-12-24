import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { ANIME_META as meta } from '../src/render/animeCrowdMeta.ts'
import { parseAnimeMeshPack } from '../src/render/animeCrowdAssets.ts'
import {
  passengerBody,
  passengerMesh,
  PASSENGER_HAS_LOW_DETAIL,
  PASSENGER_HAS_BALANCED_DETAIL,
  PASSENGER_LOW_TRIANGLES,
  PASSENGER_BALANCED_TRIANGLES,
  PASSENGER_FULL_TRIANGLES,
  passengerAppearance,
} from '../src/render/passengerModel.ts'
import { CrowdSystem } from '../src/render/scene/systems/CrowdSystem.ts'
import {
  HUMAN_LOD_DROP_FRAC,
  HUMAN_LOD_PROMOTE_FRAC,
  readHumanLodCamera,
  useFarHumanLod,
} from '../src/render/humanLod.ts'

const CROWD_DIR = new URL('../public/anime-crowd/', import.meta.url)
const triangles = geometry => (geometry.index?.count ?? geometry.getAttribute('position').count) / 3

function crowdFixture(quality = 'high', toggles = {}) {
  const ctx = {
    scene: new THREE.Scene(),
    mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: false, hideUI: false,
    stateIntervalMs: 1000, detailEnabled: true, graphicsQuality: quality, ...toggles,
  }
  const crowd = new CrowdSystem(ctx)
  crowd.setAgents(new Float32Array([
    0, 0, 0, 0, 0, 3,
    10, 4, 0, 0, 0, 7,
    20, 0, -4, 0, 0, 11,
  ]), 3, 1000)
  crowd.renderAgents(ctx.lastStateTime + 500)
  return { ctx, crowd }
}

function levels(mesh) {
  const level = mesh.geometry.getAttribute('passengerLevel')
  return Array.from({ length: mesh.count }, (_, slot) => level.getX(slot))
}

function cleanup({ ctx, crowd }) {
  crowd.dispose()
  ctx.mats.blob.dispose()
}

test('all 3 independent LOD tiers obey strict triangle budgets (Low <= 10% of High) across outfits, hairs, bags, and staff', () => {
  assert.equal(PASSENGER_HAS_LOW_DETAIL, true)
  assert.equal(PASSENGER_HAS_BALANCED_DETAIL, true)
  assert.ok(PASSENGER_LOW_TRIANGLES <= Math.floor(PASSENGER_FULL_TRIANGLES * 0.10),
    `Low ${PASSENGER_LOW_TRIANGLES} vs High ${PASSENGER_FULL_TRIANGLES}`)
  assert.ok(PASSENGER_LOW_TRIANGLES < PASSENGER_BALANCED_TRIANGLES && PASSENGER_BALANCED_TRIANGLES < PASSENGER_FULL_TRIANGLES)

  for (const o of meta.outfits) {
    assert.ok(o.lowTriangles > 0 && o.lowTriangles <= Math.floor(o.highTriangles * 0.10),
      `${o.body}/${o.outfitId}: low ${o.lowTriangles} > 10% of ${o.highTriangles}`)
    assert.ok(o.balancedTriangles > o.lowTriangles && o.balancedTriangles < o.highTriangles)
  }
  for (const h of meta.hairs) {
    assert.ok(h.lowTriangles > 0 && h.lowTriangles <= Math.floor(h.highTriangles * 0.10),
      `hair ${h.body}/${h.code}: low ${h.lowTriangles} > 10% of ${h.highTriangles}`)
  }
  for (const b of meta.bagMeshes) {
    assert.ok(b.lowTriangles > 0 && b.lowTriangles <= Math.floor(b.highTriangles * 0.10),
      `bag ${b.body}/${b.bagId}: low ${b.lowTriangles} > 10% of ${b.highTriangles}`)
  }
})

test('Low topology never webs arms to legs or left arm to right arm', () => {
  const [outfits] = parseAnimeMeshPack(readFileSync(new URL(meta.tiers.low.crowdFile, CROWD_DIR)))
  const limbGroup = bone => {
    if (bone >= 5 && bone <= 7) return 1
    if (bone >= 8 && bone <= 10) return 2
    if ((bone >= 11 && bone <= 14) || (bone >= 22 && bone <= 35)) return 3
    if ((bone >= 15 && bone <= 18) || (bone >= 36 && bone <= 49)) return 4
    return 0
  }
  const domBone = globalVert => {
    const o = globalVert * 16
    const b0 = outfits.vertices[o + 11] & 63
    const b1 = outfits.vertices[o + 11] >> 6
    const b2 = outfits.vertices[o + 12] & 63
    const b3 = outfits.vertices[o + 12] >> 6
    const w0 = outfits.vertices[o + 13] & 127
    const w1 = outfits.vertices[o + 13] >> 7
    const w2 = outfits.vertices[o + 14] & 127
    const w3 = outfits.vertices[o + 14] >> 7
    const bs = [b0, b1, b2, b3], ws = [w0, w1, w2, w3]
    let best = 0
    for (let k = 1; k < 4; k++) if (ws[k] > ws[best]) best = k
    return bs[best]
  }
  let cursor = 0
  for (let p = 0; p < outfits.partCount; p++) {
    const vOff = outfits.partVertexOffsets[p]
    const count = outfits.partTriangleCounts[p] * 3
    for (let i = 0; i < count; i += 3) {
      const gs = [
        limbGroup(domBone(vOff + outfits.indices[cursor + i])),
        limbGroup(domBone(vOff + outfits.indices[cursor + i + 1])),
        limbGroup(domBone(vOff + outfits.indices[cursor + i + 2])),
      ]
      const hasL = gs.includes(3), hasR = gs.includes(4), hasLeg = gs.includes(1) || gs.includes(2)
      assert.equal(hasL && hasR, false, `part ${p}: Low triangle bridges left and right arms`)
      assert.equal((hasL || hasR) && hasLeg, false, `part ${p}: Low triangle bridges arm and leg`)
    }
    cursor += count
  }
})

test('High, Balanced, and Low bodies expose exact tier triangle budgets and opaque materials', () => {
  const full = passengerBody('high'), balanced = passengerBody('balanced'), low = passengerBody('low')
  try {
    assert.equal(triangles(full), PASSENGER_FULL_TRIANGLES)
    assert.equal(triangles(balanced), PASSENGER_BALANCED_TRIANGLES)
    assert.equal(triangles(low), PASSENGER_LOW_TRIANGLES)
  } finally {
    full.dispose(); balanced.dispose(); low.dispose()
  }
  const mHigh = passengerMesh(8, 'high'), mLow = passengerMesh(8, 'low')
  try {
    assert.notEqual(mHigh.material.customProgramCacheKey(), mLow.material.customProgramCacheKey())
    for (const m of [mHigh, mLow]) {
      assert.equal(m.material.opacity, 1)
      assert.equal(m.material.transparent, false)
      assert.equal(m.material.depthWrite, true)
    }
  } finally {
    mHigh.userData.disposePassenger()
    for (const m of [mHigh, mLow]) { m.geometry.dispose(); m.material.dispose(); m.dispose() }
  }
})

test('CrowdSystem loads only the active tier across body/hair/bag draws and disposes cleanly on switchDetail', () => {
  for (const [quality, expectedTris] of [
    ['high', PASSENGER_FULL_TRIANGLES],
    ['balanced', PASSENGER_BALANCED_TRIANGLES],
    ['low', PASSENGER_LOW_TRIANGLES],
  ]) {
    const single = crowdFixture(quality)
    try {
      assert.equal(triangles(single.crowd.agents.geometry), expectedTris)
      assert.equal(single.crowd.agents.count, 2)
      assert.equal(single.crowd.agentHairs.count, 2)
      assert.deepEqual(levels(single.crowd.agents), [0, 0])
    } finally { cleanup(single) }

    const ghosted = crowdFixture(quality, { ghost: true })
    try {
      assert.equal(ghosted.crowd.agents.count, 3)
      assert.equal(ghosted.crowd.agentHairs.count, 3)
      assert.deepEqual(levels(ghosted.crowd.agents), [0, 0, -5])
      assert.equal(ghosted.crowd.agents.geometry.getAttribute('passengerOutfit').getX(2), passengerAppearance(11)[0])
    } finally { cleanup(ghosted) }
  }

  const fixture = crowdFixture('high', { ghost: true })
  const { ctx, crowd } = fixture
  try {
    const oldBody = crowd.agents, oldHair = crowd.agentHairs, oldBag = crowd.agentBags
    let disposed = 0
    for (const m of [oldBody, oldHair, oldBag]) {
      m.geometry.addEventListener('dispose', () => disposed++)
      m.material.addEventListener('dispose', () => disposed++)
    }
    ctx.graphicsQuality = 'balanced'
    crowd.switchDetail('balanced')
    crowd.renderAgents(ctx.lastStateTime + 600)
    assert.equal(disposed, 6, 'all 3 modular meshes + materials dispose on tier switch')
    assert.equal(triangles(crowd.agents.geometry), PASSENGER_BALANCED_TRIANGLES)
    assert.equal(crowd.agents.count, 3)

    ctx.graphicsQuality = 'low'
    crowd.switchDetail('low')
    crowd.renderAgents(ctx.lastStateTime + 700)
    assert.equal(triangles(crowd.agents.geometry), PASSENGER_LOW_TRIANGLES)
    assert.equal(crowd.agents.count, 3)
    assert.ok(crowd.clipMaterials().includes(crowd.agents.material))
    assert.ok(crowd.clipMaterials().includes(crowd.agentHairs.material))
    assert.ok(crowd.clipMaterials().includes(crowd.agentBags.material))
    assert.equal(crowd.farAgents, null, 'Low quality does not allocate a duplicate far pool')
    assert.equal(crowd.farAgentHairs, null)
  } finally { cleanup(fixture) }
})

test('distance LOD partitions near vs far humans with hysteresis, drops far bags, and forces far on other-level ghosts', () => {
  const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 500)
  cam.position.set(0, -15, 6)
  cam.lookAt(0, 0, 0)
  cam.updateMatrixWorld(true)
  cam.updateProjectionMatrix()

  // Unit policy checks: ~16 m & ~35 m are near, ~75 m is far, ~51 m sits inside the hysteresis band.
  const lodCam = readHumanLodCamera(cam)
  assert.equal(useFarHumanLod('high', lodCam, 0, 0, 0, false, false), false)
  assert.equal(useFarHumanLod('high', lodCam, 0, 20, 0, false, false), false, '35 m concourse view stays near')
  assert.equal(useFarHumanLod('high', lodCam, 0, 60, 0, false, false), true)
  assert.equal(useFarHumanLod('high', lodCam, 0, 36, 0, false, false), false, '51 m stays near when previously near')
  assert.equal(useFarHumanLod('high', lodCam, 0, 36, 0, false, true), true, '51 m stays far when previously far')
  assert.equal(useFarHumanLod('high', lodCam, 0, 0, 0, true, false), true, 'ghosted other-level forces far even close')
  assert.equal(useFarHumanLod('low', lodCam, 0, 100, 0, false, false), false, 'low quality stays in primary pool')
  assert.ok(HUMAN_LOD_DROP_FRAC < HUMAN_LOD_PROMOTE_FRAC)

  // Orthographic camera checks.
  const ortho = new THREE.OrthographicCamera(-50, 50, 30, -30, 0.1, 500)
  ortho.position.set(0, -20, 20)
  ortho.lookAt(0, 0, 0)
  ortho.updateMatrixWorld(true)
  ortho.zoom = 1 // span = 60 m -> hFrac = 1.7 / 60 = 0.0283 -> far
  assert.equal(useFarHumanLod('high', readHumanLodCamera(ortho), 0, 0, 0, false, false), true)
  ortho.zoom = 2 // span = 30 m -> hFrac = 1.7 / 30 = 0.0567 -> near
  assert.equal(useFarHumanLod('high', readHumanLodCamera(ortho), 0, 0, 0, false, true), false)

  // End-to-end CrowdSystem partitioning:
  // id 3 at (0, 36, 0) -> dist ~51.4 m (inside hysteresis band: starts near High)
  // id 7 at (0, 60, 0) -> dist ~75.2 m (far Low, bag dropped)
  // id 11 at (0, 0, -4) -> dist ~18.0 m, other-level ghost (far Low)
  const ctx = {
    scene: new THREE.Scene(),
    mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: true, hideUI: false,
    stateIntervalMs: 1000, detailEnabled: true, graphicsQuality: 'high',
    lastStateTime: 1000,
  }
  const crowd = new CrowdSystem(ctx)
  try {
    assert.ok(crowd.farAgents && crowd.farAgentHairs, 'High quality allocates Low far pool')
    assert.equal(triangles(crowd.farAgents.geometry), PASSENGER_LOW_TRIANGLES)
    assert.ok(crowd.clipMaterials().includes(crowd.farAgents.material))
    assert.ok(crowd.clipMaterials().includes(crowd.farAgentHairs.material))

    crowd.setAgents(new Float32Array([
      0, 36, 0, 0, 0, 3,
      0, 60, 0, 0, 0, 7,
      0, 0, -4, 0, 0, 11,
    ]), 3, 1000)
    crowd.renderAgents(1500, cam, true)
    assert.equal(crowd.agents.count, 1, 'near/hysteresis passenger stays in High')
    assert.equal(crowd.agentHairs.count, 1)
    assert.equal(crowd.farAgents.count, 2, 'far passenger + ghosted other-level passenger route to Low')
    assert.equal(crowd.farAgentHairs.count, 2)
    assert.ok(crowd.agentBags.count <= 1, 'far passengers never submit bags')

    // Auxiliary CCTV capture from a distant camera must NOT poison main-camera LOD hysteresis
    // or leave stale CCTV buffers when paused (`force = false`).
    crowd.setPlaying(false, 1500)
    crowd.renderAgents(1500, cam, true)
    const cctvCam = new THREE.PerspectiveCamera(70, 1, 0.1, 200)
    cctvCam.position.set(0, -100, 20)
    cctvCam.lookAt(0, 36, 0)
    cctvCam.updateMatrixWorld(true)
    cctvCam.updateProjectionMatrix()
    crowd.renderAgents(1500, cctvCam, true, true)
    assert.equal(crowd.agents.count, 0, 'aux CCTV capture uses Low pool')
    crowd.renderAgents(1500, cam, false)
    assert.equal(crowd.agents.count, 1, 'paused main camera re-packs and keeps High LOD after CCTV capture')
    assert.equal(crowd.farAgents.count, 2)

    // Staff distance LOD: 1 near staff + 1 far staff.
    crowd.staff.setRoster([
      { id: 'near-sec', role: 'security', x: 0, y: 0, z: 1, yaw: 0, seated: false },
      { id: 'far-sec', role: 'security', x: 0, y: 65, z: 1, yaw: 0, seated: false },
    ])
    crowd.staff.render(1, false, null, cam)
    const staffMeshes = ctx.scene.children.filter(c => c.userData?.stationStaff && c.name === 'station-staff-security')
    assert.equal(staffMeshes.length, 2, 'staff splits into near High and far Low instanced draws')
    assert.deepEqual(staffMeshes.map(m => m.count).sort((a, b) => a - b), [1, 1])
  } finally {
    cleanup({ ctx, crowd })
  }
})
