import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CircleCheck, CircleMinus, Copy, ImagePlus, Plus, Trash2, X } from 'lucide-react'
import {
  KEYWORD_BOT_IMAGE_MAX_BYTES, KEYWORD_BOT_MIN_GAP_MAX, KEYWORD_BOT_REPLY_MAX, KEYWORD_BOT_STATE_TONE, KEYWORD_RULE_PROBLEM_TEXT, describeKeywordCondition,
  emptyKeywordRule, formatReplyDelay, keywordBotStateText, keywordBotTargetKey, keywordConditionMeaning, keywordReplySummary, keywordRuleIssues,
  keywordRulePayload, keywordRuleProblems, resolveKeywordBotAccountState, splitKeywordInput,
  type KeywordBotMedia, type KeywordBotRule, type KeywordBotStates, type KeywordBotView
} from '../../../../shared/keywordBot'
import { charCount, evaluateKeywordRule, firstMatchingKeywordRule, type KeywordCondition } from '../../../../shared/keywordBotMatch'
import type { MediaFile } from '../../../../shared/types'
import MediaLibraryModal from '../Media/MediaLibraryModal'
import { callKeywordBot, isKeywordBotConflict, keywordBotErrorMessage, useMounted } from './keywordBotApi'
import { KwChip, KwNotice, KwPlatform, KwSaveBar, KwToggle, insertAtCursor, kwToast, kwToastError } from './keywordBotUi'

type RuleDraft = KeywordBotRule & { key: string }
interface Draft { name: string; isEnabled: boolean; replyWhenStaffAnswered: boolean; rules: RuleDraft[] }

let nextKey = 0
const newKey = (): string => `rule-${nextKey++}`

const draftOf = (bot: KeywordBotView): Draft => ({
  name: bot.name,
  isEnabled: bot.isEnabled,
  replyWhenStaffAnswered: bot.replyWhenStaffAnswered,
  rules: bot.rules.map(rule => ({ ...rule, key: `saved-${rule.id}`, conditions: rule.conditions.map(condition => ({ ...condition, keywords: [...condition.keywords] })), media: [...rule.media] }))
})

const bodyOf = (draft: Draft): Record<string, unknown> => ({
  name: draft.name.trim(),
  isEnabled: draft.isEnabled,
  replyWhenStaffAnswered: draft.replyWhenStaffAnswered,
  rules: draft.rules.map(rule => keywordRulePayload({ ...rule, name: rule.name.trim() || 'Quy tắc' }))
})

const segment = (pressed: boolean, label: string, onClick: () => void) =>
  <button type="button" aria-pressed={pressed} onClick={onClick}>{label}</button>

/**
 * Tab "Quy tắc": quy tắc dùng chung cho mọi tài khoản của bot. Bot dùng quy tắc khớp đầu tiên theo thứ tự. Trang cha gắn `key` theo bản đã lưu
 * nên mỗi lần lưu hoặc tải lại là một bản nháp mới. DB kiểm lại khi lưu.
 */
