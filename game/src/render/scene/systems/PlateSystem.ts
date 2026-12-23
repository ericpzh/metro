import { cityLineMapSuffix } from '../../lineMapCity.ts'
// PlateSystem — printed light: the 电视 station plates, the 指示牌 faces and
// the 装饰/电视 artwork windows with their refresh cadence (moved verbatim from
// `render/scene.ts`: `makeTvPlate`, `clearTvPlates`, `makeSignPlate`,
// `redrawSignPlates`, `clearSignPlates`, `setSimClock`, `updateAdScreens`).
//
// A plate is a document render that exists only to light its model mesh, which
// is why the textures live here and are rebuilt with the modules they belong
// to. The 电视 content window is the exception: the plate around it never
// changes, only the artwork inside cycles, on its own cadence per screen.

import * as THREE from 'three'
import { nearestTrainService } from '../../stationDisplay.ts'
import { setRailSignal } from '../../models/pieces/RailSignalModel.ts'
import { signLineInk } from '../../presentationEdit.ts'
import { changedModules } from '../../moduleDependencies.ts'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { getLanguage, translate } from '../../../sim/i18n.ts'
import type { TrainService } from '../../../sim/trainSchedule.ts'
import { canvasTexture, litPanelMaterial } from '../../models.ts'
import type { PrintedFace } from '../../models.ts'
import { drawStationDisplay, serviceTvLineStatus, STATION_PLATE, tvLineStatus } from '../../stationDisplay.ts'
import type { TvLineStatus } from '../../stationDisplay.ts'
import { calligraphyPlate, drawCalligraphyPanel } from '../../calligraphyFace.ts'
import { isCalligraphyFontLoaded, loadCalligraphyFont } from '../../calligraphyFontLoader.ts'
import { drawLineMapPlaceholder, lineMapPlaceholderPlate } from '../../lineMapFace.ts'
import { drawSignPanel } from '../../signFace.ts'
import {
  drawTvmMarquee,
  drawTvmScreen,
  TVM_MARQUEE_H,
  TVM_MARQUEE_W,
  TVM_SCREEN_H,
  TVM_SCREEN_W,
} from '../../models/pieces/TvmScreenArt.ts'
import { calligraphyPanelSize, normalizeCalligraphyColour } from '../../../sim/calligraphy.ts'
import { lineMapSpec } from '../../../sim/linemaps.ts'
import { mountedSignBoards, resolveSignBg, signBoardsOf, signBoardsPanel, signFaceBg, signFaceLayout, signPlate } from '../../../sim/sign.ts'
import { normalizeCityStyle, type CityStyle } from '../../../sim/cityStyles.ts'
import { stampAt } from '../../../sim/clock.ts'
import type { SignBoards, SignLayout, SignPanelSize } from '../../../sim/sign.ts'
import type { CalligraphyAxis, CalligraphyStyle, LineDef, Module, StationData } from '../../../sim/types.ts'
import { SceneSystem } from './SceneSystem.ts'
import type { SceneContext } from './SceneSystem.ts'

/** The cache key of one 指示牌 face: the module, the side, and the panel's own size. */
function signPlateKey(id: string, face: 'left' | 'right', panel: SignPanelSize): string {
  return `${id}|${face}|${panel.w.toFixed(3)}x${panel.h.toFixed(3)}`
}

/**
 * How long a 电视 window holds one piece of content before the feed changes it.
 * The range is the point: each screen rolls its own period, so a row of them
 * drifts apart instead of flipping as one wall.
 */
const TV_SWAP_MIN_MS = 6000
const TV_SWAP_MAX_MS = 20000
/** Stagger the first swap so screens do not all change on the first frame. */
export const TV_FIRST_SWAP_MS = 1200
export const TV_SWAP_JITTER_MS = 9000

export class PlateSystem extends SceneSystem {
  /** Wall-mounted 装饰 screens; the poster material each prints is frozen. */
  adScreens: THREE.Mesh[] = []
  /**
   * Live 电视 content windows. Each swaps the artwork in its little window on its
   * own cadence, so a row of them is not one synchronised wall — the frame around
   * it (the station plate) never changes.
   */
  tvScreens: Array<{ screen: THREE.Mesh; moduleId: string; poster: string; nextAt: number }> = []
  /** The lit station plate per 电视 module, drawn from the live document. */
  tvPlates = new Map<string, THREE.CanvasTexture>()
  railSignals: Array<{ group: THREE.Object3D; at: [number, number, number] }> = []

  updateRailSignals(): void {
    for (const { group, at } of this.railSignals) {
      const state = nearestTrainService(this.ctx.stationData?.lines ?? [], this.services, at)?.trainState
      setRailSignal(group, state !== undefined && state !== 'approach', this.ctx.modelMats)
    }
  }

  private services: TrainService[] = []
  private dateText = ''
  private tvInk = new Map<string, string>()
  private tvCoordsModules: StationData['modules'] | undefined
  private tvCoords = new Map<string, readonly [number, number, number]>()
  private pendingTvPlates = new Map<string, {
    tex: THREE.CanvasTexture
    status: TvLineStatus | null
    stationName: string
    clock: string
    dateLabel: string
    cityStyle: CityStyle
    ink: string
  }>()
  /** Enabled by SceneRenderer to spread multi-TV repaints across frames. */
  budgetedTvRepaint = false

  get hasPendingTvPlates(): boolean {
    return this.pendingTvPlates.size > 0
  }

