import { NavLink, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext.jsx'
import client from '../api/client.js'
import { WEBSITE } from '../lib/helpers.js'
import Icon from './Icon.jsx'
import styles from './Sidebar.module.css'

const SECTIONS = [
  { title: 'Overview', items: [{ to: '/dashboard', label: 'Dashboard', icon: 'dashboard' }] },
  { title: 'Content', items: [
    { to: '/articles', label: 'Blog Articles', icon: 'article' },
    { to: '/jobs', label: 'Jobs', icon: 'job' },
  ]},
  { title: 'Inbox', items: [
    { to: '/applications', label: 'Applications', icon: 'applications', badgeKey: 'new_applications' },
    { to: '/enquiries', label: 'Enquiries', icon: 'enquiries', badgeKey: 'new_enquiries' },
  ]},
]
const ADMIN_NAV = [
  { to: '/users', label: 'Users', icon: 'users' },
  { to: '/audit-log', label: 'Audit Log', icon: 'audit' },
  { to: '/change-password', label: 'Change Password', icon: 'key' },
]

function initials(user) {
  const parts = (user?.name || user?.email || 'A').trim().split(/[\s@._-]+/).filter(Boolean)
  return ((parts[0]?.[0] || 'A') + (parts[1]?.[0] || '')).toUpperCase()
}

export default function Sidebar({ onClose }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const isAdmin = !user?.role || user.role === 'admin'
  const { data: stats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => client.get('/api/admin/stats').then(r => r.data),
    retry: false, staleTime: 60_000,
  })
  const renderLink = ({ to, label, icon, badgeKey }) => {
    const badge = badgeKey ? Number(stats?.[badgeKey]) : 0
    return (
      <NavLink key={to} to={to} onClick={() => onClose?.()}
        className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}>
        <span className={styles.linkIcon}><Icon name={icon} size={18} /></span>
        <span className={styles.linkLabel}>{label}</span>
        {badge > 0 && <span className={styles.badge}>{badge}</span>}
      </NavLink>
    )
  }
  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <div className={styles.brandCard}>
          <img src="/sanfreight-logo.webp" alt="Sanfreight Logistics" className={styles.brandLogo} />
        </div>
        <span className={styles.brandTag}>Website CMS</span>
        {onClose && <button className={styles.closeBtn} onClick={onClose} aria-label="Close menu">×</button>}
      </div>
      <nav className={styles.nav} aria-label="Main navigation">
        {SECTIONS.map(section => (
          <div key={section.title} className={styles.navGroup}>
            <p className={styles.navSection}>{section.title}</p>
            {section.items.map(renderLink)}
          </div>
        ))}
        <div className={styles.navGroup}>
          <p className={styles.navSection}>Settings</p>
          {(isAdmin ? ADMIN_NAV : ADMIN_NAV.filter(n => n.to === '/change-password')).map(renderLink)}
          <a className={styles.link} href={WEBSITE} target="_blank" rel="noreferrer" onClick={() => onClose?.()}>
            <span className={styles.linkIcon}><Icon name="globe" size={18} /></span>
            <span className={styles.linkLabel}>View Website</span>
            <span className={styles.linkExt}><Icon name="external" size={13} /></span>
          </a>
        </div>
      </nav>
      <div className={styles.footer}>
        <div className={styles.userCard}>
          <span className={styles.avatar}>{initials(user)}</span>
          <span className={styles.userMeta}>
            <span className={styles.userName}>{user?.name || 'Administrator'}</span>
            <span className={styles.userEmail}>{user?.email}</span>
          </span>
          <button className={styles.logout} onClick={() => { logout(); navigate('/login') }}
            aria-label="Logout" title="Logout"><Icon name="logout" size={17} /></button>
        </div>
      </div>
    </aside>
  )
}
