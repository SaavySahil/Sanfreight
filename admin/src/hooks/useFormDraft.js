import { useEffect, useRef, useState } from 'react'

/**
 * Autosave + unsaved-changes protection for a form.
 * - Saves the form to localStorage (debounced) once it differs from the baseline.
 * - On load, if a saved draft differs from the baseline, exposes it as
 *   `pendingDraft` so the page can show a restore notice.
 * - Warns on tab close / refresh while dirty (beforeunload).
 * Call `markSaved()` after a successful save to clear the draft.
 */
export function useFormDraft(storageKey, form, baseline, ready) {
  const [pendingDraft, setPendingDraft] = useState(null) // {form, savedAt}
  const [autosavedAt, setAutosavedAt] = useState(null)
  const checkedRef = useRef(false)

  const dirty = ready && JSON.stringify(form) !== JSON.stringify(baseline)

  // One-time check for a leftover draft once the baseline is known.
  useEffect(() => {
    if (!ready || checkedRef.current) return
    checkedRef.current = true
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) return
      const saved = JSON.parse(raw)
      if (saved?.form && JSON.stringify(saved.form) !== JSON.stringify(baseline)) {
        setPendingDraft(saved)
      } else {
        localStorage.removeItem(storageKey)
      }
    } catch { /* corrupt draft: ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, storageKey])

  // Debounced autosave while dirty.
  useEffect(() => {
    if (!dirty) return undefined
    const t = setTimeout(() => {
      try {
        localStorage.setItem(storageKey, JSON.stringify({ form, savedAt: new Date().toISOString() }))
        setAutosavedAt(new Date())
      } catch { /* storage full/unavailable: autosave is best-effort */ }
    }, 800)
    return () => clearTimeout(t)
  }, [form, dirty, storageKey])

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return undefined
    const handler = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  function discardDraft() {
    try { localStorage.removeItem(storageKey) } catch { /* noop */ }
    setPendingDraft(null)
    setAutosavedAt(null)
  }

  function markSaved() { discardDraft() }

  return { dirty, pendingDraft, setPendingDraft, autosavedAt, discardDraft, markSaved }
}