  private tvCoordOf(id: string, data: StationData | null | undefined): readonly [number, number, number] {
    const modules = data?.modules
    if (modules !== this.tvCoordsModules) {
      this.tvCoordsModules = modules
      this.tvCoords.clear()
      if (data) {
        for (const mod of modelNeighbours({ data }, 'tv')) {
          this.tvCoords.set(mod.id, [mod.x + 0.5, mod.y + 0.5, mod.z])
        }
      }
    }
    return this.tvCoords.get(id) ?? [0.5, 0.5, 0]
  }

  private tvStatus(x: number, y: number, z: number) {
    return tvLineStatus(this.ctx.stationData?.lines ?? [], this.services, [x, y, z])
  }
  /**
   * The lit face of each 指示牌 per side (`id|left`, `id|right`), composed from the
   * module's own layout. A board's plate is a document render like the 电视's — it
   * exists only to light the drawn model, which is why both live here and are
   * rebuilt with the modules they belong to.
   */
  signPlates = new Map<string, {
    texture: THREE.CanvasTexture
    material: THREE.Material
    face: 'left' | 'right'
    cityStyle: CityStyle
    bg: string
    previewStamp?: string
  }>()
  /**
   * The printed faces of the two 装饰 pieces that carry the station's own words: a
   * 站名's ink (the station's name, in the piece's hand and axis) and a 线网图's board
   * (the supplied 线网示意图, or the drawn placeholder board until its pixels land).
   * Keyed `id|kind|what it prints`, so a piece whose hand or axis was changed is a new
   * face rather than a repaint — the same mechanism the 指示牌's faces use, for the same
   * reason: they exist only to light the mesh they are bolted to.
   *
   * `owned` says whether **this system** minted the pixels. The map's board is the art
   * cache's (`render/lineMapArt.ts`) and is shared by every map on the same panel, so
   * it is retained and released by that cache and never disposed from here.
   */
  decorPlates = new Map<string, {
    face: PrintedFace
    owned: boolean
    kind: 'calligraphy' | 'linemap'
    calligraphy?: { style: CalligraphyStyle; axis: CalligraphyAxis; panel: { w: number; h: number }; showEnglish?: boolean; colour?: string }
  }>()
  /** Shared TVM touchscreen & marquee plates keyed by city + language. */
  private tvmScreens = new Map<string, {
    texture: THREE.CanvasTexture
    material: THREE.MeshBasicMaterial
    city: CityStyle
    language: ReturnType<typeof getLanguage>
    stationName: string
    hasLineMap: boolean
  }>()
  private tvmMarquees = new Map<string, {
    texture: THREE.CanvasTexture
    material: THREE.MeshBasicMaterial
  }>()
  /**
   * What the 电视 plates were last drawn from: the station's name and, for every
   * line, everything the board prints — its name, colour, direction, both termini,
   * its peak headway and the travel axis the countdown is measured along.
   * Those are the only inputs a **rebuild** can change (the clock and the
   * next-train countdown are redrawn in place by `setSimClock`), so a change to
   * any of them reprints every plate, and nothing else does. A field left out of
   * the stamp is a board that keeps printing the line as it was: the plate is
   * retained by module id, so a rename or a new terminus would never be redrawn.
   */
  private tvPlateStamp = ''
  private lastSimTime: number | null = null
  /**
   * Every plate texture this system minted. A lit face wraps one of these, and the
   * two places that free a builder-minted material's map (`ModuleSystem.clearModules`,
   * `GhostSystem.clearModulePreview`) have to leave a retained plate's pixels alone —
   * the plate outlives the mesh it is printed on.
   */
  private mintedTextures = new WeakSet<THREE.Texture>()

  /** True for a texture this system owns — a 电视 plate or a 指示牌 face. */
  ownsTexture(tex: THREE.Texture | null | undefined): boolean {
    return tex !== null && tex !== undefined && this.mintedTextures.has(tex)
  }

  constructor(ctx: SceneContext) {
    super(ctx)
  }

  /** Release every 电视 station plate. The meshes they were painted for are gone. */
  clearTvPlates(): void {
    for (const tex of this.tvPlates.values()) tex.dispose()
    this.tvPlates.clear()
    this.tvInk.clear()
    this.pendingTvPlates.clear()
  }

  /**
   * Keep the plates of the 电视 the document still has, and drop the rest.
   *
   * A rebuild used to dispose every plate and redraw it — a 640×304 canvas and its
   * upload per television — for an edit that touched one wall. The plate is a
   * function of the module's id (its position only moves the next-train countdown,
   * which `setSimClock` refreshes from worker frames).
   */
  retainTvPlates(data: StationData): void {
    const stamp = `${getLanguage()}|${normalizeCityStyle(data.cityStyle)}|${data.name}|${data.lines
      .map((l) => `${l.id},${l.name},${l.colour},${l.direction},${l.upTerminus},${l.downTerminus},${l.upTerminusEn},${l.downTerminusEn},${l.headwayProfile.peak},${l.travelSign}`)
      .join('|')}`
    if (stamp !== this.tvPlateStamp) {
      this.tvPlateStamp = stamp
      // The board dimensions did not change. Repaint its retained texture;
      // disposing it would strand the map on a retained TV mesh.
      this.tvInk.clear()
    }
    const keep = new Set<string>()
    for (const mod of data.modules) if (mod.type === 'tv') keep.add(mod.id)
    for (const [id, tex] of [...this.tvPlates]) {
      if (keep.has(id)) continue
      tex.dispose()
      this.tvPlates.delete(id)
      this.tvInk.delete(id)
      this.pendingTvPlates.delete(id)
    }
  }

