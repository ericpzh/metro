import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Canvas, ImageData, createCanvas } from '@napi-rs/canvas'
import validator from 'gltf-validator'

const DETAIL = process.env.METRO_MODEL_DETAIL || 'high'
const IS_HIGH = DETAIL === 'high'

// The 固定设施 (fixture) family: seating, desks, screening and plant-room pieces the
// station palette offers. Each asset is the game's own module builder output for
// one module placed at a stable local origin:
//
//   bench-office-1   office chair        (BenchModel → OfficeChair)
//   bench-seat-1     backed 1 m seat
//   bench-perforated-1/2  punched stainless seating, 1 m / 2 m
//   bench-steel-1/2  stainless platform bench, 1 m / 2 m
//   bench-wood-1/2   timber slat bench, 1 m / 2 m
//   desk             control-room desk with its chair
//   desk-screening   long baggage inspection desk with an operator chair
//   xray-scanner     baggage conveyor and tunnel
//   metal-detector   walk-through detector arch
//   ac-unit          floor-standing chiller
//   vent             flush ceiling grille
//   electrical-cabinet  switchgear, regulated power, automation and distribution
//
// `bench-seat-2` is already shipped as Bench.prefab by the batch-1 bench row;
// this family deliberately does not redefine it.
//
// Seed the shared palette so repeated exports are byte-identical.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0
    let t = seed
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
Math.random = seeded(0x9e3779b9)

// The palette prints its canvas textures through the DOM. Same adapter as
// export-bench/bin/shelf: shadow `data` or GLTFExporter treats every canvas as
// a DataTexture and writes transparent black.
let canvasEncodeQueue = Promise.resolve()
globalThis.HTMLCanvasElement = Canvas
globalThis.ImageData = ImageData
globalThis.document = {
  createElement(name) {
    assert.equal(name, 'canvas')
    const canvas = createCanvas(1, 1)
    Object.defineProperty(canvas, 'data', { value: undefined })
    canvas.toBlob = (callback, mime) => {
      canvasEncodeQueue = canvasEncodeQueue.then(async () => {
        const bytes = await canvas.encode(mime === 'image/jpeg' ? 'jpeg' : 'png')
        callback(new Blob([bytes], { type: mime }))
      })
    }
    return canvas
  },
}

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(result => {
      this.result = result
      this.onloadend?.()
    })
  }
}

const gameRequire = createRequire(new URL('../../game/package.json', import.meta.url))
const THREE = await import(new URL('../../game/node_modules/three/build/three.module.js', import.meta.url).href)
const { GLTFExporter } = await import(pathToFileURL(gameRequire.resolve('three/addons/exporters/GLTFExporter.js')).href)
// Imported after the seeded Math.random so the palette's brushed-steel grain is
// identical in every run.
const { createModelMaterials } = await import('../../game/src/render/models/PieceBuilder.ts')
const { createModule } = await import('../../game/src/build/model/Equipment.ts')
const { buildModule } = await import('../../game/src/render/models.ts')
const { benchSpec } = await import('../../game/src/sim/benches.ts')
const { VENT_DEPTH, VENT_WIDTH } = await import('../../game/src/sim/vents.ts')
const { moduleFootprint } = await import('../../game/src/sim/placement.ts')
const { ELECTRICAL_CABINET_VARIANTS, electricalCabinetPaletteId } = await import('../../game/src/sim/electricalCabinets.ts')

const cabinetModels = ELECTRICAL_CABINET_VARIANTS.map(style => {
  const variant = style === 'switchgear' ? null : style
  return {
    paletteId: electricalCabinetPaletteId(style),
    prefab: 'ElectricalCabinet' + (variant ? variant[0].toUpperCase() + variant.slice(1) : ''),
    id: 'station.electrical-cabinet.' + (variant ?? 'standard'),
    variant, style, cells: 3, facade: 'local -y (doors, meters and breakers on -y)',
    size: [2.92, .891, 2.20],
    source: 'game/src/render/models/pieces/ElectricalCabinetModel.ts',
    provenance: 'Repository procedural coated-steel cabinet with reference-based controls and printed panel artwork',
  }
})

/**
 * The family models, in review-row order. `source` is the builder that draws
 * the piece, `cells` the floor cells the module reserves along its local +x,
 * `facade` the side the piece is used from (source axes), and `size` the
 * documented source-space bounds the recipe must reproduce (metres, 2 cm gate).
 */
