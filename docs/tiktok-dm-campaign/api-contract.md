# TikTok - Nhắn tin: hợp đồng giữa backend và frontend

App Desktop (Electron) không có HTTP API riêng cho chiến dịch: form lưu chiến dịch qua IPC sẵn có (`DB_CREATE_CAMPAIGN`,
`DB_UPDATE_CAMPAIGN`, thêm data), bộ chạy đọc DB. "Hợp đồng" ở đây là: mã / tên trong DB, khuôn bản ghi chiến dịch, module dùng chung
`src/shared/tiktokMessage.ts`, RPC mới, khuôn kết quả, mã lỗi. Hai bên code theo đúng file này, không tự đổi tên.

Thiết kế: [design.md](design.md).

## 1. Mã và tên trong DB

| Thứ | Giá trị |
|---|---|
| Loại chiến dịch (`auto_campaign_actions.id`) | `tiktok_message` |
| Tên loại chiến dịch | `TikTok - Nhắn tin` |
| `flatform_type` | `tiktok` |
| `workflow_id` | NULL (chạy bằng engine v2 chế độ workflow, như `tiktok_comment_seeding`) |
| `is_active` | `false` (Desktop có TikTok đọc riêng khi tổ chức nằm trong `tiktok.campaigns`) |
| `allow_multiple_accounts` / `allow_secondary_account` | `true` / `false` |
| `limit_check_action_codes` | `['tiktok_message']` |
| Mã thao tác (`auto_account_actions`) | `tiktok_message`, tên `Nhắn tin TikTok`, loại `delivery` |
| Loại data nhận (`auto_campaign_action_data_types`) | `tiktok_person`, `tiktok_video_url` (đều `can_target = true`) |
| Kênh mẫu nội dung (`aka_crm_status`, `type = 'content_type'`) | `tiktok_message`, tên `Tin nhắn TikTok` |
| Setting độ dài tin tối đa | `tiktok.message_max_chars` (số nguyên; giá trị sau đợt 0) |
| Setting bật cho tổ chức | `tiktok.campaigns` (có sẵn, dùng chung với Comment seeding) |
| Mặc định hạn mức | ngày 30, khung giờ (65 phút) 9, nghỉ giữa 2 lần 30 giây, sàn 30 giây |

## 2. `src/shared/tiktokMessage.ts` (backend viết, frontend dùng)

```ts
export const TIKTOK_MESSAGE_ACTION_ID = 'tiktok_message'
export const TIKTOK_MESSAGE_ACTION_CODE = 'tiktok_message'
export const TIKTOK_MESSAGE_ACTION_NAME = 'Nhắn tin TikTok'
export const TIKTOK_MESSAGE_CONTENT_CHANNEL = 'tiktok_message'
export const TIKTOK_MESSAGE_MAX_CHARS_SETTING_KEY = 'tiktok.message_max_chars'
export const TIKTOK_MESSAGE_MAX_IMAGES = 9
export const TIKTOK_MESSAGE_DEFAULT_LIMITS = { daily: 30, hourly: 9, sleepSeconds: 30 } as const

export function isTiktokMessageAction(actionId: string | null | undefined): boolean

/** Một dòng danh sách người nhận. */
export type TiktokMessageTargetKind = 'account' | 'video'
export type TiktokMessageTargetRejection = 'empty' | 'short_link' | 'not_tiktok' | 'invalid'

export type TiktokMessageTarget = {
  kind: TiktokMessageTargetKind
  /** Lưu vào auto_campaign_input_data.uid: '@username' (chữ thường) hoặc 'https://www.tiktok.com/@<user>/video/<id>'. */
  uid: string
  /** Lưu vào auto_campaign_input_data.name: '@username' hoặc '@user · video <id>'. */
  name: string
  /** Chỉ dòng video. Ảnh (/photo/) cũng ghi /video/. */
  videoId?: string
}

export type TiktokMessageTargetResult =
  | { ok: true; target: TiktokMessageTarget }
  | { ok: false; reason: TiktokMessageTargetRejection; raw: string }

/** Nhận `@user`, `user`, link tài khoản, link video, link ảnh. Link rút gọn vt.tiktok.com / vm.tiktok.com → 'short_link'. */
export function normalizeTiktokMessageTarget(value: unknown): TiktokMessageTargetResult

export interface TiktokMessageTargetRows {
  rows: TiktokMessageTarget[]            // đã bỏ trùng theo uid, giữ thứ tự
  rejected: Array<{ line: number; raw: string; reason: TiktokMessageTargetRejection }>
  duplicates: number
}
export function parseTiktokMessageTargetRows(text: unknown): TiktokMessageTargetRows

/** Câu cho khách theo lý do loại dòng (frontend hiện nguyên văn). */
export const TIKTOK_MESSAGE_TARGET_REJECTION_TEXT: Record<TiktokMessageTargetRejection, string>
// empty: 'Dòng trống.'
// short_link: 'Link rút gọn chưa dùng được, mở link rồi dán link đầy đủ.'
// not_tiktok: 'Không phải link TikTok.'
// invalid: 'Không đọc được tài khoản hoặc video TikTok.'

/** Độ dài tin (đếm như TikTok, giống tiktokCommentLength). */
export function tiktokMessageLength(value: unknown): number
/** Câu hỏi "Sửa giúp / Vẫn lưu" khi có biến thể chắc chắn vượt maxChars; null nếu không vượt. */
export function tiktokMessageTooLongQuestion(variants: readonly string[], maxChars: number): string | null
```

