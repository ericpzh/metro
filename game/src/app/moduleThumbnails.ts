import { roofBayVariant } from '../sim/structures.ts'
import { lineColourFor, type CityStyle } from '../sim/cityStyles.ts'
import { msg } from '../sim/i18n.ts'
import { captureRamp } from './captureRamp.ts'
// Equipment thumbnails for the build rail's PNG asset generator and concept-art captures.
//
// The left rail shows the *actual* in-game equipment, not a stand-in glyph: this
// module builds each placeable module with the same procedural kit the 3D scene
// uses (`render/models.ts`) into an offscreen WebGL renderer and hands back PNGs.
// `tools/render-menu-thumbnails.mjs` bakes the palette's fixed views ahead of time;
// this renderer remains available to the concept-art capture tools as well.

import { parkedSpec } from '../sim/parkedVehicles.ts'
import { isParkingLotType, parkingArrangementFromPaletteId, planParkingLotVehicles } from '../sim/parkingLot.ts'
import * as THREE from 'three'
import { addStationLights, applyStationRenderer } from '../render/scene/lightRig.ts'
import {
  buildModule,
  canvasTexture,
  createModelMaterials,
  disposeModelMaterials,
  disposeObject,
  litPanelMaterial,
  type ModelMaterials,
  type ModuleContext,
} from '../render/models.ts'
import { createMaterials } from '../render/materials.ts'
import { createAdArt } from '../render/adArt.ts'
import { genericAdArt } from '../render/genericAdFace.ts'
import { createLineMapArt } from '../render/lineMapArt.ts'
import { calligraphyPlate, drawCalligraphyPanel } from '../render/calligraphyFace.ts'
import { loadAllCalligraphyFonts } from '../render/calligraphyFontLoader.ts'
import { drawLineMapPlaceholder, lineMapPlaceholderPlate } from '../render/lineMapFace.ts'
import { drawStationDisplay, STATION_PLATE, tvLineStatus } from '../render/stationDisplay.ts'
import { tvPairSlot } from '../sim/tvs.ts'
import { drawSignPanel } from '../render/signFace.ts'
import { loadPictograms } from '../render/pictograms.ts'
import { PARKED_VEHICLES } from '../sim/parkedVehicles.ts'
import { preloadParkedModel } from '../render/blenderVehicles.ts'
import { preloadTreeLeafTextures } from '../render/models/pieces/TreeModel.ts'
import { DEFAULT_SIGN_MOUNT, makeSignBoards, signMountSpec, signPlate, type SignMount } from '../sim/sign.ts'
import { DEFAULT_CALLIGRAPHY_AXIS, calligraphyGeometry, parseCalligraphyPaletteId } from '../sim/calligraphy.ts'
import { DEFAULT_GLASS_VARIANT, glassSpec } from '../sim/glassPanels.ts'
import { liftExtendedUp, liftModule, LIFT_INTERVAL_DEFAULT } from '../sim/lifts.ts'
import { DEFAULT_DOOR_VARIANT, doorSpec } from '../sim/doors.ts'
import { DEFAULT_LINE_MAP_VARIANT, lineMapSpec } from '../sim/linemaps.ts'
import { stairFlightsFor, type StairStyle } from '../sim/stairs.ts'
import { escalatorLengthSpec } from '../sim/escalators.ts'
import { RAMP_LENGTH_DEFAULT } from '../sim/rampLengths.ts'
import { STOREY_HEIGHT } from '../sim/constants.ts'
import { BILLBOARD_SPECS, posterFor, type AdPoster } from '../sim/billboards.ts'
import { counterLength } from '../sim/counters.ts'
import { benchSpec } from '../sim/benches.ts'
import { createModule, toState } from '../build/model.ts'
import { boothBenchSpots } from '../build/model/Facilities.ts'
import { boreTunnel } from '../build/model/TunnelShell.ts'
import { meshChunk } from '../render/chunkMesher.ts'
import { packKey } from '../sim/types.ts'
import { FINISH_LIST } from '../sim/finishes.ts'
import { FINISH_THUMBNAILS, GATE_FENCE_THUMBNAILS, RAIL_SECTION_THUMBNAILS, STAIR_LIFT_THUMBNAILS, STRUCTURE_THUMBNAILS, TOOL_THUMBNAILS, TUNNEL_LINING_THUMBNAILS, VIEW_THUMBNAILS, WEDGE_THUMBNAILS, ZONE_THUMBNAILS, type ToolThumbnailKey, type ViewThumbnailKey, type ZoneThumbnailKey } from './moduleThumbnailAssets.ts'
import { buildToolThumbnail, buildZoneThumbnail } from './toolZoneThumbnails.ts'
import { buildViewThumbnail } from './viewThumbnails.ts'
import type { CellShape, Face, FinishId, BenchVariant, BillboardShape, BillboardVariant, CalligraphyAxis, DoorVariant, ExitBays, GlassVariant, LineMapVariant, Module, StationData, Vec3i } from '../sim/types.ts'
import { MODULE_OPTIONS } from './store.ts'

/** The isometric direction the game opens on (`SceneRenderer.setPreset('iso')`). */
const ISO = new THREE.Vector3(1, -1.2, 0.85).normalize()
/**
 * The two drawn sheets of a `views` capture: the game's own **isometric corner**, on the
 * drawing kit's screen axes.
 *
 * `tools/iso.mjs` projects with `px = (x - y) * TW`, `py = (x + y) * TH - z * ZU` — its
 * screen's right is `(1, -1, 0)` and its screen's up is `(-1, -1, 2)` — so a piece
 * photographed on those two rows lands in one of those scenes **undistorted**, exactly as
 * `captureTrains.ts`'s `iso` frames do for a car. That is the whole point of this mode: a
 * sheet that draws a station as an isometric volume can stand the game's own 扶梯 and
 * 楼梯 in it instead of drawing a box and calling it a staircase.
 *
 * The view is taken from **above** the corner (`+z`), because these are props on a floor:
 * a camera under the floor would be photographing a stair from inside the ground.
 */
const ISO_RIGHT = new THREE.Vector3(1, -1, 0).normalize()
const ISO_UP = new THREE.Vector3(-1, -1, 2).normalize()
/**
 * The kit's own `TW` — the drawing kit's isometric rows, from `tools/iso.mjs`. The picture is
 * framed in the kit's screen **pixels**, which are the units the kit's `px()` and `py()` return
 * and therefore the units every sheet is already drawing in.
 */
const ISO_TW = 30
/**
 * Pixels the drawing kit's projections are written in: one unit of `px()`/`py()` is a pixel,
 * which is the unit every sheet draws in.
 */
const PX_PER_KIT = ISO_TW

/**
 * The kit's screen rows are **isotropic**, and a frame photographed on them has to be too.
 *
 * There used to be a `ZU / TW` widening of the frustum here, on the argument that the kit draws
 * a metre of ground `(TW, TH)` across and `ZU` up — `ZU > TW` — so an orthographic camera, whose
 * pixels are square, has to be stretched to match. It is the wrong way round. A metre of the
 * kit's *screen* is `TW * √2` pixels along the across row **and** `TW * √2` along the down row —
 * `|(1, -1, 0)| * TW` on one and `|(TH, TH, -ZU)|` on the other, and `√(2·TH² + ZU²)` is
 * `TW * √2` — so the two rows measure a metre the same and a square-pixel camera already agrees
 * with the drawing. Widening the frustum by `ZU / TW` therefore did not match the kit, it made
 * the frame narrower than the piece: every 扶梯 and 楼梯 came back sliced off flat down both
 * sides, which is the same class of mistake as a train's cab cut by a margin — the picture's
 * own edge cutting the model.
 */

/**
 * The silhouette of a built piece in a **camera's own local space**, as `[x0, x1, y0, y1]`.
 *
 * Not the model's `objectBox`. A world-axis-aligned box is the wrong shape for this twice over:
 * a rotated part — which is what a 扶梯's truss and its step band are — has a world box far
 * larger than the part itself, and projecting the eight corners of a box the model does not
 * fill frames all the room it leaves. Measured on the escalator, that box came out a third
 * wider across and half again as tall as anything drawn, and a frame taken around it drew the
 * piece at a third of the size the sheet had room for.
 *
 * Every mesh's own geometry is walked instead, and its corners are taken into the camera's
 * space — exact for a box, because the projection is linear and a box's extreme projected
 * points are among its corners. An `InstancedMesh` is measured through its **instances**: the
 * step band reposes every one of them, so the mesh's own box is a single tread.
 *
 * Walking a mesh's *box* is not the same thing, and the difference is the whole reason this
 * function exists twice over. A box's eight corners, once a rotation is applied, are no longer
 * the extremes of anything: push a 7 m truss through 25° and the box around it comes back half
 * again as tall as the truss. `Box3.setFromObject` has the same hole and the same answer —
 * `precise: true`, every vertex — which is what this does. The vertices are already in memory
 * and a piece is a few thousand of them. A mesh that is not drawn is skipped: it is not in the
 * picture, so it cannot be what the picture has to hold.
 */
function localSilhouette(root: THREE.Object3D, camera: THREE.Camera): { x: [number, number]; y: [number, number] } {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  const m = new THREE.Matrix4()
  const local = new THREE.Matrix4()
  const point = new THREE.Vector3()
  root.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  /** Whether an object and every one of its ancestors is drawn. */
  const drawn = (o: THREE.Object3D) => {
    for (let n: THREE.Object3D | null = o; n; n = n.parent) if (!n.visible) return false
    return true
  }
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry || !drawn(mesh)) return
    const pos = mesh.geometry.getAttribute('position')
    if (!pos) return
    const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null
    for (let i = 0; i < (inst ? inst.count : 1); i++) {
      m.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
      if (inst) m.multiply(inst.getMatrixAt(i, local))
      for (let k = 0; k < pos.count; k++) {
        point.fromBufferAttribute(pos, k).applyMatrix4(m)
        if (point.x < x0) x0 = point.x
        if (point.x > x1) x1 = point.x
        if (point.y < y0) y0 = point.y
        if (point.y > y1) y1 = point.y
      }
    }
  })
  return { x: [x0, x1], y: [y0, y1] }
}
/**
 * How much room a `views` frame leaves around the piece.
 *
 * Barely any, because the silhouette it is measured from is the piece's own. `right` and `up`
 * are orthonormal and the frame is a rectangle in *their* space, so the two extents are the
 * extents; this is a hair of margin for an antialiased edge, plus a little more for the one
 * thing the measurement cannot see — a 扶梯's step band is an `InstancedMesh` reposed every
 * frame, and the box it is measured through is the band's own, not the treads standing proud
 * of it.
 */
const ISO_PAD = 1.03
/** A climbing run (escalator, stair) reads as a staircase from the side. */
const RUN = new THREE.Vector3(1, -0.45, 0.72).normalize()
/** Wall-mounted decor faces +y, so its thumbnail looks at the lit front. */
const FRONT = new THREE.Vector3(1, 1.15, 0.8).normalize()
/**
 * The 时钟's dial faces straight down, so its icon is shot from low and to one
 * side: the white face, its black markers and the round bezel are all the tile needs
 * to say "clock", and the ceiling rod still reads as the stem above it.
 */
const CLOCK = new THREE.Vector3(0.9, 0.75, -0.55).normalize()
/** The 监控's readable angle: its lens front and a little below it. */
const CEILING = new THREE.Vector3(1, 1, -0.17).normalize()
/** Camera optics face local −y; look from that side and below the dome. */
const CCTV = new THREE.Vector3(0.8, -1, -0.5).normalize()

