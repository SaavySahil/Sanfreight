import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client, { API_BASE } from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import RichEditor from '../components/RichEditor.jsx'
import MediaPicker from '../components/MediaPicker.jsx'
import RevisionHistory from '../components/RevisionHistory.jsx'
import { useFormDraft } from '../hooks/useFormDraft.js'
import {
  articleStatus, articleUrl, asRecord, fmtDateTime, fromLocalInput,
  plainText, serverError, slugify, toLocalInput,
} from '../lib/helpers.js'
import styles from './Form.module.css'

const INITIAL = {
  title: '', slug: '', summary: '', body: '', thumbnail: '',
  category: '', author: 'Sanfreight Team', status: 'draft',
  published_at: '', scheduled_at: '',
  meta_title: '', meta_description: '', og_image: '', image_alt: '',
}

const CATEGORIES = [
  'Trade Policy & Market Opportunity',
  'Logistics Trends & Growth Markets',
  'Compliance & Risk Management',
  'Technology & Operations',
]

const MAIN_SITE_ORIGIN = 'https://sanfreightnew.vercel.app'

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
    og_image: a.og_image || '', image_alt: a.image_alt || '',
  }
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
  const [uploading, setUploading] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [pickerFor, setPickerFor] = useState(null)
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
    }
  }, [existing])

  const draft = useFormDraft(`sanfreight-draft-article-${id || 'new'}`, form, baseline, loaded)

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
    if (!plainText(form.body)) e.body = 'Body content is required'
    if (form.status === 'scheduled' && !form.scheduled_at) e.scheduled_at = 'Pick the date and time to publish'
    if (form.status === 'scheduled' && form.scheduled_at && new Date(form.scheduled_at) <= new Date()) {
      e.scheduled_at = 'Scheduled time must be in the future'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function handleThumbnailChange(e) {
    const file = e.target.files[0]
    if (!file) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('image', file)
      const res = await client.post('/api/admin/upload', fd)
      set('thumbnail', res.data.url || res.data.path || '')
      qc.invalidateQueries({ queryKey: ['admin-media'] })
    } catch (err) { addToast(serverError(err, 'Upload failed'), 'error') }
    finally { setUploading(false) }
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        slug: form.slug.trim() || slugify(form.title),
        is_published: form.status === 'published',
        published_at: form.published_at ? fromLocalInput(form.published_at) : undefined,
        scheduled_at: form.status === 'scheduled' ? fromLocalInput(form.scheduled_at) : null,
      }
      return isEdit
        ? client.put(`/api/admin/articles/${id}`, payload)
        : client.post('/api/admin/articles', payload)
    },
    onSuccess: () => {
      draft.markSaved()
      qc.invalidateQueries({ queryKey: ['admin-articles'] })
      qc.invalidateQueries({ queryKey: ['admin-article', id] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
      addToast(isEdit ? 'Article saved' : 'Article created', 'success')
      navigate('/articles')
    },
    onError: err => addToast(serverError(err, 'Save failed'), 'error'),
  })

  function handleCancel() {
    if (draft.dirty && !window.confirm('You have unsaved changes. Leave without saving? Your draft stays saved in this browser.')) return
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

  if (isEdit && isLoading) return <div className={styles.shell}><h1 className={styles.heading}>Edit Article</h1><p className={styles.hint}>Loading article…</p></div>
  if (isEdit && error) {
    return (
      <div className={styles.shell}>
        <h1 className={styles.heading}>Edit Article</h1>
        <div className={styles.errorBox}>{serverError(error, 'Could not load this article.')}</div>
        <div className={styles.btnRow}>
          <button className={styles.save} onClick={() => refetch()}>Retry</button>
          <button className={styles.cancel} onClick={() => navigate('/articles')}>Back to Articles</button>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.shell}>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>{isEdit ? 'Edit Article' : 'New Article'}</h1>
        {isEdit && (
          <a className={styles.viewBtn} href={articleUrl({ ...existing, slug: form.slug })} target="_blank" rel="noreferrer">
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
          <label className={styles.label}>Title *</label>
          <input className={`${styles.input} ${errors.title ? styles.inputError : ''}`} value={form.title}
            onChange={e => set('title', e.target.value)} placeholder="Article title" />
          {errors.title && <span className={styles.fieldError}>{errors.title}</span>}
        </div>

        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>Slug (URL)</label>
            <input className={styles.input} value={form.slug}
              onChange={e => { slugTouched.current = true; set('slug', slugify(e.target.value)) }}
              placeholder="article-url-slug" />
            <span className={styles.hint}>/news/{form.slug || '…'}</span>
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Status</label>
            <select className={styles.input} value={form.status} onChange={e => set('status', e.target.value)}>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="scheduled">Scheduled</option>
            </select>
          </div>
        </div>

        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>Publish Date</label>
            <input type="datetime-local" className={styles.input} value={form.published_at}
              onChange={e => set('published_at', e.target.value)} />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Schedule Publish {form.status === 'scheduled' ? '*' : ''}</label>
            <input type="datetime-local" className={`${styles.input} ${errors.scheduled_at ? styles.inputError : ''}`}
              value={form.scheduled_at} onChange={e => set('scheduled_at', e.target.value)} />
            {errors.scheduled_at && <span className={styles.fieldError}>{errors.scheduled_at}</span>}
          </div>
        </div>

        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>Category</label>
            <select className={styles.input} value={form.category} onChange={e => set('category', e.target.value)}>
              <option value="">— Select category —</option>
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              {form.category && !CATEGORIES.includes(form.category) && (
                <option value={form.category}>{form.category}</option>
              )}
            </select>
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Author</label>
            <input className={styles.input} value={form.author} onChange={e => set('author', e.target.value)} placeholder="Author name" />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Summary</label>
          <textarea className={styles.textarea} rows={3} value={form.summary}
            onChange={e => set('summary', e.target.value)}
            placeholder="Short description shown on the articles listing page" />
        </div>

        <div className={styles.field}>
          <div className={styles.labelRow}>
            <label className={styles.label}>Body *</label>
            <button type="button" className={`${styles.previewToggle} ${showPreview ? styles.previewToggleActive : ''}`}
              onClick={() => setShowPreview(s => !s)}>
              {showPreview ? 'Hide Preview' : 'Preview'}
            </button>
          </div>
          <RichEditor value={form.body} onChange={html => set('body', html)}
            placeholder="Write the article…" ariaLabel="Article body" minHeight={260} />
          {errors.body && <span className={styles.fieldError}>{errors.body}</span>}
        </div>

        {showPreview && (
          <div className={styles.preview} aria-label="Article preview">
            <h1>{form.title || 'Untitled article'}</h1>
            <p className={styles.previewMeta}>
              {[form.author, form.category, form.published_at ? fmtDateTime(fromLocalInput(form.published_at)) : '']
                .filter(Boolean).join(' · ')}
            </p>
            {form.thumbnail && (
              <img className={styles.previewImg} src={resolvePreviewUrl(form.thumbnail)} alt={form.image_alt || ''} />
            )}
            {/* Admin-authored content, rendered as the website renders it. */}
            <div className={styles.previewBody} dangerouslySetInnerHTML={{ __html: form.body || '<p>Nothing written yet.</p>' }} />
          </div>
        )}

        <div className={styles.field}>
          <label className={styles.label}>Thumbnail</label>
          <input type="file" accept="image/*" onChange={handleThumbnailChange} className={styles.input} />
          <button type="button" className={styles.pickBtn} onClick={() => setPickerFor('thumbnail')}>
            Choose from Media Library
          </button>
          {uploading && <p className={styles.hint}>Uploading…</p>}
          {form.thumbnail && (
            <div>
              <img src={resolvePreviewUrl(form.thumbnail)} alt={form.image_alt || 'Thumbnail preview'}
                style={{ maxWidth: 220, borderRadius: 6, display: 'block' }} />
              <button type="button" onClick={() => set('thumbnail', '')} className={styles.cancel}
                style={{ marginTop: 6, padding: '4px 10px', fontSize: 13 }}>
                Remove thumbnail
              </button>
            </div>
          )}
        </div>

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
            onChange={e => set('meta_description', e.target.value)} placeholder={form.summary || 'Shown under the title in Google results'} />
          <span className={`${styles.charCount} ${form.meta_description.length > 160 ? styles.charCountOver : ''}`}>
            {form.meta_description.length}/160
          </span>
        </div>
        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label}>Social Share Image (OG Image)</label>
            <input className={styles.input} value={form.og_image}
              onChange={e => set('og_image', e.target.value)} placeholder="Image URL, or pick from media" />
            <button type="button" className={styles.pickBtn} onClick={() => setPickerFor('og_image')}>
              Choose from Media Library
            </button>
            {form.og_image && (
              <img src={resolvePreviewUrl(form.og_image)} alt="Social share preview"
                style={{ maxWidth: 180, borderRadius: 6, display: 'block' }} />
            )}
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Image Alt Text</label>
            <input className={styles.input} value={form.image_alt}
              onChange={e => set('image_alt', e.target.value)} placeholder="Describe the thumbnail image" />
          </div>
        </div>

        {isEdit && <RevisionHistory kind="articles" id={id} onRestored={handleRestored} />}

        <div className={styles.formActions}>
          <button className={styles.cancel} onClick={handleCancel}>Cancel</button>
          <button className={styles.save} onClick={() => validate() && saveMutation.mutate()} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Article'}
          </button>
        </div>
        {draft.autosavedAt && draft.dirty && (
          <p className={styles.autosaveNote}>Draft autosaved in this browser at {draft.autosavedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</p>
        )}
      </div>

      {pickerFor && (
        <MediaPicker
          title={pickerFor === 'og_image' ? 'Choose social share image' : 'Choose thumbnail'}
          onPick={url => set(pickerFor, url)}
          onClose={() => setPickerFor(null)}
        />
      )}
    </div>
  )
}