  /**
   * Keep every 指示牌 face whose module, side and panel are unchanged, and drop the
   * rest. Each face is a 512 px/m canvas (≈1.2 MB for a 2 m board), so wiping them
   * all per edit was the most expensive part of a rebuild after the chunks. What is
   * kept is the canvas, its texture and its material: `redrawSignPlates` still
   * repaints the pixels from the live document, so a 线路 edit reaches a retained
   * face, and only the allocation is saved.
   */
  retainSignPlates(data: StationData): void {
    const keep = new Set<string>()
    for (const mod of data.modules) {
      if (mod.type !== 'sign') continue
      const panel = signBoardsPanel(mountedSignBoards(mod.cfg.mount, signBoardsOf(mod.cfg, data)))
      keep.add(signPlateKey(mod.id, 'left', panel))
      keep.add(signPlateKey(mod.id, 'right', panel))
    }
    for (const [key, entry] of [...this.signPlates]) {
      if (keep.has(key)) continue
      entry.texture.dispose()
      entry.material.dispose()
      this.signPlates.delete(key)
    }
  }

  /** Release every 指示牌 face. Called with the modules, like `clearTvPlates`. */
  clearSignPlates(): void {
    for (const entry of this.signPlates.values()) {
      entry.texture.dispose()
      // The material is minted per face and per rebuild, so it goes with the texture
      // it wraps: `disposeObject` keeps materials (most are shared), so this is the
      // only thing that frees these.
      entry.material.dispose()
    }
    this.signPlates.clear()
  }

  /**
   * The lit face of one 指示牌 on one side, cached per module **and panel**.
   *
   * `layout` is that face's own board — 正面 for the left face, 背面 for the right —
   * and it is drawn by `render/signFace.ts` with the line shields reading the
   * **live** station document, so recolouring 1号线 reprints every board that
   * carries its shield and nothing else about the sign has to change.
   *
   * The texture is cut to the **pair's panel** (`signBoardsPanel`), not to the face
   * on it: the two faces are two plates on one piece of hardware, so they share a
   * size, and a short back prints on the same steel as a long front. That size is
   * part of the cache key — a sign that grew since its plate was minted needs a new
   * texture, not a redraw, so the key carries the panel's metres and a stale entry
   * can never be handed to a mesh cut to a different size.
   *
   * What goes back to the model is a **material** — a `MeshBasicMaterial` whose map
   * is that texture, exactly as every other printed panel in `models.ts` is built.
   * Returning the bare texture was the bug that left every sign face black: a mesh
   * cannot draw a texture in place of a material, so the face vanished and the
   * model's own dark lightbox showed through.
   */
  makeSignPlate(id: string, layout: SignLayout, face: 'left' | 'right', panel: SignPanelSize, bg?: string): THREE.Material {
    const key = signPlateKey(id, face, panel)
    const cityStyle = normalizeCityStyle(this.ctx.stationData?.cityStyle)
    const resolvedBg = resolveSignBg(bg, cityStyle)
    const isPlaced = this.ctx.stationData?.modules.some((m) => m.id === id) ?? false
    const previewStamp = isPlaced ? undefined : `${cityStyle}|${resolvedBg}|${JSON.stringify(layout)}`
    const existing = this.signPlates.get(key)
    if (existing) {
      const styleChanged = existing.cityStyle !== cityStyle || existing.bg !== resolvedBg
      const previewChanged = previewStamp !== undefined && existing.previewStamp !== previewStamp
      if (styleChanged || previewChanged) {
        const canvas = existing.texture.image as HTMLCanvasElement | undefined
        const g = canvas?.getContext('2d')
        if (canvas && g) {
          const lines = this.ctx.stationData?.lines ?? []
          drawSignPanel(g, layout, { lines, panel, cityStyle, bg }, face)
          existing.texture.needsUpdate = true
          existing.cityStyle = cityStyle
          existing.bg = resolvedBg
          existing.previewStamp = previewStamp
        }
      }
      return existing.material
    }
    const lines = this.ctx.stationData?.lines ?? []
    const plate = signPlate(panel)
    const texture = canvasTexture(plate.width, plate.height, (g) => {
      drawSignPanel(g, layout, { lines, panel, cityStyle, bg }, face)
    })
    const material = litPanelMaterial(texture)
    this.mintedTextures.add(texture)
    this.signPlates.set(key, { texture, material, face, cityStyle, bg: resolvedBg, previewStamp })
    return material
  }

