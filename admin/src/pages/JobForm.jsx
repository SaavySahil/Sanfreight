import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client, { API_BASE } from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import RichEditor from '../components/RichEditor.jsx'
import RevisionHistory from '../components/RevisionHistory.jsx'
import FocalPicker from '../components/FocalPicker.jsx'
import { useFormDraft } from '../hooks/useFormDraft.js'
import {
  asRecord, fmtDateTime, fromLocalInput, jobStatus, jobUrl,
  plainText, serverError, slugify, toLocalInput,
} from '../lib/helpers.js'
import styles from './Form.module.css'
import Select from '../components/Select.jsx'

// A new job starts inactive so it never goes live by accident.
const INITIAL = {
  title: '', slug: '', department: '', location: '', type: 'full-time',
  description: '', requirements: '', status: 'inactive',
  published_at: '', scheduled_at: '',
  meta_title: '', meta_description: '', og_image: '', image_alt: '', focal_x: 50, focal_y: 50,
}

const TYPE_LABELS = { 'full-time': 'Full-Time', 'part-time': 'Part-Time', contract: 'Contract' }
const FIELD_ORDER = ['title', 'description', 'scheduled_at']

function fromRecord(j) {
  return {
    title: j.title || '', slug: j.slug || '', department: j.department || '',
    location: j.location || '', type: j.type || 'full-time',
    description: j.description || '', requirements: j.requirements || '',
    status: jobStatus(j) === 'trashed' ? 'inactive' : jobStatus(j),
    published_at: toLocalInput(j.published_at), scheduled_at: toLocalInput(j.scheduled_at),
    meta_title: j.meta_title || '', meta_description: j.meta_description || '',
    og_image: j.og_image || '', image_alt: j.image_alt || '', focal_x: j.focal_x ?? 50, focal_y: j.focal_y ?? 50,
  }
}

function resolvePreviewUrl(path) {
  if (!path) return null
  if (/^https?:\/\//i.test(path)) return path
  if (path.startsWith('/api/')) return `${API_BASE}${path}`
  if (path.startsWith('/')) return `https://sanfreightnew.vercel.app${path}`
  return `${API_BASE}/api/uploads/images/${path}`
}

// While typing, keep one trailing hyphen so "ops-" can become "ops-executive".
function slugWhileTyping(text) {
  return (text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').replace(/-{2,}/g, '-')
}

function istLabel(localValue) {
  if (!localValue) return ''
  const d = new Date(localValue)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short',
    hour: 'numeric', minute: '2-digit',
  })
}

