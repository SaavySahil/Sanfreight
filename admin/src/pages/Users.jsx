import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { asArray, fmtDate, serverError } from '../lib/helpers.js'
import list from './ListPage.module.css'
import styles from './Admin.module.css'

const EMPTY = { name: '', email: '', password: '', role: 'editor', is_active: true }

export default function Users() {
  const qc = useQueryClient()
  const addToast = useToast()
  const { user: me } = useAuth()
  const [form, setForm] = useState(null) // null = closed, {...} = add/edit
  const [errors, setErrors] = useState({})
  const [deleteTarget, setDeleteTarget] = useState(null)

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => client.get('/api/admin/users').then(r => asArray(r.data)),
    retry: false,
  })
  const users = data || []
  const invalidate = () => qc.invalidateQueries({ queryKey: ['admin-users'] })

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name.trim(), email: form.email.trim(),
        role: form.role, is_active: form.is_active,
      }
      if (form.password) payload.password = form.password
      return form.id
        ? client.patch(`/api/admin/users/${form.id}`, payload)
        : client.post('/api/admin/users', payload)
    },
    onSuccess: () => {
      invalidate()
      addToast(form.id ? 'User updated' : 'User added', 'success')
      setForm(null)
    },
    onError: err => addToast(serverError(err, 'Save failed'), 'error'),
  })

  const deleteMutation = useMutation({
    mutationFn: id => client.delete(`/api/admin/users/${id}`),
    onSuccess: () => { invalidate(); addToast('User deleted', 'success') },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })

  function validate() {
    const e = {}
    if (!form.name.trim()) e.name = 'Name is required'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter a valid email'
    if (!form.id && form.password.length < 8) e.password = 'Password must be at least 8 characters'
    if (form.id && form.password && form.password.length < 8) e.password = 'Password must be at least 8 characters'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const set = (k, v) => { setForm(p => ({ ...p, [k]: v })); setErrors(p => ({ ...p, [k]: '' })) }
  const isSelf = u => me && (u.id === me.id || u.email === me.email)

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Users</h1>
        <button className={styles.addBtn} onClick={() => { setForm({ ...EMPTY }); setErrors({}) }}>+ Add User</button>
      </div>

      {error && (
        <div className={styles.errorBox}>
          <span>{serverError(error, 'Could not load users.')}</span>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {form && (
        <div className={styles.card} style={{ marginBottom: 20, maxWidth: 640 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--primary)' }}>
            {form.id ? 'Edit User' : 'Add User'}
          </h2>
          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label}>Name *</label>
              <input className={`${styles.input} ${errors.name ? styles.inputError : ''}`} value={form.name}
                onChange={e => set('name', e.target.value)} placeholder="Full name" />
              {errors.name && <span className={styles.fieldError}>{errors.name}</span>}
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Email *</label>
              <input type="email" className={`${styles.input} ${errors.email ? styles.inputError : ''}`} value={form.email}
                onChange={e => set('email', e.target.value)} placeholder="name@company.com" />
              {errors.email && <span className={styles.fieldError}>{errors.email}</span>}
            </div>
          </div>
          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label}>{form.id ? 'New Password (leave blank to keep)' : 'Password *'}</label>
              <input type="password" className={`${styles.input} ${errors.password ? styles.inputError : ''}`}
                value={form.password} onChange={e => set('password', e.target.value)} autoComplete="new-password" />
              {errors.password && <span className={styles.fieldError}>{errors.password}</span>}
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Role</label>
              <select className={styles.input} value={form.role} onChange={e => set('role', e.target.value)}>
                <option value="editor">Editor (content only)</option>
                <option value="admin">Admin (full access)</option>
              </select>
            </div>
          </div>
          <label className={styles.checkRow}>
            <input type="checkbox" checked={form.is_active} onChange={e => set('is_active', e.target.checked)} />
            Active (can sign in)
          </label>
          <div className={styles.btnRow}>
            <button className={styles.cancel} onClick={() => setForm(null)}>Cancel</button>
            <button className={styles.save} disabled={saveMutation.isPending}
              onClick={() => validate() && saveMutation.mutate()}>
              {saveMutation.isPending ? 'Saving…' : form.id ? 'Save User' : 'Add User'}
            </button>
          </div>
        </div>
      )}

      {isLoading ? <p className={styles.empty}>Loading…</p> : (
        <div className={list.table}>
          <div className={`${list.row} ${list.thead}`}>
            <span className={list.title}>Name</span><span>Email</span><span>Role</span>
            <span>Status</span><span>Added</span><span className={list.actions}>Actions</span>
          </div>
          {users.map(u => (
            <div key={u.id} className={list.row}>
              <span className={list.title}>{u.name || '—'}{isSelf(u) ? ' (you)' : ''}</span>
              <span className={list.muted} data-label="Email">{u.email}</span>
              <span><StatusBadge value={u.role || 'editor'} /></span>
              <span><StatusBadge value={u.is_active === false ? 'inactive' : 'active'} /></span>
              <span className={list.muted} data-label="Added">{fmtDate(u.created_at)}</span>
              <span className={list.actions}>
                <button className={list.edit} onClick={() => {
                  setForm({ id: u.id, name: u.name || '', email: u.email || '', password: '', role: u.role || 'editor', is_active: u.is_active !== false })
                  setErrors({})
                }}>Edit</button>
                {!isSelf(u) && (
                  <button className={list.del} onClick={() => setDeleteTarget(u)}>Delete</button>
                )}
              </span>
            </div>
          ))}
          {users.length === 0 && !error && <p className={list.empty}>No users yet.</p>}
        </div>
      )}

      {deleteTarget && (
        <ConfirmModal
          message={`Delete user "${deleteTarget.name || deleteTarget.email}"? They will no longer be able to sign in.`}
          onConfirm={() => { deleteMutation.mutate(deleteTarget.id); setDeleteTarget(null) }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
