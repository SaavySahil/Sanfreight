import { useEffect, useRef, useState } from 'react'
import styles from './ConfirmModal.module.css'

/**
 * Own in-app dialogs. Never use native browser dialogs in the CMS:
 * native browser dialogs look foreign and break the clean admin design.
 */

function useDialog(onCancel, busy) {
  const modalRef = useRef(null)
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel
  const busyRef = useRef(busy)
  busyRef.current = busy

  useEffect(() => {
    const previouslyFocused = document.activeElement
    const modal = modalRef.current
    const focusables = () =>
      modal ? [...modal.querySelectorAll('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])')].filter(el => !el.disabled) : []

    // Focus the first field, or the safe (Cancel) action for confirmations.
    const first = modal?.querySelector('input') || focusables()[0]
    first?.focus()
    if (first?.tagName === 'INPUT') first.select?.()

    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (!busyRef.current) cancelRef.current()
      } else if (e.key === 'Tab') {
        const items = focusables()
        if (!items.length) { e.preventDefault(); return }
        const firstEl = items[0]
        const lastEl = items[items.length - 1]
        // Pull focus back inside if it somehow landed outside the dialog.
        if (!modal.contains(document.activeElement)) {
          e.preventDefault()
          ;(e.shiftKey ? lastEl : firstEl).focus()
        } else if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault()
          lastEl.focus()
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault()
          firstEl.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
      previouslyFocused?.focus?.()
    }
  }, [])

  return modalRef
}

export default function ConfirmModal({
  title, message, onConfirm, onCancel,
  confirmLabel = 'Delete', tone, busy = false, pending, busyLabel,
}) {
  const isBusy = Boolean(busy || pending)
  const modalRef = useDialog(onCancel, isBusy)
  const danger = tone ? tone === 'danger' : confirmLabel === 'Delete'
  const heading = title || (danger ? 'Are you sure?' : 'Please confirm')
  return (
    <div className={styles.overlay} onMouseDown={e => { if (e.target === e.currentTarget && !isBusy) onCancel() }}>
      <div ref={modalRef} className={styles.modal} role="alertdialog" aria-modal="true"
        aria-labelledby="confirm-title" aria-describedby="confirm-msg" aria-busy={isBusy}>
        <h2 className={styles.title} id="confirm-title">{heading}</h2>
        <p className={styles.msg} id="confirm-msg">{message}</p>
        <div className={styles.actions}>
          <button type="button" className={styles.cancel} onClick={onCancel} disabled={isBusy}>Cancel</button>
          <button type="button" className={danger ? styles.confirm : styles.confirmPrimary}
            onClick={() => { if (!isBusy) onConfirm() }} disabled={isBusy}>
            {isBusy ? (busyLabel || `${confirmLabel}…`) : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export function PromptModal({
  title, label, initialValue = '', placeholder, confirmLabel = 'Add',
  validate, hint, onConfirm, onCancel, busy = false, pending, busyLabel,
}) {
  const isBusy = Boolean(busy || pending)
  const [value, setValue] = useState(initialValue)
  const [error, setError] = useState('')
  const modalRef = useDialog(onCancel, isBusy)

  function submit(e) {
    e.preventDefault()
    if (isBusy) return
    const v = value.trim()
    const err = validate ? validate(v) : (!v ? 'This field is required.' : '')
    if (err) {
      setError(err)
      return
    }
    onConfirm(v)
  }

  return (
    <div className={styles.overlay} onMouseDown={e => { if (e.target === e.currentTarget && !isBusy) onCancel() }}>
      <form ref={modalRef} className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="prompt-title" aria-busy={isBusy} onSubmit={submit} noValidate>
        <h2 className={styles.title} id="prompt-title">{title || 'Please confirm'}</h2>
        <label className={styles.fieldLabel} htmlFor="prompt-input">{label}</label>
        <fieldset disabled={isBusy}>
          <input
            id="prompt-input"
            className={`${styles.input} ${error ? styles.inputError : ''}`}
            type="url"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            value={value}
            placeholder={placeholder}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'prompt-error' : hint ? 'prompt-hint' : undefined}
            onChange={e => { setValue(e.target.value); if (error) setError('') }}
          />
        </fieldset>
        {error
          ? <p className={styles.error} id="prompt-error" role="alert">{error}</p>
          : hint && <p className={styles.hint} id="prompt-hint">{hint}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.cancel} onClick={onCancel} disabled={isBusy}>Cancel</button>
          <button type="submit" className={styles.confirmPrimary} disabled={isBusy}>
            {isBusy ? (busyLabel || `${confirmLabel}…`) : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  )
}
