import { Suspense, useEffect, useState, type ReactNode } from 'react'

/**
 * Màn chỉ dựng từ lần mở đầu tiên (mã của màn cũng chỉ tải lúc đó), rời đi thì ẩn chứ không gỡ nên giữ nguyên trạng thái.
 */
export default function KeepAlivePage({ active, name, children }: { active: boolean; name: string; children: ReactNode }) {
  const [opened, setOpened] = useState(active)
  useEffect(() => { if (active) setOpened(true) }, [active])
  if (!opened && !active) return null
  return (
    <div style={{ display: active ? 'flex' : 'none', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      <Suspense fallback={<div className="empty-state" role="status">Đang mở {name}…</div>}>{children}</Suspense>
    </div>
  )
}
