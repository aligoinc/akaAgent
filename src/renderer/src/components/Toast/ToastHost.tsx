import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useToastStore, type ToastItem } from '../../stores/toastStore'

function ToastRow({ item }: { item: ToastItem }) {
  const dismiss = useToastStore(state => state.dismiss)
  const [busy, setBusy] = useState(false)
  return (
    <div className={`app-toast app-toast-${item.tone}`} role={item.tone === 'error' ? 'alert' : 'status'}>
      <span className="app-toast-message">{item.message}</span>
      {item.actionLabel && item.onAction && (
        <button type="button" className="app-toast-action" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await item.onAction?.() } finally { dismiss(item.id) }
        }}>{busy ? 'Đang làm…' : item.actionLabel}</button>
      )}
      <button type="button" className="app-toast-close" aria-label="Đóng" onClick={() => dismiss(item.id)}><X size={13} /></button>
    </div>
  )
}

export default function ToastHost() {
  const items = useToastStore(state => state.items)
  const setHostMounted = useToastStore(state => state.setHostMounted)
  useEffect(() => { setHostMounted(true); return () => setHostMounted(false) }, [setHostMounted])
  if (items.length === 0) return null
  return <div className="app-toast-host">{items.map(item => <ToastRow key={item.id} item={item} />)}</div>
}
