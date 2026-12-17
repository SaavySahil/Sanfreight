import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import client from '../api/client.js'

const AuthContext = createContext(null)
const WARN_MS = 5 * 60 * 1000

/** Decode a JWT payload without verifying (expiry display only). */
export function decodeJwtExp(token) {
  try {
    const part = String(token || '').split('.')[1]
    if (!part) return null
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'))
    const payload = JSON.parse(json)
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch { return null }
}

export function AuthProvider({ children }) {
  const navigate = useNavigate()
  const [token, setToken] = useState(() => localStorage.getItem('sanfreight_token'))
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('sanfreight_user')) } catch { return null }
  })
  const [sessionWarning, setSessionWarning] = useState(false)
  const [expiresAt, setExpiresAt] = useState(() => decodeJwtExp(localStorage.getItem('sanfreight_token')))
  const timers = useRef([])

  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = [] }

  const logout = useCallback((message) => {
    clearTimers()
    localStorage.removeItem('sanfreight_token')
    localStorage.removeItem('sanfreight_user')
    setToken(null)
    setUser(null)
    setSessionWarning(false)
    setExpiresAt(null)
    if (message) {
      try { sessionStorage.setItem('sanfreight_session_message', message) } catch { /* ignore */ }
      navigate('/login', { replace: true })
    }
  }, [navigate])

  // Session expiry: warn 5 minutes before the JWT exp, sign out at exp.
  useEffect(() => {
    clearTimers()
    setSessionWarning(false)
    if (!token) { setExpiresAt(null); return undefined }
    const exp = decodeJwtExp(token)
    setExpiresAt(exp)
    if (!exp) return undefined // opaque token: server 401 handling covers it
    const now = Date.now()
    if (exp <= now) {
      logout('Your session has expired. Please sign in again.')
      return undefined
    }
    const warnIn = exp - WARN_MS - now
    if (warnIn <= 0) setSessionWarning(true)
    else timers.current.push(setTimeout(() => setSessionWarning(true), warnIn))
    timers.current.push(setTimeout(
      () => logout('Your session has expired. Please sign in again.'),
      exp - now,
    ))
    return clearTimers
  }, [token, logout])

  async function login(email, password, code) {
    const body = { email, password }
    if (code) body.code = code
    const res = await client.post('/api/auth/login', body)
    const { token: tok, user: u } = res.data
    localStorage.setItem('sanfreight_token', tok)
    localStorage.setItem('sanfreight_user', JSON.stringify(u))
    setToken(tok)
    setUser(u)
    return res.data
  }

  /** Store a fresh token (e.g. returned by change-password). */
  function updateToken(tok) {
    if (!tok) return
    localStorage.setItem('sanfreight_token', tok)
    setToken(tok)
  }

  function updateUser(patch) {
    setUser(prev => {
      const next = { ...(prev || {}), ...patch }
      localStorage.setItem('sanfreight_user', JSON.stringify(next))
      return next
    })
  }

  const dismissSessionWarning = useCallback(() => setSessionWarning(false), [])

  return (
    <AuthContext.Provider value={{
      token, user, login, logout, updateToken, updateUser,
      sessionWarning, dismissSessionWarning, expiresAt,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
