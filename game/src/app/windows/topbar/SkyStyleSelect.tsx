import { useId, useRef, useState } from 'react'
import { LuMountainSnow } from 'react-icons/lu'
import { normalizeSkyStyle, SKY_STYLES, type SkyStyle } from '../../../sim/skyStyles.ts'
import { t, type MessageKey } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { useStore } from '../../store.ts'
import { getUiScale } from '../../uiScale.ts'

const photoCredits = new URL('../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/SkyPanoramaCredits.txt', import.meta.url).href
const photos: Partial<Record<SkyStyle, { title: string; author: string; source: string; license: string; licenseUrl: string }>> = {
  cbd: {
    title: 'Skyline of Shenzhen from Hong Kong',
    author: 'Sparktour',
    source: 'https://commons.wikimedia.org/wiki/File:Skyline_of_Shenzhen_from_Hong_Kong.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  apartments: {
    title: 'Osaka Skyline from Tsutenkaku',
    author: 'Loggieloggie',
    source: 'https://commons.wikimedia.org/wiki/File:Osaka_Skyline_from_Tsutenkaku_20260510_112019_UTC%2B9.jpg',
    license: 'CC0 1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  },
}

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
  const creditId = useId()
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
          const photo = photos[id]
          const noteId = photo ? `${creditId}-${id}` : undefined
          return <div className="skyStyleOption" key={id}>
            <button type="button" className="ghost" aria-describedby={noteId}
              aria-pressed={id === style} onClick={() => {
                setSkyStyle(id)
                popover.current?.hidePopover()
                button.current?.focus()
              }}>{t(labels[id])}</button>
            {photo && <div id={noteId} className="musicCreditsPanel" role="note">
              <strong>{t('sky_photo_credits')}</strong>
              <p>{t('sky_photo_now')}: <a href={photo.source} target="_blank" rel="noreferrer">{photo.title} — {photo.author}</a></p>
              <p><a href={photoCredits} target="_blank" rel="noreferrer" aria-label={t('sky_photo_full_credits')}>{photo.title} by {photo.author}.</a><br />
                <a href={photo.licenseUrl} target="_blank" rel="noreferrer">{photo.license}</a></p>
            </div>}
          </div>
        })}
      </div>
    </div>
  </>
}
