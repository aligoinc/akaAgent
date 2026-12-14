# Bot từ khoá: database (V692) và block (V693)

[Phương án](KEYWORD_BOT_FACEBOOK_PLAN.md). **V692 đã apply akachat 14:43:10 VN, V693 lúc 14:43:22 VN 30/11 theo yêu cầu ("Apply đi"; sổ `20261130074308` / `20261130074321`, không apply lại, md5 sổ = file `ee6b7bcf…` / `fdd5d7e5…`; công tắc `keyword_bot` lúc apply off, tổ chức 1 từ 14:49:56 VN, mọi tổ chức có gói Facebook từ 16:06:59 VN; PostgREST nạp lại schema 5,4 s, 0 lỗi 5xx; [biên nhận](../migrations/snapshots/keyword-bot-v692/apply-receipt.json)).** Mọi bảng bật RLS và thu hồi quyền; app chỉ đi qua một RPC theo phiên Desktop.

## Bảng

| Bảng | Vai trò |
|---|---|
| `auto_keyword_bots` | Bot: tên (duy nhất trong nhân viên), công tắc, `reply_when_staff_answered`, `revision`; xoá mềm |
| `auto_keyword_bot_targets` | Nơi áp dụng, khoá (`account_id`, `channel`, `endpoint_key`): mỗi nơi một bot; `wait_seconds`, `paused_until`, `pause_code` |
| `auto_keyword_bot_rules` / `_rule_media` | Quy tắc theo khuôn Chat Web (`format_version` 1), ảnh là `auto_media_files.id` |
| `auto_keyword_bot_runs` | Mỗi câu hỏi một dòng (kể cả không khớp), duy nhất theo `(account_id, channel, endpoint_key, question_key)`; câu hỏi ≤ 500 ký tự, giữ 90 ngày |
| `auto_keyword_bot_exclusions` | Khách không trả lời theo tài khoản (≤ 5.000) |

Công tắc: `auto_system_settings` `keyword_bot` (V692 đặt tắt), theo kênh:
`{"channels":{"facebook_messenger":{"audience":"off|admin_akabiz|orgs|all","organizationIds":[]}}}`; người dùng phải có gói Facebook (sản phẩm 3 / 10) còn hạn.

## RPC `aka_agent_desktop_keyword_bot(p_action, p_payload)`

Chỉ `aka_agent_desktop`; nhân viên lấy từ phiên. Trả `{ok:true,data}` hoặc `{ok:false,code,message,detail}`; `payload.client` = `{kind, version, channels, ruleFormat}`.

- Trang: `access`, `list`, `account_options`, `create`, `get`, `save` (`expectedRevision`), `save_accounts` (`expected` = khoá nơi áp dụng đã thấy), `set_enabled`, `delete`,
  `log`, `log_detail`, `exclusions`, `exclusion_add`, `exclusion_remove`, `resume`.
- Bộ chạy: `runner_config`, `runner_reserve`, `runner_report`, `runner_log`. Giao diện không gọi được (tiến trình chính chặn).
- `runner_reserve` là chốt chặn cuối trước khi gửi: bot / tài khoản / quy tắc còn bật và đúng `botRevision` (lệch thì `rule_changed`, không ghi dòng), câu hỏi ≤ 15 phút, khách không bị loại
  trừ, đủ khoảng cách (tính cả lượt đang gửi chưa báo kết quả), chưa trả lời câu này. Cùng `requestKey` mà lượt còn `sending` thì trả lại đúng quyết định (mất câu trả lời không bị coi là trùng).
- `runner_report` báo lại được nhiều lần; `pause: true` thì tạm dừng tài khoản 24 giờ. Job `aka-agent-keyword-bot-maintenance` (5 phút) chốt lượt treo quá 10 phút thành `send_unknown` và dọn quá 90 ngày.

## Đồng thời, quyền theo nhân viên

- `create`, `save_accounts`, `delete` đi lần lượt theo nhân viên (khoá advisory): chuyển tài khoản qua lại giữa hai bot cùng lúc không khoá chéo. `runner_reserve` chỉ khoá một nơi áp dụng.
- Tài khoản chuyển sang nhân viên khác: dòng nơi áp dụng của người cũ không hiện ở cả hai bên, người mới thấy tài khoản là "chưa dùng bot", lưu thì nhận lại dòng đó; người cũ không sửa được
  danh sách loại trừ của tài khoản.
