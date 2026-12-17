import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import { asArray, serverError } from '../lib/helpers.js'
import styles from './Admin.module.css'

const EMPTY = { name: '', email: '', password: '', role: 'editor', is_active: true }

export default function UserForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const addToast = useToast()
  const isEdit = Boolean(id)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const initRef = useRef(false)

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => client.get('/api/admin/users').then(r => asArray(r.data)),
    enabled: isEdit,
    retry: false,
  })
  const existing = isEdit ? (data || []).find(u => String(u.id) === String(id)) : null

  useEffect(() => {
    if (existing && !initRef.current) {
      initRef.current = true
      setForm({
        name: existing.name || '', email: existing.email || '', password: '',
        role: existing.role || 'editor', is_active: existing.is_active !== false,
      })
    }
  }, [existing])

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name.trim(), email: form.email.trim(),
        role: form.role, is_active: form.is_active,
      }
      if (form.password) payload.password = form.password
      return isEdit
        ? client.patch(`/api/admin/users/${id}`, payload)
        : client.post('/api/admin/users', payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] })
      addToast(isEdit ? 'User updated' : 'User added', 'success')
      navigate('/users')
    },
    onError: err => addToast(serverError(err, 'Save failed'), 'error'),
  })

  function validate() {
    const e = {}
    if (!form.name.trim()) e.name = 'Name is required'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter a valid email'
    if (!isEdit && form.password.length < 8) e.password = 'Password must be at least 8 characters'
    if (isEdit && form.password && form.password.length < 8) e.password = 'Password must be at least 8 characters'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const set = (k, v) => { setForm(p => ({ ...p, [k]: v })); setErrors(p => ({ ...p, [k]: '' })) }
  const back = () => navigate('/users')

  if (isEdit && isLoading) {
    return (
      <div>
        <div className={styles.headRow}><h1 className={styles.heading}>Edit User</h1></div>
        <p className={styles.empty}>Loading user…</p>
      </div>
    )
  }
  if (isEdit && (error || (data && !existing))) {
    return (
      <div>
        <div className={styles.headRow}><h1 className={styles.heading}>Edit User</h1></div>
        <div className={styles.errorBox}>
          <span>{error ? serverError(error, 'Could not load this user.') : 'This user no longer exists.'}</span>
          {error && <button onClick={() => refetch()}>Retry</button>}
        </div>
        <button className={styles.cancel} onClick={back}>Back to Users</button>
      </div>
    )
  }

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>{isEdit ? 'Edit User' : 'Add User'}</h1>
        <button className={styles.secondaryBtn} onClick={back}>← Back to Users</button>
      </div>

      <form
        className={styles.card}
        style={{ maxWidth: 640 }}
        noValidate
        onSubmit={e => { e.preventDefault(); if (validate()) saveMutation.mutate() }}
      >
        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="user-name">Name *</label>
            <input id="user-name" autoFocus className={`${styles.input} ${errors.name ? styles.inputError : ''}`}
              value={form.name} onChange={e => set('name', e.target.value)} placeholder="Full name" autoComplete="name" />
            {errors.name && <span className={styles.fieldError}>{errors.name}</span>}
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="user-email">Email *</label>
            <input id="user-email" type="email" className={`${styles.input} ${errors.email ? styles.inputError : ''}`}
              value={form.email} onChange={e => set('email', e.target.value)} placeholder="name@company.com" autoComplete="email" />
            {errors.email && <span className={styles.fieldError}>{errors.email}</span>}
          </div>
        </div>
        <div className={styles.row2}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="user-password">
              {isEdit ? 'New Password (leave blank to keep)' : 'Password *'}
            </label>
            <input id="user-password" type="password" className={`${styles.input} ${errors.password ? styles.inputError : ''}`}
              value={form.password} onChange={e => set('password', e.target.value)} autoComplete="new-password" />
            {errors.password && <span className={styles.fieldError}>{errors.password}</span>}
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="user-role">Role</label>
            <select id="user-role" className={styles.input} value={form.role} onChange={e => set('role', e.target.value)}>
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
          <button type="button" className={styles.cancel} onClick={back}>Cancel</button>
          <button type="submit" className={styles.save} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving…' : isEdit ? 'Save User' : 'Add User'}
          </button>
        </div>
      </form>
    </div>
  )
}