/**
 * The poster each silhouette's palette thumbnail shows. Fixed rather than
 * rolled, so the rail's icons are the same on every launch and a format's icon
 * cannot change under the pointer — the walls themselves roll their poster at
 * placement, but a menu is documentation. The map is typed by silhouette, so a
 * new panel shape cannot be added without naming its icon.
 */
const SILHOUETTE_POSTER: Record<BillboardShape, AdPoster> = {
  landscape: posterFor('metro-security'),
  wide: posterFor('heinz-league'),
  panorama: posterFor('yupao-hiring'),
  portrait: posterFor('games-2025-red'),
  square: posterFor('heinz-body'),
}

/** Which way to look at a given piece, so its silhouette is the readable one. */
function viewDir(id: string): THREE.Vector3 {
  if (id === 'ticket') return new THREE.Vector3(.72, -1, .65).normalize()
  if (id === 'info') return new THREE.Vector3(.78, -1, 1.16).normalize()
  if (id.startsWith('electrical-cabinet')) return new THREE.Vector3(.36, -1, .33).normalize()
  if (id === 'ac-unit-compact') return new THREE.Vector3(.55, 1, .38).normalize()
  if (id === 'urinal') return new THREE.Vector3(.65, 1, .45).normalize()
  if (id === 'sink') return new THREE.Vector3(.72, 1.15, .74).normalize()
  if (id === 'mirror') return new THREE.Vector3(.45, 1, .35).normalize()
  if (id === 'monitor-wall') return new THREE.Vector3(0.4, 1, 0.45).normalize()
  if (id === 'traffic-light' || id === 'traffic-light-pedestrian') return new THREE.Vector3(0.34, -1, 0.22).normalize()
  if (id.startsWith('traffic-light-arm-')) return new THREE.Vector3(-0.28, -1, 0.24).normalize()
  if (id === 'street-lamp') return new THREE.Vector3(0.65, -0.75, 0.22).normalize()
  if (id === 'parking-gate') return new THREE.Vector3(0.55, -0.85, 0.36).normalize()
  if (isParkingLotType(id)) return new THREE.Vector3(0.35, -0.72, 0.85).normalize()
  if (id === 'rail-signal' || id.startsWith('monitor')) return new THREE.Vector3(0.4, -1, 0.45).normalize()
  // The TV's lit screen is on local -y; FRONT sees its blank backing.
  if (id === 'tv') return ISO
  // Wall-mounted decor faces +y, so its thumbnail looks at the lit front — for
  // every billboard format (`billboard-wide`, `-portrait`, `-square`, `-large`),
  // the glass panels, the station-name inscriptions and the two network maps. A
  // **门** is floor-standing (it carries its own frame), but the readable face of a
  // door is its leaf, which is the same view.
  if (
    id === 'billboard' ||
    id.startsWith('billboard-') ||
    id.startsWith('glass') ||
    id.startsWith('door') ||
    id.startsWith('calligraphy') ||
    id.startsWith('linemap')
  ) {
    return FRONT
  }
  // A 指示牌 is composed of boards printed on its face — the hung one on both faces,
  // the wall one on the one face it has — so either tile looks straight at what it
  // prints.
  if (id === 'sign-bracket') return new THREE.Vector3(-1, -0.38, 0.30).normalize()
  if (id.startsWith('sign')) return FRONT
  // A 时钟 is a dial facing **down**: from the isometric angle its icon would be
  // the bezel's dark top and nothing else, so its tile looks up at the face from
  // below the piece. A 监控 reads from the front and slightly below, where its lens
  // and hood are.
  if (id === 'clock') return CLOCK
  if (id === 'clock-digital' || id === 'clock-countdown') return new THREE.Vector3(0.25, -1, 0.18)
  if (id === 'cctv-post') return ISO
  if (id === 'cctv' || id.startsWith('cctv-')) return CCTV
  if (id === 'light-wall' || id === 'light-spot') return new THREE.Vector3(.55, 1, -.34).normalize()
  if (id === 'exit-light-wall' || id.startsWith('exit-light-wall-')) return new THREE.Vector3(.26, 1, .20).normalize()
  if (id === 'exit-light-floor' || id.startsWith('exit-light-floor-')) return new THREE.Vector3(0, -.32, 1).normalize()
  if (id === 'vent' || id.startsWith('light-')) return CEILING
  // A backed seat reads best from the front (its cushions and arms), but the
  // backless stainless bench has nothing to hide and looks best on the lit
  // isometric angle.
  if (id.startsWith('bench-seat') || id.startsWith('bench-perforated')) return FRONT
  return id === 'escalator' || id === 'walkway' || id.startsWith('stair') ? RUN : ISO
}

/**
 * A throwaway station the size of a small hall, so a module that reads its
 * neighbours (a stair's floor finish, a PSD's track side) has something
 * sensible to read. Only the thumbnail builder ever sees it.
 *
 * It stands on the **new-station grid** — five-metre storeys — because the tiles
 * are pictures of what a click places, and a piece that reads the grid (a PSD's
 * full height, a track's train scale, a hanging fitting's drop) must read the one
 * the game now builds on.
 */
function syntheticStation(): StationData {
  const cells: StationData['cells'] = []
  for (let x = -6; x <= 14; x++) {
    for (let y = -6; y <= 10; y++) {
      cells.push({ x, y, z: 0, fill: 'solid' })
      // A couple of upper storeys, so a tall piece (a lift) has landings to
      // read; the thumbnail scene draws only the module, never these slabs.
      cells.push({ x, y, z: STOREY_HEIGHT, fill: 'solid' })
      cells.push({ x, y, z: 2 * STOREY_HEIGHT, fill: 'solid' })
    }
  }
  // A track bed one cell north, for models that look for one.
  cells.push({ x: 0, y: -1, z: 0, fill: 'solid', finish: { top: 'floor.track' } })
  return {
    name: msg('metro_station'),
    storeyHeight: STOREY_HEIGHT,
    seed: 1,
    cells,
    modules: [],
    lines: [
      {
        id: '2',
        name: msg('line_2'),
        colour: '#00679e',
        stock: 'B',
        cars: 6,
        power: 'third-rail',
        psd: 'full',
        headwayProfile: { peak: 150, offpeak: 240, late: 480 },
        alightPerTrain: 420,
        terminus: 'through',
        direction: 'up',
        upTerminus: '',
        downTerminus: '',
        travelSign: 1,
        stations: [],
      },
    ],
  }
}

