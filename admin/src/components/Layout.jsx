import { useEffect, useRef, useState } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import styles from './Layout.module.css'

function SessionWarning() {
  const { sessionWarning, dismissSessionWarning, expiresAt, logout } = useAuth()
  const stayRef = useRef(null)
  const modalRef = useRef(null)
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!sessionWarning) return undefined
    const previouslyFocused = document.activeElement
    stayRef.current?.focus()
    const t = setInterval(() => setTick(n => n + 1), 15_000)
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault()
        dismissSessionWarning()
      } else if (e.key === 'Tab' && modalRef.current) {
        const items = [...modalRef.current.querySelectorAll('button')].filter(el => !el.disabled)
        if (!items.length) return
        const first = items[0], last = items[items.length - 1]
        if (!modalRef.current.contains(document.activeElement)) {
          e.preventDefault(); (e.shiftKey ? last : first).focus()
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault(); last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault(); first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      clearInterval(t)
      document.removeEventListener('keydown', onKey, true)
      previouslyFocused?.focus?.()
    }
  }, [sessionWarning, dismissSessionWarning])

  if (!sessionWarning) return null
  const mins = expiresAt ? Math.max(1, Math.ceil((expiresAt - Date.now()) / 60000)) : 5
  const at = expiresAt
    ? new Date(expiresAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : null
  return (
    <div className={styles.sessionOverlay}>
      <div ref={modalRef} className={styles.sessionModal} role="alertdialog" aria-modal="true"
        aria-labelledby="session-warning-title" aria-describedby="session-warning-msg">
        <h2 className={styles.sessionTitle} id="session-warning-title">Your session is about to expire</h2>
        <p className={styles.sessionMsg} id="session-warning-msg">
          You will be signed out in about {mins} minute{mins === 1 ? '' : 's'}{at ? ` (at ${at})` : ''}.
          Please save any work in progress. Keeping working does not extend the session:
          it still ends at that time and you will need to sign in again. We will warn you
          once more in the final minute.
        </p>
        <div className={styles.sessionActions}>
          <button type="button" className={styles.sessionCancel}
            onClick={() => logout('You have been signed out.')}>
            Sign out now
          </button>
          <button type="button" ref={stayRef} className={styles.sessionStay}
            onClick={dismissSessionWarning}>
            Keep working
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Layout() {
  const [isSidebarOpen, setSidebarOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('sf-sidebar-collapsed') === '1' } catch { return false }
  })
  function toggleCollapse() {
    setCollapsed(v => {
      try { localStorage.setItem('sf-sidebar-collapsed', v ? '0' : '1') } catch { /* ignore */ }
      return !v
    })
  }
  // Ctrl/Cmd+B toggles the desktop sidebar, same as Leadvio CRM.
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b'
        && window.matchMedia('(min-width: 769px)').matches) {
        e.preventDefault(); toggleCollapse()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const toggleRef = useRef(null)
  const wrapperRef = useRef(null)

  function closeSidebar(restoreFocus = true) {
    setSidebarOpen(false)
    if (restoreFocus) toggleRef.current?.focus()
  }

  // Mobile drawer: trap focus inside, Escape closes, scroll locked,
  // focus returns to the menu button.
  useEffect(() => {
    if (!isSidebarOpen) return undefined
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusables = () => wrapperRef.current
      ? [...wrapperRef.current.querySelectorAll('a[href], button')].filter(el => !el.disabled && el.getClientRects().length > 0)
      : []
    focusables()[0]?.focus()
    function onKey(e) {
      if (document.querySelector('[role="alertdialog"], [role="dialog"]')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        setSidebarOpen(false)
        toggleRef.current?.focus()
      } else if (e.key === 'Tab') {
        const items = focusables()
        if (!items.length) return
        const first = items[0], last = items[items.length - 1]
        if (!wrapperRef.current?.contains(document.activeElement)) {
          e.preventDefault(); (e.shiftKey ? last : first).focus()
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault(); last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault(); first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKey, true)
    }
  }, [isSidebarOpen])

  return (
    <div className={styles.shell}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      {/* Mobile Header */}
      <header className={styles.mobileHeader}>
        <button
          type="button"
          ref={toggleRef}
          className={styles.menuToggle}
          onClick={() => setSidebarOpen(true)}
          aria-label="Open menu"
          aria-expanded={isSidebarOpen}
          aria-controls="admin-sidebar"
        >
          <span aria-hidden="true">☰</span>
        </button>
        <span className={styles.mobileBrand}>Sanfreight Admin</span>
      </header>

      {/* Sidebar Overlay for Mobile */}
      <div
        ref={wrapperRef}
        id="admin-sidebar"
        className={`${styles.sidebarWrapper} ${isSidebarOpen ? styles.open : ''} ${collapsed ? styles.collapsed : ''}`}
      >
        <div className={styles.overlay} onClick={() => closeSidebar(true)} aria-hidden="true" />
        <Sidebar onClose={closeSidebar} collapsed={collapsed} onToggleCollapse={toggleCollapse} />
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
