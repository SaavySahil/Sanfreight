import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import client from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { serverError } from '../lib/helpers.js'
import styles from './Admin.module.css'

export default function ChangePassword() {
  const addToast = useToast()
  const { user } = useAuth()
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [errors, setErrors] = useState({})

  const mutation = useMutation({
    mutationFn: () => client.post('/api/auth/change-password', {
      current_password: form.current,
      new_password: form.next,
    }),
    onSuccess: () => {
      addToast('Password changed', 'success')
      setForm({ current: '', next: '', confirm: '' })
    },
    onError: err => addToast(serverError(err, 'Could not change password'), 'error'),
  })

  function validate() {
    const e = {}
    if (!form.current) e.current = 'Enter your current password'
    if (form.next.length < 8) e.next = 'New password must be at least 8 characters'
    if (form.next && form.next === form.current) e.next = 'New password must be different from the current one'
    if (form.confirm !== form.next) e.confirm = 'Passwords do not match'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const set = (k, v) => { setForm(p => ({ ...p, [k]: v })); setErrors(p => ({ ...p, [k]: '' })) }

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Change Password</h1>
      </div>
      <div className={styles.card}>
        {user?.email && <p className={styles.hint}>Signed in as {user.email}</p>}
        <div className={styles.field}>
          <label className={styles.label}>Current Password *</label>
          <input type="password" className={`${styles.input} ${errors.current ? styles.inputError : ''}`}
            value={form.current} onChange={e => set('current', e.target.value)} autoComplete="current-password" />
          {errors.current && <span className={styles.fieldError}>{errors.current}</span>}
        </div>
        <div className={styles.field}>
          <label className={styles.label}>New Password *</label>
          <input type="password" className={`${styles.input} ${errors.next ? styles.inputError : ''}`}
            value={form.next} onChange={e => set('next', e.target.value)} autoComplete="new-password" />
          {errors.next && <span className={styles.fieldError}>{errors.next}</span>}
        </div>
        <div className={styles.field}>
          <label className={styles.label}>Confirm New Password *</label>
          <input type="password" className={`${styles.input} ${errors.confirm ? styles.inputError : ''}`}
            value={form.confirm} onChange={e => set('confirm', e.target.value)} autoComplete="new-password"
            onKeyDown={e => { if (e.key === 'Enter' && validate()) mutation.mutate() }} />
          {errors.confirm && <span className={styles.fieldError}>{errors.confirm}</span>}
        </div>
        <div className={styles.btnRow}>
          <button className={styles.save} disabled={mutation.isPending}
            onClick={() => validate() && mutation.mutate()}>
            {mutation.isPending ? 'Changing…' : 'Change Password'}
          </button>
        </div>
      </div>
    </div>
  )
}
