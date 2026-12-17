import { useEffect, useRef, useState } from 'react'
import { PromptModal } from './ConfirmModal.jsx'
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
  { cmd: 'undo', label: 'Undo', title: 'Undo' },
  { cmd: 'redo', label: 'Redo', title: 'Redo' },
]

function toHtml(value) {
  if (!value) return ''
  if (/<[a-z][\s\S]*>/i.test(value)) return value
  return value.split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')
}

export default function RichEditor({ value, onChange, placeholder, minHeight = 220, ariaLabel, id }) {
  const ref = useRef(null)
  const lastEmitted = useRef(null)
  const savedRange = useRef(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkInitial, setLinkInitial] = useState('https://')
  const [active, setActive] = useState({})

  function refreshActive() {
    const el = ref.current
    const sel = window.getSelection()
    if (!el || !sel || !sel.anchorNode || !el.contains(sel.anchorNode)) return
    const tags = new Set()
    let node = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement
    while (node && node !== el) { tags.add(node.tagName); node = node.parentElement }
    const state = cmd => { try { return document.queryCommandState(cmd) } catch { return false } }
    setActive({
      bold: state('bold') || tags.has('B') || tags.has('STRONG'),
      italic: state('italic') || tags.has('I') || tags.has('EM'),
      H2: tags.has('H2'), H3: tags.has('H3'),
      P: !tags.has('H2') && !tags.has('H3') && !tags.has('BLOCKQUOTE') && !tags.has('LI'),
      BLOCKQUOTE: tags.has('BLOCKQUOTE'),
      insertUnorderedList: state('insertUnorderedList') || tags.has('UL'),
      insertOrderedList: state('insertOrderedList') || tags.has('OL'),
      link: tags.has('A'),
    })
  }

  useEffect(() => {
    document.addEventListener('selectionchange', refreshActive)
    return () => document.removeEventListener('selectionchange', refreshActive)
  }, [])

  // Sync external value in without clobbering the caret while typing.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (value === lastEmitted.current) return
    const html = toHtml(value)
    if (el.innerHTML !== html) el.innerHTML = html
    lastEmitted.current = value
  }, [value])

  function normalize(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    doc.querySelectorAll('[style=""]').forEach(el => el.removeAttribute('style'))
    // Browsers nest lists/quotes inside <p>, which reparses into empty
    // paragraphs on reload. Lift block children out of paragraphs.
    doc.querySelectorAll('p').forEach(pEl => {
      const block = pEl.querySelector(':scope > ul, :scope > ol, :scope > blockquote, :scope > h2, :scope > h3')
      if (block && pEl.textContent.trim() === block.textContent.trim()) pEl.replaceWith(block)
    })
    doc.querySelectorAll('p:empty').forEach(pEl => { if (doc.body.children.length > 1) pEl.remove() })
    return doc.body.innerHTML
  }

  function emit() {
    const html = normalize(ref.current?.innerHTML || '')
    const empty = html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, '').trim() === ''
    const next = empty ? '' : html
    lastEmitted.current = next
    onChange(next)
  }

  function run(tool) {
    ref.current?.focus()
    if (tool.link) {
      const sel = window.getSelection()
      savedRange.current = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null
      const anchor = sel?.anchorNode?.parentElement?.closest?.('a')
      setLinkInitial(anchor?.getAttribute('href') || 'https://')
      setLinkOpen(true)
      return
    } else if (tool.block) {
      // Toggle: clicking Quote/H2/H3 again reverts to a normal paragraph.
      const target = tool.block !== 'P' && active[tool.block] ? 'P' : tool.block
      document.execCommand('formatBlock', false, target)
      if (target === 'P' && tool.block === 'BLOCKQUOTE') unwrapQuote()
    } else {
      document.execCommand(tool.cmd, false, null)
    }
    emit()
    refreshActive()
  }

  function unwrapQuote() {
    // Chrome formatBlock P inside <blockquote><p> keeps the quote wrapper; unwrap it.
    const sel = window.getSelection()
    let node = sel?.anchorNode?.parentElement
    while (node && node !== ref.current && node.tagName !== 'BLOCKQUOTE') node = node.parentElement
    if (!node || node.tagName !== 'BLOCKQUOTE') return
    const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null
    const parent = node.parentNode
    while (node.firstChild) parent.insertBefore(node.firstChild, node)
    parent.removeChild(node)
    if (range) { sel.removeAllRanges(); sel.addRange(range) }
  }

  function applyLink(url) {
    setLinkOpen(false)
    ref.current?.focus()
    const sel = window.getSelection()
    if (savedRange.current && sel) {
      sel.removeAllRanges()
      sel.addRange(savedRange.current)
    }
    document.execCommand('createLink', false, url)
    savedRange.current = null
    emit()
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar} role="toolbar" aria-label="Formatting">
        {TOOLS.map(t => {
          const isActive = Boolean(active[t.block || t.cmd || (t.link ? 'link' : '')])
          return (
          <button
            key={t.title}
            type="button"
            title={t.title}
            aria-label={t.title}
            aria-pressed={isActive}
            data-active={isActive || undefined}
            style={t.style}
            className={`${styles.tool} ${isActive ? styles.toolActive : ''}`}
            onMouseDown={e => e.preventDefault()}
            onClick={() => run(t)}
          >
            {t.label}
          </button>
          )
        })}
      </div>
      <div
        ref={ref}
        id={id}
        className={styles.editor}
        style={{ minHeight }}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel || 'Body'}
        data-placeholder={placeholder || ''}
        onInput={() => { emit(); refreshActive() }}
        onKeyUp={refreshActive}
        onMouseUp={refreshActive}
        onFocus={refreshActive}
        onBlur={emit}
      />
      {linkOpen && (
        <PromptModal
          title="Add link"
          label="Link address"
          initialValue={linkInitial}
          placeholder="https://example.com"
          confirmLabel="Add link"
          hint="Select text first, then add the link. It opens from the selected words."
          validate={v => (/^https?:\/\/[^\s]+\.[^\s]+/i.test(v) ? '' : 'Enter a full link starting with https://')}
          onConfirm={applyLink}
          onCancel={() => { setLinkOpen(false); savedRange.current = null; ref.current?.focus() }}
        />
      )}
    </div>
  )
}
