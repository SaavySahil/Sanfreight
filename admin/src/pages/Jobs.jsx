import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import { SkeletonRow } from '../components/Skeleton.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, fmtDate, fmtDateTime, jobStatus, jobUrl, serverError } from '../lib/helpers.js'
import styles from './ListPage.module.css'

export default function Jobs() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [trashed, setTrashed] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [search, setSearch] = useState('')

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-jobs', trashed ? 'trashed' : 'live'],
    queryFn: () => client.get('/api/admin/jobs', { params: trashed ? { trashed: 1 } : {} })
      .then(r => asArray(r.data)),
  })
  const jobs = data || []

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-jobs'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const toggleMutation = useMutation({
    mutationFn: ({ id, is_active }) => client.put(`/api/admin/jobs/${id}`, { is_active }),
    onSuccess: res => {
      invalidate()
      addToast(res.data?.is_active ? 'Job activated, now live on Careers page' : 'Job deactivated', 'success')
    },
    onError: err => addToast(serverError(err, 'Failed to update job status'), 'error'),
  })
  const trashMutation = useMutation({
    mutationFn: id => client.delete(`/api/admin/jobs/${id}`),
    onSuccess: () => { invalidate(); addToast('Moved to trash. You can restore it from the Trash tab.', 'success') },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })
  const restoreMutation = useMutation({
    mutationFn: id => client.post(`/api/admin/jobs/${id}/restore`),
    onSuccess: () => { invalidate(); addToast('Job restored', 'success') },
    onError: err => addToast(serverError(err, 'Restore failed'), 'error'),
  })
  const permanentMutation = useMutation({
    mutationFn: id => client.delete(`/api/admin/jobs/${id}/permanent`),
    onSuccess: () => { invalidate(); addToast('Job deleted permanently', 'success') },
    onError: err => addToast(serverError(err, 'Permanent delete failed'), 'error'),
  })

  const q = search.toLowerCase()
  const filtered = jobs.filter(j =>
    !q || j.title?.toLowerCase().includes(q) || j.department?.toLowerCase().includes(q) || j.location?.toLowerCase().includes(q))

  return (
    <div>
      <div className={styles.header}>
        <h1 className={styles.heading}>Job Listings</h1>
        <Link to="/jobs/new" className={styles.addBtn}>+ Add Job</Link>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.toggleRow} role="tablist" aria-label="Job list">
          <button className={`${styles.toggleBtn} ${!trashed ? styles.toggleBtnActive : ''}`}
            onClick={() => setTrashed(false)}>Jobs</button>
          <button className={`${styles.toggleBtn} ${trashed ? styles.toggleBtnActive : ''}`}
            onClick={() => setTrashed(true)}>Trash</button>
        </div>
        <input className={styles.search} placeholder="Search jobs…" value={search}
          onChange={e => setSearch(e.target.value)} aria-label="Search jobs" />
        {search && <span className={styles.searchCount}>{filtered.length} result{filtered.length !== 1 ? 's' : ''}</span>}
      </div>

      {error && (
        <div className={styles.errorBox}>
          <span>{serverError(error, 'Could not load jobs.')}</span>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? (
        <div className={styles.table}>
          {Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={5} />)}
        </div>
      ) : (
        <div className={styles.table}>
          <div className={`${styles.row} ${styles.thead}`}>
            <span className={styles.title}>Title</span><span>Department</span><span>Type</span>
            <span>Status</span><span className={styles.actions}>Actions</span>
          </div>
          {filtered.map(j => {
            const status = jobStatus(j)
            return (
              <div key={j.id} className={styles.row}>
                <span className={styles.title}>{j.title}</span>
                <span className={styles.muted} data-label="Department">{j.department || '—'}</span>
                <span><StatusBadge value={j.type} /></span>
                <span>
                  {trashed || status === 'scheduled' ? (
                    <StatusBadge value={status} />
                  ) : (
                    <button
                      onClick={() => toggleMutation.mutate({ id: j.id, is_active: !j.is_active })}
                      disabled={toggleMutation.isPending}
                      title={j.is_active ? 'Click to deactivate' : 'Click to activate'}
                      style={{
                        background: j.is_active ? '#dcfce7' : '#fee2e2',
                        color: j.is_active ? '#16a34a' : '#dc2626',
                        border: 'none', borderRadius: '12px',
                        padding: '4px 11px', fontSize: '11px', fontWeight: 700,
                        cursor: 'pointer', whiteSpace: 'nowrap',
                      }}
                    >
                      {j.is_active ? '● Active' : '○ Inactive'}
                    </button>
                  )}
                  {status === 'scheduled' && !trashed && (
                    <span className={styles.muted} style={{ display: 'block', fontSize: 11, marginTop: 3 }}>
                      {fmtDateTime(j.scheduled_at)}
                    </span>
                  )}
                  {trashed && j.deleted_at && (
                    <span className={styles.muted} style={{ display: 'block', fontSize: 11, marginTop: 3 }}>
                      Deleted {fmtDate(j.deleted_at)}
                    </span>
                  )}
                </span>
                <span className={styles.actions}>
                  {trashed ? (
                    <>
                      <button className={styles.restoreBtn} disabled={restoreMutation.isPending}
                        onClick={() => restoreMutation.mutate(j.id)}>Restore</button>
                      <button className={styles.del} onClick={() => setConfirm({ kind: 'permanent', item: j })}>
                        Delete Forever
                      </button>
                    </>
                  ) : (
                    <>
                      {status === 'active' && (
                        <a className={styles.viewLink} href={jobUrl(j)} target="_blank" rel="noreferrer">View</a>
                      )}
                      <Link to={`/jobs/${j.id}/edit`} className={styles.edit}>Edit</Link>
                      <button className={styles.del} onClick={() => setConfirm({ kind: 'trash', item: j })}>Delete</button>
                    </>
                  )}
                </span>
              </div>
            )
          })}
          {filtered.length === 0 && !error && (
            <p className={styles.empty}>
              {search ? 'No results found.'
                : trashed ? 'Trash is empty. Deleted jobs appear here and can be restored.'
                : 'No job listings yet.'}
            </p>
          )}
        </div>
      )}

      {confirm && (
        <ConfirmModal
          message={confirm.kind === 'permanent'
            ? `Permanently delete "${confirm.item.title}"? This cannot be undone.`
            : `Move "${confirm.item.title}" to trash? You can restore it later.`}
          confirmLabel={confirm.kind === 'permanent' ? 'Delete Forever' : 'Move to Trash'}
          onConfirm={() => {
            if (confirm.kind === 'permanent') permanentMutation.mutate(confirm.item.id)
            else trashMutation.mutate(confirm.item.id)
            setConfirm(null)
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
