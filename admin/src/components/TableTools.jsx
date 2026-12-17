import { useEffect, useMemo, useRef, useState } from 'react'
import styles from './TableTools.module.css'

function stored(key, fallback) {
  try {
    const v = localStorage.getItem(`sf-table-${key}`)
    return v == null ? fallback : JSON.parse(v)
  } catch { return fallback }
}
function store(key, value) {
  try { localStorage.setItem(`sf-table-${key}`, JSON.stringify(value)) } catch { /* ignore */ }
}

/** Sort + pagination + column visibility + density state for a table.
 *  Page size, density and hidden columns persist per table. */
export function useTable(key, defaultSort) {
  const [sort, setSort] = useState(defaultSort || null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSizeState] = useState(() => stored(`${key}-size`, 25))
  const [density, setDensityState] = useState(() => stored(`${key}-density`, 'comfortable'))
  const [hidden, setHiddenState] = useState(() => stored(`${key}-hidden`, []))

  const setPageSize = n => { setPageSizeState(n); store(`${key}-size`, n); setPage(1) }
  const setDensity = d => { setDensityState(d); store(`${key}-density`, d) }
  const toggleColumn = col => {
    setHiddenState(prev => {
      const next = prev.includes(col) ? prev.filter(c => c !== col) : [...prev, col]
      store(`${key}-hidden`, next)
      return next
    })
  }
  const toggleSort = col => {
    setPage(1)
    setSort(prev => {
      if (!prev || prev.key !== col) return { key: col, dir: 'asc' }
      if (prev.dir === 'asc') return { key: col, dir: 'desc' }
      return defaultSort || null
    })
  }
  const sortRows = (rows, accessors) => {
    if (!sort || !accessors[sort.key]) return rows
    const get = accessors[sort.key]
    const dir = sort.dir === 'desc' ? -1 : 1
    return [...rows].sort((a, b) => {
      const va = get(a), vb = get(b)
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir
      return String(va).localeCompare(String(vb), 'en', { numeric: true, sensitivity: 'base' }) * dir
    })
  }
  const paginate = rows => {
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
    const safePage = Math.min(page, pageCount)
    return {
      pageRows: rows.slice((safePage - 1) * pageSize, safePage * pageSize),
      pageCount, safePage,
    }
  }
  return {
    sort, toggleSort, sortRows, page, setPage, pageSize, setPageSize,
    density, setDensity, hidden, toggleColumn,
    isVisible: col => !hidden.includes(col), paginate,
  }
}

/** Sortable column header content with asc/desc indicator. */
export function SortLabel({ table, col, label }) {
  const active = table.sort?.key === col
  const arrow = active ? (table.sort.dir === 'asc' ? '↑' : '↓') : '↕'
  return (
    <button type="button" className={`${styles.sortBtn} ${active ? styles.sortActive : ''}`}
      onClick={() => table.toggleSort(col)}
      aria-label={`Sort by ${label}${active ? `, currently ${table.sort.dir === 'asc' ? 'ascending' : 'descending'}` : ''}`}>
      {label} <span aria-hidden="true" className={styles.arrow}>{arrow}</span>
    </button>
  )
}

export function ariaSort(table, col) {
  if (table.sort?.key !== col) return undefined
  return table.sort.dir === 'asc' ? 'ascending' : 'descending'
}

/** Columns visibility menu + density toggle, right-aligned table bar. */
export function TableBar({ table, columns }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const hideable = columns.filter(c => c.hideable)
  useEffect(() => {
    if (!open) return undefined
    function onDoc(e) { if (!ref.current?.contains(e.target)) setOpen(false) }
    function onKey(e) { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  return (
    <div className={styles.bar}>
      <div className={styles.density} role="group" aria-label="Row density">
        {['comfortable', 'compact'].map(d => (
          <button key={d} type="button" aria-pressed={table.density === d}
            className={`${styles.densityBtn} ${table.density === d ? styles.densityActive : ''}`}
            onClick={() => table.setDensity(d)}>
            {d === 'comfortable' ? 'Comfortable' : 'Compact'}
          </button>
        ))}
      </div>
      {hideable.length > 0 && (
        <div className={styles.columnsWrap} ref={ref}>
          <button type="button" className={styles.columnsBtn}
            aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(o => !o)}>
            Columns <span aria-hidden="true">▾</span>
          </button>
          {open && (
            <div className={styles.columnsMenu} role="group" aria-label="Show or hide columns">
              {hideable.map(c => (
                <label key={c.key} className={styles.columnItem}>
                  <input type="checkbox" checked={table.isVisible(c.key)}
                    onChange={() => table.toggleColumn(c.key)} />
                  {c.label}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function Pagination({ table, total, pageCount, safePage, noun = 'rows' }) {
  if (total === 0) return null
  const from = (safePage - 1) * table.pageSize + 1
  const to = Math.min(safePage * table.pageSize, total)
  return (
    <div className={styles.pagination}>
      <span role="status">Showing {from} to {to} of {total} {noun}</span>
      <span className={styles.pageControls}>
        <label className={styles.pageSizeLabel}>
          Rows per page
          <select className={styles.pageSize} value={table.pageSize}
            onChange={e => table.setPageSize(Number(e.target.value))}
            aria-label="Rows per page">
            {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <button type="button" className={styles.pageBtn} disabled={safePage <= 1}
          onClick={() => table.setPage(safePage - 1)}>Previous</button>
        <span aria-live="polite">Page {safePage} of {pageCount}</span>
        <button type="button" className={styles.pageBtn} disabled={safePage >= pageCount}
          onClick={() => table.setPage(safePage + 1)}>Next</button>
      </span>
    </div>
  )
}

export function useMemoRows(fn, deps) { return useMemo(fn, deps) }
