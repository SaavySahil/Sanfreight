import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import ConfirmModal from '../components/ConfirmModal.jsx'
import { mediaName, mediaUrl } from '../components/MediaPicker.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, fmtDate, serverError } from '../lib/helpers.js'
import styles from './Admin.module.css'

export default function Media() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [search, setSearch] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [copied, setCopied] = useState(null)

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-media'],
    queryFn: () => client.get('/api/admin/media').then(r => asArray(r.data)),
    retry: false,
  })
  const items = data || []
  const q = search.toLowerCase()
  const filtered = items.filter(i => !q || mediaName(i).toLowerCase().includes(q) || mediaUrl(i).toLowerCase().includes(q))

  const deleteMutation = useMutation({
    mutationFn: item => client.delete(`/api/admin/media/${item.id ?? encodeURIComponent(mediaName(item))}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-media'] })
      addToast('Image deleted', 'success')
    },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })

  async function handleUpload(e) {
    const file = e.target.files[0]
    if (!file) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('image', file)
      await client.post('/api/admin/upload', fd)
      qc.invalidateQueries({ queryKey: ['admin-media'] })
      addToast('Image uploaded', 'success')
    } catch (err) { addToast(serverError(err, 'Upload failed'), 'error') }
    finally { setUploading(false); e.target.value = '' }
  }

  async function copyUrl(item) {
    const url = mediaUrl(item)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(url)
      addToast('Image URL copied', 'success')
      setTimeout(() => setCopied(null), 2000)
    } catch {
      window.prompt('Copy this image URL:', url)
    }
  }

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Media Library</h1>
        <label className={styles.addBtn} style={{ cursor: uploading ? 'not-allowed' : 'pointer' }}>
          {uploading ? 'Uploading…' : '+ Upload Image'}
          <input type="file" accept="image/*" onChange={handleUpload} disabled={uploading} style={{ display: 'none' }} />
        </label>
      </div>

      <div className={styles.toolbar}>
        <input className={styles.search} placeholder="Search images…" value={search}
          onChange={e => setSearch(e.target.value)} aria-label="Search images" />
        <span className={styles.hint}>{filtered.length} image{filtered.length !== 1 ? 's' : ''}</span>
      </div>

      {error && (
        <div className={styles.errorBox}>
          <span>{serverError(error, 'Could not load the media library.')}</span>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? <p className={styles.empty}>Loading…</p>
        : filtered.length === 0 && !error ? (
          <p className={styles.empty}>{search ? 'No images match.' : 'No uploaded images yet. Upload the first one.'}</p>
        ) : (
          <div className={styles.mediaGrid}>
            {filtered.map((item, i) => {
              const url = mediaUrl(item)
              const name = mediaName(item)
              return (
                <div key={item.id ?? url ?? i} className={styles.mediaItem}>
                  <img src={url} alt={item.alt || item.image_alt || name} loading="lazy" />
                  <div className={styles.mediaMeta}>
                    <span className={styles.mediaName} title={name}>{name}</span>
                    {(item.created_at || item.uploaded_at) && (
                      <span className={styles.mediaUrl}>{fmtDate(item.created_at || item.uploaded_at)}</span>
                    )}
                    <span className={styles.mediaUrl} title={url}>{url}</span>
                    <div className={styles.mediaActions}>
                      <button className={styles.smallBtn} onClick={() => copyUrl(item)}>
                        {copied === url ? 'Copied ✓' : 'Copy URL'}
                      </button>
                      <a className={styles.smallBtn} href={url} target="_blank" rel="noreferrer">Open</a>
                      <button className={styles.smallDel} onClick={() => setDeleteTarget(item)}>Delete</button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

      <p className={styles.hint} style={{ marginTop: 16 }}>
        Use an image as an article thumbnail or social share image from the article and job forms (Choose from Media Library), or copy its URL.
      </p>

      {deleteTarget && (
        <ConfirmModal
          message={`Delete "${mediaName(deleteTarget)}"? Articles using it will lose the image.`}
          onConfirm={() => { deleteMutation.mutate(deleteTarget); setDeleteTarget(null) }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
