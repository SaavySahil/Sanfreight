import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import { fmtDateTime, serverError } from '../lib/helpers.js'
import styles from './Calendar.module.css'
import admin from './Admin.module.css'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function monthKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function editPath(item) {
  const type = String(item.type || '').toLowerCase()
  if (type.includes('job')) return `/jobs/${item.id}/edit`
  return `/articles/${item.id}/edit`
}

export default function Calendar() {
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const month = monthKey(cursor)

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-calendar', month],
    queryFn: () => client.get('/api/admin/calendar', { params: { month } }).then(r => r.data || {}),
    retry: false,
  })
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
  const move = (delta) => setCursor(new Date(year, mon + delta, 1))

  return (
    <div>
      <div className={admin.headRow}>
        <h1 className={admin.heading}>Calendar</h1>
        <div className={styles.monthNav}>
          <button type="button" className={admin.secondaryBtn} onClick={() => move(-1)}
            aria-label="Previous month">‹ Prev</button>
          <button type="button" className={admin.secondaryBtn}
            onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}>
            Today
          </button>
          <button type="button" className={admin.secondaryBtn} onClick={() => move(1)}
            aria-label="Next month">Next ›</button>
        </div>
      </div>

      <h2 className={styles.monthTitle} aria-live="polite">{title}</h2>
      <p className={styles.sub}>Scheduled articles and jobs. Select an item to edit it.</p>

      {error && (
        <div className={admin.errorBox} role="alert">
          <span>{serverError(error, 'Could not load the calendar.')}</span>
          <button type="button" onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? (
        <p className={admin.empty} role="status">Loading calendar…</p>
      ) : !error && (
        <>
          <div className={styles.grid} role="grid" aria-label={`Scheduled items in ${title}`}>
            {WEEKDAYS.map(d => (
              <div key={d} className={styles.weekday} role="columnheader">{d}</div>
            ))}
            {cells.map((day, i) => {
              if (!day) return <div key={`empty-${i}`} className={`${styles.cell} ${styles.cellEmpty}`} aria-hidden="true" />
              const dayItems = byDay.get(`${year}-${mon}-${day}`) || []
              const isToday = today.getFullYear() === year && today.getMonth() === mon && today.getDate() === day
              return (
                <div key={day} role="gridcell"
                  aria-label={`${day} ${title}${dayItems.length ? `, ${dayItems.length} scheduled` : ''}`}
                  className={`${styles.cell} ${isToday ? styles.cellToday : ''}`}>
                  <span className={styles.dayNum}>{day}</span>
                  {dayItems.map(item => (
                    <Link key={`${item.type}-${item.id}`} to={editPath(item)}
                      className={`${styles.item} ${String(item.type).toLowerCase().includes('job') ? styles.itemJob : styles.itemArticle}`}
                      title={`${item.title} — ${fmtDateTime(item.date)}`}>
                      <span className={styles.itemTitle}>{item.title}</span>
                      <span className={styles.itemMeta}>
                        {String(item.type || 'article').toLowerCase().includes('job') ? 'Job' : 'Article'}
                        {item.status ? ` · ${item.status}` : ''}
                      </span>
                    </Link>
                  ))}
                </div>
              )
            })}
          </div>

          {items.length === 0 && (
            <p className={admin.empty} style={{ marginTop: 16 }}>
              Nothing scheduled in {title}. Schedule an article or job and it will appear here.
            </p>
          )}

          {items.length > 0 && (
            <section className={styles.listCard} aria-label="Scheduled items this month">
              <h2 className={styles.listTitle}>This month</h2>
              {[...items]
                .sort((a, b) => new Date(a.date) - new Date(b.date))
                .map(item => (
                  <div key={`row-${item.type}-${item.id}`} className={styles.listRow}>
                    <Link className={styles.listLink} to={editPath(item)}>{item.title}</Link>
                    <span className={styles.listMeta}>
                      {String(item.type || 'article').toLowerCase().includes('job') ? 'Job' : 'Article'}
                      {' · '}{fmtDateTime(item.date)}
                    </span>
                    {item.status && <StatusBadge value={item.status} />}
                  </div>
                ))}
            </section>
          )}
        </>
      )}
    </div>
  )
}
