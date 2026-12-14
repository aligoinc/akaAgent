# Bot sự kiện TikTok: hợp đồng kỹ thuật

Đi cùng [phương án](TIKTOK_COMMENT_REPLY_BOT_PLAN.md) (anh chốt 14/12/2026). DB (migration số tạm V788 + V789, lấy lại số ngay trước khi
apply; ban đầu viết V786 / V787, đổi 14/12 vì nhánh `claude/sleepy-carson-14wsgo` đã giữ hai số đó), Desktop và WebApp cùng bám file này. Đổi hợp đồng thì sửa file này trước.

Tóm tắt: tài khoản TikTok bật bot thì app Desktop mở một cửa sổ ẩn, 3 phút đọc trang TikTok Studio → Bình luận một lần, so từ khoá trên máy,
gửi comment mới lên DB; DB tạo việc (một comment một việc), app nhận việc, mở trang video, trả lời đúng comment đó, báo kết quả. Trang cài
đặt là trang Bot sự kiện có sẵn (Web `/automation/event-bot`, Desktop nhúng), thêm tài khoản TikTok; dữ liệu riêng, **không sửa hàm nào
của V672**.

## 1. Bật cho ai

Đủ cả ba (DB kiểm ở mọi RPC):
- công tắc Bot sự kiện `event_bot` mở cho nhân viên: `private.aka_agent_event_bot_access(org, staff)` (V672, chỉ gọi);
- `runtimes.desktop` của `event_bot` bật: `private.aka_agent_event_bot_runtime_on(cfg, 'desktop')`;
- tổ chức bật TikTok: `public.aka_agent_tiktok_org_enabled(org)` (V758, đọc `tiktok.campaigns`).

Không thêm công tắc mới. `pollSeconds` (hỏi việc) lấy của `event_bot`.

## 2. Bảng (public, RLS bật, REVOKE ALL khỏi PUBLIC / anon / authenticated / service_role; chỉ RPC SECURITY DEFINER)

`auto_tiktok_event_bot_settings` (một dòng mỗi tài khoản TikTok)
- `account_id bigint PK`, `organization_id`, `staff_id`, `enabled boolean default false`
- `config jsonb`: `{"defaultReply":{"enabled":bool,"message":text},"delay":{"minSeconds":int,"maxSeconds":int},"minGapMinutes":int}`
  (mặc định câu chung tắt, chờ 20–60 giây, cùng người 720 phút; như Bot sự kiện Zalo)
- `default_revision integer default 1` (tăng khi câu chung đổi nội dung / bật tắt: việc chờ theo câu cũ bị bỏ `rule_changed`)
- `enabled_at timestamptz` (lần bật gần nhất: comment trước mốc này không trả lời)
- `paused_until`, `pause_code`, `pause_reason`, `hidden_streak integer default 0`
- `self_uid text`, `self_username text` (máy đọc ở Studio, để bỏ comment của chính mình và dựng link video)
- `last_scan_at`, `last_claim_at`, `revision integer default 1`, `updated_by`, `created_at`, `updated_at`

`auto_tiktok_event_bot_rules` (quy tắc từ khoá, tối đa 50 mỗi tài khoản, xét theo `position`)
- `id identity PK`, `account_id`, `organization_id`, `staff_id`, `name` (≤ 80), `enabled`, `position`, `revision`
- `conditions jsonb` (khuôn `KeywordCondition[]` của `src/shared/keywordBotMatch.ts`: `join`, `field:'message'`, `operator`,
  `quantifier`, `keywords`; 1–10 điều kiện, ≤ 50 từ mỗi điều kiện), `match_whole_word`, `match_ignore_accents`
- `message text` (mẫu trả lời: nhiều mẫu nối `|`, spin `{a|b}`, `#{FULL_NAME}`; ≤ 2.000 ký tự)
- `is_delete`, `created_at`, `updated_at`

