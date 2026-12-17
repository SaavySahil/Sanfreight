import { useEffect, useRef, useState } from 'react'
import styles from './BulkBar.module.css'

/**
 * Sticky bar shown while list rows are selected.
 * actions: [{ key, label, pendingLabel, tone: 'danger'|'default', disabled, onClick }]
 * pendingAction is the key of the running action; only it shows its pending label.
 * Only destructive actions should ask for confirmation first; the caller
 * decides that, this bar just renders clear, full-size buttons.
 */
export default function BulkBar({ count, noun = 'item', actions = [], onClear, pending = false, pendingAction = null, onAction, statusOptions, statusPlaceholder }) {
  const [status, setStatus] = useState('')
  const [confirmAction, setConfirmAction] = useState(null)
  if (!count) return null
  const run = a => {
    if (a.onClick) { a.onClick(); return }
    if (a.confirm) { setConfirmAction(a); return }
    if (onAction) onAction(a.value || a.key, status)
  }
  return (
    <>
    <div className={styles.bar} role="region" aria-label="Bulk actions">
      <span className={styles.count} aria-live="polite">
        {count} {noun}{count === 1 ? '' : 's'} selected
      </span>
      <span className={styles.actions}>
        {statusOptions && (
          <>
            <label className="sr-only" htmlFor="bulk-status">Set status</label>
            <select id="bulk-status" className={styles.btn} value={status} disabled={pending}
              onChange={e => setStatus(e.target.value)} style={{ minHeight: 44 }}>
              {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <button type="button" className={styles.btn} disabled={pending || !status}
              onClick={() => onAction && onAction('status', status)}>
              {pending ? 'Applying…' : 'Apply'}
            </button>
          </>
        )}
        {actions.map(a => (
          <button
            key={a.label}
            type="button"
            className={`${styles.btn} ${(a.tone === 'danger' || a.danger) ? styles.btnDanger : ''}`}
            disabled={pending || a.disabled}
            onClick={() => run(a)}
          >
            {pending && a.pendingLabel && a.key === pendingAction ? a.pendingLabel : a.label}
          </button>
        ))}
        <button type="button" className={styles.clearBtn} disabled={pending} onClick={onClear}>
          Clear selection
        </button>
      </span>
    </div>
    {confirmAction && (
      <ConfirmDialog title="Are you sure?" message={confirmAction.confirm}
        confirmLabel={confirmAction.label} pending={pending} pendingLabel="Deleting…"
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => { const a = confirmAction; setConfirmAction(null); if (onAction) onAction(a.value || a.key, status) }} />
    )}
    </>
  )
}

/**
 * Local confirm dialog (ConfirmModal has no tone/pending props and is
 * outside this lane's files). Same clean look: red confirm only for
 * destructive actions, neutral primary otherwise. While pending, both
 * buttons lock and the confirm label says what is happening.
 */
export function ConfirmDialog({
  title, message, confirmLabel = 'Confirm', pendingLabel,
  tone = 'danger', pending = false, onConfirm, onCancel,
}) {
  const cancelRef = useRef(null)
  useEffect(() => { cancelRef.current?.focus() }, [])
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && !pending) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, pending])

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="bulk-confirm-msg"
      onClick={() => { if (!pending) onCancel() }}>
      <div className={styles.modal} onClick={e => e.stopPropagation()}>
        {title && <h2 className={styles.modalTitle}>{title}</h2>}
        <p className={styles.msg} id="bulk-confirm-msg">{message}</p>
        <div className={styles.modalActions}>
          <button ref={cancelRef} type="button" className={styles.cancel} disabled={pending} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={tone === 'danger' ? styles.confirmDanger : styles.confirmDefault}
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={onConfirm}
          >
            {pending ? (pendingLabel || 'Working…') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Read-only preview for unpublished items, which have no live website page
 * yet. Body HTML is the admin's own CMS content, rendered the same way the
 * editor preview renders it.
 */
export function PreviewDialog({ title, meta, sections = [], onClose }) {
  const closeRef = useRef(null)
  useEffect(() => { closeRef.current?.focus() }, [])
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={`Preview: ${title || ''}`}
      onClick={onClose}>
      <div className={`${styles.modal} ${styles.previewModal}`} onClick={e => e.stopPropagation()}>
        <div className={styles.previewHead}>
          <span className={styles.previewTag}>Preview, not live yet</span>
          <button ref={closeRef} type="button" className={styles.closeBtn} onClick={onClose}>Close</button>
        </div>
        <h2 className={styles.previewTitle}>{title || 'Untitled'}</h2>
        {meta && <p className={styles.previewMeta}>{meta}</p>}
        {sections.map((s, i) => (
          <div key={i}>
            {s.heading && <h3 className={styles.previewHeading}>{s.heading}</h3>}
            {s.html
              ? <div className={styles.previewBody} dangerouslySetInnerHTML={{ __html: s.html }} />
              : <p className={styles.previewBody}>{s.text || 'Nothing written yet.'}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}
