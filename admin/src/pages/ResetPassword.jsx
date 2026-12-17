import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import client from '../api/client.js'
import { serverError } from '../lib/helpers.js'
import styles from './Login.module.css'

export default function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!token) { setError('This reset link is missing its token. Please request a new link.'); return }
    if (next.length < 8) { setError('New password must be at least 8 characters'); return }
    if (next !== confirm) { setError('Passwords do not match'); return }
    setLoading(true)
    try {
      await client.post('/api/auth/reset-password', { token, new_password: next })
      setDone(true)
      setTimeout(() => navigate('/login'), 1800)
    } catch (err) {
      setError(serverError(err, 'Could not reset your password. The link may have expired.'))
    } finally { setLoading(false) }
  }

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={handleSubmit} noValidate>
        <div className={styles.logoWrapper}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.logo} />
        </div>
        <h1 className={styles.heading}>Set a new password</h1>
        <p className={styles.sub}>Choose a new password for your admin account.</p>

        {error && <div className={styles.error} role="alert">{error}</div>}
        {!token && !error && (
          <div className={styles.error} role="alert">
            This reset link is missing its token. Please request a new link.
          </div>
        )}

        {done ? (
          <div className={styles.success} role="status">
            Password updated. Taking you to sign in…
          </div>
        ) : (
          <>
            <label className={styles.label} htmlFor="reset-next">New password</label>
            <input id="reset-next" className={styles.input} type="password"
              autoComplete="new-password" value={next}
              onChange={e => setNext(e.target.value)} required autoFocus />
            <label className={styles.label} htmlFor="reset-confirm">Confirm new password</label>
            <input id="reset-confirm" className={styles.input} type="password"
              autoComplete="new-password" value={confirm}
              onChange={e => setConfirm(e.target.value)} required />
            <button type="submit" className={styles.btn} disabled={loading || !token}>
              {loading ? 'Updating…' : 'Set New Password'}
            </button>
          </>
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