- App phải gửi chữ qua `keywordBotDbPayload` (Postgres từ chối JSON có NUL hoặc nửa emoji). Từ khoá trùng (không phân biệt hoa thường) DB tự bỏ.

## Block và element (V693, chỉ dữ liệu)

`[bot] fb_messenger_listen` trả `{version, url, install, drain, probe}` (đoạn nghe chạy trong trang), `[bot] fb_messenger_reply` mở đoạn chat rồi gửi. Facebook đổi giao diện / kênh thì sửa hai block này và
element `FbMessengerAcceptRequestButton`, `FbMessengerRestoreDialogClose`, `FbMessengerRestoreDialogSkip`, `FbMessengerWaitingLimitNotice` trong database, không phát hành app (app đọc lại sau 10 phút).
Dùng lại `fb_messenger_textbox`, `FbMessengerContinueButton`, `FbMessengerCannotAccessChatNotice`, `FbMessengerFriendsOnlyNotice`.

## V695 (chỉ dữ liệu; đã apply akachat 16:34:21 VN 30/11 theo yêu cầu ("Apply đi"; sổ `20261130093420`, không apply lại, md5 sổ = file `e6a0d4a1…`, chỉ dữ liệu)

Sửa code block `[bot] fb_messenger_reply` cho tin chờ của người lạ (mục 12 của phương án). Kiểm `CHAT_REPO=… LC_ALL=C node scripts/keyword-bot/v695-smoke.cjs`. Từ đây sửa block thì sửa `scripts/keyword-bot/*.js` và viết migration mới; `scripts/keyword-bot/v693/` là bản đóng băng của V693.

## Apply, gỡ

Đã apply 30/11 (V692 rồi V693), không apply lại. Gỡ: V693 trước, V692 sau
(xoá bot, nhật ký). Tắt nhanh không DDL: `audience` = `off` (bộ chạy đọc lại mỗi 10 phút; xin gửi bị từ chối ngay).

## V782: kênh tin nhắn TikTok (`tiktok_dm`; **đã apply akachat 16:33:38 VN 14/12/2026**, sổ `20261214093338`, md5 sổ = file `cd3b21fc…`, không apply lại; [biên nhận](../migrations/snapshots/keyword-bot-tiktok-v782/apply-receipt.json))

[Phương án](KEYWORD_BOT_TIKTOK_PLAN.md) mục 10. Sinh bằng `node scripts/build-v782-sql.cjs`. CHECK `auto_keyword_bot_targets_channel_check` thêm `tiktok_dm` (DDL ⇒ PostgREST nạp lại schema, apply ngoài
giờ); `private.aka_agent_keyword_bot_channels` mở `tiktok_dm` khi công tắc kênh mở **và** `public.aka_agent_tiktok_org_enabled(org)` **và** còn gói akaAgent (V758: gói nào cũng dùng được
tài khoản TikTok); `_owned_account` nhận tài khoản `flatform_type = 'tiktok'`. Trước khi thay, kiểm md5 hai hàm đúng bản V692; bản gỡ trả lại nguyên văn V692 (còn tài khoản TikTok trong bot thì
dừng, tắt bằng công tắc). Công tắc thêm `"tiktok_dm":{"audience":"off"}`, không đụng kênh Facebook. Block `[bot] tiktok_dm_listen` (cấu hình nghe: địa chỉ websocket / tải tin, số lệnh đẩy, số
trường gói, script đọc trang + đối chiếu) và `[bot] tiktok_dm_reply`; element `TiktokDm*` (category `tiktok`), dùng lại `tiktok_captcha`. Lý do mới trong nhật ký: `blocked_by_tiktok`,
`recipient_suspended`, `cannot_message` (DB không kiểm mã lý do). Câu lỗi `account_not_found` đổi cho cả hai kênh thành "Không tìm thấy tài khoản." (anh duyệt 14/12). App cũ gửi `channels: ['facebook_messenger']` nên không thấy / không lưu đè nơi áp dụng TikTok.
Kiểm: `LC_ALL=C node scripts/keyword-bot/v782-smoke.cjs`.