`auto_tiktok_event_bot_jobs` (một comment một dòng)
- `id identity PK`, `account_id`, `organization_id`, `staff_id`
- `rule_id bigint null` (null = câu chung), `rule_revision integer` (revision quy tắc, hoặc `default_revision` với câu chung)
- `video_id text`, `comment_id text`, `comment_text text` (≤ 500), `comment_at timestamptz`
- `recipient_uid text`, `recipient_username text`, `recipient_name text`
- `dedupe_key text UNIQUE` = `tiktok_comment:<account>:<comment_id>`
- `status` ∈ `pending | sending | sent | skipped | expired | failed | unknown`, `reason_code`, `error_code`, `error_message` (≤ 300)
- `message_template text`, `send_after`, `expires_at` (= `comment_at` + 24 giờ)
- `claim_token uuid`, `claimed_at`, `claimed_by`, `runner_id`, `sent_at`, `reply_id text`, `reply_status integer`
- `created_at`, `updated_at`
- Chỉ mục như V672: pending theo `(account_id, send_after)`, một việc `sending` mỗi tài khoản, `(account_id, created_at desc)`,
  `(account_id, recipient_uid, sent_at desc) where status='sent'` (khoảng cách cùng người), `(created_at)` cho job dọn.

`auto_tiktok_event_bot_exclusions`
- `id`, `account_id`, `kind` ∈ `uid | username`, `value` (`uid` chữ số 5–25; `username` chữ thường, bỏ `@`, `[a-z0-9._]` 2–24),
  `name`, `source` ∈ `manual | log`, `created_by`, `created_at`; UNIQUE (`account_id`, `kind`, `value`); tối đa 5.000 mỗi tài khoản.

## 3. RPC cho app Desktop (role `aka_agent_desktop`, nhân viên lấy từ phiên)

Mọi kết quả `jsonb` `{ok:true,…}` hoặc `{ok:false,code,message}`. Chỉ tài khoản `flatform_type = 'tiktok'` chưa xoá của chính nhân viên.

| Hàm | Vào | Ra |
|---|---|---|
| `aka_agent_desktop_tiktok_event_bot_sync_v1()` | | `{ok, enabled, pollSeconds, scanSeconds, accounts:[{accountId, revision, since, pausedUntil, pauseCode, selfUsername, defaultReply:{enabled, revision}, rules:[{id, revision, position, conditions, matchWholeWord, matchIgnoreAccents}]}]}` |
| `aka_agent_desktop_tiktok_event_bot_comments_v1(p_account_id bigint, p_self jsonb, p_comments jsonb)` | `p_self`: `{uid, username}`; `p_comments` (≤ 200): `[{commentId, videoId, uid, username, name, text, createTime (giây), ruleId (số / null), ruleRevision}]` | `{ok, created, skipped, ignored}` |
| `aka_agent_desktop_tiktok_event_bot_claim_v1(p_runner_id text, p_account_ids bigint[], p_limit int)` | tài khoản máy đang giữ | `{ok, enabled, pollSeconds, jobs:[{jobId, claimToken, accountId, videoId, commentId, commentText, recipientUid, recipientUsername, recipientName, selfUsername, message}], paused:[{accountId, until, code}]}` |
| `aka_agent_desktop_tiktok_event_bot_report_v1(p_job_id bigint, p_claim_token uuid, p_result jsonb)` | `{status:'sent'|'failed'|'unknown'|'skipped', replyId?, commentStatus?, code?, errorMessage?}` | `{ok, status, pausedUntil?}` |

Tạo việc (`comments`):
- `since` = muộn hơn của `enabled_at` và lúc này − 24 giờ. Comment trước `since`, comment của chính tài khoản (`uid` = `p_self.uid`),
  comment trùng (`dedupe_key` có rồi) **không ghi** (đếm `ignored`).
- Còn lại luôn ghi một dòng: `skipped` + lý do `excluded` (UID / @ trong loại trừ), `min_gap` (bot đã trả lời người này trong
  `minGapMinutes`), `rule_changed` (quy tắc máy so không còn / đã đổi), `no_match` (không khớp quy tắc nào và câu chung tắt); không thì
  `pending`, `send_after` = lúc này + ngẫu nhiên trong `delay`, `expires_at` = `comment_at` + 24 giờ.
