import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import { SkeletonCard } from '../components/Skeleton.jsx'
import { articleStatus, asArray, fmtDate, fmtDateTime, jobStatus, serverError, WEBSITE } from '../lib/helpers.js'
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

function recentFirst(items) {
  const when = x => new Date(x.updated_at || x.published_at || x.created_at || 0).getTime() || 0
  return [...items].sort((a, b) => when(b) - when(a))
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
  const scheduledArticles = articles.data
    ? articles.data.filter(a => articleStatus(a) === 'scheduled').length : null
  const scheduledJobs = jobs.data
    ? jobs.data.filter(j => jobStatus(j) === 'scheduled').length : null
  const newApplications = num(s.new_applications)
    ?? (applications.data ? applications.data.filter(a => a.status === 'new').length : null)
  const newEnquiries = num(s.new_enquiries)
    ?? (enquiries.data ? enquiries.data.filter(e => (e.status || 'new') === 'new').length : null)
  const totalViews = num(s.total_views ?? s.views ?? s.page_views)
  const activity = asArray(s.recent_activity ?? s.activity ?? [])

  const cards = [
    {
      label: 'Articles', to: '/articles', loading: articles.isLoading && !stats.data,
      error: articles.isError && !stats.data,
      value: num(s.articles ?? s.total_articles) ?? articles.data?.length,
      note: draftCount != null ? `${draftCount} draft${draftCount === 1 ? '' : 's'}${scheduledArticles ? ` · ${scheduledArticles} scheduled` : ''}` : null,
    },
    {
      label: 'Job Listings', to: '/jobs', loading: jobs.isLoading && !stats.data,
      error: jobs.isError && !stats.data,
      value: num(s.jobs ?? s.total_jobs) ?? jobs.data?.length,
      note: jobs.data ? `${jobs.data.filter(j => jobStatus(j) === 'active').length} active${scheduledJobs ? ` · ${scheduledJobs} scheduled` : ''}` : null,
    },
    {
      label: 'Applications',
      to: newApplications > 0 ? '/applications?status=new' : '/applications',
      loading: applications.isLoading && !stats.data,
      error: applications.isError && !stats.data,
      value: num(s.applications ?? s.total_applications) ?? applications.data?.length,
      badge: newApplications > 0 ? `${newApplications} new` : null,
    },
    {
      label: 'Enquiries',
      to: newEnquiries > 0 ? '/enquiries?status=new' : '/enquiries',
      loading: enquiries.isLoading && !stats.data,
      error: enquiries.isError && !stats.data,
      value: num(s.enquiries ?? s.total_enquiries) ?? enquiries.data?.length,
      badge: newEnquiries > 0 ? `${newEnquiries} new` : null,
    },
  ]
  if (totalViews != null) {
    cards.push({ label: 'Total Views', to: '/articles', value: totalViews.toLocaleString('en-IN'), loading: false })
  }

  const attention = [
    { label: 'New applications', sub: 'Waiting for review', count: newApplications, to: '/applications?status=new' },
    { label: 'New enquiries', sub: 'Waiting for a reply', count: newEnquiries, to: '/enquiries?status=new' },
    { label: 'Draft articles', sub: 'Not published yet', count: draftCount, to: '/articles?status=draft' },
    { label: 'Scheduled articles', sub: 'Set to publish later', count: scheduledArticles, to: '/articles?status=scheduled' },
    { label: 'Scheduled jobs', sub: 'Set to go live later', count: scheduledJobs, to: '/jobs?status=scheduled' },
  ]
  const attentionWaiting = attention.filter(i => i.count > 0)
  // "All caught up" is only true once every count actually loaded.
  const attentionLoading = attention.some(i => i.count == null)
    && [articles, jobs, applications, enquiries].some(q => q.isLoading)
  const attentionFailed = attention.some(i => i.count == null)
    && [articles, jobs, applications, enquiries].some(q => q.isError)
  const retryFailed = () => {
    ;[articles, jobs, applications, enquiries].forEach(q => { if (q.isError) q.refetch() })
  }

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Dashboard</h1>
        <a className={styles.viewBtn} href={WEBSITE} target="_blank" rel="noreferrer">View Website ↗</a>
      </div>

      <div className={styles.quickActions} aria-label="Quick actions">
        <Link to="/articles/new" className={`${styles.action} ${styles.actionPrimary}`}>+ New Article</Link>
        <Link to="/jobs/new" className={styles.action}>+ New Job</Link>
        <Link to={newApplications > 0 ? '/applications?status=new' : '/applications'} className={styles.action}>
          Review Applications{newApplications > 0 ? ` (${newApplications} new)` : ''}
        </Link>
        <Link to={newEnquiries > 0 ? '/enquiries?status=new' : '/enquiries'} className={styles.action}>
          Check Enquiries{newEnquiries > 0 ? ` (${newEnquiries} new)` : ''}
        </Link>
      </div>

      <div className={styles.grid}>
        {cards.map(c => c.loading ? <SkeletonCard key={c.label} /> : (
          <Link key={c.label} to={c.to} className={styles.card}
            aria-label={c.error ? `${c.label}: could not load` : undefined}>
            <span className={styles.cardTop}>
              <span className={styles.count}>{c.error ? '—' : c.value ?? '—'}</span>
              {c.badge && <span className={styles.newBadge}>{c.badge}</span>}
            </span>
            <span className={styles.cardLabel}>{c.label}</span>
            {c.error
              ? <span className={styles.cardError}>Could not load. Open to retry.</span>
              : c.note && <span className={styles.cardNote}>{c.note}</span>}
          </Link>
        ))}
      </div>

      <div className={styles.panels}>
        <section className={styles.panel} aria-label="Recent articles">
          <div className={styles.panelHead}>
            <h2 className={styles.sectionTitle}>Recent Articles</h2>
            <Link className={styles.panelLink} to="/articles">View all</Link>
          </div>
          {articles.isLoading && <p className={styles.panelEmpty} aria-live="polite">Loading articles…</p>}
          {articles.isError && !articles.data && (
            <div className={styles.panelError} role="alert">
              <span>{serverError(articles.error, 'Could not load articles.')}</span>
              <button type="button" className={styles.retryBtn} onClick={() => articles.refetch()}>Retry</button>
            </div>
          )}
          {recentFirst(articles.data || []).slice(0, 4).map(a => (
            <div className={styles.panelRow} key={a.id}>
              <span className={styles.panelRowMain}>
                <Link className={styles.panelRowTitle} to={`/articles/${a.id}/edit`}>{a.title}</Link>
                <span className={styles.panelRowSub}>
                  {a.updated_at ? `Updated ${fmtDate(a.updated_at)}` : fmtDate(a.published_at || a.created_at)}
                  {a.category ? ` · ${a.category}` : ''}
                </span>
              </span>
              <span className={styles.statusText}>{articleStatus(a)}</span>
            </div>
          ))}
          {articles.data && articles.data.length === 0 && (
            <div className={styles.panelEmpty}>
              <p>No articles yet.</p>
              <Link to="/articles/new" className={styles.emptyAction}>+ New Article</Link>
            </div>
          )}
        </section>

        <section className={styles.panel} aria-label="Needs attention">
          <div className={styles.panelHead}>
            <h2 className={styles.sectionTitle}>Needs Attention</h2>
          </div>
          {attentionWaiting.map(i => (
            <Link className={`${styles.panelRow} ${styles.attentionRow}`} key={i.label} to={i.to}
              aria-label={`${i.label}: ${i.count}. ${i.sub}`}>
              <span className={styles.panelRowMain}>
                <span className={styles.panelRowTitle}>{i.label}</span>
                <span className={styles.panelRowSub}>{i.sub}</span>
              </span>
              <span className={styles.attentionCount}>{i.count}</span>
            </Link>
          ))}
          {attentionWaiting.length === 0 && attentionLoading && (
            <p className={styles.panelEmpty} aria-live="polite">Checking what needs attention…</p>
          )}
          {attentionWaiting.length === 0 && !attentionLoading && attentionFailed && (
            <div className={styles.panelError} role="alert">
              <span>Could not check everything. Some counts did not load.</span>
              <button type="button" className={styles.retryBtn} onClick={retryFailed}>Retry</button>
            </div>
          )}
          {attentionWaiting.length === 0 && !attentionLoading && !attentionFailed && (
            <p className={styles.panelEmpty}>All caught up. Nothing new is waiting for review.</p>
          )}
          {attentionWaiting.length > 0 && attentionFailed && (
            <div className={styles.panelError} role="alert">
              <span>Some counts could not load, so this list may be incomplete.</span>
              <button type="button" className={styles.retryBtn} onClick={retryFailed}>Retry</button>
            </div>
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
    </div>
  )
}
