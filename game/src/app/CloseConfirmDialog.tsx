import { useEffect, useId, useRef } from 'react'
import { t } from '../sim/i18n.ts'
import { useLanguage } from './i18n.ts'
import './start-screen.css'

export interface CloseConfirmDialogProps {
  open: boolean
  saving: boolean
  title?: string
  body?: string
  discardLabel?: string
  saveAndContinueLabel?: string
  dialogTestId?: string
  onCancel: () => void
  onQuitWithoutSaving: () => void
  onSaveAndQuit: () => void
}

/**
 * Top-layer modal warning shown when the player leaves the current station
 * (closing the desktop window or returning to the main menu). Uses native
 * `<dialog>` `showModal()` so it renders above ExplodedView, SignEditor, and Tutorial.
 */
export function CloseConfirmDialog({
  open,
  saving,
  title,
  body,
  discardLabel,
  saveAndContinueLabel,
  dialogTestId,
  onCancel,
  onQuitWithoutSaving,
  onSaveAndQuit,
}: CloseConfirmDialogProps): React.ReactElement | null {
  useLanguage()
  const titleId = useId()
  const messageId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const saveButtonRef = useRef<HTMLButtonElement>(null)
  const onCancelRef = useRef(onCancel)
  onCancelRef.current = onCancel
  const savingRef = useRef(saving)
  savingRef.current = saving

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) {
        try { dialog.showModal() } catch { /* already open or detached */ }
      }
      saveButtonRef.current?.focus()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (!savingRef.current) onCancelRef.current()
      }
    }
    const stopBubble = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') e.stopPropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    dialog?.addEventListener('keydown', stopBubble)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      dialog?.removeEventListener('keydown', stopBubble)
    }
  }, [open])

  if (!open) return null

  return (
    <dialog
      ref={dialogRef}
      className="closeConfirmDialog"
      data-dialog={dialogTestId}
      aria-labelledby={titleId}
      aria-describedby={messageId}
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) onCancel()
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onCancel()
      }}
    >
      <section className="newStationPanel closeConfirmPanel">
        <h2 id={titleId}>{title ?? t('unsaved_changes_title')}</h2>
        <p id={messageId}>{body ?? t('unsaved_changes_body')}</p>
        <div className="newStationActions">
          <button type="button" disabled={saving} onClick={onCancel}>{t('cancel')}</button>
          <button type="button" disabled={saving} onClick={onQuitWithoutSaving}>{discardLabel ?? t('quit_without_saving')}</button>
          <button
            ref={saveButtonRef}
            type="button"
            className="primary"
            disabled={saving}
            onClick={onSaveAndQuit}
          >
            {saving ? t('saving') : (saveAndContinueLabel ?? t('save_and_quit'))}
          </button>
        </div>
      </section>
    </dialog>
  )
}
