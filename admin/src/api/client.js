import axios from 'axios'

const h = window.location.hostname
const fallbackAPI = (h === 'localhost' || h === '127.0.0.1')
    ? 'http://localhost:5000'
    : ''

export const API_BASE = import.meta.env.VITE_API_BASE || fallbackAPI


const client = axios.create({
  baseURL: API_BASE,
  timeout: 60000,
})

// Attach JWT token from localStorage
client.interceptors.request.use((config) => {
  const token = localStorage.getItem('sanfreight_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// Auto logout on 401
client.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url || ''
    // A wrong current password on change-password (or a failed login) is a
    // form error, not an expired session: do not log the user out for it.
    const isAuthForm = ['/api/auth/login', '/api/auth/change-password',
      '/api/auth/forgot-password', '/api/auth/reset-password', '/api/auth/2fa/']
      .some(p => url.includes(p))
    if (err.response?.status === 401 && !isAuthForm) {
      localStorage.removeItem('sanfreight_token')
      localStorage.removeItem('sanfreight_user')
      try {
        sessionStorage.setItem('sanfreight_session_message', 'Your session has expired. Please sign in again.')
        const here = window.location.pathname + window.location.search
        if (here && !here.startsWith('/login')) sessionStorage.setItem('sanfreight_return_to', here)
      } catch { /* ignore */ }
      if (window.location.pathname !== '/login') window.location.href = '/login'
    }
    return Promise.reject(err)
  },
)

export default client
