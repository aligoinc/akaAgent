/**
 * AI nhập liệu của form Đăng tin BĐS (V738): mỗi lượt khách gửi dữ liệu, AI đọc (chữ, nội dung tệp, ảnh; tối đa 5 ảnh mỗi lần gọi)
 * ra danh sách dữ kiện, rồi AI điều phối (chỉ chữ) đề xuất giá trị cho tin gốc, tiêu đề / mô tả và các mục khách cần xem.
 * Gộp vào form (không đè ô khách nhập) và bộ kiểm cuối cùng do code làm (src/shared/listingPost.ts). Phương án mục 3.5.
 * Cấu hình AI: ai_form_configs `listing.post.read` / `listing.post.coordinator` (V738).
 */
import { callAiUsing } from './aiRuntimeService'
import { compileFormAiSchema, formAiStructuredOptions } from './formAiSchema'
import { getFormAiConfig } from '../data/repositories/aiRepository'
import { requireCurrentUser } from '../data/currentUser'
import { getListingSiteSpecs } from '../data/repositories/listingPostRepository'
import { FORM_AI_SECTIONS } from '../../shared/campaignFormAiConfig'
import {
  LISTING_AI_MAX_IMAGES_PER_CALL, LISTING_AI_MAX_IMAGES_PER_TURN, LISTING_AI_READ_RETRIES, LISTING_AI_MAX_SOURCE_CHARS, isListingSite, listingFieldsForAi,
  listingCoordinatorFromFacts, listingCoordinatorLooksCut, listingPostActionId, listingReadLooksCut, listingReceivedSummary, listingSiteRequirements, normalizeReadResult,
  type ListingAiTurnRequest, type ListingAiTurnResult, type ListingCoordinatorAiResult, type ListingReadAiResult
} from '../../shared/listingPost'

export const LISTING_AI_UNAVAILABLE = 'aka chưa kiểm được lần này. Bạn vẫn có thể tự điền và lưu khi đủ thông tin.'
const DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
const MAX_IMAGE_DATA_URL_CHARS = 7_000_000

export class ListingAiError extends Error {}

type Section = typeof FORM_AI_SECTIONS.listingRead | typeof FORM_AI_SECTIONS.listingCoordinator

async function structured<T>(section: Section, actionId: string, context: unknown, signal: AbortSignal, imageDataUrls: string[] = []): Promise<T> {
  const config = await getFormAiConfig(section, actionId, signal)
  const validateContent = compileFormAiSchema(config.outputSchema, section)
  const result = await callAiUsing(config.using.code, {
    listingContext: JSON.stringify(context), imageDataUrls,
    bodyOverrides: formAiStructuredOptions(config.model.provider, config.model.endpoint, config.outputSchema, section)
  }, { organizationId: requireCurrentUser().organizationId }, { signal, formConfig: config, validateContent, imageInput: { maxImages: 5 } })
  signal.throwIfAborted()
  if (!result.ok || !validateContent(result.content)) throw new ListingAiError(LISTING_AI_UNAVAILABLE)
  return JSON.parse(result.content) as T
}

function cleanRequest(request: ListingAiTurnRequest) {
  const sites = Array.from(new Set((request.sites || []).filter(isListingSite)))
  if (!sites.length) throw new ListingAiError('Chọn ít nhất một trang để aka biết yêu cầu của trang.')
  let budget = LISTING_AI_MAX_SOURCE_CHARS
  const sources = (request.sources || []).flatMap(source => {
    const text = String(source?.text || '').trim().slice(0, Math.max(0, budget))
    budget -= text.length
    return text ? [{ name: String(source?.name || 'Tin nhắn').slice(0, 120), text }] : []
  })
  const images = (request.images || []).slice(0, LISTING_AI_MAX_IMAGES_PER_TURN).map(image => {
    const dataUrl = String(image?.dataUrl || '')
    if (dataUrl.length > MAX_IMAGE_DATA_URL_CHARS || !DATA_URL.test(dataUrl)) throw new ListingAiError('Ảnh không đọc được (chỉ nhận PNG, JPEG, WebP).')
    return { name: String(image?.name || '').slice(0, 120), dataUrl }
  })
  return { sites, sources, images, message: String(request.message || '').trim().slice(0, 4000) }
}

