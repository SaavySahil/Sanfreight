import { useState } from 'react'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import { serverError } from '../lib/helpers.js'
import styles from './Login.module.css'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!/\S+@\S+\.\S+/.test(email.trim())) { setError('Enter a valid email address'); return }
    setLoading(true)
    try {
      await client.post('/api/auth/forgot-password', { email: email.trim() })
      setSent(true)
    } catch (err) {
      // Do not reveal whether the account exists on a 404-style reply.
      if (err.response?.status === 404) setSent(true)
      else setError(serverError(err, 'Could not send the reset link. Please try again.'))
    } finally { setLoading(false) }
  }

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={handleSubmit} noValidate>
        <div className={styles.logoWrapper}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.logo} />
        </div>
        <h1 className={styles.heading}>Forgot password</h1>
        <p className={styles.sub}>
          Enter your admin email and we will send you a link to set a new password.
        </p>

        {error && <div className={styles.error} role="alert">{error}</div>}
        {sent ? (
          <div className={styles.success} role="status">
            If an account exists for {email.trim()}, a password reset link is on its way.
            Please check your inbox (and spam folder).
          </div>
        ) : (
          <>
            <label className={styles.label} htmlFor="forgot-email">Email</label>
            <input id="forgot-email" className={styles.input} type="email" autoComplete="email"
              value={email} onChange={e => setEmail(e.target.value)}
              placeholder="admin@sanfreight.com" required autoFocus />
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
