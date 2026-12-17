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
import { asArray, asRecord, fmtDate, fmtDateTime, jobStatus, jobUrl, serverError, slugify } from '../lib/helpers.js'
import styles from './ListPage.module.css'

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'scheduled', label: 'Scheduled' },
]
const COPY_FIELDS = ['title', 'department', 'location', 'type', 'description', 'requirements',
  'meta_title', 'meta_description', 'og_image', 'image_alt']

export default function Jobs() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [params, setParams] = useSearchParams()
  const trashed = params.get('tab') === 'trash'
  const search = params.get('q') || ''
  const statusParam = params.get('status') || 'all'
  const statusFilter = STATUS_FILTERS.some(f => f.value === statusParam) ? statusParam : 'all'
  // {kind:'trash'|'permanent'|'deactivate', item} | {kind:'bulk-trash'|'bulk-permanent'|'bulk-deactivate', ids/items}
  const [confirm, setConfirm] = useState(null)
  const [preview, setPreview] = useState(null)
  const [pendingKey, setPendingKey] = useState(null)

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
    queryKey: ['admin-jobs', trashed ? 'trashed' : 'live'],
    queryFn: () => client.get('/api/admin/jobs', { params: trashed ? { trashed: 1 } : {} })
      .then(r => asArray(r.data)),
  })
  const jobs = useMemo(() => data || [], [data])

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-jobs'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const runMutation = useMutation({
    mutationFn: async ({ key, ids, fn }) => {
      setPendingKey(key)
      const results = await Promise.allSettled(ids.map(fn))
      const failed = ids.filter((_, i) => results[i].status === 'rejected')
      return { failed, firstError: results.find(r => r.status === 'rejected')?.reason }
    },
    onSettled: () => setPendingKey(null),
  })

  const run = ({ action, ids, fn, successMsg, failMsg, bulk = ids.length > 1 }) => {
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
        },
      },
    )
  }

  const setActive = (j, active) => client.put(`/api/admin/jobs/${j.id}`, {
    status: active ? 'active' : 'inactive',
    is_active: active,
    scheduled_at: null,
  })

  const activate = (items, bulk = false) => run({
    bulk, action: bulk ? 'bulk-activate' : 'activate',
    ids: items.map(j => j.id),
    fn: id => setActive(items.find(j => j.id === id), true),
    successMsg: n => (n > 1 ? `${n} jobs activated, now live on the Careers page` : 'Job activated, now live on the Careers page'),
    failMsg: 'Failed to activate job',
  })
  const deactivate = (items, bulk = false) => run({
    bulk, action: bulk ? 'bulk-deactivate' : 'deactivate',
    ids: items.map(j => j.id),
    fn: id => setActive(items.find(j => j.id === id), false),
    successMsg: n => (n > 1 ? `${n} jobs deactivated, no longer on the Careers page` : 'Job deactivated, no longer on the Careers page'),
    failMsg: 'Failed to deactivate job',
  })
  const trash = (ids, bulk = false) => run({
    bulk, action: bulk ? 'bulk-trash' : 'trash', ids,
    fn: id => client.delete(`/api/admin/jobs/${id}`),
    successMsg: n => (n > 1 ? `${n} jobs moved to trash. Restore them from the Trash tab.` : 'Moved to trash. You can restore it from the Trash tab.'),
    failMsg: 'Delete failed',
  })
  const restore = (ids, bulk = false) => run({
    bulk, action: bulk ? 'bulk-restore' : 'restore', ids,
    fn: id => client.post(`/api/admin/jobs/${id}/restore`),
    successMsg: n => (n > 1 ? `${n} jobs restored` : 'Job restored'),
    failMsg: 'Restore failed',
  })
  const permanent = (ids, bulk = false) => run({
    bulk, action: bulk ? 'bulk-permanent' : 'permanent', ids,
    fn: id => client.delete(`/api/admin/jobs/${id}/permanent`),
    successMsg: n => (n > 1 ? `${n} jobs deleted permanently` : 'Job deleted permanently'),
    failMsg: 'Permanent delete failed',
  })

  const duplicate = j => run({
    action: 'duplicate', ids: [j.id],
    fn: async () => {
      const full = asRecord((await client.get(`/api/admin/jobs/${j.id}`)).data, 'job') || j
      const payload = { status: 'inactive', is_active: false, scheduled_at: null }
      COPY_FIELDS.forEach(f => { if (full[f] != null) payload[f] = full[f] })
      payload.title = `${full.title || 'Untitled'} (Copy)`
      payload.slug = `${slugify(payload.title)}-${Date.now().toString(36)}`
      return client.post('/api/admin/jobs', payload)
    },
    successMsg: () => 'Copy created as inactive. Edit it before activating.',
    failMsg: 'Duplicate failed',
  })

  const openPreview = async j => {
    setPendingKey(`preview:${j.id}`)
    try {
      const full = asRecord((await client.get(`/api/admin/jobs/${j.id}`)).data, 'job') || j
      setPreview({
        title: full.title,
        meta: [full.department, full.location, full.type, jobStatus(full)].filter(Boolean).join(' · '),
        sections: [
          { html: full.description },
          ...(full.requirements ? [{ heading: 'Requirements', html: full.requirements }] : []),
        ],
      })
    } catch (err) {
      addToast(serverError(err, 'Could not load the preview'), 'error')
    } finally {
      setPendingKey(null)
    }
  }

  const table = useTable('jobs', { key: 'title', dir: 'asc' })
  const q = search.trim().toLowerCase()
  const searched = jobs.filter(j =>
    !q || j.title?.toLowerCase().includes(q) || j.department?.toLowerCase().includes(q) || j.location?.toLowerCase().includes(q))
  const filtered = trashed || statusFilter === 'all'
    ? searched
    : searched.filter(j => jobStatus(j) === statusFilter)
  const countFor = value => (value === 'all' ? searched.length : searched.filter(j => jobStatus(j) === value).length)

  const sorted = table.sortRows(filtered, {
    title: j => j.title, department: j => j.department,
    type: j => j.type, status: j => jobStatus(j),
  })
  const { pageRows, pageCount, safePage } = table.paginate(sorted)
  const selection = useBulkSelection(pageRows.map(j => j.id))
  const selectedItems = filtered.filter(j => selection.isSelected(j.id))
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
      { key: 'bulk-activate', label: 'Activate selected', pendingLabel: 'Activating…', onClick: () => activate(selectedItems, true) },
      { key: 'bulk-deactivate', label: 'Deactivate selected', pendingLabel: 'Deactivating…', onClick: () => setConfirm({ kind: 'bulk-deactivate', items: selectedItems }) },
      { key: 'bulk-trash', label: 'Move to trash', pendingLabel: 'Moving…', tone: 'danger', onClick: () => setConfirm({ kind: 'bulk-trash', ids: selection.selectedIds }) },
    ]

  const confirmCopy = confirm && {
    'permanent': {
      title: 'Delete forever?', tone: 'danger', label: 'Delete Forever', pendingLabel: 'Deleting…',
      message: `Permanently delete "${confirm.item?.title}"? This cannot be undone.`,
      go: () => permanent([confirm.item.id]),
    },
    'bulk-permanent': {
      title: 'Delete forever?', tone: 'danger', label: 'Delete Forever', pendingLabel: 'Deleting…',
      message: `Permanently delete ${confirm.ids?.length} jobs? This cannot be undone.`,
      go: () => permanent(confirm.ids, true),
    },
    'trash': {
      title: 'Move to trash?', tone: 'danger', label: 'Move to Trash', pendingLabel: 'Moving to trash…',
      message: `Move "${confirm.item?.title}" to trash? You can restore it later from the Trash tab.`,
      go: () => trash([confirm.item.id]),
    },
    'bulk-trash': {
      title: 'Move to trash?', tone: 'danger', label: 'Move to Trash', pendingLabel: 'Moving to trash…',
      message: `Move ${confirm.ids?.length} jobs to trash? You can restore them later from the Trash tab.`,
      go: () => trash(confirm.ids, true),
    },
    'deactivate': {
      title: 'Deactivate this job?', tone: 'default', label: 'Deactivate', pendingLabel: 'Deactivating…',
      message: `"${confirm.item?.title}" will come off the Careers page. You can activate it again any time.`,
      go: () => deactivate([confirm.item]),
    },
    'bulk-deactivate': {
      title: 'Deactivate selected jobs?', tone: 'default', label: 'Deactivate', pendingLabel: 'Deactivating…',
      message: `${confirm.items?.length} jobs will come off the Careers page. You can activate them again any time.`,
      go: () => deactivate(confirm.items, true),
    },
  }[confirm.kind]

  return (
    <div>
      <div className={styles.header}>
        <h1 className={styles.heading}>Job Listings</h1>
        <Link to="/jobs/new" className={styles.addBtn}>+ Add Job</Link>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.toggleRow} role="tablist" aria-label="Job list">
          <button type="button" role="tab" aria-selected={!trashed}
            className={`${styles.toggleBtn} ${!trashed ? styles.toggleBtnActive : ''}`}
            onClick={() => updateParams({ tab: '' })}>Jobs</button>
          <button type="button" role="tab" aria-selected={trashed}
            className={`${styles.toggleBtn} ${trashed ? styles.toggleBtnActive : ''}`}
            onClick={() => updateParams({ tab: 'trash', status: '' })}>Trash</button>
        </div>
        <span className={styles.searchWrap}>
          <input className={styles.search} type="search" placeholder="Search jobs…" value={search}
            onChange={e => updateParams({ q: e.target.value }, true)}
            onKeyDown={e => { if (e.key === 'Escape' && search) updateParams({ q: '' }, true) }}
            aria-label="Search jobs" />
          {search && (
            <button type="button" className={styles.searchClear} aria-label="Clear search"
              onClick={() => updateParams({ q: '' }, true)}>×</button>
          )}
        </span>
        <TableBar table={table} columns={[
          { key: 'department', label: 'Department', hideable: true },
          { key: 'type', label: 'Type', hideable: true },
          { key: 'status', label: 'Status', hideable: true },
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
          <span>{serverError(error, 'Could not load jobs.')}</span>
          <button type="button" onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? (
        <div className={styles.table} aria-busy="true" aria-label="Loading jobs">
          {Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={5} />)}
        </div>
      ) : (
        <>
        <div className={styles.table} data-density={table.density} role="table" aria-label="Job listings">
          <div className={`${styles.row} ${styles.thead}`} role="row">
            <span className={styles.checkCell}>
              <label className={styles.checkLabel}>
                <input ref={selectAllRef} type="checkbox" className={styles.checkbox}
                  checked={selection.allVisibleSelected}
                  disabled={filtered.length === 0}
                  onChange={selection.toggleAllVisible}
                  aria-label="Select all visible jobs" />
              </label>
            </span>
            <span className={styles.title} role="columnheader" aria-sort={ariaSort(table, 'title')}><SortLabel table={table} col="title" label="Title" /></span>
            {table.isVisible('department') && <span role="columnheader" aria-sort={ariaSort(table, 'department')}><SortLabel table={table} col="department" label="Department" /></span>}
            {table.isVisible('type') && <span role="columnheader" aria-sort={ariaSort(table, 'type')}><SortLabel table={table} col="type" label="Type" /></span>}
            {table.isVisible('status') && <span role="columnheader" aria-sort={ariaSort(table, 'status')}><SortLabel table={table} col="status" label="Status" /></span>}
            <span className={styles.actions} role="columnheader">Actions</span>
          </div>
          {pageRows.map(j => {
            const status = jobStatus(j)
            const updated = j.updated_at || j.created_at
            const toggling = rowPending('activate', j.id) || rowPending('deactivate', j.id)
            return (
              <div key={j.id} className={`${styles.row} ${selection.isSelected(j.id) ? styles.rowSelected : ''}`}>
                <span className={styles.checkCell}>
                  <label className={styles.checkLabel}>
                    <input type="checkbox" className={styles.checkbox}
                      checked={selection.isSelected(j.id)}
                      onChange={() => selection.toggle(j.id)}
                      aria-label={`Select "${j.title}"`} />
                  </label>
                </span>
                <span className={styles.title}>
                  {trashed
                    ? j.title
                    : <Link className={styles.titleLink} to={`/jobs/${j.id}/edit`}>{j.title}</Link>}
                  {updated && (
                    <span className={styles.titleSub}>
                      {j.updated_at ? 'Updated' : 'Created'} {fmtDate(updated)}
                    </span>
                  )}
                </span>
                {table.isVisible('department') && <span className={styles.muted} data-label="Department">{j.department || '—'}</span>}
                {table.isVisible('type') && <span data-label="Type"><StatusBadge value={j.type} /></span>}
                {table.isVisible('status') && <span data-label="Status">
                  {trashed || status === 'scheduled' ? (
                    <StatusBadge value={status} />
                  ) : (
                    <button
                      type="button"
                      className={`${styles.statusToggle} ${j.is_active ? styles.statusToggleActive : styles.statusToggleInactive}`}
                      disabled={toggling}
                      aria-pressed={Boolean(j.is_active)}
                      aria-label={j.is_active ? `Deactivate "${j.title}"` : `Activate "${j.title}"`}
                      title={j.is_active ? 'Click to deactivate' : 'Click to activate'}
                      onClick={() => (j.is_active
                        ? setConfirm({ kind: 'deactivate', item: j })
                        : activate([j]))}
                    >
                      {toggling ? 'Updating…' : j.is_active ? '● Active' : '○ Inactive'}
                    </button>
                  )}
                  {status === 'scheduled' && !trashed && (
                    <span className={styles.statusSub}>Goes live {fmtDateTime(j.scheduled_at)}</span>
                  )}
                  {trashed && j.deleted_at && (
                    <span className={styles.statusSub}>Deleted {fmtDate(j.deleted_at)}</span>
                  )}
                </span>}
                <span className={styles.actions}>
                  {trashed ? (
                    <>
                      <button type="button" className={styles.restoreBtn} disabled={rowPending('restore', j.id)}
                        onClick={() => restore([j.id])}>
                        {rowPending('restore', j.id) ? 'Restoring…' : 'Restore'}
                      </button>
                      <button type="button" className={styles.del} disabled={rowPending('permanent', j.id)}
                        onClick={() => setConfirm({ kind: 'permanent', item: j })}>
                        {rowPending('permanent', j.id) ? 'Deleting…' : 'Delete Forever'}
                      </button>
                    </>
                  ) : (
                    <>
                      <Link to={`/jobs/${j.id}/edit`} className={styles.edit}>Edit</Link>
                      <RowMenu label={`More actions for "${j.title}"`} items={[
                        status === 'active'
                          ? { label: 'View on website', href: jobUrl(j) }
                          : { label: rowPending('preview', j.id) ? 'Loading preview…' : 'Preview', disabled: rowPending('preview', j.id), onClick: () => openPreview(j) },
                        ...(status === 'scheduled'
                          ? [{ label: rowPending('activate', j.id) ? 'Activating…' : 'Activate now', disabled: rowPending('activate', j.id), onClick: () => activate([j]) }]
                          : []),
                        { label: rowPending('duplicate', j.id) ? 'Copying…' : 'Duplicate', disabled: rowPending('duplicate', j.id), onClick: () => duplicate(j) },
                        { label: 'Delete', danger: true, disabled: rowPending('trash', j.id), onClick: () => setConfirm({ kind: 'trash', item: j }) },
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
                {isFilteredEmpty ? 'No jobs match your search or filter.'
                  : trashed ? 'Trash is empty. Deleted jobs appear here and can be restored.'
                  : 'No job listings yet. Add your first one.'}
              </p>
              <span className={styles.emptyActions}>
                {isFilteredEmpty && (
                  <button type="button" className={`${styles.emptyBtn} ${styles.emptyBtnSecondary}`}
                    onClick={clearSearchAndFilter}>Clear search and filters</button>
                )}
                {!trashed && !isFilteredEmpty && (
                  <Link to="/jobs/new" className={styles.emptyBtn}>+ Add Job</Link>
                )}
                {trashed && !isFilteredEmpty && (
                  <button type="button" className={`${styles.emptyBtn} ${styles.emptyBtnSecondary}`}
                    onClick={() => updateParams({ tab: '' })}>View jobs</button>
                )}
              </span>
            </div>
          )}
        </div>
        <Pagination table={table} total={filtered.length} pageCount={pageCount} safePage={safePage} noun="jobs" />
        </>
      )}

      <BulkBar count={selection.count} noun="job" actions={bulkActions}
        pending={bulkPending} pendingAction={pendingKey?.replace('bulk:', '')} onClear={selection.clear} />

      {confirm && confirmCopy && (
        <ConfirmDialog
          tone={confirmCopy.tone}
          pending={runMutation.isPending}
          pendingLabel={confirmCopy.pendingLabel}
          title={confirmCopy.title}
          message={confirmCopy.message}
          confirmLabel={confirmCopy.label}
          onConfirm={confirmCopy.go}
          onCancel={() => setConfirm(null)}
        />
      )}

      {preview && <PreviewDialog {...preview} onClose={() => setPreview(null)} />}
    </div>
  )
}