- Ghi `self_uid` / `self_username`, `last_scan_at`.

Nhận việc: như V672 (khoá dòng settings, một việc `sending` mỗi tài khoản, kiểm lại quy tắc / câu chung / loại trừ / khoảng cách / hạn
ngay trước khi giao), thêm: tài khoản đang tạm dừng thì giữ `pending`.

Báo kết quả (sai token → `claim_lost`; báo lại → trả kết quả cũ):

| `status` vào | `code` | Việc | Bot |
|---|---|---|---|
| `sent`, có `replyId` | | `sent`, ghi `reply_id`, `reply_status` (trạng thái cuối: block V790 đọc lại khi TikTok trả 7 "đang xét") | `commentStatus` 2: `hidden_streak` + 1, tới 3 thì tạm dừng `hidden` 6 giờ (V792; V788 là 24 giờ); khác 2: `hidden_streak` = 0 |
| `sent`, không `replyId` | | `unknown` `no_reply_id` | |
| `skipped` | `comment_gone` / `already_replied` | `skipped` + lý do đó | |
| `failed` | `challenge` | `failed` | tạm dừng 60 phút `challenge` |
| `failed` | `login_required` | `failed` | tạm dừng 30 phút `login_required` |
| `failed` | `restricted` | `failed` | tạm dừng 24 giờ `restricted` |
| `failed` | khác (`rejected`, `no_editor`, `guard_blocked`, …) | `failed`, `reason_code` = mã | |
| `unknown` | | `unknown` (không gửi lại) | |

Job pg_cron `aka-agent-tiktok-event-bot-maintenance` mỗi phút: `pending` quá hạn → `expired`; `sending` quá 5 phút → `unknown`
`runner_lost`; việc cũ hơn 90 ngày xoá theo lô.

## 4. RPC cho trang: `aka_agent_control_tiktok_event_bot(p_staff_id, p_organization_id, p_action, p_payload)` (service_role)

Như `aka_agent_control_event_bot` (V672 mục 7): `access`, `accounts`, `get`, `save`, `stop`, `exclusion_add`, `exclusion_remove`, `log`,
`log_detail`, `report`. Khác:
- `accounts`: tài khoản TikTok của nhân viên: `[{accountId, name, avatarUrl, loginStatus, username, botEnabled, ruleCount,
  defaultEnabled, pausedUntil, pauseCode, lastScanAt, lastClaimAt}]`.
- `get`: `{account, settings:{enabled, config, revision, defaultRevision, enabledAt, pausedUntil, pauseCode, pauseReason, lastScanAt,
  lastClaimAt, updatedAt}, rules:[{id, name, enabled, position, conditions, matchWholeWord, matchIgnoreAccents, message, revision}],
  exclusions, desktop:{online, lastSeenAt, appVersion, supportsTiktokEventBot}|null}`.
- `save`: `{accountId, revision, enabled, config, rules:[…]}`; bật từ tắt sang bật thì `enabled_at` = lúc này; đổi câu chung / quy tắc thì
  đóng việc chờ theo bản cũ (`rule_changed`), tắt quy tắc `rule_off`, tắt bot `bot_off`; trả `closedJobs`.
- Lỗi thêm `account_not_found` (không phải tài khoản TikTok của mình), `tiktok_off` (tổ chức chưa bật TikTok).
- `log` / `log_detail` / `report` cùng khuôn V672, trường riêng: `videoId`, `commentId`, `commentText`, `recipientUsername`,
  `replyId`, `replyStatus`, `errorCode` (thay `zaloErrorCode`).

## 5. Desktop

- `src/shared/tiktokEventBot.ts`: hợp đồng (kiểu, mã lý do, nhãn tiếng Việt, kiểm quy tắc); WebApp chép sang
  `packages/control-api/src/tiktokEventBot.ts`.
