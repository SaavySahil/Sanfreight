import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import ConfirmModal from '../components/ConfirmModal.jsx'
import BulkBar from '../components/BulkBar.jsx'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, asRecord, digits, fmtDate, serverError, whatsappUrl } from '../lib/helpers.js'
import styles from './Applications.module.css'

const STATUS_META = {
  new:         { label: 'New',         color: '#1d4ed8', bg: '#eff6ff' },
  reviewed:    { label: 'Reviewed',    color: '#92400e', bg: '#fffbeb' },
  shortlisted: { label: 'Shortlisted', color: '#047857', bg: '#ecfdf5' },
  rejected:    { label: 'Rejected',    color: '#b91c1c', bg: '#fef2f2' },
}

function isDuplicate(a) {
  return Boolean(a?.is_duplicate || a?.duplicate || a?.duplicate_of || a?.duplicate_count > 1)
}

export default function Applications() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [selected, setSelected] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [filterStatus, setFilterStatus] = useState('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [previewUrl, setPreviewUrl] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [notesDraft, setNotesDraft] = useState('')
  const [exporting, setExporting] = useState(false)
  const bulk = useBulkSelection()
  const [resumeOpening, setResumeOpening] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => { setNotesDraft(selected?.notes || '') }, [selected?.id])

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-applications', debouncedSearch],
    queryFn: () => client.get('/api/admin/applications', {
      params: debouncedSearch ? { q: debouncedSearch } : {},
    }).then(r => asArray(r.data)),
  })
  const applications = data || []

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-applications'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => client.patch(`/api/admin/applications/${id}/status`, { status }),
    onSuccess: res => {
      const rec = asRecord(res.data, 'application')
      invalidate()
      setSelected(prev => (prev && rec?.id === prev.id ? { ...prev, ...rec } : prev))
      addToast('Status updated', 'success')
    },
    onError: err => addToast(serverError(err, 'Failed to update status'), 'error'),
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
    mutationFn: id => client.delete(`/api/admin/applications/${id}`),
    onSuccess: () => { invalidate(); addToast('Application deleted', 'success'); closeModal() },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })

  const bulkMutation = useMutation({
    mutationFn: ({ action, status }) => client.post('/api/admin/applications/bulk',
      status ? { ids: bulk.ids, action, status } : { ids: bulk.ids, action }),
    onSuccess: () => { invalidate(); bulk.clear(); addToast('Bulk action done', 'success') },
    onError: err => addToast(serverError(err, 'Bulk action failed'), 'error'),
  })

  useEffect(() => {
    if (!selected?.has_resume) { setPreviewUrl(null); return undefined }
    let active = true
    setPreviewLoading(true)
    setPreviewUrl(null)
    client.get(`/api/admin/applications/${selected.id}/resume?inline=1`, { responseType: 'blob' })
      .then(res => { if (active) setPreviewUrl(URL.createObjectURL(res.data)) })
      .catch(() => { if (active) setPreviewUrl(null) })
      .finally(() => { if (active) setPreviewLoading(false) })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id])

  // Signed, short-lived resume link from the server. No auth token in the URL.
  async function openResume(app) {
    // Open the tab inside the click first, so popup blockers allow it,
    // then point it at the signed link once the server replies.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    setResumeOpening(true)
    try {
      const res = await client.post(`/api/admin/applications/${app.id}/resume-link`)
      const url = res.data?.url
      if (!url) throw new Error('No resume link returned')
      if (tab) tab.location.href = url
      else window.open(url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      if (tab) tab.close()
      addToast(serverError(err, 'Could not open the resume'), 'error')
    } finally { setResumeOpening(false) }
  }

  async function downloadResume(app) {
    try {
      const res = await client.get(`/api/admin/applications/${app.id}/resume`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `resume-${(app.applicant_name || 'applicant').replace(/\s+/g, '-')}.${app.resume_ext || 'pdf'}`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) { addToast(serverError(err, 'Failed to download resume'), 'error') }
  }

  async function exportCsv() {
    setExporting(true)
    try {
      const res = await client.get('/api/admin/applications/export.csv', {
        params: debouncedSearch ? { q: debouncedSearch } : {},
        responseType: 'blob',
      })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = 'applications.csv'
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      let msg = 'Export failed'
      try {
        const text = await err?.response?.data?.text?.()
        if (text) msg = JSON.parse(text)?.error || msg
      } catch { /* keep generic */ }
      addToast(msg, 'error')
    } finally { setExporting(false) }
  }

  useEffect(() => {
    if (!selected) return undefined
    function onKey(e) { if (e.key === 'Escape') closeModal() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, previewUrl])

  function closeModal() {
    setSelected(null)
    if (previewUrl) { URL.revokeObjectURL(previewUrl); setPreviewUrl(null) }
  }

  // Server search is authoritative; local pass also covers servers that ignore ?q=.
  const q = debouncedSearch.toLowerCase()
  const searched = !q ? applications : applications.filter(a =>
    [a.applicant_name, a.email, a.phone, a.job_title, a.notes, a.cover_note]
      .some(v => v?.toLowerCase().includes(q)))
  const filtered = filterStatus === 'all' ? searched : searched.filter(a => a.status === filterStatus)

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.heading}>Applications</h1>
        <div className={styles.filterRow}>
          {['all', 'new', 'reviewed', 'shortlisted', 'rejected'].map(s => {
            const count = s === 'all' ? searched.length : searched.filter(a => a.status === s).length
            const meta = STATUS_META[s]
            return (
              <button key={s}
                className={`${styles.filterBtn} ${filterStatus === s ? styles.filterBtnActive : ''}`}
                style={filterStatus === s && meta ? { borderColor: meta.color, color: meta.color } : {}}
                onClick={() => { setFilterStatus(s); bulk.clear() }} aria-pressed={filterStatus === s}>
                {s === 'all' ? 'All' : meta.label}
                <span className={styles.filterCount}
                  style={filterStatus === s && meta ? { background: meta.color, color: '#fff' } : {}}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className={styles.toolbarRow}>
        <input className={styles.searchInput} placeholder="Search name, email, phone or job…"
          value={search} onChange={e => setSearch(e.target.value)} aria-label="Search applications" />
        <button className={styles.exportBtn} onClick={exportCsv} disabled={exporting}>
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>

      <BulkBar
        count={bulk.count}
        noun="application"
        pending={bulkMutation.isPending}
        onClear={bulk.clear}
        onAction={(action, status) => bulkMutation.mutate({ action, status })}
        statusOptions={Object.entries(STATUS_META).map(([value, m]) => ({ value, label: m.label }))}
        actions={[{ value: 'delete', label: 'Delete', danger: true }]}
      />

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{serverError(error, 'Could not load applications.')}</span>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? (
        <p className={styles.empty}>Loading…</p>
      ) : filtered.length === 0 ? (
        <p className={styles.empty}>
          {debouncedSearch ? `No applications match "${debouncedSearch}".`
            : `No applications${filterStatus !== 'all' ? ` with status "${filterStatus}"` : ''} yet.`}
        </p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">
                  <input type="checkbox" aria-label="Select all visible applications"
                    checked={bulk.allSelected(filtered.map(a => a.id))}
                    ref={el => { if (el) el.indeterminate = bulk.someSelected(filtered.map(a => a.id)) }}
                    onChange={() => bulk.toggleAll(filtered.map(a => a.id))} />
                </th>
                <th scope="col">Applicant</th><th scope="col">Email</th><th scope="col">Applied For</th>
                <th scope="col">Date</th><th scope="col">Status</th><th scope="col">Resume</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => {
                const meta = STATUS_META[a.status] || STATUS_META.new
                return (
                  <tr key={a.id}>
                    <td className={styles.tdCheck}>
                      <input type="checkbox" checked={bulk.isSelected(a.id)}
                        onChange={() => bulk.toggle(a.id)}
                        aria-label={`Select application from ${a.applicant_name || 'applicant'}`} />
                    </td>
                    <td className={styles.tdName}>
                      {a.applicant_name}
                      {isDuplicate(a) && <span className={styles.dupBadge}>Duplicate</span>}
                    </td>
                    <td className={styles.tdMuted} data-label="Email">{a.email}</td>
                    <td data-label="Applied for">{a.job_title || '—'}</td>
                    <td className={styles.tdMuted} data-label="Date">{fmtDate(a.applied_at || a.created_at)}</td>
                    <td>
                      <span className={styles.statusPill} style={{ color: meta.color, background: meta.bg }}>
                        {meta.label}
                      </span>
                    </td>
                    <td data-label="Resume">
                      {a.has_resume ? (
                        <button type="button" className={styles.viewBtn} disabled={resumeOpening}
                          onClick={() => openResume(a)}
                          aria-label={`Open resume of ${a.applicant_name || 'applicant'}`}>
                          Open resume
                        </button>
                      ) : <span className={styles.tdMuted}>—</span>}
                    </td>
                    <td className={styles.tdActions}>
                      <button className={styles.viewBtn} onClick={() => setSelected(a)}>View</button>
                      <button className={styles.delRowBtn} onClick={() => setDeleteTarget(a)}>Delete</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className={styles.overlay} onClick={e => { if (e.target === e.currentTarget) closeModal() }}>
          <div className={styles.modal} role="dialog" aria-modal="true"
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
                    <button type="button" className={styles.downloadBtn} disabled={resumeOpening}
                      onClick={() => openResume(selected)}>
                      {resumeOpening ? 'Opening…' : 'Open Resume'}
                    </button>
                    <button type="button" className={styles.downloadBtn} onClick={() => downloadResume(selected)}>
                      <span aria-hidden="true">↓</span> Download Resume
                    </button>
                  </>
                )}
                <button type="button" className={styles.closeBtn} onClick={closeModal} aria-label="Close application details"><span aria-hidden="true">✕</span></button>
              </div>
            </div>

            <div className={styles.modalBody}>
              <div className={styles.detailCol}>
                <div className={styles.detailBlock}>
                  <p className={styles.fieldLabel}>Contact</p>
                  <div className={styles.contactRow}>
                    {selected.phone && <a className={styles.contactBtn} href={`tel:${digits(selected.phone)}`}>Call</a>}
                    {selected.phone && whatsappUrl(selected.phone) && (
                      <a className={styles.contactBtn} href={whatsappUrl(selected.phone)} target="_blank" rel="noreferrer">WhatsApp</a>
                    )}
                    {selected.email && <a className={styles.contactBtn} href={`mailto:${selected.email}`}>Email</a>}
                  </div>
                </div>

                <div className={styles.detailBlock}>
                  <label className={styles.fieldLabel} htmlFor="app-status">Status</label>
                  <select id="app-status" className={styles.statusSelect} value={selected.status}
                    onChange={e => statusMutation.mutate({ id: selected.id, status: e.target.value })}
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
                  <button className={styles.saveNotesBtn}
                    disabled={notesMutation.isPending || notesDraft === (selected.notes || '')}
                    onClick={() => notesMutation.mutate({ id: selected.id, notes: notesDraft })}>
                    {notesMutation.isPending ? 'Saving…' : 'Save Notes'}
                  </button>
                </div>

                <div className={styles.dangerZone}>
                  <button className={styles.deleteBtn} onClick={() => setDeleteTarget(selected)}>
                    Delete Application
                  </button>
                </div>
              </div>

              <div className={styles.resumeCol}>
                <p className={styles.fieldLabel} style={{ marginBottom: 8 }}>Resume</p>
                {!selected.has_resume && <div className={styles.noResume}>No resume submitted</div>}
                {selected.has_resume && previewLoading && <div className={styles.noResume}>Loading preview…</div>}
                {selected.has_resume && !previewLoading && previewUrl && selected.resume_ext === 'pdf' && (
                  <iframe src={previewUrl} className={styles.resumeFrame} title="Resume" />
                )}
                {selected.has_resume && !previewLoading && selected.resume_ext !== 'pdf' && (
                  <div className={styles.noResume}>
                    <p>.{selected.resume_ext} files can&apos;t be previewed in browser.</p>
                    <button className={styles.downloadBtn} style={{ marginTop: 12 }} onClick={() => downloadResume(selected)}>
                      ↓ Download to View
                    </button>
                  </div>
                )}
                {selected.has_resume && !previewLoading && !previewUrl && selected.resume_ext === 'pdf' && (
                  <div className={styles.noResume}>Could not load preview. Use Download button.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmModal
          message={`Delete application from "${deleteTarget.applicant_name}"?`}
          onConfirm={() => { deleteMutation.mutate(deleteTarget.id); setDeleteTarget(null) }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