Câu cho khách trong file này là bản nháp, anh duyệt trước khi phát hành.

## 3. Bản ghi chiến dịch (frontend ghi, backend đọc)

Lưu qua IPC tạo / sửa chiến dịch như "Facebook - Nhắn tin theo UID":

| Trường | Giá trị |
|---|---|
| `actionId` | `'tiktok_message'` |
| `accountId` | tài khoản TikTok (`flatform_type = 'tiktok'`); nhiều tài khoản ⇒ nhiều chiến dịch như hiện có |
| `content` | nội dung tin, dấu `\|` ngăn các nội dung xoay vòng; có thể chứa `#{FULL_NAME}` |
| `images` | ảnh đính kèm (cùng khuôn media chiến dịch hiện có, `cloudUrl` bắt buộc), tối đa 9; có thể rỗng nếu `content` có chữ |
| `extraSettings.tiktokMessage` | `{ "version": 1 }` |
| `extraSettings.actionLimits` | khuôn hiện có: `sleepBetweenActions` (giây, bộ chạy kẹp ≥ 30), `byActionCode.tiktok_message.{dailyLimit, rateLimitCount}`, `continueWhenActionLimitReached` |
| `extraSettings.splitDataAcrossAccounts` | như hiện có, mặc định `true` cho `tiktok_message` |
| lịch, `campaignResultGroups`, nguồn Nhóm data | như hiện có |

Data (nhập trực tiếp): mỗi `TiktokMessageTarget` một dòng `auto_campaign_input_data` với `uid`, `name` như mục 2. Nhóm data: loại
`tiktok_person` (uid `@username`) hoặc `tiktok_video_url` (uid link video).

Kiểm khi lưu (frontend chặn, backend IPC kiểm lại như các loại khác):

| Trường hợp | Câu |
|---|---|
| Không có tài khoản TikTok | (câu chung hiện có) |
| Danh sách trống | (câu chung hiện có) |
| `content` trống và không có ảnh | `Nhập nội dung tin nhắn hoặc chọn ảnh.` |
| Quá 9 ảnh | `TikTok cho gửi tối đa 9 ảnh mỗi lần.` |
| Biến thể chắc chắn vượt `tiktok.message_max_chars` | hỏi "Sửa giúp / Vẫn lưu" |

## 4. RPC mới (chỉ bộ chạy gọi, xác thực bằng lease engine như sổ video V758)

### `aka_agent_tiktok_messaged_v1(p_target_run_id bigint, p_lease_token uuid, p_recipient_uids text[]) → jsonb`

Người đã nhắn trong chiến dịch của lượt này bằng tài khoản của lượt này. Tối đa 200 uid.

```json
{ "ok": true, "messaged": ["7040416799246484481"] }
```

Lỗi: `{ "ok": false, "code": "lease_invalid" }` | `{ "ok": false, "code": "too_many" }`.

### `aka_agent_tiktok_message_mark_v1(p_target_run_id bigint, p_lease_token uuid, p_recipient_uid text, p_username text) → jsonb`

Ghi sổ **trước** khi Enter. Đã có thì vẫn `ok` kèm `existed`.

```json
{ "ok": true, "existed": false }
```

Lỗi: `{ "ok": false, "code": "lease_invalid" }` | `{ "ok": false, "code": "invalid_uid" }`.

Quyền: `EXECUTE` cho `aka_agent_desktop`, `service_role`; thu hồi `anon`, `authenticated`, `PUBLIC`.

