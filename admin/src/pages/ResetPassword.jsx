import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import client from '../api/client.js'
import { serverError } from '../lib/helpers.js'
import Icon from '../components/Icon.jsx'
import styles from './Login.module.css'

export default function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showNext, setShowNext] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)
  const timer = useRef(null)
  const nextRef = useRef(null)
  const confirmRef = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  function goSignIn() {
    clearTimeout(timer.current)
    navigate('/login')
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (loading || done || !token) return
    setError('')
    const errs = {}
    if (next.length < 8) errs.next = 'New password must be at least 8 characters'
    if (next !== confirm) errs.confirm = 'Passwords do not match'
    setFieldErrors(errs)
    if (errs.next) { nextRef.current?.focus(); return }
    if (errs.confirm) { confirmRef.current?.focus(); return }
    setLoading(true)
    try {
      await client.post('/api/auth/reset-password', { token, new_password: next })
      setDone(true)
      timer.current = setTimeout(() => navigate('/login'), 4000)
    } catch (err) {
      setError(serverError(err, 'Could not reset your password. The link may have expired. Request a new link below.'))
    } finally { setLoading(false) }
  }

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={handleSubmit} noValidate aria-busy={loading}>
        <div className={styles.logoWrapper}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.logo} />
        </div>
        <h1 className={styles.heading}>Set a new password</h1>
        <p className={styles.sub}>Choose a new password for your admin account.</p>

        {error && <div className={styles.error} role="alert">{error}</div>}
        {!token && (
          <div className={styles.error} role="alert">
            This reset link is missing its token, so it cannot be used. Please request a new link below.
          </div>
        )}

        {done ? (
          <>
            <div className={styles.success} role="status">
              Password updated. Taking you to sign in…
            </div>
            <button type="button" className={styles.btn} onClick={goSignIn}>
              Go to Sign In
            </button>
          </>
        ) : (
          <fieldset disabled={loading || !token}>
            <label className={styles.label} htmlFor="reset-next">New password</label>
            <div className={styles.passwordWrap}>
              <input id="reset-next" ref={nextRef}
                className={`${styles.input} ${fieldErrors.next ? styles.inputError : ''}`}
                type={showNext ? 'text' : 'password'}
                autoComplete="new-password" value={next}
                onChange={e => { setNext(e.target.value); setFieldErrors(p => ({ ...p, next: '' })) }}
                required autoFocus={Boolean(token)}
                aria-invalid={Boolean(fieldErrors.next)}
                aria-describedby={fieldErrors.next ? 'reset-next-error' : 'reset-next-hint'} />
              <button type="button" className={styles.showBtn} onMouseDown={e => e.preventDefault()} onClick={() => setShowNext(v => !v)}
                aria-label={showNext ? 'Hide new password' : 'Show new password'} aria-pressed={showNext}>
                <Icon name={showNext ? 'eyeOff' : 'eye'} size={20} />
              </button>
            </div>
            {fieldErrors.next
              ? <span className={styles.fieldError} id="reset-next-error" role="alert">{fieldErrors.next}</span>
              : <p className={styles.hint} id="reset-next-hint">Use at least 8 characters.</p>}

            <label className={styles.label} htmlFor="reset-confirm">Confirm new password</label>
            <div className={styles.passwordWrap}>
              <input id="reset-confirm" ref={confirmRef}
                className={`${styles.input} ${fieldErrors.confirm ? styles.inputError : ''}`}
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password" value={confirm}
                onChange={e => { setConfirm(e.target.value); setFieldErrors(p => ({ ...p, confirm: '' })) }}
                required
                aria-invalid={Boolean(fieldErrors.confirm)}
                aria-describedby={fieldErrors.confirm ? 'reset-confirm-error' : undefined} />
              <button type="button" className={styles.showBtn} onMouseDown={e => e.preventDefault()} onClick={() => setShowConfirm(v => !v)}
                aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'} aria-pressed={showConfirm}>
                <Icon name={showConfirm ? 'eyeOff' : 'eye'} size={20} />
              </button>
            </div>
            {fieldErrors.confirm && <span className={styles.fieldError} id="reset-confirm-error" role="alert">{fieldErrors.confirm}</span>}

            <button type="submit" className={styles.btn} disabled={loading || !token}>
              {loading ? 'Updating…' : 'Set New Password'}
            </button>
          </fieldset>
        )}

        <p className={styles.forgotRow}>
          <Link className={styles.forgotLink} to="/forgot-password">Request a new reset link</Link>
          {' · '}
          <Link className={styles.forgotLink} to="/login">Back to sign in</Link>
        </p>
      </form>
    </main>
  )
}
