import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
import BulkBar from '../components/BulkBar.jsx'
import RowMenu from '../components/RowMenu.jsx'
import { useTable, SortLabel, TableBar, Pagination, ariaSort } from '../components/TableTools.jsx'
import { SkeletonRow } from '../components/Skeleton.jsx'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, asRecord, digits, fmtDate, fmtDateTime, saveBlob, serverError, whatsappUrl } from '../lib/helpers.js'
import list from './ListPage.module.css'
import styles from './Admin.module.css'

// The server accepts exactly these three; 'closed' was offered before and
// every save to it failed, so it only appears as a filter if old rows use it.
const STATUSES = ['new', 'read', 'replied']
const PAGE_SIZE = 25
const label = s => s[0].toUpperCase() + s.slice(1)

function csvCell(v) {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

const tap = { minHeight: 40 }
const pageBar = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
  gap: 12, flexWrap: 'wrap', marginTop: 14, fontSize: 12.5, color: 'var(--text-muted)',
}

export default function Enquiries() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [filter, setFilter] = useState(() => new URLSearchParams(window.location.search).get('status') || 'all')
  const [search, setSearch] = useState('')
  const table = useTable('enquiries', { key: 'date', dir: 'desc' })
  const { page, setPage } = table
  const [selected, setSelected] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [undo, setUndo] = useState(null)
  const bulk = useBulkSelection()
  const dialogRef = useRef(null)
  const closeBtnRef = useRef(null)
  const openerRef = useRef(null)
  const undoTimer = useRef(null)

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-enquiries'],
    queryFn: () => client.get('/api/admin/enquiries').then(r => asArray(r.data)),
    retry: false,
    placeholderData: keepPreviousData,
  })
  const enquiries = data || []
  const hasData = data !== undefined
  const updating = isFetching && !isLoading

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-enquiries'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  function offerUndo(labelText, run) {
    clearTimeout(undoTimer.current)
    setUndo({ label: labelText, run })
    undoTimer.current = setTimeout(() => setUndo(null), 10000)
  }

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => client.patch(`/api/admin/enquiries/${id}`, { status }),
    onSuccess: (res, vars) => {
      const rec = asRecord(res.data, 'enquiry')
      invalidate()
      setSelected(prev => (prev && prev.id === vars.id
        ? { ...prev, ...(rec || {}), status: rec?.status ?? vars.status } : prev))
      if (vars.silent) return
      addToast(`${vars.name || 'Enquiry'} marked ${label(vars.status)}`, 'success')
      if (vars.prevStatus && vars.prevStatus !== vars.status && STATUSES.includes(vars.prevStatus)) {
        offerUndo(`Undo: back to ${label(vars.prevStatus)}`, () => {
          statusMutation.mutate({ id: vars.id, status: vars.prevStatus, name: vars.name, silent: true })
          addToast(`${vars.name || 'Enquiry'} back to ${label(vars.prevStatus)}`, 'success')
        })
      }
    },
    onError: (err, vars) => {
      if (!vars.silent) addToast(serverError(err, 'Failed to update status'), 'error')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: target => client.delete(`/api/admin/enquiries/${target.id}`),
    onSuccess: (_res, target) => {
      invalidate()
      addToast(`Enquiry from ${target.name || 'this person'} deleted permanently`, 'success')
      setDeleteTarget(null)
      if (selected?.id === target.id) setSelected(null)
    },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })

  const bulkMutation = useMutation({
    mutationFn: ({ action, status, ids }) => client.post('/api/admin/enquiries/bulk',
      status ? { ids, action, status } : { ids, action }),
    onSuccess: (res, vars) => {
      const d = res.data || {}
      const requested = Number(d.requested ?? vars.ids.length)
      const done = Number(vars.action === 'delete' ? (d.deleted ?? requested) : (d.updated ?? requested))
      const notFound = Number(d.not_found ?? Math.max(0, requested - done))
      invalidate()
      bulk.clear()
      const verb = vars.action === 'delete' ? 'deleted permanently' : `marked ${label(vars.status || '')}`
      if (notFound > 0 || done < requested) {
        addToast(`${done} of ${requested} enquiries ${verb}. ${notFound} could not be found, they may already be deleted.`, 'error')
      } else {
        addToast(`${done} enquir${done === 1 ? 'y' : 'ies'} ${verb}`, 'success')
      }
      if (vars.action === 'status' && vars.prevById && done > 0) {
        offerUndo('Undo bulk status change', () => {
          const groups = {}
          for (const [id, prev] of Object.entries(vars.prevById)) {
            if (prev !== vars.status && STATUSES.includes(prev)) (groups[prev] ||= []).push(id)
          }
          Object.entries(groups).forEach(([prev, ids]) => {
            bulkMutation.mutate({ action: 'status', status: prev, ids })
          })
        })
      }
    },
    onError: err => addToast(serverError(err, 'Bulk action failed. Nothing was changed.'), 'error'),
  })

  const q = search.trim().toLowerCase()
  const filtered = enquiries.filter(e =>
    (filter === 'all' || (e.status || 'new') === filter) &&
    (!q || [e.name, e.email, e.phone, e.company, e.subject, e.message]
      .some(v => v?.toLowerCase().includes(q))))
  const sorted = table.sortRows(filtered, {
    name: e => e.name, subject: e => e.subject, company: e => e.company,
    status: e => e.status || 'new', date: e => e.created_at,
  })
  const { pageRows, pageCount, safePage } = table.paginate(sorted)
  const pageIds = pageRows.map(e => e.id)

  // Prune selection to rows still matching search/filter (never while loading or on error).
  const filteredKey = filtered.map(e => e.id).join(',')
  useEffect(() => {
    if (!hasData || isFetching || error || bulk.count === 0) return
    const visible = new Set(filteredKey ? filteredKey.split(',') : [])
    bulk.ids.filter(id => !visible.has(String(id))).forEach(id => bulk.toggle(id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredKey, hasData, isFetching, error])

  function openDetail(enquiry, opener) {
    openerRef.current = opener || document.activeElement
    setSelected(enquiry)
    if ((enquiry.status || 'new') === 'new') {
      statusMutation.mutate({ id: enquiry.id, status: 'read', name: enquiry.name, silent: true })
    }
  }

  function markReplied() {
    if (!selected || selected.status === 'replied') return
    statusMutation.mutate({
      id: selected.id, status: 'replied', name: selected.name,
      prevStatus: selected.status || 'new',
    })
  }

  // Dialog: initial focus, focus trap, scroll lock, focus return. Escape is
  // handled locally on the overlay (stopPropagation), so a confirm dialog
  // layered on top closes alone and never closes this detail too.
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
      setSelected(null)
    } else if (e.key === 'Tab') {
      const items = dialogRef.current
        ? [...dialogRef.current.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')]
          .filter(el => !el.disabled && el.offsetParent !== null)
        : []
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
  }

  async function copyText(text, labelText) {
    try {
      await navigator.clipboard.writeText(text)
      addToast(`${labelText} copied`, 'success')
    } catch {
      addToast(`Could not copy the ${labelText.toLowerCase()}. Copy it manually: ${text}`, 'error')
    }
  }

  // Client-side CSV of exactly the filtered rows (no server export endpoint).
  function exportCsv() {
    const head = ['id', 'created_at', 'name', 'email', 'phone', 'company', 'subject', 'message', 'status']
    const lines = [head.join(',')]
    for (const e of filtered) {
      lines.push([e.id, e.created_at || '', e.name || '', e.email || '', e.phone || '',
        e.company || '', e.subject || '', e.message || '', e.status || 'new'].map(csvCell).join(','))
    }
    saveBlob(new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }),
      `enquiries-${filter}${q ? '-search' : ''}.csv`)
    addToast(`Exported ${filtered.length} enquir${filtered.length === 1 ? 'y' : 'ies'}`, 'success')
  }

  const countFor = s => s === 'all' ? enquiries.length : enquiries.filter(e => (e.status || 'new') === s).length
  const filterOptions = ['all', ...STATUSES, ...(countFor('closed') > 0 ? ['closed'] : [])]

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Enquiries</h1>
        <button type="button" className={styles.secondaryBtn} onClick={exportCsv}
          disabled={isLoading || filtered.length === 0}>
          Export CSV ({filtered.length} shown{filter !== 'all' ? `, ${label(filter)}` : ''}{q ? ', search' : ''})
        </button>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.filterRow} role="group" aria-label="Filter by status">
          {filterOptions.map(s => (
            <button key={s} type="button"
              className={`${styles.filterBtn} ${filter === s ? styles.filterBtnActive : ''}`}
              style={tap}
              onClick={() => { setFilter(s); setPage(1) }} aria-pressed={filter === s}>
              {s === 'all' ? 'All' : label(s)}{!isLoading && hasData ? ` (${countFor(s)})` : ''}
            </button>
          ))}
        </div>
        <span style={{ position: 'relative', display: 'flex', flex: '1 1 200px', minWidth: 180 }}>
          <input type="search" className={styles.search} placeholder="Search name, email, company…"
            style={{ flex: 1, maxWidth: 'none', paddingRight: search ? 42 : undefined }}
            value={search} aria-label="Search enquiries"
            onChange={e => { setSearch(e.target.value); setPage(1) }} />
          {search && (
            <button type="button" aria-label="Clear search" onClick={() => { setSearch(''); setPage(1) }}
              style={{
                position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)',
                width: 38, height: 38, border: 'none', background: 'none',
                color: 'var(--text-muted)', cursor: 'pointer', borderRadius: 6,
              }}>
              <span aria-hidden="true">✕</span>
            </button>
          )}
        </span>
        <span className={styles.hint} role="status" aria-live="polite">
          {isLoading ? 'Loading…' : updating ? 'Updating…' : `${filtered.length} enquir${filtered.length === 1 ? 'y' : 'ies'}${q ? ` matching "${search.trim()}"` : ''}`}
        </span>
        {pageRows.length > 0 && (
          <button type="button" className={styles.secondaryBtn} style={tap}
            onClick={() => bulk.toggleAll(pageIds)} aria-pressed={bulk.allSelected(pageIds)}>
            {bulk.allSelected(pageIds) ? 'Clear shown' : `Select shown (${pageRows.length})`}
          </button>
        )}
        <TableBar table={table} columns={[
          { key: 'subject', label: 'Subject', hideable: true },
          { key: 'company', label: 'Company', hideable: true },
          { key: 'date', label: 'Date', hideable: true },
          ]} />
      </div>

      <BulkBar
        count={bulk.count}
        noun="enquiry"
        pending={bulkMutation.isPending}
        onClear={bulk.clear}
        onAction={(action, status) => {
          const ids = bulk.ids
          const prevById = Object.fromEntries(
            enquiries.filter(e => ids.includes(e.id)).map(e => [e.id, e.status || 'new']))
          bulkMutation.mutate({ action, status, ids, prevById })
        }}
        statusPlaceholder="Set status to…"
        statusOptions={[
          { value: '', label: 'Set status to…' },
          ...STATUSES.map(s => ({ value: s, label: label(s) })),
        ]}
        actions={[{
          value: 'delete', label: 'Delete', danger: true,
          confirm: `Permanently delete ${bulk.count} selected enquir${bulk.count === 1 ? 'y' : 'ies'}? This cannot be undone.`,
        }]}
      />

      {undo && (
        <div role="status" style={{
          display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
          marginBottom: 14, padding: '10px 14px', fontSize: 13,
          background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
        }}>
          <span>Status changed.</span>
          <button type="button" className={styles.secondaryBtn} style={tap}
            onClick={() => { const u = undo; setUndo(null); u.run() }}>
            {undo.label}
          </button>
          <button type="button" aria-label="Dismiss undo" onClick={() => setUndo(null)}
            style={{ marginLeft: 'auto', width: 38, height: 38, border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      )}

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>
            {hasData
              ? `Could not refresh enquiries. Showing the last loaded list. ${serverError(error, '')}`
              : serverError(error, 'Could not load enquiries.')}
          </span>
          <button type="button" onClick={() => refetch()} disabled={isFetching} style={tap}>
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {isLoading ? (
        <div aria-busy="true" aria-label="Loading enquiries">
          <span className="visually-hidden" role="status">Loading enquiries…</span>
          {Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} cols={5} />)}
        </div>
      ) : (
        <>
          <div className={list.table} data-density={table.density} role="table" aria-label="Enquiries" aria-busy={updating}
            style={updating ? { opacity: 0.55, transition: 'opacity .15s' } : undefined}>
            <div className={`${list.row} ${list.thead}`} role="row">
              <span className={list.checkCell}>
                <input type="checkbox" aria-label="Select all shown enquiries"
                  style={{ width: 20, height: 20, cursor: 'pointer' }}
                  checked={bulk.allSelected(pageIds)}
                  ref={el => { if (el) el.indeterminate = bulk.someSelected(pageIds) }}
                  onChange={() => bulk.toggleAll(pageIds)} />
              </span>
              <span className={list.title} role="columnheader" aria-sort={ariaSort(table, 'name')}><SortLabel table={table} col="name" label="Name" /></span>
              {table.isVisible('subject') && <span role="columnheader" aria-sort={ariaSort(table, 'subject')}><SortLabel table={table} col="subject" label="Subject" /></span>}
              {table.isVisible('company') && <span role="columnheader" aria-sort={ariaSort(table, 'company')}><SortLabel table={table} col="company" label="Company" /></span>}
              <span role="columnheader" aria-sort={ariaSort(table, 'status')}><SortLabel table={table} col="status" label="Status" /></span>
              {table.isVisible('date') && <span role="columnheader" aria-sort={ariaSort(table, 'date')}><SortLabel table={table} col="date" label="Date" /></span>}
              <span className={list.actions} role="columnheader">Actions</span>
            </div>
            {pageRows.map(e => (
              <div key={e.id} className={list.row}>
                <span className={list.checkCell}>
                  <input type="checkbox" checked={bulk.isSelected(e.id)}
                    style={{ width: 20, height: 20, cursor: 'pointer' }}
                    onChange={() => bulk.toggle(e.id)}
                    aria-label={`Select enquiry from ${e.name || 'unknown'}`} />
                </span>
                <span className={list.title}>
                  <button type="button" onClick={ev => openDetail(e, ev.currentTarget)}
                    style={{
                      background: 'none', border: 'none', padding: '4px 0', font: 'inherit',
                      fontWeight: 600, color: 'var(--primary)', cursor: 'pointer',
                      textAlign: 'left', minHeight: 32,
                    }}>
                    {e.name || '—'}
                  </button>
                </span>
                {table.isVisible('subject') && <span className={list.muted} data-label="Subject">{e.subject || '—'}</span>}
                {table.isVisible('company') && <span className={list.muted} data-label="Company">{e.company || '—'}</span>}
                <span data-label="Status"><StatusBadge value={e.status || 'new'} /></span>
                {table.isVisible('date') && <span className={list.muted} data-label="Date">{fmtDate(e.created_at)}</span>}
                <span className={list.actions}>
                  <button type="button" className={list.edit} style={tap}
                    onClick={ev => openDetail(e, ev.currentTarget)}>View</button>
                  <RowMenu label={`More actions for enquiry from ${e.name || 'unknown'}`} items={[
                    { label: 'Delete', danger: true, onClick: () => setDeleteTarget(e) },
                  ]} />
                </span>
              </div>
            ))}
            {filtered.length === 0 && !error && (
              <p className={list.empty}>
                {q ? `No enquiries match "${search.trim()}".`
                  : filter !== 'all' ? `No ${label(filter).toLowerCase()} enquiries.`
                    : 'No enquiries yet. Website contact and quote enquiries appear here.'}
              </p>
            )}
          </div>
          <Pagination table={table} total={filtered.length} pageCount={pageCount} safePage={safePage} noun="enquiries" />
        </>
      )}

      {selected && (
        <div className={styles.overlay} onKeyDown={onDialogKeyDown}
          onClick={e => { if (e.target === e.currentTarget) setSelected(null) }}>
          <div ref={dialogRef} className={styles.modal} role="dialog" aria-modal="true" tabIndex={-1}
            aria-label={`Enquiry from ${selected.name || 'unknown'}`}>
            <div className={styles.modalHead}>
              <div>
                <h2 className={styles.modalTitle}>{selected.name || 'Enquiry'}</h2>
                <p className={styles.modalSub}>
                  {[selected.email, selected.phone, fmtDateTime(selected.created_at)].filter(Boolean).join(' · ')}
                </p>
              </div>
              <button type="button" ref={closeBtnRef} className={styles.closeBtn}
                onClick={() => setSelected(null)} aria-label="Close enquiry details"><span aria-hidden="true">✕</span></button>
            </div>

            <div className={styles.contactRow}>
              {selected.phone && <a className={styles.contactBtn} href={`tel:${digits(selected.phone)}`}>Call</a>}
              {selected.phone && whatsappUrl(selected.phone) && (
                <a className={styles.contactBtn} target="_blank" rel="noreferrer" onClick={markReplied}
                  href={`${whatsappUrl(selected.phone)}?text=${encodeURIComponent(`Hello ${selected.name || ''}, regarding your enquiry${selected.subject ? ` about ${selected.subject}` : ''} to Sanfreight.`)}`}>
                  WhatsApp
                </a>
              )}
              {selected.email && (
                <a className={styles.contactBtn} onClick={markReplied}
                  href={`mailto:${selected.email}?subject=${encodeURIComponent(`Re: ${selected.subject || 'Your enquiry to Sanfreight'}`)}`}>
                  Reply by Email
                </a>
              )}
              {selected.email && (
                <button type="button" className={styles.contactBtn} style={tap}
                  onClick={() => copyText(selected.email, 'Email')}>Copy email</button>
              )}
              {selected.phone && (
                <button type="button" className={styles.contactBtn} style={tap}
                  onClick={() => copyText(selected.phone, 'Phone')}>Copy phone</button>
              )}
            </div>

            <div className={styles.detailGrid}>
              <div>
                <p className={styles.detailLabel}>Company</p>
                <p className={styles.detailValue}>{selected.company || '—'}</p>
              </div>
              <div>
                <p className={styles.detailLabel}>Subject</p>
                <p className={styles.detailValue}>{selected.subject || '—'}</p>
              </div>
              <div>
                <p className={styles.detailLabel}>Email</p>
                <p className={styles.detailValue}>{selected.email || '—'}</p>
              </div>
              <div>
                <p className={styles.detailLabel}>Phone</p>
                <p className={styles.detailValue}>{selected.phone || '—'}</p>
              </div>
            </div>

            <div>
              <p className={styles.detailLabel}>Message</p>
              <div className={styles.messageBox}>{selected.message || '—'}</div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="enquiry-status">Status</label>
              <select id="enquiry-status" className={styles.input}
                value={STATUSES.includes(selected.status) ? selected.status : 'read'}
                disabled={statusMutation.isPending}
                onChange={e => statusMutation.mutate({
                  id: selected.id, status: e.target.value,
                  prevStatus: selected.status || 'new', name: selected.name,
                })}>
                {STATUSES.map(s => <option key={s} value={s}>{label(s)}</option>)}
              </select>
            </div>

            <div className={styles.btnRow}>
              <button type="button" className={styles.cancel} onClick={() => setSelected(null)}>Close</button>
              <button type="button" className={styles.secondaryBtn}
                style={{ color: 'var(--accent)', borderColor: 'var(--accent)', minHeight: 44 }}
                onClick={() => setDeleteTarget(selected)}>
                Delete Enquiry
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmModal
          title="Delete permanently?"
          message={`Permanently delete the enquiry from "${deleteTarget.name || 'this person'}"? This cannot be undone.`}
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
