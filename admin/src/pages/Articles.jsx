import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import { SkeletonRow } from '../components/Skeleton.jsx'
import BulkBar, { ConfirmDialog, PreviewDialog } from '../components/BulkBar.jsx'
import RowMenu from '../components/RowMenu.jsx'
import { useTable, SortLabel, TableBar, Pagination, ariaSort } from '../components/TableTools.jsx'
import useBulkSelection from '../hooks/useBulkSelection.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, asRecord, articleStatus, articleUrl, fmtDate, fmtDateTime, serverError, slugify } from '../lib/helpers.js'
import styles from './ListPage.module.css'

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
  { value: 'scheduled', label: 'Scheduled' },
]
const COPY_FIELDS = ['title', 'summary', 'body', 'thumbnail', 'category', 'author',
  'meta_title', 'meta_description', 'og_image', 'image_alt']

export default function Articles() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [params, setParams] = useSearchParams()
  const trashed = params.get('tab') === 'trash'
  const search = params.get('q') || ''
  const statusParam = params.get('status') || 'all'
  const statusFilter = STATUS_FILTERS.some(f => f.value === statusParam) ? statusParam : 'all'
  const [confirm, setConfirm] = useState(null) // {kind, item} | {kind:'bulk-trash'|'bulk-permanent', ids}
  const [preview, setPreview] = useState(null)
  const [pendingKey, setPendingKey] = useState(null) // `${action}:${id}` or `bulk:${action}`

  const updateParams = (patch, replace = false) => {
    setParams(prev => {
      const next = new URLSearchParams(prev)
      Object.entries(patch).forEach(([k, v]) => {
        if (!v || v === 'all') next.delete(k)
        else next.set(k, v)
      })
      return next
    }, { replace })
  }

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-articles', trashed ? 'trashed' : 'live'],
    queryFn: () => client.get('/api/admin/articles', { params: trashed ? { trashed: 1 } : {} })
      .then(r => asArray(r.data)),
  })
  const articles = useMemo(() => data || [], [data])

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-articles'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  // One mutation runner: per-row pending label, clear copy, and for bulk
  // actions the failed rows stay selected so the user can retry them.
  const runMutation = useMutation({
    mutationFn: async ({ key, ids, fn }) => {
      setPendingKey(key)
      const results = await Promise.allSettled(ids.map(fn))
      const failed = ids.filter((_, i) => results[i].status === 'rejected')
      return { failed, firstError: results.find(r => r.status === 'rejected')?.reason }
    },
    onSettled: () => setPendingKey(null),
  })

  const run = ({ action, ids, fn, successMsg, failMsg, onDone, bulk = ids.length > 1 }) => {
    runMutation.mutate(
      { key: bulk ? `bulk:${action}` : `${action}:${ids[0]}`, ids, fn },
      {
        onSuccess: ({ failed, firstError }) => {
          invalidate()
          setConfirm(null)
          if (failed.length === 0) {
            selection.clear()
            addToast(successMsg(ids.length), 'success')
          } else if (failed.length < ids.length) {
            selection.keepOnly(failed)
            addToast(`${ids.length - failed.length} done, ${failed.length} failed: ${serverError(firstError, failMsg)}`, 'error')
          } else {
            addToast(serverError(firstError, failMsg), 'error')
          }
          onDone?.()
        },
      },
    )
  }

  const setStatus = (a, status) => client.put(`/api/admin/articles/${a.id}`, {
    status,
    is_published: status === 'published',
    scheduled_at: null,
    ...(status === 'published' && a.published_at ? { published_at: a.published_at } : {}),
  })

  const publish = (items, bulk = false) => run({
    bulk, action: bulk ? 'bulk-publish' : 'publish',
    ids: items.map(a => a.id),
    fn: id => setStatus(items.find(a => a.id === id), 'published'),
    successMsg: n => (n > 1 ? `${n} articles published, now live on the website` : 'Article published, now live on the website'),
    failMsg: 'Publish failed',
  })
  const unpublish = (items, bulk = false) => run({
    bulk, action: bulk ? 'bulk-unpublish' : 'unpublish',
    ids: items.map(a => a.id),
    fn: id => setStatus(items.find(a => a.id === id), 'draft'),
    successMsg: n => (n > 1 ? `${n} articles moved to draft, no longer on the website` : 'Article moved to draft, no longer on the website'),
    failMsg: 'Unpublish failed',
  })
  const trash = (ids, bulk = false) => run({
    bulk, action: bulk ? 'bulk-trash' : 'trash', ids,
    fn: id => client.delete(`/api/admin/articles/${id}`),
    successMsg: n => (n > 1 ? `${n} articles moved to trash. Restore them from the Trash tab.` : 'Moved to trash. You can restore it from the Trash tab.'),
    failMsg: 'Delete failed',
  })
  const restore = (ids, bulk = false) => run({
    bulk, action: bulk ? 'bulk-restore' : 'restore', ids,
    fn: id => client.post(`/api/admin/articles/${id}/restore`),
    successMsg: n => (n > 1 ? `${n} articles restored` : 'Article restored'),
    failMsg: 'Restore failed',
  })
  const permanent = (ids, bulk = false) => run({
    bulk, action: bulk ? 'bulk-permanent' : 'permanent', ids,
    fn: id => client.delete(`/api/admin/articles/${id}/permanent`),
    successMsg: n => (n > 1 ? `${n} articles deleted permanently` : 'Article deleted permanently'),
    failMsg: 'Permanent delete failed',
  })

  const duplicate = a => run({
    action: 'duplicate', ids: [a.id],
    fn: async () => {
      const full = asRecord((await client.get(`/api/admin/articles/${a.id}`)).data, 'article') || a
      const payload = { status: 'draft', is_published: false, scheduled_at: null }
      COPY_FIELDS.forEach(f => { if (full[f] != null) payload[f] = full[f] })
      payload.title = `${full.title || 'Untitled'} (Copy)`
      payload.slug = `${slugify(payload.title)}-${Date.now().toString(36)}`
      return client.post('/api/admin/articles', payload)
    },
    successMsg: () => 'Copy created as a draft. Edit it before publishing.',
    failMsg: 'Duplicate failed',
  })

  const openPreview = async a => {
    setPendingKey(`preview:${a.id}`)
    try {
      const full = asRecord((await client.get(`/api/admin/articles/${a.id}`)).data, 'article') || a
      setPreview({
        title: full.title,
        meta: [full.author, full.category, articleStatus(full)].filter(Boolean).join(' · '),
        sections: [{ html: full.body, text: full.summary }],
      })
    } catch (err) {
      addToast(serverError(err, 'Could not load the preview'), 'error')
    } finally {
      setPendingKey(null)
    }
  }

  const table = useTable('articles', { key: 'published', dir: 'desc' })
  const q = search.trim().toLowerCase()
  const searched = articles.filter(a =>
    !q || a.title?.toLowerCase().includes(q) || a.category?.toLowerCase().includes(q) || a.author?.toLowerCase().includes(q))
  const filtered = trashed || statusFilter === 'all'
    ? searched
    : searched.filter(a => articleStatus(a) === statusFilter)
  const countFor = value => (value === 'all' ? searched.length : searched.filter(a => articleStatus(a) === value).length)

  const sorted = table.sortRows(filtered, {
    title: a => a.title, category: a => a.category,
    status: a => articleStatus(a),
    published: a => a.published_at || a.created_at,
  })
  const { pageRows, pageCount, safePage } = table.paginate(sorted)
  const selection = useBulkSelection(pageRows.map(a => a.id))
  const selectedItems = filtered.filter(a => selection.isSelected(a.id))
  const bulkPending = Boolean(pendingKey?.startsWith('bulk:'))
  const rowPending = (action, id) => pendingKey === `${action}:${id}`

  const selectAllRef = useRef(null)
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selection.someVisibleSelected
  }, [selection.someVisibleSelected])

  const clearSearchAndFilter = () => updateParams({ q: '', status: '' })
  const isFilteredEmpty = filtered.length === 0 && (search || (!trashed && statusFilter !== 'all'))

  const bulkActions = trashed
    ? [
      { key: 'bulk-restore', label: 'Restore selected', pendingLabel: 'Restoring…', onClick: () => restore(selection.selectedIds, true) },
      { key: 'bulk-permanent', label: 'Delete forever', pendingLabel: 'Deleting…', tone: 'danger', onClick: () => setConfirm({ kind: 'bulk-permanent', ids: selection.selectedIds }) },
    ]
    : [
      { key: 'bulk-publish', label: 'Publish selected', pendingLabel: 'Publishing…', onClick: () => publish(selectedItems, true) },
      { key: 'bulk-unpublish', label: 'Move to draft', pendingLabel: 'Moving…', onClick: () => unpublish(selectedItems, true) },
      { key: 'bulk-trash', label: 'Move to trash', pendingLabel: 'Moving…', tone: 'danger', onClick: () => setConfirm({ kind: 'bulk-trash', ids: selection.selectedIds }) },
    ]

  return (
    <div>
      <div className={styles.header}>
        <h1 className={styles.heading}>Blog Articles</h1>
        <Link to="/articles/new" className={styles.addBtn}>+ New Article</Link>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.toggleRow} role="tablist" aria-label="Article list">
          <button type="button" role="tab" aria-selected={!trashed}
            className={`${styles.toggleBtn} ${!trashed ? styles.toggleBtnActive : ''}`}
            onClick={() => updateParams({ tab: '' })}>Articles</button>
          <button type="button" role="tab" aria-selected={trashed}
            className={`${styles.toggleBtn} ${trashed ? styles.toggleBtnActive : ''}`}
            onClick={() => updateParams({ tab: 'trash', status: '' })}>Trash</button>
        </div>
        <span className={styles.searchWrap}>
          <input className={styles.search} type="search" placeholder="Search articles…" value={search}
            onChange={e => updateParams({ q: e.target.value }, true)}
            onKeyDown={e => { if (e.key === 'Escape' && search) updateParams({ q: '' }, true) }}
            aria-label="Search articles" />
          {search && (
            <button type="button" className={styles.searchClear} aria-label="Clear search"
              onClick={() => updateParams({ q: '' }, true)}>×</button>
          )}
        </span>
        <TableBar table={table} columns={[
          { key: 'category', label: 'Category', hideable: true },
          { key: 'status', label: 'Status', hideable: true },
          { key: 'published', label: 'Published', hideable: true },
          ]} />
      </div>

      <div className={styles.filterRow} role="group" aria-label="Filter by status">
        {!trashed && (<>
            {STATUS_FILTERS.map(f => (
              <button key={f.value} type="button" aria-pressed={statusFilter === f.value}
                className={`${styles.filterBtn} ${statusFilter === f.value ? styles.filterBtnActive : ''}`}
                onClick={() => updateParams({ status: f.value })}>
                {f.label}<span className={styles.filterCount}>{countFor(f.value)}</span>
              </button>
            ))}
        </>)}
        <span className={styles.toolbarEnd}>
          {filtered.length > 0 && (
            <button type="button" className={styles.filterBtn} aria-pressed={selection.allVisibleSelected}
              onClick={selection.toggleAllVisible}>
              {selection.allVisibleSelected ? 'Clear selection' : `Select all visible (${filtered.length})`}
            </button>
          )}
          {(search || (!trashed && statusFilter !== 'all')) && (
            <span className={styles.searchCount} aria-live="polite">
              {filtered.length} result{filtered.length !== 1 ? 's' : ''}
            </span>
          )}
        </span>
      </div>

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{serverError(error, 'Could not load articles.')}</span>
          <button type="button" onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? (
        <div className={styles.table} aria-busy="true" aria-label="Loading articles">
          {Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={5} />)}
        </div>
      ) : (
        <>
        <div className={styles.table} data-density={table.density} role="table" aria-label="Blog articles">
          <div className={`${styles.row} ${styles.thead}`} role="row">
            <span className={styles.checkCell}>
              <label className={styles.checkLabel}>
                <input ref={selectAllRef} type="checkbox" className={styles.checkbox}
                  checked={selection.allVisibleSelected}
                  disabled={filtered.length === 0}
                  onChange={selection.toggleAllVisible}
                  aria-label="Select all visible articles" />
              </label>
            </span>
            <span className={styles.title} role="columnheader" aria-sort={ariaSort(table, 'title')}><SortLabel table={table} col="title" label="Title" /></span>
            {table.isVisible('category') && <span role="columnheader" aria-sort={ariaSort(table, 'category')}><SortLabel table={table} col="category" label="Category" /></span>}
            {table.isVisible('status') && <span role="columnheader" aria-sort={ariaSort(table, 'status')}><SortLabel table={table} col="status" label="Status" /></span>}
            {table.isVisible('published') && <span role="columnheader" aria-sort={ariaSort(table, 'published')}><SortLabel table={table} col="published" label={trashed ? 'Deleted' : 'Published'} /></span>}
            <span className={styles.actions} role="columnheader">Actions</span>
          </div>
          {pageRows.map(a => {
            const status = articleStatus(a)
            const updated = a.updated_at || a.created_at
            return (
              <div key={a.id} className={`${styles.row} ${selection.isSelected(a.id) ? styles.rowSelected : ''}`}>
                <span className={styles.checkCell}>
                  <label className={styles.checkLabel}>
                    <input type="checkbox" className={styles.checkbox}
                      checked={selection.isSelected(a.id)}
                      onChange={() => selection.toggle(a.id)}
                      aria-label={`Select "${a.title}"`} />
                  </label>
                </span>
                <span className={styles.title}>
                  {trashed
                    ? a.title
                    : <Link className={styles.titleLink} to={`/articles/${a.id}/edit`}>{a.title}</Link>}
                  {updated && (
                    <span className={styles.titleSub}>
                      {a.updated_at ? 'Updated' : 'Created'} {fmtDate(updated)}
                    </span>
                  )}
                </span>
                {table.isVisible('category') && <span className={styles.muted} data-label="Category">{a.category || '—'}</span>}
                {table.isVisible('status') && <span data-label="Status"><StatusBadge value={status} /></span>}
                {table.isVisible('published') && <span className={styles.muted} data-label={trashed ? 'Deleted' : status === 'scheduled' ? 'Goes live' : 'Published'}>
                  {trashed ? fmtDate(a.deleted_at)
                    : status === 'scheduled' ? fmtDateTime(a.scheduled_at)
                    : a.published_at ? fmtDate(a.published_at) : '—'}
                </span>}
                <span className={styles.actions}>
                  {trashed ? (
                    <>
                      <button type="button" className={styles.restoreBtn} disabled={rowPending('restore', a.id)}
                        onClick={() => restore([a.id])}>
                        {rowPending('restore', a.id) ? 'Restoring…' : 'Restore'}
                      </button>
                      <button type="button" className={styles.del} disabled={rowPending('permanent', a.id)}
                        onClick={() => setConfirm({ kind: 'permanent', item: a })}>
                        {rowPending('permanent', a.id) ? 'Deleting…' : 'Delete Forever'}
                      </button>
                    </>
                  ) : (
                    <>
                      <Link to={`/articles/${a.id}/edit`} className={styles.edit}>Edit</Link>
                      <RowMenu label={`More actions for "${a.title}"`} items={[
                        status === 'published'
                          ? { label: 'View on website', href: articleUrl(a) }
                          : { label: rowPending('preview', a.id) ? 'Loading preview…' : 'Preview', disabled: rowPending('preview', a.id), onClick: () => openPreview(a) },
                        status === 'published'
                          ? { label: rowPending('unpublish', a.id) ? 'Unpublishing…' : 'Unpublish', disabled: rowPending('unpublish', a.id), onClick: () => unpublish([a]) }
                          : { label: rowPending('publish', a.id) ? 'Publishing…' : status === 'scheduled' ? 'Publish now' : 'Publish', disabled: rowPending('publish', a.id), onClick: () => publish([a]) },
                        { label: rowPending('duplicate', a.id) ? 'Copying…' : 'Duplicate', disabled: rowPending('duplicate', a.id), onClick: () => duplicate(a) },
                        { label: 'Delete', danger: true, disabled: rowPending('trash', a.id), onClick: () => setConfirm({ kind: 'trash', item: a }) },
                      ]} />
                    </>
                  )}
                </span>
              </div>
            )
          })}
          {filtered.length === 0 && !error && (
            <div className={styles.empty}>
              <p>
                {isFilteredEmpty ? 'No articles match your search or filter.'
                  : trashed ? 'Trash is empty. Deleted articles appear here and can be restored.'
                  : 'No articles yet. Create your first one.'}
              </p>
              <span className={styles.emptyActions}>
                {isFilteredEmpty && (
                  <button type="button" className={`${styles.emptyBtn} ${styles.emptyBtnSecondary}`}
                    onClick={clearSearchAndFilter}>Clear search and filters</button>
                )}
                {!trashed && !isFilteredEmpty && (
                  <Link to="/articles/new" className={styles.emptyBtn}>+ New Article</Link>
                )}
                {trashed && !isFilteredEmpty && (
                  <button type="button" className={`${styles.emptyBtn} ${styles.emptyBtnSecondary}`}
                    onClick={() => updateParams({ tab: '' })}>View articles</button>
                )}
              </span>
            </div>
          )}
        </div>
        <Pagination table={table} total={filtered.length} pageCount={pageCount} safePage={safePage} noun="articles" />
        </>
      )}

      <BulkBar count={selection.count} noun="article" actions={bulkActions}
        pending={bulkPending} pendingAction={pendingKey?.replace('bulk:', '')} onClear={selection.clear} />

      {confirm && (
        <ConfirmDialog
          tone="danger"
          pending={runMutation.isPending}
          pendingLabel={confirm.kind.includes('permanent') ? 'Deleting…' : 'Moving to trash…'}
          title={confirm.kind.includes('permanent') ? 'Delete forever?' : 'Move to trash?'}
          message={
            confirm.kind === 'permanent'
              ? `Permanently delete "${confirm.item.title}"? This cannot be undone.`
              : confirm.kind === 'bulk-permanent'
                ? `Permanently delete ${confirm.ids.length} articles? This cannot be undone.`
                : confirm.kind === 'bulk-trash'
                  ? `Move ${confirm.ids.length} articles to trash? You can restore them later from the Trash tab.`
                  : `Move "${confirm.item.title}" to trash? You can restore it later from the Trash tab.`
          }
          confirmLabel={confirm.kind.includes('permanent') ? 'Delete Forever' : 'Move to Trash'}
          onConfirm={() => {
            if (confirm.kind === 'permanent') permanent([confirm.item.id])
            else if (confirm.kind === 'bulk-permanent') permanent(confirm.ids, true)
            else if (confirm.kind === 'bulk-trash') trash(confirm.ids, true)
            else trash([confirm.item.id])
          }}
          onCancel={() => setConfirm(null)}
        />
      )}

      {preview && <PreviewDialog {...preview} onClose={() => setPreview(null)} />}
    </div>
  )
}
