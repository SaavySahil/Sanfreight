import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import client from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, blobError, fmtDateTime, saveBlob, serverError } from '../lib/helpers.js'
import list from './ListPage.module.css'
import styles from './Admin.module.css'

function entryText(e) {
  return e.action || e.message || e.description || e.event || e.summary || '—'
}
function entryActor(e) {
  return e.user_name || e.actor || e.user_email || e.email || e.created_by || e.user || '—'
}
function entryTarget(e) {
  const type = e.entity_type || e.resource || e.target_type || e.entity || ''
  const label = e.entity_title || e.target || e.entity_id || e.resource_id || ''
  return [type, label].filter(Boolean).join(' · ') || '—'
}
function entryWhen(e) {
  return e.created_at || e.timestamp || e.at || e.time
}

export default function AuditLog() {
  const addToast = useToast()
  const [filters, setFilters] = useState({ q: '', action: '', user: '', from: '', to: '' })
  const [applied, setApplied] = useState(filters)
  const [exporting, setExporting] = useState(false)

  const params = useMemo(() => {
    const p = {}
    for (const [k, v] of Object.entries(applied)) if (String(v).trim()) p[k] = String(v).trim()
    return p
  }, [applied])

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-audit-log', params],
    queryFn: () => client.get('/api/admin/audit-log', { params }).then(r => asArray(r.data)),
    retry: false,
  })
  const entries = data || []

  // Local pass as well, so filtering still works if the server ignores params.
  const filtered = entries.filter(e => {
    const q = applied.q.toLowerCase()
    if (q && ![entryText(e), entryActor(e), entryTarget(e)]
      .some(v => String(v).toLowerCase().includes(q))) return false
    if (applied.action && !entryText(e).toLowerCase().includes(applied.action.toLowerCase())) return false
    if (applied.user && !entryActor(e).toLowerCase().includes(applied.user.toLowerCase())) return false
    const when = entryWhen(e) ? new Date(entryWhen(e)) : null
    if (applied.from && when && when < new Date(`${applied.from}T00:00:00`)) return false
    if (applied.to && when && when > new Date(`${applied.to}T23:59:59`)) return false
    return true
  })

  const set = (k, v) => setFilters(prev => ({ ...prev, [k]: v }))
  const hasFilters = Object.values(applied).some(v => String(v).trim())

  async function exportCsv() {
    setExporting(true)
    try {
      const res = await client.get('/api/admin/audit-log/export.csv', {
        params,
        responseType: 'blob',
      })
      saveBlob(res.data, 'audit-log.csv')
    } catch (err) {
      addToast(await blobError(err, 'Could not export the audit log.'), 'error')
    } finally { setExporting(false) }
  }

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Audit Log</h1>
        <button type="button" className={styles.secondaryBtn} onClick={exportCsv} disabled={exporting}>
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>

      <form
        className={styles.toolbar}
        aria-label="Filter audit log"
        onSubmit={e => { e.preventDefault(); setApplied(filters) }}
      >
        <label className="visually-hidden" htmlFor="audit-q">Search</label>
        <input id="audit-q" className={styles.search} placeholder="Search activity…"
          value={filters.q} onChange={e => set('q', e.target.value)} />
        <label className="visually-hidden" htmlFor="audit-action">Action</label>
        <input id="audit-action" className={styles.search} placeholder="Action (e.g. update)"
          value={filters.action} onChange={e => set('action', e.target.value)}
          style={{ maxWidth: 200 }} />
        <label className="visually-hidden" htmlFor="audit-user">User</label>
        <input id="audit-user" className={styles.search} placeholder="User name or email"
          value={filters.user} onChange={e => set('user', e.target.value)}
          style={{ maxWidth: 220 }} />
        <label className={styles.hint} htmlFor="audit-from">From</label>
        <input id="audit-from" type="date" className={styles.search}
          value={filters.from} onChange={e => set('from', e.target.value)}
          style={{ maxWidth: 170, flex: '0 1 auto' }} />
        <label className={styles.hint} htmlFor="audit-to">To</label>
        <input id="audit-to" type="date" className={styles.search}
          value={filters.to} onChange={e => set('to', e.target.value)}
          style={{ maxWidth: 170, flex: '0 1 auto' }} />
        <button type="submit" className={styles.secondaryBtn}>Apply filters</button>
        {hasFilters && (
          <button type="button" className={styles.secondaryBtn}
            onClick={() => {
              const empty = { q: '', action: '', user: '', from: '', to: '' }
              setFilters(empty)
              setApplied(empty)
            }}>
            Clear
          </button>
        )}
        <span className={styles.hint} role="status">
          {filtered.length} entr{filtered.length === 1 ? 'y' : 'ies'}
        </span>
      </form>

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{serverError(error, 'Could not load the audit log.')}</span>
          <button type="button" onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? <p className={styles.empty} role="status">Loading…</p> : (
        <div className={list.table} role="table" aria-label="Audit log entries">
          <div className={`${list.row} ${list.thead}`} role="row">
            <span className={list.title} role="columnheader">Action</span>
            <span role="columnheader">By</span>
            <span role="columnheader">Item</span>
            <span role="columnheader">When</span>
          </div>
          {filtered.map((e, i) => (
            <div key={e.id ?? i} className={list.row} role="row">
              <span className={list.title} role="cell">{entryText(e)}</span>
              <span className={list.muted} data-label="By" role="cell">{entryActor(e)}</span>
              <span className={list.muted} data-label="Item" role="cell">{entryTarget(e)}</span>
              <span className={list.muted} data-label="When" role="cell">{fmtDateTime(entryWhen(e))}</span>
            </div>
          ))}
          {filtered.length === 0 && !error && (
            <p className={list.empty}>
              {hasFilters ? 'No entries match these filters.' : 'No activity recorded yet.'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
