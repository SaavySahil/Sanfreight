// Human labels for audit/activity entries. Raw codes like
// "auth.2fa_setup" never reach the screen.

const LABELS = {
  'auth.login': ['Signed in', 'key'],
  'auth.change_password': ['Changed password', 'key'],
  'auth.2fa_setup': ['Started two-factor setup', 'key'],
  'auth.2fa_enable': ['Turned on two-factor authentication', 'key'],
  'auth.2fa_disable': ['Turned off two-factor authentication', 'key'],
  'auth.forgot_password': ['Requested a password reset', 'key'],
  'auth.reset_password': ['Reset password', 'key'],
  'article.create': ['Created article', 'article'],
  'article.update': ['Updated article', 'article'],
  'article.delete': ['Moved article to trash', 'article'],
  'article.restore': ['Restored article', 'article'],
  'article.delete_permanent': ['Deleted article forever', 'article'],
  'article.revision_restore': ['Restored an earlier article version', 'article'],
  'job.create': ['Created job', 'job'],
  'job.update': ['Updated job', 'job'],
  'job.delete': ['Moved job to trash', 'job'],
  'job.restore': ['Restored job', 'job'],
  'job.delete_permanent': ['Deleted job forever', 'job'],
  'job.revision_restore': ['Restored an earlier job version', 'job'],
  'application.update': ['Updated application', 'applications'],
  'application.delete': ['Deleted application', 'applications'],
  'application.export': ['Exported applications', 'applications'],
  'application.resume_link': ['Opened a resume', 'applications'],
  'enquiry.update': ['Updated enquiry', 'enquiries'],
  'enquiry.delete': ['Deleted enquiry', 'enquiries'],
  'user.create': ['Added user', 'users'],
  'user.update': ['Updated user', 'users'],
  'user.delete': ['Deleted user', 'users'],
  'media.upload': ['Uploaded an image', 'article'],
  'audit.export': ['Exported the audit log', 'audit'],
  'analytics.export': ['Exported analytics', 'audit'],
}

const ENTITY = {
  article: 'Article', job: 'Job', application: 'Application',
  enquiry: 'Enquiry', user: 'User', media: 'Image',
  audit_log: 'Audit log', analytics: 'Analytics',
}

export function actionCode(e) {
  return String(e?.action || e?.event || '').trim()
}

export function actionLabel(e) {
  const code = actionCode(e)
  if (LABELS[code]) return LABELS[code][0]
  const bulk = code.match(/^(\w+)\.bulk_(.+)$/)
  if (bulk) {
    const noun = { article: 'articles', job: 'jobs', application: 'applications', enquiry: 'enquiries' }[bulk[1]] || `${bulk[1]}s`
    const verb = bulk[2].replace(/_/g, ' ')
    return `Bulk ${verb} on ${noun}`
  }
  if (e?.message || e?.description || e?.summary) return e.message || e.description || e.summary
  if (!code) return 'Activity'
  // Unknown code: prettify, never show dots/underscores raw.
  const words = code.split(/[._]/).filter(Boolean)
  const text = words.join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function actionIcon(e) {
  const code = actionCode(e)
  if (LABELS[code]) return LABELS[code][1]
  if (code.startsWith('article')) return 'article'
  if (code.startsWith('job')) return 'job'
  if (code.startsWith('application')) return 'applications'
  if (code.startsWith('enquiry')) return 'enquiries'
  if (code.startsWith('user') || code.startsWith('auth')) return 'users'
  return 'audit'
}

export function actorName(e) {
  const name = e?.user_name || e?.actor_name || e?.name
  if (name) return name
  const email = e?.user_email || e?.actor || e?.email || e?.created_by || e?.user || ''
  if (!email) return 'Someone'
  if (!email.includes('@')) return email
  const local = email.split('@')[0].replace(/[._-]+/g, ' ').trim()
  if (!local || local.toLowerCase() === 'admin') return 'Admin'
  return local.replace(/\b\w/g, c => c.toUpperCase())
}

export function actorEmail(e) {
  return e?.user_email || e?.email || (String(e?.actor || '').includes('@') ? e.actor : '') || ''
}

export function entryDetail(e) {
  const detail = String(e?.detail || e?.entity_title || e?.target || e?.title || '').trim()
  // Revision ids and raw ids are noise on screen.
  if (/^[0-9a-f-]{20,}$/i.test(detail)) return ''
  return detail
}

export function entryItem(e) {
  const type = ENTITY[e?.entity_type || e?.resource || e?.target_type || e?.entity] || ''
  const detail = entryDetail(e)
  if (type && detail) return `${type}: ${detail}`
  return detail || type || '—'
}

/** "Admin updated article “Title”" as one plain sentence. */
export function activitySentence(e) {
  if (typeof e === 'string') return e
  const who = actorName(e)
  const label = actionLabel(e)
  const detail = entryDetail(e)
  const code = actionCode(e)
  const lower = label.charAt(0).toLowerCase() + label.slice(1)
  if (detail && /^(article|job)\./.test(code) && !code.includes('revision')) {
    return `${who} ${lower} “${detail}”`
  }
  if (detail && /^(user|application|enquiry)\./.test(code)) {
    return `${who} ${lower} (${detail})`
  }
  if (detail && /(export|bulk)/.test(code)) {
    return `${who} ${lower} (${detail})`
  }
  return `${who} ${lower}`
}

export function isTestNoise(e) {
  const hay = [actorEmail(e), actorName(e), entryDetail(e), e?.detail]
    .filter(Boolean).join(' ').toLowerCase()
  return /\btest\b|example\.com|dummy|temp[-_ ]?user/.test(hay)
}

export function relativeTime(value) {
  if (!value) return ''
  const then = new Date(value).getTime()
  if (!Number.isFinite(then)) return ''
  const secs = Math.max(0, Math.floor((Date.now() - then) / 1000))
  if (secs < 60) return 'just now'
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} hr ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function entryWhen(e) {
  return e?.created_at || e?.timestamp || e?.at || e?.time
}
