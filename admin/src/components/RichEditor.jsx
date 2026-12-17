import { useEffect, useRef } from 'react'
import styles from './RichEditor.module.css'

/**
 * Minimal rich-text editor: contentEditable + toolbar, stores HTML.
 * Plain-text bodies (legacy records) are shown as paragraphs and only
 * become HTML once edited, so untouched content is never rewritten.
 */
const TOOLS = [
  { cmd: 'bold', label: 'B', title: 'Bold', style: { fontWeight: 800 } },
  { cmd: 'italic', label: 'I', title: 'Italic', style: { fontStyle: 'italic' } },
  { block: 'H2', label: 'H2', title: 'Heading' },
  { block: 'H3', label: 'H3', title: 'Sub-heading' },
  { block: 'P', label: '¶', title: 'Paragraph' },
  { cmd: 'insertUnorderedList', label: '• List', title: 'Bullet list' },
  { cmd: 'insertOrderedList', label: '1. List', title: 'Numbered list' },
  { block: 'BLOCKQUOTE', label: 'Quote', title: 'Quote' },
  { link: true, label: 'Link', title: 'Add link' },
  { cmd: 'removeFormat', label: 'Clear', title: 'Clear formatting' },
]

function toHtml(value) {
  if (!value) return ''
  if (/<[a-z][\s\S]*>/i.test(value)) return value
  return value.split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')
}

export default function RichEditor({ value, onChange, placeholder, minHeight = 220, ariaLabel }) {
  const ref = useRef(null)
  const lastEmitted = useRef(null)

  // Sync external value in without clobbering the caret while typing.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (value === lastEmitted.current) return
    const html = toHtml(value)
    if (el.innerHTML !== html) el.innerHTML = html
    lastEmitted.current = value
  }, [value])

  function emit() {
    const html = ref.current?.innerHTML || ''
    const empty = html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, '').trim() === ''
    const next = empty ? '' : html
    lastEmitted.current = next
    onChange(next)
  }

  function run(tool) {
    ref.current?.focus()
    if (tool.link) {
      const url = window.prompt('Link address (https://…)')
      if (url && /^https?:\/\//i.test(url.trim())) {
        document.execCommand('createLink', false, url.trim())
      }
    } else if (tool.block) {
      document.execCommand('formatBlock', false, tool.block)
    } else {
      document.execCommand(tool.cmd, false, null)
    }
    emit()
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar} role="toolbar" aria-label="Formatting">
        {TOOLS.map(t => (
          <button
            key={t.title}
            type="button"
            title={t.title}
            aria-label={t.title}
            style={t.style}
            className={styles.tool}
            onMouseDown={e => e.preventDefault()}
            onClick={() => run(t)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        ref={ref}
        className={styles.editor}
        style={{ minHeight }}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel || 'Body'}
        data-placeholder={placeholder || ''}
        onInput={emit}
        onBlur={emit}
      />
    </div>
  )
}
