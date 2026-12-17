import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import client from '../api/client.js'
import { serverError } from '../lib/helpers.js'
import styles from './Login.module.css'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [needs2fa, setNeeds2fa] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(() => {
    try {
      const msg = sessionStorage.getItem('sanfreight_session_message')
      if (msg) sessionStorage.removeItem('sanfreight_session_message')
      return msg || ''
    } catch { return '' }
  })
  const [loading, setLoading] = useState(false)
  const [slowHint, setSlowHint] = useState(false)
  const slowTimer = useRef(null)
  const codeRef = useRef(null)

  useEffect(() => { client.get('/health').catch(() => {}) }, [])
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const msg = sessionStorage.getItem('sanfreight_session_message')
        if (msg) { sessionStorage.removeItem('sanfreight_session_message'); setNotice(msg) }
      } catch { /* ignore */ }
    }, 0)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => { if (needs2fa) codeRef.current?.focus() }, [needs2fa])

  async function handleSubmit(e) {
    if (e) e.preventDefault()
    setError('')
    setNotice('')
    if (!email.trim()) { setError('Email is required'); return }
    if (!/\S+@\S+\.\S+/.test(email)) { setError('Enter a valid email address'); return }
    if (!password) { setError('Password is required'); return }
    if (needs2fa && !/^\d{6}$/.test(code.trim())) {
      setError('Enter the 6-digit code from your authenticator app')
      return
    }
    setLoading(true)
    slowTimer.current = setTimeout(() => setSlowHint(true), 5000)
    try {
      await login(email.trim(), password, needs2fa ? code.trim() : undefined)
      navigate('/dashboard')
    } catch (err) {
      const serverCode = err.response?.data?.error
      if (err.response?.status === 401 && serverCode === '2fa_required') {
        setNeeds2fa(true)
        setCode('')
        setError('')
        setNotice('Enter the 6-digit code from your authenticator app to finish signing in.')
      } else if (needs2fa && /code|2fa|totp/i.test(String(serverCode || ''))) {
        setError('That code is not correct. Check your authenticator app and try again.')
        setCode('')
      } else {
        setError(serverError(err, 'Login failed. Please try again.'))
      }
    } finally {
      setLoading(false)
      clearTimeout(slowTimer.current)
      setSlowHint(false)
    }
  }

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={handleSubmit} noValidate>
        <div className={styles.logoWrapper}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.logo} />
        </div>
        <h1 className="visually-hidden">Sign in to Sanfreight Admin</h1>

        {notice && <div className={styles.notice} role="status">{notice}</div>}
        {error && <div className={styles.error} role="alert">{error}</div>}

        <label className={styles.label} htmlFor="login-email">Email</label>
        <input id="login-email" className={styles.input} type="email" autoComplete="email"
          value={email} onChange={e => setEmail(e.target.value)}
          placeholder="admin@sanfreight.com" required autoFocus />

        <label className={styles.label} htmlFor="login-password">Password</label>
        <input id="login-password" className={styles.input} type="password"
          autoComplete="current-password" value={password}
          onChange={e => setPassword(e.target.value)} placeholder="••••••••" required />

        {needs2fa && (
          <>
            <label className={styles.label} htmlFor="login-code">Authenticator code</label>
            <input id="login-code" ref={codeRef} className={styles.input} type="text"
              inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="123456" required />
          </>
        )}

        <button type="submit" className={styles.btn} disabled={loading}>
          {loading ? 'Signing in…' : needs2fa ? 'Verify and Sign In' : 'Sign In'}
        </button>

        <p className={styles.forgotRow}>
          <Link className={styles.forgotLink} to="/forgot-password">Forgot password?</Link>
        </p>

        {slowHint && (
          <p className={styles.slowHint} role="status">
            Server is warming up — this can take up to 30 seconds on first load.
          </p>
        )}
      </form>
    </main>
  )
}
