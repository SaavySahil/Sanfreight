import { createContext, useCallback, useContext, useState } from 'react'
import Toast from '../components/Toast.jsx'

const ToastContext = createContext(null)

let _id = 0

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const addToast = useCallback((message, type = 'success') => {
    const id = ++_id
    // Stack, newest last; keep at most five so the screen never fills up.
    setToasts(prev => [...prev, { id, message, type }].slice(-5))
  }, [])

  const removeToast = useCallback(id => {
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={addToast}>
      {children}
      <div aria-live="off" style={{
        position: 'fixed', bottom: 'calc(24px + env(safe-area-inset-bottom))', right: '24px',
        left: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
        gap: '10px', zIndex: 9999, maxWidth: 'calc(100vw - 32px)', pointerEvents: 'none',
      }}>
        {toasts.map(t => (
          <Toast key={t.id} message={t.message} type={t.type} onClose={() => removeToast(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
