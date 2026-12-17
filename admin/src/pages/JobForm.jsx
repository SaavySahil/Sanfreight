import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client, { API_BASE } from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import RichEditor from '../components/RichEditor.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
import RevisionHistory from '../components/RevisionHistory.jsx'
import { useFormDraft } from '../hooks/useFormDraft.js'
import {
  asRecord, fmtDateTime, fromLocalInput, jobStatus, jobUrl,
  plainText, serverError, slugify, toLocalInput,
} from '../lib/helpers.js'
import styles from './Form.module.css'

const INITIAL = {
  title: '', slug: '', department: '', location: '', type: 'full-time',
  description: '', requirements: '', status: 'active',
  published_at: '', scheduled_at: '',
  meta_title: '', meta_description: '', og_image: '', image_alt: '',
}

function fromRecord(j) {
  return {
    title: j.title || '', slug: j.slug || '', department: j.department || '',
    location: j.location || '', type: j.type || 'full-time',
    description: j.description || '', requirements: j.requirements || '',
    status: jobStatus(j) === 'trashed' ? 'inactive' : jobStatus(j),
    published_at: toLocalInput(j.published_at), scheduled_at: toLocalInput(j.scheduled_at),
    meta_title: j.meta_title || '', meta_description: j.meta_description || '',
    og_image: j.og_image || '', image_alt: j.image_alt || '',
  }
}

