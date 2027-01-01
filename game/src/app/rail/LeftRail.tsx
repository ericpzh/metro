import { translate, t } from '../../sim/i18n.ts'
import { useLanguage } from '../i18n.ts'
// The build rail (left column) shell.
//
// A blueprint-styled stack of single-concept folders grouped under non-clickable
// section headers (`RAIL_SECTIONS` / `RAIL_FOLDERS` in `rail/helpers.ts`).
// Folder chrome is shared with the Unity browser shell.

import { useEffect, useRef, useState } from 'react'
import { FACILITY_OPTIONS, folderForModule, folderTiles, isFacilityBrush, useStore } from '../store.ts'
import type { ModuleFolder, Tool } from '../store.ts'
import { FINISH_LIST, finishBaseId } from '../../sim/finishes.ts'
import { RAIL_FOLDERS, RAIL_FOLDER_LABEL_KEYS, RAIL_SECTIONS, RAIL_SECTION_LABEL_KEYS, REVEAL_SETTLE_MS, armedRailTile, findSelectedTrack, revealScrollDelta, subMenuForTool, toolsFolderTiles, zoneFolderTiles } from './helpers.ts'
import type { FolderKey, RailFolderKey, SubMenuKey } from './helpers.ts'
import { Folder } from './shared/Folder.tsx'
export { Folder } from './shared/Folder.tsx'
import { TileGrid } from './shared/TileGrid.tsx'
import { TileHoverCard, type TileHoverAnchor } from './shared/TileHoverCard.tsx'
import { placementInfoForTile } from './placementInfo.ts'
import { ToolsFolder } from './folders/ToolsFolder.tsx'
import { StructureFolder } from './folders/StructureFolder.tsx'
import { RailFolder } from './folders/RailFolder.tsx'
import { ConcourseFolder } from './folders/ConcourseFolder.tsx'
import { ZoneFolder } from './folders/ZoneFolder.tsx'
import { PaintFolder } from './folders/PaintFolder.tsx'

const FOLDER_FOR_TOOL: Record<Tool, RailFolderKey> = {
  quick: 'rail',
  select: 'tools',
  pick: 'tools',
  block: 'structure',
  wall: 'structure',
  delete: 'tools',
  move: 'tools',
  module: 'concourse',
  paint: 'surfaces',
  zone: 'zones',
  rail: 'rail',
  tunnel: 'rail',
}

/** The rail's own folder keys, so a 信息栏 folder's Alt+number is not folded here. */
const RAIL_FOLDER_KEYS: ReadonlySet<string> = new Set(RAIL_FOLDERS.map((f) => f.key))

const INITIAL_OPEN: Record<RailFolderKey, boolean> = {
  tools: true,
  structure: true,
  rail: false,
  access: false,
  partitions: false,
  concourse: false,
  wayfinding: false,
  advertising: false,
  screens: false,
  utilities: false,
  security: false,
  shops: false,
  restroom: false,
  office: false,
  street: false,
  landscape: false,
  surfaces: false,
  zones: false,
}