## 5. Kết quả mỗi người (backend ghi, frontend hiện)

Một dòng `auto_campaign_details`:

| Trường | Giá trị |
|---|---|
| `action_code` / `action_name` | `tiktok_message` / `Nhắn tin TikTok` |
| `status` | `thành công` / `thất bại` / `không tồn tại` (theo chính sách mã lỗi) |
| `log` | tiếng Việt, ví dụ `Đã nhắn tin cho @shopabc (Shop ABC)` |
| `data.tiktok` | xem dưới |

```json
{
  "tiktok": {
    "recipientUid": "7040416799246484481",
    "username": "shopabc",
    "nickname": "Shop ABC",
    "source": "video",
    "videoUrl": "https://www.tiktok.com/@shopabc/video/7350000000000000000",
    "sentText": "Chào Shop ABC, ...",
    "images": 1,
    "delivery": "sent"
  }
}
```

`delivery`: `sent` | `partial` (chữ đi, ảnh lỗi) | `unknown`. Dòng tiến trình: `💬 Đã nhắn tin cho @shopabc: "…"`; lỗi theo dạng chung của
engine v2 (`❌ Nhắn tin TikTok "@shopabc": <câu> (TTxx)`).

Data bỏ qua không ghi dòng lịch sử, chỉ ghi chú data (`auto_campaign_input_data.note`):

| Trường hợp | Ghi chú |
|---|---|
| Đã nhắn người này trong chiến dịch | `Đã nhắn người này trong chiến dịch.` |
| Người nhận là chính tài khoản gửi | `Đây là chính tài khoản đang gửi.` |

## 6. Mã lỗi (`auto_error`, public_code)

| public_code | error_code | customer_title (nháp) |
|---|---|---|
| TT01 | `err_tiktok_challenge` | (có sẵn) |
| TT02 | `err_tiktok_logged_out` | (có sẵn) |
| TT05 | `err_tiktok_target_not_found` | (có sẵn) |
| TT10 | `err_tiktok_page_error` | (có sẵn) |
| TT15 | `err_tiktok_message_not_allowed` | Người này không nhận tin nhắn từ tài khoản của bạn |
| TT16 | `err_tiktok_message_recipient_suspended` | Tài khoản người nhận đã bị đình chỉ |
| TT17 | `err_tiktok_message_blocked` | TikTok chặn tin nhắn này vì nội dung |
| TT18 | `err_tiktok_message_unknown` | Chưa xác nhận được tin đã gửi |
| TT19 | `err_tiktok_message_box_not_found` | Không mở được khung tin nhắn với người này |
| TT20 | `err_tiktok_message_rate_limited` | TikTok đang giới hạn gửi tin nhắn của tài khoản |
| TT21 | `err_tiktok_message_partial` | Đã gửi chữ, chưa gửi được ảnh |

Chính sách theo bảng mục 6 của design.md (anh duyệt 16/12; TT20 khoá 60 phút). Câu `customer_title` vẫn là bản nháp, anh duyệt nguyên văn trước khi phát hành.

## 7. Block trong DB (backend viết, chỉ bộ chạy gọi)

| Block | input | Trả |
|---|---|---|
| `[engine] tiktok_dm_resolve` | `{ kind, username?, videoUrl? }` | `{ state: 'ok'\|'not_found'\|'private'\|'challenge'\|'logged_out'\|'error_page', recipient?: { uid, username, nickname }, self?: { uid, username } }` |
| `[engine] tiktok_dm_open` | `{ uid }` | `{ state: 'ready'\|'not_allowed'\|'suspended'\|'no_textbox'\|'challenge'\|'logged_out'\|'error_page', nickname? }` |
| `[engine] tiktok_dm_type` | `{ text }` | `{ ok: boolean, typed: string }` (chưa gửi) |
| `[engine] tiktok_dm_submit` | `{ text }` | `{ status: 'sent'\|'blocked'\|'rate_limited'\|'unknown' }` |
| `[engine] tiktok_dm_images` | `{ files: string[] }` | `{ status: 'sent'\|'failed'\|'unknown', sent: number }` |

Chỗ tìm phần tử ở `auto_elements` (dùng lại `TiktokDmTextbox`, `TiktokDmMediaButton`, `TiktokDmMediaSendButton`, `TiktokDmBlockedNotice`,
`TiktokDmSuspendedNotice`, `TiktokDmCannotMessageNotice`, `tiktok_captcha` của V782 / V758; thêm phần tử mới nếu đợt 0 thấy cần).