function resolvePreviewUrl(path) {
  if (!path) return null
  if (/^https?:\/\//i.test(path)) return path
  if (path.startsWith('/api/')) return `${API_BASE}${path}`
  if (path.startsWith('/')) return `https://sanfreightnew.vercel.app${path}`
  return `${API_BASE}/api/uploads/images/${path}`
}

export default function JobForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const isEdit = Boolean(id)
  const addToast = useToast()
  const [form, setForm] = useState(INITIAL)
  const [baseline, setBaseline] = useState(INITIAL)
  const [loaded, setLoaded] = useState(!isEdit)
  const [errors, setErrors] = useState({})
  const [showPreview, setShowPreview] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const slugTouched = useRef(isEdit)
  const initRef = useRef(false)

  // Load the single record (full description), never the list row.
  const { data: existing, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-job', id],
    queryFn: () => client.get(`/api/admin/jobs/${id}`).then(r => asRecord(r.data, 'job')),
    enabled: isEdit,
    retry: false,
  })

  useEffect(() => {
    if (existing && !initRef.current) {
      initRef.current = true
      const f = fromRecord(existing)
      setForm(f)
      setBaseline(f)
      setLoaded(true)
    }
  }, [existing])

  const draft = useFormDraft(`sanfreight-draft-job-${id || 'new'}`, form, baseline, loaded)

  function set(key, val) {
    setForm(prev => {
      const next = { ...prev, [key]: val ?? '' }
      if (key === 'title' && !slugTouched.current) next.slug = slugify(val)
      return next
    })
    setErrors(p => ({ ...p, [key]: '' }))
  }

  function validate() {
    const e = {}
    if (!form.title.trim()) e.title = 'Title is required'
    if (!plainText(form.description)) e.description = 'Description is required'
    if (form.status === 'scheduled' && !form.scheduled_at) e.scheduled_at = 'Pick the date and time to go live'
    if (form.status === 'scheduled' && form.scheduled_at && new Date(form.scheduled_at) <= new Date()) {
      e.scheduled_at = 'Scheduled time must be in the future'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function handleImageUpload(e) {
    const file = e.target.files[0]
    if (!file) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('image', file)
      const res = await client.post('/api/admin/upload', fd)
      set('og_image', res.data.url || res.data.path || '')
    } catch (err) { addToast(serverError(err, 'Upload failed'), 'error') }
    finally { setUploading(false); e.target.value = '' }
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        slug: form.slug.trim() || slugify(form.title),
        is_active: form.status === 'active',
        published_at: form.published_at ? fromLocalInput(form.published_at) : undefined,
        scheduled_at: form.status === 'scheduled' ? fromLocalInput(form.scheduled_at) : null,
      }
      return isEdit
        ? client.put(`/api/admin/jobs/${id}`, payload)
        : client.post('/api/admin/jobs', payload)
    },
    onSuccess: () => {
      draft.markSaved()
      qc.invalidateQueries({ queryKey: ['admin-jobs'] })
      qc.invalidateQueries({ queryKey: ['admin-job', id] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
      addToast(isEdit ? 'Job saved' : 'Job created', 'success')
      navigate('/jobs')
    },
    onError: err => addToast(serverError(err, 'Save failed'), 'error'),
  })

  function handleCancel() {
    if (draft.dirty) { setLeaveOpen(true); return }
    navigate('/jobs')
  }

  async function handleRestored() {
    const res = await refetch()
    if (res.data) {
      const f = fromRecord(res.data)
      setForm(f)
      setBaseline(f)
      draft.discardDraft()
    }
  }

  if (isEdit && isLoading) return <div className={styles.shell}><h1 className={styles.heading}>Edit Job</h1><p className={styles.hint}>Loading job…</p></div>
  if (isEdit && error) {
    return (
      <div className={styles.shell}>
        <h1 className={styles.heading}>Edit Job</h1>
        <div className={styles.errorBox}>{serverError(error, 'Could not load this job.')}</div>
        <div className={styles.btnRow}>
          <button className={styles.save} onClick={() => refetch()}>Retry</button>
          <button className={styles.cancel} onClick={() => navigate('/jobs')}>Back to Jobs</button>
        </div>
      </div>
    )
  }

  const statusNote = {
    active: '● Active, visible on Careers page',
    inactive: '○ Inactive, hidden from Careers page',
    scheduled: '◐ Scheduled, goes live at the time below',
  }[form.status]

  return (
    <div className={styles.shell}>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>{isEdit ? 'Edit Job' : 'New Job'}</h1>
        {isEdit && (
          <a className={styles.viewBtn} href={jobUrl({ ...existing, slug: form.slug })} target="_blank" rel="noreferrer">
            View on Website ↗
          </a>
        )}
      </div>

      {draft.pendingDraft && (
        <div className={styles.notice}>
          <span>Unsaved draft from {fmtDateTime(draft.pendingDraft.savedAt)} found in this browser.</span>
          <button type="button" onClick={() => { setForm({ ...INITIAL, ...draft.pendingDraft.form }); draft.setPendingDraft(null) }}>
            Restore Draft
          </button>
          <button type="button" onClick={draft.discardDraft}>Discard</button>
        </div>
      )}

      <div className={styles.form}>
        <div className={styles.field}>
          <label className={styles.label}>Status</label>
          <select className={styles.input} value={form.status} onChange={e => set('status', e.target.value)}>
            <option value="active">Active (live on Careers page)</option>
            <option value="inactive">Inactive (hidden)</option>
            <option value="scheduled">Scheduled</option>
          </select>
          <span className={styles.hint}>{statusNote}</span>
        </div>

        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>Title *</label>
            <input className={`${styles.input} ${errors.title ? styles.inputError : ''}`} value={form.title}
              onChange={e => set('title', e.target.value)} placeholder="e.g. Operations Executive" />
            {errors.title && <span className={styles.fieldError}>{errors.title}</span>}
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Department</label>
            <input className={styles.input} value={form.department}
              onChange={e => set('department', e.target.value)} placeholder="e.g. Operations" />
          </div>
        </div>

        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>Slug (URL)</label>
            <input className={styles.input} value={form.slug}
              onChange={e => { slugTouched.current = true; set('slug', slugify(e.target.value)) }}
              placeholder="job-url-slug" />
            <span className={styles.hint}>/career/{form.slug || '…'}</span>
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Location</label>
            <input className={styles.input} value={form.location}
              onChange={e => set('location', e.target.value)} placeholder="e.g. Mumbai" />
          </div>
        </div>

        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>Type</label>
            <select className={styles.input} value={form.type} onChange={e => set('type', e.target.value)}>
              <option value="full-time">Full-Time</option>
              <option value="part-time">Part-Time</option>
              <option value="contract">Contract</option>
            </select>
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Publish Date</label>
            <input type="datetime-local" className={styles.input} value={form.published_at}
              onChange={e => set('published_at', e.target.value)} />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Schedule Go-Live {form.status === 'scheduled' ? '*' : ''}</label>
          <input type="datetime-local" className={`${styles.input} ${errors.scheduled_at ? styles.inputError : ''}`}
            value={form.scheduled_at} onChange={e => set('scheduled_at', e.target.value)} />
          {errors.scheduled_at && <span className={styles.fieldError}>{errors.scheduled_at}</span>}
        </div>

        <div className={styles.field}>
          <div className={styles.labelRow}>
            <label className={styles.label}>Description *</label>
            <button type="button" className={`${styles.previewToggle} ${showPreview ? styles.previewToggleActive : ''}`}
              onClick={() => setShowPreview(s => !s)}>
              {showPreview ? 'Hide Preview' : 'Preview'}
            </button>
          </div>
          <RichEditor value={form.description} onChange={html => set('description', html)}
            placeholder="Describe the role and responsibilities…" ariaLabel="Job description" minHeight={180} />
          {errors.description && <span className={styles.fieldError}>{errors.description}</span>}
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Requirements</label>
          <RichEditor value={form.requirements} onChange={html => set('requirements', html)}
            placeholder="List qualifications and skills…" ariaLabel="Job requirements" minHeight={140} />
        </div>

        {showPreview && (
          <div className={styles.preview} aria-label="Job preview">
            <h1>{form.title || 'Untitled job'}</h1>
            <p className={styles.previewMeta}>
              {[form.department, form.location, form.type].filter(Boolean).join(' · ')}
            </p>
            {/* Admin-authored content, rendered as the website renders it. */}
            <div className={styles.previewBody} dangerouslySetInnerHTML={{ __html: form.description || '<p>No description yet.</p>' }} />
            {plainText(form.requirements) && (
              <>
                <h2 style={{ fontSize: 19, color: 'var(--primary)', margin: '16px 0 8px' }}>Requirements</h2>
                <div className={styles.previewBody} dangerouslySetInnerHTML={{ __html: form.requirements }} />
              </>
            )}
          </div>
        )}

        <h2 className={styles.sectionTitle}>SEO</h2>
        <div className={styles.field}>
          <label className={styles.label}>Meta Title</label>
          <input className={styles.input} value={form.meta_title} maxLength={90}
            onChange={e => set('meta_title', e.target.value)} placeholder={form.title || 'Shown in Google results'} />
          <span className={`${styles.charCount} ${form.meta_title.length > 60 ? styles.charCountOver : ''}`}>
            {form.meta_title.length}/60
          </span>
        </div>
        <div className={styles.field}>
          <label className={styles.label}>Meta Description</label>
          <textarea className={styles.textarea} rows={2} value={form.meta_description} maxLength={200}
            onChange={e => set('meta_description', e.target.value)} placeholder="Shown under the title in Google results" />
          <span className={`${styles.charCount} ${form.meta_description.length > 160 ? styles.charCountOver : ''}`}>
            {form.meta_description.length}/160
          </span>
        </div>
        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>Social Share Image (OG Image)</label>
            <input className={styles.input} value={form.og_image}
              onChange={e => set('og_image', e.target.value)} placeholder="Image URL, or upload below" />
            <input type="file" accept="image/*" onChange={handleImageUpload} className={styles.input} />{uploading && <p className={styles.hint}>Uploading…</p>}
            {form.og_image && (
              <img src={resolvePreviewUrl(form.og_image)} alt="Social share preview"
                style={{ maxWidth: 180, borderRadius: 6, display: 'block' }} />
            )}
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Image Alt Text</label>
            <input className={styles.input} value={form.image_alt}
              onChange={e => set('image_alt', e.target.value)} placeholder="Describe the share image" />
          </div>
        </div>

        {isEdit && <RevisionHistory kind="jobs" id={id} onRestored={handleRestored} />}

        <div className={styles.formActions}>
          <button className={styles.cancel} onClick={handleCancel}>Cancel</button>
          <button className={styles.save} onClick={() => validate() && saveMutation.mutate()} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving…' : 'Save Job'}
          </button>
        </div>
        {draft.autosavedAt && draft.dirty && (
          <p className={styles.autosaveNote}>Draft autosaved in this browser at {draft.autosavedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</p>
        )}
      </div>
      {leaveOpen && (
        <ConfirmModal
          title="Leave without saving?"
          message="You have unsaved changes. Your draft stays saved in this browser, so you can come back to it."
          confirmLabel="Leave"
          tone="primary"
          onConfirm={() => navigate('/jobs')}
          onCancel={() => setLeaveOpen(false)}
        />
      )}
    </div>
  )
}
