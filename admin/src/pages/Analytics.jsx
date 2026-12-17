import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import client from '../api/client.js'
import { Skeleton } from '../components/Skeleton.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { blobError, fmtDate, saveBlob, serverError } from '../lib/helpers.js'
import styles from './Analytics.module.css'
import admin from './Admin.module.css'

const RANGES = [7, 30, 90]

function pct(part, total) {
  if (!total) return '0%'
  const v = (part / total) * 100
  return `${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(1)}%`
}

function TrendChart({ series, picked, onPick }) {
  const max = Math.max(1, ...series.map(d => Number(d.views) || 0))
  const W = 720
  const H = 220
  const PAD = 28
  const innerW = W - PAD * 2
  const innerH = H - PAD * 2
  const step = series.length > 1 ? innerW / (series.length - 1) : innerW
  const points = series.map((d, i) => [
    PAD + (series.length > 1 ? i * step : innerW / 2),
    PAD + innerH - ((Number(d.views) || 0) / max) * innerH,
  ])
  const line = points.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')
  const area = `${PAD},${PAD + innerH} ${line} ${PAD + innerW},${PAD + innerH}`
  const barW = Math.max(2, Math.min(18, innerW / Math.max(series.length, 1) - 3))
  const hitW = Math.max(barW, innerW / Math.max(series.length, 1))
  const labelEvery = Math.ceil(series.length / 7)

  return (
    <svg className={styles.chart} viewBox={`0 0 ${W} ${H}`} role="group"
      aria-label={`Page views trend, highest day ${max} views. Select a day to see its exact views.`}>
      {[0, 0.5, 1].map(f => (
        <g key={f}>
          <line x1={PAD} x2={W - PAD} y1={PAD + innerH * (1 - f)} y2={PAD + innerH * (1 - f)}
            className={styles.gridLine} />
          <text x={PAD - 6} y={PAD + innerH * (1 - f) + 4} textAnchor="end" className={styles.axisText}>
            {Math.round(max * f)}
          </text>
        </g>
      ))}
      {series.map((d, i) => {
        const h = ((Number(d.views) || 0) / max) * innerH
        const views = Number(d.views) || 0
        return (
          <g key={d.date || i}>
            <rect x={points[i][0] - barW / 2} y={PAD + innerH - h}
              width={barW} height={Math.max(h, 1)} rx="2"
              className={`${styles.bar} ${picked === i ? styles.barPicked : ''}`} />
            {/* Wide invisible hit area so a day is easy to tap on a phone. */}
            <rect x={points[i][0] - hitW / 2} y={PAD} width={hitW} height={innerH}
              className={styles.hitArea} tabIndex={0} role="button"
              aria-label={`${fmtDate(d.date)}: ${views} view${views === 1 ? '' : 's'}`}
              aria-pressed={picked === i}
              onClick={() => onPick(i)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i) }
              }}>
              <title>{fmtDate(d.date)}: {views} views</title>
            </rect>
          </g>
        )
      })}
      <polygon points={area} className={styles.area} pointerEvents="none" />
      <polyline points={line} className={styles.line} fill="none" pointerEvents="none" />
      {picked != null && points[picked] && (
        <circle cx={points[picked][0]} cy={points[picked][1]} r="5"
          className={styles.pickedDot} pointerEvents="none" />
      )}
      {series.map((d, i) => (i % labelEvery === 0 || i === series.length - 1) && (
        <text key={`x-${d.date || i}`} x={points[i][0]} y={H - 6} textAnchor="middle" className={styles.axisText}>
          {d.date ? new Date(`${String(d.date).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
        </text>
      ))}
    </svg>
  )
}

function RankList({ title, rows, labelKey, total }) {
  const max = Math.max(1, ...rows.map(r => Number(r.views) || 0))
  const shareTotal = total || rows.reduce((n, r) => n + (Number(r.views) || 0), 0)
  const display = v => (!v || v === '(direct)' ? 'Direct / unknown' : v)
  return (
    <section className={styles.panel} aria-label={title}>
      <h2 className={styles.panelTitle}>{title}</h2>
      {rows.length === 0 ? (
        <p className={styles.panelEmpty}>No data yet for this period.</p>
      ) : (
        <ol className={styles.rankList}>
          {rows.map((r, i) => {
            const views = Number(r.views) || 0
            return (
              <li key={`${r[labelKey]}-${i}`} className={styles.rankRow}>
                <span className={styles.rankLabel} title={display(r[labelKey])}>
                  {display(r[labelKey])}
                </span>
                <span className={styles.rankBarTrack} aria-hidden="true">
                  <span className={styles.rankBar} style={{ width: `${(views / max) * 100}%` }} />
                </span>
                <span className={styles.rankValue}>
                  {views.toLocaleString('en-IN')}
                  <span className={styles.rankPct}> ({pct(views, shareTotal)})</span>
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

export default function Analytics() {
  const addToast = useToast()
  const [days, setDays] = useState(30)
  const [exporting, setExporting] = useState(false)
  const [picked, setPicked] = useState(null)

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-analytics', days],
    queryFn: () => client.get('/api/admin/analytics', { params: { days } }).then(r => r.data || {}),
    retry: false,
    placeholderData: keepPreviousData,
  })
  const hasData = data !== undefined
  const updating = isFetching && !isLoading

  const series = useMemo(
    () => (Array.isArray(data?.series) ? data.series : []),
    [data],
  )
  const total = Number(
    data?.total_views ?? data?.totals?.views ?? data?.total
    ?? series.reduce((n, d) => n + (Number(d.views) || 0), 0),
  ) || 0
  const topPaths = Array.isArray(data?.top_paths) ? data.top_paths : []
  const referrers = Array.isArray(data?.referrers) ? data.referrers : []
  const hasViews = series.some(d => Number(d.views) > 0)
  const pickedDay = picked != null ? series[picked] : null

  async function exportCsv() {
    setExporting(true)
    try {
      const res = await client.get('/api/admin/analytics/export.csv', {
        params: { days },
        responseType: 'blob',
      })
      saveBlob(res.data, `analytics-${days}-days.csv`)
      addToast(`Exported analytics for the last ${days} days`, 'success')
    } catch (err) {
      addToast(await blobError(err, 'Could not export analytics.'), 'error')
    } finally { setExporting(false) }
  }

  return (
    <div>
      <div className={admin.headRow}>
        <h1 className={admin.heading}>Analytics</h1>
        <button type="button" className={admin.secondaryBtn} onClick={exportCsv}
          disabled={exporting || isLoading}>
          {exporting ? 'Exporting…' : `Export CSV (last ${days} days)`}
        </button>
      </div>

      <div className={admin.toolbar}>
        <div className={admin.filterRow} role="group" aria-label="Date range">
          {RANGES.map(d => (
            <button key={d} type="button" aria-pressed={days === d}
              className={`${admin.filterBtn} ${days === d ? admin.filterBtnActive : ''}`}
              style={{ minHeight: 40 }}
              onClick={() => { setDays(d); setPicked(null) }}>
              Last {d} days
            </button>
          ))}
        </div>
        {!isLoading && hasData && (
          <span className={admin.hint} role="status" aria-live="polite">
            {updating
              ? 'Updating…'
              : `${total.toLocaleString('en-IN')} page view${total === 1 ? '' : 's'} in the last ${days} days`}
          </span>
        )}
      </div>

      {error && (
        <div className={admin.errorBox} role="alert">
          <span>
            {hasData
              ? `Could not refresh analytics. Showing the last loaded numbers. ${serverError(error, '')}`
              : serverError(error, 'Could not load analytics.')}
          </span>
          <button type="button" onClick={() => refetch()} disabled={isFetching} style={{ minHeight: 40 }}>
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {isLoading ? (
        <div aria-busy="true" aria-label="Loading analytics">
          <span className="visually-hidden" role="status">Loading analytics…</span>
          <section className={styles.chartCard}>
            <Skeleton height="18px" width="140px" radius="4px" />
            <div style={{ marginTop: 18 }}><Skeleton height="180px" width="100%" radius="6px" /></div>
          </section>
          <div className={styles.panels}>
            {[0, 1].map(i => (
              <section key={i} className={styles.panel}>
                <Skeleton height="16px" width="110px" radius="4px" />
                {[0, 1, 2, 3].map(j => (
                  <div key={j} style={{ marginTop: 14 }}>
                    <Skeleton height="14px" width="100%" radius="4px" />
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
      ) : hasData && (
        <div aria-busy={updating} style={updating ? { opacity: 0.55, transition: 'opacity .15s' } : undefined}>
          <section className={styles.chartCard} aria-label="Page views">
            <div className={styles.chartHead}>
              <h2 className={styles.panelTitle}>Page views</h2>
              <span className={styles.total}>{total.toLocaleString('en-IN')}</span>
            </div>
            {hasViews ? (
              <>
                <TrendChart series={series} picked={picked} onPick={setPicked} />
                <p className={styles.pickedText} role="status" aria-live="polite">
                  {pickedDay
                    ? `${fmtDate(pickedDay.date)}: ${(Number(pickedDay.views) || 0).toLocaleString('en-IN')} view${Number(pickedDay.views) === 1 ? '' : 's'} (${pct(Number(pickedDay.views) || 0, total)} of the last ${days} days)`
                    : 'Tap a day on the chart to see its exact views.'}
                </p>
              </>
            ) : !error && (
              <p className={styles.panelEmpty}>
                No page views recorded in the last {days} days yet.
                Views will appear here once visitors browse the website.
              </p>
            )}
            {hasViews && (
              <table className="visually-hidden">
                <caption>Page views by day, last {days} days</caption>
                <thead><tr><th scope="col">Date</th><th scope="col">Views</th></tr></thead>
                <tbody>
                  {series.map((d, i) => (
                    <tr key={d.date || i}><th scope="row">{fmtDate(d.date)}</th><td>{Number(d.views) || 0}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <div className={styles.panels}>
            <RankList title="Top pages" rows={topPaths} labelKey="path" total={total} />
            <RankList title="Referrers" rows={referrers} labelKey="referrer" total={total} />
          </div>
        </div>
      )}
    </div>
  )
}
