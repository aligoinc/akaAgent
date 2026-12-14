import { randomUUID } from 'node:crypto'
import {
  OLD_PHONE_CACHE_BYTES,
  OldPhoneCache,
  oldPhoneText,
  type OldPhoneRequest,
  type OldPhoneResponse,
} from '../../../shared/oldPhoneCustomers'
import { onCurrentUserSessionChanged, requireCurrentUser } from '../currentUser'
import { getSupabaseClient } from '../supabaseClient'
import { columnReads } from './dataColumnReadService'
import { FilterTransportTimeoutError } from './filterReadCoordinator'

const cache = new OldPhoneCache(OLD_PHONE_CACHE_BYTES, OLD_PHONE_CACHE_BYTES)
let session = 0
onCurrentUserSessionChanged(() => {
  session++
  cache.clear()
})

export async function readOldPhoneCustomers(sender: number, request: OldPhoneRequest): Promise<OldPhoneResponse> {
  const { staffId, organizationId } = requireCurrentUser()
  const current = session
  const owner = [sender, staffId, organizationId, current].join(':')
  try {
    const response = await cache.read(owner, request, (name, params) =>
      columnReads.read(
        owner + ':old-phone:' + (request.op === 'campaigns' ? 'list' : 'batch'),
        randomUUID(),
        async (signal) => {
          if (current !== session) throw new Error()
          const result = await getSupabaseClient()
            .rpc(name, {
              p_staff_id: staffId,
              p_organization_id: organizationId,
              p_request: params,
            })
            .abortSignal(signal)
          if (signal.aborted || result.status === 0) throw new FilterTransportTimeoutError(oldPhoneText.failed)
          if (result.error) throw result.error
          if (current !== session) throw new Error()
          return result.data
        }
      )
    )
    if (session === current) return response
    return { error: oldPhoneText.expired }
  } catch (e) {
    return { error: (e as { code?: string })?.code === '42501' ? oldPhoneText.denied : oldPhoneText.failed }
  }
}
