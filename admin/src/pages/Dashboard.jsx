import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import { SkeletonCard } from '../components/Skeleton.jsx'
import { articleStatus, asArray, fmtDate, fmtDateTime, jobStatus, WEBSITE } from '../lib/helpers.js'
import styles from './Dashboard.module.css'

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function activityText(e) {
  if (typeof e === 'string') return e
  const what = e.action || e.message || e.description || e.event || e.summary || 'Activity'
  const who = e.user_name || e.actor || e.user_email || e.email || e.created_by
  const target = e.entity_title || e.target || e.title
  return [who, what, target].filter(Boolean).join(' · ')
}

export default function Dashboard() {
  // Extended stats when the backend provides them; every key is optional.
  const stats = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => client.get('/api/admin/stats').then(r => r.data),
    retry: false,
    staleTime: 60_000,
  })
  const s = stats.data || {}

  // Fallback counts from the list endpoints (always available).
  const jobs = useQuery({
    queryKey: ['admin-jobs', 'live'],
    queryFn: () => client.get('/api/admin/jobs').then(r => asArray(r.data)),
  })
  const articles = useQuery({
    queryKey: ['admin-articles', 'live'],
    queryFn: () => client.get('/api/admin/articles').then(r => asArray(r.data)),
  })
  const applications = useQuery({
    queryKey: ['admin-applications', ''],
    queryFn: () => client.get('/api/admin/applications').then(r => asArray(r.data)),
  })
  const enquiries = useQuery({
    queryKey: ['admin-enquiries'],
    queryFn: () => client.get('/api/admin/enquiries').then(r => asArray(r.data)),
    retry: false,
  })

  const draftCount = num(s.drafts ?? s.draft_articles ?? s.drafts_count)
    ?? (articles.data ? articles.data.filter(a => articleStatus(a) === 'draft').length : null)
  const scheduledCount = articles.data
    ? articles.data.filter(a => articleStatus(a) === 'scheduled').length
      + (jobs.data ? jobs.data.filter(j => jobStatus(j) === 'scheduled').length : 0)
    : null
  const newApplications = num(s.new_applications)
    ?? (applications.data ? applications.data.filter(a => a.status === 'new').length : null)
  const newEnquiries = num(s.new_enquiries)
    ?? (enquiries.data ? enquiries.data.filter(e => (e.status || 'new') === 'new').length : null)
  const totalViews = num(s.total_views ?? s.views ?? s.page_views)
  const activity = asArray(s.recent_activity ?? s.activity ?? [])

  const cards = [
    {
      label: 'Articles', to: '/articles', loading: articles.isLoading && !stats.data,
      value: num(s.articles ?? s.total_articles) ?? articles.data?.length,
      note: draftCount != null ? `${draftCount} draft${draftCount === 1 ? '' : 's'}${scheduledCount ? ` · ${scheduledCount} scheduled` : ''}` : null,
    },
    {
      label: 'Job Listings', to: '/jobs', loading: jobs.isLoading && !stats.data,
      value: num(s.jobs ?? s.total_jobs) ?? jobs.data?.length,
      note: jobs.data ? `${jobs.data.filter(j => jobStatus(j) === 'active').length} active` : null,
    },
    {
      label: 'Applications', to: '/applications', loading: applications.isLoading && !stats.data,
      value: num(s.applications ?? s.total_applications) ?? applications.data?.length,
      badge: newApplications > 0 ? `${newApplications} new` : null,
    },
    {
      label: 'Enquiries', to: '/enquiries', loading: enquiries.isLoading && !stats.data,
      value: num(s.enquiries ?? s.total_enquiries) ?? enquiries.data?.length,
      badge: newEnquiries > 0 ? `${newEnquiries} new` : null,
    },
  ]
  if (totalViews != null) {
    cards.push({ label: 'Total Views', to: '/analytics', value: totalViews.toLocaleString('en-IN'), loading: false })
  }

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Dashboard</h1>
        <a className={styles.viewBtn} href={WEBSITE} target="_blank" rel="noreferrer">View Website <span aria-hidden="true">↗</span></a>
      </div>

      <div className={styles.grid}>
        {cards.map(c => c.loading ? <SkeletonCard key={c.label} /> : (
          <Link key={c.label} to={c.to} className={styles.card}>
            <span className={styles.cardTop}>
              <span className={styles.count}>{c.value ?? '—'}</span>
              {c.badge && <span className={styles.newBadge}>{c.badge}</span>}
            </span>
            <span className={styles.cardLabel}>{c.label}</span>
            {c.note && <span className={styles.cardNote}>{c.note}</span>}
          </Link>
        ))}
      </div>

      <div className={styles.panels}>
        <section className={styles.panel} aria-label="Recent articles">
          <div className={styles.panelHead}>
            <h2 className={styles.sectionTitle}>Recent Articles</h2>
            <Link className={styles.panelLink} to="/articles">View all</Link>
          </div>
          {(articles.data || []).slice(0, 4).map(a => (
            <div className={styles.panelRow} key={a.id}>
              <span className={styles.panelRowMain}>
                <Link className={styles.panelRowTitle} to={`/articles/${a.id}/edit`}>{a.title}</Link>
                <span className={styles.panelRowSub}>{fmtDate(a.published_at || a.created_at)}{a.category ? ` · ${a.category}` : ''}</span>
              </span>
              <span className={styles.statusText}>{articleStatus(a)}</span>
            </div>
          ))}
          {articles.data && articles.data.length === 0 && <p className={styles.panelEmpty}>No articles yet. Create the first one from Quick Actions.</p>}
        </section>

        <section className={styles.panel} aria-label="Needs attention">
          <div className={styles.panelHead}>
            <h2 className={styles.sectionTitle}>Needs Attention</h2>
          </div>
          {[
            { label: 'New applications', sub: 'Waiting for review', count: newApplications, to: '/applications' },
            { label: 'New enquiries', sub: 'Waiting for a reply', count: newEnquiries, to: '/enquiries' },
            { label: 'Draft articles', sub: 'Not published yet', count: draftCount, to: '/articles' },
            { label: 'Scheduled items', sub: 'Set to publish later', count: scheduledCount, to: '/articles' },
          ].filter(i => i.count > 0).map(i => (
            <div className={styles.panelRow} key={i.label}>
              <span className={styles.panelRowMain}>
                <Link className={styles.panelRowTitle} to={i.to}>{i.label}</Link>
                <span className={styles.panelRowSub}>{i.sub}</span>
              </span>
              <span className={styles.attentionCount}>{i.count}</span>
            </div>
          ))}
          {![newApplications, newEnquiries, draftCount, scheduledCount].some(c => c > 0) && (
            <p className={styles.panelEmpty}>All caught up. Nothing new is waiting for review.</p>
          )}
        </section>
      </div>

      {activity.length > 0 && (
        <>
          <h2 className={styles.sectionTitle}>Recent Activity</h2>
          <div className={styles.activity}>
            {activity.slice(0, 10).map((e, i) => (
              <div key={e.id ?? i} className={styles.activityItem}>
                <span className={styles.activityText}>{activityText(e)}</span>
                <span className={styles.activityWhen}>
                  {fmtDateTime(e.created_at || e.timestamp || e.at || e.time)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className={styles.links}>
        <h2 className={styles.sectionTitle}>Quick Actions</h2>
        <div className={styles.btnRow}>
          <Link to="/articles/new" className={styles.action}>+ New Article</Link>
          <Link to="/jobs/new" className={styles.action}>+ New Job</Link>
          <Link to="/applications" className={styles.action}>Review Applications</Link>
          <Link to="/enquiries" className={styles.action}>Check Enquiries</Link>
        </div>
      </div>
    </div>
  )
}
