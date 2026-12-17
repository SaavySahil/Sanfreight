import { useEffect, useRef, useState } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import styles from './Layout.module.css'

function SessionWarning() {
  const { sessionWarning, dismissSessionWarning, expiresAt, logout } = useAuth()
  const stayRef = useRef(null)
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!sessionWarning) return undefined
    stayRef.current?.focus()
    const t = setInterval(() => setTick(n => n + 1), 30_000)
    return () => clearInterval(t)
  }, [sessionWarning])

  if (!sessionWarning) return null
  const mins = expiresAt ? Math.max(1, Math.ceil((expiresAt - Date.now()) / 60000)) : 5
  const at = expiresAt
    ? new Date(expiresAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : null
  return (
    <div className={styles.sessionOverlay}>
      <div className={styles.sessionModal} role="alertdialog" aria-modal="true"
        aria-labelledby="session-warning-title" aria-describedby="session-warning-msg">
        <h2 className={styles.sessionTitle} id="session-warning-title">Your session is about to expire</h2>
        <p className={styles.sessionMsg} id="session-warning-msg">
          You will be signed out in about {mins} minute{mins === 1 ? '' : 's'}{at ? ` (at ${at})` : ''}.
          Please save any work in progress. Staying signed in keeps this screen open,
          but the session still ends at that time and you will need to sign in again.
        </p>
        <div className={styles.sessionActions}>
          <button type="button" className={styles.sessionCancel}
            onClick={() => logout('You have been signed out.')}>
            Sign out now
          </button>
          <button type="button" ref={stayRef} className={styles.sessionStay}
            onClick={dismissSessionWarning}>
            Stay signed in
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Layout() {
  const [isSidebarOpen, setSidebarOpen] = useState(false)

  // Close the mobile drawer with Escape; lock body scroll while open.
  useEffect(() => {
    if (!isSidebarOpen) return undefined
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKey(e) { if (e.key === 'Escape') setSidebarOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKey)
    }
  }, [isSidebarOpen])

  return (
    <div className={styles.shell}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      {/* Mobile Header */}
      <header className={styles.mobileHeader}>
        <button
          type="button"
          className={styles.menuToggle}
          onClick={() => setSidebarOpen(true)}
          aria-label="Open menu"
          aria-expanded={isSidebarOpen}
        >
          <span aria-hidden="true">☰</span>
        </button>
        <span className={styles.mobileBrand}>Sanfreight Admin</span>
      </header>

      {/* Sidebar Overlay for Mobile */}
      <div
        className={`${styles.sidebarWrapper} ${isSidebarOpen ? styles.open : ''}`}
      >
        <div className={styles.overlay} onClick={() => setSidebarOpen(false)} aria-hidden="true" />
        <Sidebar onClose={() => setSidebarOpen(false)} />
      </div>

      <main className={styles.main} id="main-content" tabIndex={-1}>
        <div className={styles.contentContainer}>
          <Outlet />
        </div>
      </main>

      <SessionWarning />
    </div>
  )
}
