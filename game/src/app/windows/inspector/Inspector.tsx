import { translate, t } from '../../../sim/i18n.ts'
import { sortedExits } from '../../../sim/exits.ts'
import { useLanguage } from '../../i18n.ts'
// Lane A split (Phase 1): moved verbatim from app/App.tsx — Inspector() is now
// the column shell only (plan.md R1/R3): folder open-state plus list mapping.
// Item bodies live in InfoCard / ExitCard / LineCard. Folder still
// comes from ../LeftRail.tsx — it moves in Lane B, and this file must not
// reach into that lane's future folders (plan.md C1).
//
// **The column's four folders are one table** (`INSPECTOR_FOLDERS`,
// `app/rail/helpers.ts`) — 信息 / 视图 / 出入口 / 线路, in this order, each with the
// **Alt+letter** its header badges — exactly as the build rail's stack is `RAIL_FOLDERS`
// one column over. This file supplies only what a table cannot: the open-state, the count
// and the body of each row. 视图 moved here from the build rail because its tiles
// (显示其他层 / 剖切 / 隐藏界面 / 隐藏天花板 / 隐藏墙壁 / 隐藏地面 / 隐藏屋顶 / 分区图 / 热力图) are controls over how
// the station is *drawn* rather than pieces of it, and the panel is the wider column
// (`styles.css` `.main` / `.panel .blockGrid`), so its tiles fit three to a row.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store.ts'
import { Folder } from '../../LeftRail.tsx'
import { INSPECTOR_FOLDERS } from '../../rail/helpers.ts'
import type { InspectorFolderKey } from '../../rail/helpers.ts'
import { ViewFolder } from '../../rail/folders/ViewFolder.tsx'
import { InfoCard } from './InfoCard.tsx'
import { ClockCard } from './ClockCard.tsx'
import { ExitCard } from './ExitCard.tsx'
import { LineCard } from './LineCard.tsx'

/** The 信息栏's own folder keys, so a rail folder's Shift+letter is not folded here. */
const INSPECTOR_FOLDER_KEYS: ReadonlySet<string> = new Set(INSPECTOR_FOLDERS.map((f) => f.key))

const INITIAL_INSPECTOR_OPEN: Record<InspectorFolderKey, boolean> = {
  info: true,
  view: true,
  exits: true,
  lines: true,
}