function presetLocal(daysFromNow, hour) {
  const d = new Date()
  d.setDate(d.getDate() + daysFromNow)
  d.setHours(hour, 0, 0, 0)
  return toLocalInput(d.toISOString())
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
  const [uploadingField, setUploadingField] = useState(null)
  const [uploadStatus, setUploadStatus] = useState({})
  const [brokenPreview, setBrokenPreview] = useState({})
  const [seoOpen, setSeoOpen] = useState(false)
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
      if (f.meta_title || f.meta_description || f.og_image || f.image_alt) setSeoOpen(true)
    }
  }, [existing])

  const draft = useFormDraft(`sanfreight-draft-job-${id || 'new'}`, form, baseline, loaded)
  const busy = uploadingField !== null
  const slugChanged = isEdit && baseline.slug && form.slug !== baseline.slug
  const wasActive = baseline.status === 'active'
  const canViewLive = isEdit && wasActive && form.status === 'active' && !slugChanged

  function set(key, val) {
    setForm(prev => {
      const next = { ...prev, [key]: val ?? '' }
      if (key === 'title' && !slugTouched.current) next.slug = slugify(val)
      return next
    })
    setErrors(p => ({ ...p, [key]: '' }))
    if (key === 'og_image') setBrokenPreview(p => ({ ...p, og_image: false }))
    if (key === 'status' && val === 'scheduled') {
      setTimeout(() => document.getElementById('job-scheduled-at')?.focus(), 0)
    }
  }

  function focusFirstError(e) {
    const first = FIELD_ORDER.find(k => e[k])
    if (!first) return
    const el = document.getElementById(`job-${first}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.focus({ preventScroll: true })
    }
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
    if (Object.keys(e).length) focusFirstError(e)
    return Object.keys(e).length === 0
  }

  async function handleImageUpload(e) {
    const file = e.target.files[0]
    if (!file) return
    setUploadingField('og_image')
    setUploadStatus(p => ({ ...p, og_image: `Uploading ${file.name}…` }))
    try {
      const fd = new FormData()
      fd.append('image', file)
      const res = await client.post('/api/admin/upload', fd)
      set('og_image', res.data.url || res.data.path || '')
      setUploadStatus(p => ({ ...p, og_image: 'Image uploaded. Save to keep it.' }))
    } catch (err) {
      setUploadStatus(p => ({ ...p, og_image: 'Upload failed. Please try again.' }))
      addToast(serverError(err, 'Upload failed'), 'error')
    } finally { setUploadingField(null); e.target.value = '' }
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        slug: slugify(form.slug) || slugify(form.title),
        is_active: form.status === 'active',
        published_at: form.published_at ? fromLocalInput(form.published_at) : undefined,
        scheduled_at: form.status === 'scheduled' ? fromLocalInput(form.scheduled_at) : null,
      }
      return isEdit
        ? client.put(`/api/admin/jobs/${id}`, payload)
        : client.post('/api/admin/jobs', payload)
    },
    onSuccess: (res, stay) => {
      const saved = { ...form, slug: slugify(form.slug) || slugify(form.title) }
      slugTouched.current = true
      setForm(saved)
      setBaseline(saved)
      draft.markSaved()
      qc.invalidateQueries({ queryKey: ['admin-jobs'] })
      qc.invalidateQueries({ queryKey: ['admin-job', id] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
      addToast(isEdit ? 'Job saved' : 'Job created', 'success')
      setLeaveOpen(false)
      if (!stay) { navigate('/jobs'); return }
      if (!isEdit) {
        const record = asRecord(res?.data, 'job')
        if (record?.id) navigate(`/jobs/${record.id}/edit`, { replace: true })
      }
    },
    onError: err => addToast(serverError(err, 'Save failed'), 'error'),
  })

  const saving = saveMutation.isPending
  const formDisabled = saving || busy

  function requestSave(stay) {
    if (formDisabled) return
    if (!validate()) { setLeaveOpen(false); return }
    saveMutation.mutate(stay)
  }

  function handleSubmit(e) {
    e.preventDefault()
    requestSave(false)
  }

  // Ctrl/Cmd+S saves and stays on this screen.
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        requestSave(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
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

  const saveLabel = saving
    ? 'Saving…'
    : form.status === 'active'
      ? (isEdit && wasActive ? 'Save and Keep Live' : 'Publish Job')
      : form.status === 'scheduled'
        ? 'Schedule Job'
        : (isEdit ? 'Save as Inactive' : 'Create Inactive Job')

  const statusNote = {
    active: '● Active, visible on Careers page',
    inactive: '○ Inactive, hidden from Careers page',
    scheduled: '◐ Scheduled, goes live at the time below',
  }[form.status]

  const head = (
    <>
      <button type="button" className={styles.backLink} onClick={handleCancel}>← Back to Jobs</button>
      <div className={styles.headRow}>
        <div>
          <h1 className={styles.heading}>{isEdit ? 'Edit Job' : 'New Job'}</h1>
          <p className={styles.subtitle}>
            {isEdit
              ? `${form.title || 'Untitled job'} · ${form.status}`
              : 'Write the title and description first. New jobs start inactive.'}
          </p>
        </div>
        {canViewLive && (
          <a className={styles.viewBtn} href={jobUrl(existing)} target="_blank" rel="noreferrer">
            View on Website ↗
          </a>
        )}
      </div>
    </>
  )

  if (isEdit && isLoading) {
    return (
      <div className={styles.shell} aria-busy="true">
        {head}
        <div className={styles.form} aria-label="Loading job">
          <div className={styles.skeleton} style={{ width: '55%' }} />
          <div className={styles.skeleton} />
          <div className={styles.skeleton} style={{ height: 180 }} />
          <div className={styles.skeleton} style={{ width: '70%' }} />
        </div>
      </div>
    )
  }
  const notFound = isEdit && !isLoading && (error?.response?.status === 404 || (existing && !existing.id && !existing.title))
  if (isEdit && (error || notFound)) {
    return (
      <div className={styles.shell}>
        {head}
        <div className={styles.errorBox} role="alert">
          {notFound
            ? 'This job was not found. It may have been deleted.'
            : serverError(error, 'Could not load this job.')}
        </div>
        <div className={styles.btnRow}>
          {!notFound && <button type="button" className={styles.save} onClick={() => refetch()}>Retry</button>}
          <button type="button" className={styles.cancel} onClick={() => navigate('/jobs')}>Back to Jobs</button>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.shell}>
      {head}

      {draft.pendingDraft && (
        <div className={styles.notice} role="status">
          <span>
            Unsaved draft of “{draft.pendingDraft.form?.title || 'Untitled job'}” from{' '}
            {fmtDateTime(draft.pendingDraft.savedAt)} found in this browser.
          </span>
          <button type="button" className={styles.noticeBtn} onClick={() => {
            if (draft.dirty && !window.confirm('Restoring this draft will replace what is on screen now. Continue?')) return
            setForm({ ...INITIAL, ...draft.pendingDraft.form })
            draft.setPendingDraft(null)
          }}>
            Restore Draft
          </button>
          <button type="button" className={styles.noticeBtn} onClick={() => {
            if (window.confirm('Discard this saved draft? This cannot be undone.')) draft.discardDraft()
          }}>
            Discard
          </button>
        </div>
      )}

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <fieldset className={styles.fieldset} disabled={formDisabled}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="job-title">Title *</label>
            <input id="job-title" autoFocus={!isEdit}
              className={`${styles.input} ${errors.title ? styles.inputError : ''}`} value={form.title}
              aria-required="true" aria-invalid={Boolean(errors.title)}
              aria-describedby={errors.title ? 'job-title-error' : undefined}
              onChange={e => set('title', e.target.value)} placeholder="e.g. Operations Executive" />
            {errors.title && <span className={styles.fieldError} id="job-title-error" role="alert">{errors.title}</span>}
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor="job-description"
                onClick={() => document.getElementById('job-description')?.focus()}>
                Description *
              </label>
              <button type="button" className={`${styles.previewToggle} ${showPreview ? styles.previewToggleActive : ''}`}
                aria-expanded={showPreview} aria-controls="job-preview"
                onClick={() => setShowPreview(s => !s)}>
                {showPreview ? 'Hide Preview' : 'Preview'}
              </button>
            </div>
            <RichEditor id="job-description" value={form.description}
              onChange={html => set('description', html)}
              placeholder="Describe the role and responsibilities…" ariaLabel="Job description" minHeight={180}
              disabled={formDisabled} ariaInvalid={Boolean(errors.description)}
              ariaDescribedBy={errors.description ? 'job-description-error' : undefined} />
            {errors.description && (
              <span className={styles.fieldError} id="job-description-error" role="alert">{errors.description}</span>
            )}
          </div>

          {showPreview && (
            <div className={styles.preview} id="job-preview" aria-label="Job preview">
              <h1>{form.title || 'Untitled job'}</h1>
              <p className={styles.previewMeta}>
                {[form.department, form.location, TYPE_LABELS[form.type] || form.type, form.status]
                  .filter(Boolean).join(' · ')}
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

          <div className={styles.field}>
            <label className={styles.label} htmlFor="job-requirements"
              onClick={() => document.getElementById('job-requirements')?.focus()}>
              Requirements <span className={styles.optional}>(optional)</span>
            </label>
            <RichEditor id="job-requirements" value={form.requirements}
              onChange={html => set('requirements', html)}
              placeholder="List qualifications and skills…" ariaLabel="Job requirements" minHeight={140}
              disabled={formDisabled} />
          </div>

          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="job-status">Status</label>
              <Select id="job-status" value={form.status} ariaLabel="Status"
                onChange={v => set('status', v)}
                options={[
                  { value: 'inactive', label: 'Inactive', hint: 'Hidden from website' },
                  { value: 'active', label: 'Active', hint: 'Live on Careers page' },
                  { value: 'scheduled', label: 'Scheduled' },
                ]} />
              <span className={styles.hint}>{statusNote}</span>
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="job-slug">
                Slug (URL) <span className={styles.optional}>(optional, made from the title)</span>
              </label>
              <input id="job-slug" className={styles.input} value={form.slug}
                onChange={e => { slugTouched.current = true; set('slug', slugWhileTyping(e.target.value)) }}
                onBlur={() => set('slug', slugify(form.slug))}
                placeholder="job-url-slug" />
              <span className={styles.hint}>/career/{slugify(form.slug) || '…'}</span>
              {slugChanged && wasActive && (
                <span className={styles.warnHint} role="status">
                  This job is live. Changing the slug changes its web address,
                  so old links to /career/{baseline.slug} will stop working.
                </span>
              )}
            </div>
          </div>

          {form.status === 'scheduled' && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="job-scheduled-at">Schedule Go-Live *</label>
              <input id="job-scheduled-at" type="datetime-local"
                className={`${styles.input} ${errors.scheduled_at ? styles.inputError : ''}`}
                aria-required="true" aria-invalid={Boolean(errors.scheduled_at)}
                aria-describedby={errors.scheduled_at ? 'job-scheduled-at-error' : 'job-scheduled-at-hint'}
                value={form.scheduled_at} onChange={e => set('scheduled_at', e.target.value)} />
              <span className={styles.hint} id="job-scheduled-at-hint">
                India time (IST){form.scheduled_at ? `: goes live ${istLabel(form.scheduled_at)} IST` : ''}.
                The picker shows your device time.
              </span>
              <div className={styles.presetRow}>
                {[
                  ['Tomorrow 9 AM', presetLocal(1, 9)],
                  ['Tomorrow 6 PM', presetLocal(1, 18)],
                  ['In 3 days 9 AM', presetLocal(3, 9)],
                ].map(([label, value]) => (
                  <button key={label} type="button" className={styles.previewToggle}
                    onClick={() => {
                      set('scheduled_at', value)
                      document.getElementById('job-scheduled-at')?.focus()
                    }}>
                    {label}
                  </button>
                ))}
              </div>
              {errors.scheduled_at && (
                <span className={styles.fieldError} id="job-scheduled-at-error" role="alert">{errors.scheduled_at}</span>
              )}
            </div>
          )}

          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="job-department">
                Department <span className={styles.optional}>(optional)</span>
              </label>
              <input id="job-department" className={styles.input} value={form.department}
                onChange={e => set('department', e.target.value)} placeholder="e.g. Operations" />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="job-location">
                Location <span className={styles.optional}>(optional)</span>
              </label>
              <input id="job-location" className={styles.input} value={form.location}
                onChange={e => set('location', e.target.value)} placeholder="e.g. Mumbai" />
            </div>
          </div>

          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="job-type">Type</label>
              <Select id="job-type" value={form.type} ariaLabel="Type"
                onChange={v => set('type', v)}
                options={[
                  { value: 'full-time', label: 'Full-Time' },
                  { value: 'part-time', label: 'Part-Time' },
                  { value: 'contract', label: 'Contract' },
                ]} />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="job-published-at">
                Publish Date <span className={styles.optional}>(optional)</span>
              </label>
              <input id="job-published-at" type="datetime-local" className={styles.input} value={form.published_at}
                onChange={e => set('published_at', e.target.value)} />
              <span className={styles.hint}>Date shown on the job. Leave blank for today.</span>
            </div>
          </div>

          <details className={styles.seoDetails} open={seoOpen}
            onToggle={e => setSeoOpen(e.currentTarget.open)}>
            <summary className={styles.seoSummary}>SEO <span className={styles.optional}>(optional)</span></summary>
            <div className={styles.seoBody}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="job-meta-title">
                  Meta Title <span className={styles.optional}>(optional)</span>
                </label>
                <input id="job-meta-title" className={styles.input} value={form.meta_title} maxLength={90}
                  onChange={e => set('meta_title', e.target.value)} placeholder={form.title || 'Shown in Google results'} />
                <span className={`${styles.charCount} ${form.meta_title.length > 60 ? styles.charCountOver : ''}`}>
                  {form.meta_title.length}/90 characters · aim for 60 or less
                </span>
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="job-meta-description">
                  Meta Description <span className={styles.optional}>(optional)</span>
                </label>
                <textarea id="job-meta-description" className={styles.textarea} rows={2}
                  value={form.meta_description} maxLength={200}
                  onChange={e => set('meta_description', e.target.value)}
                  placeholder="Shown under the title in Google results" />
                <span className={`${styles.charCount} ${form.meta_description.length > 160 ? styles.charCountOver : ''}`}>
                  {form.meta_description.length}/200 characters · aim for 160 or less
                </span>
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="job-og-image">
                  Social Share Image URL <span className={styles.optional}>(optional)</span>
                </label>
                <input id="job-og-image" className={styles.input} value={form.og_image}
                  onChange={e => set('og_image', e.target.value)} placeholder="Paste an image URL, or upload below" />
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="job-og-image-file">
                  Social Share Image (OG Image) <span className={styles.optional}>(optional)</span>
                </label>
                <input id="job-og-image-file" type="file" accept="image/*" onChange={handleImageUpload}
                  className={styles.input} aria-describedby="job-og-image-hint" />
                <span className={styles.hint} id="job-og-image-hint">
                  Upload an image shown when this job is shared.
                </span>
                <span className={styles.hint} role="status" aria-live="polite">
                  {uploadStatus.og_image || ''}
                </span>
                {form.og_image && (
                  brokenPreview.og_image ? (
                    <div className={styles.brokenPreview} role="status">
                      Preview could not load. The saved image link may be broken.
                      <button type="button" className={styles.removeBtn} onClick={() => set('og_image', '')}>
                        Remove image
                      </button>
                    </div>
                  ) : (
                    <div className={styles.imagePreview}>
                      <img src={resolvePreviewUrl(form.og_image)} alt="Social share preview"
                        onError={() => setBrokenPreview(p => ({ ...p, og_image: true }))} />
                      <button type="button" className={styles.removeBtn} onClick={() => set('og_image', '')}>
                        Remove image
                      </button>
                    </div>
                  )
                )}
              </div>
              {form.og_image && !brokenPreview.og_image && (
                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>Adjust crop (focal point)</summary>
                  <FocalPicker src={resolvePreviewUrl(form.og_image)} alt="Social share preview"
                    focalX={form.focal_x ?? 50} focalY={form.focal_y ?? 50} label="Share image focal point"
                    onChange={(x, y) => setForm(prev => ({ ...prev, focal_x: x, focal_y: y }))} />
                  <button type="button" className={styles.cancel} onClick={() => setForm(prev => ({ ...prev, focal_x: 50, focal_y: 50 }))}>Reset to centre</button>
                </details>
              )}
              <div className={styles.field}>
                <label className={styles.label} htmlFor="job-image-alt">
                  Image Alt Text <span className={styles.optional}>(optional)</span>
                </label>
                <input id="job-image-alt" className={styles.input} value={form.image_alt}
                  onChange={e => set('image_alt', e.target.value)} placeholder="Describe the share image" />
              </div>
            </div>
          </details>

          {isEdit && (
            <RevisionHistory kind="jobs" id={id} dirty={draft.dirty} onRestored={handleRestored} />
          )}
        </fieldset>

        <div className={styles.formActions}>
          <button type="button" className={styles.cancel} onClick={handleCancel} disabled={formDisabled}>
            Cancel
          </button>
          <button type="button" className={styles.cancel} onClick={() => requestSave(true)} disabled={formDisabled}>
            {saving ? 'Saving…' : busy ? 'Uploading…' : 'Save and Stay'}
          </button>
          <button type="submit" className={styles.save} disabled={formDisabled}>
            {busy && !saving ? 'Uploading…' : saveLabel}
          </button>
        </div>
        {draft.autosavedAt && draft.dirty && (
          <p className={styles.autosaveNote}>Draft autosaved in this browser at {draft.autosavedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</p>
        )}
      </form>

      {leaveOpen && (
        <div className={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="job-leave-title"
          onKeyDown={e => { if (e.key === 'Escape') setLeaveOpen(false) }}>
          <div className={styles.modal}>
            <p className={styles.modalTitle} id="job-leave-title">You have unsaved changes</p>
            <p className={styles.hint}>Save them before leaving, or leave without saving. Your draft stays saved in this browser either way.</p>
            <div className={styles.modalActions}>
              <button type="button" className={styles.cancel} autoFocus onClick={() => setLeaveOpen(false)}>Stay</button>
              <button type="button" className={styles.cancel}
                onClick={() => { setLeaveOpen(false); navigate('/jobs') }}>
                Leave without saving
              </button>
              <button type="button" className={styles.save} disabled={formDisabled}
                onClick={() => requestSave(false)}>
                {saving ? 'Saving…' : 'Save and Leave'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