  /**
   * Redraw every 指示牌 face in place, from the live document.
   */
  redrawSignPlates(previous?: StationData): void {
    if (this.signPlates.size === 0) return
    const data = this.ctx.stationData
    const lines = data?.lines ?? []
    const cityStyle = normalizeCityStyle(data?.cityStyle)
    const cityChanged = previous !== undefined && normalizeCityStyle(previous.cityStyle) !== cityStyle
    const sameLines = previous && (previous.lines === lines || JSON.stringify(previous.lines) === JSON.stringify(lines))
    if (previous && data && !cityChanged && sameLines && !changedModules(previous, data).some(m => m.type === 'sign')) return
    const old = new Map(previous?.modules.map(m => [m.id, m]))
    for (const [key, entry] of this.signPlates) {
      const id = key.slice(0, key.indexOf('|'))
      const mod = data?.modules.find((m) => m.id === id)
      if (!mod || mod.type !== 'sign') continue
      if (!cityChanged && sameLines && JSON.stringify(old.get(id)) === JSON.stringify(mod)) continue
      const boards = mountedSignBoards(mod.cfg.mount, signBoardsOf(mod.cfg, this.ctx.stationData))
      const faceName = entry.face === 'right' ? 'back' : 'front'
      const layout = signFaceLayout(boards, faceName)
      const bg = signFaceBg(boards, faceName)
      const previousMod = old.get(id)
      if (!cityChanged && previous && previousMod?.type === 'sign' && JSON.stringify(previousMod) === JSON.stringify(mod)) {
        const oldLayout = signFaceLayout(signBoardsOf(previousMod.cfg, previous), faceName)
        const ink = signLineInk(oldLayout, previous.lines)
        if (ink !== null && ink === signLineInk(layout, lines) && JSON.stringify(oldLayout) === JSON.stringify(layout)) continue
      }
      const canvas = entry.texture.image as HTMLCanvasElement | undefined
      const g = canvas?.getContext('2d')
      if (!canvas || !g) continue
      const panel = signBoardsPanel(boards)
      const plate = signPlate(panel)
      if (canvas.width !== plate.width || canvas.height !== plate.height) continue
      drawSignPanel(g, layout, { lines, panel, cityStyle, bg }, entry.face)
      entry.cityStyle = cityStyle
      entry.bg = resolveSignBg(bg, cityStyle)
      entry.texture.needsUpdate = true
    }
  }

  /**
   * Repaint one 指示牌's faces in place after a boards-only change, from the
   * boards handed in rather than the live document.
   */
  repaintSignPreview(id: string, boards: SignBoards, lines: readonly LineDef[], city?: CityStyle): void {
    const panel = signBoardsPanel(boards)
    const plate = signPlate(panel)
    const cityStyle = normalizeCityStyle(city ?? this.ctx.stationData?.cityStyle)
    const faces = [
      { face: 'left', layout: signFaceLayout(boards, 'front'), bg: signFaceBg(boards, 'front') },
      { face: 'right', layout: signFaceLayout(boards, 'back'), bg: signFaceBg(boards, 'back') },
    ] as const
    for (const { face, layout, bg } of faces) {
      const entry = this.signPlates.get(signPlateKey(id, face, panel))
      if (!entry) continue
      const canvas = entry.texture.image as HTMLCanvasElement | undefined
      const g = canvas?.getContext('2d')
      if (!canvas || !g) continue
      if (canvas.width !== plate.width || canvas.height !== plate.height) continue
      drawSignPanel(g, layout, { lines: [...lines], panel, cityStyle, bg }, face)
      entry.cityStyle = cityStyle
      entry.bg = resolveSignBg(bg, cityStyle)
      entry.texture.needsUpdate = true
    }
  }

  /* ------------------------------------- the station's own words (装饰) */

  /**
   * The cache key of one 站名 or 线网图 face: the module **and** what it prints.
   *
   * The two pieces carry the station's own words rather than a composed document, so
   * what their plate depends on is the piece's own choice (a hand and an axis, a
   * panel's size) — and the *document* behind it, which is why `redrawDecorPlates`
   * repaints rather than re-keys when the station is renamed or a line is
   * recoloured. A key includes the piece so two inscriptions in the same hand on
   * different panels are two textures, exactly as two 指示牌 faces are.
   */
  private decorPlateKey(mod: Module): string | null {
    if (mod.type === 'calligraphy') {
      const axis = mod.cfg?.axis === 'v' ? 'v' : 'h'
      const panel = calligraphyPanelSize(axis, mod.w, mod.panelH)
      const colour = normalizeCalligraphyColour(mod.cfg?.colour)
      return `${mod.id}|calligraphy|${mod.cfg?.style ?? 'kai'}|${axis}|${panel.w.toFixed(3)}x${panel.h.toFixed(3)}|${!!mod.cfg?.showEnglish}${colour ? `|ink=${colour}` : ''}`
    }
    if (mod.type === 'linemap') {
      const spec = lineMapSpec(mod.cfg?.mount)
      return `${mod.id}|linemap|${spec.panelW.toFixed(3)}x${spec.panelH.toFixed(3)}${getLanguage() === 'en' ? '|en' : ''}${cityLineMapSuffix(this.ctx.stationData?.cityStyle)}`
    }
    return null
  }

  /**
   * Keep every inscription and map whose module and parameters are unchanged, and
   * drop the rest — the same bargain `retainSignPlates` makes, for the same reason:
   * the plate is the expensive part of a rebuild (a 512 px/m canvas per piece), and
   * `redrawDecorPlates` still repaints the pixels from the live document, so what is
   * saved is the allocation and not the accuracy.
   */
  retainDecorPlates(data: StationData): void {
    const keep = new Set<string>()
    let hasStandardTvm = false
    for (const mod of data.modules) {
      const key = this.decorPlateKey(mod)
      if (key !== null) keep.add(key)
      if (mod.type === 'tvm' && mod.cfg?.variant !== 'recharge' && mod.cfg?.variant !== 'recharge-wall') {
        hasStandardTvm = true
      }
    }
    const drop = (entry: { face: PrintedFace; owned: boolean }): void => {
      if (!entry.owned) return
      entry.face.texture?.dispose()
      entry.face.material.dispose()
    }
    for (const [key, entry] of [...this.decorPlates]) {
      // A **placeholder** map board is dropped the moment the supplied poster is in
      // hand: its key is the same, so leaving it in the cache would keep the drawn
      // board on the wall for the session instead of the artwork.
      const stalePlaceholder = entry.kind === 'linemap' && entry.owned && this.ctx.lineMaps?.ready(this.ctx.stationData?.cityStyle) === true
      if (!stalePlaceholder && keep.has(key)) continue
      drop(entry)
      this.decorPlates.delete(key)
    }
    const activeTvmKey = hasStandardTvm ? `${normalizeCityStyle(data.cityStyle)}|${getLanguage()}` : null
    for (const [key, entry] of [...this.tvmScreens]) {
      if (key === activeTvmKey) continue
      entry.texture.dispose()
      entry.material.dispose()
      this.tvmScreens.delete(key)
    }
    for (const [key, entry] of [...this.tvmMarquees]) {
      if (key === activeTvmKey) continue
      entry.texture.dispose()
      entry.material.dispose()
      this.tvmMarquees.delete(key)
    }
  }

