import styles from './StatusBadge.module.css'

const MAP = {
  'full-time':  { label: 'Full-Time',  cls: styles.fulltime },
  'part-time':  { label: 'Part-Time',  cls: styles.parttime },
  contract:     { label: 'Contract',   cls: styles.contract },
  active:       { label: 'Active',     cls: styles.active },
  inactive:     { label: 'Inactive',   cls: styles.inactive },
  published:    { label: 'Published',  cls: styles.active },
  draft:        { label: 'Draft',      cls: styles.inactive },
  scheduled:    { label: 'Scheduled',  cls: styles.scheduled },
  trashed:      { label: 'In Trash',   cls: styles.inactive },
  new:          { label: 'New',        cls: styles.scheduled },
  read:         { label: 'Read',       cls: styles.default },
  replied:      { label: 'Replied',    cls: styles.active },
  closed:       { label: 'Closed',     cls: styles.default },
  admin:        { label: 'Admin',      cls: styles.fulltime },
  editor:       { label: 'Editor',     cls: styles.contract },
  duplicate:    { label: 'Duplicate',  cls: styles.scheduled },
}

export default function StatusBadge({ value }) {
  if (value == null || value === '') return null
  const entry = MAP[String(value).toLowerCase()] || { label: value, cls: styles.default }
  return <span className={`${styles.badge} ${entry.cls}`}>{entry.label}</span>
}
