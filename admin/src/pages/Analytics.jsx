import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import client from '../api/client.js'
import { useToast } from '../context/ToastContext.jsx'
import { blobError, fmtDate, saveBlob, serverError } from '../lib/helpers.js'
import styles from './Analytics.module.css'
import admin from './Admin.module.css'

const RANGES = [7, 30, 90]

function TrendChart({ series }) {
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
  const labelEvery = Math.ceil(series.length / 7)

  return (
    <svg className={styles.chart} viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Page views trend, highest day ${max} views`}>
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
        return (
          <rect key={d.date || i} x={points[i][0] - barW / 2} y={PAD + innerH - h}
            width={barW} height={Math.max(h, 1)} rx="2" className={styles.bar}>
            <title>{fmtDate(d.date)}: {Number(d.views) || 0} views</title>
          </rect>
        )
      })}
      <polygon points={area} className={styles.area} />
      <polyline points={line} className={styles.line} fill="none" />
      {series.map((d, i) => (i % labelEvery === 0 || i === series.length - 1) && (
        <text key={`x-${d.date || i}`} x={points[i][0]} y={H - 6} textAnchor="middle" className={styles.axisText}>
          {d.date ? new Date(`${String(d.date).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
        </text>
      ))}
    </svg>
  )
}

function RankList({ title, rows, labelKey }) {
  const max = Math.max(1, ...rows.map(r => Number(r.views) || 0))
  return (
    <section className={styles.panel} aria-label={title}>
      <h2 className={styles.panelTitle}>{title}</h2>
      {rows.length === 0 ? (
        <p className={styles.panelEmpty}>No data yet for this period.</p>
      ) : (
        <ol className={styles.rankList}>
          {rows.map((r, i) => (
            <li key={`${r[labelKey]}-${i}`} className={styles.rankRow}>
              <span className={styles.rankLabel} title={r[labelKey] || 'Direct / unknown'}>
                {r[labelKey] || 'Direct / unknown'}
              </span>
              <span className={styles.rankBarTrack} aria-hidden="true">
                <span className={styles.rankBar} style={{ width: `${((Number(r.views) || 0) / max) * 100}%` }} />
              </span>
              <span className={styles.rankValue}>{(Number(r.views) || 0).toLocaleString('en-IN')}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export default function Analytics() {
  const addToast = useToast()
  const [days, setDays] = useState(30)
  const [exporting, setExporting] = useState(false)

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-analytics', days],
    queryFn: () => client.get('/api/admin/analytics', { params: { days } }).then(r => r.data || {}),
    retry: false,
  })

  const series = useMemo(
    () => (Array.isArray(data?.series) ? data.series : []),
    [data],
  )
  const total = Number(data?.total ?? series.reduce((n, d) => n + (Number(d.views) || 0), 0)) || 0
  const topPaths = Array.isArray(data?.top_paths) ? data.top_paths : []
  const referrers = Array.isArray(data?.referrers) ? data.referrers : []
  const hasData = series.some(d => Number(d.views) > 0)

  async function exportCsv() {
    setExporting(true)
    try {
      const res = await client.get('/api/admin/analytics/export.csv', {
        params: { days },
        responseType: 'blob',
      })
      saveBlob(res.data, `analytics-${days}-days.csv`)
    } catch (err) {
      addToast(await blobError(err, 'Could not export analytics.'), 'error')
    } finally { setExporting(false) }
  }

  return (
    <div>
      <div className={admin.headRow}>
        <h1 className={admin.heading}>Analytics</h1>
        <button type="button" className={admin.secondaryBtn} onClick={exportCsv} disabled={exporting}>
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>

      <div className={admin.toolbar}>
        <div className={admin.filterRow} role="group" aria-label="Date range">
          {RANGES.map(d => (
            <button key={d} type="button" aria-pressed={days === d}
              className={`${admin.filterBtn} ${days === d ? admin.filterBtnActive : ''}`}
              onClick={() => setDays(d)}>
              Last {d} days
            </button>
          ))}
        </div>
        {!isLoading && !error && (
          <span className={admin.hint}>
            {total.toLocaleString('en-IN')} page view{total === 1 ? '' : 's'} in the last {days} days
          </span>
        )}
      </div>

      {error && (
        <div className={admin.errorBox} role="alert">
          <span>{serverError(error, 'Could not load analytics.')}</span>
          <button type="button" onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? (
        <p className={admin.empty} role="status">Loading analytics…</p>
      ) : !error && (
        <>
          <section className={styles.chartCard} aria-label="Page views">
            <div className={styles.chartHead}>
              <h2 className={styles.panelTitle}>Page views</h2>
              <span className={styles.total}>{total.toLocaleString('en-IN')}</span>
            </div>
            {hasData ? <TrendChart series={series} /> : (
              <p className={styles.panelEmpty}>
                No page views recorded in the last {days} days yet.
                Views will appear here once visitors browse the website.
              </p>
            )}
            {hasData && (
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
            <RankList title="Top pages" rows={topPaths} labelKey="path" />
            <RankList title="Referrers" rows={referrers} labelKey="referrer" />
          </div>
        </>
      )}
    </div>
  )
}
