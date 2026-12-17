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
  articleStatus, articleUrl, asRecord, fmtDateTime, fromLocalInput,
  plainText, serverError, slugify, toLocalInput,
} from '../lib/helpers.js'
import styles from './Form.module.css'
import Select from '../components/Select.jsx'

const INITIAL = {
  title: '', slug: '', summary: '', body: '', thumbnail: '',
  category: '', author: 'Sanfreight Team', status: 'draft',
  published_at: '', scheduled_at: '',
  meta_title: '', meta_description: '', og_image: '', image_alt: '', focal_x: 50, focal_y: 50,
}

const CATEGORIES = [
  'Trade Policy & Market Opportunity',
  'Logistics Trends & Growth Markets',
  'Compliance & Risk Management',
  'Technology & Operations',
]

const MAIN_SITE_ORIGIN = 'https://sanfreightnew.vercel.app'
const FIELD_ORDER = ['title', 'body', 'scheduled_at']

function resolvePreviewUrl(path) {
  if (!path) return null
  if (/^https?:\/\//i.test(path)) return path
  if (path.startsWith('/api/')) return `${API_BASE}${path}`
  if (path.startsWith('/')) return `${MAIN_SITE_ORIGIN}${path}`
  return `${API_BASE}/api/uploads/images/${path}`
}

function fromRecord(a) {
  return {
    title: a.title || '', slug: a.slug || '', summary: a.summary || '',
    body: a.body || '', thumbnail: a.thumbnail || '', category: a.category || '',
    author: a.author || 'Sanfreight Team', status: articleStatus(a),
    published_at: toLocalInput(a.published_at), scheduled_at: toLocalInput(a.scheduled_at),
    meta_title: a.meta_title || '', meta_description: a.meta_description || '',
    og_image: a.og_image || '', image_alt: a.image_alt || '', focal_x: a.focal_x ?? 50, focal_y: a.focal_y ?? 50,
  }
}

// While typing, keep one trailing hyphen so "port-" can become "port-news".
// slugify() would eat it and make hyphenated slugs painful to type.
function slugWhileTyping(text) {
  return (text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').replace(/-{2,}/g, '-')
}

function firstParagraph(html) {
  const match = String(html || '').match(/<p[^>]*>([\s\S]*?)<\/p>/i)
  const text = plainText(match ? match[1] : String(html || '').split(/\n{2,}/)[0]).replace(/\s+/g, ' ')
  if (text.length <= 240) return text
  return `${text.slice(0, 240).replace(/\s+\S*$/, '')}…`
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

export default function ArticleForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const isEdit = Boolean(id)
  const addToast = useToast()
  const [form, setForm] = useState(INITIAL)
  const [baseline, setBaseline] = useState(INITIAL)
  const [loaded, setLoaded] = useState(!isEdit)
  const [errors, setErrors] = useState({})
  const [uploadingField, setUploadingField] = useState(null)
  const [uploadStatus, setUploadStatus] = useState({})
  const [brokenPreview, setBrokenPreview] = useState({})
  const [showPreview, setShowPreview] = useState(false)
  const [seoOpen, setSeoOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const slugTouched = useRef(isEdit)
  const initRef = useRef(false)

  // P0: load the single record (with body), never the list row.
  const { data: existing, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-article', id],
    queryFn: () => client.get(`/api/admin/articles/${id}`).then(r => asRecord(r.data, 'article')),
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

  const draft = useFormDraft(`sanfreight-draft-article-${id || 'new'}`, form, baseline, loaded)
  const busy = uploadingField !== null
  const slugChanged = isEdit && baseline.slug && form.slug !== baseline.slug
  const wasPublished = baseline.status === 'published'
  const canViewLive = isEdit && wasPublished && form.status === 'published' && !slugChanged

  function set(key, val) {
    setForm(prev => {
      const next = { ...prev, [key]: val ?? '' }
      if (key === 'title' && !slugTouched.current) next.slug = slugify(val)
      return next
    })
    setErrors(p => ({ ...p, [key]: '' }))
    if (key === 'thumbnail' || key === 'og_image') {
      setBrokenPreview(p => ({ ...p, [key]: false }))
    }
    if (key === 'status' && val === 'scheduled') {
      // Move focus to the field that just appeared.
      setTimeout(() => document.getElementById('article-scheduled-at')?.focus(), 0)
    }
  }

  function focusFirstError(e) {
    const first = FIELD_ORDER.find(k => e[k])
    if (!first) return
    const el = document.getElementById(`article-${first}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.focus({ preventScroll: true })
    }
  }

  function validate() {
    const e = {}
    if (!form.title.trim()) e.title = 'Title is required'
    if (!plainText(form.body)) e.body = 'Body content is required'
    if (form.status === 'scheduled' && !form.scheduled_at) e.scheduled_at = 'Pick the date and time to publish'
    if (form.status === 'scheduled' && form.scheduled_at && new Date(form.scheduled_at) <= new Date()) {
      e.scheduled_at = 'Scheduled time must be in the future'
    }
    setErrors(e)
    if (Object.keys(e).length) focusFirstError(e)
    return Object.keys(e).length === 0
  }

  async function handleImageUpload(field, e) {
    const file = e.target.files[0]
    if (!file) return
    setUploadingField(field)
    setUploadStatus(p => ({ ...p, [field]: `Uploading ${file.name}…` }))
    try {
      const fd = new FormData()
      fd.append('image', file)
      const res = await client.post('/api/admin/upload', fd)
      set(field, res.data.url || res.data.path || '')
      setUploadStatus(p => ({ ...p, [field]: 'Image uploaded. Save to keep it.' }))
    } catch (err) {
      setUploadStatus(p => ({ ...p, [field]: 'Upload failed. Please try again.' }))
      addToast(serverError(err, 'Upload failed'), 'error')
    } finally { setUploadingField(null); e.target.value = '' }
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        slug: slugify(form.slug) || slugify(form.title),
        is_published: form.status === 'published',
        published_at: form.published_at ? fromLocalInput(form.published_at) : undefined,
        scheduled_at: form.status === 'scheduled' ? fromLocalInput(form.scheduled_at) : null,
      }
      return isEdit
        ? client.put(`/api/admin/articles/${id}`, payload)
        : client.post('/api/admin/articles', payload)
    },
    onSuccess: (res, stay) => {
      const saved = { ...form, slug: slugify(form.slug) || slugify(form.title) }
      slugTouched.current = true
      setForm(saved)
      setBaseline(saved)
      draft.markSaved()
      qc.invalidateQueries({ queryKey: ['admin-articles'] })
      qc.invalidateQueries({ queryKey: ['admin-article', id] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
      addToast(isEdit ? 'Article saved' : 'Article created', 'success')
      setLeaveOpen(false)
      if (!stay) { navigate('/articles'); return }
      if (!isEdit) {
        const record = asRecord(res?.data, 'article')
        if (record?.id) navigate(`/articles/${record.id}/edit`, { replace: true })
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
    navigate('/articles')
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
    : form.status === 'published'
      ? (isEdit && wasPublished ? 'Save and Keep Published' : 'Publish Article')
      : form.status === 'scheduled'
        ? 'Schedule Article'
        : (isEdit ? 'Save Draft' : 'Create Draft')

  const head = (
    <>
      <button type="button" className={styles.backLink} onClick={handleCancel}>← Back to Articles</button>
      <div className={styles.headRow}>
        <div>
          <h1 className={styles.heading}>{isEdit ? 'Edit Article' : 'New Article'}</h1>
          <p className={styles.subtitle}>
            {isEdit
              ? `${form.title || 'Untitled article'} · ${form.status}`
              : 'Write the title and body first. Everything else is optional.'}
          </p>
        </div>
        {canViewLive && (
          <a className={styles.viewBtn} href={articleUrl(existing)} target="_blank" rel="noreferrer">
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
        <div className={styles.form} aria-label="Loading article">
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
            ? 'This article was not found. It may have been deleted.'
            : serverError(error, 'Could not load this article.')}
        </div>
        <div className={styles.btnRow}>
          {!notFound && <button type="button" className={styles.save} onClick={() => refetch()}>Retry</button>}
          <button type="button" className={styles.cancel} onClick={() => navigate('/articles')}>Back to Articles</button>
        </div>
      </div>
    )
  }

  const summarySuggestion = firstParagraph(form.body)

  function imageField(field, label, hint, previewAlt) {
    const src = resolvePreviewUrl(form[field])
    return (
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`article-${field}-file`}>{label} <span className={styles.optional}>(optional)</span></label>
        <input id={`article-${field}-file`} type="file" accept="image/*"
          onChange={e => handleImageUpload(field, e)} className={styles.input}
          aria-describedby={`article-${field}-hint`} />
        <span className={styles.hint} id={`article-${field}-hint`}>{hint}</span>
        <span className={styles.hint} role="status" aria-live="polite">
          {uploadingField === field ? uploadStatus[field] : (uploadStatus[field] || '')}
        </span>
        {form[field] && (
          brokenPreview[field] ? (
            <div className={styles.brokenPreview} role="status">
              Preview could not load. The saved image link may be broken.
              <button type="button" className={styles.removeBtn} onClick={() => set(field, '')}>Remove image</button>
            </div>
          ) : (
            <div className={styles.imagePreview}>
              <img src={src} alt={previewAlt} onError={() => setBrokenPreview(p => ({ ...p, [field]: true }))} />
              <button type="button" className={styles.removeBtn} onClick={() => set(field, '')}>Remove image</button>
            </div>
          )
        )}
      </div>
    )
  }

  return (
    <div className={styles.shell}>
      {head}

      {draft.pendingDraft && (
        <div className={styles.notice} role="status">
          <span>
            Unsaved draft of “{draft.pendingDraft.form?.title || 'Untitled article'}” from{' '}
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
            <label className={styles.label} htmlFor="article-title">Title *</label>
            <input id="article-title" autoFocus={!isEdit}
              className={`${styles.input} ${errors.title ? styles.inputError : ''}`} value={form.title}
              aria-required="true" aria-invalid={Boolean(errors.title)}
              aria-describedby={errors.title ? 'article-title-error' : undefined}
              onChange={e => set('title', e.target.value)} placeholder="Article title" />
            {errors.title && <span className={styles.fieldError} id="article-title-error" role="alert">{errors.title}</span>}
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor="article-body"
                onClick={() => document.getElementById('article-body')?.focus()}>
                Body *
              </label>
              <button type="button" className={`${styles.previewToggle} ${showPreview ? styles.previewToggleActive : ''}`}
                aria-expanded={showPreview} aria-controls="article-preview"
                onClick={() => setShowPreview(s => !s)}>
                {showPreview ? 'Hide Preview' : 'Preview'}
              </button>
            </div>
            <RichEditor id="article-body" value={form.body} onChange={html => set('body', html)}
              placeholder="Write the article…" ariaLabel="Article body" minHeight={260}
              disabled={formDisabled} ariaInvalid={Boolean(errors.body)}
              ariaDescribedBy={errors.body ? 'article-body-error' : undefined} />
            {errors.body && <span className={styles.fieldError} id="article-body-error" role="alert">{errors.body}</span>}
          </div>

          {showPreview && (
            <div className={styles.preview} id="article-preview" aria-label="Article preview">
              <h1>{form.title || 'Untitled article'}</h1>
              <p className={styles.previewMeta}>
                {[form.author, form.category,
                  form.published_at ? fmtDateTime(fromLocalInput(form.published_at)) : '',
                  form.status].filter(Boolean).join(' · ')}
              </p>
              {form.summary && <p className={styles.previewSummary}>{form.summary}</p>}
              {form.thumbnail && !brokenPreview.thumbnail && (
                <img className={styles.previewImg} src={resolvePreviewUrl(form.thumbnail)} alt={form.image_alt || ''}
                  onError={() => setBrokenPreview(p => ({ ...p, thumbnail: true }))} />
              )}
              {/* Admin-authored content, rendered as the website renders it. */}
              <div className={styles.previewBody} dangerouslySetInnerHTML={{ __html: form.body || '<p>Nothing written yet.</p>' }} />
            </div>
          )}

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor="article-summary">
                Summary <span className={styles.optional}>(optional)</span>
              </label>
              <button type="button" className={styles.previewToggle} disabled={!summarySuggestion}
                onClick={() => set('summary', summarySuggestion)}>
                Use first paragraph
              </button>
            </div>
            <textarea id="article-summary" className={styles.textarea} rows={3} value={form.summary}
              onChange={e => set('summary', e.target.value)}
              placeholder="Short description shown on the articles listing page" />
          </div>

          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="article-slug">
                Slug (URL) <span className={styles.optional}>(optional, made from the title)</span>
              </label>
              <input id="article-slug" className={styles.input} value={form.slug}
                onChange={e => { slugTouched.current = true; set('slug', slugWhileTyping(e.target.value)) }}
                onBlur={() => set('slug', slugify(form.slug))}
                placeholder="article-url-slug" />
              <span className={styles.hint}>/news/{slugify(form.slug) || '…'}</span>
              {slugChanged && wasPublished && (
                <span className={styles.warnHint} role="status">
                  This article is published. Changing the slug changes its web address,
                  so old links to /news/{baseline.slug} will stop working.
                </span>
              )}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="article-status">Status</label>
              <Select id="article-status" value={form.status} ariaLabel="Status"
                onChange={v => set('status', v)}
                options={[
                  { value: 'draft', label: 'Draft', hint: 'Hidden from website' },
                  { value: 'published', label: 'Published', hint: 'Live on website' },
                  { value: 'scheduled', label: 'Scheduled' },
                ]} />
            </div>
          </div>

          {form.status === 'scheduled' && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="article-scheduled-at">Schedule Publish *</label>
              <input id="article-scheduled-at" type="datetime-local"
                className={`${styles.input} ${errors.scheduled_at ? styles.inputError : ''}`}
                aria-required="true" aria-invalid={Boolean(errors.scheduled_at)}
                aria-describedby={errors.scheduled_at ? 'article-scheduled-at-error' : 'article-scheduled-at-hint'}
                value={form.scheduled_at} onChange={e => set('scheduled_at', e.target.value)} />
              <span className={styles.hint} id="article-scheduled-at-hint">
                India time (IST){form.scheduled_at ? `: publishes ${istLabel(form.scheduled_at)} IST` : ''}.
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
                      document.getElementById('article-scheduled-at')?.focus()
                    }}>
                    {label}
                  </button>
                ))}
              </div>
              {errors.scheduled_at && (
                <span className={styles.fieldError} id="article-scheduled-at-error" role="alert">{errors.scheduled_at}</span>
              )}
            </div>
          )}

          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="article-published-at">
                Publish Date <span className={styles.optional}>(optional)</span>
              </label>
              <input id="article-published-at" type="datetime-local" className={styles.input} value={form.published_at}
                onChange={e => set('published_at', e.target.value)} />
              <span className={styles.hint}>Date shown on the article. Leave blank for today.</span>
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="article-category">
                Category <span className={styles.optional}>(optional)</span>
              </label>
              <Select id="article-category" value={form.category} ariaLabel="Category"
                placeholder="Select category" onChange={v => set('category', v)}
                options={[{ value: '', label: 'No category' },
                  ...CATEGORIES.map(c => ({ value: c, label: c })),
                  ...(form.category && !CATEGORIES.includes(form.category)
                    ? [{ value: form.category, label: form.category }] : [])]} />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="article-author">
              Author <span className={styles.optional}>(optional)</span>
            </label>
            <input id="article-author" className={styles.input} value={form.author}
              onChange={e => set('author', e.target.value)} placeholder="Author name" />
          </div>

          {imageField('thumbnail', 'Thumbnail', 'Upload an image for the article card and header.', form.image_alt || 'Thumbnail preview')}
          {form.thumbnail && (
            <details>
              <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>Adjust crop (focal point)</summary>
              <FocalPicker src={resolvePreviewUrl(form.thumbnail)} alt={form.image_alt || 'Thumbnail preview'}
                focalX={form.focal_x ?? 50} focalY={form.focal_y ?? 50} label="Thumbnail focal point"
                onChange={(x, y) => setForm(prev => ({ ...prev, focal_x: x, focal_y: y }))} />
              <button type="button" className={styles.cancel} onClick={() => setForm(prev => ({ ...prev, focal_x: 50, focal_y: 50 }))}>Reset to centre</button>
            </details>
          )}

          <details className={styles.seoDetails} open={seoOpen}
            onToggle={e => setSeoOpen(e.currentTarget.open)}>
            <summary className={styles.seoSummary}>SEO <span className={styles.optional}>(optional)</span></summary>
            <div className={styles.seoBody}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="article-meta-title">
                  Meta Title <span className={styles.optional}>(optional)</span>
                </label>
                <input id="article-meta-title" className={styles.input} value={form.meta_title} maxLength={90}
                  onChange={e => set('meta_title', e.target.value)} placeholder={form.title || 'Shown in Google results'} />
                <span className={`${styles.charCount} ${form.meta_title.length > 60 ? styles.charCountOver : ''}`}>
                  {form.meta_title.length}/90 characters · aim for 60 or less
                </span>
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="article-meta-description">
                  Meta Description <span className={styles.optional}>(optional)</span>
                </label>
                <textarea id="article-meta-description" className={styles.textarea} rows={2}
                  value={form.meta_description} maxLength={200}
                  onChange={e => set('meta_description', e.target.value)}
                  placeholder={form.summary || 'Shown under the title in Google results'} />
                <span className={`${styles.charCount} ${form.meta_description.length > 160 ? styles.charCountOver : ''}`}>
                  {form.meta_description.length}/200 characters · aim for 160 or less
                </span>
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="article-og-image">
                  Social Share Image URL <span className={styles.optional}>(optional)</span>
                </label>
                <input id="article-og-image" className={styles.input} value={form.og_image}
                  onChange={e => set('og_image', e.target.value)} placeholder="Paste an image URL, or upload below" />
              </div>
              {imageField('og_image', 'Social Share Image (OG Image)', 'Upload an image shown when this article is shared.', 'Social share preview')}
              <div className={styles.field}>
                <label className={styles.label} htmlFor="article-image-alt">
                  Image Alt Text <span className={styles.optional}>(optional)</span>
                </label>
                <input id="article-image-alt" className={styles.input} value={form.image_alt}
                  onChange={e => set('image_alt', e.target.value)} placeholder="Describe the thumbnail image" />
              </div>
            </div>
          </details>

          {isEdit && (
            <RevisionHistory kind="articles" id={id} dirty={draft.dirty} onRestored={handleRestored} />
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
        <div className={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="article-leave-title"
          onKeyDown={e => { if (e.key === 'Escape') setLeaveOpen(false) }}>
          <div className={styles.modal}>
            <p className={styles.modalTitle} id="article-leave-title">You have unsaved changes</p>
            <p className={styles.hint}>Save them before leaving, or leave without saving. Your draft stays saved in this browser either way.</p>
            <div className={styles.modalActions}>
              <button type="button" className={styles.cancel} autoFocus onClick={() => setLeaveOpen(false)}>Stay</button>
              <button type="button" className={styles.cancel}
                onClick={() => { setLeaveOpen(false); navigate('/articles') }}>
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
