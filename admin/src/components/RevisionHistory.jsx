import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import { asArray, fmtDateTime, serverError } from '../lib/helpers.js'
import { useToast } from '../context/ToastContext.jsx'
import ConfirmModal from './ConfirmModal.jsx'
import styles from './RevisionHistory.module.css'

/**
 * Version history for an article/job.
 * GET /api/admin/<kind>/<id>/revisions, POST .../revisions/<rev>/restore.
 * onRestored(record?) lets the form reload itself after a restore.
 * dirty=true warns that restoring replaces unsaved on-screen changes.
 */
export default function RevisionHistory({ kind, id, onRestored, dirty = false }) {
  const qc = useQueryClient()
  const addToast = useToast()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState(null)

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['revisions', kind, id],
    queryFn: () => client.get(`/api/admin/${kind}/${id}/revisions`).then(r => asArray(r.data)),
    enabled: open && Boolean(id),
    retry: false,
  })
  const revisions = data || []

  const restore = useMutation({
    mutationFn: revId => client.post(`/api/admin/${kind}/${id}/revisions/${revId}/restore`),
    onSuccess: res => {
      addToast('Version restored', 'success')
      qc.invalidateQueries({ queryKey: ['revisions', kind, id] })
      qc.invalidateQueries({ queryKey: [`admin-${kind}`] })
      onRestored?.(res.data)
    },
    onError: err => addToast(serverError(err, 'Restore failed'), 'error'),
  })

  if (!id) return null

  return (
    <section className={styles.wrap}>
      <button type="button" className={styles.toggle} onClick={() => setOpen(o => !o)} aria-expanded={open}>
        Version history {open ? '▾' : '▸'}
      </button>
      {open && dirty && (
        <p className={styles.warn} role="status">
          You have unsaved changes on screen. Restoring a version will replace them.
        </p>
      )}
      {open && (
        isLoading ? <p className={styles.note}>Loading versions…</p>
        : error ? (
          <div className={styles.errorRow} role="alert">
            <p className={styles.note}>{serverError(error, 'Version history is not available yet.')}</p>
            <button type="button" className={styles.restore} disabled={isFetching}
              onClick={() => refetch()}>
              {isFetching ? 'Retrying…' : 'Retry'}
            </button>
          </div>
        )
        : revisions.length === 0 ? <p className={styles.note}>No earlier versions yet. A version is saved each time you save changes.</p>
        : (
          <ul className={styles.list}>
            {revisions.map((rev, i) => {
              const revId = rev.id ?? rev.revision_id ?? rev.version
              const when = rev.created_at || rev.saved_at || rev.updated_at || rev.timestamp
              const who = rev.created_by_name || rev.author || rev.user_name || rev.created_by || rev.edited_by
              const label = rev.title || rev.label || rev.summary || `Version ${rev.version ?? revisions.length - i}`
              const restoringThis = restore.isPending && restore.variables === revId
              return (
                <li key={revId ?? i} className={styles.item}>
                  <div className={styles.meta}>
                    <span className={styles.label}>{label}</span>
                    <span className={styles.sub}>
                      {fmtDateTime(when)}{who ? ` · ${who}` : ''}
                    </span>
                  </div>
                  <button type="button" className={styles.restore} disabled={restore.isPending || revId == null}
                    onClick={() => setTarget({ revId, when })}>
                    {restoringThis ? 'Restoring…' : 'Restore'}
                  </button>
                </li>
              )
            })}
          </ul>
        )
      )}
      {target && (
        <ConfirmModal
          message={`Restore the version from ${fmtDateTime(target.when)}? The current content will be replaced (and kept in history).${dirty ? ' Your unsaved changes on screen will be lost.' : ''}`}
          confirmLabel="Restore"
          onConfirm={() => { restore.mutate(target.revId); setTarget(null) }}
          onCancel={() => setTarget(null)}
        />
      )}
    </section>
  )
}
