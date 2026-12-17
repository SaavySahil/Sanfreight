import { useEffect, useRef, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext.jsx'
import client from '../api/client.js'
import { WEBSITE } from '../lib/helpers.js'
import ConfirmModal from './ConfirmModal.jsx'
import Icon from './Icon.jsx'
import styles from './Sidebar.module.css'

const NAV = [
  { to: '/dashboard',    label: 'Dashboard', icon: 'dashboard' },
  { to: '/calendar',     label: 'Calendar', icon: 'calendar' },
  { to: '/articles',     label: 'Blog Articles', icon: 'article' },
  { to: '/jobs',         label: 'Jobs', icon: 'job' },
  { to: '/applications', label: 'Applications', icon: 'applications', badgeKey: 'new_applications' },
  { to: '/enquiries',    label: 'Enquiries', icon: 'enquiries', badgeKey: 'new_enquiries' },
]

const ADMIN_NAV = [
  { to: '/users',           label: 'Users', icon: 'users' },
  { to: '/audit-log',       label: 'Audit Log', icon: 'audit' },
  { to: '/security',        label: 'Security', icon: 'key' },
]

export default function Sidebar({ onClose, collapsed = false, onToggleCollapse }) {
  const navRef = useRef(null)
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [])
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

  const renderLink = ({ to, label, icon, badgeKey }) => {
    const badge = badgeKey ? Number(stats?.[badgeKey]) : 0
    return (
      <NavLink
        key={to}
        to={to}
        onClick={() => onClose?.(false)}
        title={collapsed ? label : undefined}
        aria-label={badge > 0 ? `${label}, ${badge} new` : label}
        className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
      >
        <span className={styles.linkIcon} aria-hidden="true"><Icon name={icon} size={19} /></span>
        <span className={styles.linkLabel}>{label}</span>
        {badge > 0 && (
          <span className={styles.badge} aria-hidden="true">{badge > 99 ? '99+' : badge}</span>
        )}
      </NavLink>
    )
  }

  const identity = [user?.name, user?.email, roleLabel].filter(Boolean).join(' · ')
  const displayName = user?.name || user?.email?.split('@')[0] || 'Admin'
  const initials = displayName.split(/[\s._-]+/).filter(Boolean).slice(0, 2)
    .map(w => w[0].toUpperCase()).join('') || 'A'

  return (
    <aside className={`${styles.sidebar} ${collapsed ? styles.collapsed : ''}`}>
      <div className={styles.brand}>
        <div className={styles.brandTop}>
          <img src={collapsed ? '/favicon-192.png' : '/sanfreight-logo.webp'} alt="Sanfreight Logistics" className={styles.brandLogo} />
          {onClose && (
            <button type="button" className={styles.closeBtn} onClick={() => onClose(true)} aria-label="Close menu"><span aria-hidden="true">×</span></button>
          )}
        </div>
      </div>

      <nav ref={navRef} className={styles.nav} aria-label="Main navigation">
        {NAV.map(renderLink)}
        <p className={styles.navSection}>Settings</p>
        {(isAdmin ? ADMIN_NAV : ADMIN_NAV.filter(n => n.to === '/security')).map(renderLink)}
        <hr className={styles.navDivider} aria-hidden="true" />
        <a className={styles.link} href={WEBSITE} target="_blank" rel="noreferrer"
          onClick={() => onClose?.(false)} aria-label="View Website (opens in new tab)"
          title={collapsed ? 'View Website' : undefined}>
          <span className={styles.linkIcon} aria-hidden="true"><Icon name="external" size={19} /></span>
          <span className={styles.linkLabel}>
            View Website <span aria-hidden="true">↗</span>
            <span className="visually-hidden">(opens in new tab)</span>
          </span>
        </a>
      </nav>

      <div className={styles.footer}>
        {onToggleCollapse && (
          <button type="button" className={styles.collapseBtn} onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)'}>
            <Icon name={collapsed ? 'panelOpen' : 'panelClose'} size={19} strokeWidth={2.1} />
            {!collapsed && <span>Collapse</span>}
            {!collapsed && <kbd>Ctrl B</kbd>}
          </button>
        )}
        <div className={styles.accountRow} title={identity}>
          <span className={styles.avatar} aria-hidden="true">{initials}</span>
          {!collapsed && (
            <span className={styles.accountText}>
              <strong>{displayName}</strong>
              <small>{roleLabel}</small>
            </span>
          )}
          <button type="button" className={styles.logoutBtn} onClick={() => setConfirmLogout(true)}
            aria-label="Logout" title="Logout">
            <Icon name="logout" size={18} />
          </button>
        </div>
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
