import type { ListingPostIpcAction } from '../../../../shared/listingPost'

/** Lỗi trả về từ kênh `listing-post:call` (main không ném lỗi, trả `{ ok: false, code, message }`). */
export class ListingPostCallError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message)
  }
}

export async function callListingPost<T>(action: ListingPostIpcAction, payload?: Record<string, unknown>): Promise<T> {
  let result
  try {
    result = await window.electronAPI.listingPostCall(action, payload)
  } catch {
    throw new ListingPostCallError('unavailable', 'Không thực hiện được. Vui lòng thử lại.')
  }
  if (!result || result.ok !== true) {
    throw new ListingPostCallError(result?.code || 'unavailable', result?.message || 'Không thực hiện được. Vui lòng thử lại.')
  }
  return result.data as T
}