const linkedBench = (style, cells, prefab, size, description) => ({
  paletteId: `bench-${style}-${cells}`, prefab, id: `station.bench.${style}-${cells}`, variant: `${style}-${cells}`,
  style, cells, facade: 'local +y (back on local -y)', size, source: 'game/src/render/models/pieces/BenchModel.ts',
  provenance: `Repository procedural ${description} bench based on station seating references`,
})
const MODELS = [
  {
    paletteId: 'bench-office-1', prefab: 'BenchOffice1', id: 'station.bench.office-1', variant: 'office-1',
    style: 'office', cells: 1, facade: 'local +y (sitter enters from +y)',
    size: [0.432, 0.411, 0.977], source: 'game/src/render/models/pieces/BenchModel.ts',
    provenance: 'Repository procedural office-chair geometry and palette (darkSteel frame, rubber seat, steel hardware)',
  },
  linkedBench('seat', 1, 'BenchSeat1', [.764, .68, .986], 'upholstered'),
  linkedBench('perforated', 1, 'BenchPerforated1', [.764, .68, .993], 'punched stainless'),
  linkedBench('perforated', 2, 'BenchPerforated2', [1.882, .68, .993], 'punched stainless'),
  {
    paletteId: 'bench-steel-1', prefab: 'BenchSteel1', id: 'station.bench.steel-1', variant: 'steel-1',
    style: 'steel', cells: 1, facade: 'local +y (front apron, no back)',
    size: [0.90, 0.49, 0.49], source: 'game/src/render/models/pieces/BenchModel.ts',
    provenance: 'Repository procedural stainless platform-bench geometry and palette',
  },
  {
    paletteId: 'bench-steel-2', prefab: 'BenchSteel2', id: 'station.bench.steel-2', variant: 'steel-2',
    style: 'steel', cells: 2, facade: 'local +y (front apron, no back)',
    size: [1.90, 0.49, 0.49], source: 'game/src/render/models/pieces/BenchModel.ts',
    provenance: 'Repository procedural stainless platform-bench geometry and palette',
  },
  {
    paletteId: 'bench-wood-1', prefab: 'BenchWood1', id: 'station.bench.wood-1', variant: 'wood-1',
    style: 'wood', cells: 1, facade: 'symmetric (no back)',
    size: [0.90, 0.543, 0.494], source: 'game/src/render/models/pieces/BenchModel.ts',
    provenance: 'Repository procedural timber-slat bench geometry and palette',
  },
  {
    paletteId: 'bench-wood-2', prefab: 'BenchWood2', id: 'station.bench.wood-2', variant: 'wood-2',
    style: 'wood', cells: 2, facade: 'symmetric (no back)',
    size: [1.90, 0.543, 0.494], source: 'game/src/render/models/pieces/BenchModel.ts',
    provenance: 'Repository procedural timber-slat bench geometry and palette',
  },
  {
    paletteId: 'desk', prefab: 'Desk', id: 'station.desk.standard', variant: null,
    style: 'desk', cells: 1, facade: 'local -y (operator and chair on -y)',
    size: [0.98, 0.965, 1.22], source: 'game/src/render/models/pieces/DeskModel.ts',
    provenance: 'Repository procedural control-room desk geometry, palette and desktop-screen canvas',
  },
  {
    paletteId: 'desk-screening', prefab: 'DeskScreening', id: 'station.desk.screening', variant: 'screening',
    style: 'desk', cells: 3, facade: 'local -y (operator and chair on -y)',
    size: [2.94, 0.972, 1.20], source: 'game/src/render/models/pieces/DeskModel.ts',
    provenance: 'Repository procedural baggage inspection workstation based on the visual references',
  },
  {
    paletteId: 'xray-scanner', prefab: 'XrayScanner', id: 'station.xray-scanner.standard', variant: null,
    style: 'xray-scanner', cells: 3, facade: 'local +/-x (conveyor travel along x)',
    size: [2.94, 0.90, 1.62], source: 'game/src/render/models/pieces/SecurityScreeningModel.ts',
    provenance: 'Repository procedural baggage scanner based on the visual references',
  },
  {
    paletteId: 'metal-detector', prefab: 'MetalDetector', id: 'station.metal-detector.standard', variant: null,
    style: 'metal-detector', cells: 1, facade: 'local +/-y (walk-through along y)',
    size: [0.98, 0.494, 2.32], source: 'game/src/render/models/pieces/SecurityScreeningModel.ts',
    provenance: 'Repository procedural detector arch based on the visual references',
  },
  {
    paletteId: 'ac-unit', prefab: 'AcUnit', id: 'station.ac-unit.standard', variant: null,
    style: 'ac-unit', cells: 3, facade: 'symmetric (coil grilles front and back)',
    size: [2.9027, 1.9405, 2.70], source: 'game/src/render/models/pieces/AcUnitModel.ts',
    provenance: 'Repository procedural rooftop-chiller geometry and welded-plate palette (modular steel cladding, multi-layer coil fins, Venturi fans, copper/insulated pipes, electrical isolator and wires)',
  },
  {
    paletteId: 'ac-unit-compact', prefab: 'AcUnitCompact', id: 'station.ac-unit.compact', variant: 'compact',
    style: 'ac-unit-compact', cells: 1, facade: 'local +y (circular fan grille on +y, valves/pipes on +x)',
    size: [0.9086, 0.4095, 0.66], source: 'game/src/render/models/pieces/AcUnitCompactModel.ts',
    provenance: 'Repository procedural compact split-AC condenser unit on ground sleeper feet (circular cutout, concentric wire grille, swept fan blades, coil fins, louvers, brass flare valves, insulated pipes and wires)',
  },
  {
    paletteId: 'ac-unit-compact-wall', prefab: 'AcUnitCompactWall', id: 'station.ac-unit.compact-wall', variant: 'compact',
    mount: 'wall',
    style: 'ac-unit-compact-wall', cells: 1, facade: 'local +y (circular fan grille on +y, triangular wall brackets flush at -y)',
    size: [0.9186, 0.433, 0.88], source: 'game/src/render/models/pieces/AcUnitCompactModel.ts',
    provenance: 'Repository procedural wall-hung compact split-AC condenser unit on triangular L-brackets (circular cutout, concentric wire grille, swept fan blades, coil fins, louvers, brass flare valves, wall-routed pipes and wires)',
  },
  {
    paletteId: 'vent', prefab: 'Vent', id: 'station.vent.standard', variant: null,
    style: 'vent', cells: 1, facade: 'symmetric (flush ceiling grille)',
    size: [VENT_WIDTH, VENT_WIDTH, VENT_DEPTH], source: 'game/src/render/models/pieces/VentModel.ts',
    provenance: 'Repository procedural ceiling-grille geometry and palette',
  },
  ...cabinetModels,
].map(spec => ({ ...spec, file: `${spec.paletteId}.glb` }))

