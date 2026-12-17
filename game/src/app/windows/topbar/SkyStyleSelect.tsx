import { useRef, useState } from 'react'
import { LuMountainSnow } from 'react-icons/lu'
import { normalizeSkyStyle, SKY_STYLES, type SkyStyle } from '../../../sim/skyStyles.ts'
import { t, type MessageKey } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { useStore } from '../../store.ts'
import { getUiScale } from '../../uiScale.ts'

const labels: Record<SkyStyle, MessageKey> = {
  clouds: 'sky_clouds',
  cbd: 'sky_cbd',
  apartments: 'sky_apartments',
  trees: 'sky_trees',
}

export function SkyStyleSelect({ disabled }: { disabled: boolean }): React.ReactElement {
  useLanguage()
  const style = useStore(s => normalizeSkyStyle(s.station.skyStyle))
  const setSkyStyle = useStore(s => s.setSkyStyle)
  const popover = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const title = t('hide_ui_sky')
  const toggle = (): void => {
    const menu = popover.current
    if (!menu || !button.current) return
    if (menu.matches(':popover-open')) { menu.hidePopover(); return }
    const rect = button.current.getBoundingClientRect()
    const scale = getUiScale()
    menu.style.top = `${(rect.bottom + 8) / scale}px`
    menu.showPopover()
    const width = menu.getBoundingClientRect().width
    menu.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) / scale}px`
    menu.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
  }
  return <>
    <button ref={button} type="button" className="ghost iconBtn" disabled={disabled} onClick={toggle}
      title={`${title} · ${t(labels[style])}`} aria-label={title}
      aria-haspopup="dialog" aria-expanded={open} aria-controls="skyStyleMenu">
      <LuMountainSnow aria-hidden="true" />
    </button>
    <div ref={popover} id="skyStyleMenu" className="exampleStationsMenu skyStyleMenu" popover="auto"
      role="dialog" aria-label={title} onToggle={e => setOpen(e.newState === 'open')} onKeyDown={e => e.stopPropagation()}>
      <p className="skyStyleHint">{t('sky_style_hint')}</p>
      <div className="skyStyleOptions">
        {SKY_STYLES.map(id => {
          return <div className="skyStyleOption" key={id}>
            <button type="button" className="ghost"
              aria-pressed={id === style} onClick={() => {
                setSkyStyle(id)
                popover.current?.hidePopover()
                button.current?.focus()
              }}>{t(labels[id])}</button>
          </div>
        })}
      </div>
    </div>
  </>
}
