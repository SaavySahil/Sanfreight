import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import { serverError } from '../lib/helpers.js'
import styles from './Admin.module.css'
import drawer from './UserDrawer.module.css'

const EMPTY = { name: '', email: '', password: '', role: 'editor', is_active: true }

/** Add/Edit user in a right side panel on the Users screen. user=null means add. */
export default function UserForm({ user, onClose }) {
  const qc = useQueryClient()
  const addToast = useToast()
  const isEdit = Boolean(user)
  const [form, setForm] = useState(() => user ? {
    name: user.name || '', email: user.email || '', password: '',
    role: user.role || 'editor', is_active: user.is_active !== false,
  } : EMPTY)
  const [errors, setErrors] = useState({})
  const panelRef = useRef(null)

  useEffect(() => {
    const prev = document.activeElement
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.querySelector('input')?.focus()
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); onClose() }
      if (e.key === 'Tab' && panelRef.current) {
        const items = [...panelRef.current.querySelectorAll('button,input,select,[href]')].filter(el => !el.disabled)
        if (!items.length) return
        const first = items[0], last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
      prev?.focus?.()
    }
  }, [onClose])

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = { name: form.name.trim(), email: form.email.trim(), role: form.role, is_active: form.is_active }
      if (form.password) payload.password = form.password
      return isEdit ? client.patch(`/api/admin/users/${user.id}`, payload) : client.post('/api/admin/users', payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] })
      addToast(isEdit ? 'User updated' : 'User added', 'success')
      onClose()
    },
    onError: err => addToast(serverError(err, 'Save failed'), 'error'),
  })

  function validate() {
    const e = {}
    if (!form.name.trim()) e.name = 'Name is required'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter a valid email'
    if ((!isEdit || form.password) && form.password.length < 8) e.password = 'Password must be at least 8 characters'
    setErrors(e)
    return Object.keys(e).length === 0
  }
  const set = (k, v) => { setForm(p => ({ ...p, [k]: v })); setErrors(p => ({ ...p, [k]: '' })) }

  return (
    <>
      <div className={drawer.overlay} onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} />
      <form ref={panelRef} className={drawer.drawer} role="dialog" aria-modal="true"
        aria-labelledby="user-drawer-title" noValidate
        onSubmit={e => { e.preventDefault(); if (validate()) saveMutation.mutate() }}>
        <div className={drawer.head}>
          <div>
            <h2 className={drawer.title} id="user-drawer-title">{isEdit ? 'Edit User' : 'Add User'}</h2>
            <p className={drawer.sub}>{isEdit ? user.email : 'They can sign in to this admin panel.'}</p>
          </div>
          <button type="button" className={drawer.close} onClick={onClose} aria-label="Close user panel"><span aria-hidden="true">✕</span></button>
        </div>
        <div className={drawer.body}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="user-name">Name *</label>
            <input id="user-name" className={`${styles.input} ${errors.name ? styles.inputError : ''}`}
              value={form.name} onChange={e => set('name', e.target.value)} placeholder="Full name" autoComplete="name" />
            {errors.name && <span className={styles.fieldError}>{errors.name}</span>}
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="user-email">Email *</label>
            <input id="user-email" type="email" className={`${styles.input} ${errors.email ? styles.inputError : ''}`}
              value={form.email} onChange={e => set('email', e.target.value)} placeholder="name@company.com" autoComplete="email" />
            {errors.email && <span className={styles.fieldError}>{errors.email}</span>}
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="user-password">{isEdit ? 'New Password (leave blank to keep)' : 'Password *'}</label>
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
          <label className={styles.checkRow}>
            <input type="checkbox" checked={form.is_active} onChange={e => set('is_active', e.target.checked)} />
            Active (can sign in)
          </label>
        </div>
        <div className={drawer.foot}>
          <button type="button" className={styles.cancel} onClick={onClose}>Cancel</button>
          <button type="submit" className={styles.save} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving…' : isEdit ? 'Save User' : 'Add User'}
          </button>
        </div>
      </form>
    </>
  )
}