/** Một lượt AI: đọc nguồn mới (nếu có) rồi điều phối. */
export async function runListingAiTurn(request: ListingAiTurnRequest, signal: AbortSignal): Promise<ListingAiTurnResult> {
  if (requireCurrentUser().webPostEnabled !== true) throw new ListingAiError('Tính năng này chưa được kích hoạt hoặc đã hết hạn.')
  const { sites, sources, images, message } = cleanRequest(request)
  const actionId = listingPostActionId(sites[0])
  let read: ListingReadAiResult | null = null
  try {
    // Chữ khách nhắn cũng là dữ liệu (dán nguyên tin, "đổi giá thành 8,9 tỷ"); lượt chỉ bấm trả lời nhanh / kiểm trước khi lưu thì không đọc.
    if (sources.length || images.length || message) {
      // Ảnh chia lượt 5; nguồn chữ chỉ gửi ở lượt đầu để không đọc trùng dữ kiện.
      const chunks = images.length ? Array.from({ length: Math.ceil(images.length / LISTING_AI_MAX_IMAGES_PER_CALL) },
        (_, i) => images.slice(i * LISTING_AI_MAX_IMAGES_PER_CALL, (i + 1) * LISTING_AI_MAX_IMAGES_PER_CALL)) : [[]]
      read = { facts: [], siteFacts: [], images: [], notListing: false }
      for (let i = 0; i < chunks.length; i++) {
        const offset = i * LISTING_AI_MAX_IMAGES_PER_CALL
        const chunk = chunks[i]
        const context = {
          sources: i === 0 ? [...(message ? [{ name: 'Tin nhắn', text: message }] : []), ...sources] : [],
          images: chunk.map((image, index) => `Ảnh ${offset + index + 1}${image.name ? ` (${image.name})` : ''}`)
        }
        const dataUrls = chunk.map(image => image.dataUrl)
        const textChars = context.sources.reduce((total, source) => total + source.text.length, 0)
        let raw = await structured<ListingReadAiResult>(FORM_AI_SECTIONS.listingRead, actionId, context, signal, dataUrls)
        // Mô hình đôi khi trả về dở dang (một dữ kiện, quote trống, bỏ ảnh, nguồn dài mà gần như không có gì): đọc lại, tối đa hai lần
        // (bộ chấm 08/12/2026: ~3% lượt đọc vẫn dở dang sau lần đọc lại đầu).
        for (let retry = 0; retry < LISTING_AI_READ_RETRIES && listingReadLooksCut(raw, chunk.length, textChars); retry++) {
          raw = await structured<ListingReadAiResult>(FORM_AI_SECTIONS.listingRead, actionId, context, signal, dataUrls)
        }
        const normalized = normalizeReadResult(raw, chunk.length, offset)
        read.facts.push(...normalized.facts)
        read.siteFacts!.push(...(normalized.siteFacts ?? []))
        read.images.push(...normalized.images)
        read.notListing = read.notListing || normalized.notListing
      }
    }
    const specs = getListingSiteSpecs()
    const coordinatorContext = {
      listing: listingFieldsForAi(request.draft),
      facts: read?.facts ?? [],
      images: read?.images ?? [],
      sites: sites.flatMap(site => specs[site] ? [listingSiteRequirements(request.draft, specs[site]!)] : []),
      issues: (request.issues || []).slice(0, 40),
      photos: Math.max(0, Math.floor(Number(request.photoCount) || 0)),
      answered: (request.answered || []).slice(-20),
      titleLocked: !!request.draft.fields.title && request.draft.fields.title.source.kind !== 'ai',
      descriptionLocked: !!request.draft.fields.description && request.draft.fields.description.source.kind !== 'ai',
      message,
      received: listingReceivedSummary(message, sources, images.length)
    }
    let coordinator = await structured<ListingCoordinatorAiResult>(FORM_AI_SECTIONS.listingCoordinator, actionId, coordinatorContext, signal)
    if (listingCoordinatorLooksCut(coordinator, coordinatorContext.facts.length)) {
      coordinator = await structured<ListingCoordinatorAiResult>(FORM_AI_SECTIONS.listingCoordinator, actionId, coordinatorContext, signal)
      // Gọi lại vẫn dở dang: điền thẳng dữ kiện đã đọc, không để khách mất phần AI đọc.
      if (listingCoordinatorLooksCut(coordinator, coordinatorContext.facts.length)) coordinator = listingCoordinatorFromFacts(coordinatorContext.facts, coordinator)
    }
    return { read, coordinator }
  } catch (error) {
    if (signal.aborted || error instanceof ListingAiError) throw error
    console.warn('[listing-post-ai] lượt AI thất bại:', error instanceof Error ? error.message : error)
    throw new ListingAiError(LISTING_AI_UNAVAILABLE)
  }
}
