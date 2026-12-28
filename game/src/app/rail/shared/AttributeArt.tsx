import { dimensionBars, type DimensionMarkAlign } from './dimensionMark.ts'

/** Shared abstract state marks for every builder tile. */
export function DimensionArt({ vertical = false, selected, count, align = 'start' }: { vertical?: boolean; selected: number; count: number; align?: DimensionMarkAlign }): React.ReactElement {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8">
    {dimensionBars(count, { vertical, align }).map((bar, i) => (
      <rect key={i} {...bar} rx="0.4" fill={i === selected ? 'currentColor' : 'none'} opacity={i === selected ? 1 : 0.45} />
    ))}
  </svg>
}

export function DirectionArt({ direction }: { direction: 'up' | 'down' | 'terminal' | 'one-way' | 'two-way' | 'left' | 'right' | 'both' }): React.ReactElement {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
    {direction === 'terminal' ? (
      <path d="M4 17V8a6 6 0 0 1 12 0v4h3l-4.5 5-4.5-5h3V8a3 3 0 0 0-6 0v9Z" fill="currentColor" />
    ) : direction === 'left' || direction === 'right' || direction === 'both' ? <>
      <path d="M17 4v3H8v3L3 5.5 8 1v3Z" fill={direction === 'left' || direction === 'both' ? 'currentColor' : 'none'} opacity={direction === 'right' ? 0.45 : 1} />
      <path d="M3 13v3h9v3l5-4.5L12 10v3Z" fill={direction === 'right' || direction === 'both' ? 'currentColor' : 'none'} opacity={direction === 'left' ? 0.45 : 1} />
    </> : <>
      <path d="M4 3h3v9h3l-4.5 5L1 12h3Z" fill={direction === 'down' || direction === 'two-way' ? 'currentColor' : 'none'} opacity={direction === 'up' || direction === 'one-way' ? 0.45 : 1} />
      <path d="M13 17h3V8h3l-4.5-5L10 8h3Z" fill={direction !== 'down' ? 'currentColor' : 'none'} opacity={direction === 'down' ? 0.45 : 1} />
    </>}
  </svg>
}

export function RotationArt({ rotation = 0 }: { rotation?: number }): React.ReactElement {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
    <rect x="6" y="6" width="8" height="8" rx="0.5" />
    {['M7 3 10 1 13 3Z', 'M17 7 19 10 17 13Z', 'M7 17 10 19 13 17Z', 'M3 7 1 10 3 13Z'].map((d, i) => <path key={i} d={d} fill={i === ((rotation % 4) + 4) % 4 ? 'currentColor' : 'none'} opacity={i === ((rotation % 4) + 4) % 4 ? 1 : 0.45} />)}
  </svg>
}

/** Three floor planes, highlighting only the selected span. */
export function StoreyArt({ span }: { span: 'single' | 'double' | 'triple' }): React.ReactElement {
  const selected = span === 'single' ? 0 : span === 'double' ? 1 : 2
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
    {['M2 17 7 13h11l-5 4Z', 'M2 12 7 8h11l-5 4Z', 'M2 7 7 3h11l-5 4Z'].map((d, i) => (
      <path key={i} d={d} fill={i === selected ? 'currentColor' : 'none'} opacity={i === selected ? 1 : 0.45} />
    ))}
  </svg>
}

/**
 * The 电梯's plan footprint, 小 2 × 2 or 大 3 × 3: a shaft outline with its
 * footprint grid, and the car standing in it with a recessed doorway on the
 * front. The 大 car fills more of the tile, and its grid has one more course each
 * way, so 大/小 reads at tile size even before the label.
 */
export function LiftSizeArt({ size }: { size: 2 | 3 }): React.ReactElement {
  const inset = 1.6
  const span = 20 - inset * 2
  const car = size === 3 ? 3.6 : 4.6
  const top = car - 0.8
  const far = 20 - car
  const notch = size === 3 ? 3.2 : 2.6
  const mid = 10
  const carPath = `M${car} ${far}V${top}H${20 - car}V${far}H${mid + notch}V${far - 1.2}H${mid - notch}V${far}Z`
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
    <rect x={inset} y={inset} width={span} height={span} rx="1.2" opacity="0.7" />
    {Array.from({ length: size - 1 }, (_, i) => inset + (span / size) * (i + 1)).map((at) => (
      <path key={at} d={`M${at} ${inset}V${20 - inset}M${inset} ${at}H${20 - inset}`} strokeWidth="0.6" opacity="0.32" />
    ))}
    <path d={carPath} fill="currentColor" strokeWidth="0.9" opacity="0.22" />
    <path d={carPath} fill="none" strokeWidth="0.9" opacity="0.95" />
  </svg>
}

