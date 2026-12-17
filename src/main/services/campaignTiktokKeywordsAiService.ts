import {
  TIKTOK_KEYWORDS_AI_MESSAGES, parseTiktokKeywordsAiResponse, tiktokKeywordsAiContext,
  type TiktokKeywordsAiRequest, type TiktokKeywordsAiResult
} from '../../shared/tiktokSearchKeywordsAi'
import { TIKTOK_SEARCH_ACTION_ID } from '../../shared/tiktokSearch'
import { FORM_AI_SECTIONS } from '../../shared/campaignFormAiConfig'
import { getFormAiConfig } from '../data/repositories/aiRepository'
import { requireCurrentUser } from '../data/currentUser'
import { callAiUsing } from './aiRuntimeService'
import { compileFormAiSchema, formAiStructuredOptions } from './formAiSchema'

/** Khung "aka gợi ý từ khoá" (V805): chỉ gửi câu mô tả, câu trả lời và danh sách từ khoá đang có; không gửi tài khoản hay data. */
export async function generateTiktokSearchKeywords(request: TiktokKeywordsAiRequest, signal: AbortSignal): Promise<TiktokKeywordsAiResult> {
  signal.throwIfAborted()
  const section = FORM_AI_SECTIONS.tiktokSearchKeywords
  const config = await getFormAiConfig(section, TIKTOK_SEARCH_ACTION_ID, signal)
  const validateContent = compileFormAiSchema(config.outputSchema, section)
  const result = await callAiUsing(config.using.code, {
    tiktokKeywordsContext: tiktokKeywordsAiContext(request),
    bodyOverrides: formAiStructuredOptions(config.model.provider, config.model.endpoint, config.outputSchema, section)
  }, { organizationId: requireCurrentUser().organizationId }, { signal, formConfig: config, validateContent })
  signal.throwIfAborted()
  if (!result.ok) return { ok: false, code: 'unavailable', message: TIKTOK_KEYWORDS_AI_MESSAGES.unavailable }
  return parseTiktokKeywordsAiResponse(result.content, request)
}
