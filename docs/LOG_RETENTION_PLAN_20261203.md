# Giữ dữ liệu cho các bảng log — phương án đã chốt (03/12/2026)

> **Trạng thái:** anh đã chọn số ngày và các lựa chọn ngày 03/12/2026 (mục 3). **V714 p2 đã apply akachat lúc 19:04:17 VN 03/12/2026**
> (sổ `20261203120417`, không apply lại; [biên nhận](../migrations/snapshots/log-retention-v714/apply-receipt.json)): thủ tục và job đã có,
> **công tắc tắt, chưa xoá dòng nào**. **V714 p1 (chỉ mục `run_step_id`) đã dựng xong 19:55–20:00 VN 03/12/2026** bằng một job pg_cron
> một lần, không cần mật khẩu DB (sổ `20261203125507`, không apply lại; [biên nhận](../migrations/snapshots/log-retention-v714/apply-receipt-p1.json)).
> **Dry-run trên production xong 20:12–20:29 VN 03/12/2026** (chỉ đếm, không xoá; [biên nhận](../migrations/snapshots/log-retention-v714/dryrun-receipt.json)):
> sẽ xoá 25,53 triệu dòng `auto_run_steps`, 0,60 triệu dòng `auto_runs`, 0 dòng `auto_campaign_logs`. PR #899 đã merge `dev_3` lúc 20:17 VN.
> **Công tắc `log_retention.enabled` BẬT từ 20:40:17 VN 03/12/2026 với trần nhỏ cho đêm đầu** (anh: "Bật trần nhỏ"; 50.000 dòng
> `auto_run_steps` và 10.000 dòng `auto_runs` mỗi lượt; [biên nhận](../migrations/snapshots/log-retention-v714/enable-receipt.json)).
> **Đêm đầu 04/12 (02:00–04:55 VN) ổn** ([biên nhận](../migrations/snapshots/log-retention-v714/night1-receipt.json)): 36/36 lượt thành công,
> mỗi lượt 2–6 giây, xoá 1.891.730 bước và 67.534 lượt; API và lỗi Postgres như đêm trước (mục 10).
> **Trần trả về mặc định lúc 09:57:31 VN 04/12/2026** (anh: "Trả về mặc định"; 300.000 bước và 50.000 lượt mỗi lượt;
> [biên nhận](../migrations/snapshots/log-retention-v714/caps-default-receipt.json)): ước xong đợt đầu sau 3 đêm (05–07/12).
> Tắt: `UPDATE public.auto_system_settings SET value = 'false' WHERE key = 'log_retention.enabled';`.
> Mỗi bước tiếp theo em hỏi riêng và chờ anh nói "làm" (mục 8, 10).
> Số đo là câu chỉ đọc trên akachat (`cgjbsmqtfhqvttudyjzq`) ngày 03/12/2026, 16:55–18:10 VN. Code đọc trên nhánh đã commit:
> akaAgent `origin/dev_3` @ `57a31f46`, akaAgentWebApp `origin/dev_1` @ `dde79a56`, akaAgentChatApi `origin/dev` @ `e66a9d2`,
> SqlServerDashboard (CRM) `origin/dev` @ `3723b103`, akaBizApi `origin/dev` @ `6071419`.
> Đã thử trên Postgres 17 cục bộ bằng `scripts/log-retention-bench/` (mục 6). "GB" là đơn vị của `pg_size_pretty` (1 GB = 1024³ byte).

## Tóm tắt

