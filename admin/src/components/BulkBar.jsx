import { useState } from 'react'
import ConfirmModal from './ConfirmModal.jsx'
import styles from './BulkBar.module.css'

/**
 * Bulk action bar shown when rows are selected.
 * actions: [{ value, label, danger?, confirm? }]
 * statusOptions (optional): [{ value, label }] adds a status picker whose
 * Apply button calls onAction('status', statusValue).
 * Every action goes through the in-app confirm dialog first.
 */
export default function BulkBar({ count, noun = 'item', actions = [], statusOptions, onAction, onClear, pending }) {
  const [confirmAction, setConfirmAction] = useState(null)
  const [status, setStatus] = useState(statusOptions?.[0]?.value || '')

  if (!count) return null
  const plural = count === 1 ? noun : `${noun}s`

  function ask(action) {
    setConfirmAction(action)
  }

  return (
    <div className={styles.bar} role="region" aria-label={`Bulk actions for ${count} selected ${plural}`}>
      <span className={styles.count} role="status">
        {count} {plural} selected
      </span>

      {statusOptions && (
        <span className={styles.statusGroup}>
          <label className="visually-hidden" htmlFor="bulk-status">Set status to</label>
          <select id="bulk-status" className={styles.select} value={status}
            onChange={e => setStatus(e.target.value)} disabled={pending}>
            {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <button type="button" className={styles.btn} disabled={pending || !status}
            onClick={() => ask({ value: 'status', label: 'Apply status', status })}>
            Apply status
          </button>
        </span>
      )}

      {actions.map(a => (
        <button key={a.value} type="button" disabled={pending}
          className={`${styles.btn} ${a.danger ? styles.btnDanger : ''}`}
          onClick={() => ask(a)}>
          {a.label}
        </button>
      ))}

      <button type="button" className={styles.clear} onClick={onClear} disabled={pending}>
        Clear selection
      </button>

      {confirmAction && (
        <ConfirmModal
          title={`${confirmAction.label} ${count} ${plural}?`}
          message={confirmAction.confirm
            || (confirmAction.value === 'status'
              ? `Set ${count} ${plural} to "${statusOptions?.find(o => o.value === confirmAction.status)?.label || confirmAction.status}"?`
              : `${confirmAction.label} ${count} selected ${plural}?`)}
          confirmLabel={confirmAction.label}
          tone={confirmAction.danger ? 'danger' : 'primary'}
          onConfirm={() => {
            const a = confirmAction
            setConfirmAction(null)
            onAction(a.value, a.status)
          }}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </div>
  )
}