- `src/main/services/tiktokEventBot/`: vòng chạy thuần (`tiktokEventBotRuntime.ts`), cửa sổ ẩn theo tài khoản
  (`tiktokCommentSession.ts`: cùng phân vùng `persist:account_<id>`, tắt tiếng, đọc phản hồi `commentsV2` của trang Studio bằng
  `webContents.debugger`), nối DB + Electron (`tiktokEventBotHost.ts`).
- Block DB: `[bot] tiktok_comment_reply` (mở video, mở khung comment, tìm comment theo `commentId` trong phản hồi `/api/comment/list/` của
  trang, bấm "Trả lời", gõ, bấm Đăng). **Chốt an toàn trong trang**: lệnh `/api/comment/publish/` nào không mang đúng
  `reply_id` = `commentId` của việc thì bị chặn trước khi tới TikTok (`guard_blocked`), như bài học xoá nhầm 14/12.
- Nhịp: mỗi tài khoản một câu một lúc, nghỉ ít nhất 30 giây giữa hai câu; đọc Studio 3 phút một lần (`scanSeconds` 180).
- Không đọc / ghi hạn mức, `auto_campaign_details`, `auto_engine_leases`, khoá thao tác.

## 6. WebApp

- Route mới `POST /event-bot/tiktok` gọi `aka_agent_control_tiktok_event_bot` (cùng cách của `/event-bot`).
- Trang Bot sự kiện: cột tài khoản ghép tài khoản Zalo và TikTok (TikTok chỉ hiện khi `access` của TikTok bật); chọn tài khoản TikTok thì
  hiện tab "Comment mới" (câu chung + quy tắc từ khoá; chưa có ô thử với comment mẫu) và "Loại trừ" (UID / @username). Báo cáo dùng lại
  trang Nhật ký và báo cáo, thêm cột comment / video. Mục menu "Bot sự kiện" hiện khi Bot sự kiện Zalo hoặc TikTok bật (anh chốt 14/12;
  Zalo tắt mới hỏi thêm TikTok).

## 7. Tình trạng (14/12/2026)

Code xong theo "Chưa cần, code luôn"; nhánh đã đẩy. **V788 + V789 đã apply akachat 16:42 VN 14/12** ([biên nhận](../migrations/snapshots/tiktok-event-bot-v788/apply-receipt.json)); chưa deploy Web, chưa build Desktop.


| Phần | File | Kiểm |
|---|---|---|
| DB | [V788](../migrations/migration_v788_tiktok_event_bot.sql) + [gỡ](../migrations/rollback_v788_tiktok_event_bot.sql) (số tạm) | `node scripts/tiktok-event-bot/v788-smoke.cjs` (PostgreSQL cục bộ, hàm V672 / V758 lấy nguyên văn từ file migration; 65 kiểm: công tắc, quyền, lưu / lệch revision, comment mới → việc / bỏ qua đúng lý do, chống trùng, nhận việc, khoảng cách cùng người, ẩn 3 lần tạm dừng, captcha, sửa quy tắc đóng việc cũ, dừng, bật lại không trả lời bù comment lúc tắt, nhật ký, báo cáo, job dọn, gỡ rồi apply lại) |
| Block | [V789](../migrations/migration_v789_tiktok_event_bot_blocks.sql) sinh bằng `node scripts/build-v789-sql.cjs` từ `scripts/tiktok-event-bot/blocks/` | `node_modules/.bin/electron scripts/tiktok-event-bot/reply-electron-smoke.cjs` (Electron thật, trang TikTok giả; 10 kiểm: comment ở trang 2, đã xoá, đã trả lời, chốt chặn reply_id sai, TikTok từ chối, captcha, link sai) |
| Desktop | `src/shared/tiktokEventBot.ts`, `src/main/data/repositories/tiktokEventBotRepository.ts`, `src/main/services/tiktokEventBot/*`, `handlers.ts` (bật / tắt cùng chỗ kiểm đăng nhập Website), `desktopRuntimeSnapshot.ts` (khoá `tiktokEventBot` sau `eventBot`) | `node scripts/tiktok-event-bot/runtime-smoke.cjs` (14 ca); typecheck node + web sạch. Đọc Studio thật bằng `ElectronTiktokCommentSession.scan` với phiên 14842 (chỉ đọc, 14/12): 2 giây, đúng UID, đúng comment |
| Web | WebApp nhánh `claude/tiktok-event-bot` (worktree `../akaAgentWebApp-tiktok-event-bot`, từ `dev_1`): `packages/control-api/src/tiktokEventBot.ts` (chép nguyên văn), API `POST /event-bot/tiktok`, `apps/web/src/features/eventBot/Tiktok*` + `EventBotPage.tsx` (cột tài khoản hai nhóm, `platform=tiktok`), menu | typecheck 4 gói; test control-api 1.236, api 3.364, web 1.919 + AppShell / TikTok / Zalo 57 đạt |

