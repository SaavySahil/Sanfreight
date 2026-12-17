import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
import BulkBar from '../components/BulkBar.jsx'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, asRecord, digits, fmtDate, fmtDateTime, serverError, whatsappUrl } from '../lib/helpers.js'
import list from './ListPage.module.css'
import styles from './Admin.module.css'

const STATUSES = ['new', 'read', 'replied', 'closed']

export default function Enquiries() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const bulk = useBulkSelection()

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-enquiries'],
    queryFn: () => client.get('/api/admin/enquiries').then(r => asArray(r.data)),
    retry: false,
  })
  const enquiries = data || []

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-enquiries'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => client.patch(`/api/admin/enquiries/${id}`, { status }),
    onSuccess: (res, { status }) => {
      const rec = asRecord(res.data, 'enquiry')
      invalidate()
      setSelected(prev => (prev ? { ...prev, ...(rec || {}), status: rec?.status ?? status } : prev))
      addToast('Status updated', 'success')
    },
    onError: err => addToast(serverError(err, 'Failed to update status'), 'error'),
  })

  const deleteMutation = useMutation({
    mutationFn: id => client.delete(`/api/admin/enquiries/${id}`),
    onSuccess: () => { invalidate(); addToast('Enquiry deleted', 'success'); setSelected(null) },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })

  const bulkMutation = useMutation({
    mutationFn: ({ action, status }) => client.post('/api/admin/enquiries/bulk',
      status ? { ids: bulk.ids, action, status } : { ids: bulk.ids, action }),
    onSuccess: () => { invalidate(); bulk.clear(); addToast('Bulk action done', 'success') },
    onError: err => addToast(serverError(err, 'Bulk action failed'), 'error'),
  })

  const q = search.toLowerCase()
  const filtered = enquiries.filter(e =>
    (filter === 'all' || (e.status || 'new') === filter) &&
    (!q || [e.name, e.email, e.phone, e.company, e.subject, e.message]
      .some(v => v?.toLowerCase().includes(q))))

  useEffect(() => {
    if (!selected) return undefined
    function onKey(e) { if (e.key === 'Escape') setSelected(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selected])

  const countFor = s => s === 'all' ? enquiries.length : enquiries.filter(e => (e.status || 'new') === s).length

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Enquiries</h1>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.filterRow}>
          {['all', ...STATUSES].map(s => (
            <button key={s}
              className={`${styles.filterBtn} ${filter === s ? styles.filterBtnActive : ''}`}
              onClick={() => { setFilter(s); bulk.clear() }} aria-pressed={filter === s}>
              {s === 'all' ? 'All' : s[0].toUpperCase() + s.slice(1)} ({countFor(s)})
            </button>
          ))}
        </div>
        <input className={styles.search} placeholder="Search enquiries…" value={search}
          onChange={e => setSearch(e.target.value)} aria-label="Search enquiries" />
      </div>

      <BulkBar
        count={bulk.count}
        noun="enquiry"
        pending={bulkMutation.isPending}
        onClear={bulk.clear}
        onAction={(action, status) => bulkMutation.mutate({ action, status })}
        statusOptions={STATUSES.map(s => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))}
        actions={[{ value: 'delete', label: 'Delete', danger: true }]}
      />

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{serverError(error, 'Could not load enquiries.')}</span>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? <p className={styles.empty}>Loading…</p> : (
        <div className={list.table} role="table" aria-label="Enquiries">
          <div className={`${list.row} ${list.thead}`} role="row">
            <span className={list.checkCell}>
              <input type="checkbox" aria-label="Select all visible enquiries"
                checked={bulk.allSelected(filtered.map(e => e.id))}
                ref={el => { if (el) el.indeterminate = bulk.someSelected(filtered.map(e => e.id)) }}
                onChange={() => bulk.toggleAll(filtered.map(e => e.id))} />
            </span>
            <span className={list.title} role="columnheader">Name</span><span>Subject</span><span>Company</span>
            <span>Status</span><span>Date</span><span className={list.actions}>Actions</span>
          </div>
          {filtered.map(e => (
            <div key={e.id} className={list.row}>
              <span className={list.checkCell}>
                <input type="checkbox" checked={bulk.isSelected(e.id)}
                  onChange={() => bulk.toggle(e.id)}
                  aria-label={`Select enquiry from ${e.name || 'unknown'}`} />
              </span>
              <span className={list.title}>{e.name || '—'}</span>
              <span className={list.muted} data-label="Subject">{e.subject || '—'}</span>
              <span className={list.muted} data-label="Company">{e.company || '—'}</span>
              <span><StatusBadge value={e.status || 'new'} /></span>
              <span className={list.muted} data-label="Date">{fmtDate(e.created_at)}</span>
              <span className={list.actions}>
                <button className={list.edit} onClick={() => setSelected(e)}>View</button>
                <button className={list.del} onClick={() => setDeleteTarget(e)}>Delete</button>
              </span>
            </div>
          ))}
          {filtered.length === 0 && !error && (
            <p className={list.empty}>
              {search || filter !== 'all' ? 'No enquiries match.' : 'No enquiries yet. Website contact and quote enquiries appear here.'}
            </p>
          )}
        </div>
      )}

      {selected && (
        <div className={styles.overlay} onClick={e => { if (e.target === e.currentTarget) setSelected(null) }}>
          <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Enquiry details">
            <div className={styles.modalHead}>
              <div>
                <h2 className={styles.modalTitle}>{selected.name || 'Enquiry'}</h2>
                <p className={styles.modalSub}>
                  {[selected.email, selected.phone, fmtDateTime(selected.created_at)].filter(Boolean).join(' · ')}
                </p>
              </div>
              <button type="button" className={styles.closeBtn} onClick={() => setSelected(null)} aria-label="Close enquiry details"><span aria-hidden="true">✕</span></button>
            </div>

            <div className={styles.contactRow}>
              {selected.phone && <a className={styles.contactBtn} href={`tel:${digits(selected.phone)}`}>Call</a>}
              {selected.phone && whatsappUrl(selected.phone) && (
                <a className={styles.contactBtn} href={whatsappUrl(selected.phone)} target="_blank" rel="noreferrer">WhatsApp</a>
              )}
              {selected.email && (
                <a className={styles.contactBtn}
                  href={`mailto:${selected.email}?subject=${encodeURIComponent(`Re: ${selected.subject || 'Your enquiry to Sanfreight'}`)}`}>
                  Reply by Email
                </a>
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
              <select id="enquiry-status" className={styles.input} value={selected.status || 'new'}
                disabled={statusMutation.isPending}
                onChange={e => statusMutation.mutate({ id: selected.id, status: e.target.value })}>
                {STATUSES.map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
              </select>
            </div>

            <div className={styles.btnRow}>
              <button className={styles.cancel} onClick={() => setSelected(null)}>Close</button>
              <button className={styles.secondaryBtn} style={{ color: 'var(--accent)', borderColor: 'var(--accent)' }}
                onClick={() => setDeleteTarget(selected)}>
                Delete Enquiry
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmModal
          message={`Delete enquiry from "${deleteTarget.name || 'this person'}"?`}
          onConfirm={() => { deleteMutation.mutate(deleteTarget.id); setDeleteTarget(null) }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