export function LeftRail(): React.ReactElement {
  useLanguage()
  const tool = useStore((s) => s.tool)
  const moduleType = useStore((s) => s.moduleType)
  const paintFinish = useStore((s) => s.paintFinish)
  const paintBase = finishBaseId(paintFinish)
  const zoneBrush = useStore((s) => s.zoneBrush)
  const selected = useStore((s) => s.selected)
  const stationModules = useStore((s) => s.station.modules)
  const stationEpoch = useStore((s) => s.stationEpoch)
  const railRef = useRef<HTMLDivElement>(null)
  const prevEpochRef = useRef(stationEpoch)

  const [open, setOpen] = useState<Record<RailFolderKey, boolean>>(INITIAL_OPEN)
  const [subMenu, setSubMenu] = useState<SubMenuKey | null>(() => subMenuForTool(tool, moduleType, paintBase))
  const [hoverAnchor, setHoverAnchor] = useState<TileHoverAnchor | null>(null)

  useEffect(() => {
    if (prevEpochRef.current === stationEpoch) return
    prevEpochRef.current = stationEpoch
    const st = useStore.getState()
    setOpen(INITIAL_OPEN)
    setSubMenu(subMenuForTool(st.tool, st.moduleType, st.paintFinish))
    setHoverAnchor(null)
    if (railRef.current) railRef.current.scrollTop = 0
  }, [stationEpoch])

  const showHoverFor = (target: EventTarget | null): void => {
    const rail = railRef.current
    const el = target instanceof HTMLElement ? target.closest<HTMLElement>('[data-tile]') : null
    const tileId = el?.dataset.tile
    if (!rail || !el || !tileId) {
      setHoverAnchor((cur) => (cur ? null : cur))
      return
    }
    const info = placementInfoForTile(tileId)
    if (!info) {
      setHoverAnchor((cur) => (cur ? null : cur))
      return
    }
    const railRect = rail.getBoundingClientRect()
    const tileRect = el.getBoundingClientRect()
    const left = Math.round(railRect.right + 10)
    const rawTop = tileRect.top + tileRect.height / 2
    const top = Math.round(Math.min(Math.max(rawTop, 56), Math.max(56, window.innerHeight - 64)))
    setHoverAnchor((cur) => (cur && cur.tileId === tileId && cur.left === left && cur.top === top ? cur : { tileId, info, left, top }))
  }

  const clearHover = (): void => setHoverAnchor((cur) => (cur ? null : cur))

  // Fold the folder that owns the active tool open, so the menu tracks the mode.
  useEffect(() => {
    const key: RailFolderKey =
      tool === 'zone' && isFacilityBrush(zoneBrush)
        ? 'concourse'
        : tool === 'module'
          ? (folderForModule(moduleType) ?? 'concourse')
          : FOLDER_FOR_TOOL[tool]
    setOpen((prev) => (prev[key] ? prev : { ...prev, [key]: true }))
  }, [tool, zoneBrush, moduleType])

  // Keep the sub-menu that owns the active piece or material open, and collapse the rest.
  useEffect(() => {
    setSubMenu(subMenuForTool(tool, moduleType, paintBase))
  }, [tool, moduleType, paintBase])

  useEffect(() => {
    const reveal = (e: Event): void => {
      const { open, close } = (e as CustomEvent<{ open: string[]; close: string[] }>).detail
      const entries = [...open.map((key) => [key, true] as const), ...close.map((key) => [key, false] as const)]
      setOpen((prev) => ({ ...prev, ...Object.fromEntries(entries.filter(([key]) => RAIL_FOLDER_KEYS.has(key))) }))
    }
    window.addEventListener('metro:tutorial-folders', reveal)
    return () => window.removeEventListener('metro:tutorial-folders', reveal)
  }, [])

  useEffect(() => {
    const onFolder = (e: Event): void => {
      const key = (e as CustomEvent).detail as FolderKey
      if (!RAIL_FOLDER_KEYS.has(key)) return
      const railKey = key as RailFolderKey
      setOpen((prev) => ({ ...prev, [railKey]: !prev[railKey] }))
    }
    window.addEventListener('metro:folder', onFolder)
    return () => window.removeEventListener('metro:folder', onFolder)
  }, [])

  const toggle = (k: RailFolderKey): void => setOpen((o) => ({ ...o, [k]: !o[k] }))
  const toggleSubMenu = (k: SubMenuKey): void => setSubMenu((cur) => (cur === k ? null : k))

  // Selecting a rail makes it the 轨道 folder's subject, so reveal that folder.
  const trackId = findSelectedTrack(selected, stationModules)?.id
  useEffect(() => {
    if (trackId) setOpen((prev) => (prev.rail ? prev : { ...prev, rail: true }))
  }, [trackId])

  const armedTile = useStore(armedRailTile)
  const revealTile = armedTile
  useEffect(() => {
    if (!revealTile) return
    const reveal = (): void => {
      const rail = railRef.current
      const el = rail?.querySelector<HTMLElement>(`[data-tile="${revealTile}"]`)
      if (!rail || !el) return
      const delta = revealScrollDelta(rail.getBoundingClientRect(), el.getBoundingClientRect())
      if (delta !== 0) rail.scrollTop += delta
    }
    const timers = [window.setTimeout(reveal, 0), window.setTimeout(reveal, REVEAL_SETTLE_MS)]
    return () => {
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [revealTile])

  const moduleFolder = (key: ModuleFolder): { count: number; body: React.ReactNode } => ({
    count: folderTiles(key).length,
    body: <TileGrid folder={key} subMenu={subMenu} onToggleSubMenu={toggleSubMenu} />,
  })

  const folders: Record<RailFolderKey, { count: number; body: React.ReactNode }> = {
    tools: { count: toolsFolderTiles(), body: <ToolsFolder /> },
    structure: { count: 6 + folderTiles('structure').length, body: <StructureFolder subMenu={subMenu} onToggleSubMenu={toggleSubMenu} /> },
    rail: { count: 3 + folderTiles('rail').length, body: <RailFolder subMenu={subMenu} onToggleSubMenu={toggleSubMenu} /> },
    access: moduleFolder('access'),
    partitions: moduleFolder('partitions'),
    concourse: {
      count: FACILITY_OPTIONS.filter((f) => f.id === 'ticket' || f.id === 'info').length + folderTiles('concourse').length,
      body: <ConcourseFolder subMenu={subMenu} onToggleSubMenu={toggleSubMenu} />,
    },
    wayfinding: moduleFolder('wayfinding'),
    advertising: moduleFolder('advertising'),
    screens: moduleFolder('screens'),
    utilities: moduleFolder('utilities'),
    security: moduleFolder('security'),
    shops: moduleFolder('shops'),
    restroom: moduleFolder('restroom'),
    office: moduleFolder('office'),
    street: moduleFolder('street'),
    landscape: moduleFolder('landscape'),
    surfaces: {
      count: FINISH_LIST.length + 2,
      body: <PaintFolder subMenu={subMenu} onToggleSubMenu={toggleSubMenu} />,
    },
    zones: { count: zoneFolderTiles(), body: <ZoneFolder /> },
  }

  return (
    <div
      className="rail"
      ref={railRef}
      onMouseOver={(e) => showHoverFor(e.target)}
      onMouseLeave={clearHover}
      onFocus={(e) => showHoverFor(e.target)}
      onBlur={clearHover}
      onScroll={clearHover}
      onPointerDown={clearHover}
    >
      <div className="railStamp">
        <span className="railStampTitle">{t('build_palette')}</span>
        <span className="railStampSub">{t('build_caption')}</span>
      </div>

      {RAIL_SECTIONS.map((section) => (
        <div className="railSection" key={section.key} data-rail-section={section.key}>
          <div className="railSectionHead">{t(RAIL_SECTION_LABEL_KEYS[section.key])}</div>
          {RAIL_FOLDERS.filter((f) => f.section === section.key).map(({ key, shift }) => (
            <Folder
              key={key}
              tutorialId={key}
              title={t(RAIL_FOLDER_LABEL_KEYS[key])}
              count={folders[key].count}
              shortcut={shift ? `Shift+${shift}` : undefined}
              open={open[key]}
              onToggle={() => toggle(key)}
            >
              {translate(folders[key].body)}
            </Folder>
          ))}
        </div>
      ))}
      <TileHoverCard anchor={hoverAnchor} />
    </div>
  )
}