const mats = createModelMaterials()
const paletteNames = new Map(Object.entries(mats).map(([name, material]) => [material, name]))
// Empty station document: no neighbours, no slab over the cell and no track
// deck. The vent therefore reads its fallback ceiling line (`STOREY_HEIGHT - 1`
// = 4 m) and the bench takes its standalone edge inset.
const data = { cells: [], modules: [], lines: [], name: 'Station', nameEn: 'Station' }
const ctx = {
  mats, data, ads: {}, trackCells: new Set(),
  finish: (name) => (name === 'granite' ? mats.steel : mats.darkSteel),
}

/** The module type each palette id must create. */
const MODULE_TYPE = {
  'bench-office-1': 'bench', 'bench-seat-1': 'bench', 'bench-steel-1': 'bench', 'bench-steel-2': 'bench',
  'bench-wood-1': 'bench', 'bench-wood-2': 'bench', 'bench-seat-2': 'bench',
  'bench-perforated-1': 'bench', 'bench-perforated-2': 'bench',
  desk: 'desk', 'desk-screening': 'desk', 'xray-scanner': 'xray-scanner', 'metal-detector': 'metal-detector',
  'ac-unit': 'ac-unit', 'ac-unit-compact': 'ac-unit', 'ac-unit-compact-wall': 'ac-unit', vent: 'vent',
  ...Object.fromEntries(cabinetModels.map(spec => [spec.paletteId, 'electrical-cabinet'])),
}

