import { useCallback, useEffect, useMemo, useState } from 'react'

/**
 * Selection for list pages, scoped to what is currently visible.
 * - toggleAll only ever selects the visible (searched/filtered) rows.
 * - When the visible set changes (search, filter, tab, refetch after a
 *   delete), selected ids that are no longer visible are pruned, so a
 *   bulk action can never hit a row the user cannot see.
 */
export function useBulkSelection(visibleIds = []) {
  const [selected, setSelected] = useState(() => new Set())
  const visibleKey = visibleIds.join(',')

  useEffect(() => {
    const visible = new Set(visibleKey ? visibleKey.split(',') : [])
    setSelected(prev => {
      if (prev.size === 0) return prev
      const next = new Set([...prev].filter(id => visible.has(String(id))))
      return next.size === prev.size ? prev : next
    })
  }, [visibleKey])

  const toggle = useCallback(id => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const toggleAllVisible = useCallback(() => {
    setSelected(prev => {
      const allOn = visibleIds.length > 0 && visibleIds.every(id => prev.has(id))
      return allOn ? new Set() : new Set(visibleIds)
    })
  }, [visibleKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const clear = useCallback(() => setSelected(new Set()), [])

  // Keep only the given ids selected (e.g. the ones a bulk action failed on).
  const keepOnly = useCallback(ids => setSelected(new Set(ids)), [])

  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selected.has(id))
  const someVisibleSelected = !allVisibleSelected && visibleIds.some(id => selected.has(id))
  const selectedIds = useMemo(() => [...selected], [selected])

  const toggleAll = useCallback(ids => {
    const list = ids || visibleIds
    setSelected(prev => {
      const allOn = list.length > 0 && list.every(id => prev.has(id))
      if (allOn) { const next = new Set(prev); list.forEach(id => next.delete(id)); return next }
      const next = new Set(prev); list.forEach(id => next.add(id)); return next
    })
  }, [visibleKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const allSelected = ids => { const list = ids || visibleIds; return list.length > 0 && list.every(id => selected.has(id)) }
  const someSelected = ids => { const list = ids || visibleIds; return !allSelected(list) && list.some(id => selected.has(id)) }

  return {
    ids: selectedIds,
    toggleAll,
    allSelected,
    someSelected,
    selectedIds,
    count: selected.size,
    isSelected: id => selected.has(id),
    toggle,
    toggleAllVisible,
    clear,
    keepOnly,
    allVisibleSelected,
    someVisibleSelected,
  }
}

export default useBulkSelection
