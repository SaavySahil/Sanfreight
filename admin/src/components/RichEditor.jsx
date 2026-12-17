import { useEffect, useRef, useState } from 'react'
import styles from './RichEditor.module.css'

/**
 * Minimal rich-text editor: contentEditable + toolbar, stores HTML.
 * Plain-text bodies (legacy records) are shown as paragraphs and only
 * become HTML once edited, so untouched content is never rewritten.
 */
const TOOLS = [
  { cmd: 'bold', label: 'Bold', title: 'Bold', style: { fontWeight: 800 } },
  { cmd: 'italic', label: 'Italic', title: 'Italic', style: { fontStyle: 'italic' } },
  { block: 'H2', label: 'Heading', title: 'Heading' },
  { block: 'H3', label: 'Sub-heading', title: 'Sub-heading' },
  { block: 'P', label: 'Paragraph', title: 'Paragraph' },
  { cmd: 'insertUnorderedList', label: 'Bullet list', title: 'Bullet list' },
  { cmd: 'insertOrderedList', label: 'Numbered list', title: 'Numbered list' },
  { block: 'BLOCKQUOTE', label: 'Quote', title: 'Quote' },
  { link: true, label: 'Link', title: 'Add or edit link' },
  { cmd: 'removeFormat', label: 'Clear formatting', title: 'Clear formatting' },
]

function toHtml(value) {
  if (!value) return ''
  if (/<[a-z][\s\S]*>/i.test(value)) return value
  return value.split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Accept https/http, mailto, tel and relative links (/path, #section).
 * A bare domain or email is completed. Anything else (javascript:, data:)
 * is rejected.
 */
function normalizeLink(raw) {
  const url = (raw || '').trim()
  if (!url) return null
  if (/^(https?:\/\/|mailto:|tel:)/i.test(url)) return url
  if (/^(\/|#|\.\/|\.\.\/)/.test(url)) return url
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) return `mailto:${url}`
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(url)) return `https://${url}`
  return null
}

function anchorAtSelection(editor) {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount || !editor) return null
  let node = sel.getRangeAt(0).commonAncestorContainer
  if (node.nodeType === Node.TEXT_NODE) node = node.parentNode
  const anchor = node?.closest?.('a')
  return anchor && editor.contains(anchor) ? anchor : null
}

export default function RichEditor({
  value, onChange, placeholder, minHeight = 220, ariaLabel,
  id, disabled = false, ariaInvalid = false, ariaDescribedBy,
}) {
  const ref = useRef(null)
  const lastEmitted = useRef(null)
  const savedRange = useRef(null)
  const [activeLink, setActiveLink] = useState(null)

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

  function refreshLink() {
    const anchor = anchorAtSelection(ref.current)
    setActiveLink(anchor ? anchor.getAttribute('href') || '' : null)
  }

  function saveSelection() {
    const sel = window.getSelection()
    if (sel && sel.rangeCount && ref.current?.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      savedRange.current = sel.getRangeAt(0).cloneRange()
    }
  }

  function restoreSelection() {
    ref.current?.focus()
    if (!savedRange.current) return null
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(savedRange.current)
    return savedRange.current
  }

  function addOrEditLink() {
    saveSelection()
    const anchor = anchorAtSelection(ref.current)
    const current = anchor?.getAttribute('href') || ''
    const raw = window.prompt(
      'Link address (https://…, /page, mailto:… or tel:…)',
      current,
    )
    if (raw === null) { restoreSelection(); return }
    const url = normalizeLink(raw)
    if (!url) {
      window.alert('That link is not allowed. Use https://, a page path like /career, mailto: or tel:.')
      restoreSelection()
      return
    }
    const range = restoreSelection()
    if (anchor) {
      anchor.setAttribute('href', url)
    } else if (range && !range.collapsed) {
      document.execCommand('createLink', false, url)
    } else {
      // No text selected: insert the address itself as the link text.
      document.execCommand(
        'insertHTML', false,
        `<a href="${escapeHtml(url)}">${escapeHtml(url.replace(/^(mailto:|tel:)/i, ''))}</a>&nbsp;`,
      )
    }
    emit()
    refreshLink()
  }

  function removeLink() {
    saveSelection()
    const anchor = anchorAtSelection(ref.current)
    if (anchor) {
      const parent = anchor.parentNode
      while (anchor.firstChild) parent.insertBefore(anchor.firstChild, anchor)
      parent.removeChild(anchor)
      parent.normalize()
    } else {
      restoreSelection()
      document.execCommand('unlink', false, null)
    }
    setActiveLink(null)
    emit()
    ref.current?.focus()
  }

  function run(tool) {
    if (disabled) return
    if (tool.link) { addOrEditLink(); return }
    ref.current?.focus()
    if (tool.block) {
      document.execCommand('formatBlock', false, tool.block)
    } else {
      document.execCommand(tool.cmd, false, null)
    }
    emit()
    refreshLink()
  }

  const text = String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').trim()
  const words = text ? text.split(/\s+/).length : 0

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
            disabled={disabled}
            onMouseDown={e => e.preventDefault()}
            onClick={() => run(t)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {activeLink !== null && (
        <div className={styles.linkBar}>
          <span className={styles.linkUrl} title={activeLink}>Link: {activeLink || '(no address)'}</span>
          <button type="button" className={styles.linkBtn} disabled={disabled}
            onMouseDown={e => e.preventDefault()} onClick={addOrEditLink}>
            Edit link
          </button>
          <button type="button" className={styles.linkBtn} disabled={disabled}
            onMouseDown={e => e.preventDefault()} onClick={removeLink}>
            Remove link
          </button>
        </div>
      )}
      <div
        ref={ref}
        id={id}
        className={styles.editor}
        style={{ minHeight }}
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        tabIndex={0}
        aria-multiline="true"
        aria-label={ariaLabel || 'Body'}
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={ariaDescribedBy}
        aria-disabled={disabled || undefined}
        data-placeholder={placeholder || ''}
        onInput={() => { emit(); refreshLink() }}
        onBlur={emit}
        onClick={refreshLink}
        onKeyUp={refreshLink}
        onFocus={refreshLink}
      />
      <div className={styles.footer}>
        <span>{words} {words === 1 ? 'word' : 'words'} · {text.length} characters</span>
      </div>
    </div>
  )
}
