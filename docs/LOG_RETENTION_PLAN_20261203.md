# Giữ dữ liệu cho 7 bảng log chưa có job dọn — phương án (03/12/2026)

> **Trạng thái: phương án, chưa code, chưa DDL, chưa xoá dữ liệu.** Mọi số đo là câu chỉ đọc trên akachat
> (`cgjbsmqtfhqvttudyjzq`) ngày 03/12/2026, 16:55–17:40 VN, chạy tuần tự bằng `supabase db query --linked`.
> Code đọc trên nhánh đã commit: akaAgent `origin/dev_3` @ `57a31f46`, akaAgentWebApp `origin/dev_1` @ `dde79a56`,
> akaAgentChatApi `origin/dev` @ `e66a9d2`, SqlServerDashboard (CRM) `origin/dev` @ `3723b103`, akaBizApi `origin/dev` @ `6071419`.
> "GB" trong tài liệu là đơn vị của `pg_size_pretty` (1 GB = 1024³ byte). Câu hỏi cần anh chốt ở [mục 7](#7-câu-hỏi-cho-anh).

## Tóm tắt

- 7 bảng chiếm **166,0 / 480,8 GB (34,5%)** của DB. Không job pg_cron, view, trigger hay code nào xoá dòng cũ của chúng
  (đã quét `cron.job`, `pg_proc`, `pg_views`, `pg_trigger` và 13 repo).
- Tốc độ tăng 7 ngày gần nhất (27/11–02/12) của cả 7 bảng là **~0,94 GB/ngày**, khoảng 1/5 mức tăng chung của DB.
  `auto_run_steps` nay tăng **0,35 GB/ngày** chứ không còn ~1,1 GB/ngày: từ 27/11 số dòng giảm ~35% và mỗi dòng nhỏ đi ~55%
  (chưa tra lý do).
- Đề xuất giữ: `auto_run_steps` 30 ngày, `auto_campaign_run_events` 90 ngày (giữ riêng thẻ nhóm tìm được), `auto_runs` 60 ngày,
  `ai_log` 30 ngày, `auto_campaign_logs` 60 ngày, `auto_zalo_api_error_logs` 90 ngày, `cron.job_run_details` 14 ngày.
  Đợt đầu xoá được khoảng **80 GB** dữ liệu (~72 triệu dòng). Sau đó dữ liệu sống của 7 bảng ổn định quanh **~45 GB**.
- **DELETE không trả đĩa cho hệ điều hành.** Nó làm 7 bảng ngừng phình, chỗ trống trong file được chính các bảng đó dùng lại.
  Muốn các bảng khác (`messages`, `chat_zalo_message`…) dùng được chỗ này thì phải `pg_repack` từng bảng sau khi dọn ([mục 6](#6-dung-lượng-trả-lại)).
- Điều kiện trước bắt buộc: chỉ mục cho `auto_campaign_run_events.run_step_id`, tạo `CONCURRENTLY` ngoài pg_cron, hoặc bỏ khoá ngoại này.
  `auto_runs.workflow_id` **không có khoá ngoại** (đã kiểm `pg_constraint`).
- Cách xoá: một thủ tục gọi bằng pg_cron, COMMIT sau mỗi lô, xoá theo khoảng `id` với con trỏ lưu lại, tự dừng trước 80 giây
  (trần 120 giây). Đợt đầu chạy mỗi 5 phút từ 00:05 tới 05:55 VN, xong trong khoảng **3–5 đêm**.
  WAL đợt đầu ước **32–52 GB**, khoảng 10 GB mỗi đêm; nền hiện tại trung bình 82 GB/ngày.

## 1. Số đo ngày 03/12/2026

| Bảng | Tổng | Heap | TOAST | Chỉ mục | Dòng | Dòng cũ nhất | Dòng/ngày (27/11–02/12) | GB/ngày |
|---|---:|---:|---:|---:|---:|---|---:|---:|
| `auto_run_steps` | 83,9 | 51,8 | 20,1 | 12,0 | 82,05 tr | 07/05 | 596 nghìn | 0,35 |
| `auto_campaign_run_events` | 28,0 | 17,9 | 3,1 | 7,0 | 25,21 tr | 05/06 | 48 nghìn | 0,09 |
| `auto_runs` | 25,9 | 10,4 | 14,4 | 1,0 | 8,07 tr | 07/05 | 32 nghìn | 0,09 |
| `ai_log` | 10,8 | 3,0 | 7,5 | 0,2 | 2,13 tr | 08/06 | 27 nghìn | 0,17 |
| `auto_campaign_logs` | 9,9 | 7,1 | 0 | 2,8 | 39,27 tr | 16/10 | 928 nghìn | 0,23 |
| `auto_zalo_api_error_logs` | 6,2 | 4,6 | 1,1 | 0,4 | 2,66 tr | 10/06 | 2,2 nghìn ¹ | 0,004 |
| `cron.job_run_details` | 1,3 | 1,2 | 0 | 0,1 | 3,15 tr | 28/01 | 44 nghìn | 0,01 |
| **Cộng** | **166,0** | | | | | | | **0,94** |

¹ Ngày 26/11 (giờ VN) bảng không nhận dòng nào, từ 27/11 chỉ ~2 nghìn/ngày, trong khi tháng 11 trước đó khoảng 45 nghìn/ngày.
Khớp với lỗi quyền sequence `auto_zalo_api_error_logs_id_seq` từ 25/11 (chưa sửa). Khi sửa xong, bảng sẽ tăng lại khoảng 0,1 GB/ngày.

**Phần cũ hơn N ngày** (tỉ lệ dòng · GB gồm heap + TOAST + phần chỉ mục tương ứng):

| Bảng | > 14 | > 30 | > 60 | > 90 | > 120 | > 180 |
|---|---|---|---|---|---|---|
| `auto_run_steps` | 86% · 75,0 | 65% · 54,7 | 32% · 23,6 | 14% · 7,7 | 6% · 2,9 | 0,2% · 0,1 |
| `auto_campaign_run_events` | 96% · 25,6 | 93% · 23,9 | 84% · 19,6 | 51% · 11,5 | 21% · 4,9 | 0 |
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

## 2. Ai đọc, đọc lùi bao xa

Không có view hay job cron nào đọc 7 bảng. Hàm DB có đọc (thân lấy bằng `pg_get_functiondef`, md5 ngày 03/12 ghi trong ngoặc):
`private.campaign_log_page` (`9df075f3…`), `private.campaign_log_legacy` (`453c9f8a…`),
`aka_agent_campaign_diagnostics_evidence` (`d6a98a3e…`), `aka_agent_control_desktop_activity` (`6030f0d9…`),
`aka_agent_engine_trace_v1` (`c021bc39…`), `aka_agent_get_data_group_panel` (`66dedeb5…`), `aka_agent_admin_cron` (`56a86a47…`),
`aka_dashboard_cron_jobs` (`30314052…`), và 7 hàm CRM đọc `ai_log` (`fn_*`).
`aka_agent_engine_error_watch_tick_v1` không đọc bảng nào trong 7 bảng.

### 2.1 `auto_run_steps` — đề xuất 30 ngày

- **Desktop, trợ lý AI của chiến dịch (khách thấy):** lấy bước lỗi của hôm nay. Hôm nay trống thì lấy bản mới nhất, không giới hạn ngày
  (`src/main/data/repositories/runV2Repository.ts:174-179`, `:271-272`, gọi từ `src/main/ipc/handlers/aiHandlers.ts:343`).
- **WebApp và akaBizApi, ngữ cảnh trợ lý** (`GET /campaigns/:id/assistant-context`): cùng cách đọc, tối đa N×10 bước
  (WebApp `apps/api/src/modules/aka-agent-control/aka-agent-control.assistant.ts:221-283`; akaBizApi cùng file `:229`, `:276`).
- **CRM, công cụ `get_run_steps` của agent Claude hỗ trợ chiến dịch:** đọc theo mã lượt lấy từ sự kiện
  (`server/services/campaign-support-claude-host.ts:181,196`). Chỉ chạy khi `CAMPAIGN_SUPPORT_CLAUDE_AGENT_ENABLED=true` và không chạy trên Vercel.
- **`aka_agent_engine_trace_v1`:** tối đa 300 bước mỗi lượt. Hàm đi từ các bảng engine, mà các bảng này đã tự dọn sau 30 ngày (job 116, V517),
  nên trên thực tế chỉ với tới ~30 ngày.
- **Script điều tra:** `scripts/engine-v2-facebook/export-replay.cjs:20,87` mặc định 3 ngày (tối đa 7; 30 ngày khi dùng `--ids`),
  `v658-replay.cjs` 8 ngày, `v709-search-check-report.sql` 24 giờ.
- **Ghi:** Desktop / App Server INSERT ở `src/main/v2/runtime/workflowEngine.ts:355` và UPDATE khi bước xong ở `:462`, `:487`
  (vài giây tới vài phút sau). Không chỗ nào sửa dòng cũ.

Không màn hình nào cần bước cũ hơn vài tuần. Mốc 30 ngày khớp với mốc dọn của bảng engine.

### 2.2 `auto_campaign_run_events` — đề xuất 90 ngày, giữ riêng thẻ nhóm

- **iOS, Lịch sử chạy → "Các lượt chạy"** (`GET /campaigns/:id/run-history`): 100 sự kiện `is_user_visible` mới nhất,
  không có nút tải thêm, không giới hạn ngày (WebApp `aka-agent-control.repository.ts:2098-2105`, `apps/mobile/.../RunLog.tsx:86-108`).
  Chiến dịch không còn sự kiện nào thì lấy từ `auto_runs` (`:2117-2122`). akaBizApi có bản giống hệt (`repository.ts:1447`, `:1466`).
- **Thẻ nhóm Facebook tìm được bằng search** (`event_type = 'extract_facebook_group_data'`):
  - Web, tab "Kết quả tìm được" (`apps/api/.../foundFacebookGroupCards.ts:74-81`, đọc toàn lịch sử, tối đa 60.000 dòng).
  - Desktop, xuất Excel "Data tìm được" (`src/main/services/foundFacebookGroupCardService.ts:11-21`).

  Khối `fb_collect_search_groups` (id 2723 và bản engine 2909) **chưa gửi `cardVersion`** (kiểm `auto_blocks.code` ngày 03/12;
  xem thêm `src/shared/facebookSearchGroupCard.ts:173`). Vì vậy mọi nhóm tìm được đều cần các sự kiện này để hiện số bài,
  trạng thái tham gia và số bạn bè. Xoá chúng thì các cột đó để trống với nhóm tìm được trước mốc.
  Loại này chiếm khoảng 2,9% số dòng và 4,9% dung lượng bảng.
- **Desktop, các tab log của chiến dịch:**
  - Ảnh chụp lỗi: 500 ảnh mới nhất (`src/renderer/src/components/CampaignPanels/CampaignPanel.tsx:2267-2273`).
  - "Log tìm data" và "Log tìm bài": 500 sự kiện **cũ nhất** (`:2276-2288`, thứ tự tăng ở `campaignRunEventRepository.ts:103-106`).
    Sau khi dọn, hai tab này hiện 500 dòng cũ nhất còn lại. Không lỗi, nhưng nội dung khác.
- **Desktop, chẩn đoán ảnh lỗi:** chỉ đọc lượt đang chạy (`src/main/services/campaignScheduler.ts:12321-12330`).
- **CRM** (thiếu dòng thì ít tín hiệu hơn, không báo lỗi):
  - **Ưu tiên khách hết hạn** (cron `expired_priority`): đếm số ngày có dùng app trong **90 ngày trước ngày hết hạn**, với khách đã hết hạn
    **≥ 30 ngày**, từ năm 2025 (`server/services/expired-priority-policy.ts:7-9`, `:230-235`; `expired-priority-data.ts:645-652`).
    Giữ 90 ngày thì khách hết hạn cách đây 30 ngày mất 30/90 ngày tín hiệu, khách hết hạn 60 ngày mất 60/90 ngày.
  - Gia hạn `usage-summary`: mặc định 60 ngày (`server/services/agent-data/renewal.ts:99,115`).
  - Dùng thử: từ ngày bắt đầu tới hết hạn + 14 ngày (`agent-data/trial.ts:196-197`).
  - Agent OD: tối đa 180 ngày (`server/services/agent-od-data.ts:743,765`).
  - Trợ lý aka và agent hỗ trợ: N dòng mới nhất (`campaign-context.ts:530`, `agent-platform/connectors/history.ts:132`).
- **Ghi:** Desktop INSERT ở `campaignScheduler.ts:13621`, `:17761`, `:19109`, `:19575` và `src/main/ipc/handlers/v2Handlers.ts:127`.
  Không sửa dòng cũ.

Đo mẫu 30.000 dòng: **100% dòng có `run_step_id` và `run_id`**, trung bình 8–50 sự kiện mỗi bước. Điều này quyết định cách xoá ở mục 4.

### 2.3 `auto_runs` — đề xuất 60 ngày

- **iOS, lịch sử chạy:** dùng `auto_runs` khi chiến dịch không có sự kiện, phân trang toàn bộ (WebApp `repository.ts:2117-2122`, akaBizApi `:1466`).
- **"Nhóm data":** `aka_agent_get_data_group_panel` đếm `count(*)` mọi lượt của các chiến dịch trong nhóm.
  Desktop hiện ở `src/renderer/src/components/DataScan/DataGroupManagerModal.tsx:2503` (qua `dataGroupRepository.ts:906`),
  Web ở `/data/v2/groups/:groupId/panel`. **Con số "lần chạy chiến dịch" sẽ giảm** về số lượt còn giữ.
- **Trợ lý AI** (Desktop, Web, akaBizApi): lượt lỗi hoặc huỷ của hôm nay; không có thì 30 lượt mới nhất (`runV2Repository.ts:150`, `:204`, `:271-272`).
- **CRM:** Trợ lý aka lấy 100 lượt mới nhất (`campaign-context.ts:511`); agent Claude đọc theo mã lượt.
- **Engine trace:** khoảng 30 ngày (như mục 2.1).
- **Ghi:** INSERT ở `workflowEngine.ts:205`, UPDATE một lần khi lượt xong ở `:307`.

### 2.4 `ai_log` — đề xuất 30 ngày

- **Ghi:**
  - Desktop: mỗi lượt gọi AI (`src/main/data/repositories/aiRepository.ts:195`).
  - WebApp API: `aka-agent-control.utilities.ts:722`. akaBizApi: `utilities.ts:458`.
  - ChatApi: `packages/database/src/campaignAiRepository.ts:122`, `messageGomAgentRepository.ts:1269`.
  - CRM: các job khách quan tâm và hot-followup.
- **Đọc lại:**
  - CRM "khách quan tâm" đọc theo `ai_log_id` đã lưu khi chốt CRM, **trong vòng ~24 giờ**; quá 1 ngày thì ca thành `stale_interest`
    (`server/services/crm-interest-service.ts:272`, `crm-interest-policy.ts:415-416`).
  - Hàm DB giới thiệu Zalo chỉ xét tin trong 7 ngày (`fn_zalo_chat_referral_candidates_v1`; job 77 đã tắt).
  - Ưu đãi sinh nhật đọc theo id ngay trong cùng việc (`fn_birthday_offer_authorize_send_v1`; job 80 đã tắt).
  - Follow-up đọc theo ngày (`fn_chat_followup_insert_verified_v2`; job 67 đã tắt).
- **Điều tra:** phát lại prompt theo khoảng id hẹp; thống kê nút AI của form (đọc lùi khoảng 1 tháng);
  `scripts/fb-ai-filter/e2e/sample-real.cjs:10-31` lấy mẫu ngẫu nhiên từ id 300000.
- Không màn hình khách nào đọc.

### 2.5 `auto_campaign_logs` — đề xuất 60 ngày

- **Khách thấy toàn bộ lịch sử,** qua `private.campaign_log_page` (con trỏ theo id, không giới hạn ngày):
  - Web, tab "Lịch sử chạy": nút "Tải lịch sử cũ hơn" lùi tới dòng đầu, không chọn ngày (`apps/web/src/features/CampaignRunHistoryView.tsx:120`).
  - Desktop, tab Run log: 100 dòng mới nhất rồi lật trang về trước (`src/shared/campaignHistory.ts:31`, `desktopUiRepository.ts:197`).
- **Hỏi đáp AI** (agent worker): lật trang không giới hạn (`apps/api/src/modules/agent-worker/agentWorkerCampaignData.ts:352`).
- **Đọc ít dòng gần nhất:**
  - iOS "Ghi chú chạy" và Desktop bản cũ: `campaign_log_legacy`, 2.000 dòng hoặc 256 KiB mới nhất.
  - Chẩn đoán: 30 dòng mới nhất.
  - Tiến trình (`desktop_activity`): chiến dịch hoạt động trong 30 phút gần nhất.
- **Script:** `scripts/engine-v2-stuck-accounts.cjs:173`, `:250-261` lấy dòng log mới nhất để biết chiến dịch còn chạy,
  với cửa sổ 35 ngày cho lịch tháng.
- **Ghi:** Desktop `campaignRepository.ts:3026`, ChatApi `campaignLogRealtime.ts:170` (RPC `append_auto_campaign_log`).

Mốc 60 ngày đủ một chu kỳ lịch tháng cộng phần dư. Dòng đầu tiên (16/10) tới hạn ngày 15/12, nên trước đó chưa có gì để xoá.

### 2.6 `auto_zalo_api_error_logs` — đề xuất 90 ngày

- **Ghi:** Desktop / App Server (`zaloApiErrorLogRepository.ts:96`), ChatApi (`campaignRuntimeRepository.ts:3431`).
- **Đọc:** CRM, công cụ `get_zalo_error_logs` (`campaign-support-claude-host.ts:159`, khoảng ngày tuỳ ý, tối đa 100 dòng);
  điều tra mã lỗi Zalo thường đọc lùi vài tháng. Không màn hình khách nào đọc.
- Bảng nhỏ và có giá trị cho điều tra, nên giữ dài hơn.

### 2.7 `cron.job_run_details` — đề xuất 14 ngày

- **Desktop Admin, "Cron job Supabase":** lật trang theo `runid`, không giới hạn
  (`src/renderer/src/pages/AdminPage.tsx:16`, `src/main/data/repositories/adminRepository.ts:46` → `aka_agent_admin_cron`).
- **CRM, "Bật/tắt hệ thống > Cron job":** đọc 20.000 `runid` gần nhất, khoảng 11 giờ (`server/services/system-switches.ts:32,133` → `aka_dashboard_cron_jobs`).
- Job tuần (`weekly-staff-digest`) cần ít nhất 8 ngày để vẫn thấy lần chạy cuối.

## 3. Đề xuất số ngày giữ

| Bảng | Giữ | Giữ riêng (không xoá) | Xoá đợt đầu (dòng · GB) | Ai thấy khác | Dữ liệu sống sau ổn định |
|---|---|---|---|---|---|
| `auto_run_steps` | 30 ngày | bước còn sự kiện trỏ tới (~0,5 triệu lúc đầu) | ~53,1 tr · ~54 | không ai | ~11 GB |
| `auto_campaign_run_events` | 90 ngày | `extract_facebook_group_data` tới khi xoá chiến dịch | ~12,6 tr · ~10,9 | CRM khách hết hạn hụt tín hiệu; 2 tab log Desktop đổi nội dung | ~8 GB + thẻ nhóm |
| `auto_runs` | 60 ngày | lượt còn bước hoặc sự kiện (~0,2 triệu lúc đầu) | ~1,9 tr · ~7,3 | số "lần chạy chiến dịch" ở Nhóm data giảm | ~5 GB |
| `ai_log` | 30 ngày | 200 dòng còn nhãn intake đã nghỉ trỏ tới (mục 5.3) | ~1,34 tr · 6,7 | không ai | ~5 GB |
| `auto_campaign_logs` | 60 ngày | — | 0 (bắt đầu từ 15/12) | Lịch sử chạy Web / Desktop chỉ lùi được 60 ngày | ~14 GB |
| `auto_zalo_api_error_logs` | 90 ngày | — | ~83 nghìn · 0,2 | không ai | ~0,4 GB (~9 GB khi ghi lại bình thường) |
| `cron.job_run_details` | 14 ngày | — | ~2,6 tr · 1,2 | Admin cron chỉ lùi 14 ngày | ~0,15 GB |
| **Cộng** | | | **~72 tr · ~80** | | **~45 GB** |

Số ngày của mỗi bảng đặt trong `auto_system_settings`, giống `engine.retention_days` của V517, nên đổi được không cần migration.

## 4. Cách xoá

### 4.1 Khung chạy

- **Theo mẫu V517 đang chạy.** Job 116 `aka-agent-engine-retention` gọi `aka_agent_engine_retention_v1`: lô 1.000 dòng, ngân sách 20 giây,
  số ngày đọc từ `auto_system_settings` qua `aka_agent_engine_setting`. ChatApi có mẫu dọn tương tự
  (`packages/database/src/runtimeEventInboxRepository.ts:1330`: khoá advisory, `statement_timeout` 10 giây, `lock_timeout` 1 giây, `SKIP LOCKED`).
- **Khác V517 ở hai điểm:**
  1. Cả 7 bảng **không có chỉ mục bắt đầu bằng cột thời gian**, trừ `ai_log.created_at`.
     Vì vậy phải xoá theo khoảng `id`. Mốc `id` của mỗi bảng tìm bằng tìm nhị phân trên khoá chính (~27 lần đọc chỉ mục, dưới 1 giây).
     Cột thời gian dùng: `auto_run_steps.started_at`, `cron.job_run_details.start_time`, các bảng khác `created_at`.
  2. **Mỗi lô COMMIT riêng,** để giao dịch ngắn và WAL được ghi ra đều.
- **Dạng thủ tục:** một `PROCEDURE` trong schema `private`, gọi bằng `CALL` từ pg_cron (job 132 đã dùng `CALL`).
  Thủ tục phải là `SECURITY INVOKER` và không có mệnh đề `SET`, vì Postgres cấm thủ tục `SECURITY DEFINER` hoặc có `SET` gọi COMMIT.
  pg_cron chạy bằng `postgres`, là chủ 6 bảng `public` và có quyền DELETE trên `cron.job_run_details`.
- **Con trỏ lưu lại:** mỗi bảng có một dòng `next_id` trong bảng trạng thái mới, ví dụ `private.aka_agent_log_retention_state`.
  Không dùng `min(id)` mỗi lượt: trước khi VACUUM chạy, đầu khoá chính toàn mục chết, nên mỗi lần lấy `min(id)` phải bước qua hàng chục triệu mục.
- **Công tắc:** `log_retention.enabled`, mặc định tắt. Ngoài ra số ngày mỗi bảng, số dòng tối đa mỗi lượt, ngân sách thời gian,
  và chế độ chỉ đếm (dry-run) để báo số dòng sẽ xoá mà không xoá.
- **Một lượt (`CALL`):**
  1. `pg_try_advisory_lock`; không lấy được thì thoát.
  2. Với từng bảng theo thứ tự ở 4.2:
     - Tính mốc `id`.
     - Lặp: `DELETE … WHERE id >= v_from AND id < least(v_from + lô, v_mốc) AND <điều kiện giữ>`, cập nhật `next_id`, COMMIT, nghỉ 0,1 giây.
     - Dừng khi tới mốc, đủ số dòng tối đa, hoặc hết ngân sách **80 giây**. Trần `statement_timeout` 120 giây tính cho cả câu `CALL`.
  3. Trước mỗi lô, nếu `pg_wal` vượt 6 GB (`pg_ls_waldir()`) thì dừng cả lượt.
  4. Trả kết quả theo từng bảng (số dòng, mốc, còn tồn hay không) để `cron.job_run_details.return_message` ghi lại.

### 4.2 Thứ tự và điều kiện giữ

Ba khoá ngoại buộc phải xoá theo thứ tự này. Nếu không, Postgres sẽ báo lỗi hoặc tự ghi đè hàng loạt (mục 5):

| Bước | Bảng | Mốc | Không xoá khi | Lô |
|---|---|---|---|---|
| 1 | `auto_campaign_run_events` | 90 ngày | `event_type = 'extract_facebook_group_data'` | 5.000 |
| 2 | `auto_run_steps` | 30 ngày | còn sự kiện trỏ tới: `EXISTS (… run_step_id = s.id)` (cần chỉ mục mới, mục 5.1) | 5.000 |
| 2b | `auto_run_steps`, quét bám | 92 ngày | như bước 2; dùng con trỏ thứ hai để nhặt các bước đã hết sự kiện | 5.000 |
| 3 | `auto_runs` | 60 ngày | còn bước (`idx_run_steps_run`) hoặc còn sự kiện (`idx_campaign_run_events_run_sequence`) | 2.000 |
| 3b | `auto_runs`, quét bám | 92 ngày | như bước 3 | 2.000 |
| 4 | `ai_log` | 30 ngày | còn `retired_customer_intake_live_20260901.aka_customer_intake_review_label` trỏ tới | 1.000 |
| 5 | `auto_campaign_logs` | 60 ngày | — | 10.000 |
| 6 | `auto_zalo_api_error_logs` | 90 ngày | — | 2.000 |
| 7 | `cron.job_run_details` | 14 ngày | — | 10.000 |

Dòng cũ không còn ai sửa (mục 2), nên lệnh xoá không tranh khoá với app. Nếu anh chọn bỏ khoá ngoại `run_step_id` (câu hỏi 5),
bước 2 bỏ điều kiện giữ và bỏ luôn bước 2b.

### 4.3 Giờ chạy

Lịch pg_cron trên production theo giờ GMT. Hồ sơ ghi 7 ngày gần nhất theo giờ VN:
- `auto_campaign_logs`: 00:00–05:00 chỉ 0,3–0,5% số dòng của ngày mỗi giờ, cao nhất 10–11 giờ (~11%/giờ).
- `auto_run_steps`: tương tự, riêng 01:00 có một đợt (4,9%).

Các job đêm cần tránh hoặc theo dõi:
- 00:00 VN: hai job reset hằng ngày.
- 01:00–04:59 VN: `aka-agent-data-report-nightly` (`*/2 18-21`, trung bình 18 giây, có lần chạm 120 giây).
- 21:00–06:57 VN: `aka-usage-report-night`.

Lịch đề xuất:
- **Đợt đầu:** `5-55/5 17-22 * * *`, tức mỗi 5 phút từ 00:05 tới 05:55 VN (66 lượt mỗi đêm).
  Mỗi lượt tối đa: bước 300 nghìn, sự kiện 100 nghìn, lượt 50 nghìn, `ai_log` 30 nghìn, log 1 triệu, lỗi Zalo 50 nghìn, cron 500 nghìn dòng.
- **Ổn định:** `37 17-22 * * *`, tức mỗi giờ lúc :37 từ 00:37 tới 05:37 VN (6 lượt). Mỗi đêm khoảng 1,8 triệu dòng.

### 4.4 WAL và thời gian

Cơ sở đo:
- **PG17.11 cục bộ,** cấu hình WAL như production: `wal_compression = zstd`, `full_page_writes = on`, `checkpoint_timeout` 300 giây.
  - Bảng giả `auto_run_steps` 2 triệu dòng: heap 714 B/dòng, TOAST 345 B/dòng, 4 chỉ mục như thật (production 678 + 263 B/dòng).
    Xoá 600 nghìn dòng theo lô 5.000, mỗi lô một giao dịch: **WAL 264 MB = 461 B/dòng ≈ 44% số byte heap + TOAST bị xoá**.
    VACUUM sau một checkpoint thêm 33 MB (55 B/dòng). Lô chậm nhất 268 ms (dữ liệu nóng).
  - Bảng giả `auto_campaign_logs` 199 B/dòng, 2 chỉ mục: xoá 1 triệu dòng theo lô 10.000 cho **WAL 113 B/dòng**, VACUUM thêm 31 MB.
- **Đọc trang cũ trên production** (`EXPLAIN ANALYZE`, chỉ đọc):
  - 50.000 dòng `auto_run_steps` tháng 9 mất 1,8 giây (8.709 trang đọc từ đĩa), tức ~27 nghìn dòng/giây.
  - 100.000 dòng `auto_campaign_logs` mất 0,21 giây.
  - 50.000 dòng `auto_campaign_run_events` mất 0,29 giây.
- **WAL nền:** trung bình 82 GB/ngày từ 28/09 (`pg_stat_wal`); 2,7 MB/s lúc 17:05 VN ngày 03/12.
  `pg_wal` 2 GB (`max_wal_size` 4 GB), không có replication slot, archive theo kịp (`pg_stat_archiver`).

Ước lượng đợt đầu:

| Bảng | Dòng | heap + TOAST | WAL (xoá + vacuum) | Thời gian / lượt (với trần ở 4.3) | Số lượt |
|---|---:|---:|---:|---|---:|
| `auto_run_steps` | ~53,1 tr | ~46 GB | 20–35 GB | 20–30 giây | ~180 |
| `auto_campaign_run_events` | ~12,6 tr | ~7,5 GB | 4–6 GB | 3–6 giây | ~126 |
| `auto_runs` | ~1,9 tr | ~7,0 GB | 4–5 GB | ~10 giây | ~40 |
| `ai_log` | ~1,34 tr | ~6,6 GB | 3–5 GB | 6–10 giây | ~45 |
| `auto_zalo_api_error_logs` | ~83 nghìn | 0,2 GB | ~0,1 GB | < 1 giây | 2 |
| `cron.job_run_details` | ~2,6 tr | 1,1 GB | ~0,4 GB | ~3 giây | 6 |
| **Cộng** | **~72 tr** | **~69 GB** | **32–52 GB** | 45–60 giây / lượt | |

Với 66 lượt mỗi đêm, phần `auto_run_steps` cần ~3 đêm, toàn bộ đợt đầu **3–5 đêm**, WAL khoảng 10 GB mỗi đêm.
Thời gian ở bảng là ước lượng, vì chưa ghi gì trên production. Lượt chạy tay đầu tiên phải đo lại bằng hiệu `pg_stat_wal` và giờ chạy (mục 5.5).

**VACUUM sau khi xoá.** autovacuum đang để `scale_factor` 0,2. Với `auto_run_steps` (82 triệu dòng), cứ ~16 triệu dòng chết thì chạy một lần,
nên trong đợt đầu sẽ chạy khoảng 3 lần. Mỗi lần đọc trọn 12 GB chỉ mục. Xem đề xuất chỉnh ở mục 5.4.

### 4.5 Theo dõi và dừng

- **Dừng:** đặt `log_retention.enabled = false`, có hiệu lực từ lượt sau. Lượt đang chạy tự dừng trước 80 giây.
- **Mỗi sáng sau đêm chạy, kiểm:**
  - `cron.job_run_details` của job này và của `aka-agent-data-report-nightly` (thời gian chạy).
  - `pg_stat_archiver` (`last_archived_time`) và cỡ `pg_ls_waldir()`.
  - `pg_stat_progress_vacuum`, `n_dead_tup`.
  - Dung lượng ổ trên Dashboard.
- **Sau đêm đầu, mở lại các màn đọc 7 bảng:** iOS "Các lượt chạy", tab "Kết quả tìm được" / "Data tìm được", số lần chạy ở Nhóm data,
  Lịch sử chạy Web / Desktop, Admin cron, Trợ lý aka bên CRM.

## 5. Điều kiện trước

### 5.1 Khoá ngoại `auto_campaign_run_events.run_step_id` (bắt buộc)

- Khoá này là `ON DELETE SET NULL` và **không có chỉ mục**. Mỗi dòng `auto_run_steps` bị xoá kéo theo một lần quét bảng sự kiện 21 GB
  (`EXPLAIN (GENERIC_PLAN)` đã đo: Parallel Seq Scan cost 1.612.467 cho mỗi dòng).
- Có chỉ mục rồi vẫn còn một vấn đề: 100% sự kiện đều trỏ tới một bước, và sự kiện được giữ 90 ngày còn bước chỉ 30 ngày.
  Nếu cứ xoá bước, Postgres sẽ UPDATE `run_step_id = NULL` trên khoảng 10 triệu dòng sự kiện, tức ghi lại ~10 GB của bảng 28 GB.
  Vì thế bước 2 giữ lại các bước còn sự kiện trỏ tới.
- **Phương án A (theo việc giao):**
  ```sql
  CREATE INDEX CONCURRENTLY idx_campaign_run_events_run_step ON public.auto_campaign_run_events (run_step_id);
  ```
  - **Cỡ ước tính 0,2–0,3 GB.** Có khử trùng lặp, khoảng 20 sự kiện mỗi bước; so với chỉ mục `event_type` cùng số dòng là 259 MB.
  - **Thời gian 5–15 phút:** đọc trọn heap 18 GB hai lần, cộng một lần sắp xếp.
  - **WAL** xấp xỉ cỡ chỉ mục.
  - **Khoá** `SHARE UPDATE EXCLUSIVE`: không chặn đọc ghi, chỉ chặn VACUUM và DDL trên bảng.
  - **Cách chạy:** không chạy được trong pg_cron (trần 120 giây) hay trong giao dịch. Chạy ban đêm từ phiên `psql`
    với `SET statement_timeout = 0`. Nếu hỏng, chỉ mục ở trạng thái INVALID: `DROP INDEX CONCURRENTLY` rồi chạy lại.
- **Phương án B:** bỏ khoá ngoại này. Không cần chỉ mục, bỏ được bước 2b, bước xoá được ngay ở mốc 30 ngày.
  - Không chỗ nào nối sự kiện sang bước qua khoá này: Desktop chỉ so giá trị trong bộ nhớ (`campaignScheduler.ts:13886`), CRM chỉ chọn cột.
  - Đổi lại, sự kiện giữ số bước đã xoá và DB không còn kiểm tính toàn vẹn của cột.

### 5.2 `auto_runs`

- **`auto_runs.workflow_id` không có khoá ngoại** (kiểm `pg_constraint` ngày 03/12). Cột chỉ có chỉ mục `idx_runs_workflow` (104 MB, 320 lượt quét),
  nên không cần làm gì.
- **Khoá ngoại trỏ vào `auto_runs`:**
  - `auto_run_steps.run_id`, `NO ACTION`, có chỉ mục: còn bước thì lệnh xoá lượt báo lỗi, cả lô hỏng. Vì vậy xoá bước trước và giữ điều kiện ở bước 3.
  - `auto_campaign_run_events.run_id`, `SET NULL`, có chỉ mục: nếu xoá lượt khi sự kiện còn, Postgres sẽ UPDATE sự kiện. Điều kiện ở bước 3 tránh việc này.
- **Khoá ngoại đi ra:** `auto_runs.campaign_input_data_id` (`NO ACTION`) chỉ ảnh hưởng khi xoá `auto_campaign_input_data`, không liên quan việc dọn này.

### 5.3 Các bảng con khác

- **Trỏ vào `ai_log`,** cả hai nằm trong schema đã nghỉ `retired_customer_intake_live_20260901`:
  - `aka_customer_intake_review_label.ai_log_id` là `RESTRICT`, có chỉ mục: 200 dòng trỏ tới id 91.090–92.007 (cuối tháng 8).
    Xoá trúng các id này thì cả lô lỗi, nên bước 4 giữ lại.
  - `aka_customer_intake_action.ai_log_id` là `SET NULL`, **không có chỉ mục**: 2.210 dòng, 189 trang.
    Mỗi dòng `ai_log` bị xoá kéo theo một lần quét bảng này, đo được ~10 ms khi dữ liệu lạnh. Với 1,34 triệu dòng,
    tổng cộng thêm khoảng 10–60 phút CPU, trải trên các đêm.
  - Ba cách xử lý: tạo chỉ mục nhỏ (2.210 dòng, tức thì), chấp nhận chi phí, hoặc bỏ cả schema đã nghỉ (việc riêng).
- **Trigger trên `ai_log`:** `trg_00_protect_birthday_ai_log_namespace_v1` và `trg_protect_zalo_chat_referral_ai_log_v1` (BEFORE, từng dòng)
  cho `postgres` xoá. Mỗi dòng xoá thêm một lần gọi plpgsql nhỏ.
- **Không có bảng con:** `auto_campaign_logs`, `auto_zalo_api_error_logs`, `cron.job_run_details`.
  Không bảng nào nằm trong publication, và không có replication slot.

### 5.4 autovacuum

Sau khi dọn xong đợt đầu, `auto_run_steps` còn ~28 triệu dòng, ngưỡng là 5,6 triệu dòng chết, mà mỗi ngày chỉ xoá ~600 nghìn dòng.
Như vậy autovacuum chỉ chạy khoảng 9 ngày một lần, và bảng sẽ phình thêm ~9 ngày dữ liệu trước khi chỗ trống được dùng lại.

Đề xuất `ALTER TABLE … SET (autovacuum_vacuum_scale_factor = 0.01)` cho 5 bảng `public` lớn, làm sau đợt đầu.
Lệnh lấy khoá nhẹ, là DDL nên cần anh duyệt.

### 5.5 Kiểm trước khi bật

1. **Smoke trên PG17 cục bộ,** dựng đúng khoá ngoại, trigger và bảng intake đã nghỉ như production. Phải đạt:
   - không UPDATE `SET NULL` nào (so `xmin` của sự kiện trước / sau);
   - không lỗi `NO ACTION` / `RESTRICT`;
   - con trỏ chạy tiếp đúng sau khi dừng giữa chừng;
   - dừng đúng ngân sách;
   - dry-run đếm đúng.
2. **Trên production, chế độ dry-run:** báo số dòng từng bảng sẽ xoá, so với mục 3.
3. **Một lượt chạy tay ban đêm** với trần nhỏ (ví dụ 10% trần ở 4.3): đo WAL, thời gian từng lô và tải job khác, rồi mới đặt lịch pg_cron.

## 6. Dung lượng trả lại

DELETE rồi VACUUM chỉ đánh dấu chỗ trống trong file. Chỗ đó dành cho dòng mới của **chính bảng đó**.
File chỉ co lại khi các trang trống nằm ở cuối, mà ở đây ta xoá phần đầu nên không co.

| Cách | Trả được | Giá | Ghi chú |
|---|---|---|---|
| Chỉ DELETE + autovacuum (mặc định) | 0 GB cho hệ điều hành | Như mục 4 | 7 bảng ngừng phình (bớt ~0,94 GB/ngày). ~80 GB trống trong file đủ cho bảng tự dùng nhiều tháng; các bảng khác vẫn lấy thêm ổ |
| `REINDEX INDEX CONCURRENTLY` các chỉ mục lớn | ~12 GB (bước 12 → ~4, sự kiện 7 → ~3,5…) | Cần chỗ trống bằng chỉ mục mới; WAL ≈ chỉ mục mới (~5 GB); 10–30 phút mỗi chỉ mục; không chặn đọc ghi | Rẻ nhất, làm được ngay sau đợt đầu. Hỏng thì để lại chỉ mục INVALID phải bỏ |
| `pg_repack` từng bảng | ~80 GB (cả heap, TOAST, chỉ mục) | Cần chỗ trống bằng cỡ bảng sau dọn (bước ~30 GB, lượt ~18, sự kiện ~17, `ai_log` ~4); WAL ≈ cỡ đó (~70 GB tổng); khoá `ACCESS EXCLUSIVE` ngắn lúc đầu và cuối | Extension có sẵn (1.5.2, chưa cài). Phải chạy client `pg_repack` 1.5.2 từ một máy ngoài với `-k`, vì `postgres` không phải superuser. Mỗi đêm một bảng; trigger ghi lại thay đổi trong lúc chép |
| `VACUUM FULL` | như `pg_repack` | Khoá `ACCESS EXCLUSIVE` suốt thời gian ghi lại (hàng chục phút với bảng bước), chặn cả đọc lẫn ghi | Không nên dùng cho 5 bảng `public`: Desktop, App Server và ChatApi ghi vào đó liên tục. `cron.job_run_details` thuộc `supabase_admin`, `postgres` có thể không được làm |

Ổ đã cấp trên Supabase không tự nhỏ lại. Trả đĩa cho hệ điều hành chỉ giúp các bảng khác có chỗ tăng. Muốn giảm cỡ ổ (và tiền ổ)
thì phải làm thêm một bước trên Supabase; em chưa kiểm cách làm.

## 7. Câu hỏi cho anh

1. **Số ngày giữ từng bảng.** Đề xuất: bước 30, sự kiện 90, lượt 60, `ai_log` 30, log chiến dịch 60, lỗi Zalo 90, cron 14 ngày. Anh đồng ý hay đổi bảng nào?
2. **Thẻ nhóm tìm được.** Có giữ riêng sự kiện `extract_facebook_group_data` (thẻ nhóm tìm được bằng search, đang hiện ở "Kết quả tìm được" / "Data tìm được"
   và file Excel) cho tới khi chiến dịch bị xoá không? Nếu xoá cùng mốc 90 ngày, các cột số bài, trạng thái tham gia và bạn bè của nhóm tìm được trước mốc sẽ trống.
3. **CRM "ưu tiên khách hết hạn".** Bộ này đếm ngày dùng app trong 90 ngày trước ngày hết hạn, đọc từ bảng sự kiện. Giữ 90 ngày thì khách hết hạn càng lâu càng hụt tín hiệu.
   Anh chấp nhận, hay giữ bảng sự kiện 180 ngày (lúc này không giải phóng gì, ~11 GB để sau)?
4. **Số "lần chạy chiến dịch" ở Nhóm data.** Số này đếm toàn bộ `auto_runs`, nên sẽ giảm về số lượt trong 60 ngày. Anh chấp nhận không?
5. **Khoá ngoại `run_step_id`.** Tạo chỉ mục `CONCURRENTLY` (A: ~0,2–0,3 GB, 5–15 phút, chạy tay ban đêm) hay bỏ khoá ngoại (B: không cần chỉ mục, sự kiện giữ số bước đã xoá)?
6. **Bảng intake đã nghỉ trỏ vào `ai_log`.** Tạo chỉ mục nhỏ trên `aka_customer_intake_action.ai_log_id`, để nguyên và chịu ~10 ms mỗi dòng xoá, hay bỏ schema đã nghỉ (việc riêng)?
7. **Trả đĩa.** Sau khi dọn có chạy `REINDEX CONCURRENTLY` / `pg_repack` để trả đĩa không, hay chỉ cần 7 bảng ngừng phình?
8. **Giờ chạy.** Đợt đầu mỗi 5 phút từ 00:05 tới 05:55 VN (trùng giờ job báo cáo dữ liệu đêm 01:00–05:00), sau đó mỗi giờ lúc :37 từ 00:37 tới 05:37. Anh thấy được không?
9. **autovacuum.** Có chỉnh `autovacuum_vacuum_scale_factor` cho 5 bảng lớn cùng đợt này, để chỗ trống được dùng lại ngay?

## 8. Chưa kiểm / giới hạn

- **Thời gian và WAL thật trên production:** chưa ghi gì. Các số ở mục 4.4 suy từ tốc độ đọc trang lạnh trên production và lần xoá đo trên PG17 cục bộ.
- **Dung lượng ổ còn trống:** không đọc được bằng SQL, chưa xem Dashboard.
- **akaBizApi** có cùng module `aka-agent-control` với WebApp; chưa biết bản nào đang chạy cho iOS.
  Cả hai đọc như nhau, nên không đổi kết luận.
- **Agent Claude hỗ trợ chiến dịch** của CRM (`get_run_steps`, `get_zalo_error_logs`) có bật trên production không: chưa kiểm.
- **Lý do `auto_run_steps` giảm từ 27/11:** chưa tra.
- **Cỡ thật của chỉ mục `run_step_id`** chỉ biết sau khi tạo; con số ở đây là ước lượng.
- **`ai_log`:** không thấy code nào thống kê chi phí AI theo tháng. Nếu anh cần báo cáo token theo tháng thì phải giữ ít nhất 35 ngày.
- Tài liệu này không đổi CLAUDE.md (chỉ ghi khi đã sửa xong).