- **Hiện trạng:** 7 bảng log chiếm **157,0 / 472,0 GB (33,3%)** của DB, sau V712 (PR #898 bỏ 3 chỉ mục thừa lúc 17:54 VN 03/12).
  Chúng tăng ~0,88 GB/ngày và chưa có job nào dọn.
- **Anh chốt chỉ dọn 3 bảng:**
  - `auto_run_steps` giữ 60 ngày;
  - `auto_runs` giữ 90 ngày;
  - `auto_campaign_logs` giữ 90 ngày.
- **Không xoá 4 bảng:**
  - `auto_campaign_run_events`: CRM dùng làm tín hiệu dùng app; thẻ nhóm tìm được chỉ lưu ở đây;
  - `ai_log`: lịch sử dùng AI, CRM đọc lại;
  - `auto_zalo_api_error_logs`, `cron.job_run_details`: bảng nhỏ.
- **Đợt đầu:** xoá ~25 triệu dòng, ~22 GB, gần hết ở `auto_run_steps`. Chỉ chạy 02:00–05:00 VN, mất khoảng 3 đêm.
  `auto_campaign_logs` phải tới 14/01/2027 mới có dòng quá 90 ngày.
- **Sau đợt đầu:**
  - `auto_run_steps` và `auto_runs` ngừng phình, bớt ~0,38 GB/ngày;
  - `auto_campaign_logs` ngừng phình từ giữa tháng 1, bớt thêm ~0,23 GB/ngày;
  - phần lớn mức tăng chung của DB (~4,8 GB/ngày) nằm ở các bảng khác.
- **Khách thấy khác:**
  - Lịch sử chạy (Web, Desktop, iOS) chỉ lật lại được 90 ngày;
  - số "lần chạy chiến dịch" ở Nhóm data chỉ đếm 90 ngày;
  - iOS lịch sử chạy của chiến dịch không có sự kiện chỉ lùi 90 ngày;
  - CRM không có gì khác.
- **Điều kiện trước:** tạo chỉ mục `auto_campaign_run_events (run_step_id)` bằng `CONCURRENTLY`, khoảng 0,2 GB (anh đã chọn).
  `auto_runs.workflow_id` không có khoá ngoại.
- **Đĩa:** DELETE không trả đĩa cho hệ điều hành, 3 bảng chỉ ngừng phình. Anh chốt chưa trả đĩa, xem ổ rồi quyết.
  Mục 7 nêu thời điểm trả đĩa có lợi nhất (khoảng tháng 2/2027).
- **Đã thử cục bộ** với dữ liệu giống production, cỡ 1/20:
  - 31 ca kiểm tính đúng đều đạt;
  - xoá trong lúc app ghi gấp 3 giờ cao điểm: **0 phiên phải chờ khoá**;
  - WAL đợt đầu ước **15–19 GB**, tức 6–8 GB mỗi đêm (WAL nền hiện 82 GB/ngày).

## 1. Số đo ngày 03/12/2026

| Bảng | Tổng | Heap | TOAST | Chỉ mục | Dòng | Dòng cũ nhất | Dòng/ngày (27/11–02/12) | GB/ngày |
|---|---:|---:|---:|---:|---:|---|---:|---:|
| `auto_run_steps` | 75,1 ² | 51,8 | 20,1 | 3,2 ² | 82,05 tr | 07/05 | 596 nghìn | 0,29 |
| `auto_campaign_run_events` | 27,7 ² | 17,9 | 3,1 | 6,7 ² | 25,21 tr | 05/06 | 48 nghìn | 0,09 |
| `auto_runs` | 25,9 | 10,4 | 14,4 | 1,0 | 8,07 tr | 07/05 | 32 nghìn | 0,09 |
| `ai_log` | 10,8 | 3,0 | 7,5 | 0,2 | 2,13 tr | 08/06 | 27 nghìn | 0,17 |
| `auto_campaign_logs` | 10,0 | 7,1 | 0 | 2,8 | 39,27 tr | 16/10 | 928 nghìn | 0,23 |
| `auto_zalo_api_error_logs` | 6,2 | 4,6 | 1,1 | 0,4 | 2,66 tr | 10/06 | 2,2 nghìn ¹ | 0,004 |
| `cron.job_run_details` | 1,3 | 1,2 | 0 | 0,1 | 3,15 tr | 28/01 | 44 nghìn | 0,01 |
| **Cộng** | **157,0** | | | | | | | **0,88** |

¹ Ngày 26/11 (giờ VN) bảng không nhận dòng nào, từ 27/11 chỉ ~2 nghìn/ngày, trong khi tháng 11 trước đó khoảng 45 nghìn/ngày.
Khớp với lỗi quyền sequence `auto_zalo_api_error_logs_id_seq` từ 25/11 (chưa sửa). Khi sửa xong, bảng sẽ tăng lại khoảng 0,1 GB/ngày.

² Sau V712 (17:54 VN 03/12): `auto_run_steps` bỏ 2 chỉ mục (8,8 GB), `auto_campaign_run_events` bỏ 1 (0,25 GB). Đọc lại catalog sau đó.

**Phần cũ hơn N ngày** (tỉ lệ dòng · GB gồm heap + TOAST + phần chỉ mục tương ứng):

| Bảng | > 14 | > 30 | > 60 | > 90 | > 120 | > 180 |
|---|---|---|---|---|---|---|
| `auto_run_steps` | 86% · 67,5 | 65% · 49,0 | 32% · 20,8 | 14% · 6,5 | 6% · 2,4 | 0,2% · 0,1 |
| `auto_campaign_run_events` | 96% · 25,4 | 93% · 23,7 | 84% · 19,4 | 51% · 11,4 | 21% · 4,9 | 0 |
| `auto_runs` | 88% · 23,0 | 63% · 17,2 | 26% · 8,0 | 8% · 2,6 | 3% · 0,7 | 0 |
| `ai_log` | 85% · 9,2 | 63% · 6,7 | 15% · 1,3 | 4% · 0,2 | 3% · 0,2 | 0 |
| `auto_campaign_logs` | 66% · 6,6 | 31% · 3,1 | 0 | 0 | 0 | 0 |
| `auto_zalo_api_error_logs` | 90% · 5,5 | 61% · 3,8 | 18% · 1,1 | 3% · 0,2 | 0 | 0 |
| `cron.job_run_details` | 83% · 1,2 | 71% · 1,0 | 54% · 0,7 | 37% · 0,4 | 28% · 0,3 | 15% · 0,2 |

Phần lớn nằm ở tháng 9–11. Tính theo heap + TOAST: `auto_run_steps` tháng 9: 12,5 GB, tháng 10: 26,8 GB, tháng 11: 26,4 GB.
`auto_campaign_run_events` tháng 8: 3,8 GB, tháng 9: 6,2 GB, từ tháng 10 trở đi chỉ ~0,1 GB/ngày. `ai_log` tháng 10: 5,4 GB.

Cách đo: lấy 1.500 điểm id đều nhau mỗi bảng, đọc giờ ghi qua khoá chính để dựng mốc id ↔ ngày; đo cỡ dòng
(`pg_column_size` cả dòng) ở 24 khối 600 dòng và ở 10 khối 300 dòng mỗi ngày cho 7 ngày gần nhất; chia theo cỡ heap + TOAST thật.
Mật độ id ≈ 1 dòng/id ở 6 bảng (riêng `cron.job_run_details` 0,91). Sai số GB theo mốc ngày khoảng ±10%.
Không câu nào quét toàn bảng.

## 2. Mọi nơi đọc / ghi, đọc lùi bao xa, khách mất gì

**Phạm vi đã tra** (chỉ nhánh đã commit):
- akaAgent `dev_3`: Desktop và App Server (`src/`, `packages/`), `scripts/`.
- akaAgentWebApp `dev_1`: API, Web, iOS.
- akaBizApi `dev`: bản sao module `aka-agent-control` của WebApp.
- akaAgentChatApi `dev`.
- CRM SqlServerDashboard `dev`.
- Không đọc bảng nào trong 7 bảng: akaAgentChatWeb, akabiz-zalo-gateway, akaBizAuto, akaBizZaloApi, akaBizWebPortal, akaBizZaloWebApp,
  akaBizFacebookWebApp. akaBizWebClient chỉ có một câu SQL mẫu trong tài liệu skill.
- Trong DB: thân mọi hàm (`pg_proc`), `pg_trigger`, `pg_views`, `cron.job`.

**Kết quả chung:**
- Không view, job cron hay trigger nào đọc 7 bảng. Trigger duy nhất là 2 trigger chặn trên `ai_log`.
- Không nơi nào xoá dòng cũ hay sửa dòng đã ghi lâu. Chỉ `auto_runs` và `auto_run_steps` được UPDATE, và chỉ vài giây tới vài phút sau khi INSERT.
- Không hàm DB nào của bộ lập lịch, engine hay hạn mức gửi đọc 7 bảng (đã quét `pg_proc` ngày 03/12).
- **Logic nghiệp vụ phụ thuộc lịch sử của 7 bảng:** chỉ có tín hiệu "dùng app" của CRM (ưu tiên khách hết hạn, gia hạn, dùng thử), đọc từ
  `auto_campaign_run_events`. Ngoài ra script `engine-v2-stuck-accounts.cjs` đọc dòng log mới nhất của chiến dịch với cửa sổ 35 ngày.

Thân hàm DB đọc ngày 03/12 bằng `pg_get_functiondef` (md5 trong ngoặc):
- `private.campaign_log_page` (`9df075f3…`), `private.campaign_log_legacy` (`453c9f8a…`).
- `aka_agent_campaign_diagnostics_evidence` (`d6a98a3e…`), `aka_agent_control_desktop_activity` (`6030f0d9…`).
- `aka_agent_engine_trace_v1` (`c021bc39…`), `aka_agent_get_data_group_panel` (`66dedeb5…`).
- `aka_agent_admin_cron` (`56a86a47…`), `aka_dashboard_cron_jobs` (`30314052…`).
- 7 hàm CRM đọc `ai_log` (`fn_*`), và 6 hàm ghi `auto_campaign_logs`.

### 2.1 `auto_run_steps` — anh chốt giữ 60 ngày

| Nơi | Đọc / ghi | Đọc lùi bao xa | Ai thấy |
|---|---|---|---|
| Desktop / App Server `src/main/v2/runtime/workflowEngine.ts:355`, `:462`, `:487` | INSERT khi bước bắt đầu, UPDATE khi xong | — | — |
| Desktop, trợ lý AI chiến dịch: `aiHandlers.ts:343` → `runV2Repository.ts:174-179`, `:271-272` | Đọc bước lỗi | Hôm nay; hôm nay trống thì N×10 bước mới nhất, không giới hạn ngày | Khách |
| WebApp `aka-agent-control.assistant.ts:221-283` (`/campaigns/:id/assistant-context`); akaBizApi `assistant.ts:229`, `:276` | Đọc | Như trên | Khách |
| CRM, công cụ `get_run_steps` (`campaign-support-claude-host.ts:181,196`) | Đọc theo mã lượt | Theo mã lượt lấy từ sự kiện | Nhân viên CRM; chỉ bật khi có biến môi trường |
| Hàm `aka_agent_engine_trace_v1` (gọi từ `scripts/engine-v2-facebook/trace.cjs:130`) | Đọc ≤ 300 bước / lượt | ~30 ngày (bảng engine tự dọn sau 30 ngày) | Kỹ thuật |
| Script: `export-replay.cjs` 3 ngày (30 ngày với `--ids`), `v658-replay.cjs` 8 ngày, `v709-search-check-report.sql` 24 giờ | Đọc | ≤ 30 ngày | Kỹ thuật |

**Không chạm:** ChatApi (không đọc, không ghi). CRM chỉ đọc.

**Khách mất gì:** không màn hình nào. Khi hôm nay chưa có lỗi, trợ lý AI lấy lỗi mới nhất trong 60 ngày thay vì lỗi cũ hơn.

### 2.2 `auto_campaign_run_events` — anh chốt không xoá (CRM dùng làm tín hiệu)

| Nơi | Đọc / ghi | Đọc lùi bao xa | Ai thấy |
|---|---|---|---|
| Desktop `campaignScheduler.ts:13621`, `:17761`, `:19109`, `:19575`; `v2Handlers.ts:127` | INSERT | — | — |
| iOS "Lịch sử chạy → Các lượt chạy" ← WebApp `aka-agent-control.repository.ts:2098-2105` (akaBizApi `:1447`) | 100 sự kiện hiện cho khách mới nhất, không có nút tải thêm (`RunLog.tsx:86-108`) | Không giới hạn ngày | Khách |
| Web "Kết quả tìm được" ← `foundFacebookGroupCards.ts:74-81`; Desktop xuất Excel "Data tìm được" ← `foundFacebookGroupCardService.ts:11-21` | Thẻ nhóm `extract_facebook_group_data` | Toàn lịch sử, tối đa 60.000 dòng | Khách |
| Desktop tab log của chiến dịch: ảnh lỗi (`CampaignPanel.tsx:2267-2273`), "Log tìm data", "Log tìm bài" (`:2276-2288`) | 500 dòng: ảnh lấy mới nhất, hai tab log lấy **cũ nhất** (`campaignRunEventRepository.ts:103-106`) | Không giới hạn | Khách (admin akabiz thấy cả sự kiện ẩn) |
| Desktop chẩn đoán ảnh lỗi `campaignScheduler.ts:12321-12330` | 20 dòng của lượt đang chạy | Lượt hiện tại | — |
| CRM ưu tiên khách hết hạn `expired-priority-data.ts:645-652` (luật `expired-priority-policy.ts:7-9`, `:230-235`) | Đếm ngày có dùng app | 90 ngày trước ngày hết hạn; khách hết hạn ≥ 30 ngày, từ năm 2025 | Sale (thứ tự gọi khách) |
| CRM gia hạn `agent-data/renewal.ts:99,115`; dùng thử `trial.ts:196-197`; agent OD `agent-od-data.ts:743,765` | Đọc | 60 ngày; thời gian dùng thử + 14 ngày; ≤ 180 ngày | Nhân viên CRM |
| CRM Trợ lý aka `campaign-context.ts:530`; agent hỗ trợ `agent-platform/connectors/history.ts:132`, `research-data.ts:85`; Agent Data API `agent-data/campaigns.ts:26,139` | N dòng mới nhất / theo con trỏ | Không giới hạn | Nhân viên CRM |

**Khách mất gì:** không, vì không xoá. Ghi lại để sau này cân nhắc — nếu xoá ở mốc 90 ngày thì:
- iOS "Các lượt chạy": chiến dịch không chạy trong 90 ngày sẽ hết sự kiện. API tự chuyển sang `auto_runs` (giữ 90 ngày), nên danh sách có thể trống.
- Desktop "Log tìm data", "Log tìm bài": hiện 500 dòng cũ nhất còn lại thay vì 500 dòng đầu tiên của chiến dịch. Không lỗi, nhưng nội dung khác.
- Ảnh lỗi trong tab log cũ hơn 90 ngày không còn.
- Thẻ nhóm: không mất, vì giữ riêng. Nếu không giữ riêng, các cột số bài, trạng thái tham gia và bạn bè sẽ trống với nhóm tìm được trước mốc
  (khối `fb_collect_search_groups`, id 2723 và bản engine 2909, chưa gửi `cardVersion`: kiểm `auto_blocks` ngày 03/12, `src/shared/facebookSearchGroupCard.ts:173`).
- CRM: tín hiệu dùng app của khách hết hạn lâu bị hụt. Ví dụ khách hết hạn cách đây 30 ngày mất 30/90 ngày tín hiệu, hết hạn 60 ngày mất 60/90 ngày.

**Không chạm:** ChatApi. WebApp, akaBizApi và CRM chỉ đọc; chỉ Desktop / App Server ghi.

Đo mẫu 30.000 dòng: **100% sự kiện có `run_step_id` và `run_id`**, mỗi bước 8–50 sự kiện. Vì sự kiện được giữ mãi, bước và lượt còn sự kiện trỏ tới cũng phải giữ (mục 4.2).

### 2.3 `auto_runs` — anh chốt giữ 90 ngày

| Nơi | Đọc / ghi | Đọc lùi bao xa | Ai thấy |
|---|---|---|---|
| Desktop / App Server `workflowEngine.ts:205` (INSERT), `:307` (UPDATE khi lượt xong) | Ghi | — | — |
| iOS lịch sử chạy khi chiến dịch không có sự kiện ← WebApp `repository.ts:2117-2122`, akaBizApi `:1466` | Đọc, phân trang | Toàn bộ | Khách |
| Nhóm data: `aka_agent_get_data_group_panel` đếm `count(*)` ← Desktop `DataGroupManagerModal.tsx:2503` (`dataGroupRepository.ts:906`), Web `/data/v2/groups/:groupId/panel` | Đếm | Toàn bộ | Khách |
| Trợ lý AI: Desktop `runV2Repository.ts:150`, `:204`, `:271-272`; WebApp / akaBizApi `assistant.ts` | Lượt lỗi hoặc huỷ | Hôm nay; không có thì 30 lượt mới nhất | Khách |
| CRM Trợ lý aka `campaign-context.ts:511`; agent Claude `campaign-support-claude-host.ts:181` | Đọc | 100 mới nhất / theo mã | Nhân viên CRM |
| `aka_agent_engine_trace_v1`; `scripts/engine-v2-facebook/export-replay.cjs:87` | Đọc | ~30 ngày / 3–30 ngày | Kỹ thuật |

**Không chạm:** ChatApi. WebApp, akaBizApi và CRM chỉ đọc; chỉ Desktop / App Server ghi.

**Khách mất gì:**
- Số "lần chạy chiến dịch" ở Nhóm data chỉ còn đếm 90 ngày.
- iOS lịch sử chạy của chiến dịch không có sự kiện chỉ lùi được 90 ngày.

### 2.4 `ai_log` — anh chốt chưa xoá

| Nơi | Đọc / ghi | Đọc lùi bao xa | Ai thấy |
|---|---|---|---|
| Desktop `aiRepository.ts:195` (mọi lượt gọi AI); WebApp `utilities.ts:722`; akaBizApi `utilities.ts:458`; ChatApi `campaignAiRepository.ts:122`, `messageGomAgentRepository.ts:1269`; CRM `crm-hot-followup.ts:519-521`, `crm-interest-service.ts:142,403,637` | INSERT | — | — |
| CRM khách quan tâm `crm-interest-service.ts:272` | Đọc theo `ai_log_id` đã lưu, khi chốt CRM | ≤ ~24 giờ; quá 1 ngày là `stale_interest` (`crm-interest-policy.ts:415-416`) | — |
| Hàm DB giới thiệu Zalo `fn_zalo_chat_referral_candidates_v1` / `_claim_v1` / `_create_crm_v2,v3`, `fn_zalo_contact_card_self_update_v1` (job 77 đã tắt) | Đọc | Tin trong 7 ngày; đọc theo id ngay sau khi gọi AI | — |
| `fn_birthday_offer_authorize_send_v1` (job 80 đã tắt), `fn_chat_followup_insert_verified_v2` (job 67 đã tắt) | Đọc theo id / theo ngày | Trong cùng việc / cùng ngày | — |
| Trigger `trg_00_protect_birthday_ai_log_namespace_v1`, `trg_protect_zalo_chat_referral_ai_log_v1` | Chặn ghi / xoá dòng của 2 namespace, trừ `postgres` và `service_role` | — | — |
| Điều tra: phát lại prompt theo khoảng id; thống kê nút AI của form; `scripts/fb-ai-filter/e2e/sample-real.cjs:10-31` | Đọc | ~1 tháng; script lấy mẫu từ id 300000 | Kỹ thuật |

**Không đọc lại:** Desktop, App Server, WebApp, akaBizApi, ChatApi (chỉ ghi). Chỉ CRM và hàm DB của CRM đọc lại, trong vòng 7 ngày.

**Khách mất gì:** không màn hình nào.

### 2.5 `auto_campaign_logs` — anh chốt giữ 90 ngày

| Nơi | Đọc / ghi | Đọc lùi bao xa | Ai thấy |
|---|---|---|---|
| Desktop `campaignRepository.ts:3026` và ChatApi `campaignLogRealtime.ts:170` qua RPC `append_auto_campaign_log`; 5 hàm DB khác: `aka_agent_campaign_repeat_sweep_one`, `aka_agent_campaign_sheet_finish`, `aka_agent_control_set_desktop_campaign_status`, `aka_agent_set_campaign_zalo_tag_auto_add_core`, `aka_agent_zalo_tag_auto_add` | Chỉ INSERT, sau khoá advisory `auto_campaign_logs:<chiến dịch>`; không đọc | — | — |
| Web "Lịch sử chạy" (`CampaignRunHistoryView.tsx:120`, `aka_agent_control_campaign_logs`) và Desktop tab Run log (`campaignHistory.ts:31`, `desktopUiRepository.ts:197`, `aka_agent_desktop_campaign_logs`) → `private.campaign_log_page` | 100 dòng mới nhất; "Tải lịch sử cũ hơn" lùi tới dòng đầu | Không giới hạn | Khách |
| iOS "Ghi chú chạy" và Desktop bản cũ → `campaign_log_legacy` | 2.000 dòng / 256 KiB mới nhất | Không giới hạn | Khách |
| Hỏi đáp AI (`agentWorkerCampaignData.ts:352`) | Lật trang | Không giới hạn | Khách (qua câu trả lời AI) |
| Trợ lý AI Desktop (`aiHandlers.ts:317`) | Chỉ giữ dòng hôm nay | Hôm nay | Khách |
| Chẩn đoán `aka_agent_campaign_diagnostics_evidence` (Web `campaignDiagnosticChecks.ts:49-53`, Desktop `campaignDiagnosticsRepository.ts:121`) | 30 dòng mới nhất | Không giới hạn | Khách |
| Tiến trình `aka_agent_control_desktop_activity` (Web `repository.ts:1614`) | Chiến dịch hoạt động trong 30 phút | 30 phút | Khách |
| `scripts/engine-v2-stuck-accounts.cjs:173`, `:250-261` | Dòng mới nhất của mỗi chiến dịch | Cửa sổ 35 ngày cho lịch tháng | Kỹ thuật |

**Không chạm:** CRM. WebApp chỉ đọc (qua RPC); Desktop, App Server, ChatApi và 6 hàm DB chỉ ghi.

**Khách mất gì:**
- Lịch sử chạy trên Web và Desktop chỉ lùi được 90 ngày.
- Chiến dịch không chạy quá 90 ngày: tab lịch sử trống, "Ghi chú chạy" (iOS) trống, Chẩn đoán không còn dòng log làm bằng chứng.
- Hỏi đáp AI không trả lời được về lịch sử cũ hơn 90 ngày.
- Script `engine-v2-stuck-accounts.cjs` (cửa sổ 35 ngày) không bị ảnh hưởng.

### 2.6 `auto_zalo_api_error_logs` — anh chốt không xoá (bảng nhỏ)

| Nơi | Đọc / ghi | Đọc lùi bao xa | Ai thấy |
|---|---|---|---|
| Desktop / App Server `zaloApiErrorLogRepository.ts:96` (từ `campaignScheduler.ts:17430`); ChatApi `campaignRuntimeRepository.ts:3431` | INSERT (từ 25/11 gần như hỏng vì quyền sequence, mục 1) | — | — |
| CRM, công cụ `get_zalo_error_logs` (`campaign-support-claude-host.ts:159`) | ≤ 100 dòng, khoảng ngày tuỳ ý | Không giới hạn | Nhân viên CRM |
| Điều tra mã lỗi Zalo | Đọc | Vài tháng | Kỹ thuật |

**Không chạm:** WebApp, akaBizApi. CRM chỉ đọc; Desktop, App Server, ChatApi chỉ ghi.

**Khách mất gì:** không.

### 2.7 `cron.job_run_details` — anh chốt không xoá (bảng nhỏ)

| Nơi | Đọc / ghi | Đọc lùi bao xa | Ai thấy |
|---|---|---|---|
| pg_cron (42 job đang bật) | INSERT 'running', UPDATE khi job xong; ~44 nghìn dòng / ngày | — | — |
| Desktop Admin "Cron job Supabase" (`AdminPage.tsx:16`, `adminRepository.ts:46` → `aka_agent_admin_cron`) | Lật trang theo `runid` | Không giới hạn | Admin akabiz |
| CRM "Bật/tắt hệ thống > Cron job" (`system-switches.ts:32,133` → `aka_dashboard_cron_jobs`) | 20.000 `runid` gần nhất | ~11 giờ | Super admin |

**Không chạm:** WebApp, akaBizApi, ChatApi. Desktop (màn Admin) và CRM chỉ đọc.

**Khách mất gì:** không.

## 3. Anh chốt ngày 03/12/2026

| Bảng / việc | Anh chốt | Vì sao | Xoá đợt đầu | Khách thấy khác |
|---|---|---|---|---|
| `auto_run_steps` | Giữ 60 ngày | Không màn hình khách; kỹ thuật điều tra trong 30 ngày | ~24,9 tr dòng · ~20 GB | Không |
| `auto_runs` | Giữ 90 ngày | iOS lịch sử chạy (chiến dịch không có sự kiện), số lần chạy ở Nhóm data | ~0,4 tr · ~1,6 GB | Nhóm data chỉ đếm 90 ngày; iOS lùi 90 ngày |
| `auto_campaign_logs` | Giữ 90 ngày | Lịch sử chạy khách xem | 0 (bắt đầu từ 14/01/2027) | Lịch sử chạy chỉ lật lại 90 ngày; chiến dịch ngừng quá 90 ngày thì trống |
| `auto_campaign_run_events` | **Không xoá** | CRM dùng làm tín hiệu dùng app (xếp gọi khách hết hạn, gia hạn, dùng thử); thẻ nhóm tìm được chỉ lưu ở đây | — | — |
| `ai_log` | **Không xoá** (tạm) | Lịch sử dùng AI (token theo model / tính năng); CRM đọc lại trong 24 giờ – 7 ngày | — | — |
| `auto_zalo_api_error_logs` | **Không xoá** | Nhỏ (6,2 GB, hiện gần như không tăng) | — | — |
| `cron.job_run_details` | **Không xoá** | Nhỏ (1,3 GB) | — | — |
| Khoá ngoại `run_step_id` | Tạo chỉ mục `CONCURRENTLY` | Giữ toàn vẹn dữ liệu, gỡ được | | |
| Giờ chạy | 02:00–05:00 VN | | | |
| Trả đĩa | Chưa, xem ổ rồi quyết | | | |
| autovacuum | Để mặc định | | | |

- **Dòng giữ mãi.** Sự kiện được giữ mãi, nên bước và lượt còn sự kiện trỏ tới cũng được giữ mãi. Hiện có khoảng 1,06 triệu bước
  quá 60 ngày và 0,26 triệu lượt quá 90 ngày như vậy; mỗi ngày thêm khoảng 2,4 nghìn bước. Số "xoá đợt đầu" ở bảng trên đã trừ phần này.
  **Dry-run 03/12 (đếm đúng từng dòng, mục 10):** chỉ 0,65 triệu bước và 0,09 triệu lượt được giữ vì còn sự kiện. Số sẽ xoá vì vậy nhiều hơn
  ước ở bảng trên: 25,53 triệu bước (ước 24,9) và 0,60 triệu lượt (ước 0,4). Số ước lấy từ mẫu khối nên lệch ở phần dòng giữ.
- **Đổi số ngày không cần migration:** số ngày đặt trong `auto_system_settings` (giống `engine.retention_days` của V517).
  Bản mẫu đã hỗ trợ cả 7 bảng, đặt 0 là không xoá. Sau này muốn dọn thêm bảng nào thì chỉ cần đặt số ngày,
  nhưng phải hỏi lại anh vì liên quan CRM (mục 2.2, 2.4).
- **Dữ liệu sống của `auto_run_steps` còn giảm tiếp.** Dòng tháng 10–11 to (~1 triệu dòng, ~0,9 GB mỗi ngày), dòng mới nhỏ
  (~0,6 triệu dòng, 0,29 GB mỗi ngày). Trong 2 tháng tới, mỗi đêm xoá ~0,9 GB mà chỉ thêm 0,29 GB, nên tới khoảng tháng 2/2027
  dữ liệu sống còn ~20 GB, trong file 75 GB.

## 4. Cách xoá

### 4.1 Khung chạy

- **Bản mẫu chạy được trên Postgres cục bộ:** `scripts/log-retention-bench/retention.sql` (thủ tục),
  kiểm bằng `correctness.sql` và `correctness_decided.sql` (mục 6). Đây là bản để đo, không phải migration.
  Bản chính thức chỉ giữ 3 bước của 3 bảng đã chốt.
- **Theo mẫu V517 đang chạy.** Job 116 `aka-agent-engine-retention` gọi `aka_agent_engine_retention_v1`: lô 1.000 dòng,
  ngân sách 20 giây, số ngày đọc từ `auto_system_settings` qua `aka_agent_engine_setting`.
- **Khác V517 ở hai điểm:**
  1. **Xoá theo khoảng `id`.** Cả 3 bảng không có chỉ mục bắt đầu bằng cột thời gian. Mốc `id` tìm bằng tìm nhị phân trên khoá chính:
     ~27 lần tra, dưới 1 giây. Cột thời gian: `auto_run_steps.started_at`, hai bảng kia dùng `created_at`.
  2. **Mỗi lô COMMIT riêng**, để giao dịch ngắn và WAL ghi ra đều.
- **Dạng thủ tục:**
  - một `PROCEDURE` trong schema `private`, pg_cron gọi bằng `CALL` (job 132 đã dùng `CALL`);
  - phải là `SECURITY INVOKER` và không có mệnh đề `SET`, vì Postgres cấm COMMIT trong thủ tục `SECURITY DEFINER` hoặc có `SET`
    (đã thử cục bộ, mục 6.1);
  - pg_cron chạy bằng `postgres`, là chủ 3 bảng.
- **Con trỏ lưu lại:** mỗi bước có một dòng `next_id` trong bảng trạng thái mới (`private.aka_agent_log_retention_state`).
  Không dùng `min(id)`: trước khi VACUUM chạy, đầu khoá chính toàn mục chết, mỗi lần lấy `min(id)` phải bước qua hàng chục triệu mục.
- **Lượt không đi trước bước.** Quét `auto_runs` không được vượt con trỏ của `auto_run_steps` (trừ 24 giờ dự phòng).
  Em tìm ra lỗi này khi viết bản mẫu: trong đợt đầu, nếu quét lượt chạy nhanh hơn quét bước, con trỏ lượt sẽ đi qua
  những lượt còn bước chưa xoá và không bao giờ quay lại xoá chúng.
- **Tự bảo vệ:**
  - Thiếu chỉ mục `run_step_id` (chưa tạo hoặc INVALID): tự bỏ qua bước và lượt.
  - Số ngày ≤ 0: không xoá bảng đó.
  - `pg_wal` vượt 6 GB: dừng cả lượt.
- **Công tắc** `log_retention.enabled`, mặc định tắt. Ngoài ra có thiết lập số ngày, số dòng tối đa mỗi lượt, thời gian nghỉ giữa lô,
  và chế độ chỉ đếm (dry-run).
- **Một lượt `CALL`:**
  1. `pg_try_advisory_lock`; không lấy được thì thoát.
  2. Với từng bảng:
     - tính mốc;
     - lặp: `DELETE … WHERE id >= v_from AND id < least(v_from + lô, v_mốc) AND <điều kiện giữ>`, ghi `next_id`, COMMIT, nghỉ 0,1 giây;
     - dừng khi tới mốc, đủ trần dòng, hoặc hết ngân sách **80 giây**.
  3. Trần `statement_timeout` 120 giây tính cho cả câu `CALL` (đã thử: bị cắt giữa chừng thì các lô đã COMMIT vẫn giữ).
  4. Khoá advisory theo phiên. Production đặt `cron.use_background_workers = off`, `cron.host = localhost`, tức mỗi lượt job là một kết nối
     riêng, đóng khi xong, nên khoá được trả kể cả khi lượt bị cắt (đọc `pg_settings`; chưa chạy thử trên Supabase).

### 4.2 Thứ tự và điều kiện giữ

| Bước | Bảng | Mốc | Không xoá khi | Lô | Trần mỗi lượt |
|---|---|---|---|---|---:|
| 1 | `auto_run_steps` | 60 ngày | còn sự kiện trỏ tới: `EXISTS (… e.run_step_id = x.id)` (dùng chỉ mục mới) | 5.000 | 300.000 |
| 2 | `auto_runs` | 90 ngày, và không vượt con trỏ bước | còn bước (`idx_run_steps_run`) hoặc còn sự kiện (`idx_campaign_run_events_run_sequence`) | 2.000 | 50.000 |
| 3 | `auto_campaign_logs` | 90 ngày | — | 10.000 | 1.000.000 |

- **Vì sao phải có điều kiện giữ.**
  - `run_step_id` và `run_id` của sự kiện là khoá ngoại `ON DELETE SET NULL`. Xoá bước hay lượt mà sự kiện còn trỏ tới thì Postgres
    tự UPDATE dòng sự kiện.
  - Đo cục bộ (mục 6.5): xoá 5.000 bước như vậy kéo theo 129 nghìn dòng sự kiện bị ghi lại, 351 MB WAL.
  - `auto_run_steps.run_id` là `NO ACTION`: xoá lượt còn bước thì cả lô lỗi.
- **Khoá.** Mỗi lô chỉ giữ khoá loại không chặn đọc ghi của app (đọc `pg_locks` ngay sau DELETE trong bản mẫu):
  - xoá bước: `RowExclusiveLock` trên `auto_run_steps` (và chỉ mục, TOAST), `RowExclusiveLock` trên `auto_campaign_run_events` (do khoá ngoại);
  - xoá lượt: thêm `RowShareLock` trên `auto_run_steps` (kiểm khoá ngoại).

  Các khoá này chỉ xung đột với DDL, `VACUUM FULL` hoặc `CREATE INDEX` không `CONCURRENTLY`.
  Dòng bị xoá đều cũ, không ai sửa nữa, nên không tranh khoá dòng.

### 4.3 Giờ chạy (anh chốt 02:00–05:00 VN)

- **Lịch:** pg_cron trên production theo giờ GMT. Đặt `*/5 19-21 * * *`, tức 02:00–04:55 VN, 36 lượt mỗi đêm.
  Giữ nguyên lịch này sau đợt đầu: khi đã bắt kịp, mỗi lượt chỉ mất ~1 giây (đo cục bộ).
  Không giảm xuống mỗi giờ vì 2 tháng tới mỗi đêm vẫn phải xoá ~1 triệu bước của tháng 10–11, nhiều hơn 3 lượt × 300 nghìn.
- **Trùng giờ** với `aka-agent-data-report-nightly` (`*/2 18-21` = 01:00–04:59 VN, trung bình 18 giây, có lần chạm 120 giây):
  theo dõi thời gian job này các đêm đầu.
- **Tải chiến dịch** 02:00–05:00 VN chỉ ~0,3–0,5% số dòng log trong ngày mỗi giờ (giờ cao điểm 10–11 giờ là ~11%).

### 4.4 WAL và thời gian trên production (ước từ đo cục bộ)

| Bảng | Dòng đợt đầu | WAL mỗi dòng (đo cục bộ) | WAL đợt đầu | Mỗi lượt (theo trần) | Số lượt |
|---|---:|---|---:|---|---:|
| `auto_run_steps` | ~24,9 tr | 511 B (658 B khi có tải ghi) | 13–16 GB, cộng ~1,4 GB VACUUM | 15–25 giây | ~83 |
| `auto_runs` | ~0,4 tr | 2,6–3,3 KB | 1,1–1,4 GB | ~10 giây | ~9 |
| `auto_campaign_logs` | 0 (từ 14/01/2027 ~0,9 tr / ngày) | ~113 B (bảng giả) | ~0,1 GB / ngày | ~2 giây | 1 / đêm |
| **Cộng** | **~25 tr** | | **15–19 GB** | | ~83 lượt ≈ 3 đêm |

- **Cơ sở:**
  - mỗi lô 5.000 bước cục bộ mất p50 50 ms, p95 102 ms, chậm nhất 285 ms (dữ liệu trong RAM);
  - production phải đọc trang cũ từ đĩa: 50.000 bước tháng 9 đọc mất 1,8 giây (~27 nghìn dòng/giây, đo chỉ đọc), nên đọc 300 nghìn bước ≈ 11 giây;
  - cộng nghỉ 0,1 giây × 60 lô, mỗi lượt khoảng 15–25 giây, dưới ngân sách 80 giây.
- **WAL mỗi đêm** khoảng 6–8 GB (36 lượt). WAL nền hiện trung bình 82 GB/ngày (2,7 MB/s lúc 17:05 VN).
  `pg_wal` 2 GB (`max_wal_size` 4 GB), không có replication slot, archive theo kịp (`pg_stat_archiver`).
- **Đo thật đêm 04/12 (trần 50.000 / 10.000, mục 10):** xoá 50.000 bước mất 0,8–4,1 giây mỗi lượt, cả lượt 2,2–6,2 giây;
  WAL 343 byte mỗi bước, 4,45 KB mỗi lượt (kèm TOAST). Với trần mặc định, mỗi lượt ước 11–31 giây, WAL bước ~3,8 GB mỗi đêm.

### 4.5 Theo dõi và dừng

- **Dừng:** đặt `log_retention.enabled = false`, có hiệu lực từ lượt sau. Lượt đang chạy tự dừng trước 80 giây.
- **Mỗi sáng sau đêm chạy, kiểm:**
  - `cron.job_run_details` của job này và của `aka-agent-data-report-nightly` (thời gian chạy);
  - `pg_stat_archiver` (`last_archived_time`) và cỡ `pg_ls_waldir()`;
  - `n_dead_tup`, `pg_stat_progress_vacuum`;
  - dung lượng ổ trên Dashboard.
- **Sau đêm đầu, mở lại các màn đọc 3 bảng:**
  - Lịch sử chạy (Web, Desktop), Ghi chú chạy (iOS);
  - iOS lịch sử chạy của chiến dịch không có sự kiện;
  - số lần chạy ở Nhóm data;
  - Trợ lý aka bên CRM.

## 5. Điều kiện trước

### 5.1 Chỉ mục `auto_campaign_run_events (run_step_id)` (anh chốt tạo `CONCURRENTLY`)

- **Vì sao bắt buộc:**
  - Khoá ngoại `run_step_id` là `ON DELETE SET NULL` và chưa có chỉ mục. Mỗi bước bị xoá kéo theo một lần quét bảng sự kiện (heap 18 GB).
    Đo cục bộ ở cỡ 1/20: 291 ms cho mỗi dòng (mục 6.5). Ở production, một lô 5.000 dòng sẽ mất nhiều giờ.
  - Điều kiện giữ của bước 1 cũng dùng chỉ mục này.
- **Lệnh:** `CREATE INDEX CONCURRENTLY idx_campaign_run_events_run_step ON public.auto_campaign_run_events (run_step_id);`
- **Cách chạy:** từ phiên `psql` với `SET statement_timeout = 0` (cần mật khẩu DB), hoặc một job pg_cron chạy một lần trong lúc role
  `postgres` tạm không có trần 2 phút (cách đã dùng 03/12, mục 10).
  - Không chạy được trong giao dịch, và không chạy được trong pg_cron / CLI khi còn trần 120 giây.
  - Nếu hỏng, chỉ mục ở trạng thái INVALID: `DROP INDEX CONCURRENTLY` rồi chạy lại.
- **Cỡ:** cục bộ 10 MiB ở cỡ 1/20, nên ước khoảng 0,2 GB trên production. **Thật: 186 MB** (03/12/2026).
- **Thời gian:** cục bộ 0,6 giây vì dữ liệu nằm trong RAM. Production phải đọc heap 18 GB hai lần, ước 3–15 phút.
  **Thật: ~5,6 phút** (19:55:09–20:00:47 VN 03/12): lần đọc đầu có 4 parallel worker, ~2,7 phút; lần đọc kiểm một tiến trình, ~2,5 phút.
- **Tải thật:** trong lần đọc đầu, 7 lời gọi RPC của Desktop quá trần 3 giây (lỗi 500; 12:56–12:57 UTC), p99 API lên 555 ms trong
  một phút; lần đọc thứ hai không gây lỗi; median API giữ ~50 ms, 0 lỗi 503.
- **Khoá:** `SHARE UPDATE EXCLUSIVE`, không chặn đọc ghi; chỉ chặn VACUUM và DDL trên bảng trong lúc chạy, và phải chờ các giao dịch đang mở.
  Cục bộ: 0/743 mẫu có phiên chờ khoá khi app đang ghi gấp 3 giờ cao điểm.
- **Giá về sau:** mỗi sự kiện mới ghi thêm một mục chỉ mục, rất nhỏ (~48 nghìn sự kiện mỗi ngày).

### 5.2 Khoá ngoại của `auto_runs`

- **`auto_runs.workflow_id` không có khoá ngoại** (kiểm `pg_constraint` ngày 03/12). Cột chỉ có chỉ mục `idx_runs_workflow`, không cần làm gì.
- **Khoá ngoại trỏ vào `auto_runs`:**
  - `auto_run_steps.run_id` là `NO ACTION`, có chỉ mục: phải xoá bước trước;
  - `auto_campaign_run_events.run_id` là `SET NULL`, có chỉ mục: lượt có sự kiện được giữ.

  Cả hai đã có trong điều kiện giữ ở mục 4.2. V712 đã bỏ 2 chỉ mục của `auto_run_steps` nhưng giữ `idx_run_steps_run`,
  là chỉ mục điều kiện giữ dùng.
- **Khoá ngoại đi ra:** `auto_runs.campaign_input_data_id` chỉ ảnh hưởng khi xoá `auto_campaign_input_data`, không liên quan việc này.
- **Trigger:** 3 bảng không có trigger nào, không nằm trong publication nào, không có replication slot.

### 5.3 autovacuum (anh chốt để mặc định)

- **Ngưỡng mặc định:** autovacuum chạy khi số dòng chết vượt 20% số dòng của bảng.
- **`auto_run_steps` không phình:** đợt đầu để lại ~20 GB trống trong bảng, đủ cho dòng mới dùng hơn 2 tháng, sau đó chỗ trống còn tăng thêm (mục 3).
- **`auto_runs`:** ~47 ngày mới tới ngưỡng, nên phình thêm ~2,5 GB rồi đứng yên.
- **`auto_campaign_logs`:** từ giữa tháng 1, ~18 ngày mới dọn một lần, có thêm ~4 GB chỗ trống luân phiên.
- **Trong đợt đầu:** autovacuum sẽ tự chạy khoảng 2 lần trên `auto_run_steps` (ngưỡng ~16 triệu dòng chết), mỗi lần đọc trọn chỉ mục (3,2 GB).
  Cục bộ nó chạy 2 lần trong đợt đầu và không cản lệnh xoá.

### 5.4 Không còn cần

- **Bảng intake đã nghỉ trỏ vào `ai_log`:** 200 dòng `RESTRICT` và 2.210 dòng `SET NULL` không chỉ mục.
  Chỉ liên quan nếu xoá `ai_log`, mà anh đã chốt không xoá. Nếu sau này xoá thì đã đo: thêm 0,087 ms cho mỗi dòng (mục 6.5).

## 6. Thử trên Postgres cục bộ

Bộ đo `scripts/log-retention-bench/` ([README](../scripts/log-retention-bench/README.md)) dựng một cụm Postgres 17.11 tạm trên máy,
không kết nối production. Chạy lại được bằng `run.sh <thư mục> all 0.05`.

**Cấu hình:** giống production ở các thông số ảnh hưởng tới phép đo:
- `wal_level = logical`, `wal_compression = zstd`, `full_page_writes = on`, `checkpoint_timeout` 300 giây, `max_wal_size` 4 GB;
- autovacuum như production: `scale_factor` 0,2, `cost_delay` 2 ms, `cost_limit` 200;
- `jit = off`; `shared_buffers` 2 GB (production 8 GB).

Máy 10 nhân, 32 GB RAM, đang chạy cả tải của phiên khác (load average 16–25).

**Lược đồ:** đúng cột và 30 chỉ mục của 7 bảng, đủ các khoá ngoại ảnh hưởng tới lệnh xoá (kể cả `run_step_id` không chỉ mục),
2 trigger chặn của `ai_log`, 2 bảng intake đã nghỉ với đủ 2.210 và 200 dòng. Bảng cha chỉ có cột `id`, vì xoá bảng con không đọc bảng cha.

**Dữ liệu:** production × 1/20, theo từng ngày từ 28/01 tới 03/12 (`days.csv`). Cỡ dòng (heap / TOAST) từng ngày như production; id tăng theo thời gian;
~10 bước / lượt; sự kiện chỉ ở lượt Tìm data (~50 sự kiện / lượt, 100% có bước và lượt); tỉ lệ loại sự kiện như mẫu production.
Tổng cộng 8,7 GB (production 166 GB / 20 = 8,3 GB).

**Tải app giả lập** (pgbench, gấp 3 giờ cao điểm production, đều qua các khoá ngoại / trigger thật):

| Luồng | Mỗi giây |
|---|---|
| Lượt + bước (INSERT rồi UPDATE như Desktop) | 8 lượt, 40 bước |
| Dòng log chiến dịch (khoá advisory + INSERT, như `append_auto_campaign_log`) | 85 |
| Sự kiện | 4 |
| `ai_log` | 1,5 |
| Lỗi Zalo | 4 |
| Dòng pg_cron (INSERT + UPDATE) | 1,5 |
| Đọc như màn Lịch sử chạy / Các lượt chạy | 15 |

### 6.1 Tính đúng: 31 ca, đều đạt

- **`correctness.sql`, 22 ca, cộng 1 ca hai lượt chạy cùng lúc trong `run.sh`:**
  - Công tắc tắt thì không làm gì.
  - Dry-run đếm đúng số sẽ xoá (lệch tối đa ±2 dòng ở ranh giới vài giây) và không xoá gì.
  - Thiếu chỉ mục `run_step_id` thì tự bỏ qua bước và lượt; các bảng khác vẫn xoá đủ.
  - 400 lượt nhỏ (300 ms mỗi lượt) chạy tiếp đúng con trỏ tới khi bắt kịp, kể cả thứ tự phụ thuộc lượt → bước.
  - Không dòng sự kiện nào bị UPDATE (so `xmin` trước / sau); sự kiện còn đủ `run_step_id` và `run_id`.
  - Dòng còn hạn không bị xoá; thẻ nhóm và nhãn intake giữ nguyên.
  - Ngưỡng WAL chặn trước lô đầu; ngân sách 500 ms dừng ở ~450 ms.
  - `statement_timeout` cắt cả câu `CALL` nhưng các lô đã COMMIT vẫn giữ.
  - Postgres báo lỗi `invalid transaction termination` khi COMMIT trong thủ tục `SECURITY DEFINER` hoặc có `SET`.
  - Hai lượt chạy cùng lúc thì lượt sau thoát ngay.
- **`correctness_decided.sql`, 8 ca, với cấu hình anh chốt** (bước 60, lượt 90, log 90; 4 bảng còn lại không xoá):
  - 4 bảng không xoá giữ nguyên từng dòng; thủ tục không chạm tới các bảng đó.
  - Bước quá 60 ngày không còn sự kiện trỏ tới đã xoá; bước còn sự kiện trỏ tới được giữ.
  - Lượt quá 90 ngày không còn bước hay sự kiện đã xoá.
  - Sự kiện không bị UPDATE; dòng còn hạn và log giữ nguyên.

### 6.2 Thời gian và WAL từng lô

Đo ở cỡ 1/20, dữ liệu trong RAM. Pha 1 không có tải ghi, 4 lượt. Pha 2 có tải ghi, 5 lượt.
Bench chạy cả 7 bảng theo số ngày của đề xuất cũ; chi phí từng lô vẫn áp dụng cho cấu hình đã chốt.

| Bảng | Pha | Dòng | Mỗi lô: p50 / p95 / chậm nhất | Dòng / giây khi xoá | WAL / dòng |
|---|---|---:|---|---:|---:|
| `auto_run_steps` (lô 5.000) | không tải | 1.210.603 | 50 / 102 / 285 ms | 80 nghìn | 511 B |
| `auto_run_steps` | có tải ghi | 1.405.917 | 63 / 149 / 630 ms | 64 nghìn | 658 B ¹ |
| `auto_runs` (lô 2.000) | không tải | 60.750 | 60 / 110 / 121 ms | 18 nghìn | 3.274 B |
| `auto_runs` | có tải ghi | 5.537 | 77 / 79 / 79 ms | 24 nghìn | 2.649 B |
| `auto_campaign_run_events` (lô 5.000, để tham khảo) | không tải | 407.827 | 27 / 61 / 112 ms | 172 nghìn | 340 B |
| `ai_log` (lô 1.000, để tham khảo) | không tải | 66.719 | 129 / 147 / 211 ms | 7,6 nghìn | 3.228 B |
| `cron.job_run_details` (lô 10.000, để tham khảo) | không tải | 131.425 | 28 / 35 / 38 ms | 349 nghìn | 301 B |

¹ Khi có tải ghi, hiệu LSN tính cả WAL của tải ghi chạy song song, nên con số này cao hơn thật.

`auto_campaign_logs` chưa có dòng quá mốc trong dữ liệu (dòng đầu 16/10). Bảng giả cùng cỡ dòng đo được 113 B WAL / dòng khi xoá.
Mỗi lượt `CALL` cục bộ mất 10–25 giây, phần lớn là thời gian nghỉ 0,1 giây giữa các lô. Lượt khi đã bắt kịp mất ~1 giây.

### 6.3 Khi app đang ghi gấp 3 giờ cao điểm

Độ trễ từng giao dịch của app (ms). Mốc là 30 giây trước khi xoá; "Trong lúc xoá" là 64 giây có các lượt `CALL`:

| Luồng | Mốc: p50 / p95 / p99 / chậm nhất | Trong lúc xoá: p50 / p95 / p99 / chậm nhất |
|---|---|---|
| Desktop (lượt + 5 bước, INSERT rồi UPDATE) | 6,9 / 12,0 / 33,4 / 57 | 6,3 / 20,9 / 87,8 / 180 |
| Log chiến dịch | 1,5 / 5,0 / 6,4 / 47 | 1,9 / 7,5 / 33,6 / 131 |
| Sự kiện | 3,6 / 6,0 / 7,1 / 9 | 4,3 / 13,1 / 34,5 / 114 |
| `ai_log` | 3,0 / 5,7 / 7,6 / 8 | 4,2 / 9,4 / 12,3 / 25 |
| Lỗi Zalo | 3,1 / 5,8 / 7,5 / 12 | 4,2 / 8,8 / 16,0 / 74 |
| pg_cron | 2,8 / 5,6 / 51,5 / 52 | 4,4 / 9,7 / 11,1 / 18 |
| Đọc Lịch sử chạy / Các lượt chạy | 6,6 / 15,4 / 34,0 / 65 | 8,0 / 45,5 / 138,8 / 406 |

- **Không có phiên nào phải chờ khoá:** 0/1.479 mẫu (mỗi 200 ms) có phiên ở trạng thái chờ khoá.
- **Độ trễ thường (p50) gần như không đổi.** Phần đuôi (p95–p99) tăng 2–4 lần, vì lệnh xoá tranh CPU và đĩa.
  Máy em lúc đó đang rất bận (load average 16–25, có bài tải của phiên khác và một máy ảo), nên đây là cận xấu.
- **Production 02:00–05:00 VN** chỉ có ~1/30 tải giờ cao điểm. Nếu cần giảm thêm, chỉ việc tăng thời gian nghỉ giữa lô
  (`log_retention.pause_ms`) hoặc hạ trần mỗi lượt, không cần sửa code.

### 6.4 Tạo chỉ mục `run_step_id` `CONCURRENTLY` khi app đang ghi

- **Kết quả:** cục bộ tạo xong trong 0,6 giây, chỉ mục 10 MiB, 0/743 mẫu có phiên chờ khoá.
- **Production:** ước 3–15 phút vì phải đọc heap 18 GB từ đĩa (mục 5.1). Cách tạo này không chặn ghi.

### 6.5 Chi phí khoá ngoại khi xoá

Đo bằng `EXPLAIN ANALYZE` trong giao dịch rồi `ROLLBACK`, ở cỡ 1/20.

| Ca | Kết quả |
|---|---|
| E1. Xoá 20 bước khi **chưa có** chỉ mục `run_step_id` | 5,8 giây = **291 ms / dòng** (mỗi dòng quét bảng sự kiện 1,1 GB) |
| E4. Xoá 5.000 bước, **có** chỉ mục và điều kiện giữ | 53 ms; khoá ngoại 10 ms (2 µs / dòng) |
| E5. Xoá 5.000 bước đang có sự kiện trỏ tới, **không** điều kiện giữ | 5,0 giây; Postgres UPDATE **129.410** dòng sự kiện; **351 MB WAL** |
| E2. Xoá 1.000 dòng `ai_log`, bảng intake action chưa có chỉ mục | 128 ms; khoá ngoại intake 87 ms (0,087 ms / dòng) |
| E3. Như E2, có chỉ mục nhỏ trên intake action | 22 ms; khoá ngoại intake 8 ms |

### 6.6 VACUUM và dung lượng

- **Cỡ file trước và sau khi xoá:** heap và TOAST giữ nguyên (`auto_run_steps` 2.853 / 1.236 MB cả trước lẫn sau). Đây là bằng chứng DELETE không trả đĩa.
- **autovacuum** (cấu hình như production) tự chạy trong đợt đầu: 2 lần trên `auto_run_steps`, 1–2 lần trên các bảng có xoá khác.
  Sau đó VACUUM tay (giới hạn tốc độ như autovacuum, sau một checkpoint) chỉ còn ≤ 16 MB WAL mỗi bảng, ≤ 7,4 giây.
- **WAL của VACUUM:** bảng giả đo riêng được ~55 B / dòng bước đã xoá.

### 6.7 Giới hạn của phép thử

- **Dữ liệu nằm trong RAM**, nên thời gian cục bộ là cận dưới. Production quy đổi bằng tốc độ đọc trang lạnh đo thật (mục 4.4).
- **Chuỗi giả là hex ngẫu nhiên**, nén kém hơn JSON / chữ thật, nên WAL đo được là cận trên.
- **Máy đang bận** trong lúc đo, nên phần đuôi độ trễ ở 6.3 nghiêng về xấu.
- **Tải giả lập chỉ có 7 bảng này.** Chưa giả lập gateway chat, ChatApi inbox và các job CRM ban đêm cùng tranh IO.

## 7. Dung lượng trả lại (anh chốt: chưa trả, xem ổ rồi quyết)

- **DELETE rồi VACUUM** chỉ đánh dấu chỗ trống trong file, và chỉ chính bảng đó dùng lại được (mục 6.6). Các bảng khác vẫn lấy thêm ổ.
- **Ổ đã cấp trên Supabase không tự nhỏ lại.** Muốn giảm cỡ ổ (và tiền ổ) phải làm thêm một bước trên Supabase; em chưa kiểm cách làm.

Khi anh muốn trả đĩa:

| Cách | Lúc nào | Trả được | Giá |
|---|---|---|---|
| `pg_repack` bảng `auto_run_steps` | **Tốt nhất khoảng tháng 2/2027**, khi dữ liệu sống còn ~20 GB (dòng tháng 10–11 đã quá 60 ngày) | ~55 GB | Cần ~20 GB trống tạm, WAL ~20 GB; khoá `ACCESS EXCLUSIVE` ngắn lúc đầu và cuối. Extension có sẵn (1.5.2, chưa cài); phải chạy client `pg_repack` 1.5.2 từ một máy ngoài với `-k` vì `postgres` không phải superuser |
| `pg_repack` ngay sau đợt đầu | Tháng 12/2026 | ~20 GB | Cần ~54 GB trống tạm, WAL ~54 GB: đắt |
| `REINDEX INDEX CONCURRENTLY` chỉ mục của 3 bảng | Bất cứ lúc nào | ~1 GB | Không chặn đọc ghi; cần chỗ trống bằng chỉ mục mới |
| `VACUUM FULL` | Không nên | như `pg_repack` | Khoá cả đọc lẫn ghi suốt thời gian chép lại; Desktop, App Server, ChatApi ghi vào 3 bảng liên tục |

## 8. Việc tiếp theo

Mỗi bước đụng production em hỏi riêng và chờ anh nói "làm".

1. ~~**Viết migration chính thức.**~~ **Đã xong:** V714 (mục 10), cùng PR này. Bước này không đụng production.
2. ~~**Tạo chỉ mục `run_step_id` `CONCURRENTLY` trên production** (V714 p1).~~ **Đã xong 19:55–20:00 VN 03/12/2026**
   (anh: "ok tôi muốn chạy ngay", rồi "Làm cách job"): job pg_cron một lần, không cần mật khẩu DB (mục 10).
3. ~~**Apply migration** (V714 p2), công tắc vẫn tắt.~~ **Đã apply 19:04:17 VN 03/12/2026** (anh: "Apply p2 ngay"), công tắc tắt.
4. ~~**Dry-run trên production:** so số dòng từng bảng sẽ xoá với mục 3.~~ **Đã xong 20:12–20:29 VN 03/12/2026** (anh: "Chạy dry-run"):
   25,53 triệu bước, 0,60 triệu lượt, 0 dòng lịch sử chạy (mục 10).
5. ~~**Chạy tay một lượt nhỏ ban đêm.**~~ **Thay bằng đêm đầu với trần nhỏ** (anh: "Bật trần nhỏ", 03/12/2026): không cần ai thức canh,
   job tự chạy 02:00–04:55 VN, mỗi lượt tối đa 50.000 bước và 10.000 lượt.
6. ~~**Bật công tắc.**~~ **Đã bật 20:40:17 VN 03/12/2026**, trần nhỏ. Đêm đầu tối đa 1,8 triệu bước (~1,4 GB).
7. ~~**Sáng 04/12:** xem kết quả đêm đầu.~~ **Đã xem 09:50 VN 04/12** (chỉ đọc): ổn, số liệu ở mục 10.
8. ~~**Trả trần về mặc định.**~~ **Đã làm 09:57:31 VN 04/12/2026** (anh: "Trả về mặc định"): 300.000 bước, 50.000 lượt mỗi lượt.
9. **Sáng 05–07/12:** kiểm như mục 4.5. autovacuum `auto_run_steps` dự kiến tự chạy ngay sau đêm 05/12 (số dòng chết vượt ngưỡng).
   Mở lại các màn đọc 3 bảng (chưa làm). Bắt kịp xong thì mỗi đêm chỉ còn xoá phần mới quá hạn (~0,8–1 triệu bước, 3–4 lượt đầu).

## 9. Đã kiểm / chưa kiểm

**Đã kiểm:**
- **Code:** mọi nơi đọc / ghi 7 bảng trên nhánh đã commit của akaAgent, WebApp (gồm iOS), akaBizApi, ChatApi và CRM (mục 2);
  thêm 8 repo khác không đọc bảng nào.
- **DB production (chỉ đọc catalog và số đo, không ghi gì):**
  - thân mọi hàm, trigger, view, job cron chạm 7 bảng;
  - khoá ngoại và chỉ mục, kể cả sau V712;
  - cỡ bảng, phân bố theo ngày, tốc độ tăng;
  - WAL nền, tốc độ đọc trang cũ;
  - cấu hình pg_cron;
  - cột của `ai_log` / `ai_model`: không có cột giá, 95% dung lượng là chữ prompt / trả lời.
- **Tạo chỉ mục p1 trên production (03/12/2026):** 5,6 phút, 186 MB; tải lên API trong lúc dựng ở mục 5.1.
- **Đêm xoá thật đầu tiên trên production (04/12/2026, trần nhỏ):** thời gian, WAL, ảnh hưởng lên API / Postgres ở mục 10.
- **Postgres 17 cục bộ với lược đồ và dữ liệu giống production (mục 6):**
  - 31 ca tính đúng, kể cả đúng cấu hình anh chốt;
  - thời gian và WAL từng lô;
  - khoá giữ trong mỗi lô;
  - độ trễ của app khi đang xoá và khi tạo chỉ mục `CONCURRENTLY`;
  - chi phí khoá ngoại;
  - VACUUM và cỡ file sau khi xoá.

**Chưa kiểm:**
- **Trần mặc định trên production:** đêm 04/12 chạy trần nhỏ; thời gian và WAL với trần mặc định mới là ước (mục 4.4), đo lại sáng 05/12.
- **Tải giả lập chỉ gồm 7 bảng.** Chưa giả lập gateway chat, ChatApi inbox và các job CRM ban đêm.
- **Supabase:**
  - quyền `pg_ls_waldir()` của `postgres` khi chạy trong pg_cron;
  - client `pg_repack`;
  - cách thu nhỏ ổ.
- **Dung lượng ổ còn trống:** không đọc được bằng SQL, chưa xem Dashboard.
- **Màn hình khách:** chưa mở thử; ảnh hưởng ở mục 2 suy từ code. Không app nào cần sửa hay phát hành lại, vì cách đọc không đổi, chỉ ít dòng hơn.
- **akaBizApi** có cùng module `aka-agent-control` với WebApp; chưa biết bản nào đang phục vụ iOS. Hai bản đọc như nhau.
- **Agent Claude hỗ trợ chiến dịch** của CRM có bật trên production không: chưa kiểm.
- **Lý do `auto_run_steps` giảm từ 27/11:** chưa tra.
- Tài liệu này không đổi CLAUDE.md (chỉ ghi khi đã sửa xong).

## 10. Migration V714 (p2 đã apply 19:04:17 VN, p1 đã dựng xong 20:00 VN 03/12/2026)

**Kết quả p1** ([biên nhận](../migrations/snapshots/log-retention-v714/apply-receipt-p1.json)):
- **Cách chạy:** job pg_cron một lần (mục "Hai cách chạy p1" bên dưới), vì không có mật khẩu DB cho `psql`.
- **Mốc:**
  - 19:55:07 role `postgres` tạm `statement_timeout = 0`, đặt job 145;
  - 19:55:09 phiên của job bắt đầu tạo chỉ mục (4 parallel worker);
  - 19:55:11,9 trả `statement_timeout` về như cũ và tắt job. Khoảng hở 4,8 giây; trong khoảng đó chỉ có phiên của job mở;
  - 20:00:47 chỉ mục hợp lệ, phiên đã thoát; sau đó xoá job, ghi sổ.
- **Sổ migration:** `20261203125507 / migration_v714_log_retention_p1_index`; md5 trong sổ = md5 file `5ef5cc8b…`.
- **Kiểm sau:**
  - định nghĩa đúng, `indisvalid` / `indisready` / `indislive` đều true, 186 MB;
  - role `postgres` chỉ còn `search_path` như trước, phiên mới có `statement_timeout` 120000 (file cấu hình);
  - job `aka-v714-p1-index` đã xoá; job 144 vẫn bật, công tắc vẫn tắt.
- **Sức khoẻ:** 7 lỗi 500 (RPC Desktop quá 3 giây) trong lần đọc đầu, 0 lỗi 503, phút sau đó như trước (mục 5.1).
- pg_cron ghi lượt chạy là `failed` / `job canceled` vì job bị tắt khi đang chạy; câu lệnh vẫn chạy tới xong (xem dưới).

**Kết quả apply p2** ([biên nhận](../migrations/snapshots/log-retention-v714/apply-receipt.json)):
- **Cách chạy:** `supabase db query --linked -f`, một giao dịch; kiểm trước / sau trong file đều qua.
- **Sổ migration:** `20261203120417 / migration_v714_log_retention_p2_procedure`; md5 trong sổ = md5 file `2156e843…`.
- **Kiểm lại độc lập:**
  - 6 hàm / thủ tục có md5 khớp bản đã kiểm cục bộ;
  - không role app nào chạy được;
  - 2 bảng bật RLS, 0 dòng;
  - đủ 10 thiết lập, `log_retention.enabled = false`;
  - job 144 `aka-agent-log-retention` `*/5 19-21 * * *` đang bật;
  - hàm đo WAL chưa archive trả 15,7 MB (archive theo kịp).
- **Phút apply:** API ~15 nghìn request / phút, 0 lỗi 5xx / 503; log Postgres 0 ERROR.
- **Hiện trạng:** job chạy 02:00–04:55 VN nhưng thoát ngay vì công tắc tắt; chưa xoá dòng nào. Chỉ mục p1 đã có từ 20:00 VN 03/12.
- **Cập nhật 20:40 VN 03/12:** công tắc đã bật với trần nhỏ (mục 8, [biên nhận](../migrations/snapshots/log-retention-v714/enable-receipt.json));
  lượt xoá thật đầu tiên 02:00 VN 04/12.
- **Cập nhật 09:57 VN 04/12:** đêm đầu ổn (kết quả bên dưới), trần trả về mặc định
  ([biên nhận](../migrations/snapshots/log-retention-v714/caps-default-receipt.json)).

**Kết quả dry-run** (anh: "Chạy dry-run"; [biên nhận](../migrations/snapshots/log-retention-v714/dryrun-receipt.json)):
- **Cách chạy:** gọi `CALL private.aka_agent_log_retention_run(80000, true)` qua `supabase db query --linked`, một lượt mỗi lần gọi,
  85 lượt từ 20:12:46 tới 20:29:47 VN. Lượt 52 đứt kết nối mạng giữa máy và API Supabase sau khi lượt trên DB đã chạy xong
  (sổ ghi đủ, không lượt nào treo, khoá đã nhả); chạy tiếp từ lượt 53. `COMMIT` trong thủ tục chạy được khi gọi qua CLI
  (thử trước bằng một khối `DO` có `COMMIT`).
- **Số đếm (đúng từng dòng):**

| Bảng | Mốc thời gian | Mốc id | Dòng trước mốc | Sẽ xoá | Giữ vì còn sự kiện | Ước ở mục 3 |
|---|---|---|---|---|---|---|
| `auto_run_steps` (60 ngày) | trước 04/10/2026 20:29 VN | 26.176.684 | 26.175.448 | **25.526.900** | 648.548 | ~24,9 triệu |
| `auto_runs` (90 ngày) | trước 04/09/2026 20:29 VN | 692.014 | 691.830 | **602.259** | 89.571 | ~0,4 triệu |
| `auto_campaign_logs` (90 ngày) | trước 04/09/2026 20:29 VN | 0 | 0 | **0** | — | 0 |

- **Dung lượng sẽ trống trong file** (số ước ở mục 3 nhân theo số dòng thật; chưa trả cho ổ): khoảng 20 GB của `auto_run_steps`,
  2,4 GB của `auto_runs`. WAL đợt đầu khoảng 15–20 GB, chừng 3 đêm với trần mặc định (mục 4.4).
- **Thời gian trên DB:** phần đếm của các lô hết 48,7 giây (`auto_run_steps`) và 10,0 giây (`auto_runs`); phần còn lại là nghỉ 100 ms giữa
  các lô. Dry-run chỉ đọc chỉ mục nên rất nhẹ: API 13:12–13:30 UTC 0 lỗi 5xx / 503, p50 49–51 ms, p99 116–133 ms (như trước).
- **Đếm lại từ đầu:** con trỏ dry-run cộng dồn qua các lượt; muốn đếm lại thì
  `DELETE FROM private.aka_agent_log_retention_state WHERE step LIKE 'dry\_%';` rồi gọi lại.

**Kết quả đêm đầu 04/12/2026, trần nhỏ** (kiểm 09:50 VN, chỉ đọc; [biên nhận](../migrations/snapshots/log-retention-v714/night1-receipt.json)):
- **Job 144:** 36/36 lượt thành công 02:00–04:55 VN, mỗi lượt 2,2–6,2 giây (ngân sách 80 giây); không lượt nào dừng vì hết giờ / WAL.
- **Đã xoá:**

| Bảng | Đã xoá | Mỗi lượt | WAL | Con trỏ sau đêm |
|---|---:|---|---:|---|
| `auto_run_steps` | 1.891.730 | 50.000–54.880 (chạm trần), xoá 0,8–4,1 giây | 619 MB (343 byte/dòng) | id 1.990.000, dữ liệu tới 11/07/2026 |
| `auto_runs` | 67.534 | 476–3.013 (đi theo con trỏ bước) | 287 MB (4,45 KB/dòng) | id 88.612, tới 10/07/2026 |
| `auto_campaign_logs` | 0 | — | — | chưa có dòng quá 90 ngày |

- `auto_campaign_run_events`: 0 dòng bị xoá.
- **Ảnh hưởng (so đêm 03/12 cùng giờ):**
  - API 1,13 triệu request, 1 lỗi 5xx (đêm trước 1), 0 lỗi 503, p50 45–46 ms (43–44), p99 106–112 ms (109–117);
    10 giây đầu mỗi mốc 5 phút (lúc job chạy) có 3 request quá 1 giây cả đêm;
  - Postgres: lỗi như đêm trước (106 "permission denied" của app cũ, 2 câu quá giờ ngoài lúc job chạy), 0 chờ khoá quá 1 giây, 0 deadlock;
  - checkpoint ghi ~4,9 GB (đêm trước ~2,0 GB); các job pg_cron khác thành công, thời gian như cũ;
  - WAL chưa archive lúc kiểm 14 MB; autovacuum chưa chạy (`auto_run_steps` 3,79 triệu dòng chết, ngưỡng ~16 triệu).
- **Còn quá hạn:** ~23,8 triệu bước (thêm ~0,8–0,9 triệu / ngày trong 2 tuần tới, rồi ~1 triệu), ~540 nghìn lượt (thêm ~41 nghìn / ngày),
  0 dòng lịch sử chạy (tới 14/01/2027). Ước số đêm: trần nhỏ ~23, 150.000 / 25.000 ~6, mặc định ~3.

Số V714 lấy sau V713 (sổ migration production và `dev_3` ngày 03/12/2026, không PR mở nào dùng số này).

| File | Việc | Chạy bằng |
|---|---|---|
| `migrations/migration_v714_log_retention_p1_index.sql` | Tạo chỉ mục `idx_campaign_run_events_run_step` `CONCURRENTLY`, có kiểm trước / sau | `psql` (cần mật khẩu DB), hoặc job pg_cron một lần như dưới |
| `migrations/snapshots/log-retention-v714/p1-cron-1-start.sql`, `p1-cron-2-restore.sql`, `p1-cron-emergency-restore.sql` | Chạy p1 không cần mật khẩu: kiểm trước, tạm bỏ `statement_timeout` của role `postgres`, đặt job pg_cron chạy câu tạo chỉ mục; thấy job bắt đầu thì trả `statement_timeout` về như cũ và tắt job | `supabase db query --linked -f …`, hai file liền nhau |
| `migrations/migration_v714_log_retention_p2_procedure.sql` | Bảng con trỏ + bảng tóm tắt, 5 hàm phụ, thủ tục, 10 thiết lập (công tắc **tắt**), job pg_cron; kiểm trước / sau (md5 thân hàm, quyền, thiết lập, job) | một giao dịch: `supabase db query --linked -f …` hoặc `psql -f …` |
| `migrations/rollback_v714_log_retention_p2_procedure.sql` | Gỡ p2 (dòng đã xoá không lấy lại được) | như p2 |
| `migrations/rollback_v714_log_retention_p1_index.sql` | Gỡ chỉ mục, kể cả khi lệnh dựng bị ngắt để lại INVALID | `psql` |
| `scripts/log-retention-bench/v714-smoke.sh` (+ `v714-setup.sql`, `v714-checks.sql`) | 30 ca kiểm trên Postgres 17 cục bộ | `bash` |

**Khác bản mẫu ở mục 6:**
- chỉ 3 bảng đã chốt, không có quét bám (vì sự kiện không bị xoá);
- ngưỡng WAL đo theo phần **chưa archive** (`pg_stat_archiver`, ai cũng đọc được), thay cho `pg_ls_waldir()` (chưa chắc có quyền trong pg_cron);
- số ngày ≤ 0 là không xoá bảng đó, 1–6 tính là 7 (gõ nhầm không xoá dữ liệu mới);
- dry-run chạy được khi công tắc tắt, dùng con trỏ riêng `dry_*`, cộng dồn qua nhiều lượt;
- mỗi lượt ghi một dòng vào `private.aka_agent_log_retention_runs` (giữ 60 ngày);
- mỗi lô đặt `lock_timeout` 5 giây.

**Vì sao p1 không chạy thẳng qua CLI / SQL Editor:**
- Phiên qua Management API (`supabase db query --linked`, SQL Editor) và phiên của job pg_cron đều có `statement_timeout` 2 phút,
  lấy từ file cấu hình server (đọc `pg_settings` ngày 03/12).
- Không đặt lại được trong cùng request: CLI gửi cả chuỗi lệnh trong **một** giao dịch (thử 03/12: `SET LOCAL` ở câu trước còn hiệu lực
  ở câu sau, `application_name` = `mgmt-api`), mà `CREATE INDEX CONCURRENTLY` không chạy trong khối giao dịch.
- Lệnh dựng phải đọc heap 18 GB hai lần, ước 3–15 phút.

**Hai cách chạy p1:**
- **`psql`:** `psql -f` gửi từng câu, nên file đặt được `SET statement_timeout = 0` trước. Cần mật khẩu DB của project (Project Settings →
  Database; Supabase không cho xem lại, chỉ cho đặt lại). Lần thử 03/12 báo sai mật khẩu.
- **Job pg_cron một lần, không cần mật khẩu (đã dùng 03/12, anh chốt "Làm cách job"):**
  1. `p1-cron-1-start.sql`, một giao dịch: kiểm trước như file p1, kiểm role `postgres` chưa có `statement_timeout` riêng,
     `ALTER ROLE postgres SET statement_timeout = 0`, `cron.schedule('aka-v714-p1-index', '1 seconds', 'CREATE INDEX CONCURRENTLY …')`.
     Thiết lập theo role chỉ áp cho phiên **mới** mở sau lúc commit; pg_cron ở đây (`cron.use_background_workers = off`) mở một phiên mới
     cho mỗi lượt, nên phiên của job không bị cắt sau 2 phút.
  2. `p1-cron-2-restore.sql`, chạy ngay sau: chờ tới khi thấy phiên của job đang chạy câu tạo chỉ mục (tối đa ~25 giây), rồi
     `ALTER ROLE postgres RESET statement_timeout` và `cron.alter_job(…, active := false)`.
  3. Dựng xong thì `cron.unschedule('aka-v714-p1-index')`, ghi sổ. Bước 2 hỏng thì chạy `p1-cron-emergency-restore.sql`.
  - Kiểm cục bộ (PG17, pg_cron giả; `SOCK_PARENT=<thư mục đường ngắn> bash scripts/log-retention-bench/p1-cron-local-test.sh`): 20 ca đạt,
    gồm phiên mới mở trong khoảng đó có `statement_timeout` 0, phiên mở sau bước 2 về 2 phút,
    bước 2 vẫn trả cấu hình khi job không chạy hoặc báo lỗi, kiểm trước chặn khi đã có chỉ mục / job / role có timeout riêng.
  - **Tắt job (`active := false`) khi lượt đang chạy:** pg_cron ghi lượt đó `failed` / `job canceled` và bỏ kết nối của nó, nhưng **không**
    huỷ câu lệnh: Postgres không kiểm kết nối khi đang chạy câu (`client_connection_check_interval` = 0), nên câu tạo chỉ mục chạy tới xong.
    Lần sau muốn giữ bản ghi lượt chạy đúng thì đổi lịch job sang một mốc không lặp thay vì tắt.

**Thứ tự apply** (mỗi bước anh nói "làm"):

1. **p1**, trong khung 02:00–05:00 VN:
   ```bash
   psql "<chuỗi kết nối akachat>" -v ON_ERROR_STOP=1 -f migrations/migration_v714_log_retention_p1_index.sql
   ```
   Hỏng giữa chừng thì chạy `rollback_v714_log_retention_p1_index.sql` (cũng bằng `psql`) rồi chạy lại.
2. **p2**: `supabase db query --linked --workdir <checkout đã supabase link> -f migrations/migration_v714_log_retention_p2_procedure.sql`.
   Hỏng ở bước kiểm nào thì cả giao dịch tự huỷ.
3. **Ghi sổ** từng phần sau khi xong, theo mẫu V712 (`statements` là nguyên nội dung file, so md5 sau khi ghi):
   ```sql
   INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
   SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS'), 'migration_v714_log_retention_p2_procedure', ARRAY[$v714$<nội dung file>$v714$]
    WHERE NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v714_log_retention_p2_procedure')
      AND to_regprocedure('private.aka_agent_log_retention_run(integer,boolean)') IS NOT NULL;
   ```
   p1 tương tự với tên `migration_v714_log_retention_p1_index` và điều kiện chỉ mục hợp lệ.
4. **Dry-run** (đếm, không xoá; chạy được khi công tắc tắt):
   - gọi `CALL private.aka_agent_log_retention_run(80000, true);` nhiều lần tới khi `dry_steps`, `dry_runs`, `dry_logs` đều `caughtUp`;
   - xem kết quả: `SELECT step, last_result FROM private.aka_agent_log_retention_state WHERE step LIKE 'dry\_%';`
   - so với mục 3: khoảng 24,9 triệu bước, 0,4 triệu lượt, 0 log.
5. **Một lượt chạy tay ban đêm:**
   - hạ trần (ví dụ `log_retention.steps.max_rows` = 50000) và bật công tắc;
   - gọi `CALL private.aka_agent_log_retention_run(80000, false);` một lần, đo hiệu `pg_stat_wal` và thời gian;
   - tắt công tắc, trả trần về 300000.
6. **Bật:** `UPDATE public.auto_system_settings SET value = 'true', updated_at = now() WHERE key = 'log_retention.enabled';`
   - **Tắt** bằng đúng câu đó với `'false'`; có hiệu lực từ lượt sau.
7. **Theo dõi:**
   - `SELECT started_at, finished_at, stop_reason, result FROM private.aka_agent_log_retention_runs ORDER BY id DESC LIMIT 20;`
   - `cron.job_run_details` của job `aka-agent-log-retention`;
   - cùng các mục ở 4.5.

**Đổi số ngày, trần, nghỉ giữa lô:** `UPDATE public.auto_system_settings SET value = … WHERE key = 'log_retention.<…>'`, không cần migration.
Có 10 khoá:
- `enabled`;
- `steps.days`, `runs.days`, `logs.days`;
- `steps.max_rows`, `runs.max_rows`, `logs.max_rows`;
- `pause_ms`, `wal_backlog_limit_mb`, `dependency_margin_hours`.

**Kiểm cục bộ** (`SOCK_PARENT=/private/tmp/claude-501 bash scripts/log-retention-bench/v714-smoke.sh <thư mục>`): **30 ca đạt.**
Bài kiểm giả lập phần Supabase: các role có cấp quyền mặc định rộng nhất, sổ migration, `cron.job` / `cron.schedule`, archive bật.
- **Apply:**
  - p1 / p2 apply được và tự kiểm sau (md5, quyền, thiết lập, job);
  - chạy lại p1 / p2 thì bị chặn;
  - gỡ p2 / p1 sạch rồi apply lại được;
  - sổ migration có tên thì chặn p2.
- **Quyền:** `anon`, `authenticated`, `service_role`, `aka_agent_*` không chạy được thủ tục / hàm, không đọc được bảng trạng thái.
- **Công tắc:** tắt thì lượt thật không làm gì và không ghi gì.
- **Dry-run:** chạy được khi tắt, cộng dồn qua 60 lượt nhỏ, đếm khớp, không xoá gì.
- **Bật, 600 lượt nhỏ tới khi bắt kịp:**
  - `auto_campaign_run_events`, `ai_log`, lỗi Zalo, nhật ký cron giữ nguyên từng dòng;
  - sự kiện không bị UPDATE (so `xmin`);
  - bước quá 60 ngày không còn sự kiện trỏ tới đã xoá, bước có sự kiện được giữ, số xoá khớp dry-run;
  - lượt quá 90 ngày không còn bước / sự kiện đã xoá;
  - dòng còn hạn giữ nguyên; bảng tóm tắt có dòng.
- **Thiết lập và tự bảo vệ:**
  - 0 ngày thì bỏ qua bảng; 3 ngày tính là 7;
  - thiếu chỉ mục thì bỏ qua bước dọn `auto_run_steps`;
  - WAL chưa archive vượt ngưỡng thì dừng trước lô đầu;
  - `statement_timeout` cắt cả câu `CALL` nhưng lô đã COMMIT vẫn giữ;
  - hai lượt cùng lúc thì lượt sau thoát.

**Chưa kiểm được ở cục bộ:**
- pg_cron và Management API thật của Supabase: `supabase db query --linked -f` với file nhiều câu có `BEGIN` / `COMMIT` (V517 cũng apply kiểu một giao dịch);
- thời gian dựng chỉ mục ở cỡ thật;
- thời gian và WAL thật trên production (đã đo đêm 04/12, xem kết quả đêm đầu ở trên).