  /** Release every 站名 / 线网图 / 售票机 face this system minted. The art cache keeps its own. */
  clearDecorPlates(): void {
    for (const entry of this.decorPlates.values()) {
      if (!entry.owned) continue
      entry.face.texture?.dispose()
      entry.face.material.dispose()
    }
    this.decorPlates.clear()
    for (const entry of this.tvmScreens.values()) {
      entry.texture.dispose()
      entry.material.dispose()
    }
    this.tvmScreens.clear()
    for (const entry of this.tvmMarquees.values()) {
      entry.texture.dispose()
      entry.material.dispose()
    }
    this.tvmMarquees.clear()
  }

  private tvmStationLabel(language: ReturnType<typeof getLanguage>): string {
    const data = this.ctx.stationData
    if (!data) return ''
    return (language === 'en' ? (data.nameEn || data.name) : data.name) ?? ''
  }

  /** Shared TVM touchscreen material (LHS city line map + RHS price grid) for `city`. */
  makeTvmScreenMaterial(city: CityStyle): THREE.Material {
    const normalized = normalizeCityStyle(city)
    const language = getLanguage()
    const key = `${normalized}|${language}`
    const stationName = this.tvmStationLabel(language)
    const lineMapImage = this.ctx.lineMaps?.image?.(normalized) ?? null
    const hasLineMap = lineMapImage !== null
    const existing = this.tvmScreens.get(key)
    if (existing) {
      if (existing.stationName !== stationName || existing.hasLineMap !== hasLineMap) {
        const g = (existing.texture.image as HTMLCanvasElement | undefined)?.getContext('2d')
        if (g) {
          drawTvmScreen(g, { city: normalized, language, stationName, lineMapImage })
          existing.texture.needsUpdate = true
          existing.stationName = stationName
          existing.hasLineMap = hasLineMap
        }
      }
      return existing.material
    }
    const texture = canvasTexture(TVM_SCREEN_W, TVM_SCREEN_H, (g) => {
      drawTvmScreen(g, { city: normalized, language, stationName, lineMapImage })
    }, true, true)
    texture.userData.livePanel = true
    const material = new THREE.MeshBasicMaterial({ name: 'screen', map: texture, side: THREE.DoubleSide })
    this.mintedTextures.add(texture)
    this.tvmScreens.set(key, { texture, material, city: normalized, language, stationName, hasLineMap })
    return material
  }

  /** Shared 512×128 TVM marquee material for `city` and the active language. */
  makeTvmMarqueeMaterial(city: CityStyle): THREE.Material {
    const normalized = normalizeCityStyle(city)
    const language = getLanguage()
    const key = `${normalized}|${language}`
    const existing = this.tvmMarquees.get(key)
    if (existing) return existing.material
    const texture = canvasTexture(TVM_MARQUEE_W, TVM_MARQUEE_H, (g) => {
      drawTvmMarquee(g, normalized, language)
    })
    const material = new THREE.MeshBasicMaterial({ name: 'tvmMarquee', map: texture })
    this.mintedTextures.add(texture)
    this.tvmMarquees.set(key, { texture, material })
    return material
  }

  /** Repaint retained TVM screens in place when a city line map finishes decoding or the station is renamed. */
  repaintTvmScreens(): boolean {
    let changed = false
    for (const entry of this.tvmScreens.values()) {
      const stationName = this.tvmStationLabel(entry.language)
      const lineMapImage = this.ctx.lineMaps?.image?.(entry.city) ?? null
      const hasLineMap = lineMapImage !== null
      if (entry.stationName === stationName && entry.hasLineMap === hasLineMap) continue
      const g = (entry.texture.image as HTMLCanvasElement | undefined)?.getContext('2d')
      if (!g) continue
      drawTvmScreen(g, { city: entry.city, language: entry.language, stationName, lineMapImage })
      entry.texture.needsUpdate = true
      entry.stationName = stationName
      entry.hasLineMap = hasLineMap
      changed = true
    }
    return changed
  }

