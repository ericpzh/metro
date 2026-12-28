import { useEffect } from 'react'
import { FaAward, FaMusic, FaUser } from 'react-icons/fa6'
import { useLanguage } from './i18n.ts'
import { MUSIC_TRACKS } from './musicTracks.ts'
import { t } from '../sim/i18n.ts'
import deepseekChanPortrait from '../assets/credits/deepseek-chan.webp'
import gptChanPortrait from '../assets/credits/gpt-chan.webp'
import claudeChanPortrait from '../assets/credits/claude-chan.webp'
import geminiChanPortrait from '../assets/credits/gemini-chan.webp'

export const CREDIT_CREATOR = 'Erikaze'

export interface CreditModelGroup {
  readonly id: 'claude' | 'deepseek' | 'gemini' | 'gpt'
  readonly label: string
  readonly models: readonly string[]
  readonly mascotAvatar: string
}

export const CREDIT_AI_MODEL_GROUPS: readonly (readonly string[])[] = [
  ['Opus 5.5', 'Sonnet 5.5'],
  ['DeepSeek V4', 'DeepSeek V4.1 Flash', 'DeepSeek V4.1 Flash 1017', 'DeepSeek V4.1 Flash 1214'],
  ['Argon', 'Carbon', 'Helium', 'Hydrogen', 'Neon'],
  ['Astra 6.3', 'Luna 6', 'Sol 6', 'Sol 6.1', 'Sol 6.2', 'Terra 6'],
]

export const CREDIT_AI_MODEL_AVATARS: Readonly<Record<string, string>> = {
  Claude: claudeChanPortrait,
  DeepSeek: deepseekChanPortrait,
  Gemini: geminiChanPortrait,
  GPT: gptChanPortrait,
}

const CREDIT_MODEL_SECTIONS: readonly CreditModelGroup[] = [
  {
    id: 'claude',
    label: 'Claude',
    models: CREDIT_AI_MODEL_GROUPS[0]!,
    mascotAvatar: claudeChanPortrait,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    models: CREDIT_AI_MODEL_GROUPS[1]!,
    mascotAvatar: deepseekChanPortrait,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    models: CREDIT_AI_MODEL_GROUPS[2]!,
    mascotAvatar: geminiChanPortrait,
  },
  {
    id: 'gpt',
    label: 'GPT',
    models: CREDIT_AI_MODEL_GROUPS[3]!,
    mascotAvatar: gptChanPortrait,
  },
]

export interface StartScreenCreditsProps {
  onBack: () => void
}

/**
 * Lightweight Credits dialog shared by the Web and Unity start screens.
 * Intentionally imports neither Three.js, `store.ts`, nor station JSONs so the
 * Web start menu paints immediately without loading 3D assets.
 */
export function StartScreenCredits({ onBack }: StartScreenCreditsProps): React.ReactElement {
  useLanguage()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onBack()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onBack])

  return (
    <section
      className="startPanel startCreditsPanel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="start-credits-heading"
      data-start-view="credits"
    >
      <header className="startPanelHeader">
        <div className="startPanelTitle">
          <FaAward aria-hidden="true" />
          <h2 id="start-credits-heading">{t('start_credits')}</h2>
        </div>
        <p className="startPanelSubtitle">{t('start_credits_subtitle')}</p>
      </header>

      <div className="startSettingsBody startCreditsBody">
        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_credits_creator')}</h3>
          <div className="startSettingsList">
            <div className="startSettingsRow startCreditsCreatorRow">
              <div className="startSettingsRowLabel">
                <FaUser aria-hidden="true" />
                <span className="startCreditsCreatorName">{CREDIT_CREATOR}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_credits_ai_models')}</h3>
          <div className="startSettingsList">
            {CREDIT_MODEL_SECTIONS.map(section => (
              <div key={section.id} className="startSettingsRow startCreditsFamilyRow" data-credit-group={section.id}>
                <span className={`startCreditsFamilyAvatarFrame startCreditsFamily-${section.id}`}>
                  <img
                    src={section.mascotAvatar}
                    alt={section.label}
                    className="startCreditsFamilyAvatar"
                    width={84}
                    height={84}
                  />
                </span>
                <div className="startCreditsFamilyContent">
                  <div className="startCreditsGroupLabel">{section.label}</div>
                  <ul className="startCreditsModelList">
                    {section.models.map(model => (
                      <li key={model} className="startCreditsChip">
                        {model}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_credits_music')}</h3>
          <div className="startSettingsList">
            <div className="startSettingsRow startCreditsMusicCard">
              <ul className="startCreditsTrackList">
                {MUSIC_TRACKS.map(track => (
                  <li key={track.file} className="startCreditsTrackItem">
                    <span className="startCreditsTrackMain">
                      <FaMusic aria-hidden="true" />
                      <strong>{track.title}</strong>
                      <span className="startCreditsTrackAuthor">— {track.author}</span>
                    </span>
                    <a
                      className="startCreditsTrackLicense"
                      href={track.licenseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {track.license}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      <footer className="startPanelFooter">
        <button
          type="button"
          className="ghost startFooterBtn"
          data-start-action="credits-back"
          onClick={onBack}
        >
          {t('start_settings_back')}
        </button>
      </footer>
    </section>
  )
}