export function Inspector(): React.ReactElement {
  const language = useLanguage()
  const stationModules = useStore((s) => s.station.modules)
  const stationLines = useStore((s) => s.station.lines)
  const stationEpoch = useStore((s) => s.stationEpoch)
  const addLine = useStore((s) => s.addLine)
  const needsLine = useStore(s => s.tool === 'quick' && s.quick.spec.kind === 'platform' && !s.station.lines.length)
  const newLine = useRef<HTMLButtonElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const prevEpochRef = useRef(stationEpoch)
  // Every row of the stack opens where the player needs it: the report sections, and
  // 视图 with them — the view toggles are the row a build starts from (which storey is
  // drawn, the street and the walls off, the overlays on), so a folder that started
  // folded would be one Alt+W before the first thing anyone wants.
  const [open, setOpen] = useState<Record<InspectorFolderKey, boolean>>(INITIAL_INSPECTOR_OPEN)
  // Per-line fold state. A line with no entry reads as open, so a freshly added
  // line starts expanded without seeding the map.
  const [openLines, setOpenLines] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (!needsLine) return
    setOpen(prev => ({ ...prev, lines:true }))
    const frame = requestAnimationFrame(()=>newLine.current?.scrollIntoView({block:'nearest'}))
    return ()=>cancelAnimationFrame(frame)
  },[needsLine])

  useEffect(() => {
    if (prevEpochRef.current === stationEpoch) return
    prevEpochRef.current = stationEpoch
    setOpen(INITIAL_INSPECTOR_OPEN)
    setOpenLines({})
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }, [stationEpoch])

  // The column's Alt+letter, handed over by the app's one keydown listener as
  // `metro:folder` — the rail's own split, one column over (`rail/LeftRail.tsx`): the
  // listener knows the table, this column knows whether its folder is open. The rail
  // drops the keys it does not own the same way, so one letter folds one header.
  useEffect(() => {
    const reveal = (e: Event): void => {
      const { open, close } = (e as CustomEvent<{ open: string[]; close: string[] }>).detail
      const entries = [...open.map((key) => [key, true] as const), ...close.map((key) => [key, false] as const)]
      setOpen((prev) => ({ ...prev, ...Object.fromEntries(entries.filter(([key]) => INSPECTOR_FOLDER_KEYS.has(key))) }))
    }
    window.addEventListener('metro:tutorial-folders', reveal)
    return () => window.removeEventListener('metro:tutorial-folders', reveal)
  }, [])

  useEffect(() => {
    const onFolder = (e: Event): void => {
      const key = (e as CustomEvent).detail as string
      if (!INSPECTOR_FOLDER_KEYS.has(key)) return
      const inspectorKey = key as InspectorFolderKey
      setOpen((prev) => ({ ...prev, [inspectorKey]: !prev[inspectorKey] }))
    }
    window.addEventListener('metro:folder', onFolder)
    return () => window.removeEventListener('metro:folder', onFolder)
  }, [])

  const toggle = (k: InspectorFolderKey): void => setOpen((o) => ({ ...o, [k]: !o[k] }))

  const exits = useMemo(() => sortedExits(stationModules, language), [language, stationModules])

  // What each row shows and the count its header prints — the one half of a folder the
  // table cannot carry. 视图's is its own nine tiles (显示其他层 / 剖切 / 隐藏界面 /
  // 隐藏天花板 / 隐藏墙壁 / 隐藏地面 / 隐藏屋顶 / 分区图 / 热力图): 剖切 folds its 旋转 + 隐藏剖切面 row
  // out, and a folded-out row is not a tile — the rule the build rail's headers print by
  // too (`rail/helpers.ts` `toolsFolderTiles`), so the count does not change with the cut.
  const folders: Record<InspectorFolderKey, { count?: number; body: React.ReactNode }> = {
    info: { body: <InfoCard /> },
    view: { count: 12, body: <ViewFolder /> },
    exits: {
      count: exits.length,
      body: (
        <>
          {exits.length === 0 && <div className="muted small">{t('no_exits_built_yet')}</div>}
          {exits.length > 0 && (
            <div className="blockGrid exitGrid">
              {exits.map((m) => <ExitCard key={m.id} mod={m} />)}
            </div>
          )}
        </>
      ),
    },
    lines: {
      count: stationLines.length,
      body: (
        <>
          {stationLines.length === 0 && (
            <div className="muted small">{t('add_a_line_before_placing_a_platform')}</div>
          )}
          {stationLines.map((line) => (
            <LineCard
              key={line.id}
              line={line}
              open={openLines[line.id] ?? true}
              onToggle={() => setOpenLines((o) => ({ ...o, [line.id]: !(o[line.id] ?? true) }))}
            />
          ))}
          <button ref={newLine} data-tutorial="new-line" className={needsLine ? 'chip quickNewLine' : 'chip'} onClick={addLine}>
            {t('new_line')}</button>
        </>
      ),
    },
  }

  return (
    <div className="panel">
      {/* The column's **fixed head**: the stamp and the clock, full width to the column's own
          right edge (the head has no right padding, which is the gap the card used to keep),
          and outside the scroller so the clock stays put while the folders below it move. */}
      <div className="panelHead">
        <div className="railStamp">
          <span className="railStampTitle">{t('inspector')}</span>
          <span className="railStampSub">{t('inspector_caption')}</span>
        </div>
        <ClockCard />
      </div>

      <div className="panelBody" ref={bodyRef}>
        {/* Stacked in the table's order, so the Alt+letter that folds a folder and the row
            it sits in are the same list read two ways (`INSPECTOR_FOLDERS`). */}
        {INSPECTOR_FOLDERS.map(({ key, title, alt }) => (
          <Folder
            key={key}
            tutorialId={key}
            title={translate(title)}
            count={folders[key].count}
            shortcut={`Alt+${alt}`}
            open={open[key]}
            onToggle={() => toggle(key)}
          >
            {translate(folders[key].body)}
          </Folder>
        ))}
      </div>
    </div>
  )
}
