import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import styles from './RowMenu.module.css'

/** Compact "More" menu for list rows: secondary actions live here so
 *  the title column keeps its width. Fixed positioning so table
 *  overflow never clips it; flips up near the bottom of the screen. */
export default function RowMenu({ label = 'More actions', items }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const btnRef = useRef(null)
  const menuRef = useRef(null)

  function toggle() {
    if (open) { setOpen(false); return }
    const r = btnRef.current.getBoundingClientRect()
    const menuH = items.length * 44 + 12
    const up = r.bottom + menuH > window.innerHeight - 8 && r.top > menuH
    setPos({
      right: Math.max(8, window.innerWidth - r.right),
      top: up ? undefined : r.bottom + 6,
      bottom: up ? window.innerHeight - r.top + 6 : undefined,
    })
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return undefined
    menuRef.current?.querySelector('[role="menuitem"]:not([disabled])')?.focus()
    function onDoc(e) {
      if (!menuRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false)
    }
    function onKey(e) {
      if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus() }
    }
    function onScroll() { setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open])

  return (
    <>
      <button type="button" ref={btnRef} className={styles.moreBtn}
        aria-haspopup="menu" aria-expanded={open} aria-label={label}
        onClick={toggle}>
        More <span aria-hidden="true">▾</span>
      </button>
      {open && pos && (
        <div ref={menuRef} role="menu" aria-label={label} className={styles.menu} style={pos}>
          {items.map(item => {
            const cls = `${styles.item} ${item.danger ? styles.danger : ''}`
            if (item.href) {
              return (
                <a key={item.label} role="menuitem" className={cls} href={item.href}
                  target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
                  {item.label}
                </a>
              )
            }
            if (item.to) {
              return (
                <Link key={item.label} role="menuitem" className={cls} to={item.to}
                  onClick={() => setOpen(false)}>
                  {item.label}
                </Link>
              )
            }
            return (
              <button key={item.label} type="button" role="menuitem" className={cls}
                disabled={item.disabled}
                onClick={() => { setOpen(false); item.onClick?.() }}>
                {item.label}
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
