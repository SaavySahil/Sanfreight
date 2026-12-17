import { useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import client from '../api/client.js'
import { SkeletonRow } from '../components/Skeleton.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, blobError, fmtDateTime, saveBlob, serverError } from '../lib/helpers.js'
import list from './ListPage.module.css'
import styles from './Admin.module.css'

const PAGE_SIZE = 25
const FETCH_LIMIT = 500

function entryText(e) {
  return e.action || e.message || e.description || e.event || e.summary || '—'
}
function entryActor(e) {
  return e.user_name || e.actor || e.user_email || e.email || e.created_by || e.user || '—'
}
function entryTarget(e) {
  const type = e.entity_type || e.resource || e.target_type || e.entity || ''
  const label = e.entity_title || e.target || e.entity_id || e.resource_id || ''
  const detail = e.detail && e.detail !== label ? e.detail : ''
  return [type, label, detail].filter(Boolean).join(' · ') || '—'
}
function entryWhen(e) {
  return e.created_at || e.timestamp || e.at || e.time
}

const tap = { minHeight: 42 }
const pageBar = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
  gap: 12, flexWrap: 'wrap', marginTop: 14, fontSize: 12.5, color: 'var(--text-muted)',
}

export default function AuditLog() {
  const addToast = useToast()
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [action, setAction] = useState('')
  const [user, setUser] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [exporting, setExporting] = useState(false)

  // Instant search: filters apply as you type, search text debounced.
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedQ(q.trim()); setPage(1) }, 300)
    return () => clearTimeout(t)
  }, [q])

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-audit-log', FETCH_LIMIT],
    queryFn: () => client.get('/api/admin/audit-log', { params: { limit: FETCH_LIMIT } })
      .then(r => asArray(r.data)),
    retry: false,
    placeholderData: keepPreviousData,
  })
  const entries = data || []
  const hasData = data !== undefined
  const updating = isFetching && !isLoading

  const actionOptions = useMemo(
    () => [...new Set(entries.map(entryText).filter(v => v && v !== '—'))].sort(),
    [entries],
  )
  const userOptions = useMemo(
    () => [...new Set(entries.map(entryActor).filter(v => v && v !== '—'))].sort(),
    [entries],
  )

  const dateError = from && to && from > to
    ? 'The "From" date is after the "To" date. Fix the dates to see entries.'
    : ''

  const filtered = entries.filter(e => {
    const needle = debouncedQ.toLowerCase()
    if (needle && ![entryText(e), entryActor(e), entryTarget(e)]
      .some(v => String(v).toLowerCase().includes(needle))) return false
    if (action && entryText(e) !== action) return false
    if (user && entryActor(e) !== user) return false
    if (!dateError) {
      const when = entryWhen(e) ? new Date(entryWhen(e)) : null
      if (from && when && when < new Date(`${from}T00:00:00`)) return false
      if (to && when && when > new Date(`${to}T23:59:59`)) return false
    }
    return true
  })
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const hasFilters = Boolean(debouncedQ || action || user || from || to)
  const clearFilters = () => {
    setQ(''); setDebouncedQ(''); setAction(''); setUser('')
    setFrom(''); setTo(''); setPage(1)
  }
  const resetPage = fn => e => { fn(e.target.value); setPage(1) }

  async function exportCsv() {
    setExporting(true)
    try {
      // Server export accepts the same filters, so the file matches the screen.
      const params = {}
      if (debouncedQ) params.q = debouncedQ
      if (action) params.action = action
      if (user) params.user = user
      if (from && !dateError) params.from = from
      if (to && !dateError) params.to = to
      const res = await client.get('/api/admin/audit-log/export.csv', {
        params,
        responseType: 'blob',
      })
      saveBlob(res.data, hasFilters ? 'audit-log-filtered.csv' : 'audit-log.csv')
      addToast(hasFilters ? 'Exported the filtered audit log' : 'Exported the full audit log', 'success')
    } catch (err) {
      addToast(await blobError(err, 'Could not export the audit log.'), 'error')
    } finally { setExporting(false) }
  }

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Audit Log</h1>
        <button type="button" className={styles.secondaryBtn} onClick={exportCsv}
          disabled={exporting || isLoading || Boolean(dateError)}>
          {exporting ? 'Exporting…' : `Export CSV (${hasFilters ? 'filtered' : 'all entries'})`}
        </button>
      </div>

      <div className={styles.toolbar} role="search" aria-label="Filter audit log">
        <span style={{ position: 'relative', display: 'flex', flex: 1, minWidth: 180, maxWidth: 340 }}>
          <label className="visually-hidden" htmlFor="audit-q">Search activity</label>
          <input id="audit-q" type="search" className={styles.search} placeholder="Search activity…"
            style={{ flex: 1, maxWidth: 'none', paddingRight: q ? 42 : undefined }}
            value={q} onChange={e => setQ(e.target.value)} />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ('')}
              style={{
                position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)',
                width: 38, height: 38, border: 'none', background: 'none',
                color: 'var(--text-muted)', cursor: 'pointer', borderRadius: 6,
              }}>
              <span aria-hidden="true">✕</span>
            </button>
          )}
        </span>
        <label className="visually-hidden" htmlFor="audit-action">Action</label>
        <select id="audit-action" className={styles.search} value={action}
          onChange={resetPage(setAction)} style={{ maxWidth: 220, flex: '0 1 auto', ...tap }}
          disabled={isLoading}>
          <option value="">All actions</option>
          {actionOptions.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <label className="visually-hidden" htmlFor="audit-user">User</label>
        <select id="audit-user" className={styles.search} value={user}
          onChange={resetPage(setUser)} style={{ maxWidth: 240, flex: '0 1 auto', ...tap }}
          disabled={isLoading}>
          <option value="">All users</option>
          {userOptions.map(u => <option key={u} value={u}>{u}</option>)}
        </select>
        <label className={styles.hint} htmlFor="audit-from">From</label>
        <input id="audit-from" type="date" className={styles.search}
          value={from} onChange={resetPage(setFrom)} max={to || undefined}
          aria-invalid={Boolean(dateError)}
          aria-describedby={dateError ? 'audit-date-error' : undefined}
          style={{ maxWidth: 170, flex: '0 1 auto', ...tap }} />
        <label className={styles.hint} htmlFor="audit-to">To</label>
        <input id="audit-to" type="date" className={styles.search}
          value={to} onChange={resetPage(setTo)} min={from || undefined}
          aria-invalid={Boolean(dateError)}
          aria-describedby={dateError ? 'audit-date-error' : undefined}
          style={{ maxWidth: 170, flex: '0 1 auto', ...tap }} />
        {hasFilters && (
          <button type="button" className={styles.secondaryBtn} style={tap} onClick={clearFilters}>
            Clear filters
          </button>
        )}
        {!isLoading && hasData && (
          <span className={styles.hint} role="status" aria-live="polite">
            {updating ? 'Updating…' : `${filtered.length} entr${filtered.length === 1 ? 'y' : 'ies'}${entries.length >= FETCH_LIMIT ? ` (latest ${FETCH_LIMIT} loaded)` : ''}`}
          </span>
        )}
      </div>

      {dateError && (
        <p id="audit-date-error" role="alert"
          style={{ color: 'var(--accent)', fontSize: 13, marginBottom: 14 }}>
          {dateError}
        </p>
      )}

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>
            {hasData
              ? `Could not refresh the audit log. Showing the last loaded entries. ${serverError(error, '')}`
              : serverError(error, 'Could not load the audit log.')}
          </span>
          <button type="button" onClick={() => refetch()} disabled={isFetching} style={tap}>
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {isLoading ? (
        <div aria-busy="true" aria-label="Loading audit log">
          <span className="visually-hidden" role="status">Loading audit log…</span>
          {Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} cols={4} />)}
        </div>
      ) : (
        <>
          <div className={list.table} role="table" aria-label="Audit log entries" aria-busy={updating}
            style={updating ? { opacity: 0.55, transition: 'opacity .15s' } : undefined}>
            <div className={`${list.row} ${list.thead}`} role="row">
              <span className={list.title} role="columnheader">Action</span>
              <span role="columnheader">By</span>
              <span role="columnheader">Item</span>
              <span role="columnheader">When</span>
            </div>
            {pageRows.map((e, i) => (
              <div key={e.id ?? i} className={list.row} role="row">
                <span className={list.title} role="cell">{entryText(e)}</span>
                <span className={list.muted} data-label="By" role="cell">{entryActor(e)}</span>
                <span className={list.muted} data-label="Item" role="cell">{entryTarget(e)}</span>
                <span className={list.muted} data-label="When" role="cell">{fmtDateTime(entryWhen(e))}</span>
              </div>
            ))}
            {filtered.length === 0 && !error && (
              <p className={list.empty}>
                {dateError ? 'Fix the dates above to see entries.'
                  : hasFilters ? 'No entries match these filters.'
                    : 'No activity recorded yet.'}
              </p>
            )}
          </div>
          {filtered.length > 0 && (
            <div style={pageBar}>
              <span role="status">
                Showing {(safePage - 1) * PAGE_SIZE + 1} to {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                <button type="button" className={styles.secondaryBtn} style={tap}
                  disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>Previous</button>
                <span aria-live="polite">Page {safePage} of {pageCount}</span>
                <button type="button" className={styles.secondaryBtn} style={tap}
                  disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)}>Next</button>
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}