  /**
   * The ink of one 站名: the **live** station name, in the piece's hand and axis,
   * cut to the panel the piece carries.
   *
   * A material, like every other printed face here — and a **transparent** one, since
   * an inscription is brush strokes on the wall rather than a printed board: the
   * pixels the brush does not cover must be the wall's, not a ground of the plate's.
   */
  makeCalligraphyPlate(id: string, spec: { style: CalligraphyStyle; axis: CalligraphyAxis; panel: { w: number; h: number }; showEnglish?: boolean; colour?: string }): PrintedFace {
    const colour = normalizeCalligraphyColour(spec.colour) ?? undefined
    const key = `${id}|calligraphy|${spec.style}|${spec.axis}|${spec.panel.w.toFixed(3)}x${spec.panel.h.toFixed(3)}|${!!spec.showEnglish}${colour ? `|ink=${colour}` : ''}`
    const existing = this.decorPlates.get(key)
    if (existing) return existing.face
    const text = this.ctx.stationData?.name ?? ''
    const plate = calligraphyPlate(spec.panel)
    const texture = canvasTexture(plate.width, plate.height, (g) => {
      drawCalligraphyPanel(g, { text, english: spec.showEnglish ? this.ctx.stationData?.nameEn : undefined, style: spec.style, axis: spec.axis, colour, panel: spec.panel })
    })
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.FrontSide })
    this.mintedTextures.add(texture)
    const face: PrintedFace = { material, texture }
    this.decorPlates.set(key, {
      face,
      owned: true,
      kind: 'calligraphy',
      calligraphy: { style: spec.style, axis: spec.axis, panel: { w: spec.panel.w, h: spec.panel.h }, showEnglish: spec.showEnglish, colour },
    })
    if (!isCalligraphyFontLoaded(spec.style)) {
      void loadCalligraphyFont(spec.style, { sample: text }).then((ok) => {
        if (ok && !this.ctx.disposed) this.repaintCalligraphyStyle(spec.style)
      })
    }
    return face
  }

  /** Repaint retained calligraphy plates (placed and preview) once a bundled `.ttf` finishes loading. */
  repaintCalligraphyStyle(style: CalligraphyStyle): void {
    const text = this.ctx.stationData?.name ?? ''
    const nameEn = this.ctx.stationData?.nameEn
    let repainted = false
    for (const entry of this.decorPlates.values()) {
      if (entry.kind !== 'calligraphy' || !entry.owned || !entry.face.texture || entry.calligraphy?.style !== style) continue
      const canvas = entry.face.texture.image as HTMLCanvasElement | undefined
      const g = canvas?.getContext('2d')
      if (!canvas || !g) continue
      g.clearRect(0, 0, canvas.width, canvas.height)
      drawCalligraphyPanel(g, {
        text,
        english: entry.calligraphy.showEnglish ? nameEn : undefined,
        style: entry.calligraphy.style,
        axis: entry.calligraphy.axis,
        colour: entry.calligraphy.colour,
        panel: entry.calligraphy.panel,
      })
      entry.face.texture.needsUpdate = true
      repainted = true
    }
    if (repainted) this.ctx.onCalligraphyFontLoaded?.()
  }

  /**
   * The board of one 线网图: the **supplied poster** once its pixels are in hand
   * (`render/lineMapArt.ts`), and the drawn placeholder board before that.
   *
   * One face serves **both** faces of the free-standing totem — each is its own plane
   * turned to its own side, so neither is a mirror of the other and the one map reads
   * correctly from either. The art's quad carries the poster's own UV window (a real
   * image is cropped to the panel, never stretched), which is why a face carries its
   * geometry as well as its material: the drawn placeholder is cut to the panel and
   * needs no window of its own.
   */
  makeLineMapPlate(id: string, panel: { w: number; h: number }): PrintedFace {
    const key = `${id}|linemap|${panel.w.toFixed(3)}x${panel.h.toFixed(3)}${getLanguage() === 'en' ? '|en' : ''}${cityLineMapSuffix(this.ctx.stationData?.cityStyle)}`
    const existing = this.decorPlates.get(key)
    if (existing) return existing.face
    const art = this.ctx.lineMaps
    if (art?.ready(this.ctx.stationData?.cityStyle)) {
      const painted = art.face(panel.w, panel.h, this.ctx.stationData?.cityStyle)
      // The art owns its texture and material (every map on this panel shares them), so
      // the ownership tests that free a module's maps must leave them alone.
      if (painted.material.map) this.mintedTextures.add(painted.material.map)
      const face: PrintedFace = { material: painted.material, geometry: painted.geometry }
      this.decorPlates.set(key, { face, owned: false, kind: 'linemap' })
      return face
    }
    const lines = this.ctx.stationData?.lines ?? []
    const stationName = this.ctx.stationData?.name ?? ''
    const plate = lineMapPlaceholderPlate(panel)
    const texture = canvasTexture(plate.width, plate.height, (g) => {
      drawLineMapPlaceholder(g, { lines, stationName, panel })
    })
    const material = litPanelMaterial(texture)
    this.mintedTextures.add(texture)
    const face: PrintedFace = { material, texture }
    this.decorPlates.set(key, { face, owned: true, kind: 'linemap' })
    return face
  }

  /**
   * Redraw every **drawn** inscription and placeholder map in place, from the live
   * document.
   *
   * This is where a **rename** and a **line edit** land: the plates outlive the meshes
   * they are printed on (they are retained by key), so without this a station renamed
   * after its 站名 was hung would keep its old name on the wall for the session.
   * Redrawing rather than re-keying keeps the allocations, exactly as
   * `redrawSignPlates` does for the 指示牌's shields.
   *
   * The map's **artwork** is a supplied poster and does not depend on the document, so
   * its face is skipped — a line edit cannot change a picture of the whole network.
   */
  redrawDecorPlates(previous?: StationData): void {
    this.repaintTvmScreens()
    if (this.decorPlates.size === 0) return
    const data = this.ctx.stationData
    if (!data) return
    const mapInk = (d: StationData) => d.lines.map(l=>[l.id,l.name,l.colour,l.stations])
    const sameWords = previous && previous.name === data.name && previous.nameEn === data.nameEn &&
      (previous.lines === data.lines || JSON.stringify(mapInk(previous)) === JSON.stringify(mapInk(data)))
    if (previous && sameWords && !changedModules(previous, data).some(m => m.type === 'calligraphy' || m.type === 'linemap')) return
    const old = new Map(previous?.modules.map(m => [m.id, m]))
    for (const [key, entry] of this.decorPlates) {
      if (!entry.owned || !entry.face.texture) continue
      const id = key.slice(0, key.indexOf('|'))
      const mod = data.modules.find((m) => m.id === id)
      if (!mod) continue
      if (sameWords && JSON.stringify(old.get(id)) === JSON.stringify(mod)) continue
      const canvas = entry.face.texture.image as HTMLCanvasElement | undefined
      const g = canvas?.getContext('2d')
      if (!canvas || !g) continue
      if (mod.type === 'calligraphy') {
        if (previous && previous.name === data.name && previous.nameEn === data.nameEn && JSON.stringify(old.get(id)) === JSON.stringify(mod)) continue
        const axis = mod.cfg?.axis === 'v' ? 'v' : 'h'
        const panel = calligraphyPanelSize(axis, mod.w, mod.panelH)
        const plate = calligraphyPlate(panel)
        // A panel that changed size needs a new texture, not a repaint: the mesh's
        // own geometry is rebuilt with the modules, so the plate only has to match it.
        if (canvas.width !== plate.width || canvas.height !== plate.height) continue
        // The ink has no ground, so the old strokes have to be taken off the canvas
        // before the new ones go down — a redraw over a redraw would double-print.
        g.clearRect(0, 0, canvas.width, canvas.height)
        drawCalligraphyPanel(g, { text: data.name, english: mod.cfg?.showEnglish ? data.nameEn : undefined, style: mod.cfg?.style ?? 'kai', axis, colour: mod.cfg?.colour, panel })
        entry.face.texture.needsUpdate = true
      } else if (mod.type === 'linemap') {
        const spec = lineMapSpec(mod.cfg?.mount)
        const panel = { w: spec.panelW, h: spec.panelH }
        const plate = lineMapPlaceholderPlate(panel)
        if (canvas.width !== plate.width || canvas.height !== plate.height) continue
        // The placeholder board paints its own ground edge to edge, so it needs no
        // clearing.
        drawLineMapPlaceholder(g, { lines: data.lines, stationName: data.name, panel })
        entry.face.texture.needsUpdate = true
      }
    }
  }

  /** Station plate for one TV, with service selected from its nearest track (§6.5). */
  makeTvPlate(id: string, x: number, y: number): THREE.Texture {
    const existing = this.tvPlates.get(id)
    const cityStyle = normalizeCityStyle(this.ctx.stationData?.cityStyle)
    if (existing) {
      if (!this.tvInk.has(id)) {
        const mod = modelNeighbours({ data: this.ctx.stationData ?? undefined }, 'tv').find(m => m.id === id)
        const status = this.tvStatus(x, y, mod?.z ?? 0)
        const g = (existing.image as HTMLCanvasElement)?.getContext('2d')
        if (g) {
          drawStationDisplay(g, status, this.ctx.stationData?.name ?? '', this.ctx.clockText, this.dateText, cityStyle)
          existing.needsUpdate = true
        }
      }
      return existing
    }
    const mod = modelNeighbours({ data: this.ctx.stationData ?? undefined }, 'tv').find(m => m.id === id)
    const status = this.tvStatus(x, y, mod?.z ?? 0)
    // Live atlas patches read these pixels on the CPU; keep the source there too
    // so a clock change never waits for a GPU-backed canvas readback.
    const t = canvasTexture(STATION_PLATE.width, STATION_PLATE.height, (g) => {
      drawStationDisplay(g, status, this.ctx.stationData?.name ?? '', this.ctx.clockText, this.dateText, cityStyle)
    }, true, true)
    t.userData.livePanel = true
    this.mintedTextures.add(t)
    this.tvPlates.set(id, t)
    return t
  }

  private static statusInkKey(status: TvLineStatus | null): string {
    if (!status) return ''
    let key = `${status.name}\0${status.colour}\0${status.terminus}`
    for (let i = 0; i < status.arrivals.length; i++) {
      const a = status.arrivals[i]
      key += `\0${a.minutes}:${a.atPlatform ? 1 : 0}:${a.arriving ? 1 : 0}`
    }
    return key
  }

  private paintTvPlate(
    id: string,
    tex: THREE.CanvasTexture,
    status: TvLineStatus | null,
    stationName: string,
    clock: string,
    dateLabel: string,
    cityStyle: CityStyle,
    ink: string,
  ): void {
    this.tvInk.set(id, ink)
    const g = (tex.image as HTMLCanvasElement).getContext('2d')
    if (!g) return
    drawStationDisplay(g, status, stationName, clock, dateLabel, cityStyle)
    tex.needsUpdate = true
  }

  /** Repaint up to `budget` queued TVs, prioritizing visible ones first. */
  flushTvPlates(budget = 1, isVisible?: (id: string) => boolean): number {
    if (this.pendingTvPlates.size === 0 || budget <= 0) return 0
    let painted = 0
    if (isVisible) {
      for (const [id, item] of this.pendingTvPlates) {
        if (!isVisible(id)) continue
        this.pendingTvPlates.delete(id)
        if (this.tvInk.get(id) === item.ink) continue
        this.paintTvPlate(id, item.tex, item.status, item.stationName, item.clock, item.dateLabel, item.cityStyle, item.ink)
        if (++painted >= budget) return painted
      }
    }
    for (const [id, item] of this.pendingTvPlates) {
      this.pendingTvPlates.delete(id)
      if (this.tvInk.get(id) === item.ink) continue
      this.paintTvPlate(id, item.tex, item.status, item.stationName, item.clock, item.dateLabel, item.cityStyle, item.ink)
      if (++painted >= budget) break
    }
    return painted
  }

  /** Refresh on every worker frame, uploading only when the printed arrivals or clock change. */
  setSimClock(simTime: number, services: TrainService[] = []): void {
    this.lastSimTime = simTime
    this.services = services
    this.updateRailSignals()
    const data = this.ctx.stationData
    const stamp = stampAt(simTime, data?.calendar)
    this.ctx.clockText = stamp.clock
    this.dateText = translate(stamp.dateLabel)
    if (!this.tvPlates.size) return
    const lines = data?.lines ?? []
    const lineById = new Map<string, LineDef>()
    for (const line of lines) lineById.set(line.id, line)
    const validServices: TrainService[] = []
    const serviceStatuses: Array<TvLineStatus | null> = []
    const serviceKeys: string[] = []
    for (const service of services) {
      if (!lineById.has(service.lineId)) continue
      validServices.push(service)
      const status = serviceTvLineStatus(lines, service, lineById)
      serviceStatuses.push(status)
      serviceKeys.push(PlateSystem.statusInkKey(status))
    }
    const fallbackStatus = serviceTvLineStatus(lines, undefined, lineById)
    const fallbackKey = PlateSystem.statusInkKey(fallbackStatus)
    const stationName = data?.name ?? ''
    const cityStyle = normalizeCityStyle(data?.cityStyle)
    const baseInk = `\x01${getLanguage()}\x01${cityStyle}\x01${stationName}\x01${stamp.clock}\x01${stamp.dateLabel}`
    for (const [id, tex] of this.tvPlates) {
      const coord = this.tvCoordOf(id, data)
      let bestIndex = -1
      let bestDist = Infinity
      for (let i = 0; i < validServices.length; i++) {
        const service = validServices[i]
        const dx = coord[0] - service.x
        const dy = coord[1] - service.y
        const along = Math.max(0, Math.abs(dx * service.fx + dy * service.fy) - service.halfLength)
        const across = dx * service.fy - dy * service.fx
        const dist = along * along + across * across + (coord[2] - service.z) * (coord[2] - service.z)
        if (dist < bestDist) {
          bestDist = dist
          bestIndex = i
        }
      }
      const status = bestIndex >= 0 ? serviceStatuses[bestIndex] : fallbackStatus
      const ink = (bestIndex >= 0 ? serviceKeys[bestIndex] : fallbackKey) + baseInk
      if (this.tvInk.get(id) === ink) {
        this.pendingTvPlates.delete(id)
        continue
      }
      if (this.budgetedTvRepaint) {
        this.pendingTvPlates.set(id, { tex, status, stationName, clock: stamp.clock, dateLabel: stamp.dateLabel, cityStyle, ink })
      } else {
        this.paintTvPlate(id, tex, status, stationName, stamp.clock, stamp.dateLabel, cityStyle, ink)
      }
    }
  }

  /** A paused settings edit can finish rendering after its worker acknowledgement.
   * Reconcile the retained screen pixels with the latest document in either order. */
  refreshSettings(): void {
    if (this.lastSimTime !== null) this.setSimClock(this.lastSimTime, this.services)
  }

  /**
   * The content window's cadence. A 电视 updates the *feed* in its window every so
   * often, so this swaps the artwork — never the station plate around it — on a
   * period drawn per screen from the kit's own range, with a fresh period rolled
   * after each swap. Two screens side by side therefore drift apart instead of
   * flipping together, which is what the reference photo's wall of TVs looks like.
   */
  updateAdScreens(now: number): boolean {
    let changed = false
    for (const tv of this.tvScreens) {
      if (now < tv.nextAt) continue
      const win = tv.screen.userData.adWindow as { x: number; z: number; w: number; h: number } | undefined
      if (win && this.ctx.ads) {
        const next = this.ctx.ads.adWindow(win.w, win.h)
        // Preserve active section clipping on newly minted ad-window materials.
        const prevClip = (tv.screen.material as THREE.Material).clippingPlanes
        if ((prevClip?.length ?? 0) !== (next.material.clippingPlanes?.length ?? 0) ||
            (prevClip?.length && next.material.clippingPlanes?.[0] !== prevClip[0])) {
          next.material.clippingPlanes = prevClip
          next.material.needsUpdate = true
        }
        // The quad is `adArt`'s and is shared with every screen on this panel size,
        // so it is never disposed here — only re-pointed. The material is shared
        // from the ad cache too, so it is only dropped, never disposed.
        tv.screen.geometry = next.geometry
        tv.screen.material = next.material
        tv.screen.userData.adPoster = next.slug
        tv.poster = next.slug
        changed = true
      }
      tv.nextAt = now + TV_SWAP_MIN_MS + Math.random() * (TV_SWAP_MAX_MS - TV_SWAP_MIN_MS)
    }
    return changed
  }
}