export function KeywordBotRulesTab({ bot, states, nowMs, onSaved, onReload, onDirty, onOpenAccounts }: {
  bot: KeywordBotView
  states: KeywordBotStates | null
  nowMs: number
  onSaved: (bot: KeywordBotView) => void
  onReload: () => void
  onDirty: (dirty: boolean) => void
  onOpenAccounts: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(bot))
  const [selected, setSelected] = useState(0)
  const [sample, setSample] = useState('cho mình hỏi giá gói năm với')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false)
  const [mediaOpen, setMediaOpen] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const mounted = useMounted()
  const saved = useMemo(() => JSON.stringify(bodyOf(draftOf(bot))), [bot])
  const dirty = JSON.stringify(bodyOf(draft)) !== saved
  const limits = bot.limits

  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])

  const rule = draft.rules[selected] ?? null
  const editRule = (change: (rule: RuleDraft) => RuleDraft): void => setDraft(current => ({
    ...current, rules: current.rules.map((item, index) => (index === selected ? change(item) : item))
  }))
  const editCondition = (index: number, change: Partial<KeywordCondition>): void => editRule(current => ({
    ...current, conditions: current.conditions.map((condition, position) => (position === index ? { ...condition, ...change } : condition))
  }))
  const move = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= draft.rules.length) return
    setDraft(current => {
      const rules = [...current.rules];
      [rules[index], rules[target]] = [rules[target], rules[index]]
      return { ...current, rules }
    })
    setSelected(current => (current === index ? target : current === target ? index : current))
  }

  const problemsOf = (item: RuleDraft) => keywordRuleProblems(item)
  // Ô đang gõ dở (tên quá dài, số từ khoá…) báo ngay tại thanh lưu bằng câu của Chat Web.
  const issues = useMemo(() => draft.rules.map(item => keywordRuleIssues({ ...item, name: item.name.trim() || 'Quy tắc' }, limits)), [draft.rules, limits])
  const firstIssue = issues.findIndex(list => list.length > 0)
  const blocked = draft.name.trim() === ''
    ? 'Đặt tên cho bot.'
    : charCount(draft.name.trim()) > 200 ? 'Tên tối đa 200 ký tự.'
      : draft.rules.some(item => item.isEnabled && problemsOf(item).some(problem => problem !== 'media_unavailable'))
        ? 'Có quy tắc đang bật chưa chạy được: sửa hoặc tắt quy tắc có chip “Cần sửa”.'
        : firstIssue >= 0 ? `${draft.rules[firstIssue].name.trim() || 'Quy tắc chưa đặt tên'}: ${issues[firstIssue][0].message}` : null

  const test = useMemo(() => ({
    match: firstMatchingKeywordRule(draft.rules, sample),
    current: rule ? evaluateKeywordRule(rule, sample) : null
  }), [draft.rules, rule, sample])

  const save = async (): Promise<void> => {
    if (saving) return
    setSaving(true)
    setSaveError(null)
    try {
      const view = await callKeywordBot<KeywordBotView>('save', { botId: bot.id, expectedRevision: bot.revision, ...bodyOf(draft) })
      kwToast('Đã lưu quy tắc của bot.')
      if (mounted.current) onSaved(view)
    } catch (error) {
      if (!mounted.current) return
      if (isKeywordBotConflict(error)) setConflict(true)
      else setSaveError(keywordBotErrorMessage(error, 'Không lưu được.'))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const addMedia = (files: MediaFile[]): void => {
    const tooBig = files.filter(file => (file.sizeBytes ?? 0) > KEYWORD_BOT_IMAGE_MAX_BYTES)
    if (tooBig.length) kwToastError(`Mỗi ảnh tối đa 20 MB: ${tooBig.map(file => file.originalName).join(', ')}`)
    editRule(current => {
      const existing = new Set(current.media.map(item => item.mediaFileId))
      const additions: KeywordBotMedia[] = []
      files.forEach(file => {
        if (existing.has(file.id) || (file.sizeBytes ?? 0) > KEYWORD_BOT_IMAGE_MAX_BYTES) return
        existing.add(file.id)
        additions.push({ mediaFileId: file.id, fileName: file.originalName, mimeType: file.mimeType ?? null, sizeBytes: file.sizeBytes ?? null, url: file.cloudUrl || null, available: true })
      })
      return { ...current, media: [...current.media, ...additions].slice(0, limits.maxImagesPerRule) }
    })
  }
  const moveMedia = (index: number, delta: number): void => editRule(current => {
    const target = index + delta
    if (target < 0 || target >= current.media.length) return current
    const media = [...current.media];
    [media[index], media[target]] = [media[target], media[index]]
    return { ...current, media }
  })

  const insertToken = (token: string): void => {
    if (!rule) return
    const { value, caret } = insertAtCursor(textRef.current, rule.replyText, token)
    if (charCount(value) > KEYWORD_BOT_REPLY_MAX) return
    editRule(current => ({ ...current, replyText: value }))
    requestAnimationFrame(() => { textRef.current?.focus(); textRef.current?.setSelectionRange(caret, caret) })
  }

  const addKeywords = (index: number, condition: KeywordCondition, raw: string): void => {
    const added = splitKeywordInput(raw, condition.keywords)
    if (added.length) editCondition(index, { keywords: [...condition.keywords, ...added].slice(0, limits.maxKeywordsPerCondition) })
  }

  const savedRules = { isEnabled: bot.isEnabled, enabledRuleCount: bot.rules.filter(item => item.isEnabled).length }
  const accountStates = bot.accounts.map(account => ({ account, item: resolveKeywordBotAccountState(account, savedRules, states, nowMs) }))
  const running = accountStates.filter(entry => entry.item?.state === 'running').length

  return <div className="kw-tabpage">
    <section className="kw-card" aria-label="Trạng thái bot">
      <div className="kw-split">
        <div className="kw-main kw-main-narrow">
          <div className="kw-row kw-top kw-nowrap">
            <KwToggle checked={draft.isEnabled} label="Bật bot" onChange={value => setDraft(current => ({ ...current, isEnabled: value }))} />
            <div className="kw-col">
              <strong>Bật bot</strong>
              <span className="kw-small">Tắt ở đây là dừng bot trên mọi tài khoản. Muốn dừng một tài khoản, dùng công tắc của tài khoản đó ở tab Tài khoản áp dụng. Chỉ hội thoại cá nhân; bỏ qua hội thoại bị loại trừ của từng tài khoản.</span>
              <label className="kw-check">
                <input type="checkbox" checked={draft.replyWhenStaffAnswered} onChange={event => setDraft(current => ({ ...current, replyWhenStaffAnswered: event.target.checked }))} />
                Vẫn trả lời khi nhân viên đã trả lời
              </label>
            </div>
          </div>
          <label className="kw-field kw-field-narrow">
            <span className="kw-label">Tên bot</span>
            <input className="kw-input" value={draft.name} maxLength={200} onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} />
          </label>
        </div>
        <div className="kw-side kw-side-box">
          <div className="kw-row">
            <strong className="kw-grow">Áp dụng cho {bot.accounts.length} tài khoản · {running} đang chạy</strong>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenAccounts}><Plus size={13} aria-hidden="true" />Chọn tài khoản</button>
          </div>
          {accountStates.slice(0, 6).map(({ account, item }) => <div key={keywordBotTargetKey(account)} className="kw-row kw-state-line">
            <span className={`kw-dot kw-dot-${item ? KEYWORD_BOT_STATE_TONE[item.state] : 'muted'}`} aria-hidden="true" />
            <span className="kw-grow">{account.name}<KwPlatform channel={account.channel} /></span>
            {item && <span className={`kw-small ${KEYWORD_BOT_STATE_TONE[item.state] === 'red' ? 'kw-bad' : ''}`}>
              {item.state === 'running' ? `trả lời sau ~${formatReplyDelay(account.waitSeconds)}` : keywordBotStateText(item.state, item.until, account.channel)}
            </span>}
          </div>)}
        </div>
      </div>
    </section>

    {conflict && <KwNotice tone="red">Bot vừa được sửa ở nơi khác. Tải lại rồi sửa lại. <button type="button" className="btn btn-secondary btn-sm" onClick={onReload}>Tải lại</button></KwNotice>}

    <div className="kw-rules">
      <section className="kw-rule-list" aria-label="Danh sách quy tắc">
        <div className="kw-row">
          <h2 className="kw-grow">Quy tắc</h2>
          <button type="button" className="btn btn-primary btn-sm" disabled={draft.rules.length >= limits.maxRulesPerBot} onClick={() => {
            setSelected(draft.rules.length)
            setDraft(current => ({ ...current, rules: [...current.rules, { ...emptyKeywordRule(), key: newKey() }] }))
          }}><Plus size={13} aria-hidden="true" />Thêm quy tắc</button>
        </div>
        <p className="kw-small">Bot dùng quy tắc khớp đầu tiên theo thứ tự. Dùng mũi tên để đổi ưu tiên.</p>
        <ol>
          {draft.rules.map((item, index) => <li key={item.key} className={`kw-rule-item ${index === selected ? 'active' : ''}`}>
            <span className="kw-rule-order">
              <button type="button" className="kw-mini" aria-label={`Đưa ${item.name} lên`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" /></button>
              <button type="button" className="kw-mini" aria-label={`Đưa ${item.name} xuống`} disabled={index === draft.rules.length - 1} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" /></button>
            </span>
            <button type="button" className="kw-rule-pick" aria-current={index === selected ? 'true' : undefined} onClick={() => setSelected(index)}>
              <span className="kw-rule-title">
                <strong className={item.isEnabled ? '' : 'kw-muted'}>{index + 1}. {item.name || 'Quy tắc chưa đặt tên'}</strong>
                {item.isEnabled && problemsOf(item).length > 0 && <KwChip tone="red">Cần sửa</KwChip>}
                {!item.isEnabled && <KwChip tone="muted">Tắt</KwChip>}
              </span>
              <span className="kw-rule-sub">{item.conditions.map(describeKeywordCondition).join(' · ')}</span>
              <span className="kw-rule-sub">{keywordReplySummary({ replyText: item.replyText, mediaCount: item.media.length })}</span>
            </button>
            <KwToggle checked={item.isEnabled} label={`Bật quy tắc ${item.name}`}
              onChange={value => setDraft(current => ({ ...current, rules: current.rules.map((entry, position) => (position === index ? { ...entry, isEnabled: value } : entry)) }))} />
          </li>)}
        </ol>
        {draft.rules.length === 0 && <p className="kw-small">Chưa có quy tắc. Bấm “Thêm quy tắc”.</p>}
        <span className="kw-small">{draft.rules.length} / {limits.maxRulesPerBot} quy tắc</span>
      </section>

      {rule && <section className="kw-editor" aria-label="Sửa quy tắc" key={rule.key}>
        <section>
          <div className="kw-row kw-end">
            <label className="kw-field kw-grow">
              <span className="kw-label">Tên quy tắc</span>
              <input className="kw-input" value={rule.name} maxLength={200} onChange={event => editRule(current => ({ ...current, name: event.target.value }))} />
            </label>
            <button type="button" className="btn-icon" aria-label="Nhân bản quy tắc" title="Nhân bản" disabled={draft.rules.length >= limits.maxRulesPerBot} onClick={() => {
              const copy: RuleDraft = { ...rule, conditions: rule.conditions.map(condition => ({ ...condition, keywords: [...condition.keywords] })), media: [...rule.media], key: newKey(), id: null, name: `${rule.name} (bản sao)`.slice(0, 200), isEnabled: false }
              setDraft(current => ({ ...current, rules: [...current.rules.slice(0, selected + 1), copy, ...current.rules.slice(selected + 1)] }))
              setSelected(selected + 1)
            }}><Copy size={15} aria-hidden="true" /></button>
            <button type="button" className="btn-icon kw-bad" aria-label="Xoá quy tắc" title="Xoá" onClick={() => {
              setDraft(current => ({ ...current, rules: current.rules.filter((_, index) => index !== selected) }))
              setSelected(Math.max(0, selected - 1))
            }}><Trash2 size={15} aria-hidden="true" /></button>
          </div>
          {rule.isEnabled && problemsOf(rule).length > 0 && <KwNotice tone="red">{problemsOf(rule).map(problem => KEYWORD_RULE_PROBLEM_TEXT[problem]).join(' · ')}</KwNotice>}
        </section>

        <section>
          <div className="kw-row">
            <h3 className="kw-grow">Điều kiện</h3>
            <span className="kw-small">Các điều kiện nối “Và” phải cùng đúng, hoặc một điều kiện nối “Hoặc” đúng.</span>
          </div>
          {rule.conditions.map((condition, index) => <div key={index} className="kw-condition">
            <div className="kw-row">
              {index === 0
                ? <span className="kw-field-tag kw-field-tag-plain">Khi</span>
                : <div className="kw-seg" role="group" aria-label="Nối với điều kiện trước">
                  {segment(condition.join === 'and', 'Và', () => editCondition(index, { join: 'and' }))}
                  {segment(condition.join === 'or', 'Hoặc', () => editCondition(index, { join: 'or' }))}
                </div>}
              <span className="kw-field-tag">Tin nhắn</span>
              <div className="kw-seg" role="group" aria-label="Phép so">
                {segment(condition.operator === 'contains', 'Chứa', () => editCondition(index, { operator: 'contains' }))}
                {segment(condition.operator === 'not_contains', 'Không chứa', () => editCondition(index, { operator: 'not_contains' }))}
              </div>
              <div className="kw-seg" role="group" aria-label="Phạm vi từ khoá">
                {segment(condition.quantifier === 'any', '1 trong các từ khoá', () => editCondition(index, { quantifier: 'any' }))}
                {segment(condition.quantifier === 'all', 'Tất cả các từ khoá', () => editCondition(index, { quantifier: 'all' }))}
              </div>
              <span className="kw-grow" />
              <button type="button" className="btn-icon" aria-label="Xoá điều kiện" onClick={() => editRule(current => ({
                ...current, conditions: current.conditions.filter((_, position) => position !== index).map((item, position) => (position === 0 ? { ...item, join: 'and' as const } : item))
              }))}><X size={15} aria-hidden="true" /></button>
            </div>
            <div className="kw-keywords">
              {condition.keywords.map((keyword, at) => <span key={`${at}:${keyword}`} className="kw-keyword">{keyword}
                <button type="button" aria-label={`Bỏ từ khoá ${keyword}`} onClick={() => editCondition(index, { keywords: condition.keywords.filter(item => item !== keyword) })}><X aria-hidden="true" /></button>
              </span>)}
              <input aria-label="Thêm từ khoá" placeholder="Gõ từ khoá rồi Enter; dán nhiều từ cách nhau bằng dấu phẩy"
                onKeyDown={event => {
                  // Đang gõ dấu tiếng Việt (bộ gõ chưa chốt) thì Enter / Backspace là của bộ gõ.
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'Backspace' && !event.currentTarget.value && condition.keywords.length) {
                    editCondition(index, { keywords: condition.keywords.slice(0, -1) })
                    return
                  }
                  if (event.key !== 'Enter' && event.key !== ',') return
                  event.preventDefault()
                  addKeywords(index, condition, event.currentTarget.value)
                  event.currentTarget.value = ''
                }}
                onPaste={event => {
                  const text = event.clipboardData.getData('text')
                  if (!/[,;\n]/.test(text)) return
                  event.preventDefault()
                  addKeywords(index, condition, text)
                }}
                onBlur={event => {
                  addKeywords(index, condition, event.currentTarget.value)
                  event.currentTarget.value = ''
                }} />
            </div>
            <span className="kw-small">{keywordConditionMeaning(condition)}</span>
          </div>)}
          <div className="kw-row kw-between">
            <button type="button" className="btn btn-secondary btn-sm" disabled={rule.conditions.length >= limits.maxConditionsPerRule}
              onClick={() => editRule(current => ({ ...current, conditions: [...current.conditions, { join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords: [] }] }))}>
              <Plus size={13} aria-hidden="true" />Thêm điều kiện
            </button>
            <div className="kw-row">
              <label className="kw-check"><input type="checkbox" checked={rule.matchWholeWord} onChange={event => editRule(current => ({ ...current, matchWholeWord: event.target.checked }))} />Khớp nguyên từ</label>
              <label className="kw-check"><input type="checkbox" checked={rule.matchIgnoreAccents} onChange={event => editRule(current => ({ ...current, matchIgnoreAccents: event.target.checked }))} />Bỏ qua dấu tiếng Việt</label>
            </div>
          </div>
        </section>

        <section>
          <h3>Trả lời tin nhắn</h3>
          <div className="kw-row">
            <label htmlFor="kw-reply" className="kw-label kw-grow">Nội dung</label>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => insertToken('#{FULL_NAME}')}>Họ tên</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => insertToken('#{FIRST_NAME}')}>Tên</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => insertToken('#{LAST_NAME}')}>Họ</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => insertToken('#{MIDDLE_NAME}')}>Tên đệm</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => insertToken('{Dạ|Vâng}')}>Spin {'{A|B}'}</button>
          </div>
          <textarea id="kw-reply" ref={textRef} className="kw-textarea" rows={5} maxLength={KEYWORD_BOT_REPLY_MAX} value={rule.replyText}
            onChange={event => editRule(current => ({ ...current, replyText: event.target.value }))} />
          <div className="kw-row kw-between">
            <span className="kw-small">Biến: #{'{FULL_NAME}'}, #{'{FIRST_NAME}'} (Tên), #{'{LAST_NAME}'} (Họ), #{'{MIDDLE_NAME}'} (Tên đệm), #{'{TODAY(dd/MM)}'}. Chỉ chữ thường, không định dạng.</span>
            <span className="kw-small kw-num">{charCount(rule.replyText).toLocaleString('vi-VN')} / 2.000</span>
          </div>
          <div className="kw-row">
            <span className="kw-label kw-grow">Hình ảnh</span>
            <span className="kw-small">{rule.media.length} / {limits.maxImagesPerRule} ảnh · tối đa 20 MB mỗi ảnh</span>
          </div>
          <div className="kw-images">
            {rule.media.map((item, index) => <figure key={item.mediaFileId} className={`kw-image ${item.available ? '' : 'bad'}`}>
              <div className="kw-image-box">
                {item.available && item.url ? <img src={item.url} alt={item.fileName} /> : <ImagePlus aria-hidden="true" />}
                <span className="kw-image-actions">
                  <button type="button" aria-label={`Đưa ${item.fileName} sang trái`} disabled={index === 0} onClick={() => moveMedia(index, -1)}><ArrowLeft aria-hidden="true" /></button>
                  <button type="button" aria-label={`Đưa ${item.fileName} sang phải`} disabled={index === rule.media.length - 1} onClick={() => moveMedia(index, 1)}><ArrowRight aria-hidden="true" /></button>
                  <button type="button" aria-label={`Bỏ ảnh ${item.fileName}`} onClick={() => editRule(current => ({ ...current, media: current.media.filter((_, position) => position !== index) }))}><X aria-hidden="true" /></button>
                </span>
              </div>
              <figcaption>{item.available ? `${index + 1}. ${item.fileName}` : 'Ảnh đã bị xoá khỏi thư viện'}</figcaption>
            </figure>)}
            {rule.media.length < limits.maxImagesPerRule && <button type="button" className="kw-image-add" onClick={() => setMediaOpen(true)}>
              <Plus size={16} aria-hidden="true" />Thêm ảnh<span className="kw-small">Thư viện hoặc tải lên</span>
            </button>}
          </div>
          <span className="kw-small">Gửi chữ trước, sau đó gửi cả nhóm ảnh trong một tin.</span>
          <label className="kw-row">
            Không gửi lại quy tắc này cho cùng khách trong
            <input className="kw-input kw-gap" type="number" min={0} max={KEYWORD_BOT_MIN_GAP_MAX} value={rule.minGapMinutes}
              onChange={event => editRule(current => ({ ...current, minGapMinutes: Math.max(0, Math.min(KEYWORD_BOT_MIN_GAP_MAX, Math.round(Number(event.target.value) || 0))) }))} />
            phút <span className="kw-small">(0 = trả lời mọi lần khách hỏi, có thể gửi lặp cùng câu)</span>
          </label>
        </section>

        <section>
          <div className="kw-row">
            <h3 className="kw-grow">Thử với tin mẫu</h3>
            <span className="kw-small">Chạy ngay trong app, không gửi gì cho khách.</span>
          </div>
          <input className="kw-input" aria-label="Tin mẫu của khách" value={sample} onChange={event => setSample(event.target.value)} placeholder="Gõ câu khách hay hỏi" />
          <div className={`kw-test-result ${test.match ? 'hit' : 'miss'}`}>
            {test.match ? <CircleCheck aria-hidden="true" /> : <CircleMinus aria-hidden="true" />}
            <div className="kw-col">
              <strong>{test.match ? `Bot sẽ trả lời bằng quy tắc “${test.match.rule.name}”` : 'Không quy tắc đang bật nào khớp: bot không trả lời'}</strong>
              <span className="kw-inherit">{test.match
                ? `Từ khoá khớp: ${test.match.result.matchedKeywords.join(', ') || '(điều kiện “Không chứa”)'} · ${keywordReplySummary({ replyText: test.match.rule.replyText, mediaCount: test.match.rule.media.length })}`
                : 'Nhân viên trả lời như bình thường. Bot xét các tin khách nhắn liền nhau, chỉ tin nhắn chữ; ảnh, sticker, tin thoại… bị bỏ qua.'}</span>
            </div>
          </div>
          <span className="kw-small kw-strong">Quy tắc đang mở với tin này</span>
          {rule.conditions.map((condition, index) => {
            const result = test.current?.conditions[index]
            return <div key={index} className={`kw-trace ${result?.matched ? 'ok' : ''}`}>
              <span className="kw-trace-dot" aria-hidden="true">{result?.matched ? '✓' : '–'}</span>
              <span>{describeKeywordCondition(condition, index)}</span>
              {result?.hits.length ? <span className="kw-small">(thấy: {result.hits.join(', ')})</span> : null}
            </div>
          })}
        </section>
      </section>}
    </div>

    <KwSaveBar dirty={dirty} saving={saving} blockedReason={blocked} error={saveError}
      dirtyNote="Bot dùng quy tắc mới ngay sau khi lưu, trên mọi tài khoản của bot."
      onDiscard={() => { setDraft(draftOf(bot)); setSelected(0); setSaveError(null) }}
      onSave={() => void save()} />
    {mediaOpen && rule && createPortal(
      <MediaLibraryModal pickerMode="image" maxSelect={Math.max(1, limits.maxImagesPerRule - rule.media.length)} onConfirmFiles={addMedia} onClose={() => setMediaOpen(false)} />,
      document.body)}
  </div>
}
