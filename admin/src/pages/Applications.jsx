import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import ConfirmModal from '../components/ConfirmModal.jsx'
import BulkBar from '../components/BulkBar.jsx'
import { SkeletonRow } from '../components/Skeleton.jsx'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, asRecord, digits, fmtDate, saveBlob, serverError, whatsappUrl } from '../lib/helpers.js'
import styles from './Applications.module.css'
import RowMenu from '../components/RowMenu.jsx'
import { useTable, SortLabel, TableBar, Pagination, ariaSort } from '../components/TableTools.jsx'

const STATUS_META = {
  new:         { label: 'New',         color: '#1d4ed8', bg: '#eff6ff' },
  reviewed:    { label: 'Reviewed',    color: '#92400e', bg: '#fffbeb' },
  shortlisted: { label: 'Shortlisted', color: '#047857', bg: '#ecfdf5' },
  rejected:    { label: 'Rejected',    color: '#b91c1c', bg: '#fef2f2' },
}
const PAGE_SIZE = 25

function isDuplicate(a) {
  return Boolean(a?.is_duplicate || a?.duplicate || a?.duplicate_of || a?.duplicate_count > 1)
}
function duplicateOriginalId(a) {
  return a?.duplicate_of || a?.original_id || a?.duplicate_original_id || null
}
function resumeExt(a) {
  const raw = a?.resume_ext || a?.resume_filename || a?.resume_path || ''
  const ext = String(raw).trim().toLowerCase().replace(/^\./, '')
  const fromName = ext.includes('.') ? ext.split('.').pop() : ext
  return /^[a-z0-9]{2,5}$/.test(fromName) ? fromName : ''
}
function csvCell(v) {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export default function Applications() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [selected, setSelected] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [filterStatus, setFilterStatus] = useState(() => new URLSearchParams(window.location.search).get('status') || 'all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const table = useTable('applications', { key: 'date', dir: 'desc' })
  const { page, setPage } = table
  const [previewUrl, setPreviewUrl] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState(false)
  const [previewIsPdf, setPreviewIsPdf] = useState(false)
  const [previewNonce, setPreviewNonce] = useState(0)
  const [notesDraft, setNotesDraft] = useState('')
  const [exporting, setExporting] = useState(false)
  const [undo, setUndo] = useState(null)
  const bulk = useBulkSelection()
  const [resumeOpeningId, setResumeOpeningId] = useState(null)
  const [resumeDownloadingId, setResumeDownloadingId] = useState(null)
  const dialogRef = useRef(null)
  const closeBtnRef = useRef(null)
  const openerRef = useRef(null)
  const undoTimer = useRef(null)

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search.trim()); setPage(1) }, 350)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => { setNotesDraft(selected?.notes || '') }, [selected?.id])

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-applications', debouncedSearch],
    queryFn: () => client.get('/api/admin/applications', {
      params: debouncedSearch ? { q: debouncedSearch } : {},
    }).then(r => asArray(r.data)),
    placeholderData: keepPreviousData,
  })
  const applications = data || []
  const hasData = data !== undefined

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-applications'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  function offerUndo(label, run) {
    clearTimeout(undoTimer.current)
    setUndo({ label, run })
    undoTimer.current = setTimeout(() => setUndo(null), 10000)
  }

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => client.patch(`/api/admin/applications/${id}/status`, { status }),
    onSuccess: (res, vars) => {
      const rec = asRecord(res.data, 'application')
      invalidate()
      setSelected(prev => (prev && prev.id === vars.id
        ? { ...prev, ...(rec || {}), status: rec?.status ?? vars.status } : prev))
      if (vars.silent) return
      addToast(`${vars.name || 'Applicant'} marked ${STATUS_META[vars.status]?.label || vars.status}`, 'success')
      if (vars.prevStatus && vars.prevStatus !== vars.status) {
        offerUndo(`Undo: back to ${STATUS_META[vars.prevStatus]?.label || vars.prevStatus}`, () => {
          statusMutation.mutate({ id: vars.id, status: vars.prevStatus, name: vars.name, silent: true })
          addToast(`${vars.name || 'Applicant'} back to ${STATUS_META[vars.prevStatus]?.label || vars.prevStatus}`, 'success')
        })
      }
    },
    onError: (err, vars) => {
      if (!vars.silent) addToast(serverError(err, 'Failed to update status'), 'error')
    },
  })

  const notesMutation = useMutation({
    mutationFn: async ({ id, notes }) => {
      try {
        return await client.patch(`/api/admin/applications/${id}`, { notes })
      } catch (err) {
        if ([404, 405].includes(err?.response?.status)) {
          return client.patch(`/api/admin/applications/${id}/notes`, { notes })
        }
        throw err
      }
    },
    onSuccess: (res, { notes }) => {
      const rec = asRecord(res.data, 'application')
      invalidate()
      setSelected(prev => (prev ? { ...prev, ...(rec || {}), notes: rec?.notes ?? notes } : prev))
      addToast('Notes saved', 'success')
    },
    onError: err => addToast(serverError(err, 'Failed to save notes'), 'error'),
  })

  const deleteMutation = useMutation({
    mutationFn: target => client.delete(`/api/admin/applications/${target.id}`),
    onSuccess: (_res, target) => {
      invalidate()
      addToast(`Application from ${target.applicant_name || 'applicant'} deleted permanently`, 'success')
      setDeleteTarget(null)
      if (selected?.id === target.id) forceClose()
    },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })

  const bulkMutation = useMutation({
    mutationFn: ({ action, status, ids }) => client.post('/api/admin/applications/bulk',
      status ? { ids, action, status } : { ids, action }),
    onSuccess: (res, vars) => {
      const d = res.data || {}
      const requested = Number(d.requested ?? vars.ids.length)
      const done = Number(vars.action === 'delete' ? (d.deleted ?? requested) : (d.updated ?? requested))
      const notFound = Number(d.not_found ?? Math.max(0, requested - done))
      invalidate()
      bulk.clear()
      const verb = vars.action === 'delete'
        ? 'deleted permanently'
        : `marked ${STATUS_META[vars.status]?.label || vars.status}`
      if (notFound > 0 || done < requested) {
        addToast(`${done} of ${requested} applications ${verb}. ${notFound} could not be found, they may already be deleted.`, 'error')
      } else {
        addToast(`${done} application${done === 1 ? '' : 's'} ${verb}`, 'success')
      }
      if (vars.action === 'status' && vars.prevById && done > 0) {
        offerUndo('Undo bulk status change', () => {
          const groups = {}
          for (const [id, prev] of Object.entries(vars.prevById)) {
            if (prev !== vars.status) (groups[prev] ||= []).push(id)
          }
          Object.entries(groups).forEach(([prev, ids]) => {
            bulkMutation.mutate({ action: 'status', status: prev, ids })
          })
        })
      }
    },
    onError: err => addToast(serverError(err, 'Bulk action failed. Nothing was changed.'), 'error'),
  })

  useEffect(() => {
    if (!selected?.has_resume) { setPreviewUrl(null); setPreviewError(false); return undefined }
    let active = true
    let url = null
    setPreviewLoading(true)
    setPreviewError(false)
    setPreviewUrl(null)
    client.get(`/api/admin/applications/${selected.id}/resume?inline=1`, { responseType: 'blob' })
      .then(res => {
        if (!active) return
        url = URL.createObjectURL(res.data)
        setPreviewIsPdf(res.data?.type === 'application/pdf' || resumeExt(selected) === 'pdf')
        setPreviewUrl(url)
      })
      .catch(() => { if (active) { setPreviewUrl(null); setPreviewError(true) } })
      .finally(() => { if (active) setPreviewLoading(false) })
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, previewNonce])

  async function openResume(app) {
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    setResumeOpeningId(app.id)
    try {
      const res = await client.post(`/api/admin/applications/${app.id}/resume-link`)
      const url = res.data?.url
      if (!url) throw new Error('No resume link returned')
      if (tab) tab.location.href = url
      else window.open(url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      if (tab) tab.close()
      addToast(serverError(err, `Could not open the resume of ${app.applicant_name || 'the applicant'}`), 'error')
    } finally { setResumeOpeningId(null) }
  }

  async function downloadResume(app) {
    setResumeDownloadingId(app.id)
    try {
      const res = await client.get(`/api/admin/applications/${app.id}/resume`, { responseType: 'blob' })
      const ext = resumeExt(app)
        || (res.data?.type === 'application/pdf' ? 'pdf' : '')
      const name = (app.applicant_name || 'applicant').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'applicant'
      saveBlob(res.data, `resume-${name}${ext ? `.${ext}` : ''}`)
    } catch (err) {
      addToast(serverError(err, `Failed to download the resume of ${app.applicant_name || 'the applicant'}`), 'error')
    } finally { setResumeDownloadingId(null) }
  }

  // Server search is authoritative; local pass also covers servers that ignore ?q=.
  const q = debouncedSearch.toLowerCase()
  const searched = !q ? applications : applications.filter(a =>
    [a.applicant_name, a.email, a.phone, a.job_title, a.notes, a.cover_note]
      .some(v => v?.toLowerCase().includes(q)))
  const filtered = filterStatus === 'all' ? searched : searched.filter(a => a.status === filterStatus)
  const sorted = table.sortRows(filtered, {
    applicant: a => a.applicant_name, email: a => a.email,
    job: a => a.job_title, date: a => a.applied_at || a.created_at,
    status: a => a.status,
  })
  const { pageRows, pageCount, safePage } = table.paginate(sorted)
  const pageIds = pageRows.map(a => a.id)
  const updating = isFetching && !isLoading

  // Prune selection to rows still matching search/filter (never while loading or on error).
  const filteredKey = filtered.map(a => a.id).join(',')
  useEffect(() => {
    if (!hasData || isFetching || error || bulk.count === 0) return
    const visible = new Set(filteredKey ? filteredKey.split(',') : [])
    bulk.ids.filter(id => !visible.has(String(id))).forEach(id => bulk.toggle(id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredKey, hasData, isFetching, error])

  // Export: the server export endpoint ignores search/status, so build the
  // CSV here from exactly the filtered rows the label promises.
  function exportCsv() {
    setExporting(true)
    try {
      const head = ['id', 'applied_at', 'applicant_name', 'email', 'phone', 'job_title', 'job_id', 'status', 'notes', 'cover_note', 'has_resume']
      const lines = [head.join(',')]
      for (const a of filtered) {
        lines.push([a.id, a.applied_at || a.created_at || '', a.applicant_name, a.email, a.phone || '',
          a.job_title || '', a.job_id || '', a.status, a.notes || '', a.cover_note || '',
          a.has_resume ? 'yes' : 'no'].map(csvCell).join(','))
      }
      const scope = filterStatus === 'all' ? 'all' : filterStatus
      saveBlob(new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }),
        `applications-${scope}${debouncedSearch ? '-search' : ''}.csv`)
      addToast(`Exported ${filtered.length} application${filtered.length === 1 ? '' : 's'}`, 'success')
    } finally { setExporting(false) }
  }

  const notesDirty = selected && notesDraft !== (selected.notes || '')

  function openDetail(app, opener) {
    openerRef.current = opener || document.activeElement
    setSelected(app)
    if ((app.status || 'new') === 'new') {
      statusMutation.mutate({ id: app.id, status: 'reviewed', name: app.applicant_name, silent: true })
    }
  }

  function forceClose() {
    setDiscardOpen(false)
    setSelected(null)
    setPreviewUrl(null)
  }

  function requestClose() {
    if (notesDirty) { setDiscardOpen(true); return }
    forceClose()
  }

  // Dialog: initial focus, focus trap, scroll lock, focus return.
  // Escape is handled locally on the overlay (stopPropagation), so a confirm
  // dialog layered on top closes alone and never closes this detail too.
  useEffect(() => {
    if (!selected) return undefined
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const t = setTimeout(() => (closeBtnRef.current || dialogRef.current)?.focus(), 0)
    return () => {
      clearTimeout(t)
      document.body.style.overflow = prevOverflow
      openerRef.current?.focus?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(selected)])

  function onDialogKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      requestClose()
    } else if (e.key === 'Tab') {
      const items = dialogRef.current
        ? [...dialogRef.current.querySelectorAll('button, input, select, textarea, a[href], iframe, [tabindex]:not([tabindex="-1"])')]
          .filter(el => !el.disabled && el.offsetParent !== null)
        : []
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text)
      addToast(`${label} copied`, 'success')
    } catch {
      addToast(`Could not copy the ${label.toLowerCase()}. Copy it manually: ${text}`, 'error')
    }
  }

  const exportLabel = exporting
    ? 'Exporting…'
    : `Export CSV (${filtered.length} shown${filterStatus !== 'all' ? `, ${STATUS_META[filterStatus].label}` : ''}${debouncedSearch ? ', search' : ''})`

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.heading}>Applications</h1>
        <div className={styles.filterRow} role="group" aria-label="Filter by status">
          {['all', 'new', 'reviewed', 'shortlisted', 'rejected'].map(s => {
            const count = s === 'all' ? searched.length : searched.filter(a => a.status === s).length
            const meta = STATUS_META[s]
            return (
              <button key={s} type="button"
                className={`${styles.filterBtn} ${filterStatus === s ? styles.filterBtnActive : ''}`}
                style={filterStatus === s && meta ? { borderColor: meta.color, color: meta.color } : {}}
                onClick={() => { setFilterStatus(s); setPage(1) }} aria-pressed={filterStatus === s}>
                {s === 'all' ? 'All' : meta.label}
                {!isLoading && hasData && (
                  <span className={styles.filterCount}
                    style={filterStatus === s && meta ? { background: meta.color, color: '#fff' } : {}}>
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div className={styles.toolbarRow}>
        <div className={styles.searchWrap}>
          <input type="search" className={styles.searchInput} placeholder="Search name, email, phone or job…"
            value={search} onChange={e => setSearch(e.target.value)} aria-label="Search applications" />
          {search && (
            <button type="button" className={styles.clearSearch} aria-label="Clear search"
              onClick={() => setSearch('')}><span aria-hidden="true">✕</span></button>
          )}
        </div>
        <span className={styles.searchCount} role="status" aria-live="polite">
          {isLoading ? 'Loading…' : updating ? 'Updating…' : `${filtered.length} application${filtered.length === 1 ? '' : 's'}${debouncedSearch ? ` matching "${debouncedSearch}"` : ''}`}
        </span>
        {pageRows.length > 0 && (
          <button type="button" className={styles.exportBtn}
            onClick={() => bulk.toggleAll(pageIds)}
            aria-pressed={bulk.allSelected(pageIds)}>
            {bulk.allSelected(pageIds) ? 'Clear shown' : `Select shown (${pageRows.length})`}
          </button>
        )}
        <button type="button" className={styles.exportBtn} onClick={exportCsv}
          disabled={exporting || isLoading || filtered.length === 0}>
          {exportLabel}
        </button>
        <TableBar table={table} columns={[
          { key: 'email', label: 'Email', hideable: true },
          { key: 'job', label: 'Applied For', hideable: true },
          { key: 'date', label: 'Date', hideable: true },
          { key: 'resume', label: 'Resume', hideable: true },
          ]} />
      </div>

      <BulkBar
        count={bulk.count}
        noun="application"
        pending={bulkMutation.isPending}
        onClear={bulk.clear}
        onAction={(action, status) => {
          const ids = bulk.ids
          const prevById = Object.fromEntries(
            applications.filter(a => ids.includes(a.id)).map(a => [a.id, a.status || 'new']))
          bulkMutation.mutate({ action, status, ids, prevById })
        }}
        statusPlaceholder="Set status to…"
        statusOptions={[
          { value: '', label: 'Set status to…' },
          ...Object.entries(STATUS_META).map(([value, m]) => ({ value, label: m.label })),
        ]}
        actions={[{
          value: 'delete', label: 'Delete', danger: true,
          confirm: `Permanently delete ${bulk.count} selected application${bulk.count === 1 ? '' : 's'}? This cannot be undone.`,
        }]}
      />

      {undo && (
        <div className={styles.undoBar} role="status">
          <span>Status changed.</span>
          <button type="button" className={styles.undoBtn}
            onClick={() => { const u = undo; setUndo(null); u.run() }}>
            {undo.label}
          </button>
          <button type="button" className={styles.undoDismiss} aria-label="Dismiss undo"
            onClick={() => setUndo(null)}><span aria-hidden="true">✕</span></button>
        </div>
      )}

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>
            {hasData
              ? `Could not refresh applications. Showing the last loaded list. ${serverError(error, '')}`
              : serverError(error, 'Could not load applications.')}
          </span>
          <button type="button" onClick={() => refetch()} disabled={isFetching}>
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {isLoading ? (
        <div className={styles.tableWrap} aria-busy="true" aria-label="Loading applications">
          <span className="visually-hidden" role="status">Loading applications…</span>
          {Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} cols={5} />)}
        </div>
      ) : filtered.length === 0 ? (
        !error && (
          <p className={styles.empty}>
            {debouncedSearch ? `No applications match "${debouncedSearch}".`
              : `No applications${filterStatus !== 'all' ? ` with status "${STATUS_META[filterStatus].label}"` : ''} yet.`}
          </p>
        )
      ) : (
        <>
          <div className={`${styles.tableWrap} ${updating ? styles.dimmed : ''}`} data-density={table.density} aria-busy={updating}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">
                    <input type="checkbox" aria-label="Select all shown applications"
                      checked={bulk.allSelected(pageIds)}
                      ref={el => { if (el) el.indeterminate = bulk.someSelected(pageIds) }}
                      onChange={() => bulk.toggleAll(pageIds)} />
                  </th>
                  <th scope="col" aria-sort={ariaSort(table, 'applicant')}><SortLabel table={table} col="applicant" label="Applicant" /></th>
                  {table.isVisible('email') && <th scope="col" aria-sort={ariaSort(table, 'email')}><SortLabel table={table} col="email" label="Email" /></th>}
                  {table.isVisible('job') && <th scope="col" aria-sort={ariaSort(table, 'job')}><SortLabel table={table} col="job" label="Applied For" /></th>}
                  {table.isVisible('date') && <th scope="col" aria-sort={ariaSort(table, 'date')}><SortLabel table={table} col="date" label="Date" /></th>}
                  <th scope="col" aria-sort={ariaSort(table, 'status')}><SortLabel table={table} col="status" label="Status" /></th>
                  {table.isVisible('resume') && <th scope="col">Resume</th>}
                  <th scope="col"><span className="visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map(a => {
                  const meta = STATUS_META[a.status] || STATUS_META.new
                  return (
                    <tr key={a.id}>
                      <td className={styles.tdCheck}>
                        <input type="checkbox" checked={bulk.isSelected(a.id)}
                          onChange={() => bulk.toggle(a.id)}
                          aria-label={`Select application from ${a.applicant_name || 'applicant'}`} />
                      </td>
                      <td className={styles.tdName}>
                        <button type="button" className={styles.nameBtn}
                          onClick={e => openDetail(a, e.currentTarget)}>
                          {a.applicant_name || '—'}
                        </button>
                        {isDuplicate(a) && (
                          <span className={styles.dupBadge}>
                            Duplicate{a.duplicate_count > 1 ? ` (${a.duplicate_count})` : ''}
                          </span>
                        )}
                      </td>
                      {table.isVisible('email') && <td className={styles.tdMuted} data-label="Email">{a.email}</td>}
                      {table.isVisible('job') && <td data-label="Applied for">{a.job_title || '—'}</td>}
                      {table.isVisible('date') && <td className={styles.tdMuted} data-label="Date">{fmtDate(a.applied_at || a.created_at)}</td>}
                      <td>
                        <span className={styles.statusPill} style={{ color: meta.color, background: meta.bg }}>
                          {meta.label}
                        </span>
                      </td>
                      {table.isVisible('resume') && <td data-label="Resume">
                        {a.has_resume ? (
                          <button type="button" className={styles.viewBtn}
                            disabled={resumeOpeningId === a.id}
                            onClick={() => openResume(a)}
                            aria-label={`Open resume of ${a.applicant_name || 'applicant'}`}>
                            {resumeOpeningId === a.id ? 'Opening…' : 'Open resume'}
                          </button>
                        ) : <span className={styles.tdMuted}>—</span>}
                      </td>}
                      <td className={styles.tdActions}>
                        <button type="button" className={styles.viewBtn}
                          onClick={e => openDetail(a, e.currentTarget)}>View</button>
                        <RowMenu label={`More actions for application from ${a.applicant_name || 'applicant'}`} items={[
                          ...(a.has_resume ? [{ label: resumeDownloadingId === a.id ? 'Downloading…' : 'Download resume', disabled: resumeDownloadingId === a.id, onClick: () => downloadResume(a) }] : []),
                          { label: 'Delete', danger: true, onClick: () => setDeleteTarget(a) },
                        ]} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pagination table={table} total={filtered.length} pageCount={pageCount} safePage={safePage} noun="applications" />
        </>
      )}

      {selected && (
        <div className={styles.overlay} onKeyDown={onDialogKeyDown}
          onClick={e => { if (e.target === e.currentTarget) requestClose() }}>
          <div ref={dialogRef} className={styles.modal} role="dialog" aria-modal="true" tabIndex={-1}
            aria-label={`Application from ${selected.applicant_name || 'applicant'}`}>
            <div className={styles.modalHeader}>
              <div>
                <h2 className={styles.modalName}>
                  {selected.applicant_name}
                  {isDuplicate(selected) && <span className={styles.dupBadge}>Duplicate application</span>}
                </h2>
                <p className={styles.modalMeta}>
                  {selected.email}{selected.phone && ` · ${selected.phone}`}
                </p>
              </div>
              <div className={styles.modalActions}>
                {selected.has_resume && (
                  <>
                    <button type="button" className={styles.downloadBtn}
                      disabled={resumeOpeningId === selected.id}
                      onClick={() => openResume(selected)}>
                      {resumeOpeningId === selected.id ? 'Opening…' : 'Open Resume'}
                    </button>
                    <button type="button" className={styles.downloadBtn}
                      disabled={resumeDownloadingId === selected.id}
                      onClick={() => downloadResume(selected)}>
                      {resumeDownloadingId === selected.id
                        ? 'Downloading…'
                        : <><span aria-hidden="true">↓</span> Download Resume</>}
                    </button>
                  </>
                )}
                <button type="button" ref={closeBtnRef} className={styles.closeBtn}
                  onClick={requestClose} aria-label="Close application details"><span aria-hidden="true">✕</span></button>
              </div>
            </div>

            <div className={styles.modalBody}>
              <div className={styles.detailCol}>
                <div className={styles.detailBlock}>
                  <p className={styles.fieldLabel}>Contact</p>
                  <div className={styles.contactRow}>
                    {selected.phone && <a className={styles.contactBtn} href={`tel:${digits(selected.phone)}`}>Call</a>}
                    {selected.phone && whatsappUrl(selected.phone) && (
                      <a className={styles.contactBtn} target="_blank" rel="noreferrer"
                        href={`${whatsappUrl(selected.phone)}?text=${encodeURIComponent(`Hello ${selected.applicant_name || ''}, regarding your application${selected.job_title ? ` for ${selected.job_title}` : ''} at Sanfreight.`)}`}>
                        WhatsApp
                      </a>
                    )}
                    {selected.email && <a className={styles.contactBtn} href={`mailto:${selected.email}`}>Email</a>}
                    {selected.email && (
                      <button type="button" className={styles.contactBtn}
                        onClick={() => copyText(selected.email, 'Email')}>Copy email</button>
                    )}
                    {selected.phone && (
                      <button type="button" className={styles.contactBtn}
                        onClick={() => copyText(selected.phone, 'Phone')}>Copy phone</button>
                    )}
                  </div>
                </div>

                {isDuplicate(selected) && (
                  <div className={styles.detailBlock}>
                    <p className={styles.fieldLabel}>Duplicate</p>
                    <p className={styles.fieldValue}>
                      {selected.duplicate_count > 1
                        ? `${selected.duplicate_count} applications from this email for this job.`
                        : 'Another application from this email for this job exists.'}
                    </p>
                    {duplicateOriginalId(selected) && applications.some(a => a.id === duplicateOriginalId(selected)) ? (
                      <button type="button" className={styles.contactBtn}
                        onClick={() => {
                          const orig = applications.find(a => a.id === duplicateOriginalId(selected))
                          if (notesDirty) { setDiscardOpen(true); return }
                          setSelected(orig)
                        }}>
                        View original application
                      </button>
                    ) : (
                      <button type="button" className={styles.contactBtn}
                        onClick={() => {
                          if (notesDirty) { setDiscardOpen(true); return }
                          forceClose()
                          setSearch(selected.email || '')
                          setFilterStatus('all')
                        }}>
                        Show all from this email
                      </button>
                    )}
                  </div>
                )}

                <div className={styles.detailBlock}>
                  <label className={styles.fieldLabel} htmlFor="app-status">Status</label>
                  <select id="app-status" className={styles.statusSelect} value={selected.status || 'new'}
                    onChange={e => statusMutation.mutate({
                      id: selected.id, status: e.target.value,
                      prevStatus: selected.status || 'new', name: selected.applicant_name,
                    })}
                    disabled={statusMutation.isPending}
                    style={{ color: STATUS_META[selected.status]?.color, borderColor: STATUS_META[selected.status]?.color }}>
                    {Object.entries(STATUS_META).map(([val, m]) => (
                      <option key={val} value={val}>{m.label}</option>
                    ))}
                  </select>
                </div>

                <div className={styles.detailGrid}>
                  <div className={styles.detailBlock}>
                    <p className={styles.fieldLabel}>Applied For</p>
                    <p className={styles.fieldValue}>{selected.job_title || '—'}</p>
                  </div>
                  <div className={styles.detailBlock}>
                    <p className={styles.fieldLabel}>Date</p>
                    <p className={styles.fieldValue}>{fmtDate(selected.applied_at || selected.created_at)}</p>
                  </div>
                  <div className={styles.detailBlock}>
                    <p className={styles.fieldLabel}>Email</p>
                    <p className={styles.fieldValue}>{selected.email}</p>
                  </div>
                  <div className={styles.detailBlock}>
                    <p className={styles.fieldLabel}>Phone</p>
                    <p className={styles.fieldValue}>{selected.phone || '—'}</p>
                  </div>
                </div>

                {selected.cover_note && (
                  <div className={styles.detailBlock}>
                    <p className={styles.fieldLabel}>Cover Letter</p>
                    <p className={styles.coverText}>{selected.cover_note}</p>
                  </div>
                )}

                <div className={styles.detailBlock}>
                  <label className={styles.fieldLabel} htmlFor="app-notes">Notes (internal)</label>
                  <textarea id="app-notes" className={styles.notesArea} rows={4} value={notesDraft}
                    onChange={e => setNotesDraft(e.target.value)}
                    placeholder="Interview notes, follow-up date…" />
                  <button type="button" className={styles.saveNotesBtn}
                    disabled={notesMutation.isPending || !notesDirty}
                    onClick={() => notesMutation.mutate({ id: selected.id, notes: notesDraft })}>
                    {notesMutation.isPending ? 'Saving…' : 'Save Notes'}
                  </button>
                  {notesDirty && <span className={styles.unsavedHint}>Unsaved changes</span>}
                </div>

                <div className={styles.dangerZone}>
                  <button type="button" className={styles.deleteBtn} onClick={() => setDeleteTarget(selected)}>
                    Delete Application
                  </button>
                </div>
              </div>

              <div className={styles.resumeCol}>
                <p className={styles.fieldLabel} style={{ marginBottom: 8 }}>Resume</p>
                {!selected.has_resume && <div className={styles.noResume}>No resume submitted</div>}
                {selected.has_resume && previewLoading && (
                  <div className={styles.noResume} aria-busy="true">Loading preview…</div>
                )}
                {selected.has_resume && !previewLoading && previewUrl && previewIsPdf && (
                  <iframe src={previewUrl} className={styles.resumeFrame}
                    title={`Resume of ${selected.applicant_name || 'applicant'}`} />
                )}
                {selected.has_resume && !previewLoading && !previewError && !previewIsPdf && (
                  <div className={styles.noResume}>
                    <p>{resumeExt(selected)
                      ? `.${resumeExt(selected)} files can't be previewed in the browser.`
                      : "This resume can't be previewed in the browser."}</p>
                    <button type="button" className={styles.downloadBtn} style={{ marginTop: 12 }}
                      disabled={resumeDownloadingId === selected.id}
                      onClick={() => downloadResume(selected)}>
                      {resumeDownloadingId === selected.id ? 'Downloading…' : '↓ Download to View'}
                    </button>
                  </div>
                )}
                {selected.has_resume && !previewLoading && previewError && (
                  <div className={styles.noResume} role="alert">
                    <p>Could not load the preview.</p>
                    <span className={styles.contactRow} style={{ justifyContent: 'center' }}>
                      <button type="button" className={styles.downloadBtn}
                        onClick={() => setPreviewNonce(n => n + 1)}>Retry preview</button>
                      <button type="button" className={styles.downloadBtn}
                        disabled={resumeDownloadingId === selected.id}
                        onClick={() => downloadResume(selected)}>
                        {resumeDownloadingId === selected.id ? 'Downloading…' : 'Download instead'}
                      </button>
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {discardOpen && (
        <ConfirmModal
          title="Discard unsaved notes?"
          message="Your notes for this application have not been saved. Close without saving?"
          confirmLabel="Discard notes"
          tone="danger"
          pending={notesMutation.isPending}
          onConfirm={() => forceClose()}
          onCancel={() => setDiscardOpen(false)}
        />
      )}

      {deleteTarget && (
        <ConfirmModal
          title="Delete permanently?"
          message={`Permanently delete the application from "${deleteTarget.applicant_name || 'this applicant'}"? This cannot be undone.`}
          confirmLabel={deleteMutation.isPending ? 'Deleting…' : 'Delete permanently'}
          tone="danger"
          pending={deleteMutation.isPending}
          onConfirm={() => { if (!deleteMutation.isPending) deleteMutation.mutate(deleteTarget) }}
          onCancel={() => { if (!deleteMutation.isPending) setDeleteTarget(null) }}
        />
      )}
    </div>
  )
}
