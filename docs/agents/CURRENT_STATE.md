# Trạng thái đã xác nhận — cập nhật 16/12/2026

[V801 + V802: công tắc máy chủ Desktop và khoá / mở khoá máy chủ](../DESKTOP_SERVER_SWITCH.md) (chuyển Supabase sang máy tự vận hành ở Việt Nam) **đã áp dụng trên akachat lúc 16:15:10–16:15:24 VN ngày 16/12/2026**, sổ `20261216091510` / `20261216091521`, không áp dụng lại. Thêm một ngoại lệ đọc trước đăng nhập: RPC `aka_agent_desktop_server_target` (anon + service_role, chỉ trả `cloud` / `viettel`); dòng `desktop.server.target` = `cloud`. Hàm chạy trước request `aka_agent_block_denied_ip_request` nay có md5 `6b06975c…` (thêm khối khoá máy chủ ở đầu): sửa hàm này về sau dựng từ bản này. Máy chủ chưa khoá (`private.aka_server_is_locked()` = false). Desktop có công tắc chưa build / phát hành. [Biên nhận](../../migrations/snapshots/server-switch-v801-v802/apply-receipt.json).

[V783 sửa nút Tiếp trong khung đăng bài Facebook](../FACEBOOK_COMPOSER_NEXT_V783.md) **đã áp dụng trên akachat lúc 14:40:50 VN ngày 14/12/2026**. Element `FbComposerNextButton` (#1546) chỉ khớp toàn bộ nhãn Tiếp, Tiếp theo hoặc Next. Thoát hẳn app và mở lại để nạp XPath. [Biên nhận](../../migrations/snapshots/fb-composer-next-v783/apply-receipt.json). Không áp dụng lại.

[V780 chọn khách hàng cũ theo SĐT](../OLD_PHONE_CUSTOMERS_V780.md) đã áp dụng trên akachat lúc 15:17:02 VN ngày 14/12/2026, sổ `20261214081702`. Đã kiểm ba hàm, quyền và phạm vi nhân viên, tổ chức với hai vai trò gọi. Không áp dụng lại. Chưa triển khai API, Web hay phát hành ứng dụng trong đợt này.

Hộp thư Page, khối 2885 (`[engine] fb_send_page_inbox_message`) và bước 20: bản đang chạy là [V777](../ENGINE_V2_FACEBOOK_PAGE_INBOX_ALWAYS_CAPTURE_V777.md), MD5 `0f83af6ee4520a7012111c25ca70f26d`, áp dụng lúc 23:29:17 VN ngày 12/12/2026 ([biên nhận](../../migrations/snapshots/engine-facebook-v777/apply-receipt.json)). Sửa khối này về sau thì dựng từ `require('./build-v777-sql.cjs').NEW_CODE`. Chuỗi đã áp dụng trong ngày, không áp dụng lại bản nào:

- [V772](../ENGINE_V2_FACEBOOK_PAGE_INBOX_REOPEN_V772.md) 19:50:26: tìm lại bằng chữ đầu + chữ cuối, tải lại hội thoại kẹt một lần.
- [V773](../ENGINE_V2_FACEBOOK_PAGE_INBOX_ROW_PICK_V773.md) 21:54:49: chỉ bấm dòng mang đúng tên khách.
- [V774](../ENGINE_V2_FACEBOOK_PAGE_INBOX_LOAD_ERROR_V774.md) 22:31:09: mã FB60 khi Facebook báo lỗi mở cuộc trò chuyện.
- [V775](../ENGINE_V2_FACEBOOK_PAGE_INBOX_FB24_EVIDENCE_V775.md) 22:58:31: ảnh FB24 thấy danh sách đã lọc.
- [V776](../ENGINE_V2_FACEBOOK_PAGE_INBOX_FB24_TEXT_V776.md) 23:14:55: FB24 ghi "Thất bại" với câu mới; mã FB61 khi Page có nhiều cuộc trò chuyện cùng tên.
- V777 23:29:17: FB23, FB24, FB61 luôn có ảnh cho khách (nút "Xem" ở Lịch sử chạy).

Desktop (đã merge `dev_3` qua #993, chưa build): tiêu đề khung xem ảnh FB23 / FB24 / FB61 lấy câu đã duyệt của mã kèm mã, như dòng kết quả.

[Tìm kiếm Inbox Page V768](../ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_V768.md) **đã gỡ khỏi akachat lúc 14:27:38 VN ngày 12/12/2026, không áp dụng lại**. [Biên nhận gỡ](../../migrations/snapshots/engine-facebook-v768/rollback-receipt.json): áp dụng từ 13:15:29, đóng nhầm 404 khách của 11 chiến dịch, đã trả về "chờ xử lý" lúc 14:33:38. Khối 2885 và bước 20 đã về V767.

[V771 đo tìm kiếm Inbox Page](../ENGINE_V2_FACEBOOK_PAGE_INBOX_OBSERVE_V771.md) **đã gỡ lúc 13:12:22 VN ngày 12/12/2026** theo [biên nhận gỡ](../../migrations/snapshots/engine-facebook-v771/rollback-receipt.json). Tại thời điểm gỡ, khối 2885 và bước 20 đã về V767 (`bf38ca1e679545d7d8c54108634a4c99`). Đã bỏ dòng sổ V771, giữ dữ liệu lịch sử. Không áp dụng lại V771. Chính sách dừng và XPath không đổi.

[Inbox Page V767](../ENGINE_V2_FACEBOOK_PAGE_INBOX_V767.md) **đã áp dụng trên akachat lúc 11:25:31 VN ngày 12/12/2026**. [Biên nhận](../../migrations/snapshots/engine-facebook-v767/apply-receipt.json) xác nhận phiên bản `20261212042530` có MD5 trùng tệp SQL. Không áp dụng lại. Khối 2885 chờ xác minh tối đa 15 giây sau khi xóa ô tìm kiếm. Bước 20 khớp mã khối mới. Đã đổi mẫu mặc định FB23 và FB24, giữ XPath V730 và trạng thái DB. Bản Desktop có nhãn chi tiết và lưu thêm ảnh cùng DOM cho FB24 chưa phát hành.

[V730 XPath mở hội thoại inbox Page](https://github.com/aligoinc/akaAgent/pull/938): **đã apply akachat 15:45:29 VN 07/12/2026** (sổ `20261207084527`, md5 sổ = file `c8194900…`, không apply lại; [biên nhận](../../migrations/snapshots/fb-page-inbox-conversation-xpath-v730/apply-receipt.json)). Element `FbPageInboxConversationResult` (id 1556) = `//*[@data-pagelet='GenericBizInboxThreadListViewBody']//*[@role='presentation']` | XPath V67 (`uiScrollableAreaContent`, giữ cho giao diện cũ): Business Inbox mới đặt mục hội thoại sau khi chọn kết quả tìm trong `GenericBizInboxThreadListViewBody`, XPath V67 khớp 0 phần tử nên block 2885 không mở được hội thoại và ra `wrong_conversation`. Chỉ đổi xpath, block / workflow giữ nguyên. Desktop nạp `auto_elements` một lần cho cả vòng đời app: app đang mở phải thoát và mở lại mới nhận XPath mới. Gỡ: `rollback_v730_facebook_page_inbox_conversation_xpath.sql`.

[V724 sửa làm mới đăng ký máy iPhone nhận thông báo](../NOTIFICATION_CENTER.md#v724--làm-mới-đăng-ký-máy-iphone-không-còn-lỗi-23502-đã-apply-04122026-2030-vn): **đã apply akachat 20:30:19 VN 04/12/2026** (sổ `20261204133019`, md5 sổ = file `c985f513…`, không apply lại; [biên nhận](../../migrations/snapshots/notification-device-reregister-v724/apply-receipt.json)). `register_device` của `private.aka_agent_notification_center` ghi `is_active = NOT coalesce(<điều kiện user_removed>, false)`: máy đang hoạt động (`deactivated_reason` NULL) làm mới tự động không còn lỗi 23502. Luật `user_removed` / `explicit` giữ nguyên.

[V717 chỉ mục cho claim engine v2](../ENGINE_CLAIM_COST_V717.md): **p2 đã apply akachat 17:14:31 VN, p1 17:25:14 VN 04/12/2026** (sổ `20261204101447` / `20261204102532`, md5 sổ = file `6808ff1e…` / `7ade9fc7…`, không apply lại; [biên nhận](../../migrations/snapshots/engine-claim-cost-v717/apply-receipt.json)). `auto_campaign_details` có thêm `idx_campaign_details_account_action_created_v717 (account_id, action_code, created_at)` (câu đếm hạn mức khung giờ của claim và `countLimitDetailsInWindow`); `auto_campaign_input_data` có thêm `idx_campaign_input_data_pending_head_v717 (campaign_id, (id + 0)) WHERE status = 'chờ xử lý' AND COALESCE(is_delete, false) = false` (câu chọn data đầu hàng đợi). Không đổi thân hàm. V722 thay thân claim lúc 17:29:49 VN sau p2 nên mọi phiên đã biên dịch lại claim (không còn phiên giữ kế hoạch cũ). Phần p3 viết thêm chưa từng apply, đã bỏ khỏi repo 04/12.

[V715 bỏ 6 chỉ mục thừa ở bảng gateway chat cũ / CRM](../CHAT_GATEWAY_CRM_REDUNDANT_INDEXES_20261203.md): **đã apply akachat 21:13:03 VN 03/12/2026** (sổ `20261203141303`, md5 sổ = file `e65dd814…`, không apply lại; [biên nhận](../../migrations/snapshots/drop-redundant-gateway-crm-indexes-v715/apply-receipt.json)). `messages` không còn `idx_messages_unique` (chặn trùng bằng `idx_messages_unique_full`) và 3 chỉ mục INVALID; `contacts` không còn `idx_contacts_last_updated_time`; `message_gom` không còn HNSW `idx_message_gom_question_embedding`. Còn giữ, chờ chủ xác nhận: `idx_messages_shop_id`, `idx_messages_customer_id`, `idx_messages_agent_qa_cache_id`, `idx_messages_source`.

[V712 bỏ 3 chỉ mục thừa](../DROP_REDUNDANT_RUN_INDEXES_V712.md): **đã apply akachat 17:54:18 VN 03/12/2026** (sổ `20261203105418`, md5 sổ = file `8b1cbfc0…`, không apply lại; [biên nhận](../../migrations/snapshots/drop-redundant-run-indexes-v712/apply-receipt.json)). `auto_run_steps` chỉ còn `auto_run_steps_pkey` + `idx_run_steps_run`; `auto_campaign_run_events` không còn `idx_campaign_run_events_target_type`. Câu app không đổi kế hoạch; câu tay lọc `node_id` / `block_name` đọc theo `run_id` rồi lọc.

[Desktop + App Server 11.4.0](../audits/akaagent-11.4.0-20261207/README.md): **build 18:14–18:18 VN 07/12/2026** từ `codex/release-11.4.0`
`456206b9` (nền `dev_3` `ca1fcd3c` sau #945; gồm #924, #925, #933, #934, #939, #941, #943). Chưa phát hành, App Server `acdcf282…` chưa cài VPS.
Bộ kiểm rút gọn 211 đạt, 4 hỏng đã biết, 4 hỏng giống 11.3.0 (đã giải thích trong biên nhận).

[Desktop + App Server 11.3.0](../audits/akaagent-11.3.0-20261204/README.md): **build 19:13–19:31 VN 04/12/2026** từ `codex/release-11.3.0`
`81f6a203` (nền `dev_3` `7f97520d` sau #918; gồm #893, #908, #912, #913, #914, #915). **Desktop đã phát hành** (anh tải lên 20:03–20:04 VN,
feed ba nền tảng 11.3.0, cùng số byte bản build). App Server `603b7d0d…`; VPS khởi động lại 20:00–20:02 VN, chưa xác nhận bản trên VPS.
Cùng đợt: ChatApi `60d3d23` cả ba nhóm (19:32–19:37 VN), Web `8f8bdce3` (sửa build ở WebApp #377), Chat Web `25b1585` (19:58 VN).

[Desktop + App Server 11.2.0](../audits/akaagent-11.2.0-20261202/README.md): **build 20:10–20:15 VN 02/12/2026** từ `codex/release-11.2.0`
`05357367` (nền `dev_3` `e27b96b8` sau #886; gồm #877, #878 việc bán hàng hôm nay, #884). **Desktop đã phát hành** (anh tải lên 20:27–20:28 VN,
feed ba nền tảng 11.2.0, cùng số byte bản build). **App Server 11.2.0 chạy trên VPS từ ~20:24:47 VN** (anh tự cài; kiểm 20:45 VN: 694 lượt engine
`server`, 0 treo, 0 lỗi 4xx / 5xx), `0bc37b54…`, không phát hành. Cùng đợt: ChatApi `api` `c5d2018` (20:14 VN), Chat Web `29109c6` (20:15 VN).
V699 chưa apply (App Server đã lên VPS, tới lượt việc bán hàng hôm nay).

[App Server 11.1.1 trên VPS](../audits/akaagent-server-11.1.1-20261202/README.md):
**Đã build 12:45:54–12:46:43 VN và anh cài lên VPS 103.153.72.222, chạy từ 12:53:16 VN, 02/12/2026** (kiểm 12:55 VN: `version.txt`
11.1.1, `server.log` đã xoay vòng, `[ServerHealth]` có `dbActive` / `dbQueued`, 0 lỗi 4xx / 5xx theo `edge_logs`). Chỉ App Server
(Desktop vẫn 11.1.0), nguồn `claude/release-server-11.1.1` `11a95157` = `dev_3` `a6a0c897` (#877) + commit version. Bộ cài
`akaAgent-Zalo-Server-Internal-Setup-11.1.1.exe` `8e863685…`, không phát hành. Chưa qua giờ cao điểm.

[Quyền sequence nhật ký lỗi Zalo API (V675)](../../migrations/migration_v675_zalo_api_error_logs_sequence_grants.sql):
**V675 đã apply akachat 27/11/2026 10:32:16 VN** (`20261127033216`, md5 sổ = tệp `35b43d22…`, không apply lại;
[biên nhận](../../migrations/snapshots/zalo-api-error-logs-seq-v675/apply-receipt.json)). Trả lại quyền trên
`public.auto_zalo_api_error_logs_id_seq` mà khối `$grants$` của V525 thu nhầm (mẫu `auto\_zalo\_%` quét cả `public`):
`service_role` SELECT / UPDATE / USAGE, `aka_agent_desktop` USAGE, `aka_agent_chat_api` SELECT / USAGE. Từ 18:42:15 VN 25/11 tới lúc
apply, mọi lần ghi nhật ký lỗi Zalo API (Desktop / App Server qua PostgREST và ChatApi) báo `permission denied for sequence`, mất khoảng
42 nghìn dòng (không lấy lại được); chiến dịch không bị ảnh hưởng vì cả hai nơi gọi bắt lỗi. Hậu kiểm: 0 lỗi sequence sau apply, Desktop ghi
lại từ 10:32:21 VN, ChatApi từ 10:38:30 VN, PostgREST không nạp lại schema.

[Bộ lọc Hành động và "Gộp hành động vào một dòng" ở tab Kết quả chạy (V539/V540)](../CAMPAIGN_RESULT_ACTION_FILTER_DESKTOP_V540.md):
Mã Desktop đã merge `dev_3` qua PR #684, **có trong bản build 9.8.0 (16/11/2026), chưa phát hành**. Hai hàm chỉ đọc
`aka_agent_list_campaign_details_page_v3` và `aka_agent_read_campaign_result_recipients` **đã có trên akachat** từ tối 14/11/2026 (người dùng
chạy tệp WebApp bằng SQL Editor; thân hàm khớp tệp, md5 `prosrc` `4e5c3003…` / `3fe7e598…`, ACL `{postgres, service_role}`), **sổ migration
không có dòng**: `migration_v539_campaign_result_actions.sql` là bản chép giống từng byte tệp đó (md5 `e845efc8…`), đừng chạy lại (preflight
từ chối). **V540 (GRANT hai hàm cho `aka_agent_desktop`) đã apply akachat 15/11/2026 00:10:26 VN** (`20261114171026`, md5 sổ = tệp
`55a9e025…`, không apply lại; [biên nhận](../../migrations/snapshots/campaign-result-actions-desktop-v540/apply-receipt.json)); hậu kiểm:
ACL `{postgres, service_role, aka_agent_desktop}`, thân hàm không đổi, role Desktop đi vào hàm và bị chặn đúng `desktop_staff_scope_denied`,
0 lỗi 5xx. Số tiếp theo cho việc khác là V541 trở đi (V539 đã dùng làm tên tệp dù chưa có dòng sổ).

[Engine v2 bỏ qua claim token bộ cũ treo trên chiến dịch đã xoá / tạm dừng (V527)](../ENGINE_V2_LEGACY_STALE_CLAIM_V527.md):
**V527 đã apply akachat 14/11/2026 02:07:26 VN** (`20261113190717 / migration_v527_engine_claim_skip_stale_legacy_token`; md5 sổ = md5 tệp
`40f62f5f…`; không apply lại). Chỉ thay thân `aka_agent_engine_claim_target_v1(jsonb)` (V507 `e09100fd…` → `f8935a5a…`; chủ sở hữu, quyền,
SECURITY DEFINER, `search_path` giữ nguyên): claim token bộ cũ trên chiến dịch đã xoá / "tạm dừng", không unit lease, không data "đang chạy",
`runtime_claimed_at` và `updated_at` cũ hơn `engine.legacy_stale_claim_minutes` (mặc định 30, chưa có dòng thiết lập) không còn trả
`legacy_busy`; token thao tác tài khoản, unit lease, claim trên chiến dịch chờ / đang chạy vẫn chặn; hàm không xoá token. Trước apply 437 tài
khoản Zalo Server của tổ chức chưa bật cờ sẽ đứng khi bật cờ, sau apply 0 (453 tổ chức đã bật cờ lúc apply). Smoke tự huỷ trên production đạt;
0 lỗi 5xx/503, PostgREST nạp lại schema 1,8 s. Migration, smoke, script quét chỉ đọc `scripts/engine-v2-legacy-busy-scan.cjs` đã merge
`dev_3` qua #674 (02:05 VN, trước khi apply). [Receipt](../../migrations/snapshots/engine-claim-stale-legacy-token-v527/apply-receipt.json).

[Đồng bộ trạng thái tin nhắn Zalo, phần của chương trình gửi](../ZALO_MESSAGE_STATUS_SYNC.md):
**Cập nhật 27/11/2026 (đọc production): V525 / V526 ĐÃ apply akachat 25/11/2026 18:42:12 / 18:42:25 VN** (`20261125114212` /
`20261125114225`, md5 sổ = tệp `1250bb56…` / `342d5840…`); `zalo.message_status_sync.enabled` = `true` từ 19:12:58 VN 25/11,
`organization_ids` = `all`. Phần "CHƯA apply" và "chưa có dòng thiết lập" bên dưới là trạng thái 13/11, không còn đúng. Khối `$grants$` của
V525 thu nhầm quyền sequence `auto_zalo_api_error_logs_id_seq`, đã sửa bằng V675 (mục trên cùng).
**Mã đã merge `dev_3` qua #672 (13/11/2026; WebApp `dev_1` qua #226), chưa build/phát hành,
App Server chưa cài VPS. `migration_v525_zalo_message_status_sync.sql` và `migration_v526_zalo_message_status_statuses.sql`
CHƯA apply** (ban đầu giữ 522/523, đổi thành 525/526 trước khi merge vì sổ DB thật nhận `migration_v522_data_group_member_matches_desktop` lúc 22:23:07 VN và V524 lúc 22:23:57 VN 13/11; lúc đổi (22:57 VN) số lớn nhất trong sổ và trên mọi nhánh là 524; kiểm lại sổ trước khi apply). Chưa có dòng
`zalo.message_status_sync.*` nào trong DB nên tính năng đang tắt với mọi tiến trình. Hàm mới khi apply: `aka_agent_ingest_zalo_message_status(text,jsonb)`
(EXECUTE `service_role`, `aka_agent_chat_api`) và `aka_agent_desktop_ingest_zalo_message_status(jsonb)` (EXECUTE chỉ `aka_agent_desktop`,
lấy nhân viên từ phiên Desktop). Kiểm cục bộ: smoke 29 nhóm, ba typecheck 0 lỗi, bộ kiểm SQL 239 bước (PostgreSQL 16, chạy ở akaAgentWebApp).
Chưa chạy trên Electron/App Server thật, chưa kiểm trên PostgreSQL 17.

[Lọc trùng khi thêm data vào Nhóm data trên Desktop + V522](../DATA_GROUP_MEMBER_MATCHES_DESKTOP_V522.md):
Code đã merge `dev_3` qua #670 (13/11/2026), **chưa build/phát hành; V522 đã apply akachat 13/11 22:23:07 VN** (`20261113152307`, không apply lại, md5 sổ = file `a9d5a64b…`, [biên nhận](../../migrations/snapshots/data-group-member-matches-desktop-v522/apply-receipt.json)).
Cửa sổ "Thêm data từ file" của Nhóm data có hai ô "Bỏ data đã có trong nhóm này" (bật sẵn) và "Bỏ data đã có ở nhóm data khác",
cộng khung lọc với chiến dịch (V491/V493) cho nhóm loại SĐT; gọi hàm đọc V519 bằng token Desktop qua IPC `data-group:member-matches`.
V522 chỉ `GRANT EXECUTE` hàm V519 cho `aka_agent_desktop` (số 520/521 là nhắc gia hạn, đã apply 13/11; apply bằng bản dán SQL Editor
`migrations/tests/migration_v522_data_group_member_matches_desktop_paste.sql`; PR #669 cũng lấy số 522 cho `migration_v522_zalo_engagement_catalog_ordered_walk` (chưa apply): sổ đã có V522 này nên preflight của bản đó từ chối (`v522 already recorded…`), bản đó phải đổi số trước khi apply). Chưa có quyền thì Desktop ẩn hai ô và thêm data như trước, không báo lỗi.
Kiểm thử: SQL 33/33, service 12/12, giao diện Electron 13/13, hai typecheck sạch. Chưa gọi thật qua PostgREST bằng token Desktop.

[V519 đối chiếu khách đã có khi nhập vào Nhóm data](../DATA_GROUP_MEMBER_MATCHES_V519.md):
**Đã apply akachat lúc 19:57:24 VN, 13/11/2026** (`20261113125724 / migration_v519_data_group_member_matches`;
md5 sổ = md5 tệp `2e561485…`; không apply lại). Chỉ thêm hàm đọc `aka_agent_read_data_group_member_matches(bigint,bigint,text,text,jsonb)`
(STABLE, SECURITY DEFINER, 15 giây, EXECUTE chỉ `service_role`); hàm nạp và mọi bảng/index giữ nguyên. Mang số 519 vì sổ đã có
`migration_v518_renewal_reminder_state` (apply 19:45 VN cùng ngày). Thử rồi hủy trên production trước apply; sau apply gọi thật trên
nhóm 9.878 thành viên: 500/500 số đã có được báo, 0/500 số bịa, 1.000 giá trị 139 ms; 0 lỗi 5xx/503 quanh phút apply.
Caller là API akaAgentWebApp (nhánh `dev_1`), **chưa deploy**, nên chưa có lượt gọi thật. Desktop và iOS chưa dùng.
[Receipt](../../migrations/snapshots/data-group-member-matches-v519/apply-receipt.json).

[Build akaAgent Desktop + App Server 10.6.0](../audits/akaagent-10.6.0-20261125/README.md):
**Đã build Desktop Windows x64, Mac ARM64, Mac Intel x64 lúc 00:59:38–01:03:12 VN và App Server nội bộ 01:03:12–01:04:03 VN, 25/11/2026. Đã phát
hành Desktop: feed ba nền tảng trả 10.6.0, bộ cài tải lên 01:07 VN 25/11, cùng số byte với bản build (kiểm 02:07 VN); App Server chưa rõ đã cài VPS.** Nguồn worktree `release-10.6.0`, nhánh `codex/release-10.6.0` `dc3ca157` (chỉ
đổi version) trên `origin/dev_3` `5f0f20e3` sau PR #786. Mới so với 10.5.0: AI lọc bài / comment Facebook phần Desktop (#780), câu Z127 + cảnh báo
nghỉ 300 giây (#781), kiểm cú pháp nội dung ở đường lưu (#783, công tắc chưa có dòng = chặn), ba lỗi hẹn giờ (#784 / #786). Trước khi build theo
cùng yêu cầu: V650 apply 00:52 VN, ChatApi `worker` deploy 00:56 VN (`dev-1a808cb-20261125`); Web đã có phần của các PR (v143). 117/140 bước kiểm
đạt, 23 lỗi đã giải thích (bài kiểm chưa theo code mới, hỏng sẵn, theo giờ chạy, môi trường; ba bài phát lại không chạy được vì mất tệp đầu vào).
[Receipt](../audits/akaagent-10.6.0-20261125/build-receipt.json).

[Build akaAgent Desktop 10.5.0](../audits/akaagent-10.5.0-20261123/README.md):
**Đã build Desktop Windows x64, Mac ARM64, Mac Intel x64 lúc 20:52:56–20:56:25 VN, 23/11/2026. Đã phát hành: feed ba nền tảng trả 10.5.0,
bộ cài tải lên 21:10 VN 23/11, cùng số byte với bản build (kiểm 00:36 VN 25/11). Không có #780–#784 (merge 24/11). Không build App Server** (#778 không đổi file nào của gói Server). Nguồn worktree `release-10.5.0`, nhánh `codex/release-10.5.0`
`dd4395ed` (chỉ đổi version) trên `origin/dev_3` `3d63c453` sau PR #779. Mới so với 10.4.0: khung "Sau khi chạy: đưa khách vào nhóm" trong form
chiến dịch và trang Tự động hóa ba thẻ (Quy trình = trang Web nhúng, Từ chiến dịch, Quy tắc cũ) (#778, V627); API / Web đang chạy đã có phần
của #778 (đọc 20:54 VN 23/11). 112/122 bước kiểm đạt, 10 lỗi đã giải thích (bài kiểm chưa theo code mới, hỏng sẵn, V622 theo giờ chạy; bản chép
V622 đạt). Không DB/deploy service trong bước build. [Receipt](../audits/akaagent-10.5.0-20261123/build-receipt.json).

[Build akaAgent Desktop 10.4.0](../audits/akaagent-10.4.0-20261122/README.md):
**Đã build Desktop Windows x64, Mac ARM64, Mac Intel x64 lúc 22:23:07–22:28:49 VN, 22/11/2026. Đã phát hành: feed ba nền tảng trả 10.4.0,
bộ cài trên akabiz.net tải lên 23:14–23:15 VN 22/11, cùng số byte với bản build (kiểm 20:51 VN 23/11). Không build App Server** (sau 10.3.0 gói Server chỉ đổi kiểu ở `src/shared/types.ts`). Nguồn worktree `release-10.4.0`, nhánh
`codex/release-10.4.0` `4621949a` (chỉ đổi version) trên `origin/dev_3` `993b5b9f` sau PR #777. Mới so với 10.3.0: đồng bộ akaBiz Auto sang
akaAgent (#775, V623 / V625; API WebApp chưa deploy nên nút Đồng bộ báo máy chủ chưa hỗ trợ), thông báo nổi Desktop và nhãn Chào ngày mới
(#776, V624). 105/119 bước kiểm đạt, 14 lỗi đã giải thích (bài kiểm chưa theo code mới, hỏng sẵn, theo giờ chạy, hoặc bash 3.2 của Mac).
Không DB/deploy service trong bước build. [Receipt](../audits/akaagent-10.4.0-20261122/build-receipt.json).

[Build akaAgent Desktop + App Server 10.3.0](../audits/akaagent-10.3.0-20261121/README.md):
**Đã build Desktop Windows x64, Mac ARM64, Mac Intel x64 lúc 23:26:35–23:30:28 VN và App Server nội bộ 23:34:00–23:35:05 VN, 21/11/2026. Chưa
upload/phát hành/feed (anh tự phát hành); App Server chưa cài VPS.** Nguồn worktree `release-10.3.0`, nhánh `codex/release-10.3.0` `120d54a7` (chỉ
đổi version) trên `origin/dev_3` `3a08a107` sau PR #771. Mới so với 10.2.0: quét data Nhà Tốt / Batdongsan / Trang Vàng (#770, V618, chỉ tổ chức 1),
đăng bài nhóm ẩn danh (#765, #768, V616 / V617), "Đã từ chối kết bạn" (#764, V615), theo dõi tương tác có hạn đọc cấu hình và dùng tạm cấu hình vừa
hết hạn (#762, #766), trang xác minh / đăng nhập ra FB04 / FB43 (#760, V607), tìm data đẩy qua DB và quản trị viên group vào Nhóm data (#761, #763,
#767, #769). App Server build lại vì gói Server có `campaignScheduler.ts` và theo dõi tương tác đổi (29/255 file sau 10.2.0). 96/107 bước kiểm đạt,
11 lỗi đã giải thích (bài kiểm chưa theo code mới, theo giờ chạy, hoặc hỏng sẵn). Không DB/deploy service trong bước build.
[Receipt](../audits/akaagent-10.3.0-20261121/build-receipt.json).

[Build akaAgent Desktop 10.2.0](../audits/akaagent-10.2.0-20261120/README.md):
**Đã build Windows x64, Mac ARM64, Mac Intel x64 lúc 22:51:02–22:54:20 VN, 20/11/2026. Chưa upload/phát hành/feed (anh tự phát hành). Không
build App Server** (10/247 file trong gói Server đổi sau 10.1.0, đều là engine v2 / Facebook mà App Server không chạy, kiểu dữ liệu, hoặc bộ giữ máy
ngủ tắt mặc định trên Windows). Nguồn worktree `release-10.2.0`, nhánh `codex/release-10.2.0` `19e0cdde` (chỉ đổi version) trên `origin/dev_3`
`37efb347` sau PR #757. Mới so với 10.1.0: "Nâng cấp và mua gói" (#732), trang "Tin nhắn Facebook" (#746), câu lỗi Quét data + nút "Mở trình
duyệt" (#749, #756), AutoCheck không hạ tài khoản ở trang lỗi (#754), lượt engine FB bị ngắt ra RUN01 / SYS02 (#734), DOM kèm ảnh lỗi (#739,
V595), bộ giữ máy ngủ chờ thức liền 60 giây (#735), dòng "⏸ Dừng gửi" (#750, V601). 82/87 bước kiểm đạt, 5 bước lỗi đã giải thích (2 hỏng sẵn,
3 do chính bài kiểm). Không DB/deploy service trong bước build. [Receipt](../audits/akaagent-10.2.0-20261120/build-receipt.json).

[Build akaAgent Desktop 10.1.0](../audits/akaagent-10.1.0-20261119/README.md):
**Đã build lại lần 2 Windows x64, Mac ARM64, Mac Intel x64 lúc 20:54:28–20:57:39 VN, 19/11/2026, vì #726 (mục "Lỗi không xác định"
cho admin akaBiz, V588) merge `dev_3` lúc 20:09 VN sau khi cắt nhánh lần 1. Chưa upload/phát hành/feed (anh tự phát hành). Không build App
Server** (9/247 file trong gói Server đổi sau 10.0.0, 0 sau lần 1: phần engine / Facebook App Server không chạy, và #724 đo khoảng chờ bằng
đồng hồ đơn điệu, không đổi hành vi khi giờ máy đúng). Nguồn worktree `release-10.1.0`, nhánh `codex/release-10.1.0-r2` `a195d29d` (chỉ
đổi version, cherry-pick của commit version lần 1) trên `origin/dev_3` `f778ffa9` sau PR #726. **Bộ cài lần 1 (nền `f31c8e7f`, 20:23–20:26
VN, nhánh `codex/release-10.1.0` / PR #727) đã bị thay, không phát hành**, giữ ở `dist/build-10.1.0-r1-f31c8e7f/` của repo chính. Mới so
với 10.0.0: mục "Lỗi không xác định" (#726), tách Z114 trong engine Zalo Desktop (#720, V581), mục menu "Kiểm tra nhập mã xác minh
Fanpage" (#721; V582 câu ở block chưa apply, phải đổi số vì 582 đã thuộc `aka_assistant_images`), ảnh đính kèm Hỏi đáp AI (#722), hạn chờ
đo bằng đồng hồ đơn điệu (#724). Lần 2: 69/72 bước kiểm đạt; `server-rest-smoke` hỏng vì script kiểm sau #724 (bản sửa #728 merge sau khi
cắt nhánh; chạy lại script của #728 19/19), `zalo-message-status-sync` và phát lại bản chép 18/11 như 10.0.0. Không DB/deploy service
trong bước build. [Receipt](../audits/akaagent-10.1.0-20261119/build-receipt.json).

[Build akaAgent Desktop 10.0.0](../audits/akaagent-10.0.0-20261118/README.md):
**Đã build lại lần 2 Windows x64, Mac ARM64, Mac Intel x64 lúc 23:22:11–23:25:27 VN, 18/11/2026, vì `dev_3` có code mới (#718). Đã
phát hành: feed cả ba nền tảng trả 10.0.0 (kiểm 08:40 VN và 20:01 VN 19/11). Không build App Server** (3/246 file trong gói
Server đổi sau lần 1, #718 không đổi hành vi đường Zalo Server; từ 9.9.0 chỉ #702 chạm đường này: App Server vẫn báo câu cũ khi proxy từ
chối lúc quét QR). Nguồn worktree `release-10.0.0`, nhánh `codex/release-10.0.0-r2` = `origin/dev_3` `fad8c14f` sau PR #718 (version đã
10.0.0 từ #717, không commit đổi version). **Bộ cài lần 1 (nền `514d306c`, 21:39–21:43 VN, merge `dev_3` qua #717) đã bị thay, không
phát hành**, giữ ở `dist/build-10.0.0-r1-514d306c/` của repo chính. Lên số chính 10: mọi chỗ so phiên bản (updater, ngưỡng hộp cập nhật,
V511 `desktopMinVersion`) so theo số, đã kiểm. Mới so với 9.9.0: quản trị viên group khi tìm group bằng search (#718, V577/V578), dòng 🔀
của engine (#696), dòng ⏸ khi chính sách lỗi tạm dừng (#698), câu lỗi QR khi proxy từ chối (#702), không nhận việc mới khi máy vừa ngủ
dậy (#707; `desktop.sleep_guard` lúc build chưa có dòng = Mac bật, Windows tắt), tiến trình và mã lỗi engine như bộ cũ (#709, V575), Up
tin (#711, V531). Lần 2: 60/62 bước kiểm đạt; smoke `zalo-message-status-sync` hỏng sẵn như 9.7.0–9.9.0; phát lại Facebook bằng bản chép
18/11 còn đúng 2 khác đã ghi ở #709. Không DB/deploy service trong bước build.
[Receipt](../audits/akaagent-10.0.0-20261118/build-receipt.json).

[Build akaAgent Desktop 9.9.0](../audits/akaagent-9.9.0-20261117/README.md):
**Đã build local Windows x64, Mac ARM64, Mac Intel x64 lúc 21:09:22–21:12:42 VN, 17/11/2026; đã lên máy khách (presence ghi máy khách đầu tiên chạy 9.9.0 lúc 22:28 VN 17/11, 66 nhân viên tới 09:46 VN 18/11; chưa kiểm feed).
Không build App Server** (36/241 file trong gói Server đổi từ 9.7.0, không file nào đổi hành vi đường Zalo Server). Nguồn worktree
`release-9.9.0`, nhánh `codex/release-9.9.0` `c6d41791` (nền `origin/dev_3` `0ca740cf` sau PR #693, commit chỉ đổi version; version và
biên nhận đã merge `dev_3` qua PR #694 ngày 17/11). Mới so
với 9.8.0: engine v2 cho chiến dịch Facebook (#690; chạy khi tổ chức nằm trong `engine.facebook`, lúc build chỉ tổ chức 1; V556–V560,
V563 đã apply), áp cho mọi khách: trần "Số comment tối đa" theo `facebook.max_comments` (20), AutoCheck chỉ nâng tài khoản checkpoint khi
Facebook xác nhận, presence v2; lặp lại sau khi chạy xong (#689/#691; `campaign.repeat_after_completion` lúc build `admin_akabiz`, V561 đã
apply). Smoke `zalo-message-status-sync` hỏng sẵn như 9.7.0; `aff-partner-desktop-smoke` lệch regex do #690 (app đúng), sửa sau build.
Không DB/deploy service trong bước build. [Receipt](../audits/akaagent-9.9.0-20261117/build-receipt.json).

[Build akaAgent Desktop 9.8.0](../audits/akaagent-9.8.0-20261116/README.md):
**Đã build local Windows x64, Mac ARM64, Mac Intel x64 lúc 23:32:52–23:36:10 VN, 16/11/2026. Feed Windows, Mac, Mac Intel trả 9.8.0 từ
08:23–08:24 VN 17/11 (bộ cài trên akabiz.net cùng số byte với bản build, kiểm 21:40 VN 17/11).
Không build App Server** (12/229 file trong gói Server đổi từ 9.7.0, không file nào đổi hành vi đường Zalo Server). Nguồn worktree
`release-9.8.0`, nhánh `codex/release-9.8.0` `7707bacc` (nền `origin/dev_3` `0ae0d6f2` sau PR #687, commit chỉ đổi version). Mới so
với 9.7.0: engine v2 Desktop xếp lỗi mạng khi tải tệp lên trước khi gửi là NET01 (#687), mục "Đối tác akaBiz" cho mọi tài khoản
(#685/#686; `affiliate.program` lúc build là `audience: all`), bộ lọc Hành động ở tab Kết quả chạy (#684), nơi chạy tài khoản Server theo
cờ engine v2 lúc đăng nhập (#679), "Đăng xuất Zalo" cho tài khoản Server trên Fly (#681). Smoke `zalo-message-status-sync` hỏng sẵn
như 9.7.0. Không DB/deploy service. [Receipt](../audits/akaagent-9.8.0-20261116/build-receipt.json).

[Build akaAgent Desktop và App Server 9.7.0](../audits/akaagent-9.7.0-20261114/README.md):
**Đã build local Windows x64, Mac ARM64, Mac Intel x64 lúc 01:07:02–01:11:11 VN và App Server Windows x64 nội bộ lúc
01:11:21–01:12:10 VN, 14/11/2026. Feed Windows, Mac, Mac Intel trả 9.7.0 từ 01:24–01:25 VN 14/11 (bộ cài trên akabiz.net cùng số byte với bản build); App Server chưa xác nhận đã cài lên VPS.** Nguồn worktree `release-9.7.0`,
nhánh `codex/release-9.7.0` `17d94bde` (nền `origin/dev_3` `ca2b779c` sau PR #673, commit chỉ đổi version). Mới so với 9.6.0: dừng
listener zca-js không để lại kết nối ma (#673, cả App Server), gia hạn phiên Desktop không phụ thuộc giờ máy (#658, #660), nhắc gia hạn
trong phần mềm (#668; `renewal.reminder` lúc build là `audience: all` nên phát hành là mọi khách thấy), lọc trùng thêm data vào Nhóm
data (#670), engine v2 Desktop #659/#666, đồng bộ trạng thái tin nhắn #672 (đang tắt). App Server build lại vì #673 và #672 chạy trên
đường Zalo Server (26/223 file trong gói Server đổi từ 9.6.0). Smoke `zalo-message-status-sync` hỏng sẵn từ nhánh #672. Không DB/deploy
service. [Receipt](../audits/akaagent-9.7.0-20261114/build-receipt.json).

[Build akaAgent Desktop và App Server 9.6.0](../audits/akaagent-9.6.0-20261113/README.md):
**Đã build local Windows x64, Mac ARM64, Mac Intel x64 lúc 00:43:39–00:47:07 VN và App Server Windows x64 nội bộ lúc
00:47:24–00:48:13 VN, 13/11/2026. Chưa upload/phát hành/feed; App Server chưa cài VPS.** Nguồn worktree `release-9.6.0`,
nhánh `codex/release-9.6.0` `3c59c5cd` (nền `origin/dev_3` `7c0a6a79` sau PR #653, commit chỉ đổi version). Desktop có engine v2 chạy
theo cờ tổ chức (V513) và thao tác tài khoản Server của tổ chức theo cờ qua ChatApi; App Server build lại vì note đếm ngược hạn mức,
gửi lặp lại cho chiến dịch chia sẻ và đọc proxy theo tổ chức (28/214 file trong gói Server đổi từ 9.5.1). Không DB/deploy service.
[Receipt](../audits/akaagent-9.6.0-20261113/build-receipt.json).

[V490 phiên app iOS chỉ dùng Chat](../CONTROL_SESSION_CHAT_SCOPE_V490.md):
**Đã apply akachat lúc 18:21:17 VN, 10/11/2026** (`20261110112117 / migration_v490_control_session_chat_scope`;
md5 sổ = md5 tệp `def9660b…`; không apply lại; migration đã merge `dev_3` qua PR #628). Chỉ thêm `aka_agent_authenticate_control_session_chat_v2(text)`
(EXECUTE chỉ `service_role`); hàm cũ giữ nguyên checksum/ACL. Thử rồi hủy trên production: 200 phiên thật giống
hệt hàm cũ ngoài `app_scope`; nhân viên chỉ dùng Chat có thật → phiên native `app_scope = 'chat'`, phiên web vẫn
bị từ chối. 0 lỗi 503/5xx quanh phút apply. Caller WebApp API (aligoinc/akaAgentWebApp#190) **đã deploy 10/11/2026 20:28 VN** (Fly v100), iOS
chưa phát hành nên chưa có lượt gọi thật. Sửa hàm cũ về sau thì phải sửa cả v2.
[Receipt](../../migrations/snapshots/control-session-chat-scope-v490/apply-receipt.json).

[Bản Desktop thử nội bộ 9.5.1 engine v2](../audits/akaagent-9.5.1-test-engine-v2-20261111/README.md):
**Đã build local Mac ARM64 lúc 21:07:59–21:09:05 VN, 11/11/2026, chỉ để thử nội bộ; không tải lên, không đổi feed.**
Nguồn worktree `campaign-engine-v2` (nền `54cfde31` + thay đổi engine v2 chưa commit). Bản này chạy bộ mới cho tài khoản QR/Web
và nghe tiến trình ChatApi cho tổ chức không Chat chạy trên Fly (V498). Không phải bản phát hành.
**Không mở lại bản này sau V501 (apply 12/11/2026 07:56 VN):** bộ chạy trong bản không biết các trạng thái claim mới và không gọi
`finish_campaign_v2`; muốn thử thì dựng bản mới từ worktree.

[Build akaAgent Zalo Server 9.5.1](../audits/akaagent-server-9.5.1-20261110/README.md):
**Đã build local App Server Windows x64 nội bộ lúc 13:28:54–13:29:42 VN, 10/11/2026;
người dùng đã cài lên VPS, bản mới gửi request từ 13:41:50 VN. Chưa upload.** Nguồn repo chính
`d1400ddb` (nhánh `claude/server-rest-request-reduction`, đã merge vào `dev_3` qua PR #624):
commit `8e35255e` giảm request REST của App Server (run control 15 giây khi nghỉ, `enable_due`
1 lần/30 giây, một câu đọc chiến dịch đến hạn cho cả tick, bỏ qua chiến dịch Zalo đang chặn hạn
mức tối đa 5 phút) cộng commit version. Hai typecheck, smoke, manifest đầu vào 1.231 file,
verifier private Server, version/PE, quét credential 162 file và native SQLite đạt. Chưa ký.
Đo sau cài (13:41–13:48 VN): 0 lỗi từ VPS, các chỗ nhắm giảm đúng, tổng request VPS mới giảm 14%
vì đang chạy bù, chưa đo lúc ổn định; khởi động lại làm p50 REST toàn hệ lên ~580 ms trong 5 phút.
Note đếm ngược mã Zalo 127 chỉ đổi ~5 phút/lần; đã sửa ở code, chưa build/cài.
Desktop không build lại; Desktop 9.5.0 không có thay đổi này. Không DB/deploy service.
[Receipt](../audits/akaagent-server-9.5.1-20261110/build-receipt.json).

[Build akaAgent Desktop 9.5.0](../audits/akaagent-9.5.0-20261110/README.md):
**Đã build local Windows x64, Mac ARM64 và Mac Intel x64 lúc 09:16–09:20 VN,
10/11/2026. Chưa upload/phát hành/feed.**
Nguồn repo chính `cf29bc19` (base `6769f91c`), chỉ đổi ba file version.
Hai typecheck, smoke snapshot 12/12, ba package, payload/version/kiến trúc, DMG mount và
native SQLite đạt; giữ 140 installer cũ và native host.
Mac ký ad-hoc, chưa notarize; Windows chưa ký/chưa chạy máy thật, Intel thử qua Rosetta.
**App Server không build lại** (không file nào trong gói Server đổi theo hướng chạy trên Server),
giữ bộ nội bộ 9.3.0 ngày 05/11. Không DB/deploy service.
[Receipt và giới hạn](../audits/akaagent-9.5.0-20261110/build-receipt.json).

[Build akaAgent Desktop 9.4.0](../audits/akaagent-9.4.0-20261106/README.md):
**Đã build local Windows x64, Mac ARM64 và Mac Intel x64 lúc 20:32–20:36 VN,
06/11/2026; hậu kiểm hoàn tất 20:37 VN. Chưa upload/phát hành/feed.**
Nguồn repo chính `247ec9aa` (base `57f8c0a1`), chỉ đổi ba file version.
Hai typecheck, 8 ca snapshot offline, ba package, payload/version/kiến trúc và native
SQLite đạt; giữ 111 installer cũ, native host và hai tài liệu local đang sửa.
Mac ký ad-hoc, chưa notarize; Windows chưa ký/chưa chạy máy thật, Intel thử qua Rosetta.
**App Server không build lại**, giữ bộ nội bộ 9.3.0 ngày 05/11. Không DB/deploy service.
[Receipt và giới hạn](../audits/akaagent-9.4.0-20261106/build-receipt.json).


[Build akaAgent 9.3.0](../audits/akaagent-9.3.0-20261105/README.md):
**Đã build local Windows x64, Mac ARM64, Mac Intel x64 và App Server Windows x64 nội bộ
lúc 00:00–00:05 VN ngày 05/11/2026; chưa upload/phát hành/feed.** Nguồn repo chính tại
`646ddd98` (base `c332ecf5`), chỉ đổi ba file version. Hai typecheck, bốn package,
payload/version/kiến trúc/checksum và native SQLite đạt; giữ 105 installer cũ và native host.
Mac ký ad-hoc, chưa notarize; Windows chưa ký/chưa chạy máy thật, Intel thử qua Rosetta.
Server giữ riêng, không đưa credential/bộ cài vào PR hoặc Desktop. Không DB/deploy service/mobile.
[Receipt và giới hạn](../audits/akaagent-9.3.0-20261105/build-receipt.json).


[Bộ lọc tag Zalo đã xóa](../audits/zalo-deleted-tag-filters-20261104/README.md):
**Chat runtime/worker đã deploy 22:50–22:51 VN, 04/11/2026; Desktop/legacy Server
chưa phát hành.** Desktop/legacy Server và Chat bỏ tag
đã xác nhận không còn trong danh sách Zalo khỏi điều kiện đang xét; bỏ cả điều
kiện khi hết tag. Lỗi mạng/API hoặc dữ liệu tag không đọc được vẫn giữ unknown/
tạm dừng. Không ghi lại nhóm hoặc tự chạy lại input đã tạm dừng; giữ các bộ lọc
khác và cache/phiên hiện có. Chỉ đổi image trên hai máy hiện có; API giữ nguyên,
không migration/tăng tài nguyên. Health/checksum đạt; quan sát 22:58 VN có
184 tài khoản ready / 53 lỗi đăng nhập, thiếu baseline để phân loại lỗi mới/cũ.
Hàng đợi sau khởi động đang giảm; xem receipt, không coi attach là ready.
Kết quả kiểm chứng và giới hạn xem audit.

[V459: không mở được composer khi đăng nhóm](../FACEBOOK_GROUP_COMPOSER_POLICY_V459.md):
**Đã apply 15:55:32 VN, 04/11/2026**, ledger `20261104085532`.
Block 27 trả mã riêng cho `fb_post_group`; policy mới 122 chuyển thành Bỏ qua,
không tăng/reset chuỗi lỗi hoặc tính hạn mức, giữ log nguyên nhân. Policy 94 cho
đăng cá nhân nguyên vẹn; XPath/workflow/app không sửa. 55 ca local, trial ROLLBACK
và hậu kiểm checksum đạt; hai typecheck/build local đạt. Khách cần thoát/mở lại
app để nạp catalog mới, không cần cài bản mới; tiến trình vẫn có chữ Lỗi theo
lựa chọn của người dùng. Không apply lại hoặc tự bật campaign đã tạm dừng.

[V457/V458: trung tâm thông báo và nhật ký nhóm data](../audits/notification-center-20261104/README.md):
**Đã apply 23:19–23:20 VN, 04/11/2026**, ledger `20261104161948` / `20261104162008`.
Web/API mới nhất `3281a40` (PR #149) đã deploy **23:50:10–23:50:33 VN** trên machine Fly cũ,
chỉ đổi image, giữ 2 CPU/2 GB và connection; thay bản `8da46d6` deploy lúc 23:22.
Secrets điều phối Fly/Vault đã cấu hình; bật `notifications.enabled=true` lúc 23:24:47 VN,
**chuyển `delivery_mode=live` lúc 23:39:22 VN** theo yêu cầu người dùng. Cùng transaction đã tắt
trigger email chiến dịch cũ và cron 21/22; tick 66 vẫn chạy. 43 hàm khớp trial, quyền và cài đặt
email cũ giữ nguyên. Canary 23:51 VN: API tạo `system.test` → cron/pg_net → render/fanout → worker →
email `akabizzm@gmail.com` đạt; 1 render/1 gửi/0 retry/0 lỗi, người dùng xác nhận đã nhận thư.
List/detail/me/web-entry/read/logout production đạt, số chưa đọc 1 → 0; cấu hình/phiên tạm đã dọn.
Typecheck 7 workspace, build và 264 test đạt; chưa thử UI production hoặc sự kiện campaign thật.
Không apply lại. Desktop/mobile/APNs để sau; không apply V460.
[Receipt deploy](../audits/notification-center-20261104/receipt.json),
[receipt chuyển live](../audits/notification-center-20261104/live-receipt.json),
[receipt deploy mới và end-to-end](../audits/notification-center-20261104/e2e-receipt.json).

[V456: cài đặt/outbox thông báo email theo chủ sở hữu](../EMAIL_NOTIFICATION_RLS_V456.md):
**Đã apply 12:21:05 VN, 04/11/2026** (`20261104052006`); RESTRICTIVE policy theo staff token
Desktop trên hai bảng email thông báo; không đổi ACL/hàm. Thử production ROLLBACK, hậu kiểm role
thật và 21 ca PG17 đạt; không apply lại. Worker email cũ lọc chi tiết theo staff, đã deploy version 7
lúc 12:25:35 VN (`verify_jwt=false` giữ nguyên); đoạn sửa chạy thật lần đầu ở lượt 16:15 VN.

[V454: tối ưu staff access và Zalo Server control](../audits/app-access-split/GUARD_PERFORMANCE_V454_20261103.md):
**Đã apply 16:28:58 VN, 03/11/2026** (`20261103092858`); dùng index sẵn có cho held lookup, loại kiểm quyền
trùng và bỏ account helper ở nhánh control đã dừng/legacy đã xác minh owner.
Giữ EXECUTE boundary, quyền/tenant/Chat owner V449 và claim/cleanup.
574 ca PG17; parity production trước/sau và metadata/rollback đạt.
Không thêm index/pool/polling, không deploy service/build bộ cài; không apply lại.
Staff/control giảm 61,4%/26,8% thời gian mỗi lượt; CPU toàn DB 72,91% → 77,96%
trong hai cửa sổ khác tải, chưa chứng minh giảm CPU chung. Số đo và ledger xem [receipt](../audits/app-access-split/guard-performance-v454-receipt.json).

Đây là chỉ mục dựa trên receipt/audit đã có, không phải lệnh triển khai.
Lần tổ chức tài liệu không query hoặc thay đổi production. Trước thay đổi DB phải
đọc live theo skill RPC; không suy ra quyền apply từ bảng này.

## Tách quyền akaChat/akaAgent — V447 đã kích hoạt

[V453 hook IP](../audits/app-access-split/IP_HOOK_ACCESS_REMOVAL_20261103.md):
**Đã apply 12:16:02 VN ngày 03/11/2026**, ledger `20261103051602`. Người dùng
yêu cầu bỏ kiểm quyền akaAgent chung trên từng request; giữ IP block, hook config,
ACL và 31 helper/auth functions. 64 ca trial + 64 ca hậu kiểm đạt; không deploy/build.
Không tự gắn lại lời gọi app-access trong hook. Phiên Desktop đăng nhập lại vẫn
kiểm quyền; không bảo đảm thu hồi tức thời trên mọi đường của phiên đang mở.
V453 là private migration, manifest giữ số phiên bản; không apply lại.

[V452 runtime identity](../audits/app-access-split/RUNTIME_IDENTITY_FIX_20261103.md):
**DB đã apply 11:54:14 VN ngày 03/11/2026**, ledger `20261103045414`. Sửa hai nhánh
DB dùng ID legacy trong audit V451; Chat API đăng ký local đã deploy **11:58:23 VN**
từ repo chính, source `83d2736`. Health/live-ready đạt, 9 runtime/228 account phục hồi;
worker/runtime image/config/instance giữ nguyên, không build bộ cài.
270 ca PG17 (40 mới), typecheck/build, production trial và hậu kiểm ROLLBACK đạt.
Không apply lại; trạng thái API/giới hạn full test xem audit. P2 lock-order riêng còn hoãn.

[V451 canonical Chat identity](../audits/app-access-split/CANONICAL_IDENTITY_FIX_20261103.md):
**Đã apply 11:15:06 VN ngày 03/11/2026**, ledger `20261103041506`; sửa false conflict khi bật Chat từ ID legacy đã đăng xuất.
230 ca PG17 (42 mới), hai typecheck akaAgent/build Chat API và trial production
ROLLBACK và hậu kiểm đạt; chỉ hai hàm đổi đúng checksum, flags/bindings/ACL và các hàm khác giữ nguyên.
Không deploy/build app hoặc tự bật account; giữ V449/V450. Không apply lại V451.
[Receipt apply](../audits/app-access-split/canonical-identity-apply-receipt-20261103.json).
[Audit lịch sử sau V451](../audits/app-access-split/IDENTITY_CHECK_AUDIT_20261103.md):
ba nhóm login-status trigger/local registration/duplicate legacy từng dùng ID cũ;
bốn repro local xác nhận, nay đã sửa bằng V452 nêu trên. Live 11:20:53: không có bound UID mismatch
hay duplicate candidate đang bật; ba Server unbound logged-out còn ID cũ, Chat=false.

[Cấp lại Chat Server khi chủ khóa/hết hạn — V450](../audits/app-access-split/SHARED_OWNER_GRANT_FIX_20261103.md):
**Đã apply 10:21:32 VN ngày 03/11/2026**, ledger `20261103032132`. Chỉ sửa validator
cấp quyền; giữ gói/quota/tenant/identity, actor auth, akaAgent và host QR local.
188 ca PG17 đạt (44 ca mới), hai typecheck akaAgent và build TypeScript API đạt.
Production trial ROLLBACK và hậu kiểm 6 Server/1 QR local đúng kỳ vọng, không đổi
cờ hoặc chia sẻ thật. Không deploy/build bộ cài/đổi CRM; không apply lại.
[Receipt](../audits/app-access-split/shared-owner-grant-receipt-20261103.json).

[Chia sẻ Chat khi chủ bị khóa/hết hạn — V449](../audits/app-access-split/SHARED_OWNER_FIX_20261103.md):
**Đã apply 09:52:08 VN ngày 03/11/2026**, ledger `20261103025208`. Chỉ helper
account Chat bỏ điều kiện active/thời hạn của chủ; staff login/ACL người nhận,
owner chưa xóa/đúng tenant và akaAgent giữ nguyên. Org 1 khôi phục eligibility
Chat của 7 account, tổng 35/35; chủ vẫn bị khóa và không chạy chiến dịch. 144 ca
PG17 (46 ca mới), 1.756 API tests, API build và hai typecheck akaAgent đạt.
Không deploy/build bộ cài/đổi CRM, pool hoặc polling; không apply lại.
[Receipt và giới hạn kiểm chứng](../audits/app-access-split/shared-owner-receipt-20261103.json).

[Tối ưu ba điểm hiệu năng 03/11](../audits/app-access-split/PERFORMANCE_FIX_20261103.md):
**V448 đã apply 06:40:52 VN**, ledger `20261102234145`: partial index cho campaign
held, không đổi RPC/ACL/RLS. **Chat API deploy 06:47:34 VN** từ repo chính
`644de45`; kiểm quyền một lần mỗi staff/account trong statement và lọc ứng viên
runtime trước helper. 1.756 test, native PG17 parity và 11 đối chiếu production
đạt; health/realtime và 226 runtime account giữ nguyên. Không build lại Desktop/
App Server, không deploy hai web/worker/runtime/CRM hoặc tăng tài nguyên. Không
apply lại index; [receipt DB](../audits/app-access-split/performance-v448-apply-receipt.json).

[Tách quyền akaChat/akaAgent V445–V447](../APP_ACCESS_SPLIT.md): source bốn repo,
build local, SQL rollback rehearsal và kiểm thử đã chuẩn bị ngày 03/11/2026.
Đã sửa bốn lượt review: capability Chat độc lập, guard Data Scan, lifecycle reader, RLS Desktop cũ, capture cuối rollout và lỗi ACL của policy đọc staff, receipt QR khóa nguồn/quyền tại commit và reservation danh tính khi bật Chat. Audit hiện có 98 ca SQL, 13 RPC sửa và 42 target functions; 11 runtime dependencies giữ nguyên body/ACL. Policy dùng view staff đã scope; V445/V447 chặn drift metadata view, không mở SELECT `org_staff`.
**Đã apply V445, V446 và hai private auth patches lúc 04:59:58–05:00:28 Việt Nam ngày 03/11/2026** trên `cgjbsmqtfhqvttudyjzq`. Trial production kết thúc ROLLBACK, đối chiếu metadata trước/sau và kiểm tra schema/ACL đạt. Ledger và bằng chứng ở [receipt apply](../audits/app-access-split/apply-receipt.json); không apply lại các bước này.
**V447 đã apply lúc 06:07:41 Việt Nam ngày 03/11/2026**, ledger `20261102230741`; `private.app_access_policy_enabled()` trả true. Bốn tổ chức có product 5 dùng quyền riêng, 1.782 tổ chức còn lại giữ legacy. Trial ROLLBACK, hậu kiểm 55 signatures/ACL/config, quota/scope/cleanup và 14 HTTP probes đạt; [audit activation](../audits/app-access-split/ACTIVATION_20261103.md), [receipt](../audits/app-access-split/activation-receipt.json). Không apply lại; sau activation chỉ roll forward, không mở lại quyền bằng rollback cũ.
Chat API/worker/Server runtime, Chat Web và WebApp/API đã [deploy từ repo chính lúc 05:33–05:36](../audits/app-access-split/DEPLOYMENT_20261103.md). Người dùng đã xác nhận cài Server 9.2.0; Desktop 9.2.0 ba nền tảng đã build local, chưa được agent upload/phát hành. Yêu cầu trực tiếp apply V447 sau build thay bước chờ phát hành trong quyết định trước PR; người dùng chấp nhận app cũ không hỗ trợ org có product 5 và không cần chờ mọi máy cập nhật. CRM không đổi source/deployment. Hai lỗi P2 về duplicate legacy identity và thứ tự khóa binding/account vẫn được tạm hoãn. [Kiểm chứng trước PR](../audits/app-access-split/pr-verification.json).
**V763 đã apply 09:40:45 VN 12/12/2026** (sổ `20261212024045`, không apply lại): tổ chức mua akaChat trước, lần đầu có gói akaAgent thì tự bật akaAgent cho quản trị viên; [hợp đồng](../APP_ACCESS_SPLIT.md), [biên nhận](../../migrations/snapshots/app-access-first-agent-v763/apply-receipt.json).

## Bảo mật và tương thích hiện hành

[Facebook random AI V444](../FACEBOOK_RANDOM_AI_V442.md) **đã apply lúc 22:27:21 Việt Nam ngày 02/11/2026**, ledger `20261102152721 / migration_v444_facebook_random_ai`; đổi số candidate từ V442 vì ledger đã có migration khác dùng V442/V443. Trial `ROLLBACK`, hậu kiểm 11 hàm/metadata/quyền và smoke AI/luồng chạy thường đạt. App dev đã mở để người dùng test; **chưa đóng gói/phát hành, chưa kiểm canary AI/Facebook thật của tính năng**. [Audit](../audits/facebook-random-ai-v442/README.md), [receipt apply](../audits/facebook-random-ai-v442/apply-receipt.json). Không apply lại.

| Phần | Trạng thái đã xác nhận | Nguồn để thao tác/review |
| --- | --- | --- |
| Production | `akachat`, ref `cgjbsmqtfhqvttudyjzq`; project legacy bị cấm theo AGENTS.md | `supabase/.temp/project-ref`, [quy tắc gốc](../../AGENTS.md) |
| Anon/RLS, V435 | Đã cutover `20261027165325`: thu hồi anon/authenticated trong phạm vi akaAgent, bật RLS còn thiếu; giữ bootstrap và đúng một dòng updater cho app cũ | [V435](../DESKTOP_PERMISSION_CUTOVER_V435.md) |
| Token Desktop | Token theo Auth/staff; quyền đã thu hẹp. Không đọc trực tiếp staff, không ghi tổ chức, không đọc Vault/AI key. Giữ quyền embedded join cần thiết | [token/RLS](../DESKTOP_SESSION_RLS.md), [quyền](../DESKTOP_TOKEN_PERMISSIONS.md) |
| Staff privacy | `20261027180248` đã apply: staff chỉ đọc/khóa hồ sơ runtime của mình; chặn RPC quản trị từ Desktop | [staff self access](../DESKTOP_STAFF_SELF_ACCESS.md) |
| Danh sách chia sẻ | `20261027181132` đã apply: giữ ID+tên staff hoạt động/cùng org để chọn người nhận; không trả profile/credentials người khác | [directory](../DESKTOP_STAFF_SELF_ACCESS.md) |
| Account/campaign ownership | `20261027185059` đã apply: scope theo staff token, 19 restrictive policy, guard RPC/trigger; giữ backend và chia sẻ nhóm | [ownership](../DESKTOP_ACCOUNT_CAMPAIGN_OWNERSHIP.md) |
| Thư viện dữ liệu/settings/element/org — V436 | `20261028093922` đã apply: dữ liệu riêng theo staff, giữ chia sẻ qua nhóm/RPC; settings chỉ admin, element chỉ admin hoặc own nonbuiltin; org/gói thu hẹp. 23 restrictive policy, 11 guard, không đổi app/timeout/anon. Secret upload/proxy còn giữ do client hiện tại cần | [phạm vi và kiểm chứng](../DESKTOP_DATA_PRIVACY_V436.md), [receipt](../../migrations/snapshots/desktop-data-privacy-v436/apply-receipt.json) |
| Thu hồi chia sẻ | `20261028064138` đã apply 13:41:38 VN: sửa khóa nội bộ để chủ nhóm dừng source của người mất quyền, giữ direct cross-staff denial | [audit](../GROUP_SHARING_REVOKE_OWNERSHIP.md), [receipt](../../migrations/snapshots/group-sharing-revoke-ownership/apply-receipt.json) |
| Tên/Tên gốc Zalo trong Quét data — V441 | `20261102064947` đã apply lúc 13:49:47 VN, 02/11/2026: chỉ thêm projection JSON và filter `zaloOriginalName` ở hai reader, không đổi tên/field cũ, ACL, timeout, connection hoặc business rows. Trial ROLLBACK, guarded rollback và 10 ca hậu kiểm service_role/Desktop đạt. Source app build local, chưa đóng gói/phát hành; không apply lại | [hợp đồng và audit](../ZALO_SCAN_NAMES_V441.md), [receipt](../../migrations/snapshots/zalo-scan-names/apply-receipt.json) |
| DeepSeek setting | `20261027182912` đã apply: Desktop không đọc/ghi/đổi tên dòng `ai.deepseek.api_key`; backend và settings khác giữ nguyên | [DeepSeek block](../DESKTOP_DEEPSEEK_SETTING_BLOCK.md) |
| Block/workflow definitions | `20261027191229` đã apply: Desktop kể cả admin mất quyền ghi `auto_blocks`/`auto_workflows`, giữ SELECT/backend; không suy rộng sang element/XPath/legacy | [receipt](../../migrations/snapshots/desktop-block-workflow-readonly/apply-receipt.json) |
| XPath Chia sẻ bài viết/Reel — 257, block 36/2835 | Hotfix DB đã áp dụng 03/11/2026 lúc 17:20:26 VN: element 257 giữ nguyên XPath đầy đủ với nhánh Reel ngoài dialog; hai block dùng trực tiếp. Source đồng bộ 04/11, V455 bỏ qua row đã đúng và chặn drift; chưa apply/đăng ký ledger V455 trong lượt PR. Trial production ROLLBACK giữ nguyên cả ba row/timestamp; kiểm chứng PostgreSQL, DOM/React, hồi quy native, hai typecheck và build local đạt. App cần khởi động lại để nạp cache | [Hợp đồng, checksum và kiểm chứng](../FACEBOOK_NATIVE_GROUP_SHARE.md#share-xpath-20261103) |
| XPath mở bình luận Facebook | Element 13 `fb_comment_box_at_n`: 01/11 thêm `contains(@aria-label,'Comment')`; 02/11/2026 lúc 09:27:03 VN bổ sung `contains(@aria-label,'Bình luận về')` sau khi người dùng kiểm tra trình duyệt. Chỉ đổi xpath/updated_at; trial ROLLBACK và đọc lại DB đạt, checksum các element khác/block/workflow giữ nguyên. Chưa xác minh campaign sau bản sửa 02/11. Process đang mở cần thoát hẳn app rồi mở lại để nạp cache; không reload PostgREST/build/deploy | [audit](../CUSTOMER_REPORTS_ZALO_ALBUM_FB_GROUP_20261101.md#b-comment-sau-đăng-nhóm-gãy-toàn-fleet-từ-3010), [receipt 01/11](../audits/facebook-comment-box-xpath-20261101/receipt.json), [receipt 02/11](../audits/facebook-comment-box-xpath-20261101/vietnamese-label-20261102/receipt.json) |
| Nút bình luận newsfeed và quét data | Element 1692/1489: 01/11 thêm `contains(@aria-label,'Comment')`; 02/11/2026 lúc 09:29:38 VN bổ sung `contains(@aria-label,'Bình luận về')` theo yêu cầu rà các nút cùng chức năng. Giữ parent/root/role và điều kiện cũ. 1517/1693/1694 đã bao phủ nhãn mới; 14 không thấy consumer nên giữ nguyên. Trial ROLLBACK/hậu kiểm DB đạt, checksum các element khác/block/workflow không đổi; chưa test Facebook thật. App đang mở cần khởi động lại để nạp cache; không reload PostgREST/build/deploy | [audit](../CUSTOMER_REPORTS_ZALO_ALBUM_FB_GROUP_20261101.md#b-comment-sau-đăng-nhóm-gãy-toàn-fleet-từ-3010), [receipt 01/11](../audits/facebook-comment-buttons-xpath-20261101/receipt.json), [receipt 02/11](../audits/facebook-comment-buttons-xpath-20261101/vietnamese-label-20261102/receipt.json) |
| Nút Like newsfeed và dialog bài viết | 01/11/2026 lúc 13:49:07 VN đã thêm `contains(@aria-label,'Bày tỏ cảm xúc Thích')` vào element 1691/1132 theo yêu cầu người dùng. Giữ điều kiện cũ, parent/root, block/workflow và element Chia sẻ 257. Trial ROLLBACK/hậu kiểm DB đạt; chưa chạy Like thật. App đang mở cần thoát hẳn rồi mở lại để nạp cache; không reload PostgREST/build/deploy | [audit](../CUSTOMER_REPORTS_ZALO_ALBUM_FB_GROUP_20261101.md#b-comment-sau-đăng-nhóm-gãy-toàn-fleet-từ-3010), [receipt](../audits/facebook-like-buttons-xpath-20261101/receipt.json) |
| Form thêm bằng Agent — V442 | `20261102093125` đã apply lúc 16:31:25 VN, 02/11/2026: thêm hai config Agent, 10 config cũ giữ nguyên checksum; transaction trial/guarded rollback và hậu kiểm quyền Desktop đạt, không đổi RPC/ACL/connection/reload. Source, smoke Electron, hai typecheck/build local đạt; form cũ giữ nguyên, sửa/clone vẫn route cũ. Đã sửa snapshot form trống, chat theo theme và width 90%/sidebar 260px; smoke/2 typecheck/build đạt. App đang mở để test; canary form trống qua AI live hỏi chọn tài khoản đạt, chưa canary đầy đủ/chưa phát hành. Không apply lại | [hợp đồng](../CAMPAIGN_AGENT_FORM.md), [audit](../audits/campaign-agent-v442/README.md), [receipt apply](../../migrations/snapshots/campaign-agent-v442/apply-receipt.json), [receipt metadata nhóm](../audits/campaign-agent-v442/group-metadata-verification.json), [receipt form trống/UI](../audits/campaign-agent-v442/ui-empty-form-verification.json) |
| Form Agent — import local 03/11/2026 | Source dùng parser Excel/TXT và OCR local; AI chỉ điều phối metadata, Upload xác nhận mới chèn. Đã sửa tách nhầm SĐT/email khi dán trong nội dung, nhận diện CSV giữ cột/local kể cả qua dòng trống và OCR kẹt khi khởi tạo lỗi. Đã sửa tên khách giống từ lệnh bị cắt khỏi bảng và câu yêu cầu sau CSV bị nhập nhầm vào data. Bảng Excel dán bằng tab giữ nguyên ô nhiều dòng, đủ hàng/cột qua Upload và lưu/mở nháp; không đưa phần ghi chú sang AI. Đính kèm dữ liệu dán thất bại giữ nguyên nguồn và khóa lưu/gửi đến khi thử lại thành công hoặc bỏ; câu đặt tên/tiêu đề email không bị nhầm thành header CSV. Mô tả dán quá 4.000 ký tự được giữ trong ô rút gọn riêng, khóa lưu/gửi đến khi xử lý; mở lại nháp giữ chat/file. Paste/import/nháp/hủy/thử lại có kiểm chứng. Smoke Electron/IPC/OCR ASAR, hai typecheck/build đạt; app dev đã mở để test ở lượt triển khai. Không apply DB/provider canary/phát hành trong lượt sửa; chưa xác minh bộ cài Windows | [hợp đồng](../CAMPAIGN_AGENT_FORM.md), [receipt local](../audits/campaign-agent-v442/local-import-verification.json), [receipt sửa nhận diện/OCR](../audits/campaign-agent-v442/review-data-ocr-fixes-verification.json), [receipt paste/CSV](../audits/campaign-agent-v442/paste-csv-verification.json), [receipt dòng trống/nháp](../audits/campaign-agent-v442/paste-guard-verification.json), [receipt ranh giới CSV](../audits/campaign-agent-v442/csv-boundary-verification.json), [receipt dữ liệu chờ/header](../audits/campaign-agent-v442/pending-header-verification.json), [receipt TSV nhiều dòng](../audits/campaign-agent-v442/tsv-multiline-verification.json), [kiểm chứng toàn bộ trước PR](../audits/campaign-agent-v442/pr-verification.json) |
| Form Agent — ô nhập chung 03/11/2026 | Source sau PR #576: ô chat gọn, dùng chung để dán data, chọn/kéo thả Excel/CSV/TXT/ảnh; nguồn dài chưa nhận diện có lựa chọn đính kèm nguyên clipboard local. Giữ yêu cầu ngoài vùng chọn, nháp và nguồn chờ khi lỗi/hủy; không đưa danh sách vào AI. Smoke Electron, hai typecheck và production build local đạt. PR #577 đã merge và sync repo chính tại `3ccf39da`; chưa phát hành Desktop; không đổi/apply DB | [hợp đồng](../CAMPAIGN_AGENT_FORM.md), [audit composer](../audits/campaign-agent-composer/README.md), [receipt sửa data dài](../audits/campaign-agent-composer/large-paste-fix-verification.json) |
| Form Agent — giảm lag nhập liệu 03/11/2026 | Source local trên `codex/campaign-agent-typing-performance`: chat không render toàn form theo từng phím; giữ metadata đồng bộ, không clone/serialize data không đổi và cache hàng theo trang. Đã đo 5.000 dòng; hai typecheck, build và smoke toàn form/nháp/Hoàn tác đạt. PR #578 đã merge/sync tại `9080a12d`; chưa phát hành; không đổi/apply DB | [hợp đồng](../CAMPAIGN_AGENT_FORM.md), [audit tốc độ gõ](../audits/campaign-agent-typing/README.md) |
| Ô nội dung cả hai form — 03/11/2026 | Source trên `codex/campaign-content-typing`: vùng Nội dung subscribe riêng, snapshot nháp/revision cập nhật đồng bộ, giữ StrictMode. Chưa merge/sync/phát hành; không đổi DB | [hợp đồng](../CAMPAIGN_CONTENT_TYPING.md), [audit](../audits/campaign-content-typing/README.md) |
| AI Desktop | V434/API proxy đã deploy và canary Desktop thật đã đạt; provider key không đưa về Desktop | [AI proxy](../DESKTOP_AI_PROXY.md) |
| Chat API/worker, ChatWeb, WebApp, akaMap | HTTP compatibility `20261027181400` đã apply; các backend và Edge akaMap đã deploy. Không mở lại anon hoặc tăng pool/replica | [cross-repo audit](../CROSS_REPO_RLS_DEPLOY_20261028.md) |
| Đồng bộ lịch sử Zalo Server — V437–V438 | V437 `20261029180830`, V438 `20261030043145` đã apply. API/system-worker/Web đã deploy 11:33–11:36 VN, 30/10/2026 từ repo chính sau merge PR107/API và PR68/Web: receipt Start chính xác, tránh khóa chéo và sửa UI Dừng/chuyển lượt. Runtime giữ image/config/instance, không deploy/restart; control socket reconnect sau API restart. Health đạt; worker project 540/540 trong cửa sổ kiểm tra. Giữ UI org 1/batch 20; không đổi tài nguyên/pool/replica. Pilot trước nhập 2.436 tin, 464 trùng rồi cancelled; pilot bản mới chờ user test | [phạm vi, nguồn canonical và audit liên repo](../ZALO_MESSAGE_SYNC_V437_20261030.md) |
| UI đồng bộ theo tổ chức — V440 | `20261030085919` đã apply 15:59:19 VN, 30/10/2026; chỉ org 1 bật `zalo_message_sync_enabled`. API/Web deploy 16:00–16:01 VN, mốc 7/30/90/360/720/Tuỳ chọn (UI tối đa 720). PR111/API và PR73/Web đã merge/sync, worktree đã dọn. Bản sửa giữ khoảng ngày deploy riêng Web từ repo chính `7772ed6` lúc 16:48 VN; 158 file source API live khớp `a16cfc4`. Health/hash JS đạt; API/worker/runtime giữ nguyên instance. Không apply lại DB, đổi backend date limit, quyền hoặc pool/tài nguyên | [audit liên repo và nguồn canonical](../ZALO_MESSAGE_SYNC_UI_V440_20261030.md) |
| Context từ lịch sử Zalo — V439 | `20261030081324` đã apply lúc 15:13:24 VN, 30/10/2026: trigger bỏ qua `sync_source='old'` trước khi gọi Context. Giữ realtime/API, job hiện có và function/ACL; không thêm job bù sau đồng bộ. Không deploy/restart service hoặc tăng connection | [hợp đồng, rollback và hậu kiểm](../CONTEXT_ZALO_HISTORY_TRIGGER_V439_20261030.md) |
| Nhập trích dẫn lịch sử theo lô | System-worker đã deploy từ repo chính Chat API `dev`/`09fe12a` lúc 15:26 VN, 30/10/2026 sau PR110. Chỉ đổi image sole worker; API/runtime giữ config và instance, ChatWeb không deploy. V437–V439 hậu kiểm đạt, không apply lại; 1.731 test và 13 ca PostgreSQL đạt. Pilot tốc độ đồng bộ mới chờ user test | [phạm vi liên repo](../ZALO_MESSAGE_SYNC_V437_20261030.md) |
| Cooldown tra người nhận — 28/10/2026 | `20261028045419 / cooldown_recipient_indexes` và `20261028051045 / cooldown_recipient_query` đã apply akachat lúc 12:10:45 VN: Zalo UID/SĐT và SMS tra input bằng hai index hash chuẩn hóa rồi đọc detail theo input. Giữ Facebook/Email V431, lịch sử xóa mềm, guard Desktop, ACL/timeout và 1.254 hàm khác. Không cần update/restart app, không apply lại; đổi `normalize_phone` phải rebuild index SĐT. 66 ca PG17, benchmark 300k và hai lượt smoke rollback production đạt tại thời điểm apply; checksum/snapshot/rollback ở audit feature và kho ngoài Git | [phạm vi, checksum và số đo](../COOLDOWN_HISTORY_V431.md#tra-người-nhận-trước-lịch-sử-ngày-28-tháng-10) |
| Device identity v3 | `20261027085744` đã apply; credential/CAS/receipt, giữ recovery proof/journal. Ghi chú “chưa bật C” là trước V435 | [device v3](../DEVICE_IDENTITY_V3.md), [V435](../DESKTOP_PERMISSION_CUTOVER_V435.md) |
| Source chặn IP | Source Edge/migration IP/hồ sơ/full capture riêng đã chuyển ngoài Git; production giữ quy tắc đang triển khai | [README source riêng](../../supabase/functions/aka-agent-desktop-session/README.md) |
| Màn Gia hạn / link cổng CRM — 04/11/2026 | DML đã áp 15:42 VN (người dùng duyệt): `auto_system_settings` id 43 `akabiz.links.upgrade_payment` `https://akabiz.net/` → `https://crm.akabiz.net/gia-han`, mọi bản Desktop nhận ngay. V460 (2 link Lấy lại tài khoản/Đăng ký dùng thử) **chưa apply**: live giữ md5 `997f54ddf67f808a1b3ac47596981036`, thử tự huỷ cho đích `8ac766131b581f03fcf21faf31809356`. Edge `renewal_link` hoãn theo quyết định 04/11 (khách gõ lại mật khẩu trên cổng); Desktop nhánh `dev_auto_nang_cap` chưa build/phát hành | [hợp đồng và bản vá Edge](../RENEWAL_PORTAL_DESKTOP.md) |

Không apply lại các mốc trên. Không chạy B/C cũ hoặc rollback mở quyền nếu chưa có
chỉ thị riêng. File canonical có thể mang timestamp khác ledger; đối chiếu
receipt/signature/checksum, không dùng filename để kết luận “chưa chạy”.

## Build và phát hành

- 10/11/2026: source Excel tab **Data tìm được** (Facebook - Tìm kiếm data bằng search) ra 14 cột: 6 cột mẫu cũ + số bài Facebook hiển thị, bài chưa đọc, trạng thái tham gia, tham gia từ, bạn bè trong nhóm, từ khóa, tài khoản, thời gian tìm; bảng trong tab thêm cột nhóm (thành viên, bài/ngày, riêng tư, tham gia, bài chưa đọc, tham gia từ, bạn bè), Link Facebook/Nguồn cho SĐT/UID và Tài khoản; khi mở tab app đọc chữ gốc thẻ nhóm trong log chạy (chỉ đọc, nút Xuất dùng lại) nên tài khoản giao diện tiếng Anh có số bài và tên sạch. Smoke bộ đọc (385 thẻ thật), service, logic, Electron/XLSX, hai typecheck và build đạt; đã merge `dev_3` (#630), **chưa đóng gói/phát hành**, không đổi DB/block (sửa block là việc riêng). [Hợp đồng](../FACEBOOK_SEARCH_GROUP_EXPORT_PLAN.md).

- 03/11/2026: source trên `codex/windows-hardware-timeout` tăng giới hạn đọc hardware Windows v2/v3 từ 10 lên 30 giây, thêm thông báo timeout và diagnostic console đã lọc dữ liệu. Giữ công thức, selection, cache phiên, single-flight và cơ chế reset. 70 ca smoke, hai typecheck và build production local đạt; chưa kiểm chứng Windows khách thật, chưa đóng gói/phát hành, không đổi DB. [Hợp đồng](../DEVICE_IDENTITY_V3.md#windows-đọc-phần-cứng-chậm--source-03112026), [receipt kiểm chứng](../audits/windows-hardware-timeout/verification.json).

- 03/11/2026: **akaAgent Desktop 9.2.0 Windows x64, Mac ARM64 và Mac Intel x64 đã build local từ repo chính** (`dev_3`/`d493dd9e`). Hai typecheck, ba build, version/kiến trúc/native/payload/credential checks đạt; Mac SQLite chạy qua packaged Electron (Intel qua Rosetta), host native giữ checksum. Windows chưa ký Authenticode/chưa chạy trên Windows thật; Mac ký ad-hoc, chưa notarize. Chưa upload/phát hành; V447 không đổi. [Audit và checksum](../audits/akaagent-9.2.0-20261103/README.md).
- 03/11/2026: **akaAgent Zalo Server 9.2.0 Windows x64 nội bộ đã build local từ repo chính** (`dev_3`/`5df2678f`). Hai typecheck, Server build, installer payload/native/version/credential checks đạt; host native khôi phục và SQLite smoke đạt. Chưa ký Authenticode, chưa được agent kiểm tra trên Windows thật, chưa upload/phát hành. Người dùng đã xác nhận cài Server mới; Desktop 9.2.0 đã build ở mốc trên, chưa phát hành; V447 không đổi. [Audit và checksum](../audits/akaagent-server-9.2.0-20261103/README.md).

- 02/11/2026: Excel Nhóm data/Kết quả chạy có cột metadata Facebook động, action gate và bỏ Loại nhóm AI ở Data tìm được. **V443 đã apply** lúc 17:11:04 Việt Nam (`20261102101104`), đổi số vì V442 đã được task khác dùng. Checksum/quyền/timeout, smoke SQL service_role/Desktop và guarded rollback đạt; HTTP đã nhận RPC mới, chặn anon đúng quyền. Smoke app, hai typecheck và build local đạt; **chưa đóng gói/phát hành app**. Không apply lại khi merge; [hợp đồng](../FACEBOOK_GROUP_EXPORT_METADATA.md), [receipt](../../migrations/snapshots/facebook-group-export/apply-receipt.json). Mốc 7 cột bên dưới là lịch sử trước yêu cầu bỏ AI.
- 02/11/2026: source xuất Excel nhóm Facebook tìm theo từ khóa có đủ 7 cột; sau review đã giữ số liệu khi bổ sung tên dòng trùng và để trống số bài 0 chưa xác minh. Smoke Electron/XLSX, hai typecheck và build production local đạt trên nhánh `codex/facebook-group-excel`; **chưa đóng gói/phát hành app**. Giữ luồng quét nhóm đã tham gia, không sửa DB. Xem [hợp đồng và kiểm chứng](../FACEBOOK_SEARCH_GROUP_EXCEL.md).

- 02/11/2026: source cột **Tên/Tên gốc Zalo** đã qua hai typecheck, 75 ca smoke và build production local trên worktree riêng trước PR. Nhãn **Tên** được giữ theo yêu cầu sau review để tương thích nhập lại Excel; backend V441 đã apply, **chưa đóng gói/phát hành app**. Không apply thêm DB trong lượt tạo PR. Xem [audit V441](../ZALO_SCAN_NAMES_V441.md).

- akaAgent 9.1.0 đã build local cho Windows, Mac ARM64/Intel và Server Windows; feed ba nền tảng được xác nhận 9.1.0 trong audit cutover. [Build receipt](../audits/akaagent-9.1.0-20261027/build-receipt.json), [cutover](../DESKTOP_PERMISSION_CUTOVER_V435.md).
- Bộ cài Server nội bộ có credential giữ riêng trên máy quản lý, không publish/đưa vào Git. Build local không chứng minh đã cài trên mọi máy khách.
- akaMap 3.0.7 Mac ARM64/Windows build local được ghi trong audit cross-repo; kiểm tra audit/release mới hơn trước khi kết luận trạng thái upload.
- Các bản build/candidate/deploy cũ và rủi ro người dùng chấp nhận nằm trong [lịch sử và mục lục](REFERENCE_INDEX.md). Không đổi quyết định đã chấp nhận chỉ để làm sạch lịch sử.

## Giải quyết ghi chú cũ mâu thuẫn

| Ghi chú trong lịch sử/reference | Cách hiểu hiện nay |
| --- | --- |
| “Anon chưa thu hồi”, “B/C chưa chạy”, “org_staff RLS=false” | Mốc trước V435; dùng audit cutover và kiểm tra live. Không mở lại quyền legacy. |
| “Admin desktop sửa workflow/block”, built-in “qua admin UI/IPC” | Luồng trước thu hồi ghi; không cấp lại quyền Desktop vì UI còn hiển thị. Backend có phạm vi riêng. |
| “Không có test commands” | Không có test/lint chung; `package.json` và `scripts/` có smoke chuyên biệt. Dùng đúng lệnh trong audit phần sửa. |
| “Chưa apply/deploy/phát hành” của feature khác | Chỉ đúng tại mốc ghi nhận; tìm audit mới hơn/receipt/live trước hành động. |

Mỗi cập nhật tiếp theo chỉ sửa dòng liên quan và dẫn tới audit mới.
Không biến file này thành bản sao lịch sử toàn hệ thống.
