import { useEffect, useRef } from 'react'
import styles from './Toast.module.css'

export default function Toast({ message, type = 'success', onClose }) {
  const timer = useRef(null)
  const remaining = useRef(type === 'error' ? 9000 : 3500)
  const startedAt = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  function start() {
    if (timer.current) return
    startedAt.current = Date.now()
    timer.current = setTimeout(() => closeRef.current(), remaining.current)
  }
  function pause() {
    if (!timer.current) return
    clearTimeout(timer.current)
    timer.current = null
    remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current))
  }

  useEffect(() => {
    remaining.current = type === 'error' ? 9000 : 3500
    start()
    return pause
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, message])

  return (
    <div className={`${styles.toast} ${styles[type] || ''}`}
      role={type === 'error' ? 'alert' : 'status'}
      onMouseEnter={pause} onMouseLeave={start}
      onFocus={pause} onBlur={start}>
      <span className={styles.message}>
        {type === 'error' && <strong>Error: </strong>}
        {message}
      </span>
      <button type="button" className={styles.close} onClick={onClose} aria-label="Dismiss notification"><span aria-hidden="true">×</span></button>
    </div>
  )
}
