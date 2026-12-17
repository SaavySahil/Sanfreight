import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import { SkeletonRow } from '../components/Skeleton.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
import BulkBar from '../components/BulkBar.jsx'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, articleStatus, articleUrl, fmtDate, fmtDateTime, serverError } from '../lib/helpers.js'
import styles from './ListPage.module.css'

export default function Articles() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [trashed, setTrashed] = useState(false)
  const [confirm, setConfirm] = useState(null) // {kind: 'trash'|'permanent', item}
  const [search, setSearch] = useState('')
  const bulk = useBulkSelection()

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-articles', trashed ? 'trashed' : 'live'],
    queryFn: () => client.get('/api/admin/articles', { params: trashed ? { trashed: 1 } : {} })
      .then(r => asArray(r.data)),
  })
  const articles = data || []

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-articles'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const trashMutation = useMutation({
    mutationFn: id => client.delete(`/api/admin/articles/${id}`),
    onSuccess: () => { invalidate(); addToast('Moved to trash. You can restore it from the Trash tab.', 'success') },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })
  const restoreMutation = useMutation({
    mutationFn: id => client.post(`/api/admin/articles/${id}/restore`),
    onSuccess: () => { invalidate(); addToast('Article restored', 'success') },
    onError: err => addToast(serverError(err, 'Restore failed'), 'error'),
  })
  const permanentMutation = useMutation({
    mutationFn: id => client.delete(`/api/admin/articles/${id}/permanent`),
    onSuccess: () => { invalidate(); addToast('Article deleted permanently', 'success') },
    onError: err => addToast(serverError(err, 'Permanent delete failed'), 'error'),
  })

  const bulkMutation = useMutation({
    mutationFn: (action) => client.post('/api/admin/articles/bulk', { ids: bulk.ids, action }),
    onSuccess: (_res, action) => {
      invalidate()
      bulk.clear()
      addToast(`Bulk ${action} done`, 'success')
    },
    onError: err => addToast(serverError(err, 'Bulk action failed'), 'error'),
  })

  const q = search.toLowerCase()
  const filtered = articles.filter(a =>
    !q || a.title?.toLowerCase().includes(q) || a.category?.toLowerCase().includes(q) || a.author?.toLowerCase().includes(q))

  return (
    <div>
      <div className={styles.header}>
        <h1 className={styles.heading}>Blog Articles</h1>
        <Link to="/articles/new" className={styles.addBtn}>+ New Article</Link>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.toggleRow} role="group" aria-label="Article list">
          <button className={`${styles.toggleBtn} ${!trashed ? styles.toggleBtnActive : ''}`}
            onClick={() => { setTrashed(false); bulk.clear() }} aria-pressed={!trashed}>Articles</button>
          <button className={`${styles.toggleBtn} ${trashed ? styles.toggleBtnActive : ''}`}
            onClick={() => { setTrashed(true); bulk.clear() }} aria-pressed={trashed}>Trash</button>
        </div>
        <input className={styles.search} placeholder="Search articles…" value={search}
          onChange={e => setSearch(e.target.value)} aria-label="Search articles" />
        {search && <span className={styles.searchCount}>{filtered.length} result{filtered.length !== 1 ? 's' : ''}</span>}
      </div>

      <BulkBar
        count={bulk.count}
        noun="article"
        pending={bulkMutation.isPending}
        onClear={bulk.clear}
        onAction={action => bulkMutation.mutate(action)}
        actions={trashed
          ? [
              { value: 'restore', label: 'Restore' },
              { value: 'delete', label: 'Delete forever', danger: true, confirm: `Permanently delete ${bulk.count} article(s)? This cannot be undone.` },
            ]
          : [
              { value: 'publish', label: 'Publish' },
              { value: 'unpublish', label: 'Unpublish' },
              { value: 'trash', label: 'Move to trash', danger: true },
            ]}
      />

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{serverError(error, 'Could not load articles.')}</span>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? (
        <div className={styles.table} role="table" aria-label="Blog articles">
          {Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={5} />)}
        </div>
      ) : (
        <div className={styles.table}>
          <div className={`${styles.row} ${styles.thead}`} role="row">
            <span className={styles.checkCell}>
              <input type="checkbox" aria-label="Select all visible articles"
                checked={bulk.allSelected(filtered.map(a => a.id))}
                ref={el => { if (el) el.indeterminate = bulk.someSelected(filtered.map(a => a.id)) }}
                onChange={() => bulk.toggleAll(filtered.map(a => a.id))} />
            </span>
            <span className={styles.title} role="columnheader">Title</span><span>Category</span><span>Status</span>
            <span>{trashed ? 'Deleted' : 'Published'}</span><span className={styles.actions}>Actions</span>
          </div>
          {filtered.map(a => {
            const status = articleStatus(a)
            return (
              <div key={a.id} className={styles.row}>
                <span className={styles.checkCell}>
                  <input type="checkbox" checked={bulk.isSelected(a.id)}
                    onChange={() => bulk.toggle(a.id)}
                    aria-label={`Select article ${a.title}`} />
                </span>
                <span className={styles.title}>{a.title}</span>
                <span className={styles.muted} data-label="Category">{a.category || '—'}</span>
                <span><StatusBadge value={status} /></span>
                <span className={styles.muted} data-label={trashed ? 'Deleted' : status === 'scheduled' ? 'Goes live' : 'Published'}>
                  {trashed ? fmtDate(a.deleted_at)
                    : status === 'scheduled' ? fmtDateTime(a.scheduled_at)
                    : a.published_at ? fmtDate(a.published_at) : '—'}
                </span>
                <span className={styles.actions}>
                  {trashed ? (
                    <>
                      <button className={styles.restoreBtn} disabled={restoreMutation.isPending}
                        onClick={() => restoreMutation.mutate(a.id)}>Restore</button>
                      <button className={styles.del} onClick={() => setConfirm({ kind: 'permanent', item: a })}>
                        Delete Forever
                      </button>
                    </>
                  ) : (
                    <>
                      {status === 'published' && (
                        <a className={styles.viewLink} href={articleUrl(a)} target="_blank" rel="noreferrer">View</a>
                      )}
                      <Link to={`/articles/${a.id}/edit`} className={styles.edit}>Edit</Link>
                      <button className={styles.del} onClick={() => setConfirm({ kind: 'trash', item: a })}>Delete</button>
                    </>
                  )}
                </span>
              </div>
            )
          })}
          {filtered.length === 0 && !error && (
            <p className={styles.empty}>
              {search ? 'No results found.'
                : trashed ? 'Trash is empty. Deleted articles appear here and can be restored.'
                : 'No articles yet. Create your first one.'}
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
