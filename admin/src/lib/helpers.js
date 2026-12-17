export const WEBSITE = 'https://sanfreightnew.vercel.app'

/** Real server error message, never a generic one when the server said why. */
export function serverError(err, fallback = 'Something went wrong. Please try again.') {
  const d = err?.response?.data
  if (typeof d === 'string' && d.trim() && !d.trim().startsWith('<')) return d.trim()
  const msg = d?.error || d?.message || d?.detail
  if (typeof msg === 'string' && msg.trim()) return msg.trim()
  if (Array.isArray(d?.errors) && d.errors.length) {
    return d.errors.map(e => (typeof e === 'string' ? e : e?.message || e?.msg)).filter(Boolean).join('; ') || fallback
  }
  if (err?.response?.status === 404) return 'Not found on the server. It may have been deleted.'
  if (err?.response?.status === 403) return 'You do not have permission for this action.'
  if (!err?.response && err?.message) return 'Could not reach the server. Check your connection and try again.'
  return fallback
}

/** Lists may arrive as a bare array or wrapped ({items:[...]}, {articles:[...]}, ...). */
export function asArray(data) {
  if (Array.isArray(data)) return data
  if (!data || typeof data !== 'object') return []
  for (const k of ['items', 'results', 'data', 'articles', 'jobs', 'users', 'media', 'files', 'enquiries', 'applications', 'logs', 'entries', 'revisions', 'activity', 'recent_activity']) {
    if (Array.isArray(data[k])) return data[k]
  }
  return []
}

/** Single record may arrive bare or wrapped ({article:{...}}). */
export function asRecord(data, ...keys) {
  if (!data || typeof data !== 'object') return null
  for (const k of keys) if (data[k] && typeof data[k] === 'object') return data[k]
  return data
}

export function fmtDate(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function fmtDateTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—'
    : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** ISO -> value for <input type="datetime-local"> (local time). */
export function toLocalInput(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** datetime-local value -> ISO string (or null when empty). */
export function fromLocalInput(v) {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function slugify(text) {
  return (text || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** Article status: explicit status field wins, then schedule, then legacy is_published. */
export function articleStatus(a) {
  if (!a) return 'draft'
  if (a.deleted_at) return 'trashed'
  const s = String(a.status || '').toLowerCase()
  if (['draft', 'published', 'scheduled'].includes(s)) return s
  if (a.scheduled_at && new Date(a.scheduled_at) > new Date() && !a.is_published) return 'scheduled'
  return a.is_published ? 'published' : 'draft'
}

/** Job status: explicit status wins, then schedule, then legacy is_active. */
export function jobStatus(j) {
  if (!j) return 'inactive'
  if (j.deleted_at) return 'trashed'
  const s = String(j.status || '').toLowerCase()
  if (s === 'scheduled') return 'scheduled'
  if (['active', 'published', 'live'].includes(s)) return 'active'
  if (['inactive', 'draft', 'closed'].includes(s)) return 'inactive'
  if (j.scheduled_at && new Date(j.scheduled_at) > new Date() && !j.is_active) return 'scheduled'
  return j.is_active ? 'active' : 'inactive'
}

export function articleUrl(a) {
  const slug = a?.slug || a?.id
  return slug ? `${WEBSITE}/news/${slug}` : `${WEBSITE}/news`
}

export function jobUrl(j) {
  const slug = j?.slug || j?.id
  return slug ? `${WEBSITE}/career/${slug}` : `${WEBSITE}/career`
}

export function digits(phone) {
  return String(phone || '').replace(/[^\d+]/g, '')
}

export function whatsappUrl(phone) {
  const d = digits(phone).replace(/^\+/, '')
  if (!d) return null
  // Bare 10-digit Indian mobile: add country code.
  const full = d.length === 10 ? `91${d}` : d
  return `https://wa.me/${full}`
}

/** Strip tags for validation / plain-text checks. */
export function plainText(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').trim()
}

/** Save a Blob as a downloaded file. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Error message from a failed blob (CSV) request, whose body is a Blob. */
export async function blobError(err, fallback = 'Export failed. Please try again.') {
  try {
    const data = err?.response?.data
    if (data && typeof data.text === 'function') {
      const text = await data.text()
      if (text) {
        try { return JSON.parse(text)?.error || fallback } catch { return fallback }
      }
    }
  } catch { /* keep fallback */ }
  return serverError(err, fallback)
}
