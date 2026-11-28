import { useEffect, useId, useRef } from 'react'
import { t } from '../sim/i18n.ts'
import { useLanguage } from '../app/i18n.ts'

export interface CloseConfirmDialogProps {
  open: boolean
  saving: boolean
  onCancel: () => void
  onQuitWithoutSaving: () => void
  onSaveAndQuit: () => void
}

/**
 * Top-layer modal warning shown when the player tries to close the desktop Unity
 * window while the current station has unsaved edits. Uses native `<dialog>`
 * `showModal()` so it renders above ExplodedView, SignEditor, and Tutorial.
 */
export function CloseConfirmDialog({
  open,
  saving,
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
        <h2 id={titleId}>{t('unsaved_changes_title')}</h2>
        <p id={messageId}>{t('unsaved_changes_body')}</p>
        <div className="newStationActions">
          <button type="button" disabled={saving} onClick={onCancel}>{t('cancel')}</button>
          <button type="button" disabled={saving} onClick={onQuitWithoutSaving}>{t('quit_without_saving')}</button>
          <button
            ref={saveButtonRef}
            type="button"
            className="primary"
            disabled={saving}
            onClick={onSaveAndQuit}
          >
            {saving ? t('saving') : t('save_and_quit')}
          </button>
        </div>
      </section>
    </dialog>
  )
}
