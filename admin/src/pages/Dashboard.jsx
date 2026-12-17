import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import Icon from '../components/Icon.jsx'
import { SkeletonCard } from '../components/Skeleton.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { articleStatus, asArray, fmtDate, fmtDateTime, jobStatus, WEBSITE } from '../lib/helpers.js'
import styles from './Dashboard.module.css'

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null }
function activityText(e) {
  if (typeof e === 'string') return e
  const what = e.action || e.message || e.description || e.event || e.summary || 'Activity'
  const who = e.user_name || e.actor || e.user_email || e.email || e.created_by
  const target = e.entity_title || e.target || e.title
  return [who, what, target].filter(Boolean).join(' · ')
}
const byDate = (a, b) => new Date(b.updated_at || b.created_at || b.published_at || 0)
  - new Date(a.updated_at || a.created_at || a.published_at || 0)

export default function Dashboard() {
  const stats = useQuery({ queryKey: ['dashboard-stats'], retry: false, staleTime: 60_000,
    queryFn: () => client.get('/api/admin/stats').then(r => r.data) })
  const s = stats.data || {}
  const jobs = useQuery({ queryKey: ['admin-jobs', 'live'],
    queryFn: () => client.get('/api/admin/jobs').then(r => asArray(r.data)) })
  const articles = useQuery({ queryKey: ['admin-articles', 'live'],
    queryFn: () => client.get('/api/admin/articles').then(r => asArray(r.data)) })
  const applications = useQuery({ queryKey: ['admin-applications', ''],
    queryFn: () => client.get('/api/admin/applications').then(r => asArray(r.data)) })
  const enquiries = useQuery({ queryKey: ['admin-enquiries'], retry: false,
    queryFn: () => client.get('/api/admin/enquiries').then(r => asArray(r.data)) })

  const draftCount = num(s.drafts ?? s.draft_articles ?? s.drafts_count)
    ?? (articles.data ? articles.data.filter(a => articleStatus(a) === 'draft').length : null)
  const publishedCount = articles.data
    ? articles.data.filter(a => articleStatus(a) === 'published').length : null
  const scheduledCount = articles.data
    ? articles.data.filter(a => articleStatus(a) === 'scheduled').length
      + (jobs.data ? jobs.data.filter(j => jobStatus(j) === 'scheduled').length : 0) : null
  const newApplications = num(s.new_applications)
    ?? (applications.data ? applications.data.filter(a => a.status === 'new').length : null)
  const newEnquiries = num(s.new_enquiries)
    ?? (enquiries.data ? enquiries.data.filter(e => (e.status || 'new') === 'new').length : null)
  const totalViews = num(s.total_views ?? s.views ?? s.page_views)
  const activity = asArray(s.recent_activity ?? s.activity ?? [])

  const cards = [
    { label: 'Articles', icon: 'article', tone: 'navy', to: '/articles',
      loading: articles.isLoading && !stats.data,
      value: num(s.articles ?? s.total_articles) ?? articles.data?.length,
      note: publishedCount != null ? `${publishedCount} published${draftCount ? ` · ${draftCount} draft${draftCount === 1 ? '' : 's'}` : ''}${scheduledCount ? ` · ${scheduledCount} scheduled` : ''}` : null },
    { label: 'Job Listings', icon: 'job', tone: 'yellow', to: '/jobs',
      loading: jobs.isLoading && !stats.data,
      value: num(s.jobs ?? s.total_jobs) ?? jobs.data?.length,
      note: jobs.data ? `${jobs.data.filter(j => jobStatus(j) === 'active').length} active on Career page` : null },
    { label: 'Applications', icon: 'applications', tone: 'green', to: '/applications',
      loading: applications.isLoading && !stats.data,
      value: num(s.applications ?? s.total_applications) ?? applications.data?.length,
      badge: newApplications > 0 ? `${newApplications} new` : null,
      note: newApplications > 0 ? 'Waiting for review' : 'All reviewed' },
    { label: 'Enquiries', icon: 'enquiries', tone: 'red', to: '/enquiries',
      loading: enquiries.isLoading && !stats.data,
      value: num(s.enquiries ?? s.total_enquiries) ?? enquiries.data?.length,
      badge: newEnquiries > 0 ? `${newEnquiries} new` : null,
      note: newEnquiries > 0 ? 'Waiting for a reply' : 'Inbox clear' },
  ]
  if (totalViews != null) cards.push({ label: 'Total Views', icon: 'eye', tone: 'navy',
    to: '/articles', value: totalViews.toLocaleString('en-IN'), loading: false, note: 'News and Career pages' })

  const recentArticles = [...(articles.data || [])].sort(byDate).slice(0, 5)
  const inbox = [
    ...(applications.data || []).map(a => ({ kind: 'Application', icon: 'applications',
      title: a.applicant_name || 'Applicant', sub: a.job_title || a.email,
      date: a.applied_at || a.created_at, to: '/applications', isNew: a.status === 'new' })),
    ...(enquiries.data || []).map(e => ({ kind: 'Enquiry', icon: 'enquiries',
      title: e.name || 'Enquiry', sub: e.subject || e.company || e.email,
      date: e.created_at, to: '/enquiries', isNew: (e.status || 'new') === 'new' })),
  ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 5)

  return (
    <div>
      <div className={styles.grid}>
        {cards.map(c => c.loading ? <SkeletonCard key={c.label} /> : (
          <Link key={c.label} to={c.to} className={`${styles.card} ${styles[c.tone]}`}>
            <span className={styles.cardTop}>
              <span className={styles.cardIcon}><Icon name={c.icon} size={20} /></span>
              {c.badge && <span className={styles.newBadge}>{c.badge}</span>}
            </span>
            <span className={styles.count}>{c.value ?? '—'}</span>
            <span className={styles.cardLabel}>{c.label}</span>
            {c.note && <span className={styles.cardNote}>{c.note}</span>}
          </Link>
        ))}
      </div>

      <div className={styles.panels}>
        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <h2>Recent Articles</h2>
            <Link to="/articles" className={styles.panelLink}>View all <Icon name="chevron" size={13} /></Link>
          </div>
          {articles.isLoading && <p className={styles.panelEmpty}>Loading…</p>}
          {!articles.isLoading && recentArticles.length === 0 && (
            <div className={styles.panelEmpty}>
              <p>No articles yet.</p>
              <Link to="/articles/new" className={styles.emptyAction}>Write your first article</Link>
            </div>
          )}
          {recentArticles.map(a => (
            <Link key={a.id} to={`/articles/${a.id}/edit`} className={styles.panelRow}>
              <span className={styles.panelRowText}>
                <span className={styles.panelRowTitle}>{a.title || 'Untitled'}</span>
                <span className={styles.panelRowSub}>{fmtDate(a.published_at || a.updated_at || a.created_at)}{a.category ? ` · ${a.category}` : ''}</span>
              </span>
              <StatusBadge value={articleStatus(a)} />
            </Link>
          ))}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <h2>Inbox</h2>
            <span className={styles.panelHeadLinks}>
              <Link to="/applications" className={styles.panelLink}>Applications</Link>
              <Link to="/enquiries" className={styles.panelLink}>Enquiries</Link>
            </span>
          </div>
          {(applications.isLoading || enquiries.isLoading) && <p className={styles.panelEmpty}>Loading…</p>}
          {!applications.isLoading && !enquiries.isLoading && inbox.length === 0 && (
            <p className={styles.panelEmpty}>No applications or enquiries yet. New ones from the website will appear here.</p>
          )}
          {inbox.map((item, i) => (
            <Link key={i} to={item.to} className={styles.panelRow}>
              <span className={styles.inboxIcon}><Icon name={item.icon} size={16} /></span>
              <span className={styles.panelRowText}>
                <span className={styles.panelRowTitle}>{item.title}{item.isNew && <span className={styles.newDot} aria-label="New" />}</span>
                <span className={styles.panelRowSub}>{item.kind}{item.sub ? ` · ${item.sub}` : ''}</span>
              </span>
              <span className={styles.panelRowDate}>{fmtDate(item.date)}</span>
            </Link>
          ))}
        </section>
      </div>

      <div className={styles.bottomRow}>
        <section className={styles.panel}>
          <div className={styles.panelHead}><h2>Quick Actions</h2></div>
          <div className={styles.actionsGrid}>
            <Link to="/articles/new" className={styles.actionTile}><Icon name="article" size={19} /><span>New Article</span></Link>
            <Link to="/jobs/new" className={styles.actionTile}><Icon name="job" size={19} /><span>New Job</span></Link>
            <Link to="/applications" className={styles.actionTile}><Icon name="applications" size={19} /><span>Review Applications</span></Link>
            <Link to="/enquiries" className={styles.actionTile}><Icon name="enquiries" size={19} /><span>Check Enquiries</span></Link>
            <a href={WEBSITE} target="_blank" rel="noreferrer" className={styles.actionTile}><Icon name="globe" size={19} /><span>View Website</span></a>
            <Link to="/users" className={styles.actionTile}><Icon name="users" size={19} /><span>Manage Users</span></Link>
          </div>
        </section>

        {activity.length > 0 && (
          <section className={styles.panel}>
            <div className={styles.panelHead}>
              <h2>Recent Activity</h2>
              <Link to="/audit-log" className={styles.panelLink}>Audit log <Icon name="chevron" size={13} /></Link>
            </div>
            {activity.slice(0, 6).map((e, i) => (
              <div key={e.id ?? i} className={styles.activityItem}>
                <span className={styles.activityDot} />
                <span className={styles.panelRowText}>
                  <span className={styles.activityText}>{activityText(e)}</span>
                  <span className={styles.panelRowSub}>{fmtDateTime(e.created_at || e.timestamp || e.at || e.time)}</span>
                </span>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  )
}
