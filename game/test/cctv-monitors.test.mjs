import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  assignMonitorCctvs,
  buildCctvCatalog,
  buildSolidCellKeySet,
  cctvCameraPose,
  cctvFloorCode,
  MONITOR_WALL_PANES,
} from '../src/sim/monitors.ts'
import { useStore } from '../src/app/store.ts'

const loadDemo = (name) => {
  const raw = JSON.parse(readFileSync(new URL(`../src/data/${name}`, import.meta.url), 'utf8'))
  const s = raw.static ?? raw
  return {
    cells: s.cells ?? [],
    modules: s.modules ?? [],
    levelBase: raw.levelBase ?? 0,
    storeyHeight: raw.storeyHeight ?? 5,
  }
}

test('cctvCameraPose matches optical facing, downward pitch, and room storey across all 4 variants and rotations', () => {
  const expectedDirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]
  for (const variant of ['bullet', 'ptz', 'dome', 'post']) {
    const expectedPitch = variant === 'bullet' ? -0.21 : -0.28
    for (let rot = 0; rot < 4; rot++) {
      const mod = {
        id: `cam-${variant}-${rot}`,
        type: 'cctv',
        x: 10,
        y: 20,
        z: variant === 'post' ? 0 : -1,
        rot,
        ceilingAnchored: variant !== 'post',
        cfg: { variant },
      }
      const pose = cctvCameraPose(mod, [], [mod])
      const [fx, fy] = expectedDirs[rot]
      assert.ok(Math.abs(pose.pitch - expectedPitch) < 1e-6, `${variant} pitch`)
      assert.ok(Math.abs(pose.forward[0] - fx * Math.cos(-expectedPitch)) < 1e-5, `${variant} rot=${rot} fx`)
      assert.ok(Math.abs(pose.forward[1] - fy * Math.cos(-expectedPitch)) < 1e-5, `${variant} rot=${rot} fy`)
      assert.ok(Math.abs(pose.forward[2] - Math.sin(expectedPitch)) < 1e-5, `${variant} rot=${rot} fz`)
      assert.ok(Math.abs(pose.yaw - Math.atan2(fy, fx)) < 1e-6, `${variant} rot=${rot} yaw`)
      if (variant === 'post') {
        assert.equal(pose.storeyBandZ, 0)
        assert.equal(pose.floorCode, 'G')
        assert.ok(pose.eye[2] > 4.0 && pose.eye[2] < 4.7, 'post eye height near 4.4 m')
      } else {
        // Ceiling-anchored at z=-1 hangs under grade z=0 into the B1 concourse (-5..0).
        assert.equal(pose.storeyBandZ, -5)
        assert.equal(pose.floorCode, 'B1')
        assert.ok(pose.eye[2] < 0 && pose.eye[2] > -0.8, `${variant} eye clears ceiling below z=0`)
      }
    }
  }
})

test('cctvFloorCode formats underground, grade, and elevated levels', () => {
  assert.equal(cctvFloorCode(-20, 0, 5), 'B4')
  assert.equal(cctvFloorCode(-5, 0, 5), 'B1')
  assert.equal(cctvFloorCode(0, 0, 5), 'G')
  assert.equal(cctvFloorCode(5, 0, 5), 'F2')
  assert.equal(cctvFloorCode(10, 0, 5), 'F3')
})

test('sightline scoring ranks clear cameras ahead of wall-blocked cameras', () => {
  const blocked = { id: 'cam-blocked', type: 'cctv', x: 5, y: 5, z: -1, rot: 0, ceilingAnchored: true, cfg: { variant: 'bullet' } }
  const clear = { id: 'cam-clear', type: 'cctv', x: 10, y: 5, z: -1, rot: 0, ceilingAnchored: true, cfg: { variant: 'bullet' } }
  const cells = [{ x: 5, y: 4, z: -1, fill: 'solid' }]
  const solidKeys = buildSolidCellKeySet(cells)
  assert.equal(cctvCameraPose(blocked, cells, [blocked, clear], { solidKeys }).clearCells, 0)
  assert.equal(cctvCameraPose(clear, cells, [blocked, clear], { solidKeys }).clearCells, 3)

  const catalog = buildCctvCatalog({ cells, modules: [blocked, clear], levelBase: 0, storeyHeight: 5 })
  assert.equal(catalog[0].moduleId, 'cam-clear')
  assert.equal(catalog[1].moduleId, 'cam-blocked')
})

