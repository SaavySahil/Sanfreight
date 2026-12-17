import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import { Skeleton } from '../components/Skeleton.jsx'
import { fmtDateTime, serverError } from '../lib/helpers.js'
import styles from './Calendar.module.css'
import admin from './Admin.module.css'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const PAGE_SIZE = 25
const CELL_CAP = 3

function monthKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function isJob(item) {
  return String(item.type || '').toLowerCase().includes('job')
}
function editPath(item) {
  return isJob(item) ? `/jobs/${item.id}/edit` : `/articles/${item.id}/edit`
}
function typeLabel(item) {
  return isJob(item) ? 'Job' : 'Article'
}

export default function Calendar() {
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [page, setPage] = useState(1)
  const [expandedDay, setExpandedDay] = useState(null)
  const month = monthKey(cursor)

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-calendar', month],
    queryFn: () => client.get('/api/admin/calendar', { params: { month } }).then(r => r.data || {}),
    retry: false,
    placeholderData: keepPreviousData,
  })
  const hasData = data !== undefined
  const updating = isFetching && !isLoading
  const items = Array.isArray(data?.items) ? data.items : []

  const byDay = useMemo(() => {
    const map = new Map()
    for (const item of items) {
      const d = new Date(item.date)
      if (Number.isNaN(d.getTime())) continue
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(item)
    }
    return map
  }, [items])

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => new Date(a.date) - new Date(b.date)),
    [items],
  )
  const pageCount = Math.max(1, Math.ceil(sortedItems.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pageRows = sortedItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const year = cursor.getFullYear()
  const mon = cursor.getMonth()
  const firstWeekday = (new Date(year, mon, 1).getDay() + 6) % 7 // Monday = 0
  const daysInMonth = new Date(year, mon + 1, 0).getDate()
  const today = new Date()
  const cells = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const title = cursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  const move = (delta) => {
    setCursor(new Date(year, mon + delta, 1))
    setPage(1)
    setExpandedDay(null)
  }
  const goToday = () => {
    setCursor(new Date(today.getFullYear(), today.getMonth(), 1))
    setPage(1)
    setExpandedDay(null)
  }
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === mon

  return (
    <div>
      <div className={admin.headRow}>
        <h1 className={admin.heading}>Calendar</h1>
        <div className={styles.monthNav}>
          <button type="button" className={admin.secondaryBtn} onClick={() => move(-1)}
            style={{ minHeight: 42 }} aria-label="Previous month">‹ Prev</button>
          <button type="button" className={admin.secondaryBtn} onClick={goToday}
            style={{ minHeight: 42 }} disabled={isCurrentMonth} aria-current={isCurrentMonth ? 'date' : undefined}>
            Today
          </button>
          <button type="button" className={admin.secondaryBtn} onClick={() => move(1)}
            style={{ minHeight: 42 }} aria-label="Next month">Next ›</button>
        </div>
      </div>

      <h2 className={styles.monthTitle} aria-live="polite">{title}</h2>
      <p className={styles.sub}>
        Scheduled articles and jobs. Select an item to edit it.
        {!isLoading && hasData && (
          <> {updating ? 'Updating…' : `${items.length} item${items.length === 1 ? '' : 's'} this month.`}</>
        )}
      </p>

      {error && (
        <div className={admin.errorBox} role="alert">
          <span>
            {hasData
              ? `Could not refresh the calendar. Showing the last loaded month. ${serverError(error, '')}`
              : serverError(error, 'Could not load the calendar.')}
          </span>
          <button type="button" onClick={() => refetch()} disabled={isFetching} style={{ minHeight: 40 }}>
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {isLoading ? (
        <div aria-busy="true" aria-label="Loading calendar">
          <span className="visually-hidden" role="status">Loading calendar…</span>
          <div className={styles.grid} aria-hidden="true">
            {WEEKDAYS.map(d => <div key={d} className={styles.weekday}>{d}</div>)}
            {Array.from({ length: 35 }).map((_, i) => (
              <div key={i} className={styles.cell}>
                <Skeleton height="12px" width="18px" radius="4px" />
                {i % 4 === 0 && <div style={{ marginTop: 6 }}><Skeleton height="22px" width="90%" radius="6px" /></div>}
              </div>
            ))}
          </div>
        </div>
      ) : hasData && (
        <div aria-busy={updating} style={updating ? { opacity: 0.55, transition: 'opacity .15s' } : undefined}>
          <div className={styles.grid} role="grid" aria-label={`Scheduled items in ${title}`}>
            {WEEKDAYS.map(d => (
              <div key={d} className={styles.weekday} role="columnheader">{d}</div>
            ))}
            {cells.map((day, i) => {
              if (!day) return <div key={`empty-${i}`} className={`${styles.cell} ${styles.cellEmpty}`} aria-hidden="true" />
              const dayItems = byDay.get(`${year}-${mon}-${day}`) || []
              const isToday = isCurrentMonth && today.getDate() === day
              const expanded = expandedDay === day
              const shown = expanded ? dayItems : dayItems.slice(0, CELL_CAP)
              const hiddenCount = dayItems.length - shown.length
              return (
                <div key={day} role="gridcell"
                  aria-label={`${day} ${title}${dayItems.length ? `, ${dayItems.length} scheduled` : ''}${isToday ? ', today' : ''}`}
                  className={`${styles.cell} ${isToday ? styles.cellToday : ''}`}>
                  <span className={styles.dayNum}>
                    {day}{isToday && <span className="visually-hidden"> (today)</span>}
                  </span>
                  {shown.map(item => (
                    <Link key={`${item.type}-${item.id}`} to={editPath(item)}
                      className={`${styles.item} ${isJob(item) ? styles.itemJob : styles.itemArticle}`}
                      title={`${item.title} (${typeLabel(item)})`}
                      aria-label={`Edit ${typeLabel(item).toLowerCase()} "${item.title}"`}>
                      <span className={styles.itemTitle}>{item.title}</span>
                      <span className={styles.itemMeta}>
                        {typeLabel(item)}
                        {item.status ? ` · ${item.status}` : ''}
                      </span>
                    </Link>
                  ))}
                  {hiddenCount > 0 && (
                    <button type="button" className={styles.moreBtn}
                      onClick={() => setExpandedDay(day)}
                      aria-expanded={false}
                      aria-label={`Show ${hiddenCount} more scheduled item${hiddenCount === 1 ? '' : 's'} on ${day} ${title}`}>
                      +{hiddenCount} more
                    </button>
                  )}
                  {expanded && dayItems.length > CELL_CAP && (
                    <button type="button" className={styles.moreBtn}
                      onClick={() => setExpandedDay(null)} aria-expanded={true}>
                      Show less
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          {items.length === 0 && !error && (
            <div className={admin.empty} style={{ marginTop: 16 }}>
              <p>Nothing scheduled in {title}.</p>
              <div className={styles.emptyActions}>
                <Link to="/articles/new" className={admin.secondaryBtn}>New article</Link>
                <Link to="/jobs/new" className={admin.secondaryBtn}>New job</Link>
              </div>
            </div>
          )}

          {items.length > 0 && (
            <section className={styles.listCard} aria-label="Scheduled items this month">
              <h2 className={styles.listTitle}>This month</h2>
              {pageRows.map(item => (
                <div key={`row-${item.type}-${item.id}`} className={styles.listRow}>
                  <Link className={styles.listLink} to={editPath(item)}
                    aria-label={`Edit ${typeLabel(item).toLowerCase()} "${item.title}"`}>
                    {item.title}
                  </Link>
                  <span className={styles.listMeta}>
                    {typeLabel(item)}{' · '}{fmtDateTime(item.scheduled_at || item.published_at || item.date)}
                  </span>
                  {item.status && <StatusBadge value={item.status} />}
                </div>
              ))}
              <div className={styles.pagination}>
                <span role="status">
                  Showing {(safePage - 1) * PAGE_SIZE + 1} to {Math.min(safePage * PAGE_SIZE, sortedItems.length)} of {sortedItems.length}
                </span>
                <span className={styles.pageBtns}>
                  <button type="button" className={admin.secondaryBtn} style={{ minHeight: 40 }}
                    disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>Previous</button>
                  <span aria-live="polite">Page {safePage} of {pageCount}</span>
                  <button type="button" className={admin.secondaryBtn} style={{ minHeight: 40 }}
                    disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)}>Next</button>
                </span>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
