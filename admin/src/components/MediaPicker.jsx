import { useQuery } from '@tanstack/react-query'
import client, { API_BASE } from '../api/client.js'
import { asArray, serverError } from '../lib/helpers.js'
import styles from './MediaPicker.module.css'

export function mediaUrl(item) {
  if (!item) return ''
  if (typeof item === 'string') return item
  const raw = item.url || item.path || item.file_url || item.src || item.filename || item.name || ''
  if (!raw) return ''
  if (/^https?:\/\//i.test(raw) || raw.startsWith('/')) {
    return raw.startsWith('/') && !raw.startsWith('/api/') ? raw : (raw.startsWith('/api/') ? `${API_BASE}${raw}` : raw)
  }
  return `${API_BASE}/api/uploads/images/${raw}`
}

export function mediaName(item) {
  if (!item || typeof item === 'string') return item || ''
  return item.filename || item.name || item.original_name || String(item.id ?? '')
}

/** Modal grid over GET /api/admin/media; onPick(url, item). */
export default function MediaPicker({ title = 'Choose from media library', onPick, onClose }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-media'],
    queryFn: () => client.get('/api/admin/media').then(r => asArray(r.data)),
    retry: false,
  })
  const items = data || []

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={title}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={styles.modal}>
        <div className={styles.head}>
          <h2 className={styles.title}>{title}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">✕</button>
        </div>
        {isLoading ? <p className={styles.note}>Loading media…</p>
          : error ? <p className={styles.note}>{serverError(error, 'Could not load the media library.')}</p>
          : items.length === 0 ? <p className={styles.note}>No uploaded images yet. Upload one from the Media page or the thumbnail field.</p>
          : (
            <div className={styles.grid}>
              {items.map((item, i) => {
                const url = mediaUrl(item)
                return (
                  <button key={item.id ?? url ?? i} type="button" className={styles.item}
                    onClick={() => { onPick(url, item); onClose() }} title={mediaName(item)}>
                    <img src={url} alt={item.alt || item.image_alt || mediaName(item)} loading="lazy" />
                    <span className={styles.name}>{mediaName(item)}</span>
                  </button>
                )
              })}
            </div>
          )}
      </div>
    </div>
  )
}
