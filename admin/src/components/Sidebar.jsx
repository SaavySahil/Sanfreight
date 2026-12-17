import { NavLink, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext.jsx'
import client from '../api/client.js'
import { WEBSITE } from '../lib/helpers.js'
import styles from './Sidebar.module.css'

const NAV = [
  { to: '/dashboard',    label: 'Dashboard' },
  { to: '/articles',     label: 'Blog Articles' },
  { to: '/jobs',         label: 'Jobs' },
  { to: '/applications', label: 'Applications', badgeKey: 'new_applications' },
  { to: '/enquiries',    label: 'Enquiries', badgeKey: 'new_enquiries' },
  { to: '/content',      label: 'Website Content' },
  { to: '/media',        label: 'Media Library' },
]

const ADMIN_NAV = [
  { to: '/users',           label: 'Users' },
  { to: '/audit-log',       label: 'Audit Log' },
  { to: '/change-password', label: 'Change Password' },
]

export default function Sidebar({ onClose }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const isAdmin = !user?.role || user.role === 'admin'

  // New-item badges; silently absent until the stats endpoint exists.
  const { data: stats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => client.get('/api/admin/dashboard/stats').then(r => r.data),
    retry: false,
    staleTime: 60_000,
  })

  function handleLogout() {
    logout()
    navigate('/login')
  }

  const renderLink = ({ to, label, badgeKey }) => {
    const badge = badgeKey ? Number(stats?.[badgeKey]) : 0
    return (
      <NavLink
        key={to}
        to={to}
        onClick={() => onClose?.()}
        className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
      >
        <span className={styles.linkLabel}>{label}</span>
        {badge > 0 && <span className={styles.badge}>{badge}</span>}
      </NavLink>
    )
  }

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <div className={styles.brandTop}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.brandLogo} />
          {onClose && (
            <button className={styles.closeBtn} onClick={onClose} aria-label="Close menu">×</button>
          )}
        </div>
      </div>

      <nav className={styles.nav} aria-label="Main navigation">
        {NAV.map(renderLink)}
        <p className={styles.navSection}>Settings</p>
        {(isAdmin ? ADMIN_NAV : ADMIN_NAV.filter(n => n.to === '/change-password')).map(renderLink)}
        <a className={styles.link} href={WEBSITE} target="_blank" rel="noreferrer" onClick={() => onClose?.()}>
          <span className={styles.linkLabel}>View Website ↗</span>
        </a>
      </nav>

      <div className={styles.footer}>
        <p className={styles.userEmail}>{user?.name ? `${user.name} · ` : ''}{user?.email}</p>
        <button className={styles.logout} onClick={handleLogout}>Logout</button>
      </div>
    </aside>
  )
}
