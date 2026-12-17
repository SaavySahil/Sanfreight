import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './Select.module.css'

/**
 * Clean custom dropdown replacing every native <select> in the admin.
 * Same clean UI: white surface, thin border, navy primary, radius 10.
 * Menu renders in a portal (never clipped by modals/drawers/tables),
 * flips up near the viewport bottom, full keyboard support
 * (arrows, Home/End, Enter/Space, Escape, Tab), typeahead search
 * appears automatically on long lists (>8 options).
 *
 * options: [{ value, label, hint? }]
 * onChange receives the value directly.
 * variant: 'input' (form field, full width) | 'compact' (toolbars)
 */
export default function Select({
  id, value, onChange, options = [], placeholder = 'Select…',
  disabled = false, variant = 'input', ariaLabel, ariaDescribedBy,
  style, wrapperStyle, searchable, className,
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const [pos, setPos] = useState(null)
  const btnRef = useRef(null)
  const menuRef = useRef(null)
  const searchRef = useRef(null)
  const listId = useId()
  const showSearch = searchable ?? options.length > 8

  const selected = options.find(o => String(o.value) === String(value))
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(o => o.label.toLowerCase().includes(q))
  }, [options, query])

  function place() {
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const width = Math.min(Math.max(r.width, 220), window.innerWidth - 16)
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    const estH = Math.min(340, 52 + visible.length * 42 + (showSearch ? 52 : 0))
    const below = window.innerHeight - r.bottom - 12
    const up = below < Math.min(estH, 220) && r.top > below
    setPos({
      left, width,
      top: up ? undefined : r.bottom + 6,
      bottom: up ? window.innerHeight - r.top + 6 : undefined,
      maxHeight: Math.max(160, up ? r.top - 16 : below),
    })
  }

  function openMenu() {
    if (disabled) return
    setQuery('')
    setActive(Math.max(0, options.findIndex(o => String(o.value) === String(value))))
    setOpen(true)
  }
  function closeMenu(refocus = true) {
    setOpen(false)
    if (refocus) btnRef.current?.focus()
  }
  function pick(opt) {
    onChange(opt.value)
    closeMenu()
  }

  useEffect(() => { if (open) place() }, [open, visible.length]) // eslint-disable-line
  useEffect(() => {
    if (open && pos && showSearch) searchRef.current?.focus()
  }, [open, pos, showSearch])
  useEffect(() => {
    if (!open) return undefined
    const onDoc = e => {
      if (!menuRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false)
    }
    const onMove = () => place()
    document.addEventListener('mousedown', onDoc)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open, showSearch]) // eslint-disable-line

  useEffect(() => {
    if (!open || active < 0) return
    menuRef.current?.querySelector(`[data-idx="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  function onKeyDown(e) {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault(); openMenu()
      }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); closeMenu() }
    else if (e.key === 'Tab') setOpen(false)
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(visible.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(visible.length - 1) }
    else if ((e.key === 'Enter' || (e.key === ' ' && !showSearch)) && visible[active]) {
      e.preventDefault(); pick(visible[active])
    }
  }

  return (
    <span className={`${styles.wrap} ${variant === 'compact' ? styles.compactWrap : ''} ${className || ''}`} style={wrapperStyle}>
      <button
        type="button" id={id} ref={btnRef} disabled={disabled}
        className={`${styles.btn} ${variant === 'compact' ? styles.compact : ''} ${open ? styles.open : ''}`}
        style={style}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
        aria-label={ariaLabel} aria-describedby={ariaDescribedBy}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className={selected ? styles.value : styles.placeholder}>
          {selected ? selected.label : placeholder}
        </span>
        <svg className={`${styles.chev} ${open ? styles.chevUp : ''}`} width="16" height="16"
          viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && pos && createPortal(
        <div ref={menuRef} className={styles.menu} role="listbox" id={listId}
          aria-label={ariaLabel || placeholder}
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}
          onKeyDown={onKeyDown}>
          {showSearch && (
            <div className={styles.searchRow}>
              <input ref={searchRef} type="search" className={styles.searchInput}
                placeholder="Search…" aria-label="Search options" value={query}
                onChange={e => { setQuery(e.target.value); setActive(0) }} />
            </div>
          )}
          <div className={styles.list}>
            {visible.map((opt, i) => {
              const isSel = String(opt.value) === String(value)
              return (
                <button key={String(opt.value)} type="button" role="option" data-idx={i}
                  aria-selected={isSel} tabIndex={-1}
                  className={`${styles.option} ${i === active ? styles.active : ''} ${isSel ? styles.selected : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(opt)}>
                  <span className={styles.optText}>
                    <span>{opt.label}</span>
                    {opt.hint && <span className={styles.hint}>{opt.hint}</span>}
                  </span>
                  {isSel && (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  )}
                </button>
              )
            })}
            {visible.length === 0 && <p className={styles.empty}>No matches</p>}
          </div>
        </div>,
        document.body,
      )}
    </span>
  )
}