const out = resolve(process.argv[2] ?? '.preview/unity/fixture-proof/export')
const legacyBench = { ...linkedBench('seat', 2, 'Bench', [1.882, .68, .986], 'upholstered'), file: 'bench.glb' }
const legacyOnly = process.argv.includes('--legacy-bench')
const compactAcOnly = process.argv.includes('--compact-ac')
const models = legacyOnly ? [legacyBench]
  : compactAcOnly ? MODELS.filter(spec => spec.paletteId === 'ac-unit-compact' || spec.paletteId === 'ac-unit-compact-wall')
  : process.argv.includes('--public-benches')
  ? [...MODELS.filter(spec => spec.paletteId.startsWith('bench-') && spec.style !== 'office'), legacyBench]
  : MODELS
await mkdir(out, { recursive: true })

const assets = []
for (const spec of models) {
  const createId = spec.paletteId === 'ac-unit-compact-wall' ? 'ac-unit-compact' : spec.paletteId
  const mod = createModule(createId, 0, 0, 0, `proof-${spec.paletteId}`, 0)
  assert.ok(mod, `${spec.paletteId}: createModule returned null`)
  if (spec.mount === 'wall' && mod.type === 'ac-unit') mod.cfg = { ...mod.cfg, mount: 'wall' }
  assert.equal(mod.type, MODULE_TYPE[spec.paletteId], `${spec.paletteId}: expected ${MODULE_TYPE[spec.paletteId]}, got ${mod.type}`)
  if (spec.variant) assert.equal(mod.cfg.variant, spec.variant, `${spec.paletteId}: builder variant ${mod.cfg.variant}`)
  const bench = mod.type === 'bench' ? benchSpec(spec.variant) : null
  if (bench || mod.type === 'electrical-cabinet' || spec.paletteId === 'desk-screening' || spec.paletteId === 'xray-scanner' || spec.paletteId === 'metal-detector') {
    assert.equal(moduleFootprint(mod).length, spec.cells, `${spec.paletteId}: footprint size`)
  }
  const root = buildModule(mod, ctx)
  assert.ok(root, `${spec.paletteId}: buildModule returned null`)

  // The builders place the piece on its cell with placeLocal (cell corner plus
  // half a cell, floor at z+1) or the bench's own edge inset. Export from a
  // stable module-local origin and record the placement once.
  const placementOffset = root.position.toArray()
  root.position.set(0, 0, 0)
  root.rotation.set(0, 0, 0)
  root.updateMatrixWorld(true)

  // Strip renderer-only LOD metadata (random UUIDs) now: this recipe exports the
  // full-detail source meshes and keeps its metadata in the manifest.
  const used = new Map()
  const named = new Set()
  const alphaMaterials = new Set()
  const glassMaterials = new Set()
  const textures = new Set()
  let triangles = 0
  let meshes = 0
  root.traverse(object => {
    object.userData = {}
    if (!object.isMesh) return
    meshes++
    triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      let name = used.get(material)
      if (!name) {
        name = paletteNames.get(material) || material.name
        assert.ok(name, `${spec.paletteId}: unnamed material ${material.type} #${material.color?.getHexString()}`)
        assert.ok(!named.has(name), `${spec.paletteId}: duplicate palette material ${name}`)
        used.set(material, name)
        named.add(name)
        material.name = name
      }
      if (material.transparent) alphaMaterials.add(name)
      if (name.toLowerCase().includes('glass')) glassMaterials.add(name)
      if (material.map) textures.add(material.map)
    }
  })
  assert.equal(Number.isInteger(triangles), true, `${spec.paletteId}: triangle count is not an integer`)
  assert.ok(triangles > 0 && meshes > 0, `${spec.paletteId}: exported no geometry`)

  // Source-space bounds, before the glTF Z-up -> Y-up wrapper.
  const bounds = new THREE.Box3().setFromObject(root)
  assert.equal(bounds.isEmpty(), false, `${spec.paletteId}: empty bounds`)
  const size = bounds.getSize(new THREE.Vector3())
  if (IS_HIGH) {
    for (const [axis, expected] of ['x', 'y', 'z'].map((axis, index) => [axis, spec.size[index]])) {
      const actual = size[axis]
      assert.ok(Math.abs(actual - expected) < 0.02,
        `${spec.paletteId}: ${axis} size ${actual.toFixed(4)} != documented ${expected}`)
    }
    // Floor-standing pieces start on the tile floor; wall-hung AC units start at z=0.06 and the vent hangs from 4 m.
    if (spec.style === 'ac-unit-compact-wall') {
      assert.ok(Math.abs(bounds.min.z - 0.06) < 0.005, `${spec.paletteId}: wall AC starts at z=0.06, got ${bounds.min.z}`)
      assert.ok(Math.abs(bounds.min.y + 0.5) < 0.002, `${spec.paletteId}: wall AC sits flush at y=-0.5, got ${bounds.min.y}`)
    } else if (spec.style !== 'vent') assert.ok(Math.abs(bounds.min.z) < 1e-6, `${spec.paletteId}: floor piece starts at z=0, got ${bounds.min.z}`)
    else {
      assert.ok(Math.abs(bounds.max.z - 4) < 0.005, `${spec.paletteId}: vent hangs from the 4 m fallback ceiling, got ${bounds.max.z}`)
      assert.ok(Math.abs(size.z - VENT_DEPTH) < 0.005, `${spec.paletteId}: vent is a ${VENT_DEPTH} m plate, got ${size.z}`)
    }
  } else {
    assert.ok(size.x > 0 && size.y > 0 && size.z > 0, `${spec.paletteId}: degenerate bounds ${size.toArray()}`)
  }
  // The bench run grows along +x from its centred origin; the plant-room pieces
  // are built from their cell corner.
  const [ox, oy] = placementOffset
  assert.ok(Math.abs(ox - (bench ? 0.5 + (spec.cells - 1) / 2 : 0.5)) < 1e-6, `${spec.paletteId}: placement x ${ox}`)
  assert.ok(Math.abs(oy - (bench ? 0.575 : 0.5)) < 1e-6, `${spec.paletteId}: placement y ${oy}`)
  assert.equal(placementOffset[2], 1, `${spec.paletteId}: placement z ${placementOffset[2]}`)

  // Basis anchors, shared with bench/bin/cctv/shelf/glass. The piece's own front
  // is recorded per asset in `facade`; these four are the basis contract.
  const anchors = {
    AxisX: [1, 0, 0],
    Front: [0, 1, 0],
    Up: [0, 0, 1],
    Approach: [0, -1, 0],
  }
  for (const [name, position] of Object.entries(anchors)) {
    const anchor = new THREE.Object3D()
    anchor.name = name
    anchor.position.fromArray(position)
    root.add(anchor)
  }

  const materials = [...used.values()].sort()
  const gltfRoot = new THREE.Group()
  gltfRoot.name = spec.prefab
  // Source space is Z-up. The single export transform rotates it into glTF
  // Y-up, exactly as the bench, bin, cctv and shelf recipes do.
  gltfRoot.rotation.x = -Math.PI / 2
  gltfRoot.add(root)
  const bytes = new Uint8Array(await new GLTFExporter().parseAsync(gltfRoot, { binary: true }))
  const report = await validator.validateBytes(bytes, { uri: spec.file })
  const reportName = spec.file.replace(/\.glb$/, '.validation.json')
  await writeFile(join(out, reportName), JSON.stringify(report, null, 2) + '\n')
  assert.equal(
    report.issues.numErrors + report.issues.numWarnings,
    0,
    `${spec.file}: ${report.issues.numErrors} errors, ${report.issues.numWarnings} warnings. See ${reportName}`,
  )

  const parameters = {
    rot: 0,
    cells: spec.cells,
    facade: spec.facade,
    style: spec.style,
    variant: spec.variant,
    placement: bench
      ? 'bench run centred on its cells: x + 0.5 + (cells - 1) / 2, edge inset 0.5 - 0.85 / 2 on local -y, floor at z + 1'
      : 'placeLocal: cell corner + 0.5 in x and y, floor at z + 1',
    ...(bench ? { benchStyle: bench.style, runMetres: bench.w === 1 ? 0.9 : 1.9 } : {}),
    ...(spec.style === 'vent' ? { ceilingMetres: 4, plateThicknessMetres: VENT_DEPTH } : {}),
  }

  const manifest = {
    schemaVersion: 1,
    id: spec.id,
    catalogueId: spec.paletteId,
    paletteId: spec.paletteId,
    family: 'fixture',
    variant: spec.variant ?? 'standard',
    style: spec.style,
    prefab: spec.prefab,
    file: spec.file,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    source: spec.source,
    provenance: spec.provenance,
    licenseRecord: 'Repository-authored procedural geometry; no third-party assets',
    units: 'metres',
    placementOffset,
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
    size: size.toArray(),
    anchors,
    facade: spec.facade,
    footprintCells: spec.cells,
    triangles,
    meshes,
    materials,
    alphaMaterials: [...alphaMaterials].sort(),
    glassMaterials: [...glassMaterials].sort(),
    textures: textures.size,
    parameters,
    validation: { errors: report.issues.numErrors, warnings: report.issues.numWarnings },
  }
  await writeFile(join(out, spec.file), bytes)
  await writeFile(join(out, spec.file.replace(/\.glb$/, '.manifest.json')), JSON.stringify(manifest, null, 2) + '\n')
  assets.push(manifest)
  console.log(
    `${spec.id}: ${triangles} triangles, ${meshes} meshes, ${materials.length} materials ` +
      `(${manifest.alphaMaterials.length} alpha), ${textures.size} textures, ` +
      `${size.x.toFixed(2)}x${size.y.toFixed(2)}x${size.z.toFixed(2)} m, ${bytes.length} bytes, ${manifest.sha256}`,
  )
}

