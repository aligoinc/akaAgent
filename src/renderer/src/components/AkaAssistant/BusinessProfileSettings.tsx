import { useEffect, useRef, useState } from 'react'
import { Save, Trash2 } from 'lucide-react'
import {
  AI_ASSISTANT_BUSINESS_PROFILE_FIELDS, AI_ASSISTANT_BUSINESS_PROFILE_MAX_LENGTH, aiAssistantBusinessProfileChanges,
  aiAssistantBusinessProfileDraft, type AiAssistantBusinessProfile, type AiAssistantBusinessProfileDraft
} from './contract'
import { controlApi } from './assistantApi'
import { useUiFeedback } from './shims'
import { formatDateTime } from './shims'

/**
 * Cài đặt > Hồ sơ kinh doanh (akaAgent V700, docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 7): điều Trợ lý aka ghi nhớ về việc
 * kinh doanh của khách. Khách sửa từng mục rồi bấm Lưu (chỉ gửi mục đã đổi; xoá chữ là xoá mục), hoặc xoá cả hồ sơ.
 */
export function BusinessProfileSettings({ initial, onChange, onBusyChange }: {
  initial: AiAssistantBusinessProfile
  onChange(profile: AiAssistantBusinessProfile): void
  onBusyChange?(busy: boolean): void
}) {
  const { showAlert, showConfirm } = useUiFeedback()
  const [profile, setProfile] = useState(initial)
  const [draft, setDraft] = useState<AiAssistantBusinessProfileDraft>(() => aiAssistantBusinessProfileDraft(initial.profile))
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  useEffect(() => { onBusyChange?.(busy) }, [busy, onBusyChange])
  const changes = aiAssistantBusinessProfileChanges(draft, profile.profile)
  const hasProfile = Object.keys(profile.profile).length > 0

  const apply = (next: AiAssistantBusinessProfile) => {
    setProfile(next)
    setDraft(aiAssistantBusinessProfileDraft(next.profile))
    onChange(next)
  }
  const save = async () => {
    if (!changes || busy) return
    setBusy(true)
    try {
      const next = await controlApi.aiAssistant.saveBusinessProfile(changes)
      if (!alive.current) return
      apply(next)
      showAlert('Đã lưu hồ sơ kinh doanh.', 'success')
    } catch (error) {
      if (alive.current) showAlert(error instanceof Error && error.message ? error.message : 'Chưa lưu được hồ sơ. Bạn thử lại sau ít phút.', 'error')
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  const remove = () => {
    if (busy) return
    showConfirm('Xoá hết hồ sơ kinh doanh? Trợ lý aka sẽ không còn nhớ bạn bán gì, cho ai.', async () => {
      setBusy(true)
      try {
        const next = await controlApi.aiAssistant.deleteBusinessProfile()
        if (!alive.current) return
        apply(next)
        showAlert('Đã xoá hồ sơ kinh doanh.', 'success')
      } catch (error) {
        if (alive.current) showAlert(error instanceof Error && error.message ? error.message : 'Chưa xoá được hồ sơ. Bạn thử lại sau ít phút.', 'error')
      } finally {
        if (alive.current) setBusy(false)
      }
    }, { title: 'Xoá hồ sơ kinh doanh', confirmText: 'Xoá', cancelText: 'Giữ lại', variant: 'danger' })
  }

  return <div className="content-template-settings business-profile-settings">
    <section className="content-template-editor" aria-labelledby="business-profile-title">
      <div className="content-template-editor-head">
        <div className="content-template-title" id="business-profile-title">Hồ sơ kinh doanh</div>
      </div>
      <p className="notification-block-hint">
        Trợ lý aka dùng hồ sơ này để gợi ý nơi tìm khách và cách mở lời khi bạn hỏi "Hôm nay tôi nên làm gì để có khách?".
        Bạn cũng có thể nói thẳng với Trợ lý aka, ví dụ "Tôi bán căn hộ ở Quận 7".
      </p>
      {AI_ASSISTANT_BUSINESS_PROFILE_FIELDS.map(field => {
        const saved = profile.profile[field.key]
        const id = `business-profile-${field.key}`
        return <div key={field.key} className="content-template-field business-profile-field">
          <label htmlFor={id}>{field.label}</label>
          <input id={id} className="stepper-input" value={draft[field.key]} maxLength={AI_ASSISTANT_BUSINESS_PROFILE_MAX_LENGTH}
            placeholder={field.placeholder} disabled={busy}
            onChange={event => { const value = event.target.value; setDraft(current => ({ ...current, [field.key]: value })) }} />
          {saved?.source === 'inferred' && saved.value === draft[field.key].trim() &&
            <span className="notification-block-hint">Trợ lý aka ghi theo chiến dịch của bạn, bạn đã xác nhận.</span>}
        </div>
      })}
      <div className="business-profile-actions">
        <button type="button" className="btn btn-primary" onClick={() => { void save() }} disabled={!changes || busy}>
          <Save size={15} /><span>{busy ? 'Đang lưu...' : 'Lưu hồ sơ'}</span>
        </button>
        {hasProfile && <button type="button" className="btn btn-ghost" onClick={remove} disabled={busy}>
          <Trash2 size={15} /><span>Xoá hồ sơ</span>
        </button>}
        {profile.updatedAt && <span className="notification-block-hint">Cập nhật {formatDateTime(profile.updatedAt)}</span>}
      </div>
    </section>
  </div>
}
