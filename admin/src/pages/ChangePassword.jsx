import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { useMutation } from '@tanstack/react-query'
import client from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { serverError } from '../lib/helpers.js'
import Icon from '../components/Icon.jsx'
import styles from './Admin.module.css'

export default function ChangePassword() {
  const addToast = useToast()
  const { user, updateToken, updateUser } = useAuth()
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [errors, setErrors] = useState({})

  // Two-factor state
  const totpEnabled = Boolean(user?.totp_enabled)
  const [setup, setSetup] = useState(null) // { secret, otpauth_uri }
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [qrError, setQrError] = useState(false)
  const [copied, setCopied] = useState(false)
  const [setupCode, setSetupCode] = useState('')
  const [show, setShow] = useState({ current: false, next: false, confirm: false, disable: false })
  const [passwordError, setPasswordError] = useState('')
  const [setupError, setSetupError] = useState('')
  const [disableError, setDisableError] = useState('')
  const setupCodeRef = useRef(null)
  const disableCodeRef = useRef(null)
  const copyTimer = useRef(null)
  const toggleShow = k => setShow(prev => ({ ...prev, [k]: !prev[k] }))

  useEffect(() => {
    let live = true
    setQrDataUrl('')
    setQrError(false)
    if (setup && !setup.otpauth_uri) setQrError(true)
    if (setup?.otpauth_uri) {
      QRCode.toDataURL(setup.otpauth_uri, { width: 440, margin: 2, errorCorrectionLevel: 'M' })
        .then(url => { if (live) setQrDataUrl(url) })
        .catch(() => { if (live) { setQrDataUrl(''); setQrError(true) } })
    }
    return () => { live = false }
  }, [setup])

  useEffect(() => () => clearTimeout(copyTimer.current), [])

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(setup.secret)
      setCopied(true)
      clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopied(false), 3000)
    } catch { addToast('Copy failed. Select the key and copy it manually.', 'error') }
  }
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
      setPasswordError('')
      setForm({ current: '', next: '', confirm: '' })
    },
    onError: err => setPasswordError(serverError(err, 'Could not change password. Check your current password and try again.')),
  })

  const setupMutation = useMutation({
    mutationFn: () => client.post('/api/auth/2fa/setup'),
    onSuccess: res => {
      setSetup({
        secret: res.data?.secret || '',
        otpauth_uri: res.data?.otpauth_uri || res.data?.otpauth_url || '',
      })
      setSetupCode('')
      setSetupError('')
    },
    onError: err => setSetupError(serverError(err, 'Could not start two-factor setup. Please try again.')),
  })

  const enableMutation = useMutation({
    mutationFn: () => client.post('/api/auth/2fa/enable', { code: setupCode.trim() }),
    onSuccess: () => {
      updateUser({ totp_enabled: true })
      setSetup(null)
      setSetupCode('')
      addToast('Two-factor authentication is on', 'success')
    },
    onError: err => {
      setSetupError(serverError(err, 'That code was not accepted. Try the next code from your app.'))
      setSetupCode('')
      setupCodeRef.current?.focus()
    },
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
    onError: err => {
      setDisableError(serverError(err, 'Could not turn off two-factor authentication. Check your password and code.'))
      setDisableForm(prev => ({ ...prev, code: '' }))
      disableCodeRef.current?.focus()
    },
  })

  function validate() {
    const e = {}
    if (!form.current) e.current = 'Enter your current password'
    if (form.next.length < 8) e.next = 'New password must be at least 8 characters'
    if (form.next && form.next === form.current) e.next = 'New password must be different from the current one'
    if (form.confirm !== form.next) e.confirm = 'Passwords do not match'
    setErrors(e)
    const firstBad = e.current ? 'sec-current' : e.next ? 'sec-next' : e.confirm ? 'sec-confirm' : null
    if (firstBad) document.getElementById(firstBad)?.focus()
    return Object.keys(e).length === 0
  }

  const set = (k, v) => { setForm(p => ({ ...p, [k]: v })); setErrors(p => ({ ...p, [k]: '' })) }

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Security</h1>
      </div>

      <div className={styles.securityGrid}>
      <section className={styles.card} aria-labelledby="security-password-title">
        <h2 id="security-password-title" style={{ fontSize: 16, fontWeight: 700, color: 'var(--primary)' }}>
          Change Password
        </h2>
        {user?.email && <p className={styles.hint}>Signed in as {user.email}</p>}
        {passwordError && <div className={styles.errorBox} role="alert"><span>{passwordError}</span></div>}
        <form noValidate aria-busy={mutation.isPending}
          onSubmit={e => { e.preventDefault(); if (!mutation.isPending && validate()) mutation.mutate() }}>
          <fieldset disabled={mutation.isPending} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="sec-current">Current Password *</label>
              <div className={styles.passwordWrap}>
                <input id="sec-current" type={show.current ? 'text' : 'password'} className={`${styles.input} ${errors.current ? styles.inputError : ''}`}
                  value={form.current} onChange={e => { set('current', e.target.value); setPasswordError('') }} autoComplete="current-password"
                  aria-invalid={Boolean(errors.current)} aria-describedby={errors.current ? 'sec-current-error' : undefined} />
                <button type="button" className={styles.showBtn} onMouseDown={e => e.preventDefault()} onClick={() => toggleShow('current')}
                  aria-label={show.current ? 'Hide current password' : 'Show current password'} aria-pressed={show.current}>
                  <Icon name={show.current ? 'eyeOff' : 'eye'} size={20} />
                </button>
              </div>
              {errors.current && <span className={styles.fieldError} id="sec-current-error" role="alert">{errors.current}</span>}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="sec-next">New Password *</label>
              <div className={styles.passwordWrap}>
                <input id="sec-next" type={show.next ? 'text' : 'password'} className={`${styles.input} ${errors.next ? styles.inputError : ''}`}
                  value={form.next} onChange={e => set('next', e.target.value)} autoComplete="new-password"
                  aria-invalid={Boolean(errors.next)} aria-describedby={errors.next ? 'sec-next-error' : 'sec-next-hint'} />
                <button type="button" className={styles.showBtn} onMouseDown={e => e.preventDefault()} onClick={() => toggleShow('next')}
                  aria-label={show.next ? 'Hide new password' : 'Show new password'} aria-pressed={show.next}>
                  <Icon name={show.next ? 'eyeOff' : 'eye'} size={20} />
                </button>
              </div>
              {errors.next
                ? <span className={styles.fieldError} id="sec-next-error" role="alert">{errors.next}</span>
                : <span className={styles.hint} id="sec-next-hint">Use at least 8 characters, different from your current password.</span>}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="sec-confirm">Confirm New Password *</label>
              <div className={styles.passwordWrap}>
                <input id="sec-confirm" type={show.confirm ? 'text' : 'password'} className={`${styles.input} ${errors.confirm ? styles.inputError : ''}`}
                  value={form.confirm} onChange={e => set('confirm', e.target.value)} autoComplete="new-password"
                  aria-invalid={Boolean(errors.confirm)} aria-describedby={errors.confirm ? 'sec-confirm-error' : undefined} />
                <button type="button" className={styles.showBtn} onMouseDown={e => e.preventDefault()} onClick={() => toggleShow('confirm')}
                  aria-label={show.confirm ? 'Hide confirm password' : 'Show confirm password'} aria-pressed={show.confirm}>
                  <Icon name={show.confirm ? 'eyeOff' : 'eye'} size={20} />
                </button>
              </div>
              {errors.confirm && <span className={styles.fieldError} id="sec-confirm-error" role="alert">{errors.confirm}</span>}
            </div>
          </fieldset>
          <div className={styles.btnRow} style={{ marginTop: 18 }}>
            <button type="submit" className={styles.save} disabled={mutation.isPending}>
              {mutation.isPending ? 'Changing…' : 'Change Password'}
            </button>
          </div>
        </form>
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

        {setupError && !setup && <div className={styles.errorBox} role="alert"><span>{setupError}</span></div>}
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
              <span className={styles.label}>1. Scan this QR code with your authenticator app</span>
              <p className={styles.hint}>
                Open Google Authenticator, Authy, or a similar app, tap +, then scan:
              </p>
              <div style={{
                display: 'flex', justifyContent: 'center', padding: '16px 0 8px',
              }}>
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="QR code to add Sanfreight Admin to your authenticator app"
                    width={220} height={220}
                    style={{ width: 220, height: 220, background: '#fff', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 8 }} />
                ) : (
                  <div aria-live="polite" style={{ width: 220, height: 220, display: 'grid', placeItems: 'center', textAlign: 'center', padding: 16, border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--muted, #64748b)', fontSize: 14, lineHeight: 1.6 }}>
                    {qrError
                      ? 'The QR code could not be made. Use the setup key below instead.'
                      : 'Making QR code…'}
                  </div>
                )}
              </div>
              <details ref={el => { if (el && qrError) el.open = true }}>
                <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'var(--primary)' }}>
                  Cannot scan? Enter the setup key manually
                </summary>
                <p className={styles.hint} style={{ marginTop: 10 }}>
                  In your authenticator app choose “Enter a setup key”, account name Sanfreight Admin, then paste:
                </p>
                <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', flexWrap: 'wrap' }}>
                  <code style={{
                    flex: '1 1 260px', background: 'var(--bg)', border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)', padding: '12px 14px', fontSize: 14,
                    letterSpacing: '0.08em', overflowWrap: 'anywhere', userSelect: 'all',
                  }}>
                    {setup.secret}
                  </code>
                  <button type="button" className={styles.cancel} onClick={copySecret}>
                    {copied ? 'Copied' : 'Copy key'}
                  </button>
                  <span className="visually-hidden" role="status" aria-live="polite">
                    {copied ? 'Setup key copied' : ''}
                  </span>
                </div>
                <p className={styles.hint} style={{ marginTop: 10 }}>
                  Keep this setup key somewhere safe and private, like a password manager.
                  If you lose your phone and this key, you may be locked out of your account.
                  Anyone with this key can generate your sign-in codes, so never share it.
                </p>
                {setup.otpauth_uri && (
                  <p className={styles.hint} style={{ marginTop: 10 }}>
                    On the same phone as your authenticator app?{' '}
                    <a href={setup.otpauth_uri} style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'underline' }}>
                      Add Sanfreight Admin to authenticator
                    </a>
                  </p>
                )}
              </details>
            </div>
            <form noValidate aria-busy={enableMutation.isPending}
              onSubmit={e => { e.preventDefault(); if (!enableMutation.isPending && setupCode.length === 6) enableMutation.mutate() }}>
              <fieldset disabled={enableMutation.isPending} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="sec-2fa-code">2. Enter the 6-digit code from the app</label>
                  <input id="sec-2fa-code" ref={setupCodeRef} className={`${styles.input} ${setupError ? styles.inputError : ''}`}
                    type="text" inputMode="numeric"
                    autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                    value={setupCode}
                    onChange={e => { setSetupCode(e.target.value.replace(/\D/g, '')); setSetupError('') }}
                    placeholder="123456"
                    aria-invalid={Boolean(setupError)}
                    aria-describedby={setupError ? 'sec-2fa-code-error' : undefined} />
                  {setupError && <span className={styles.fieldError} id="sec-2fa-code-error" role="alert">{setupError}</span>}
                </div>
              </fieldset>
              <div className={styles.btnRow} style={{ marginTop: 18 }}>
                <button type="submit" className={styles.save}
                  disabled={enableMutation.isPending || setupCode.length !== 6}>
                  {enableMutation.isPending ? 'Turning on…' : 'Turn On Two-Factor'}
                </button>
                <button type="button" className={styles.cancel} disabled={enableMutation.isPending}
                  onClick={() => { setSetup(null); setSetupCode(''); setSetupError('') }}>
                  Cancel
                </button>
              </div>
            </form>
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
          <form noValidate aria-busy={disableMutation.isPending}
            onSubmit={e => { e.preventDefault(); if (!disableMutation.isPending && disableForm.password && disableForm.code.length === 6) disableMutation.mutate() }}>
            <p className={styles.hint} role="note" style={{ marginBottom: 16 }}>
              Turning this off makes your account less safe: signing in will need only your
              password, so anyone who gets your password can sign in. You can set two-factor
              up again later, but you will need to scan a new QR code.
            </p>
            {disableError && <div className={styles.errorBox} role="alert"><span>{disableError}</span></div>}
            <fieldset disabled={disableMutation.isPending} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="sec-2fa-disable-password">Your password *</label>
                <div className={styles.passwordWrap}>
                  <input id="sec-2fa-disable-password" type={show.disable ? 'text' : 'password'} className={styles.input}
                    autoComplete="current-password" value={disableForm.password}
                    onChange={e => { setDisableForm(prev => ({ ...prev, password: e.target.value })); setDisableError('') }} />
                  <button type="button" className={styles.showBtn} onMouseDown={e => e.preventDefault()} onClick={() => toggleShow('disable')}
                    aria-label={show.disable ? 'Hide password' : 'Show password'} aria-pressed={show.disable}>
                    <Icon name={show.disable ? 'eyeOff' : 'eye'} size={20} />
                  </button>
                </div>
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="sec-2fa-disable-code">Authenticator code *</label>
                <input id="sec-2fa-disable-code" ref={disableCodeRef}
                  className={`${styles.input} ${disableError ? styles.inputError : ''}`}
                  type="text" inputMode="numeric"
                  autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                  value={disableForm.code}
                  onChange={e => { setDisableForm(prev => ({ ...prev, code: e.target.value.replace(/\D/g, '') })); setDisableError('') }}
                  placeholder="123456"
                  aria-invalid={Boolean(disableError)}
                  aria-describedby={disableError ? 'sec-2fa-disable-error' : undefined} />
                {disableError && <span className={styles.fieldError} id="sec-2fa-disable-error" role="alert">{disableError}</span>}
              </div>
            </fieldset>
            <div className={styles.btnRow} style={{ marginTop: 18 }}>
              <button type="submit" className={styles.dangerBtn}
                disabled={disableMutation.isPending || !disableForm.password || disableForm.code.length !== 6}>
                {disableMutation.isPending ? 'Turning off…' : 'Turn Off Two-Factor'}
              </button>
              <button type="button" className={styles.cancel} disabled={disableMutation.isPending}
                onClick={() => { setDisableOpen(false); setDisableForm({ password: '', code: '' }); setDisableError('') }}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
      </div>
    </div>
  )
}
