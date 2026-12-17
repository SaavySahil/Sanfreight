import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext.jsx'
import client from '../api/client.js'
import { WEBSITE } from '../lib/helpers.js'
import ConfirmModal from './ConfirmModal.jsx'
import styles from './Sidebar.module.css'

const NAV = [
  { to: '/dashboard',    label: 'Dashboard' },
  { to: '/analytics',    label: 'Analytics' },
  { to: '/calendar',     label: 'Calendar' },
  { to: '/articles',     label: 'Blog Articles' },
  { to: '/jobs',         label: 'Jobs' },
  { to: '/applications', label: 'Applications', badgeKey: 'new_applications' },
  { to: '/enquiries',    label: 'Enquiries', badgeKey: 'new_enquiries' },
]

const ADMIN_NAV = [
  { to: '/users',           label: 'Users' },
  { to: '/audit-log',       label: 'Audit Log' },
  { to: '/security',        label: 'Security' },
]

export default function Sidebar({ onClose }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const isAdmin = !user?.role || user.role === 'admin'
  const roleLabel = isAdmin ? 'Admin' : 'Editor'

  // New-item badges; silently absent until the stats endpoint exists.
  const { data: stats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => client.get('/api/admin/stats').then(r => r.data),
    retry: false,
    staleTime: 60_000,
  })

  function handleLogout() {
    setConfirmLogout(false)
    logout()
    navigate('/login')
  }

  const renderLink = ({ to, label, badgeKey }) => {
    const badge = badgeKey ? Number(stats?.[badgeKey]) : 0
    return (
      <NavLink
        key={to}
        to={to}
        onClick={() => onClose?.(false)}
        aria-label={badge > 0 ? `${label}, ${badge} new` : undefined}
        className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
      >
        <span className={styles.linkLabel}>{label}</span>
        {badge > 0 && (
          <span className={styles.badge} aria-hidden="true">{badge > 99 ? '99+' : badge}</span>
        )}
      </NavLink>
    )
  }

  const identity = [user?.name, user?.email, roleLabel].filter(Boolean).join(' · ')

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <div className={styles.brandTop}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.brandLogo} />
          {onClose && (
            <button type="button" className={styles.closeBtn} onClick={() => onClose(true)} aria-label="Close menu"><span aria-hidden="true">×</span></button>
          )}
        </div>
      </div>

      <nav className={styles.nav} aria-label="Main navigation">
        {NAV.map(renderLink)}
        <p className={styles.navSection}>Settings</p>
        {(isAdmin ? ADMIN_NAV : ADMIN_NAV.filter(n => n.to === '/security')).map(renderLink)}
        <hr className={styles.navDivider} aria-hidden="true" />
        <a className={styles.link} href={WEBSITE} target="_blank" rel="noreferrer"
          onClick={() => onClose?.(false)} aria-label="View Website (opens in new tab)">
          <span className={styles.linkLabel}>
            View Website <span aria-hidden="true">↗</span>
            <span className="visually-hidden">(opens in new tab)</span>
          </span>
        </a>
      </nav>

      <div className={styles.footer}>
        <p className={styles.userEmail} title={identity}>
          {user?.name ? `${user.name} · ` : ''}{user?.email}
        </p>
        <p className={styles.userRole} title={identity}>{roleLabel}</p>
        <button type="button" className={styles.logout} onClick={() => setConfirmLogout(true)}>Logout</button>
      </div>

      {confirmLogout && (
        <ConfirmModal
          title="Log out?"
          message="You will need to sign in again to use the admin panel. Any unsaved work on this screen will be lost."
          confirmLabel="Log out"
          tone="primary"
          onConfirm={handleLogout}
          onCancel={() => setConfirmLogout(false)}
        />
      )}
    </aside>
  )
}
