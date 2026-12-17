import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import Sidebar from './Sidebar.jsx'
import Icon from './Icon.jsx'
import client from '../api/client.js'
import { asArray, WEBSITE } from '../lib/helpers.js'
import { useAuth } from '../context/AuthContext.jsx'
import styles from './Layout.module.css'

const TITLES = [
  [/^\/dashboard/, 'Dashboard', 'Overview of your website content'],
  [/^\/articles\/new/, 'New Article', 'Write and publish a news article'],
  [/^\/articles\/.+\/edit/, 'Edit Article', 'Update this news article'],
  [/^\/articles/, 'Blog Articles', 'News published on the website'],
  [/^\/jobs\/new/, 'New Job', 'Create a job opening'],
  [/^\/jobs\/.+\/edit/, 'Edit Job', 'Update this job opening'],
  [/^\/jobs/, 'Jobs', 'Openings shown on the Career page'],
  [/^\/applications/, 'Applications', 'Candidates who applied for jobs'],
  [/^\/enquiries/, 'Enquiries', 'Messages from the website contact form'],
  [/^\/users/, 'Users', 'People who can sign in to this CMS'],
  [/^\/audit-log/, 'Audit Log', 'Who changed what, and when'],
  [/^\/change-password/, 'Change Password', 'Update your sign-in password'],
]

function GlobalSearch() {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const boxRef = useRef(null)
  const navigate = useNavigate()
  const enabled = open && q.trim().length >= 2

  const articles = useQuery({ queryKey: ['admin-articles', 'live'], enabled,
    queryFn: () => client.get('/api/admin/articles').then(r => asArray(r.data)), staleTime: 60_000 })
  const jobs = useQuery({ queryKey: ['admin-jobs', 'live'], enabled,
    queryFn: () => client.get('/api/admin/jobs').then(r => asArray(r.data)), staleTime: 60_000 })
  const applications = useQuery({ queryKey: ['admin-applications', ''], enabled,
    queryFn: () => client.get('/api/admin/applications').then(r => asArray(r.data)), staleTime: 60_000 })
  const enquiries = useQuery({ queryKey: ['admin-enquiries'], enabled, retry: false,
    queryFn: () => client.get('/api/admin/enquiries').then(r => asArray(r.data)), staleTime: 60_000 })

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (needle.length < 2) return []
    const pick = (rows, label, icon, titleOf, subOf, toOf) => (rows || [])
      .filter(r => [titleOf(r), subOf(r)].join(' ').toLowerCase().includes(needle))
      .slice(0, 4).map(r => ({ label, icon, title: titleOf(r) || 'Untitled', sub: subOf(r), to: toOf(r) }))
    return [
      ...pick(articles.data, 'Article', 'article', a => a.title, a => a.category || a.slug, a => `/articles/${a.id}/edit`),
      ...pick(jobs.data, 'Job', 'job', j => j.title, j => j.location || j.department, j => `/jobs/${j.id}/edit`),
      ...pick(applications.data, 'Application', 'applications', a => a.applicant_name, a => a.job_title || a.email, () => '/applications'),
      ...pick(enquiries.data, 'Enquiry', 'enquiries', e => e.name, e => e.subject || e.company || e.email, () => '/enquiries'),
    ]
  }, [q, articles.data, jobs.data, applications.data, enquiries.data])

  useEffect(() => {
    const onDoc = e => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const loading = enabled && (articles.isLoading || jobs.isLoading || applications.isLoading)

  return (
    <div className={styles.searchWrap} ref={boxRef}>
      <span className={styles.searchIcon}><Icon name="search" size={16} /></span>
      <input className={styles.searchInput} value={q} placeholder="Search articles, jobs, people…"
        aria-label="Search CMS"
        onChange={e => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onKeyDown={e => {
          if (e.key === 'Escape') setOpen(false)
          if (e.key === 'Enter' && results[0]) { navigate(results[0].to); setOpen(false); setQ('') }
        }} />
      {open && q.trim().length >= 2 && (
        <div className={styles.searchMenu} role="listbox">
          {loading && <p className={styles.searchEmpty}>Searching…</p>}
          {!loading && results.length === 0 && <p className={styles.searchEmpty}>No matches for “{q.trim()}”</p>}
          {results.map((r, i) => (
            <button key={i} className={styles.searchItem}
              onClick={() => { navigate(r.to); setOpen(false); setQ('') }}>
              <span className={styles.searchItemIcon}><Icon name={r.icon} size={16} /></span>
              <span className={styles.searchItemText}>
                <span className={styles.searchItemTitle}>{r.title}</span>
                {r.sub && <span className={styles.searchItemSub}>{r.sub}</span>}
              </span>
              <span className={styles.searchItemKind}>{r.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function Layout() {
  const [isSidebarOpen, setSidebarOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [, title, sub] = TITLES.find(([re]) => re.test(pathname)) || [, 'Sanfreight CMS', '']
  const initials = (user?.name || user?.email || 'A').trim().split(/[\s@._-]+/).filter(Boolean)
    .slice(0, 2).map(p => p[0]).join('').toUpperCase()

  return (
    <div className={styles.shell}>
      <div className={`${styles.sidebarWrapper} ${isSidebarOpen ? styles.open : ''}`}>
        <div className={styles.overlay} onClick={() => setSidebarOpen(false)} />
        <Sidebar onClose={() => setSidebarOpen(false)} />
      </div>

      <div className={styles.mainCol}>
        <header className={styles.topbar}>
          <button className={styles.menuToggle} onClick={() => setSidebarOpen(true)} aria-label="Open menu">
            <Icon name="menu" size={20} />
          </button>
          <div className={styles.pageTitle}>
            <span className={styles.pageTitleMain}>{title}</span>
            {sub && <span className={styles.pageTitleSub}>{sub}</span>}
          </div>
          <GlobalSearch />
          <a className={styles.topBtnGhost} href={WEBSITE} target="_blank" rel="noreferrer">
            <Icon name="globe" size={16} /><span>Website</span>
          </a>
          <Link className={styles.topBtnPrimary} to="/articles/new">
            <Icon name="plus" size={16} /><span>New Article</span>
          </Link>
          <div className={styles.userMenuWrap}>
            <button className={styles.avatarBtn} onClick={() => setMenuOpen(v => !v)}
              aria-label="Account menu" aria-expanded={menuOpen}>{initials}</button>
            {menuOpen && (
              <div className={styles.userMenu}>
                <div className={styles.userMenuHead}>
                  <span className={styles.userMenuName}>{user?.name || 'Administrator'}</span>
                  <span className={styles.userMenuEmail}>{user?.email}</span>
                </div>
                <Link to="/change-password" onClick={() => setMenuOpen(false)}>Change password</Link>
                <button onClick={() => { logout(); navigate('/login') }}>Logout</button>
              </div>
            )}
          </div>
        </header>

        <main className={styles.main}>
          <div className={styles.contentContainer}><Outlet /></div>
        </main>
      </div>
    </div>
  )
}
