import { useId } from 'react'
import styles from './FocalPicker.module.css'

const clamp = (v) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)))

/**
 * Focal point picker: click (or tap) the image, use arrow keys when it is
 * focused, or use the two sliders. Values are percentages 0-100 and drive
 * object-position in the cropped preview below, exactly as the website
 * crop will behave.
 */
export default function FocalPicker({ src, alt = '', focalX = 50, focalY = 50, onChange, label = 'Image focal point' }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const x = clamp(focalX ?? 50)
  const y = clamp(focalY ?? 50)
  if (!src) return null

  function pick(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    onChange(
      clamp(((e.clientX - rect.left) / rect.width) * 100),
      clamp(((e.clientY - rect.top) / rect.height) * 100),
    )
  }

  function onKey(e) {
    const step = e.shiftKey ? 10 : 2
    const moves = {
      ArrowLeft: [x - step, y], ArrowRight: [x + step, y],
      ArrowUp: [x, y - step], ArrowDown: [x, y + step],
    }
    if (!moves[e.key]) return
    e.preventDefault()
    onChange(clamp(moves[e.key][0]), clamp(moves[e.key][1]))
  }

  return (
    <div className={styles.wrap}>
      <p className={styles.hint} id={`focal-hint-${uid}`}>
        {label}: click the image to set the focal point ({x}%, {y}%).
        The cropped preview shows how it will sit on the website.
      </p>
      <div
        className={styles.stage}
        role="application"
        tabIndex={0}
        aria-label={`${label}. Focal point at ${x} percent across, ${y} percent down. Use arrow keys to move it.`}
        aria-describedby={`focal-hint-${uid}`}
        onClick={pick}
        onKeyDown={onKey}
      >
        <img src={src} alt={alt} className={styles.img} draggable={false} />
        <span className={styles.marker} style={{ left: `${x}%`, top: `${y}%` }} aria-hidden="true" />
      </div>

      <div className={styles.sliders}>
        <label className={styles.sliderLabel} htmlFor={`focal-x-${uid}`}>Horizontal {x}%</label>
        <input id={`focal-x-${uid}`} type="range" min="0" max="100" value={x}
          onChange={e => onChange(clamp(e.target.value), y)} />
        <label className={styles.sliderLabel} htmlFor={`focal-y-${uid}`}>Vertical {y}%</label>
        <input id={`focal-y-${uid}`} type="range" min="0" max="100" value={y}
          onChange={e => onChange(x, clamp(e.target.value))} />
      </div>

      <div className={styles.cropPreview}>
        <img
          src={src}
          alt=""
          aria-hidden="true"
          style={{ objectPosition: `${x}% ${y}%` }}
        />
        <span className={styles.cropTag}>Website crop preview</span>
      </div>
    </div>
  )
}
