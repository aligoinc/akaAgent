import { searchZaloPhone, phoneSearchLimitScope } from './zaloPhoneSearch'
import type {
  ZaloLabelOption,
  ZaloSessionCheckResult
} from '../../shared/types'
import type { SupabaseService } from './supabase'
import type {
  ZaloGroupInfoBatch,
  ZaloGroupMembersResult
} from './zaloRuntimeService'
import type { ZaloContactScanSource } from './zaloContactScanSource'
import type { ZaloChatApiClient } from './zaloChatApiClient'

/** Chat-backed read source; ContactLoader remains the scan orchestrator/writer. */
export class ZaloChatContactScanSource implements ZaloContactScanSource {
  public constructor(
    private readonly chatApi: ZaloChatApiClient,
    private readonly supabase: Pick<SupabaseService, 'getZaloErrorPolicyByCode'>
  ) {}

  public async findUserByPhone(accountId: number, phone: string, signal?: AbortSignal) {
    return searchZaloPhone(
      reqSrc => this.chatApi.findUserByPhoneSource(accountId, phone, reqSrc, signal),
      async code => phoneSearchLimitScope(await this.supabase.getZaloErrorPolicyByCode(code, 'zalo_find_phone_user').catch(() => null)),
      signal
    )
  }

  public checkSession(accountId: number): Promise<ZaloSessionCheckResult> {
    return this.chatApi.checkSession(accountId)
  }

  public getAllFriendsPage(
    accountId: number,
    count = 500,
    page = 1,
    onProgress?: (message: string) => void
  ): Promise<Record<string, unknown>[]> {
    return this.chatApi.getAllFriendsPage(accountId, count, page, onProgress)
  }

  public listLabels(accountId: number): Promise<ZaloLabelOption[]> {
    return this.chatApi.listLabels(accountId)
  }

  public getAllGroups(accountId: number, onProgress?: (message: string) => void): Promise<Record<string, string>> {
    return this.chatApi.getAllGroups(accountId, onProgress)
  }

  public getGroupInfoBatch(
    accountId: number,
    groupIds: string[],
    onProgress?: (message: string) => void
  ): Promise<ZaloGroupInfoBatch> {
    return this.chatApi.getGroupInfoBatch(accountId, groupIds, onProgress)
  }

  public getJoinedGroupMembers(
    accountId: number,
    groupId: string
  ): Promise<ZaloGroupMembersResult> {
    return this.chatApi.getJoinedGroupMembers(accountId, groupId)
  }

  // Chỉ gửi link: Chat API quét bằng kết nối của chính tài khoản, không qua proxy dự phòng (bỏ 18/12/2026).
  public getGroupMembersByLink(
    accountId: number,
    link: string
  ): Promise<ZaloGroupMembersResult> {
    return this.chatApi.getGroupMembersByLink(accountId, link)
  }

  public cancelActiveQuery(accountId: number): Promise<void> {
    return this.chatApi.cancelActiveQuery(accountId)
  }
}
