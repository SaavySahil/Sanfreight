import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import { serverError } from '../lib/helpers.js'
import styles from './Login.module.css'

const COOLDOWN = 60

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const emailRef = useRef(null)

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const t = setTimeout(() => setCooldown(c => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  async function send() {
    const trimmed = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setFieldError('Enter a valid email address')
      emailRef.current?.focus()
      return
    }
    setEmail(trimmed)
    setError('')
    setFieldError('')
    setLoading(true)
    try {
      await client.post('/api/auth/forgot-password', { email: trimmed })
      setSent(true)
      setCooldown(COOLDOWN)
    } catch (err) {
      // Do not reveal whether the account exists on a 404-style reply.
      if (err.response?.status === 404) { setSent(true); setCooldown(COOLDOWN) }
      else setError(serverError(err, 'Could not send the reset link. Please try again.'))
    } finally { setLoading(false) }
  }

  function handleSubmit(e) {
    e.preventDefault()
    if (loading || (sent && cooldown > 0)) return
    send()
  }

  function differentEmail() {
    setSent(false)
    setCooldown(0)
    setError('')
    setFieldError('')
    setTimeout(() => emailRef.current?.focus(), 0)
  }

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={handleSubmit} noValidate aria-busy={loading}>
        <div className={styles.logoWrapper}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.logo} />
        </div>
        <h1 className={styles.heading}>Forgot password</h1>
        <p className={styles.sub}>
          Enter your admin email and we will send you a link to set a new password.
          The link works for 1 hour and can be used once.
        </p>

        {error && <div className={styles.error} role="alert">{error}</div>}
        {sent ? (
          <>
            <div className={styles.success} role="status">
              If an account exists for {email.trim()}, a password reset link is on its way.
              Please check your inbox (and spam folder). The link expires in 1 hour.
            </div>
            <button type="submit" className={styles.btn} disabled={loading || cooldown > 0}>
              {loading ? 'Sending…' : cooldown > 0 ? `Resend link in ${cooldown}s` : 'Resend Reset Link'}
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={differentEmail} disabled={loading}>
              Use a different email
            </button>
          </>
        ) : (
          <>
            <label className={styles.label} htmlFor="forgot-email">Email</label>
            <input id="forgot-email" ref={emailRef}
              className={`${styles.input} ${fieldError ? styles.inputError : ''}`}
              type="email" autoComplete="email" inputMode="email"
              autoCapitalize="none" autoCorrect="off" spellCheck="false"
              value={email}
              onChange={e => { setEmail(e.target.value); setFieldError('') }}
              onBlur={() => setEmail(v => v.trim())}
              placeholder="admin@sanfreight.com" required autoFocus
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? 'forgot-email-error' : undefined} />
            {fieldError && <span className={styles.fieldError} id="forgot-email-error" role="alert">{fieldError}</span>}
            <button type="submit" className={styles.btn} disabled={loading}>
              {loading ? 'Sending…' : 'Send Reset Link'}
            </button>
          </>
        )}

        <p className={styles.forgotRow}>
          <Link className={styles.forgotLink} to="/login">Back to sign in</Link>
        </p>
      </form>
    </main>
  )
}