test('Zoo demo maps 35 distinct CCTVs across its 3 side-by-side monitor walls with zero duplication', () => {
  const zoo = loadDemo('demo-station.json')
  const { catalog, byMonitor } = assignMonitorCctvs(zoo)
  assert.equal(catalog.length, 35)

  const wallIds = ['monitor-wall-732', 'monitor-wall-733', 'monitor-wall-739']
  const seen = new Set()
  let standbyCount = 0
  for (const id of wallIds) {
    const assignment = byMonitor.get(id)
    assert.ok(assignment, `missing wall assignment ${id}`)
    assert.equal(assignment.mount, 'wall')
    assert.equal(assignment.slots.length, MONITOR_WALL_PANES)
    assert.equal(assignment.pageCount, 3)
    for (const slot of assignment.slots) {
      if (slot === null) standbyCount++
      else {
        assert.ok(!seen.has(slot.moduleId), `duplicate camera ${slot.moduleId} across adjacent walls`)
        seen.add(slot.moduleId)
      }
    }
  }
  assert.equal(seen.size, 35)
  assert.equal(standbyCount, 1)

  // Ceiling platform monitor prefers a same-storey platform camera.
  const ceil = byMonitor.get('monitor-ceiling-730')
  assert.ok(ceil)
  assert.equal(ceil.mount, 'ceiling')
  assert.equal(ceil.slots.length, 1)
  assert.ok(ceil.slots[0], 'ceiling monitor gets a camera')
  assert.equal(ceil.slots[0].storeyBandZ, -20)
})

test('Tanwei monitor wall interleaves multiple storeys and cycles cleanly through all camera pages', () => {
  const tanwei = loadDemo('tanwei-station.json')
  const page0 = assignMonitorCctvs(tanwei).byMonitor.get('monitor-wall-9637')
  assert.ok(page0)
  assert.equal(page0.page, 0)
  assert.equal(page0.pageCount, 3)
  const bands = new Set(page0.slots.filter(Boolean).map((s) => s.storeyBandZ))
  assert.ok(bands.size >= 2, `expected multi-storey coverage on single wall, got ${[...bands]}`)

  const page1 = assignMonitorCctvs(tanwei, new Map([['monitor-wall-9637', 1]])).byMonitor.get('monitor-wall-9637')
  assert.ok(page1)
  assert.equal(page1.page, 1)
  assert.notEqual(page1.slots[0]?.moduleId, page0.slots[0]?.moduleId)
})

test('Tianhe Park assigns 72 unique cameras across its 6 monitor walls', () => {
  const tianhe = loadDemo('tianhe-station.json')
  const { byMonitor } = assignMonitorCctvs(tianhe)
  const walls = [...byMonitor.values()].filter((a) => a.mount === 'wall')
  assert.equal(walls.length, 6)
  const unique = new Set()
  for (const w of walls) {
    for (const slot of w.slots) {
      assert.ok(slot !== null)
      unique.add(slot.moduleId)
    }
  }
  assert.equal(unique.size, 72)
})

test('empty-CCTV station assigns standby slots cleanly without errors', () => {
  const data = {
    cells: [],
    modules: [{ id: 'm1', type: 'monitor', x: 0, y: 0, z: 0, rot: 0, w: 3, cfg: { mount: 'wall' } }],
    levelBase: 0,
    storeyHeight: 5,
  }
  const { catalog, byMonitor } = assignMonitorCctvs(data)
  assert.equal(catalog.length, 0)
  const a = byMonitor.get('m1')
  assert.ok(a)
  assert.equal(a.pageCount, 1)
  assert.ok(a.slots.every((s) => s === null))
})

test('ViewSlice viewCctv / endCctvView / cycleMonitorPage / refreshMonitors preserve view state cleanly', () => {
  const st = useStore.getState()
  st.setHideUI(false)
  st.setAutoCeiling(true)
  st.setOrtho(true)

  st.viewCctv('cctv-335')
  let cur = useStore.getState()
  assert.equal(cur.cctvViewId, 'cctv-335')
  assert.equal(cur.followAgentId, null)
  assert.equal(cur.hideUI, true)
  assert.equal(cur.autoCeiling, false)
  assert.equal(cur.ortho, false)

  cur.endCctvView()
  cur = useStore.getState()
  assert.equal(cur.cctvViewId, null)
  assert.equal(cur.hideUI, false)
  assert.equal(cur.autoCeiling, true)
  assert.equal(cur.ortho, true)

  const beforeSeq = cur.monitorRefreshSeq
  cur.cycleMonitorPage('monitor-wall-732', 1)
  cur.refreshMonitors()
  cur = useStore.getState()
  assert.equal(cur.monitorPages['monitor-wall-732'], 1)
  assert.equal(cur.monitorRefreshSeq, beforeSeq + 1)
})
