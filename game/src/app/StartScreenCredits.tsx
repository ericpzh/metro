import { useEffect } from 'react'
import { FaAward, FaXmark } from 'react-icons/fa6'
import { useLanguage } from './i18n.ts'
import { t } from '../sim/i18n.ts'
import creatorErikazePortrait from '../assets/credits/creator-erikaze.webp'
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
  ['Claude Opus 5.5', 'Claude Sonnet 5.5'],
  ['DeepSeek V4', 'DeepSeek V4.1 Flash', 'DeepSeek V4.1 Flash 1017', 'DeepSeek V4.1 Flash 1214'],
  ['Gemini Argon', 'Gemini Carbon', 'Gemini Helium', 'Gemini Hydrogen', 'Gemini Neon'],
  ['GPT-6.3 Astra', 'GPT-6.2 Sol', 'GPT-6.1 Terra', 'GPT-6.1 Sol', 'GPT-6 Sol', 'GPT-6 Luna'],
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
      <header className="startPanelHeader startCreditsHeader">
        <div className="startCreditsHeaderRow">
          <div className="startPanelTitle">
            <FaAward aria-hidden="true" />
            <h2 id="start-credits-heading">{t('start_credits')}</h2>
          </div>
          <button
            type="button"
            className="startCreditsCloseBtn"
            aria-label={t('start_settings_back')}
            onClick={onBack}
          >
            <FaXmark aria-hidden="true" />
          </button>
        </div>
        <p className="startPanelSubtitle">{t('start_credits_subtitle')}</p>
      </header>

      <div className="startSettingsBody startCreditsBody">
        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_credits_creator')}</h3>
          <div className="startCreditsCreatorCard">
            <span className="startCreditsCreatorAvatarFrame">
              <img
                src={creatorErikazePortrait}
                alt={CREDIT_CREATOR}
                className="startCreditsCreatorAvatar"
                width={64}
                height={64}
              />
            </span>
            <span className="startCreditsCreatorName">{CREDIT_CREATOR}</span>
          </div>
        </div>

        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_credits_ai_models')}</h3>
          <div className="startCreditsFamilyGrid">
            {CREDIT_MODEL_SECTIONS.map(section => (
              <div
                key={section.id}
                className={`startCreditsFamilyCard startCreditsFamily-${section.id}`}
                data-credit-group={section.id}
              >
                <span className="startCreditsFamilyAvatarFrame">
                  <img
                    src={section.mascotAvatar}
                    alt={section.label}
                    className="startCreditsFamilyAvatar"
                    width={86}
                    height={86}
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