/** One representative instance of each palette entry, placed at the origin. */
function sampleModule(id: string, station: StationData, thumbnail = false): Module | null {
  const lining = (Object.keys(TUNNEL_LINING_THUMBNAILS) as Array<keyof typeof TUNNEL_LINING_THUMBNAILS>)
    .find(key => TUNNEL_LINING_THUMBNAILS[key] === id)
  if (lining) return { id, type: 'track', x: 1, y: 1, z: 0, w: 4, d: 3,
    cfg: { line: '', power: 'third-rail', tunnel: true, tunnelLining: lining } }
  if (id === 'shelf' || id === 'checkout' || id.startsWith('shelf-') || id.startsWith('checkout-') ||
      id === 'ac-unit-compact' ||
      id === 'electrical-cabinet' || id.startsWith('electrical-cabinet-')) return createModule(id, 0, 0, 0, id)
  if (id === 'calligraphy' || id.startsWith('calligraphy-')) {
    // Each tile prints the synthetic station's own name in its own hand, so
    // the sub-menu reads as one name written across every calligraphy typeface.
    const parsed = parseCalligraphyPaletteId(id)
    if (!parsed) return null
    const axis: CalligraphyAxis = parsed.axis ?? DEFAULT_CALLIGRAPHY_AXIS
    const geo = calligraphyGeometry(station.name, axis)
    return { id, type: 'calligraphy', x: 0, y: 0, z: 0, rot: 0, w: geo.cells, panelH: geo.panelH, cfg: { style: parsed.style, axis } }
  }
  const bay = roofBayVariant(id)
  if (bay) return { id, type: 'roof', x: 0, y: 0, z: 0, w: 4, d: 4, cfg: { variant: bay } }
  const parked = parkedSpec(id)
  if (parked) return { id, type: 'parked-vehicle', x: 0, y: 0, z: 0, rot: 0, w: parked.w, d: parked.d, cfg: { variant: parked.variant } }
  switch (id) {
    case 'ticket':
    case 'info':
      // Use the top floor of the sample station so the open desk has no ceiling canopy.
      return { id, type: 'booth', x: 0, y: 0, z: 2 * STOREY_HEIGHT, w: 4, h: 4, cfg: { kind: id, front: 0 } }
    case 'pillar-slim':
    case 'pillar-thick':
      return { id, type: 'pillar', x: 0, y: 0, z: 0, cfg: { size: id === 'pillar-thick' ? 'thick' : 'slim', height: thumbnail ? 3 : STOREY_HEIGHT } }
    case 'roof':
      return { id, type: 'roof', x: 0, y: 0, z: 0, w: 1, d: 1, cfg: {} }
    case 'bridge':
      return { id, type: 'track', x: 0, y: 0, z: 0, w: 12, d: 3, cfg: { line: '1', power: 'third-rail', bridge: true } }
    case 'gate':
    case 'gate-new':
      // The palette tile shows the default lane gate; the choice itself is Tab.
      return { id, type: 'gate', x: 0, y: 0, z: 0, rot: 0, cfg: { dir: 'both', door: 'lane', variant: id === 'gate-new' ? 'new' : 'old' } }
    case 'gate-fence':
    case 'gate-new-fence':
      return { id, type: 'gate', x: 0, y: 0, z: 0, rot: 0, cfg: { dir: 'both', door: 'fence', variant: id === 'gate-new-fence' ? 'new' : 'old' } }
    case 'psd-end':
    case 'psd-end-cover':
      return createModule(id, 0, 0, 0, id)
    case 'fence':
    case 'noise-barrier':
    case 'noise-barrier-half':
    case 'noise-barrier-railing':
    case 'fence-gate':
    case 'fence-road-hoop':
    case 'fence-street-picket':
    case 'fence-steel-blue':
    case 'fence-iron':
      return createModule(id, 0, 0, 0, id)
    case 'tvm':
    case 'tvm-recharge':
    case 'tvm-recharge-wall':
      return createModule(id, 0, 0, 0, id, id === 'tvm-recharge-wall' ? 2 : 0)
    case 'vending':
    case 'vending-wide':
    case 'atm':
      return createModule(id, 0, 0, 0, id, 0)
    case 'bench':
    case 'bench-steel-1':
    case 'bench-steel-2':
    case 'bench-seat-1':
    case 'bench-perforated-1':
    case 'bench-perforated-2':
    case 'bench-wood-1':
    case 'bench-wood-2':
    case 'bench-office-1':
    case 'bench-seat-2': {
      const variant: BenchVariant = id === 'bench' ? 'steel-1' : (id.slice('bench-'.length) as BenchVariant)
      const spec = benchSpec(variant)
      return { id, type: 'bench', x: 0, y: 0, z: 0, rot: 0, w: spec.w, cfg: { variant: spec.variant } }
    }
    case 'desk':
    case 'desk-screening':
    case 'xray-scanner':
    case 'metal-detector':
      return createModule(id, 0, 0, 0, id)
    case 'cubicle':
    case 'cubicle-toilet':
      return { id, type: 'cubicle', x: 0, y: 0, z: 0, rot: 0, cfg: id === 'cubicle-toilet' ? { variant: 'toilet' } : {} }
    case 'urinal':
      return { id, type: 'urinal', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
    case 'sink':
      return { id, type: 'sink', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
    case 'mirror':
      return { id, type: 'mirror', x: 0, y: 0, z: 0, rot: 0, w: 1, cfg: {} }
    case 'guidepost':
      return { id, type: 'guidepost', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
    case 'busstop-short':
    case 'busstop-long':
      return { id, type: 'busstop', x: 0, y: 0, z: 0, rot: 0, w: id === 'busstop-long' ? 8 : 4, d: 2, cfg: { variant: id === 'busstop-long' ? 'long' : 'short' } }
    case 'bin':
      return { id, type: 'bin', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
    case 'extinguisher-compact':
    case 'extinguisher-glass':
      return { id, type: 'extinguisher', x: 0, y: 0, z: 0, rot: 0, cfg: { variant: id === 'extinguisher-compact' ? 'compact' : 'glass' } }
    case 'extinguisher':
      return { id, type: 'extinguisher', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
    case 'exit-light-wall':
      return { id, type: 'exit-light', x: 0, y: 0, z: 0, rot: 0, cfg: { variant: 'wall-both' } }
    case 'exit-light-floor':
      return { id, type: 'exit-light', x: 0, y: 0, z: 0, rot: 0, cfg: { variant: 'floor-right' } }
    case 'exit-light-wall-left':
    case 'exit-light-wall-right':
    case 'exit-light-wall-both':
    case 'exit-light-floor-left':
    case 'exit-light-floor-right':
    case 'exit-light-floor-both':
      return { id, type: 'exit-light', x: 0, y: 0, z: 0, rot: 0, cfg: { variant: id.slice('exit-light-'.length) as 'wall-left' | 'wall-right' | 'wall-both' | 'floor-left' | 'floor-right' | 'floor-both' } }
    case 'vent':
      return { id, type: 'vent', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
    case 'light-wall':
    case 'light-spot':
    case 'light-circular':
    case 'light-rectangular':
      return { id, type: 'light', x: 0, y: 0, z: 0, rot: 0, cfg: { variant: id === 'light-wall' ? 'wall' : id === 'light-spot' ? 'spot' : id === 'light-rectangular' ? 'rectangular' : 'circular' } }
    case 'clock':
      return { id, type: 'clock', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
    case 'clock-digital':
    case 'clock-countdown':
      return { id, type: 'clock', x: 0, y: 0, z: 0, rot: 0, cfg: { variant: id === 'clock-digital' ? 'digital' : 'countdown' } }
    case 'cctv':
    case 'cctv-ptz':
    case 'cctv-dome':
    case 'cctv-post':
      return { id, type: 'cctv', x: 0, y: 0, z: 0, rot: 0, cfg: { variant: id === 'cctv-post' ? 'post' : id === 'cctv-ptz' ? 'ptz' : id === 'cctv-dome' ? 'dome' : 'bullet' } }
    case 'billboard-16x9-2m':
    case 'billboard-16x9-3m':
    case 'billboard-16x9-4m':
    case 'billboard-4x3-2m':
    case 'billboard-4x3-3m':
    case 'billboard-4x3-4m':
    case 'billboard-wide':
    case 'billboard-standard':
    case 'billboard-large':
    case 'billboard-panorama':
    case 'billboard-portrait':
    case 'billboard-square': {
      const variant = id.slice('billboard-'.length) as BillboardVariant
      const spec = BILLBOARD_SPECS[variant] ?? BILLBOARD_SPECS.wide
      // Each format's thumbnail shows a real poster cut for its own silhouette,
      // so the sub-menu reads as six different ads rather than one ad in six
      // frames. The choice is by silhouette, so it is stable for a given format.
      const shape = BILLBOARD_SPECS[variant]?.shape ?? 'landscape'
      const poster = SILHOUETTE_POSTER[shape]
      return { id, type: 'billboard', x: 0, y: 0, z: 0, rot: 0, w: spec.w, cfg: { variant: spec.variant, poster: poster.slug } }
    }
    case 'monitor':
    case 'monitor-ceiling':
    case 'monitor-wall':
    case 'traffic-light':
    case 'traffic-light-arm-3':
    case 'traffic-light-arm-6':
    case 'traffic-light-arm-9':
    case 'traffic-light-arm-12':
    case 'traffic-light-pedestrian':
    case 'street-lamp':
    case 'parking-gate':
    case 'parking-lot-perpendicular':
    case 'parking-lot-parallel':
    case 'parking-lot-angled':
    case 'parking-lot-bike':
    case 'parking-lot-plain':
    case 'rail-signal':
      return createModule(id, 0, 0, 0, id)
    case 'tv':
    case 'tv-double':
      return { id, type: 'tv', x: 0, y: 0, z: 0, rot: 0, cfg: { poster: SILHOUETTE_POSTER.landscape.slug } }
    case 'curtain-wall':
      return createModule('curtain-wall', 0, 0, 0, id)
    case 'glass':
    case 'glass-1x1':
    case 'glass-2x1':
    case 'glass-3x1':
    case 'glass-1x2':
    case 'glass-2x2':
    case 'glass-3x2':
    case 'glass-2x4':
    case 'glass-3x4':
    case 'glass-1x4':
    case 'glass-4x4': {
      const variant: GlassVariant = id === 'glass' ? DEFAULT_GLASS_VARIANT : (id.slice('glass-'.length) as GlassVariant)
      const spec = glassSpec(variant)
      // The sample is drawn at its own run's centre, exactly as a placed piece is,
      // so a three-cell panel's icon is the wide window the tile promises.
      return { id, type: 'glass', x: 0, y: 0, z: 0, rot: 0, w: spec.w, cfg: { variant: spec.variant } }
    }
    case 'door':
    case 'door-steel-1':
    case 'door-steel-2':
    case 'door-wood-1':
    case 'door-wood-2':
    case 'door-glass-1':
    case 'door-glass-2': {
      const variant: DoorVariant = id === 'door' ? DEFAULT_DOOR_VARIANT : (id.slice('door-'.length) as DoorVariant)
      const spec = doorSpec(variant)
      // The sample is drawn at its own run's centre, exactly as a placed piece is, so
      // a 双开 door's icon is the wide pair its tile promises rather than one leaf.
      return { id, type: 'door', x: 0, y: 0, z: 0, rot: 0, w: spec.w, cfg: { variant: spec.variant } }
    }
    case 'linemap':
    case 'linemap-wall':
    case 'linemap-stand': {
      const mount: LineMapVariant = id === 'linemap-stand' ? 'stand' : DEFAULT_LINE_MAP_VARIANT
      const spec = lineMapSpec(mount)
      return { id, type: 'linemap', x: 0, y: 0, z: 0, rot: 0, w: spec.w, cfg: { mount: spec.variant } }
    }
    case 'sign':
    case 'sign-ceiling':
    case 'sign-wall':
    case 'sign-bracket': {
      // The palette icon shows the front a fresh click would hang — the same default
      // `createModule` builds for a piece placed with no composed boards — and the
      // same empty back, because a thumbnail of the back would be a black tile. A
      // **wall** board has no back at all: the wall is behind it.
      const mount: SignMount = id === 'sign-wall' ? 'wall' : id === 'sign-bracket' ? 'bracket' : DEFAULT_SIGN_MOUNT
      const boards = makeSignBoards(undefined, station)
      return {
        id,
        type: 'sign',
        x: 0,
        y: 0,
        z: 0,
        rot: 0,
        cfg: { mount, front: boards.front, back: signMountSpec(mount).doubleSided ? boards.back : [] },
      }
    }
    case 'exit':
    case 'exit-covered-1':
    case 'exit-covered-2':
    case 'exit-covered-3':
    case 'exit-uncovered-1':
    case 'exit-uncovered-2':
    case 'exit-virtual':
    case 'exit-doorway-1':
    case 'exit-doorway-2':
    case 'exit-doorway-3':
    case 'exit-doorway-4':
    case 'exit-uncovered-3': {
      const parts = id.split('-')
      const covered = parts[1] !== 'uncovered'
      const n = Number(parts[2])
      const bays: ExitBays = parts[1] === 'virtual' ? 1 : n === 1 || n === 3 || n === 4 ? n : 2
      // Thumbnail turn: the head-house doorway is local +y, away from the ISO
      // camera at (1, -1.2, 0.85), so rot 2 turns the exit 180° about Z to face outwards.
      return { id, type: 'exit', x: 0, y: 0, z: 0, rot: 2, cfg: { name: msg('exit_c'), inRate: 900, open: true, covered, bays, ...(parts[1] === 'doorway' ? { style: 'doorway' as const } : parts[1] === 'virtual' ? { style: 'virtual' as const } : {}) } }
    }
    case 'platform-edge': {
      const line = station.lines[0]
      return {
        id,
        type: 'platform-edge' as const,
        x: 0,
        y: 0,
        z: 0,
        w: 1,
        cfg: {
          name: station.name,
          line: line?.id ?? '1',
          dir: 'up' as const,
          side: 'left' as const,
          psd: 'full' as const,
        },
      }
    }
    case 'escalator': {
      // The default run on the palette's own grid: the strict-thirty-degree piece a
      // click drops on a five-metre station (`escalatorLengthSpec`).
      const spec = escalatorLengthSpec(RAMP_LENGTH_DEFAULT, STOREY_HEIGHT)
      return { id, type: 'escalator', x: 0, y: 0, z: 0, from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: spec.run, z: spec.rise }, cfg: { dir: 'up', incline: 30 } }
    }
    case 'walkway':
      // A level belt with the escalator's body: a short, flat run so the icon shows
      // the moving band and its glass, not the 30 m the real piece is built at.
      return { id, type: 'walkway', x: 0, y: 0, z: 0, rot: 0, from: { x: 0, y: 0, z: 0 }, to: { x: 6, y: 0, z: 0 }, cfg: { dir: 'up' } }
    case 'lift':
      return liftModule({ x: 0, y: 0, z: 0 }, 0, id, LIFT_INTERVAL_DEFAULT)
    case 'stair-straight':
      return sampleStair('straight')
    case 'stair-block':
      return { id, type: 'stair', x: 0, y: 0, z: 0, rot: 1, from: { x: 0, y: -1, z: 0 }, to: { x: 0, y: 1, z: 1 }, cfg: { width: 1, block: true } }
    case 'stair-left90':
      return sampleStair('left90')
    case 'stair-right90':
      return sampleStair('right90')
    case 'stair-leftForward':
      return sampleStair('leftForward')
    case 'stair-centerForward':
      return sampleStair('centerForward')
    case 'stair-rightForward':
      return sampleStair('rightForward')
    case 'stair-right180':
      return sampleStair('right180')
    case 'stair-left180':
      return sampleStair('left180')
    case 'tunnel-wall-light':
    case 'tunnel-cable-rack':
    case 'tunnel-floor-conduit':
    case 'tunnel-junction-box':
      // Tunnel fixtures build their fronts on local +y, away from the ISO camera
      // at (1, -1.2, 0.85), so rot 2 turns them 180° about Z to face forwards.
      return createModule(id, 0, 0, 0, id, 2)
    default:
      return createModule(id, 0, 0, 0, id, 0)
  }
}

function sampleStair(style: StairStyle) {
  const base: Vec3i = { x: 0, y: 0, z: 0 }
  // The sample is drawn a shade wider than one lane so a wide flight and a
  // switchback's two runs both read in the tile; the flights are built at that
  // same width, so a switchback's return run is laid as far across as the model.
  const width = 1.6
  const flights = stairFlightsFor(base, 0, style, width, RAMP_LENGTH_DEFAULT, STOREY_HEIGHT)
  return {
    id: `stair-${style}`,
    type: 'stair' as const,
    x: 0,
    y: 0,
    z: 0,
    from: flights[0].from,
    to: flights[flights.length - 1].to,
    cfg: { width, style, flights },
  }
}

/**
 * World-space bounds that include instance matrices, which `Box3.setFromObject`
 * ignores — the escalator's step band is an `InstancedMesh`, and without this it
 * would frame only the first tread.
 */
function objectBox(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3()
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    const mesh = o as THREE.Mesh & { isInstancedMesh?: boolean }
    const geo = mesh.geometry
    if (!geo) return
    if (mesh.isInstancedMesh) {
      const im = mesh as THREE.InstancedMesh
      im.computeBoundingBox()
      if (im.boundingBox) box.union(im.boundingBox.clone().applyMatrix4(im.matrixWorld))
      return
    }
    if (!mesh.isMesh) return
    if (!geo.boundingBox) geo.computeBoundingBox()
    if (geo.boundingBox) box.union(geo.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
  })
  return box
}

/**
 * The point a tile's camera is aimed at. Everything frames its own bounding-sphere
 * centre; the two ceiling-hung decorations are the exception, because their centre
 * is the middle of an empty storey below the hardware (see `viewDir`).
 */
function aimPoint(id: string, sphere: THREE.Sphere): THREE.Vector3 {
  if (id === 'clock') {
    return sphere.center.clone().add(new THREE.Vector3(0, 0, sphere.radius * 0.42))
  }
  return sphere.center.clone()
}

/**
 * How a tile's frame is shaped. A tile is square; a drawing that reuses this pass
 * may be any shape, and the frustum follows the frame rather than assuming a
 * square, so a wide frame is margin and not a stretched piece.
 */
export interface ThumbnailSize {
  width: number
  height: number
}

/**
 * A square-on **side elevation** of a piece, for a section drawing.
 *
 * The rail's icon is a three-quarter view fitted to each piece, which is the wrong
 * picture twice over for a vertical section: a section is flat, and a fitted frame draws
 * a 闸机 and a 商铺 the same size. So an elevation is framed by the piece's own bounds —
 * plus a hair of padding — at **one scale for every piece**, and the picture's bottom
 * edge is the piece's own base, so a sheet has only to put that edge on a floor line.
 *
 * The metres across and up are not returned: they are the frame's own pixel size divided
 * by `pxPerMetre * scale`, which is exactly what a PNG's IHDR already says.
 */
export interface PieceElevations {
  /** Art capture's station identity, including text printed on screen doors. */
  stationName?: string | null
  /** The palette ids to draw — a section needs a handful, not all sixty. */
  ids: string[]
  /** Pixels per metre. One figure for the lot, so the drawings compare. */
  pxPerMetre: number
  /** Supersampling. Fixed rather than read from the device, so the scale is exact. */
  scale?: number
  /**
   * How many intervals to stack a **电梯** to.
   *
   * A lift is the one piece the game grows rather than places: `liftModule` spans one
   * floor interval (5 m on the shipped grid), and `liftExtendedUp` moves its `to` up
   * one interval at a time, so a core serving three floors is one lift stacked three
   * deep. A section's shaft is that whole stack, which is why this is asked for rather
   * than left at the single rise a palette icon shows.
   */
  liftStoreys?: number
  /** Explicit art-storey dimensions for square-on stair/escalator captures. */
  ramp?: {rise: number; run: number}
  /**
   * Ids whose **readable face points away** from the camera, and which are therefore
   * turned through 180° before they are drawn.
   *
   * Most pieces face +y and need nothing. A 货架 does not: its stocked face is the one a
   * shopper walks up to, and a square-on view of the model as it stands shows the plain
   * back panel instead. Turning the piece — which in an elevation is a mirror — puts the
   * shelves and their stock in the picture.
   */
  flip?: string[]
  /**
   * How many cells of platform a **屏蔽门** runs along, for `platform-edge`.
   *
   * One piece covers the whole platform: the screen repeats its header down the run and
   * cuts an opening wherever the line's car doors land, so a single long one is the run
   * a station actually has rather than a row of tiles.
   */
  psdCells?: number
  /**
   * Ids to photograph on the **kit's isometric axes** instead of square-on, each with the
   * corner to take them from. A piece asked for here is drawn after the elevations, and its
   * own framing (and the point its picture is anchored by) is returned beside the pixels —
   * so a sheet can stand it on a floor in its own drawing. See `PieceView`.
   */
  views?: PieceViews
}

/**
 * One piece photographed on the **drawing kit's own axes**, for a sheet that draws a station
 * as a volume (`sheet-13-two-line.mjs`).
 *
 * The side elevations above are the right picture for a *section*: one plane, one scale, every
 * base on the bottom edge. They are the wrong picture for a station drawn in isometric — a
 * square-on escalator dropped into that scene is a flat cut-out standing in a volume. This
 * mode photographs the same piece from the same isometric corner the scene is drawn from, so
 * it needs no angle of its own.
 */
export interface PieceView {
  /** A production counter's 1–4 m run, applied only to this capture document. */
  counterLength?: number
  /** Authored sheet connections may differ from the current palette default. */
  ramp?: {rise: number; run: number}
  /** Capture the same model under another id, for independently turned views. */
  modelId?: string
  /** Extra framing margin for small pieces with fine antialiased edges. */
  padding?: number
  /** Screen-wall length for an independently captured platform. */
  psdCells?: number
  /** Art-only turn around world Z; the built game's model stays unchanged. */
  rotationZ?: number
  /** Optional world point to anchor instead of the footprint's floor centre. */
  anchor?: [number, number, number]
  /**
   * Which drawn corner to photograph from, in the kit's own terms.
   *
   * `iso` is the kit's isometric corner: the picture's right is world **+x** and its up is the
   * kit's own up row, so a piece whose local axes are world axes lands undistorted in a scene
   * drawn with `tools/iso.mjs`. A piece whose local +x runs **against** the kit's — the 扶梯's
   * `from → to`, which runs downhill while a scene's own run climbs the other way — is
   * photographed `iso-flip`: the same corner, mirrored across the picture's own centre, the
   * idiom `sheet-13-two-line.mjs` already uses for a consist.
   */
  from?: 'iso' | 'iso-flip'
  /**
   * Crop the picture to what it actually drew.
   *
   * Off by default, and worth thinking about before turning on: the frame is a rectangle in the
   * **camera's** axes while the picture is drawn in the drawing's, so the two are the same
   * rectangle only at the frame's own proportions. Cropping to the alpha bounds and keeping
   * `metres` at the full frame leaves the picture stated wider than it is and squashes it when
   * a sheet scales it — which is exactly how one version of this drew sheet 13's escalators as
   * a smeared checkerboard. A frame measured on the silhouette (`ISO_PAD`) needs no crop; this
   * is here for a caller that wants the empty margin gone and will use `px` to say so.
   */
  tight?: boolean
}

/** One piece and how to photograph it, as `views` is keyed. */
export interface PieceViews {
  [id: string]: PieceView
}

/**
 * How one `views` picture is laid out — everything a sheet needs to stand it in its own
 * drawing, all of it **measured** rather than assumed.
 *
 * `metres`/`verticalMetres` are the frame in the drawing's own pixels — the same units
 * `tools/iso.mjs` projects with, so one metre of ground is `TW` of them — and the picture's
 * own pixel size over them is the scale it was drawn at. A sheet draws the picture at
 * `metres × its own scale` across and `verticalMetres × its scale` up.
 */
export interface PieceLayout {
  /** A floor/landing point projected through the actual capture camera. */
  anchor?: [number, number]
  /** The corner the camera stood on — `iso` or `iso-flip`. */
  from: 'iso' | 'iso-flip'
  /** The frame across the picture, in the drawing's own pixels. */
  metres: number
  /** The frame up the picture, in the drawing's own pixels. */
  verticalMetres: number
  /** The picture's pixels, which over the frame above is the scale it was drawn at. */
  px: { width: number; height: number }
  /**
   * Where the piece's **own origin** lands in the picture, as a fraction of it: `u` across
   * from the left, `v` down from the top. This is the point a sheet anchors by, because it is
   * the point the model was built at — a 扶梯's lower landing node, a 楼梯's lower landing
   * cell — so a run reaches exactly the floors the drawing puts it between.
   */
  origin: [number, number]
  /**
   * The pixels actually drawn, as a fraction of the frame: `[u0, v0, u1, v1]`, `u` across from
   * the left and `v` down from the top — the same units as `origin`, so a sheet can put one
   * against the other.
   *
   * A frame is drawn to a rectangle; a piece is not one, and a 扶梯 is the case that matters —
   * its balustrade glass and step band stand outside the box the frame was measured on, so the
   * frame is wider than anything in it. A sheet that scales by the frame draws the piece small
   * and leaves a gap it cannot explain; one that scales by this draws the size the drawing asked
   * for. Its lower-left corner is also where a run's foot is, which is the point a sheet stands a
   * run on the floor by.
   */
  content: [number, number, number, number]
  /** The piece's own bounds in its local metres, `[min, max]` per axis. */
  box: { x: [number, number]; y: [number, number]; z: [number, number] }
}

/** The pictures a `views` pass drew, and how each one is laid out. */
export interface PieceViewResult {
  /** `iso` / `iso-flip` → the piece id it is a picture of. */
  images: Record<string, string>
  /** Piece id → the picture's own layout. */
  layout: Record<string, PieceLayout>
}

const frameOf = (size: number | ThumbnailSize): ThumbnailSize =>
  typeof size === 'number' ? { width: size, height: size } : { width: size.width, height: size.height }

/**
 * The pixels a rendered picture actually covered, and a canvas cropped to them.
 *
 * A `views` frame is transparent — a piece is photographed against nothing, so a sheet can
 * lay it into its own drawing — which is what makes the alpha channel an exact silhouette of
 * what was drawn. The clear alpha is 0 and every drawn pixel is above it, so the bounds are
 * read straight off the channel; a margin of a few pixels is left around the model so its
 * antialiased edge has a pixel to fade into. Returns null for a picture that is entirely
 * clear, which no piece is, so a caller can leave it alone rather than crop it to nothing.
 */
async function cropToAlpha(dataUrl: string): Promise<{ png: string; rect: { x: number; y: number; width: number; height: number } } | null> {
  const canvas = document.createElement('canvas')
  const img = new Image()
  await new Promise<void>((ok, bad) => {
    img.onload = () => ok()
    img.onerror = () => bad(new Error('a piece view would not decode'))
    img.src = dataUrl
  })
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const g = canvas.getContext('2d')
  if (!g) return null
  g.drawImage(img, 0, 0)
  const d = g.getImageData(0, 0, canvas.width, canvas.height).data
  let x0 = canvas.width, y0 = canvas.height, x1 = -1, y1 = -1
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (d[(y * canvas.width + x) * 4 + 3] === 0) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return null
  const m = 4
  x0 = Math.max(0, x0 - m)
  y0 = Math.max(0, y0 - m)
  x1 = Math.min(canvas.width - 1, x1 + m)
  y1 = Math.min(canvas.height - 1, y1 + m)
  const width = x1 - x0 + 1
  const height = y1 - y0 + 1
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  out.getContext('2d')?.drawImage(canvas, x0, y0, width, height, 0, 0, width, height)
  return { png: out.toDataURL('image/png'), rect: { x: x0, y: y0, width, height } }
}

/**
 * Render every palette entry once. Throws if WebGL is unavailable.
 *
 * `size` is the frame in **CSS pixels** — a number for the square rail tile, or
 * `{ width, height }` for a drawing that needs another shape. The frames are
 * drawn `devicePixelRatio` times that, which is what gives a card its edges when
 * it is scaled up in a page.
 */
export async function renderModuleThumbnails(
  size: number | ThumbnailSize = 132,
  elevations: PieceElevations | null = null,
  options: { hideSecondGateDoor?: boolean; pixelRatio?: number; cityStyle?: CityStyle; ids?: readonly string[] } = {},
): Promise<Record<string, string>> {
  return (await renderModulePieces(size, elevations, options)).images
}

/**
 * The same pass, reporting **how each picture is laid out** as well as its pixels.
 *
 * A square-on elevation needs only its pixels: the piece's base *is* the picture's bottom
 * edge and its scale is the caller's own `pxPerMetre`. An isometric piece does not — it has
 * no bottom edge, its frame is fitted, and the floor its run starts on is somewhere inside
 * the picture — so the pass that drew it is the only thing that knows where. See
 * `PieceLayout`.
 */
export async function renderModulePieces(
  size: number | ThumbnailSize = 132,
  elevations: PieceElevations | null = null,
  options: { hideSecondGateDoor?: boolean; pixelRatio?: number; cityStyle?: CityStyle; ids?: readonly string[] } = {},
): Promise<PieceViewResult> {
  const frame = frameOf(size)
  const out: Record<string, string> = {}
  const layout: Record<string, PieceLayout> = {}
  const views = elevations?.views ?? null
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(options.pixelRatio ?? (elevations ? (elevations.scale ?? 2) : Math.min(2, window.devicePixelRatio || 1)))
  renderer.setSize(frame.width, frame.height, false)
  // The station's own rig: the rail's icons are meant to look like the pieces they place.
  applyStationRenderer(renderer, { alpha: 0 })

  const scene = new THREE.Scene()
  addStationLights(scene)

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000)
  // The world is Z-up (see `SceneRenderer`), so the icon camera must be too —
  // otherwise the model renders lying on its side.
  camera.up.set(0, 0, 1)
  /**
   * The camera a `views` piece is photographed with, kept apart from the elevation camera:
   * the two are framed on different axes, and each draw states its own frustum in full. It
   * is reused across the pass rather than minted per piece, because a camera holds no GPU
   * resources and the frustum is restated before every render anyway.
   */
  const virtual = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 2000)
  virtual.up.set(0, 0, 1)
  const mats: ModelMaterials = createModelMaterials()
  const finishes = createMaterials()
  const ads = genericAdArt(createAdArt(renderer))
  // The 广告牌 and 电视 icons print real posters, so wait for the artwork before
  // drawing them; the whole pass is already deferred off the first paint.
  await ads.load(() => {})
  // A 线网图 icon is the **supplied** 线网示意图, so it waits for that poster too — a
  // tile drawn before it lands would show the drawn placeholder board and keep it for
  // the session, because the tiles are cached.
  const lineMaps = createLineMapArt(renderer)
  await lineMaps.load(undefined, options.cityStyle)
  // The 指示牌 icon prints the board's own pictograms, which are bitmaps: await
  // them for the same reason, because a tile drawn without them shows a board with
  // its marks missing and the tiles are cached for the session.
  await loadPictograms()
  await Promise.all(PARKED_VEHICLES.filter(({variant}) => !options.ids || options.ids.includes('parked-' + variant))
    .map(({variant}) => preloadParkedModel(variant, 'high')))
  await preloadTreeLeafTextures(mats)
  const station = syntheticStation()
  station.cityStyle = options.cityStyle
  if (options.cityStyle) station.lines = station.lines.map(line => ({ ...line, colour: lineColourFor(line.id, options.cityStyle) }))
  if (elevations?.stationName) station.name = elevations.stationName
  await loadAllCalligraphyFonts(station.name)
  // A thumbnail has no live service to print, so the 电视 plate shows the station
  // name and a blank clock — the same shape the placed piece draws.
  const plateCache = new Map<string, THREE.Texture>()
  /**
   * The two printed 装饰 faces the tiles need — a 站名's ink and a 线网图's board —
   * kept apart from `plateCache` because a face is a **material** over a texture, not
   * a bare texture (a mesh handed a texture where it expects a material cannot draw).
   * Released with the rest of the pass in the `finally` below.
   */
  const faceCache = new Map<string, THREE.Material>()
  // `signFace` mints a fresh wrapper material per call around a cached texture;
  // `disposeObject` keeps materials, so the wrappers would survive the per-tile
  // teardown below. Tracked here and released with the pass.
  const signWrappers: THREE.Material[] = []
  const ctx: ModuleContext = {
    mats,
    ads,
    data: station,
    tvPairSlot: (id) => tvPairSlot(id, station.modules),
    trackCells: new Set(['0,-1,0']),
    finish: (id) => finishes.finish(id),
    tvPlate: (id) => {
      const cacheKey = `${id}|${station.cityStyle ?? 'guangzhou'}`
      let t = plateCache.get(cacheKey)
      if (!t) {
        t = canvasTexture(STATION_PLATE.width, STATION_PLATE.height, (g) => {
          drawStationDisplay(g, tvLineStatus(station.lines, [], [0.5, 0.5, 0]), station.name, '08:20', '', station.cityStyle)
        })
        plateCache.set(cacheKey, t)
      }
      return t
    },
    // The 指示牌 icon prints the station's own 2号线 shield, so the palette shows
    // what a click actually hangs rather than a placeholder board. The canvas is
    // cut to the **pair's** shared panel, which is what makes a wide board's icon
    // wider than a narrow one's and keeps the front and back plates the same size.
    // A face is a **material** over that texture, the same shape the scene hands the
    // model.
    signFace: (id, layout, face, panel, bg) => {
      const key = `sign|${id}|${face}|${panel.w.toFixed(3)}x${panel.h.toFixed(3)}|${station.cityStyle ?? ''}|${bg ?? ''}`
      let t = plateCache.get(key)
      if (!t) {
        const plate = signPlate(panel)
        t = canvasTexture(plate.width, plate.height, (g) => {
          drawSignPanel(g, layout, { lines: station.lines, panel, cityStyle: station.cityStyle, bg }, face)
        })
        plateCache.set(key, t)
      }
      const wrapper = litPanelMaterial(t)
      signWrappers.push(wrapper)
      return wrapper
    },
    // A 站名 icon is the synthetic station's own name in that hand and axis —
    // real drawing code, so the sub-menu shows twelve hands rather than twelve tiles.
    calligraphyFace: (id, spec) => {
      const key = `calligraphy|${id}|${spec.style}|${spec.axis}|${spec.panel.w.toFixed(3)}x${spec.panel.h.toFixed(3)}`
      const cached = faceCache.get(key) as THREE.MeshBasicMaterial | undefined
      if (cached) return { material: cached, texture: cached.map ?? undefined }
      const plate = calligraphyPlate(spec.panel)
      const texture = canvasTexture(plate.width, plate.height, (g) => {
        drawCalligraphyPanel(g, { text: station.name, style: spec.style, axis: spec.axis, panel: spec.panel })
      })
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.FrontSide })
      faceCache.set(key, material)
      return { material, texture }
    },
    // A 线网图 icon is the supplied 线网示意图 itself, mounted exactly as a placed map
    // mounts it: the poster's own quad (its UV window is the crop that fits the panel)
    // and the art's shared material. The drawn placeholder board is the fallback for a
    // pass whose poster did not decode.
    lineMapFace: (id, panel) => {
      if (lineMaps.ready(station.cityStyle)) {
        const painted = lineMaps.face(panel.w, panel.h, station.cityStyle)
        return { material: painted.material, geometry: painted.geometry }
      }
      const key = `linemap|${id}|${panel.w.toFixed(3)}x${panel.h.toFixed(3)}`
      const cached = faceCache.get(key)
      if (cached) return { material: cached }
      const plate = lineMapPlaceholderPlate(panel)
      const texture = canvasTexture(plate.width, plate.height, (g) => {
        drawLineMapPlaceholder(g, { lines: station.lines, stationName: station.name, panel })
      })
      const material = litPanelMaterial(texture)
      faceCache.set(key, material)
      return { material }
    },
  }

  try {
    /**
     * Photograph one built piece on the drawing kit's axes, and record exactly where it landed.
     *
     * Three things make this an *isometric* view rather than a three-quarter icon, and each of
     * them was a bug before it was a rule:
     *
     *   * the **frame** is measured on the piece's silhouette taken into the camera's own space
     *     (`localSilhouette`), not on the model's axis-aligned box — a rotated truss's box is
     *     half again as tall as anything drawn, and framing it draws the piece small;
     *   * the **origin** is computed from the camera's own axes after `lookAt` has derived them,
     *     not from the kit's rows, which `lookAt` does not agree with — assuming they matched put
     *     the 扶梯 and the 楼梯 anywhere but where the drawing wanted them;
     *   * the **content** is measured off the alpha channel, because that is the one place the
     *     picture's own extent is stated in the frame's units rather than the camera's.
     *
     * What a sheet gets back is therefore the three numbers it needs to lay the picture in: how
     * big the frame is, where in it the piece is, and where the model's own origin landed.
     */
    const drawIsoView = async (id: string, view: PieceView, group: THREE.Object3D): Promise<void> => {
      const turn = new THREE.Matrix4().makeRotationZ((view.rotationZ ?? 0) * Math.PI / 180)
      if (view.rotationZ) group.applyMatrix4(turn)
      scene.add(group)
      const box = objectBox(group)
      /**
       * The camera, and the two axes this picture is *about*.
       *
       * `right` and `up` are the kit's rows — `(x − y)` across and `(x + y)·TH − z·ZU` up —
       * normalised, and `look` completes them. They are what the piece is **framed against**,
       * because a drawing is measured along them. They are not the camera's own basis: `lookAt`
       * re-derives that against the world's up, and the two are genuinely different frames.
       *
       * The camera is what renders, so the camera is what the origin has to be read from — see
       * `camRight`/`camUp` below. These two rows are only used to say *where to put the
       * frustum*, and no rotation can get that wrong: a symmetric frustum about a point is the
       * same point whatever basis it is stated in.
       */
      const right = ISO_RIGHT.clone()
      const up = ISO_UP.clone()
      const look = new THREE.Vector3().crossVectors(right, up).normalize()
      const centre = box.getCenter(new THREE.Vector3())
      // Frame on a camera first, so the silhouette can be measured in its own space.
      virtual.up.copy(up)
      virtual.position.copy(centre).addScaledVector(look, -400)
      virtual.lookAt(centre)
      virtual.updateMatrixWorld(true)
      const sil = localSilhouette(group, virtual)
      /**
       * The frame, in the projection's own pixels — the unit a sheet draws in.
       *
       * The silhouette is stated in the camera's local `x`, and a local `x` is the frame's
       * across axis, so the two extents are the silhouette's own, padded. Nothing has to be
       * converted: `metres` is then the frame **as the picture's pixels already measure it**,
       * which is what makes a sheet's placement arithmetic rather than a measurement.
       */
      const pad = view.padding ?? ISO_PAD
      const halfW = Math.max(0.5, ((sil.x[1] - sil.x[0]) / 2) * pad)
      const halfH = Math.max(0.5, ((sil.y[1] - sil.y[0]) / 2) * pad)
      const pxPerKit = PX_PER_KIT
      const wPx = Math.max(16, Math.round(halfW * 2 * pxPerKit))
      const hPx = Math.max(16, Math.round(halfH * 2 * pxPerKit))
      renderer.setSize(wPx, hPx, false)
      // The point the frustum is centred on, in the camera's own space: the middle of the
      // silhouette, in the metres `halfW`/`halfH` are stated in.
      const cx = (sil.x[0] + sil.x[1]) / 2
      const cy = (sil.y[0] + sil.y[1]) / 2
      // Silhouette offsets are in camera space. Its horizontal basis has the
      // opposite sign to the drawing's row; using `right` here clipped gates.
      const basis = virtual.matrixWorld.elements
      const frameRight = new THREE.Vector3(basis[0], basis[1], basis[2])
      const frameUp = new THREE.Vector3(basis[4], basis[5], basis[6])
      const aim = centre.clone().addScaledVector(frameRight, cx).addScaledVector(frameUp, cy)
      virtual.position.copy(aim).addScaledVector(look, -400)
      virtual.lookAt(aim)
      virtual.left = -halfW
      virtual.right = halfW
      virtual.top = halfH
      virtual.bottom = -halfH
      virtual.near = 0.01
      virtual.far = 2000
      virtual.updateProjectionMatrix()
      virtual.updateMatrixWorld(true)
      renderer.render(scene, virtual)
      // Unlike a silhouette corner, this point is on the model's real floor. Project it
      // through the final camera so asymmetric models and turns retain their placement.
      const anchorWorld = view.anchor
        ? new THREE.Vector3(...view.anchor).applyMatrix4(turn)
        : new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z)
      const anchorNdc = anchorWorld.project(virtual)
      const anchor: [number, number] = [(anchorNdc.x + 1) / 2, (1 - anchorNdc.y) / 2]
      let png = renderer.domElement.toDataURL('image/png')
      let px = { width: wPx, height: hPx }
      /**
       * Where the model's own origin falls in that frame.
       *
       * The origin is the world point the piece was built at — a 扶梯's lower landing node, a
       * 楼梯's lower landing cell — taken into the same space the silhouette was measured in
       * and stated as a fraction of the frame. It is the one point a sheet anchors by, so it is
       * computed rather than assumed. The picture's top-left is its own corner and the frame's
       * **down** is against `up`, which is the sign the fraction carries.
       */
      // The camera's own two axes in world space — its matrix's first two columns. Taken from
      // the matrix rather than assumed, because `lookAt` derives them and they are not the
      // kit's rows.
      const cam = virtual.matrixWorld.elements
      const camRight = new THREE.Vector3(cam[0], cam[1], cam[2])
      const camUp = new THREE.Vector3(cam[4], cam[5], cam[6])
      const fromCentre = new THREE.Vector3().copy(centre).multiplyScalar(-1)
      let frameMetres = 2 * halfW
      let frameVertical = 2 * halfH
      let originX = 0.5 + fromCentre.dot(camRight) / (2 * halfW)
      let originY = 0.5 + fromCentre.dot(camUp) / (2 * halfH)
      /**
       * Where in the frame the piece actually is, as fractions of it — **measured**, not
       * derived.
       *
       * This has to be the alpha bounds, and it has to be the alpha bounds even when the caller
       * did not ask for a crop. The silhouette is stated in the **camera's** own units, and
       * turning those into a fraction of the frame means undoing the rotation `lookAt` puts
       * between the camera's axes and the drawing's — a correction that is easy to get wrong and
       * hard to notice, since a piece drawn a little too small still lands on the right floor.
       * The pixels have no such problem.
       */
      const drawn = await cropToAlpha(png)
      /**
       * The crop, in **frame pixels** — not in the pixels of the cropped picture.
       *
       * `wPx`/`hPx` are the CSS frame, and the canvas `toDataURL` hands back is that frame
       * `scale` times over, so a crop's own pixel coordinates are in the rendered picture while
       * everything a sheet reads — `metres`, `verticalMetres`, `origin` — is in the frame. The
       * fractions are taken against the **rendered** size for that reason, which is also why
       * `px` stays the frame's rather than the crop's: it is what says how many pixels the frame
       * has, and therefore how big a metre of it is.
       */
      const renderedW = Math.max(1, Math.round(wPx * (elevations?.scale ?? 2)))
      const renderedH = Math.max(1, Math.round(hPx * (elevations?.scale ?? 2)))
      const content: [number, number, number, number] = drawn
        ? [
            drawn.rect.x / renderedW,
            drawn.rect.y / renderedH,
            (drawn.rect.x + drawn.rect.width) / renderedW,
            (drawn.rect.y + drawn.rect.height) / renderedH,
          ]
        : [0, 0, 1, 1]
      if (view.tight && drawn) {
        // Cropping **moves the anchor, not the drawing**. The frame is still the one the frustum
        // drew — `metres` is what a sheet scales the picture by, and the picture is still the
        // whole frame's worth of metres, with only the window that held something kept. So the
        // origin keeps the pixel it had, as a fraction of the smaller window, and the frame's own
        // size does not change at all.
        originX = (originX * wPx - drawn.rect.x) / drawn.rect.width
        originY = (originY * hPx - drawn.rect.y) / drawn.rect.height
        png = drawn.png
      }
      /**
       * Keyed by the **piece**, not by the corner it was taken from.
       *
       * This was `out[view.from ?? 'iso']`, and the two names are shared by every piece shot
       * from that corner — so a pass with more than one piece per corner handed back one picture
       * under that name and every other piece inherited it. Two pieces happened to sit on the two
       * corners, which is why the bug lived: sheet 13's 扶梯 and 楼梯 are one of each. The moment
       * sheet 01 asked for eleven devices, six of them came back as the *last* `iso` render and
       * five as the last `iso-flip` one, each still wearing its own correct frame — a picture and
       * a layout that disagreed, which no sheet can survive. `view.from` stays on the layout,
       * where a sheet reads it to decide whether to mirror the picture it has.
       */
      out[id] = png
      /**
       * The piece's own bounds, in its own metres — the model's **world box**, measured from the
       * geometry that was built (`objectBox`), not reconstructed from the silhouette.
       *
       * It used to be the silhouette rectangle's four corners taken back into the world along
       * the two axes, which is a rectangle in the *camera's* plane and not the piece's extent at
       * all: a 扶梯 came back `z = 0.92 … 5.86`, i.e. floating nearly a metre above the floor its
       * own origin sits on, and no sheet could use that for anything. What a sheet wants here is
       * where the model actually is — its floor, its head, and how long it is — and this is it.
       */
      layout[id] = {
        anchor,
        from: view.from ?? 'iso',
        metres: frameMetres,
        verticalMetres: frameVertical,
        px,
        origin: [originX, originY],
        content,
        box: {
          x: [box.min.x, box.max.x],
          y: [box.min.y, box.max.y],
          z: [box.min.z, box.max.z],
        },
      }
    }

    /**
     * The palette rows a pass asked for, each with the label it is drawn under.
     *
     * A pass can also name synthetic rows such as lift parts, platform edges and tunnel
     * lining choices. Resolve the requested ids once so an elevation and a view can share a row.
     */
    const rowsFor = (ids: readonly string[]): Array<{ id: string; label: string }> => {
      const synthetic: Record<string, string> = {
        'lift-car': msg('lift_cabin'),
        'lift-shaft': msg('lift_shaft'),
        'platform-edge': msg('screen_doors'),
        'bench-seat-2': benchSpec('seat-2').label,
        'bench-perforated-2': benchSpec('perforated-2').label,
        'bench-steel-2': benchSpec('steel-2').label,
        'bench-wood-2': benchSpec('wood-2').label,
        ticket: msg('ticket_booth'),
        info: msg('information_desk'),
        [TUNNEL_LINING_THUMBNAILS.round]: msg('tunnel_lining_round'),
        [TUNNEL_LINING_THUMBNAILS.blocks]: msg('tunnel_lining_blocks'),
        [TUNNEL_LINING_THUMBNAILS.none]: msg('tunnel_lining_none'),
        [GATE_FENCE_THUMBNAILS.old]: msg('fence'),
        [GATE_FENCE_THUMBNAILS.new]: msg('fence'),
      }
      const seen = new Set<string>()
      const rows: Array<{ id: string; label: string }> = []
      for (const id of ids) {
        if (seen.has(id)) continue
        seen.add(id)
        const sourceId = views?.[id]?.modelId ?? id
        const row = MODULE_OPTIONS.find((o) => o.id === sourceId)
        if (row) rows.push({ id, label: row.label })
        else if (synthetic[sourceId]) rows.push({ id, label: synthetic[sourceId] })
      }
      return rows
    }
    if (!elevations) {
      const wants = (id: string) => !options.ids || options.ids.includes(id)
      const drawSection = (id: string, group: THREE.Object3D, direction: THREE.Vector3) => {
        scene.add(group)
        const centre = objectBox(group).getCenter(new THREE.Vector3())
        camera.position.copy(centre).addScaledVector(direction.normalize(), 30)
        camera.lookAt(centre)
        camera.updateMatrixWorld(true)
        const { x, y } = localSilhouette(group, camera)
        const aspect = frame.width / frame.height
        const half = Math.max((x[1] - x[0]) / aspect, y[1] - y[0]) * 0.54
        const cx = (x[0] + x[1]) / 2
        const cy = (y[0] + y[1]) / 2
        camera.left = cx - half * aspect
        camera.right = cx + half * aspect
        camera.bottom = cy - half
        camera.top = cy + half
        camera.updateProjectionMatrix()
        renderer.render(scene, camera)
        out[id] = renderer.domElement.toDataURL('image/png')
        scene.remove(group)
        disposeObject(group)
      }
      const blockSection = (
        width: number,
        depth: number,
        height: number,
        shape?: CellShape,
        finish?: FinishId | Partial<Record<Face, FinishId>>,
      ) => {
        const cells: Array<{ x: number; y: number; z: number }> = []
        const solid = new Set<number>()
        const shapes = new Map<number, CellShape>()
        const overrides = new Map<number, Partial<Record<Face, FinishId>>>()
        for (let x = 0; x < width; x++) for (let y = 0; y < depth; y++) for (let z = 0; z < height; z++) {
          cells.push({ x, y, z })
          const key = packKey(x, y, z)
          solid.add(key)
          if (shape) shapes.set(key, shape)
          if (finish) {
            overrides.set(
              key,
              typeof finish === 'string'
                ? { top: finish, bottom: finish, n: finish, e: finish, s: finish, w: finish }
                : finish,
            )
          }
        }
        const chunk = meshChunk(solid, overrides, 0, 0, 0, height - 1, undefined, undefined, cells, shapes)
        const section = new THREE.Group()
        for (const part of chunk.parts) {
          const geometry = new THREE.BufferGeometry()
          geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
          geometry.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3))
          geometry.setAttribute('color', new THREE.BufferAttribute(part.colors, 3))
          geometry.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2))
          geometry.setIndex(new THREE.BufferAttribute(part.indices, 1))
          section.add(new THREE.Mesh(geometry, finishes.finish(part.finish)))
        }
        return section
      }
      for (const triangle of ['upper', 'lower', 'plan'] as const) {
        const id = WEDGE_THUMBNAILS[triangle]
        if (!wants(id)) continue
        const view = triangle === 'plan' ? new THREE.Vector3(1, -0.5, 1.65)
          : new THREE.Vector3(1, -0.7, triangle === 'upper' ? 0.35 : -0.35)
        drawSection(id, blockSection(1, 1, 1, { kind: 'triangle', triangle, side: 'n' }), view)
      }
      const structure = STRUCTURE_THUMBNAILS
      if (wants(structure.block)) drawSection(structure.block, blockSection(1, 1, 1), ISO.clone())
      if (wants(structure.wall)) drawSection(structure.wall, blockSection(3, 1, 3, undefined, 'wall.plaster'), ISO.clone())
      if (wants(structure.half)) drawSection(structure.half, blockSection(1, 1, 1, { kind: 'half', side: 'n' }), ISO.clone())
      if (wants(structure.corner)) drawSection(structure.corner, blockSection(1, 1, 1, { kind: 'corner', side: 'n' }), ISO.clone())
      if (wants(structure.ceiling)) {
        drawSection(structure.ceiling, blockSection(2, 2, 1, undefined, { bottom: 'ceil.baffle' }), new THREE.Vector3(1, -1.2, -1.2))
      }
      const drawFlatFinish = (id: string, finish: FinishId) => {
        const isWall = finish === 'floor.concrete' || finish.startsWith('wall.')
        const isUnderside = finish === 'ceil.baffle' || finish === 'ceil.baffle-cross' || finish === 'ceil.metal'
          || finish === 'ceil.metal-strips' || finish === 'ceil.metal-strips-cross'
          || finish === 'ceil.triangular-lattice' || finish === 'ceil.triangular-lattice-cross'
        const group = isWall ? blockSection(4, 1, 4, undefined, finish) : blockSection(4, 4, 1, undefined, finish)
        scene.add(group)
        const centre = isWall
          ? new THREE.Vector3(2, 0, 2)
          : new THREE.Vector3(2, 2, isUnderside ? 0 : 1)
        const dir = isWall
          ? new THREE.Vector3(0, -1, 0.22).normalize()
          : finish === 'ceil.baffle' || finish === 'ceil.metal-strips'
            ? new THREE.Vector3(0.22, 0, -1).normalize()
            : isUnderside
              ? new THREE.Vector3(0, -0.22, -1).normalize()
              : new THREE.Vector3(0, -0.22, 1).normalize()
        const half = finish === 'ceil.baffle' || finish === 'ceil.baffle-cross'
          ? 0.7
          : finish === 'wall.ceramic'
            ? 0.55
            : finish.startsWith('ceil.metal-strips') ? 1.85 : finish.startsWith('roof.') ? 0.9 : 1.0
        const aspect = frame.height > 0 ? frame.width / frame.height : 1
        camera.up.set(0, isWall ? 0 : 1, isWall ? 1 : 0)
        camera.position.copy(centre).addScaledVector(dir, 10)
        camera.lookAt(centre)
        camera.left = -half * aspect
        camera.right = half * aspect
        camera.bottom = -half
        camera.top = half
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld(true)
        renderer.render(scene, camera)
        out[id] = renderer.domElement.toDataURL('image/png')
        camera.up.set(0, 0, 1)
        scene.remove(group)
        disposeObject(group)
      }
      for (const finish of FINISH_LIST) {
        const id = FINISH_THUMBNAILS[finish.id]
        if (!id || !wants(id)) continue
        drawFlatFinish(id, finish.id)
      }
      const sections = RAIL_SECTION_THUMBNAILS
      if (wants(sections.platform)) {
        const length = 6
        const group = blockSection(length, 3, 1)
        const edge = sampleModule('platform-edge', station)
        const track = buildModule({
          id: 'preview-platform-track', type: 'track', x: 0, y: -2, z: 0, w: length, d: 3,
          cfg: { line: '', power: 'third-rail' },
        }, ctx)
        const doors = edge?.type === 'platform-edge' ? buildModule({ ...edge, w: length }, ctx) : null
        if (doors) group.add(doors)
        if (track) group.add(track)
        drawSection(sections.platform, group, new THREE.Vector3(1, -1.25, 1.15))
      }
      if (wants(sections.track)) {
        const bridge = sampleModule('bridge', station)
        const group = bridge?.type === 'track' ? buildModule({ ...bridge, w: 6 }, ctx) : null
        if (group) drawSection(sections.track, group, new THREE.Vector3(1, -0.75, 0.85))
      }
      for (const [viewKey, id] of Object.entries(VIEW_THUMBNAILS) as Array<[ViewThumbnailKey, string]>) {
        if (!wants(id)) continue
        drawSection(id, buildViewThumbnail(viewKey), ISO.clone())
      }
      for (const [toolKey, id] of Object.entries(TOOL_THUMBNAILS) as Array<[ToolThumbnailKey, string]>) {
        if (!wants(id)) continue
        drawSection(id, buildToolThumbnail(toolKey, ctx, station, blockSection), ISO.clone())
      }
      for (const [zoneKey, id] of Object.entries(ZONE_THUMBNAILS) as Array<[ZoneThumbnailKey, string]>) {
        if (!wants(id)) continue
        const dir = zoneKey === 'platform' ? new THREE.Vector3(1, -1.25, 1.15) : ISO.clone()
        drawSection(id, buildZoneThumbnail(zoneKey, ctx, station, blockSection), dir)
      }
      for (const side of ['none', 'left', 'right'] as const) {
        const id = STAIR_LIFT_THUMBNAILS[side]
        if (!wants(id)) continue
        station.modules = []
        const mod: Extract<Module, { type: 'stair' }> = {
          id,
          type: 'stair',
          x: 0,
          y: 0,
          z: 0,
          from: { x: 0, y: 0, z: 0 },
          to: { x: 3, y: 0, z: 1 },
          cfg: {
            width: 1.6,
            style: 'straight',
            flights: [{ from: { x: 0, y: 0, z: 0 }, to: { x: 3, y: 0, z: 1 } }],
            ...(side === 'none' ? {} : { stairLift: side }),
          },
        }
        const group = buildModule(mod, ctx)
        if (!group) continue
        // Look up the lower steps from the foot of the flight so left stays on the left,
        // right stays on the right, and the folded lift's front wheelchair panel faces the camera.
        const view = side === 'left'
          ? new THREE.Vector3(-1.35, -0.55, 0.85)
          : side === 'right'
            ? new THREE.Vector3(-1.35, 0.55, 0.85)
            : new THREE.Vector3(-1.35, -0.25, 0.85)
        drawSection(id, group, view)
      }
    }
    const wanted = elevations
      ? rowsFor([...elevations.ids, ...Object.keys(elevations.views ?? {})])
      : rowsFor(options.ids ?? [...MODULE_OPTIONS.map((o) => o.id), 'ticket', 'info', ...Object.values(TUNNEL_LINING_THUMBNAILS), ...Object.values(GATE_FENCE_THUMBNAILS)])
    for (const opt of wanted) {
      // A `lift-car` is sampled as the lift it is a part of; everything else by its own id.
      const sourceId = views?.[opt.id]?.modelId ?? opt.id
      station.modules = []
      let mod = sampleModule(sourceId === 'lift-car' || sourceId === 'lift-shaft' ? 'lift' : sourceId, station, !elevations)
      if (mod?.type === 'checkout') mod = { ...mod, w: counterLength(views?.[opt.id]?.counterLength ?? mod.w) }
      const psdCells = views?.[opt.id]?.psdCells ?? elevations?.psdCells
      if (mod && mod.type === 'platform-edge' && psdCells) mod = { ...mod, w: psdCells }
      if (!mod) continue
      mod = captureRamp(mod, views?.[opt.id]?.ramp ?? elevations?.ramp)
      if (options.cityStyle === 'shanghai' && mod.type === 'exit') mod = { ...mod, cfg: { ...mod.cfg, name: '13号口' } }
      // Bind only the synthetic thumbnail document; no authored station is edited.
      if (options.cityStyle !== undefined && options.cityStyle !== 'guangzhou' && (mod.type === 'guidepost' || (mod.type === 'exit' && mod.cfg.style === 'virtual'))) {
        if (mod.type === 'guidepost') {
          const exit = createModule('exit-virtual', 0, 0, 0, 'preview-exit') as Extract<Module, { type: 'exit' }>
          exit.cfg.name = options.cityStyle === 'shanghai' ? '13号口' : 'C口'
          mod = { ...mod, cfg: { ...mod.cfg, exitId: exit.id } }
          station.modules = [exit]
        } else {
          mod = { ...mod, cfg: { ...mod.cfg, name: options.cityStyle === 'shanghai' ? '13号口' : 'C口' } }
          station.modules = [mod]
        }
      }
      // A 电梯 is stacked to the storeys the caller asked for before anything is measured:
      // its shaft, not its rise, is what a section draws.
      if ((opt.id === 'lift' || opt.id === 'lift-shaft') && (elevations?.liftStoreys ?? 1) > 1 && mod.type === 'lift') {
        for (let i = 1; i < (elevations as PieceElevations).liftStoreys!; i++) mod = liftExtendedUp(mod)
      }
      let group: THREE.Object3D | null
      if (isParkingLotType(opt.id)) {
        const arr = parkingArrangementFromPaletteId(opt.id)
        const dims: Record<string, [number, number]> = {
          perpendicular: [6, 5],
          parallel: [6, 3],
          angled: [9, 5],
          bike: [3, 2],
          plain: [4, 4],
        }
        const [tw, td] = dims[arr] ?? [6, 5]
        const sampleLot: Extract<Module, { type: 'parking-lot' }> = {
          id: `${opt.id}-sample`,
          type: 'parking-lot',
          x: 0,
          y: 0,
          z: 0,
          rot: 0,
          w: tw,
          d: td,
          cfg: { arrangement: arr, ...(arr === 'plain' ? { lines: false } : {}) },
        }
        const sampleGroup = new THREE.Group()
        const lotMesh = buildModule(sampleLot, ctx)
        if (lotMesh) sampleGroup.add(lotMesh)
        if (arr !== 'plain') {
          station.modules = [sampleLot]
          const vehicles = planParkingLotVehicles(sampleLot, arr === 'bike' ? 'medium' : 'sparse', 42, (i) => `${opt.id}-veh-${i}`)
          const shown = vehicles.slice(0, arr === 'bike' ? 2 : 1)
          for (const v of shown) {
            const vm = buildModule(v, ctx)
            if (vm) sampleGroup.add(vm)
          }
          station.modules = []
        }
        group = sampleGroup
      } else if (opt.id === 'tree-forest') {
        const grove = new THREE.Group()
        const cluster: ReadonlyArray<{ x: number; y: number; rot: number; variant?: import('../sim/trees.ts').TreeVariant }> = [
          { x: -0.4, y: 0.9, rot: 0, variant: 'ash-tall' },
          { x: -2.1, y: 0.3, rot: 1, variant: 'pine' },
          { x: 1.7, y: 0.6, rot: 2, variant: 'oak' },
          { x: -1.4, y: -1.3, rot: 3, variant: 'maple' },
          { x: 1.5, y: -1.2, rot: 1, variant: 'blossom' },
          { x: 0.1, y: -0.4, rot: 2, variant: 'aspen' },
          { x: -0.1, y: -2.0, rot: 0, variant: 'bush' },
        ]
        for (const [i, item] of cluster.entries()) {
          const piece = buildModule({
            id: `tree-forest-sample-${i}`,
            type: 'tree',
            x: 0,
            y: 0,
            z: 0,
            rot: item.rot,
            cfg: item.variant ? { variant: item.variant } : {},
          }, ctx)
          if (!piece) continue
          piece.position.set(item.x, item.y, 0)
          grove.add(piece)
        }
        group = grove
      } else if (opt.id === 'tv-double' && mod.type === 'tv') {
        const mate: Extract<Module, { type: 'tv' }> = { ...mod, id: `${mod.id}-back`, rot: 2 }
        station.modules = [mod, mate]
        group = new THREE.Group()
        const front = buildModule(mod, ctx)
        const back = buildModule(mate, ctx)
        if (front) group.add(front)
        if (back) group.add(back)
        station.modules = []
      } else {
        group = buildModule(mod, ctx)
      }
      if (!group) continue
      if (mod.type === 'booth') {
        const { x, y, z, w, h, cfg } = mod
        const seats = boothBenchSpots({ x0: x, y0: y, x1: x + w - 1, y1: y + h - 1, z }, cfg.front, cfg.kind === 'info')
        for (const [i, seat] of seats.entries()) {
          const chair = buildModule({
            id: `${opt.id}-chair-${i}`, type: 'bench', x: seat.x, y: seat.y, z, rot: seat.rot,
            cfg: { auto: true, seatOffset: seat.seatOffset },
          }, ctx)
          if (chair) group.add(chair)
        }
      }
      if (mod.type === 'track' && mod.cfg.tunnelLining === 'blocks') {
        const { cells } = boreTunnel({ ...toState(station), cells: [] }, mod)
        const solid = new Set(cells.map(c => packKey(c.x, c.y, c.z)))
        const chunk = meshChunk(solid, new Map(), 0, 0, 0, undefined, undefined, undefined, cells)
        group.updateMatrixWorld(true)
        const toGroup = group.matrixWorld.clone().invert()
        for (const part of chunk.parts) {
          const geometry = new THREE.BufferGeometry()
          geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
          geometry.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3))
          geometry.setAttribute('color', new THREE.BufferAttribute(part.colors, 3))
          geometry.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2))
          geometry.setIndex(new THREE.BufferAttribute(part.indices, 1))
          const shell = new THREE.Mesh(geometry, finishes.finish(part.finish))
          shell.applyMatrix4(toGroup)
          group.add(shell)
        }
      }
      // A lone palette/catalogue gate has no neighbouring cabinet to receive
      // its far leaf. Hide that leaf in these previews only; the placed model
      // and its animation keep both sides.
      if (options.hideSecondGateDoor && mod.type === 'gate' && (opt.id === 'gate' || opt.id === 'gate-new')) {
        const farLeaf = (group.userData.wing as THREE.Group | undefined)?.getObjectByName('right-leaf')
        if (farLeaf) farLeaf.visible = false
      }

      /**
       * The shaft and its cabin, separately — for **both** passes, not only the section.
       *
       * `LiftModel` leaves the cabin in `userData.liftCabin` with its origin on the cabin floor and
       * bakes it in at the shaft's foot. A sheet that wants to *travel* a cabin, or to draw one at
       * all, needs the two apart: `lift-shaft` is the shaft without it and `lift-car` is the cabin
       * on its own.
       *
       * This used to sit inside the elevation branch, which the `views` path returns before — so a
       * sheet asking for `lift-car` as an **isometric view** was handed the shaft again, byte for
       * byte, and had no way to know: the same picture under two names, each with its own frame.
       * Moving it here is what the comment beside it always claimed.
       */
      if (opt.id === 'lift-car' || opt.id === 'lift-shaft') {
        const cabin = (group as THREE.Group).userData?.liftCabin as THREE.Group | undefined
        if (!cabin) continue
        group.remove(cabin)
        if (opt.id === 'lift-car') {
          disposeObject(group)
          group = cabin
        } else {
          disposeObject(cabin)
        }
      }

      // A piece asked for as a `view` is photographed on the **drawing kit's own axes**, and
      // is finished with here: the elevation path below quarter-turns a long piece and frames
      // it on a flat box, neither of which means anything in an isometric scene. A piece may
      // be asked for both ways, so the two are separate passes over the same built group.
      const view = views?.[opt.id]
      if (view) {
        await drawIsoView(opt.id, view, group)
        scene.remove(group)
        disposeObject(group)
        continue
      }

      if (elevations) {
        // A section is one plane, so every piece in it is seen along the **same** axis —
        // and a piece whose run lies along the viewing axis would come out end-on. So a
        // piece built the long way round is quarter-turned to lie across the page: the
        // section is drawn as a station would be laid out if the escalator ran left to
        // right, not into the paper. (Reassigned inside that turn, hence `let`.)
        let box = objectBox(group)
        const runAlongY = box.max.y - box.min.y > box.max.x - box.min.x
        if (runAlongY) {
          scene.remove(group)
          disposeObject(group)
          // A 扶梯 and a 楼梯 carry their run as a `from`/`to` pair rather than a quarter
          // turn, so turning *them* means swapping the pair's x and y — setting `rot` on
          // one of them is a property the model never reads, which is how the first
          // attempt at this drew an escalator end-on. A 楼梯 keeps a pair per **flight**,
          // and draws those, so every flight is swapped and not just the module's own.
          const swap = (v: { x: number; y: number; z: number }) => ({ ...v, x: v.y, y: v.x })
          const turned =
            'from' in mod && 'to' in mod
              ? {
                  ...mod,
                  from: swap(mod.from),
                  to: swap(mod.to),
                  cfg: {
                    ...(mod as { cfg?: Record<string, unknown> }).cfg,
                    ...('flights' in ((mod as { cfg?: object }).cfg ?? {})
                      ? {
                          flights: (
                            (mod as unknown as { cfg: { flights: Array<{ from: object; to: object }> } }).cfg.flights
                          ).map((f) => ({ ...f, from: swap(f.from as never), to: swap(f.to as never) })),
                        }
                      : {}),
                  },
                }
              : { ...mod, rot: ((mod.rot ?? 0) + 1) % 4 }
          group = buildModule(turned as typeof mod, ctx)
          if (!group) continue
          box = objectBox(group)
        }
        scene.add(group)
        // Square on the piece's +y face, with the frustum *on* the piece's own bounds:
        // nothing is fitted and nothing is cropped. The picture's bottom edge is the
        // piece's own base, so a sheet has only to put that edge on a floor line.
        const px = elevations.pxPerMetre
        const pad = 0.12
        const x0 = box.min.x - pad
        const x1 = box.max.x + pad
        // The picture's bottom edge is the piece's **base**, which is where the game stands
        // it: a 扶梯's lowest drawn point is its lower landing, a 电梯's is the foot of its
        // shaft. Both carry a little more than one storey above the floor they arrive at —
        // an escalator's balustrade, a lift's overrun — and that is left in, because the
        // game draws it and a shaft's headroom is real.
        const z0 = elevations.ramp && (mod.type === 'escalator' || mod.type === 'stair') ? mod.from.z + 1 : box.min.z
        const z1 = box.max.z + pad
        const wPx = Math.max(8, Math.round((x1 - x0) * px))
        const hPx = Math.max(8, Math.round((z1 - z0) * px))
        renderer.setSize(wPx, hPx, false)
        const cx = (x0 + x1) / 2
        const cz = (z0 + z1) / 2
        camera.left = -(x1 - x0) / 2
        camera.right = (x1 - x0) / 2
        camera.top = (z1 - z0) / 2
        camera.bottom = -(z1 - z0) / 2
        camera.up.set(0, 0, 1)
        // From +y looking toward −y, so the picture's right is world +x and a piece cannot
        // come out mirrored. `y` is the viewing axis, so the box's own y only has to hold
        // the piece between the near and far planes.
        // A piece whose readable face points away is turned through 180° about the
        // vertical axis, which in a square-on elevation is a mirror. (Moving the camera to
        // the far side instead changed nothing: these models' screens are double-sided
        // planes and read from behind as well as in front.)
        // The pieces whose readable face points at **-y** — a 售货机's display, a
        // 售票机's screen and sign, a 货架's stock — are shot from that side. The camera
        // is the thing that moves: reflecting the model left-to-right cannot turn it
        // round, which is why the sheet went on showing their backs.
        const fromBack = elevations.flip?.includes(opt.id) ?? false
        camera.position.set(cx, fromBack ? box.min.y - 120 : box.max.y + 120, cz)
        camera.near = 0.01
        camera.far = 400
        camera.lookAt(new THREE.Vector3(cx, (box.min.y + box.max.y) / 2, cz))
        camera.updateProjectionMatrix()
      } else {
      scene.add(group)
      const sphere = objectBox(group).getBoundingSphere(new THREE.Sphere())
      const r = Math.max(0.35, sphere.radius)
      const lining = mod.type === 'track' ? mod.cfg.tunnelLining : undefined
      const half = r * (lining || mod.type === 'roof' || mod.type === 'pillar' ? .99 : mod.type === 'booth' ? 1.06 : 1.22)
      // The frustum follows the **frame's** shape. A square tile is the same
      // arithmetic either way; a wide frame is then margin around a piece of the
      // same size, rather than the same frustum squeezed into it — which is what
      // stretches a model sideways the moment a caller asks for a non-square icon.
      const aspect = frame.height > 0 ? frame.width / frame.height : 1
      camera.left = -half * aspect
      camera.right = half * aspect
      camera.top = half
      camera.bottom = -half
      const dir = lining ? new THREE.Vector3(-1, -.33, lining === 'none' ? .8 : .32).normalize() : viewDir(opt.id)
      // A hung piece fills a whole storey, so its bounding sphere is twice as tall
      // as it is wide and its centre sits *below* the part that reads: the 时钟's
      // dial, the 监控's head. Those two tiles aim a little above the centre, which
      // is what brings the face and the lens into the icon instead of leaving a
      // frame of empty storey around a stem.
      const aim = aimPoint(opt.id, sphere)
      camera.position.copy(aim).addScaledVector(dir, r * 6)
      camera.near = r * 0.02
      camera.far = r * 40
      camera.lookAt(aim)
      camera.updateProjectionMatrix()
      }

      if (opt.id === 'clock-countdown') {
        group.userData.clockRig?.countdown?.update({ phase: 'arrival', seconds: 271 })
      }
      renderer.render(scene, camera)
      out[opt.id] = renderer.domElement.toDataURL('image/png')

      scene.remove(group)
      disposeObject(group)
    }
  } finally {
    disposeModelMaterials(mats)
    ads.dispose()
    lineMaps.dispose()
    // The 站名 ink and the 线网图 boards are minted for the tiles alone: nothing in
    // the scene shares them, so they go with the pass (each wraps a canvas of its
    // own, and the pass is one-shot for the session).
    for (const mat of faceCache.values()) {
      const map = (mat as THREE.MeshBasicMaterial).map
      if (map) map.dispose()
      mat.dispose()
    }
    // The 电视/指示牌 plate textures cached for the pass, plus the per-call wrapper
    // materials around them (which `disposeObject` keeps, so the per-tile teardown
    // above never frees them).
    for (const m of signWrappers) m.dispose()
    for (const t of plateCache.values()) t.dispose()
    for (const m of finishes.finishCache.values()) {
      m.map?.dispose()
      m.dispose()
    }
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return { images: out, layout }
}