Chưa làm / chưa đo: chưa trả lời thật lần nào bằng block (anh để sau); `/tiktokstudio/api/web/user` không có tên người dùng nên tên lấy từ
`auto_accounts.username` hoặc comment của chính tài khoản; Studio chỉ lấy 20 comment mỗi trang, cuộn tối đa 10 trang mỗi lần đọc.

**Đọc lại câu trả lời "đang xét" (14/12/2026, anh: "Bảo session sửa"; anh giữ "ẩn 3 lần liền thì dừng 24 giờ")**: TikTok trả `status: 7`
lúc đăng thì block chờ ~30 giây (`recheckDelayMs`), mở lại video, đọc câu trả lời trong `reply_comment` của comment gốc ở
`/api/comment/list/` (hoặc danh sách trả lời đã tải), tối đa 2 lần; báo DB trạng thái cuối nên bộ đếm ẩn tính đúng. Vẫn 7 sau 2 lần thì báo
7 (DB coi như không bị ẩn, như cũ). Bị ngắt trong lúc đọc lại thì bộ chạy vẫn báo `sent` (`vars.sent`). Chỉ đổi block:
[V790](../migrations/migration_v790_tiktok_event_bot_reply_recheck.sql) (số tạm; `node scripts/build-v790-sql.cjs --write`; UPDATE có kiểm md5
code V789, không DDL; bản V789 đã apply đóng băng ở `scripts/tiktok-event-bot/v789/`). Kiểm: `reply-electron-smoke.cjs` 19 kiểm (thêm 3 ca
7 → 1 / 2 / vẫn 7); đoạn đọc lại chạy trên TikTok thật (chỉ đọc) ra đúng `status 2` "Shark," của câu trả lời thật 16:16. **V790 đã apply akachat 17:16:14 VN 14/12** (sổ `20261214101614`, md5 sổ = file; [biên nhận](../migrations/snapshots/tiktok-event-bot-v790/apply-receipt.json)).

**Nghỉ 6 giờ khi bị ẩn 3 câu liền (14/12/2026, anh: "Cố định ngắn hơn", "6 giờ"; trước là 24 giờ):**
[V792](../migrations/migration_v792_tiktok_event_bot_hidden_pause_6h.sql) (số tạm; `node scripts/build-v792-sql.cjs --write`) thay hàm
`aka_agent_desktop_tiktok_event_bot_report_v1` của V788 bằng CREATE OR REPLACE (kiểm md5 thân trước / sau, giữ quyền; DDL nên PostgREST nạp lại
schema). `TIKTOK_EVENT_BOT_PAUSE_MINUTES.hidden` = 360 (bản chép WebApp đổi theo). Kiểm: `node scripts/tiktok-event-bot/v788-smoke.cjs
--with-v792`. **V792 đã apply akachat 17:37:47 VN 14/12** (sổ `20261214103747`, md5 sổ = file; 1 lỗi 500 lúc PostgREST nạp lại schema; [biên nhận](../migrations/snapshots/tiktok-event-bot-v792/apply-receipt.json)).

