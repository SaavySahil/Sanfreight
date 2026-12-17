import { useState, useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import client from '../api/client.js'
import { serverError } from '../lib/helpers.js'
import Icon from '../components/Icon.jsx'
import styles from './Login.module.css'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const [needs2fa, setNeeds2fa] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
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
  const emailRef = useRef(null)
  const passwordRef = useRef(null)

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
  useEffect(() => () => clearTimeout(slowTimer.current), [])

  // Changing email or password after the code step starts over, so a code
  // is never sent against different credentials than it was asked for.
  function reset2fa() {
    if (!needs2fa) return
    setNeeds2fa(false)
    setCode('')
    setNotice('')
  }

  function returnTo() {
    const from = location.state?.from
    if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('/login')) return from
    try {
      const saved = sessionStorage.getItem('sanfreight_return_to')
      if (saved) sessionStorage.removeItem('sanfreight_return_to')
      if (saved && saved.startsWith('/') && !saved.startsWith('/login')) return saved
    } catch { /* ignore */ }
    return '/dashboard'
  }

  async function handleSubmit(e) {
    if (e) e.preventDefault()
    if (loading) return
    setError('')
    setNotice('')
    const trimmed = email.trim()
    const errs = {}
    if (!trimmed) errs.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) errs.email = 'Enter a valid email address'
    if (!password) errs.password = 'Password is required'
    if (needs2fa && !/^\d{6}$/.test(code.trim())) {
      errs.code = 'Enter the 6-digit code from your authenticator app'
    }
    setFieldErrors(errs)
    if (errs.email) { emailRef.current?.focus(); return }
    if (errs.password) { passwordRef.current?.focus(); return }
    if (errs.code) { codeRef.current?.focus(); return }
    setEmail(trimmed)
    setLoading(true)
    slowTimer.current = setTimeout(() => setSlowHint(true), 5000)
    try {
      await login(trimmed, password, needs2fa ? code.trim() : undefined)
      navigate(returnTo(), { replace: true })
    } catch (err) {
      const serverCode = err.response?.data?.error
      if (err.response?.status === 401 && serverCode === '2fa_required') {
        setNeeds2fa(true)
        setCode('')
        setError('')
        setNotice('Enter the 6-digit code from your authenticator app to finish signing in.')
      } else if (needs2fa && /code|2fa|totp/i.test(String(serverCode || ''))) {
        setFieldErrors({ code: 'That code is not correct. Check your authenticator app and try again.' })
        setCode('')
        codeRef.current?.focus()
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
      <form className={styles.card} onSubmit={handleSubmit} noValidate aria-busy={loading}>
        <div className={styles.logoWrapper}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.logo} />
        </div>
        <h1 className="visually-hidden">Sign in to Sanfreight Admin</h1>

        {notice && <div className={styles.notice} role="status">{notice}</div>}
        {error && <div className={styles.error} role="alert">{error}</div>}

        <fieldset disabled={loading}>
          <label className={styles.label} htmlFor="login-email">Email</label>
          <input id="login-email" ref={emailRef}
            className={`${styles.input} ${fieldErrors.email ? styles.inputError : ''}`}
            type="email" autoComplete="email" inputMode="email"
            autoCapitalize="none" autoCorrect="off" spellCheck="false"
            value={email}
            onChange={e => { setEmail(e.target.value); setFieldErrors(p => ({ ...p, email: '' })); reset2fa() }}
            onBlur={() => setEmail(v => v.trim())}
            placeholder="admin@sanfreight.com" required autoFocus
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'login-email-error' : undefined} />
          {fieldErrors.email && <span className={styles.fieldError} id="login-email-error" role="alert">{fieldErrors.email}</span>}

          <label className={styles.label} htmlFor="login-password">Password</label>
          <div className={styles.passwordWrap}>
            <input id="login-password" ref={passwordRef}
              className={`${styles.input} ${fieldErrors.password ? styles.inputError : ''}`}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password" value={password}
              onChange={e => { setPassword(e.target.value); setFieldErrors(p => ({ ...p, password: '' })); reset2fa() }}
              placeholder="••••••••" required
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? 'login-password-error' : undefined} />
            <button type="button" className={styles.showBtn}
              onMouseDown={e => e.preventDefault()}
              onClick={() => setShowPassword(v => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}>
              <Icon name={showPassword ? 'eyeOff' : 'eye'} size={20} />
            </button>
          </div>
          {fieldErrors.password && <span className={styles.fieldError} id="login-password-error" role="alert">{fieldErrors.password}</span>}

          {needs2fa && (
            <>
              <label className={styles.label} htmlFor="login-code">Authenticator code</label>
              <input id="login-code" ref={codeRef}
                className={`${styles.input} ${fieldErrors.code ? styles.inputError : ''}`}
                type="text"
                inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                value={code}
                onChange={e => { setCode(e.target.value.replace(/\D/g, '')); setFieldErrors(p => ({ ...p, code: '' })) }}
                placeholder="123456" required
                aria-invalid={Boolean(fieldErrors.code)}
                aria-describedby={fieldErrors.code ? 'login-code-error' : 'login-code-hint'} />
              {fieldErrors.code
                ? <span className={styles.fieldError} id="login-code-error" role="alert">{fieldErrors.code}</span>
                : (
                  <p className={styles.hint} id="login-code-hint">
                    Lost your authenticator app? Resetting your password will not remove
                    two-factor sign-in. Ask another admin for help, or contact the person
                    who manages this website.
                  </p>
                )}
            </>
          )}
        </fieldset>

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
