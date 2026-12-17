import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, serverError } from '../lib/helpers.js'
import styles from './Content.module.css'

export default function Content() {
  const qc = useQueryClient()
  const addToast = useToast()
  const [editing, setEditing] = useState({})

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-content'],
    queryFn: () => client.get('/api/admin/content').then(r => asArray(r.data)),
    retry: false,
  })
  const fields = data || []

  const saveMutation = useMutation({
    mutationFn: ({ key, value }) => client.put(`/api/admin/content/${key}`, { value }),
    onSuccess: (_, { key }) => {
      qc.invalidateQueries({ queryKey: ['admin-content'] })
      setEditing(prev => { const n = { ...prev }; delete n[key]; return n })
      addToast('Saved', 'success')
    },
    onError: err => addToast(serverError(err, 'Save failed'), 'error'),
  })

  return (
    <div>
      <h1 className={styles.heading}>Website Content</h1>
      <p className={styles.sub}>Edit text content that appears on the public website.</p>

      {error && (
        <div style={{
          background: 'var(--accent-dim)', border: '1px solid rgba(198,40,40,0.3)', color: 'var(--accent)',
          borderRadius: 'var(--radius)', padding: '14px 18px', fontSize: 13, marginBottom: 16,
          display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center', maxWidth: 800,
        }}>
          <span>{serverError(error, 'Could not load website content.')}</span>
          <button onClick={() => refetch()}
            style={{ background: 'none', border: '1px solid var(--accent)', color: 'var(--accent)', padding: '5px 14px', borderRadius: 6, fontSize: 12, fontWeight: 600 }}>
            Retry
          </button>
        </div>
      )}

      {isLoading ? <p className={styles.muted}>Loading…</p>
        : fields.length === 0 && !error ? <p className={styles.muted}>No editable content fields yet.</p>
        : (
          <div className={styles.list}>
            {fields.map(f => (
              <div key={f.key} className={styles.field}>
                <div className={styles.fieldMeta}>
                  <span className={styles.fieldLabel}>{f.label || f.key}</span>
                  <span className={styles.fieldKey}>{f.key}</span>
                </div>
                {editing[f.key] !== undefined ? (
                  <div className={styles.editRow}>
                    <textarea className={styles.textarea} rows={3} value={editing[f.key]}
                      onChange={e => setEditing(prev => ({ ...prev, [f.key]: e.target.value }))} />
                    <div className={styles.editActions}>
                      <button className={styles.cancel}
                        onClick={() => setEditing(prev => { const n = { ...prev }; delete n[f.key]; return n })}>
                        Cancel
                      </button>
                      <button className={styles.save} disabled={saveMutation.isPending}
                        onClick={() => saveMutation.mutate({ key: f.key, value: editing[f.key] })}>
                        {saveMutation.isPending ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.valueRow}>
                    <p className={styles.value}>{f.value || <em className={styles.empty}>—</em>}</p>
                    <button className={styles.editBtn}
                      onClick={() => setEditing(prev => ({ ...prev, [f.key]: f.value || '' }))}>
                      Edit
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
    </div>
  )
}
