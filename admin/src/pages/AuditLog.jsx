import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import client from '../api/client.js'
import { asArray, fmtDateTime, serverError } from '../lib/helpers.js'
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
  const [search, setSearch] = useState('')
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-audit-log'],
    queryFn: () => client.get('/api/admin/audit-log').then(r => asArray(r.data)),
    retry: false,
  })
  const entries = data || []
  const q = search.toLowerCase()
  const filtered = entries.filter(e =>
    !q || [entryText(e), entryActor(e), entryTarget(e)].some(v => String(v).toLowerCase().includes(q)))

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Audit Log</h1>
      </div>

      <div className={styles.toolbar}>
        <input className={styles.search} placeholder="Search activity…" value={search}
          onChange={e => setSearch(e.target.value)} aria-label="Search audit log" />
        <span className={styles.hint}>{filtered.length} entr{filtered.length === 1 ? 'y' : 'ies'}</span>
      </div>

      {error && (
        <div className={styles.errorBox}>
          <span>{serverError(error, 'Could not load the audit log.')}</span>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? <p className={styles.empty}>Loading…</p> : (
        <div className={list.table}>
          <div className={`${list.row} ${list.thead}`}>
            <span className={list.title}>Action</span><span>By</span><span>Item</span><span>When</span>
          </div>
          {filtered.map((e, i) => (
            <div key={e.id ?? i} className={list.row}>
              <span className={list.title}>{entryText(e)}</span>
              <span className={list.muted} data-label="By">{entryActor(e)}</span>
              <span className={list.muted} data-label="Item">{entryTarget(e)}</span>
              <span className={list.muted} data-label="When">{fmtDateTime(entryWhen(e))}</span>
            </div>
          ))}
          {filtered.length === 0 && !error && (
            <p className={list.empty}>{search ? 'No entries match.' : 'No activity recorded yet.'}</p>
          )}
        </div>
      )}
    </div>
  )
}
