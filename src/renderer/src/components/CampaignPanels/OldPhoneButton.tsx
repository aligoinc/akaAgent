import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { History } from 'lucide-react'
import { oldPhoneText as t, type OldPhoneRecipient } from '../../../../shared/oldPhoneCustomers'
import OldPhoneScan from '../DataScan/OldPhoneScan'
import './OldPhoneButton.css'

type Props = {
  savedId?: number
  existing: readonly { phone?: unknown }[]
  cooldown?: number
  senders?: string[]
  split?: boolean
  disabled?: boolean
  onAdd(rows: OldPhoneRecipient[]): void
}
export function OldPhoneButton(props: Props) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<{ phones: { phone?: unknown }[]; days: number }>()
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      pending.current?.abort()
      pending.current = null
    },
    [props.savedId]
  )
  const launch = async () => {
    if (pending.current) return
    if (!props.savedId) {
      setOpen(true)
      return
    }
    const read = (pending.current = new AbortController())
    setLoading(true)
    setFailed(false)
    try {
      const days = props.cooldown ?? 0
      const phones = await window.electronAPI.listCampaignInputData(props.savedId)
      if (!read.signal.aborted) {
        setSaved({ phones, days })
        setOpen(true)
      }
    } catch {
      if (!read.signal.aborted) setFailed(true)
    } finally {
      if (pending.current === read) {
        pending.current = null
        setLoading(false)
      }
    }
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-secondary old-phone-launch"
        disabled={loading || props.disabled}
        onClick={() => void launch()}
      >
        <History size={15} />
        {t.title}
      </button>
      {failed && <small role="alert">{t.failed}</small>}
      {open &&
        createPortal(
          <OldPhoneScan
            existing={saved ? [...props.existing, ...saved.phones] : props.existing}
            cooldown={saved?.days ?? props.cooldown}
            senders={props.senders}
            split={props.split}
            onAdd={props.onAdd}
            onClose={() => {
              setOpen(false)
              setSaved(undefined)
            }}
          />,
          document.body
        )}
    </>
  )
}