/**
 * Lift finish, drawn as the shaft front itself so the tile changes with the toggle:
 * 玻璃 is an open steel frame with see-through panes, glints and the car visible
 * inside; 不锈钢 is a solid brushed enclosure with closed centre-opening doors.
 */
export function LiftStyleArt({ style }: { style: 'glass' | 'steel' }): React.ReactElement {
  if (style === 'glass') {
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
      <rect x="3" y="1.6" width="14" height="16.8" rx="0.6" />
      <path d="M3 7.2H17M3 12.8H17M10 1.6V7.2" strokeWidth="0.55" opacity="0.6" />
      <path d="M5 4.6 7.4 2.6M12.6 5.4 15.2 3.2M4.6 11 6.8 9" strokeWidth="0.5" opacity="0.55" />
      <rect x="6.2" y="9.4" width="7.6" height="9" rx="0.3" fill="currentColor" fillOpacity="0.18" strokeWidth="0.7" />
      <path d="M10 9.4V18.4" strokeWidth="0.55" />
      {[[3, 7.2], [17, 7.2], [3, 12.8], [17, 12.8]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.75" fill="currentColor" stroke="none" />)}
    </svg>
  }
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
    <rect x="3" y="1.6" width="14" height="16.8" rx="0.6" fill="currentColor" fillOpacity="0.55" />
    <path d="M4.6 3.4H15.4M4.6 4.6H15.4M4.6 5.8H15.4" strokeWidth="0.4" opacity="0.5" />
    <rect x="6" y="7.6" width="8" height="10.8" fill="currentColor" fillOpacity="0.9" stroke="none" />
    <path d="M10 7.6V18.4" stroke="#0b0f16" strokeWidth="0.6" />
    <rect x="14.8" y="11" width="1.2" height="2.4" rx="0.3" fill="#0b0f16" stroke="none" />
  </svg>
}

/**
 * Escalator / moving-walkway balustrade finish, drawn as a side elevation so the
 * tile changes with the toggle: 玻璃 is a see-through glass balustrade with pane
 * seams, glints and the steps/belt visible behind it; 钢板 is a solid brushed
 * stainless-steel balustrade with vertical panel seams.
 */
export function BalustradeStyleArt({ kind, style }: { kind: 'escalator' | 'walkway'; style: 'glass' | 'steel' }): React.ReactElement {
  if (kind === 'walkway') {
    const panel = 'M2.2 12.2V8.2A1.6 1.6 0 0 1 3.8 6.6H16.2A1.6 1.6 0 0 1 17.8 8.2V12.2Z'
    const handrail = 'M2.2 11.6V8.2A1.6 1.6 0 0 1 3.8 6.6H16.2A1.6 1.6 0 0 1 17.8 8.2V11.6'
    if (style === 'glass') {
      return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
        <path d={panel} fill="currentColor" fillOpacity="0.14" strokeWidth="0.6" />
        <path d="M6.2 6.6V12.2M10 6.6V12.2M13.8 6.6V12.2" strokeWidth="0.45" opacity="0.55" />
        <path d="M3.4 10.4 5.2 8.2M7.4 10.4 9.2 8.2M11.2 10.4 13 8.2M14.8 10.4 16.6 8.2" strokeWidth="0.5" opacity="0.65" />
        <path d="M3.2 11.3H16.8" strokeDasharray="1.8 0.9" strokeWidth="0.65" opacity="0.7" />
        <path d={handrail} strokeWidth="1.25" strokeLinecap="round" />
        <rect x="1.8" y="12.2" width="16.4" height="2.2" rx="0.4" fill="currentColor" fillOpacity="0.85" stroke="none" />
      </svg>
    }
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
      <path d={panel} fill="currentColor" fillOpacity="0.65" strokeWidth="0.6" />
      <path d="M3.4 8.4H16.6M3.4 9.7H16.6" strokeWidth="0.4" opacity="0.45" />
      <path d="M6.2 7V12.2M10 7V12.2M13.8 7V12.2" stroke="#0b0f16" strokeWidth="0.55" opacity="0.85" />
      <path d={handrail} strokeWidth="1.25" strokeLinecap="round" />
      <rect x="1.8" y="12.2" width="16.4" height="2.2" rx="0.4" fill="currentColor" fillOpacity="0.88" stroke="none" />
    </svg>
  }

  const panel = 'M2.4 15.4V12.1A1.3 1.3 0 0 1 3.7 10.8H5L13.8 3.8H16.3A1.3 1.3 0 0 1 17.6 5.1V8.4H14.3L5.5 15.4Z'
  const handrail = 'M2.4 14.8V12.1A1.3 1.3 0 0 1 3.7 10.8H5L13.8 3.8H16.3A1.3 1.3 0 0 1 17.6 5.1V7.8'
  const truss = 'M2 15.4H5.5L14.3 8.4H18V10.2H15L6.2 17.2H2Z'
  if (style === 'glass') {
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
      <path d={panel} fill="currentColor" fillOpacity="0.14" strokeWidth="0.6" />
      <path d="M5.8 14.8V13.55H7.4V12.3H9V11.05H10.6V9.8H12.2V8.55H13.8" strokeWidth="0.65" opacity="0.72" />
      <path d="M6.8 9.4V14.3M10.2 6.7V11.6M13.6 4V8.9" strokeWidth="0.45" opacity="0.5" />
      <path d="M3.6 13.8 5.2 12.1M7.8 10.4 9.4 8.7M11.4 7.5 13 5.8M15 6.8 16.4 5.3" strokeWidth="0.5" opacity="0.65" />
      <path d={handrail} strokeWidth="1.25" strokeLinecap="round" />
      <path d={truss} fill="currentColor" fillOpacity="0.85" stroke="none" />
    </svg>
  }
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
    <path d={panel} fill="currentColor" fillOpacity="0.65" strokeWidth="0.6" />
    <path d="M5.4 12.3 13.6 5.8M5.8 13.6 14 7.1" strokeWidth="0.4" opacity="0.45" />
    <path d="M6.8 9.6V14.3M10.2 6.9V11.6M13.6 4.2V8.9" stroke="#0b0f16" strokeWidth="0.55" opacity="0.85" />
    <path d={handrail} strokeWidth="1.25" strokeLinecap="round" />
    <path d={truss} fill="currentColor" fillOpacity="0.88" stroke="none" />
  </svg>
}

/**
 * Sidewalk slab thickness: 平铺 (flush/material-like) fills only the top plane over an
 * outlined block; 凸起 (raised) fills the whole 3D slab solid.
 */
export function SlabThicknessArt({ flat }: { flat: boolean }): React.ReactElement {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.9" strokeLinejoin="round">
    <path d="M2 10.5H13.5V15H2Z" fill={flat ? 'none' : 'currentColor'} fillOpacity={flat ? 0 : 0.68} opacity={flat ? 0.55 : 1} />
    <path d="M13.5 10.5 18 5V9.5L13.5 15Z" fill={flat ? 'none' : 'currentColor'} fillOpacity={flat ? 0 : 0.45} opacity={flat ? 0.55 : 1} />
    <path d="M2 10.5 6.5 5H18L13.5 10.5Z" fill="currentColor" />
  </svg>
}

/** Forest brush density glyph: sparse (3 crowns), medium (5 crowns), dense (8 crowns). */
export function ForestDensityArt({ density }: { density: 'sparse' | 'medium' | 'dense' }): React.ReactElement {
  const spots: ReadonlyArray<[number, number, number]> = density === 'sparse'
    ? [[5.2, 6.2, 2.3], [14.5, 6.8, 2.1], [9.8, 14.0, 2.3]]
    : density === 'medium'
      ? [[4.8, 5.2, 2.1], [14.6, 5.4, 2.0], [9.8, 10.0, 2.2], [5.0, 14.8, 2.0], [14.8, 14.4, 2.1]]
      : [
          [4.2, 4.4, 1.9], [10.0, 3.9, 1.8], [15.6, 4.6, 1.9],
          [6.8, 9.8, 2.0], [13.1, 9.6, 2.0],
          [4.3, 15.2, 1.9], [10.0, 15.8, 1.8], [15.6, 15.0, 1.9],
        ]
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.75">
    <rect x="1.6" y="1.6" width="16.8" height="16.8" rx="1.4" strokeDasharray="2 1.4" opacity="0.45" />
    {spots.map(([cx, cy, r], i) => (
      <circle key={i} cx={cx} cy={cy} r={r} fill="currentColor" fillOpacity="0.82" stroke="none" />
    ))}
  </svg>
}

/**
 * Paint brush scope glyph on one shared isometric 3D block:
 * 单块 lights a single face cell, 整面 lights the entire front face with tile
 * seams, and 整块 shades all three visible faces of the whole block volume.
 */
export function PaintModeArt({ mode }: { mode: 'single' | 'surface' | 'volume' }): React.ReactElement {
  const top = 'M10 2.4L17 6.2L10 10L3 6.2Z'
  const left = 'M3 6.2L10 10V17.6L3 13.8Z'
  const right = 'M10 10L17 6.2V13.8L10 17.6Z'
  const singleCell = 'M6.5 8.1L10 10V13.8L6.5 11.9Z'
  if (mode === 'volume') {
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.85" strokeLinejoin="round">
      <path d={top} fill="currentColor" fillOpacity="0.92" />
      <path d={left} fill="currentColor" fillOpacity="0.58" />
      <path d={right} fill="currentColor" fillOpacity="0.34" />
      <path d="M10 2.4L17 6.2V13.8L10 17.6L3 13.8V6.2Z" strokeWidth="0.95" />
      <path d="M3 6.2L10 10L17 6.2M10 10V17.6" strokeWidth="0.8" opacity="0.9" />
    </svg>
  }
  if (mode === 'surface') {
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
      <path d={top} opacity="0.32" />
      <path d={right} opacity="0.32" />
      <path d={left} fill="currentColor" fillOpacity="0.82" strokeWidth="0.95" />
      <path d="M6.5 8.1V15.7M3 10L10 13.8" stroke="#0b0f16" strokeWidth="0.6" opacity="0.55" />
    </svg>
  }
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
    <path d={top} opacity="0.32" />
    <path d={left} opacity="0.38" />
    <path d={right} opacity="0.32" />
    <path d="M6.5 8.1V15.7M3 10L10 13.8" strokeWidth="0.55" opacity="0.28" />
    <path d={singleCell} fill="currentColor" fillOpacity="0.92" strokeWidth="0.95" />
  </svg>
}

/**
 * Road auto-generated traffic lights & street lamps glyph: a traffic signal head
 * paired with a curved roadside street lamp pole; solid/lit when on, dimmed with
 * a diagonal slash when off.
 */
export function RoadFixturesArt({ enabled }: { enabled: boolean }): React.ReactElement {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.85" strokeLinejoin="round" strokeLinecap="round">
    <g opacity={enabled ? 1 : 0.42}>
      {/* Traffic light housing + 3 lenses + pole */}
      <rect x="3.2" y="2.4" width="4.4" height="9.2" rx="1.1" fill={enabled ? 'currentColor' : 'none'} fillOpacity={enabled ? 0.22 : 0} />
      <circle cx="5.4" cy="4.6" r="0.85" fill={enabled ? 'currentColor' : 'none'} />
      <circle cx="5.4" cy="7.0" r="0.85" fill={enabled ? 'currentColor' : 'none'} />
      <circle cx="5.4" cy="9.4" r="0.85" fill={enabled ? 'currentColor' : 'none'} />
      <path d="M5.4 11.6V17.4M3.6 17.4H7.2" />
      {/* Curved street lamp pole + luminaire */}
      <path d="M15.4 17.4V6.2C15.4 4.1 14.0 3.0 11.8 3.0H10.6" />
      <path d="M13.6 17.4H17.2" />
      <path d="M9.6 3.0H12.2L11.7 4.4H10.1Z" fill={enabled ? 'currentColor' : 'none'} />
      {enabled ? <path d="M10.0 5.6L9.4 7.0M11.0 5.7V7.3M12.0 5.6L12.6 7.0" strokeWidth="0.65" opacity="0.72" /> : null}
    </g>
    {!enabled ? <path d="M2.6 17.4L17.4 2.6" strokeWidth="1.2" /> : null}
  </svg>
}

/**
 * Dual-platform passenger flow glyph: a track corridor down the middle with
 * directional arrows showing 两侧上下 (both sides), 左上右下 (left board, right alight),
 * 左下右上 (left alight, right board), 左下左上 (left side only), or 右下右上 (right side only).
 */
export function PlatformDoorFlowArt({ flow }: { flow: 'both' | 'left-board' | 'left-alight' | 'left-only' | 'right-only' }): React.ReactElement {
  if (flow === 'left-board') {
    // Left -> Track (board), Track -> Right (alight)
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
      <rect x="8.1" y="2.4" width="3.8" height="15.2" rx="0.7" fill="currentColor" fillOpacity="0.18" />
      <path d="M9.3 3.2V16.8M10.7 3.2V16.8" strokeWidth="0.55" opacity="0.55" />
      <path d="M1.8 8.7H4.3V6.8L7.2 10L4.3 13.2V11.3H1.8Z" fill="currentColor" />
      <path d="M12.8 8.7H15.3V6.8L18.2 10L15.3 13.2V11.3H12.8Z" fill="currentColor" />
    </svg>
  }
  if (flow === 'left-alight') {
    // Track -> Left (alight), Right -> Track (board)
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round">
      <rect x="8.1" y="2.4" width="3.8" height="15.2" rx="0.7" fill="currentColor" fillOpacity="0.18" />
      <path d="M9.3 3.2V16.8M10.7 3.2V16.8" strokeWidth="0.55" opacity="0.55" />
      <path d="M7.2 8.7H4.7V6.8L1.8 10L4.7 13.2V11.3H7.2Z" fill="currentColor" />
      <path d="M18.2 8.7H15.7V6.8L12.8 10L15.7 13.2V11.3H18.2Z" fill="currentColor" />
    </svg>
  }
  if (flow === 'left-only') {
    // Left side only: paired outward (alight) + inward (board) arrows on the left.
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.75" strokeLinejoin="round">
      <rect x="8.1" y="2.4" width="3.8" height="15.2" rx="0.7" fill="currentColor" fillOpacity="0.18" />
      <path d="M9.3 3.2V16.8M10.7 3.2V16.8" strokeWidth="0.55" opacity="0.55" />
      <path d="M7.2 5.4H4.7V4.1L2.0 6.4L4.7 8.7V7.4H7.2Z" fill="currentColor" />
      <path d="M2.0 12.6H4.5V11.3L7.2 13.6L4.5 15.9V14.6H2.0Z" fill="currentColor" />
    </svg>
  }
  if (flow === 'right-only') {
    // Right side only: paired inward (board) + outward (alight) arrows on the right.
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.75" strokeLinejoin="round">
      <rect x="8.1" y="2.4" width="3.8" height="15.2" rx="0.7" fill="currentColor" fillOpacity="0.18" />
      <path d="M9.3 3.2V16.8M10.7 3.2V16.8" strokeWidth="0.55" opacity="0.55" />
      <path d="M18.0 5.4H15.5V4.1L12.8 6.4L15.5 8.7V7.4H18.0Z" fill="currentColor" />
      <path d="M12.8 12.6H15.3V11.3L18.0 13.6L15.3 15.9V14.6H12.8Z" fill="currentColor" />
    </svg>
  }
  // Both sides board & alight: paired outward + inward arrows on both left and right.
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="0.75" strokeLinejoin="round">
    <rect x="8.1" y="2.4" width="3.8" height="15.2" rx="0.7" fill="currentColor" fillOpacity="0.18" />
    <path d="M9.3 3.2V16.8M10.7 3.2V16.8" strokeWidth="0.55" opacity="0.55" />
    <path d="M7.2 5.4H4.7V4.1L2.0 6.4L4.7 8.7V7.4H7.2Z" fill="currentColor" />
    <path d="M2.0 12.6H4.5V11.3L7.2 13.6L4.5 15.9V14.6H2.0Z" fill="currentColor" />
    <path d="M18.0 5.4H15.5V4.1L12.8 6.4L15.5 8.7V7.4H18.0Z" fill="currentColor" />
    <path d="M12.8 12.6H15.3V11.3L18.0 13.6L15.3 15.9V14.6H12.8Z" fill="currentColor" />
  </svg>
}
