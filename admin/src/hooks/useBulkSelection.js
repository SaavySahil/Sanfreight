import { useCallback, useMemo, useState } from 'react'

/** Checkbox selection for list pages: toggle one, select-all-visible, clear. */
export function useBulkSelection() {
  const [selectedIds, setSelectedIds] = useState(() => new Set())

  const toggle = useCallback((id) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const clear = useCallback(() => setSelectedIds(new Set()), [])

  const toggleAll = useCallback((visibleIds) => {
    setSelectedIds(prev => {
      const allOn = visibleIds.length > 0 && visibleIds.every(id => prev.has(id))
      return allOn ? new Set() : new Set(visibleIds)
    })
  }, [])

  const ids = useMemo(() => [...selectedIds], [selectedIds])

  return {
    selectedIds,
    ids,
    count: selectedIds.size,
    isSelected: (id) => selectedIds.has(id),
    toggle,
    toggleAll,
    clear,
    allSelected: (visibleIds) => visibleIds.length > 0 && visibleIds.every(id => selectedIds.has(id)),
    someSelected: (visibleIds) => visibleIds.some(id => selectedIds.has(id))
      && !visibleIds.every(id => selectedIds.has(id)),
  }
}
