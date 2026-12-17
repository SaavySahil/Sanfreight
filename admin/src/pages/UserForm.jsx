import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import ConfirmModal from '../components/ConfirmModal.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { serverError } from '../lib/helpers.js'
import Icon from '../components/Icon.jsx'
import styles from './Admin.module.css'
import drawer from './UserDrawer.module.css'
import Select from '../components/Select.jsx'

const EMPTY = { name: '', email: '', password: '', role: 'editor', is_active: true }

/** Add/Edit user in a right side panel on the Users screen. user=null means add. */
export default function UserForm({ user, onClose }) {
  const qc = useQueryClient()
  const addToast = useToast()
  const { user: me } = useAuth()
  const isEdit = Boolean(user)
  const isSelf = Boolean(user && me && (user.id === me.id || user.email === me.email))
  const initial = useMemo(() => user ? {
    name: user.name || '', email: user.email || '', password: '',
    role: user.role || 'editor', is_active: user.is_active !== false,
  } : EMPTY, [user])
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState({})
  const [showPassword, setShowPassword] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const panelRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const pendingRef = useRef(false)
  const discardRef = useRef(false)
  discardRef.current = confirmDiscard

  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  function requestClose() {
    if (pendingRef.current) return
    if (dirtyRef.current) setConfirmDiscard(true)
    else onCloseRef.current()
  }
  const requestCloseRef = useRef(requestClose)
  requestCloseRef.current = requestClose

  // Run once on open: parent re-renders must not steal focus back.
  useEffect(() => {
    const prev = document.activeElement
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.querySelector('input')?.focus()
    function onKey(e) {
      if (discardRef.current) return // discard dialog handles its own keys
      if (e.key === 'Escape') {
        e.preventDefault()
        requestCloseRef.current()
      }
      if (e.key === 'Tab' && panelRef.current) {
        const items = [...panelRef.current.querySelectorAll('button,input,select,[href]')].filter(el => !el.disabled)
        if (!items.length) return
        const first = items[0], last = items[items.length - 1]
        if (!panelRef.current.contains(document.activeElement)) {
          e.preventDefault(); (e.shiftKey ? last : first).focus()
        } else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
      prev?.focus?.()
    }
  }, [])

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = { name: form.name.trim(), email: form.email.trim(), role: form.role, is_active: form.is_active }
      if (form.password) payload.password = form.password
      return isEdit ? client.patch(`/api/admin/users/${user.id}`, payload) : client.post('/api/admin/users', payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] })
      if (isEdit) {
        addToast(`User updated: ${form.name.trim()} (${form.email.trim()})`, 'success')
      } else {
        addToast(
          `User added: ${form.name.trim()} (${form.email.trim()}). Share their password with them securely and ask them to change it after first sign-in.`,
          'success',
        )
      }
      onCloseRef.current()
    },
    onError: err => addToast(serverError(err, 'Save failed'), 'error'),
  })
  pendingRef.current = saveMutation.isPending
  const pending = saveMutation.isPending

  function validate() {
    const e = {}
    if (!form.name.trim()) e.name = 'Name is required'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter a valid email'
    if ((!isEdit || form.password) && form.password.length < 8) e.password = 'Password must be at least 8 characters'
    setErrors(e)
    const firstBad = e.name ? 'user-name' : e.email ? 'user-email' : e.password ? 'user-password' : null
    if (firstBad) document.getElementById(firstBad)?.focus()
    return Object.keys(e).length === 0
  }
  const set = (k, v) => { setForm(p => ({ ...p, [k]: v })); setErrors(p => ({ ...p, [k]: '' })) }

  return (
    <>
      <div className={drawer.overlay} onMouseDown={e => { if (e.target === e.currentTarget) requestClose() }} />
      <form ref={panelRef} className={drawer.drawer} role="dialog" aria-modal="true"
        aria-labelledby="user-drawer-title" aria-busy={pending} noValidate
        onSubmit={e => { e.preventDefault(); if (!pending && validate()) saveMutation.mutate() }}>
        <div className={drawer.head}>
          <div>
            <h2 className={drawer.title} id="user-drawer-title">{isEdit ? 'Edit User' : 'Add User'}</h2>
            <p className={drawer.sub} title={isEdit ? user.email : undefined}>
              {isEdit ? user.email : 'They can sign in to this admin panel.'}
            </p>
          </div>
          <button type="button" className={drawer.close} onClick={requestClose}
            disabled={pending} aria-label="Close user panel"><span aria-hidden="true">✕</span></button>
        </div>
        <div className={drawer.body}>
          <fieldset disabled={pending}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="user-name">Name *</label>
              <input id="user-name" className={`${styles.input} ${errors.name ? styles.inputError : ''}`}
                value={form.name} onChange={e => set('name', e.target.value)} placeholder="Full name" autoComplete="name"
                aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'user-name-error' : undefined} />
              {errors.name && <span className={styles.fieldError} id="user-name-error" role="alert">{errors.name}</span>}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="user-email">Email *</label>
              <input id="user-email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck="false"
                className={`${styles.input} ${errors.email ? styles.inputError : ''}`}
                value={form.email} onChange={e => set('email', e.target.value)}
                onBlur={() => set('email', form.email.trim())}
                placeholder="name@company.com" autoComplete="email"
                aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'user-email-error' : undefined} />
              {errors.email && <span className={styles.fieldError} id="user-email-error" role="alert">{errors.email}</span>}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="user-password">{isEdit ? 'New Password (leave blank to keep)' : 'Password *'}</label>
              <div className={styles.passwordWrap}>
                <input id="user-password" type={showPassword ? 'text' : 'password'}
                  className={`${styles.input} ${errors.password ? styles.inputError : ''}`}
                  value={form.password} onChange={e => set('password', e.target.value)} autoComplete="new-password"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'user-password-error' : 'user-password-hint'} />
                <button type="button" className={styles.showBtn} onMouseDown={e => e.preventDefault()} onClick={() => setShowPassword(v => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} size={20} />
                </button>
              </div>
              {errors.password
                ? <span className={styles.fieldError} id="user-password-error" role="alert">{errors.password}</span>
                : <span className={styles.hint} id="user-password-hint">Use at least 8 characters.</span>}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="user-role">Role</label>
              <Select id="user-role" value={form.role} disabled={isSelf} ariaLabel="Role"
                ariaDescribedBy={isSelf ? 'user-self-hint' : 'user-role-hint'}
                onChange={v => set('role', v)}
                options={[
                  { value: 'editor', label: 'Editor', hint: 'Content and enquiries, no users or audit log' },
                  { value: 'admin', label: 'Admin', hint: 'Full access, including users' },
                ]} />
              <span className={styles.hint} id="user-role-hint">
                Editors can manage articles, jobs, applications and enquiries. Only admins can manage users and see the audit log.
              </span>
            </div>
            <label className={styles.checkRow}>
              <input type="checkbox" checked={form.is_active} disabled={isSelf}
                aria-describedby={isSelf ? 'user-self-hint' : undefined}
                onChange={e => set('is_active', e.target.checked)} />
              Active (can sign in)
            </label>
            {isSelf && (
              <p className={styles.hint} id="user-self-hint">
                This is your own account, so your role and active status cannot be changed here.
                Ask another admin if they need to change.
              </p>
            )}
          </fieldset>
        </div>
        <div className={drawer.foot}>
          <button type="button" className={styles.cancel} onClick={requestClose} disabled={pending}>Cancel</button>
          <button type="submit" className={styles.save} disabled={pending}>
            {pending ? 'Saving…' : isEdit ? 'Save User' : 'Add User'}
          </button>
        </div>
      </form>

      {confirmDiscard && (
        <ConfirmModal
          title="Discard changes?"
          message="You have unsaved changes in this panel. Discard them and close?"
          confirmLabel="Discard Changes"
          tone="danger"
          onConfirm={() => { setConfirmDiscard(false); onCloseRef.current() }}
          onCancel={() => setConfirmDiscard(false)}
        />
      )}
    </>
  )
}