const summary = {
  schemaVersion: 1,
  family: 'fixture',
  sourcePaths: [
    'game/src/render/models/pieces/BenchModel.ts',
    'game/src/render/models/pieces/OfficeChair.ts',
    'game/src/render/models/pieces/DeskModel.ts',
    'game/src/render/models/pieces/SecurityScreeningModel.ts',
    'game/src/render/models/pieces/AcUnitModel.ts',
    'game/src/render/models/pieces/AcUnitCompactModel.ts',
    'game/src/render/models/pieces/AcUnitArt.ts',
    'game/src/sim/acUnits.ts',
    'game/src/render/models/pieces/VentModel.ts',
    'game/src/render/models/pieces/ElectricalCabinetModel.ts',
    'game/src/render/models/pieces/CabinetFace.ts',
    'game/src/sim/electricalCabinets.ts',
    'game/src/render/models/PieceBuilder.ts',
    'game/src/build/model/Equipment.ts',
    'game/src/render/models.ts',
    'game/src/sim/benches.ts',
    'game/src/sim/vents.ts',
  ],
  parameters: {
    models: models.length,
    rot: 0,
    stationData: 'empty station document: { cells: [], modules: [], lines: [] }',
    placement: 'each builder places its piece with placeLocal (cell corner + 0.5 in x and y, floor at z + 1); the bench run adds (cells - 1) / 2 in x and its 0.075 m edge inset in y. The root offset is recorded and removed, so every GLB is exported at the module-local origin',
    palette: 'createModelMaterials(): common brushed stainless, wood and upholstery finishes, desktop screen, plant room and cabinet materials',
    textures: 'wood grain, vinyl grain, the desk’s 256 x 160 desktop screen, and coated cabinet door faces with printed labels and vents',
    basis: 'source Z-up tree wrapped in a group rotated -90 degrees about X (glTF Y-up); Unity wrapper applies the 180-degree Y correction so gameplay channels read (x, z, y)',
    anchors: 'AxisX +X, Front +Y, Up +Z, Approach -Y in source space; each asset records its own usable facade',
    benchFamilies: 'bench variants carry their own cfg from sim/benches.ts: steel, upholstered seat, perforated stainless seat and wood (1 or 2 cells), plus office (one chair); bench-seat-2 stays with the Bench.prefab row',
    // Arrays, not a map: Unity's JsonUtility cannot deserialize dictionaries.
    benchSpecs: models.filter(spec => MODULE_TYPE[spec.paletteId] === 'bench').map(spec => {
      const values = benchSpec(spec.variant)
      return {
        paletteId: spec.paletteId,
        variant: values.variant,
        style: values.style,
        cells: values.w,
        runMetres: values.w === 1 ? 0.9 : 1.9,
      }
    }),
  },
  assets,
  validation: {
    errors: assets.reduce((sum, asset) => sum + asset.validation.errors, 0),
    warnings: assets.reduce((sum, asset) => sum + asset.validation.warnings, 0),
  },
}
await writeFile(join(out, 'manifest.json'), JSON.stringify(legacyOnly ? assets[0] : summary, null, 2) + '\n')
console.log(`FIXTURE_EXPORT_OK ${assets.length} models, ${summary.validation.errors} errors, ${summary.validation.warnings} warnings -> ${out}`)
