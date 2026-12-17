import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import client from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { serverError } from '../lib/helpers.js'
import styles from './Admin.module.css'

export default function ChangePassword() {
  const addToast = useToast()
  const { user, updateToken, updateUser } = useAuth()
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [errors, setErrors] = useState({})

  // Two-factor state
  const totpEnabled = Boolean(user?.totp_enabled)
  const [setup, setSetup] = useState(null) // { secret, otpauth_uri }
  const [setupCode, setSetupCode] = useState('')
  const [disableOpen, setDisableOpen] = useState(false)
  const [disableForm, setDisableForm] = useState({ password: '', code: '' })

  const mutation = useMutation({
    mutationFn: () => client.post('/api/auth/change-password', {
      current_password: form.current,
      new_password: form.next,
    }),
    onSuccess: (res) => {
      // The server may rotate the session token; keep using the new one.
      if (res.data?.token) updateToken(res.data.token)
      addToast('Password changed', 'success')
      setForm({ current: '', next: '', confirm: '' })
    },
    onError: err => addToast(serverError(err, 'Could not change password'), 'error'),
  })

  const setupMutation = useMutation({
    mutationFn: () => client.post('/api/auth/2fa/setup'),
    onSuccess: res => {
      setSetup({
        secret: res.data?.secret || '',
        otpauth_uri: res.data?.otpauth_uri || res.data?.otpauth_url || '',
      })
      setSetupCode('')
    },
    onError: err => addToast(serverError(err, 'Could not start two-factor setup'), 'error'),
  })

  const enableMutation = useMutation({
    mutationFn: () => client.post('/api/auth/2fa/enable', { code: setupCode.trim() }),
    onSuccess: () => {
      updateUser({ totp_enabled: true })
      setSetup(null)
      setSetupCode('')
      addToast('Two-factor authentication is on', 'success')
    },
    onError: err => addToast(serverError(err, 'That code was not accepted. Try the next code from your app.'), 'error'),
  })

  const disableMutation = useMutation({
    mutationFn: () => client.post('/api/auth/2fa/disable', {
      password: disableForm.password,
      code: disableForm.code.trim(),
    }),
    onSuccess: () => {
      updateUser({ totp_enabled: false })
      setDisableOpen(false)
      setDisableForm({ password: '', code: '' })
      addToast('Two-factor authentication is off', 'success')
    },
    onError: err => addToast(serverError(err, 'Could not turn off two-factor authentication'), 'error'),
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
        <h1 className={styles.heading}>Security</h1>
      </div>

      <section className={styles.card} aria-labelledby="security-password-title" style={{ marginBottom: 20 }}>
        <h2 id="security-password-title" style={{ fontSize: 16, fontWeight: 700, color: 'var(--primary)' }}>
          Change Password
        </h2>
        {user?.email && <p className={styles.hint}>Signed in as {user.email}</p>}
        <div className={styles.field}>
          <label className={styles.label} htmlFor="sec-current">Current Password *</label>
          <input id="sec-current" type="password" className={`${styles.input} ${errors.current ? styles.inputError : ''}`}
            value={form.current} onChange={e => set('current', e.target.value)} autoComplete="current-password"
            aria-invalid={Boolean(errors.current)} aria-describedby={errors.current ? 'sec-current-error' : undefined} />
          {errors.current && <span className={styles.fieldError} id="sec-current-error" role="alert">{errors.current}</span>}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="sec-next">New Password *</label>
          <input id="sec-next" type="password" className={`${styles.input} ${errors.next ? styles.inputError : ''}`}
            value={form.next} onChange={e => set('next', e.target.value)} autoComplete="new-password"
            aria-invalid={Boolean(errors.next)} aria-describedby={errors.next ? 'sec-next-error' : undefined} />
          {errors.next && <span className={styles.fieldError} id="sec-next-error" role="alert">{errors.next}</span>}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="sec-confirm">Confirm New Password *</label>
          <input id="sec-confirm" type="password" className={`${styles.input} ${errors.confirm ? styles.inputError : ''}`}
            value={form.confirm} onChange={e => set('confirm', e.target.value)} autoComplete="new-password"
            aria-invalid={Boolean(errors.confirm)} aria-describedby={errors.confirm ? 'sec-confirm-error' : undefined}
            onKeyDown={e => { if (e.key === 'Enter' && validate()) mutation.mutate() }} />
          {errors.confirm && <span className={styles.fieldError} id="sec-confirm-error" role="alert">{errors.confirm}</span>}
        </div>
        <div className={styles.btnRow}>
          <button type="button" className={styles.save} disabled={mutation.isPending}
            onClick={() => validate() && mutation.mutate()}>
            {mutation.isPending ? 'Changing…' : 'Change Password'}
          </button>
        </div>
      </section>

      <section className={styles.card} aria-labelledby="security-2fa-title">
        <h2 id="security-2fa-title" style={{ fontSize: 16, fontWeight: 700, color: 'var(--primary)' }}>
          Two-Factor Authentication
        </h2>
        <p className={styles.hint}>
          {totpEnabled
            ? 'Two-factor authentication is on. Signing in needs your password and a 6-digit code from your authenticator app.'
            : 'Add a second step at sign-in: a 6-digit code from an authenticator app (Google Authenticator, Authy, or similar).'}
        </p>

        {!totpEnabled && !setup && (
          <div className={styles.btnRow}>
            <button type="button" className={styles.save} disabled={setupMutation.isPending}
              onClick={() => setupMutation.mutate()}>
              {setupMutation.isPending ? 'Starting…' : 'Set Up Two-Factor'}
            </button>
          </div>
        )}

        {!totpEnabled && setup && (
          <>
            <div className={styles.field}>
              <span className={styles.label}>1. Add this account to your authenticator app</span>
              {setup.otpauth_uri && (
                <p className={styles.hint}>
                  On the phone with your authenticator app, open this link:{' '}
                  <a href={setup.otpauth_uri} style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'underline' }}>
                    Add Sanfreight Admin to authenticator
                  </a>
                </p>
              )}
              <p className={styles.hint}>
                Or type this secret key into the app manually:
              </p>
              <code style={{
                display: 'block', background: 'var(--bg)', border: '1px solid var(--border)',
                borderRadius: 'var(--radius)', padding: '12px 14px', fontSize: 14,
                letterSpacing: '0.08em', overflowWrap: 'anywhere', userSelect: 'all',
              }}>
                {setup.secret}
              </code>
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="sec-2fa-code">2. Enter the 6-digit code from the app</label>
              <input id="sec-2fa-code" className={styles.input} type="text" inputMode="numeric"
                autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                value={setupCode} onChange={e => setSetupCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456" />
            </div>
            <div className={styles.btnRow}>
              <button type="button" className={styles.save}
                disabled={enableMutation.isPending || setupCode.length !== 6}
                onClick={() => enableMutation.mutate()}>
                {enableMutation.isPending ? 'Turning on…' : 'Turn On Two-Factor'}
              </button>
              <button type="button" className={styles.cancel}
                onClick={() => { setSetup(null); setSetupCode('') }}>
                Cancel
              </button>
            </div>
          </>
        )}

        {totpEnabled && !disableOpen && (
          <div className={styles.btnRow}>
            <button type="button" className={styles.cancel} onClick={() => setDisableOpen(true)}>
              Turn Off Two-Factor
            </button>
          </div>
        )}

        {totpEnabled && disableOpen && (
          <>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="sec-2fa-disable-password">Your password *</label>
              <input id="sec-2fa-disable-password" type="password" className={styles.input}
                autoComplete="current-password" value={disableForm.password}
                onChange={e => setDisableForm(p => ({ ...p, password: e.target.value }))} />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="sec-2fa-disable-code">Authenticator code *</label>
              <input id="sec-2fa-disable-code" className={styles.input} type="text" inputMode="numeric"
                autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                value={disableForm.code}
                onChange={e => setDisableForm(p => ({ ...p, code: e.target.value.replace(/\D/g, '') }))}
                placeholder="123456" />
            </div>
            <div className={styles.btnRow}>
              <button type="button" className={styles.save}
                disabled={disableMutation.isPending || !disableForm.password || disableForm.code.length !== 6}
                onClick={() => disableMutation.mutate()}>
                {disableMutation.isPending ? 'Turning off…' : 'Confirm Turn Off'}
              </button>
              <button type="button" className={styles.cancel}
                onClick={() => { setDisableOpen(false); setDisableForm({ password: '', code: '' }) }}>
                Cancel
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
