# Thu quyền `anon` / `authenticated` trên bảng `public` tắt RLS — phương án 04/12/2026

**Trạng thái: chưa apply gì lên production, chưa đổi hay tạo key nào.** Migration V717–V721 và bản hoàn nguyên nằm trên
nhánh `claude/anon-rls-lockdown`, đã kiểm trên PostgreSQL 17 cục bộ (56/56) và chạy thử phần preflight trên production trong
giao dịch `READ ONLY` rồi `ROLLBACK` (khớp). Mỗi đợt chỉ chạy khi anh nói "làm" cho đúng đợt đó.

Project: akachat `cgjbsmqtfhqvttudyjzq` (không dùng `yfkvwgapqmywaoftwuzc`). Số đo chỉ đọc, chụp lúc 11:12 VN 04/12/2026.
Bằng chứng máy đọc được ở [`migrations/snapshots/anon-lockdown-20261204/`](../migrations/snapshots/anon-lockdown-20261204/):
`capture.json` (metadata quyền, không có thân hàm, không có dữ liệu khách), `anon-usage-7d.json` (log 7 ngày, không IP),
`scope.json` (quyết định giữ / thu kèm lý do), `plan.json` (danh sách đối tượng từng đợt), `local-test.json` (biên nhận kiểm).

## 1. Hiện trạng

- 203 bảng `public` tắt RLS. `anon` và `authenticated` có SELECT/INSERT/UPDATE/DELETE (cả TRUNCATE, REFERENCES, TRIGGER,
  MAINTAIN) trên 202 bảng (bảng thứ 203 `aka_app_settings` không cấp cho anon): 109 bảng nháp (~146 MiB) và 93 bảng thật
  (~81 GiB; `messages` 71 GiB, `message_gom` 2,9 GiB, `contacts` 2,4 GiB, `aka_tracking_app` 2,3 GiB…). Có cả `api_keys`,
  `aka_bank_account`, `aka_bank_transfer`, `aka_payment_order`, `proxy_akabiz`, `akachat_config`, `aka_webhook_link`.
- Thêm 28 bảng **bật** RLS mà anon/authenticated vẫn có grant. Phần lớn không có policy nên đọc ra rỗng, nhưng
  `agent_qa`, `agent_projects`, `aka_notifications` có policy `USING (true)` cho `public`: anon đọc / ghi / sửa được toàn bộ
  (`aka_notifications` 113 nghìn dòng). `aka_quiz_hoithoai_bank` đọc công khai, `aka_quiz_hoithoai_result` ghi công khai.
- 61 hàm SECURITY DEFINER anon gọi được, 59 hàm authenticated gọi được (advisor `anon_security_definer_function_executable`);
  6 view anon đọc được, trong đó 5 view SECURITY DEFINER (`_rn_v` có số điện thoại khách, `recent_conversations` có câu hỏi /
  câu trả lời).
- Nguyên nhân lặp lại: default ACL của `postgres` trong `public` cấp ALL cho anon và authenticated, nên mọi bảng / hàm / sequence
  mới (kể cả bảng nháp tạo bằng MCP/CLI) tự lộ qua PostgREST. Ghi chú 14/10 trong CLAUDE.md (101 bảng nháp) là cùng nguồn.
- Hook `pgrst.db_pre_request = public.aka_agent_block_denied_ip_request` (md5 `ecfc0149…`) chỉ chặn danh sách IP, không giới
  hạn role. Mọi JWT hiện ký HS256 bằng JWT secret cũ (cả token Desktop do Auth cấp).
- `GRANT` / `REVOKE` / `ALTER DEFAULT PRIVILEGES` / `CREATE ROLE` **không** nằm trong danh sách lệnh của trigger
  `pgrst_ddl_watch` (đọc live 04/12), nên không làm PostgREST nạp lại schema / xả bể kết nối. Chỉ V721 (chuyển schema) là DDL
  phải chạy ngoài giờ.

## 2. Ai đang dùng role anon

Đo `edge_logs` 27/11 03:00 UTC → 04/12 04:03 UTC, mỗi lượt 24 giờ. Role anon gồm **hai loại key**: JWT anon cũ (payload
`role=anon`) và **publishable key** (`sb_publishable_…`) gửi không kèm token người dùng; con số "~110 nghìn request/ngày" ban
đầu chỉ tính loại thứ nhất. Không ghi IP; máy được nhận bằng băm IP + `x-client-info` + AS. 0 request nào chạy bằng role
`authenticated`, 0 request GraphQL, Realtime gần như không dùng.

| Nhãn | Key | Nhận diện | Code | Đang làm gì với anon (7 ngày) |
|---|---|---|---|---|
| **A** | JWT anon cũ | `supabase-js-node/2.93.2`, cùng máy với tiến trình `pancake-mess-webhook-worker` (secret key) | Fly app `pancake-mess`, repo `aligoinc/pancake_mess` **nhánh `main_2`** (`066baa6`), `config/supabase.js:10` (`SUPABASE_KEY`) | Đọc/ghi `messages` (S/I/U), `message_gom` (S/U), `contacts` (S/I upsert/U/D), đọc `staffs`, `shops`, `aka_customer`; đọc `org_staff` đã lỗi từ V435 (code lùi về `staffs`, để trống `answer_*_staff_id`). ~110 nghìn request/ngày, đang chạy |
| **B** | JWT anon cũ | `supabase-js-node/2.91.1` | `aligoinc/akabiz-zalo-gateway`, `server/src/config/supabase.js:11` (`SUPABASE_ANON_KEY`); Fly `akabiz-zalo-gateway` | ~17 bảng: `contacts` (~270–360 nghìn GET + 160–216 nghìn PATCH/ngày), `shops`, `staffs`, `chatbot_log`, `chatbot_setting`, `accounts`, `outbox_messages`, `groups`, `group_members`, `friend_requests`, `friends`, `log_error`, `akachat_config`, `proxy_akabiz`; Storage bucket `outbox-attachments`. **Ngừng gửi từ 15:46 UTC 02/12** (22:46 VN), lý do chưa rõ |
| **C** | publishable | `supabase-js-node/2.91.1`, cùng IP ra với `akabiz-web-portal` (Fly sin) | `aligoinc/akabiz-chat-web` hoặc `aligoinc/akaBizChat` (cùng code, `server/src/config/supabase.js:10`, `.env` của akaBizChat commit sẵn publishable key) | Đọc `messages`, `contacts`, `staffs`, `tags`, `tag_zalos`, `shops`, `pinned_messages`, `quick_messages`, `pipeline_stages`, `shop_groups`, `accounts`, `akachat_config`; sửa `messages`, `contacts`, `shops`; thêm `outbox_messages`. Vài trăm tới ~60 nghìn request/ngày, đang chạy |
| **akabizrpa** | publishable (viết cứng) | .NET, không `x-client-info` | `akabizrpa/Makeonce.Library/Constants/AkaSupabaseConstant.cs:10`, server sau `app.akabiz.net`, akaBizAuto gọi qua | Đọc `accounts`; upsert `aka_order` (đã lỗi sẵn vì anon không có quyền) |
| **WEB** | JWT anon cũ | trình duyệt Mac/Windows `supabase-js-web/2.98.0`; một máy là Electron UA `hnd-zalo-auto-origin/9.1.0 Chrome/152` | **chưa xác định**: không repo nào trong `~/Repos`, aligoinc hay lequangnhut27 có chuỗi này hay khoá 2.98.0 | Key anon nằm trong bundle trình duyệt. Đọc `messages`, `contacts`, `shops`, `staffs`, `message_gom`, `aka_customer`, `quick_messages`, `aka_crm`, `aka_crm_type`, `aka_sale_order`, `aka_lead`, `aka_function`, `aka_chat_support_evaluation`; sửa `contacts`, `message_gom`. Thấy 27/11, 28/11, 01/12 (7 máy) |
| **D** | JWT anon cũ | không `x-client-info` | `akaAgentChatWeb/lib/login-screen-content.js:6` (server) | chỉ `GET rpc/aka_agent_desktop_login_content` |
| Desktop | publishable | `supabase-js-node/2.99.1`, ~450 máy | `src/main/data/supabaseClient.ts:21-25` (danh sách RPC bootstrap) | chỉ RPC công khai: `aka_agent_staff_access` (~330 nghìn/ngày), `aka_agent_staff_client` (~13 nghìn), `…desktop_login_content`, `…desktop_startup_policy`, `…prepare_device_change_v2`, `…reset_device_binding_v2`, `…recover_staff_credentials`, `…staff_security_status` |
| Desktop < 9.1.0 | JWT anon cũ | ~25 máy | bản cũ | mọi đọc bảng đã lỗi từ V435; còn chạy `aka_agent_staff_access`, `aka_agent_get_runtime_clock` (SECURITY INVOKER, không đụng bảng) và dòng cập nhật `auto_system_settings` (ngoại lệ V435) |
| akaMap | JWT anon cũ | | `google-map/src/main/services/auth.ts:6` | `rpc/akamap_staff_client`; nhóm data đi qua Edge `akamap-data-groups` |
| PROBE | JWT anon cũ | `python-requests`, `curl` | không rõ | 08:00–08:07 VN 02/12 một máy (nhà mạng VN) thử ~110 bảng bằng `select=*&limit=1`, đọc được `ai_personalization` (5 dòng), `aka_data_split_rules` (8 dòng); 29/11 vài lệnh curl đọc `ai_skill`, `aka_crm`, `aka_customer`, `message_gom`… **Cần anh xác nhận có phải người nội bộ** |

Có code dùng anon nhưng **0 request trong 7 ngày** (coi là không chạy, sẽ gãy nếu bật lại với anon): extension
`SupportPancake` nhánh `dev` (JWT anon viết cứng: `agent_projects`, `agent_qa`), `akaAgent_OpenCode` (`agent_*`, `api_keys`,
`conversations`), script kiểm thử cục bộ của SqlServerDashboard (`server/scripts/kgt-kiem-thu`, `kcd-benchmark-*`,
`ai-task-kiem-thu`). Không dùng anon: SqlServerDashboard production, akaBizApi, akaAgentWebApp, akaAgentChatApi,
akaBizWebPortal, akaBizWebClient, akaBizZaloWebApp, akaFlowStudio, các app SMS/Facebook/Aff (chi tiết ở `anon-usage-7d.json`).

Trigger SECURITY INVOKER chạy bằng chính role gọi, nên khi A/B/C ghi bảng, anon còn cần quyền trên bảng trigger chạm tới:
ghi `contacts` → `fn_auto_assign_staff_to_contact` đọc `messages`, `shops`, `staffs`; sửa `message_gom` →
`fn_trg_gom_normalize_intent` đọc `aka_ai_intent` (+ `fn_normalize_intent`), `fn_sync_customer_from_gom` đọc `contacts`,
`aka_customer` và UPDATE `aka_customer(last_chat_intent, last_chat_at)`, `protect_zalo_referral_message_fields_v1` gọi
`private.zalo_referral_backend_context_v1()`. Cột id các bảng chat mặc định gọi `public.uuid_generate_v7()` →
`extensions.gen_random_bytes` (chạy bằng role gọi): role mới phải có EXECUTE + USAGE schema `extensions`, không thì mọi INSERT lỗi.

## 3. Từng bảng: ai cần quyền gì, đợt nào

Danh sách đủ tên ở `plan.json`; lý do từng bảng giữ lại ở `scope.json`.

| Nhóm | Số | Đợt | Lý do |
|---|---|---|---|
| Bảng nháp (`_…`, `test_…`, `tmp_…`, bản sao lưu có ngày) | 114 (109 tắt RLS + 5 bật RLS) | **V717** thu quyền; **V721** chuyển sang schema `archive_nhap_20261204` | 0 request REST (mọi role) trong 24 giờ; 0 hàm/cron đang chạy tham chiếu. Gồm `_rn_v` (view) |
| Bảng thật tắt RLS không ai dùng bằng anon | 55 | **V717** | 0 request anon/publishable 7 ngày, không có trong code client anon đang chạy. Gồm `api_keys`, `aka_bank_account`, `aka_bank_transfer`, `aka_payment_order`, `aka_webhook_link`, `aka_tracking_app`, `aka_web_visits`, `aka_cskh`, `conversations`, `ai_personalization`, `aka_data_split_rules`… |
| Bảng bật RLS còn grant anon/authenticated | 23 | **V717** | gồm `agent_qa`, `agent_projects`, `aka_notifications`, `aka_quiz_*` (policy mở): 0 request anon 7 ngày; mọi lượt dùng thật đi bằng secret key |
| View anon đọc được | 6 | **V717** | `_rn_v`, `agent_cache_stats`, `project_stats`, `recent_conversations`, `v_phone_nudge_daily` (SECURITY DEFINER) + `v_bot_intent_router` (invoker): 0 request |
| Sequence của các bảng trên | 121 | **V717** | |
| Bảng máy chủ / trang web còn dùng (A, B, C, akabizrpa, WEB) + bảng trigger chạm tới | 38 (+ 9 sequence) | **V720**, sau khi chuyển key | `accounts`, `contacts`, `messages`, `message_gom`, `shops`, `staffs`, `aka_customer`, `aka_ai_intent`, `aka_crm`, `aka_crm_type`, `aka_sale_order`, `aka_lead`, `aka_function`, `aka_chat_support_evaluation`, `akachat_config`, `chatbot_log`, `chatbot_setting`, `outbox_messages`, `groups`, `group_members`, `friends`, `friend_requests`, `log_error`, `proxy_akabiz`, `tags`, `tag_zalos`, `quick_messages`, `pinned_messages`, `pipeline_stages`, `shop_groups`, `staff_online_status`, `log_zalo_data`, `log_zalo_socket`, `saved_filter_views`, `auto_assign_configs`, `contact_assignment_logs`, `agent_qa_cache`, `rate_limit_counters` |

Ba bảng có policy mà tắt RLS:

- `accounts`, `staffs`: hai policy chỉ cho `authenticated` (SELECT / INSERT `true`), không ai dùng role này. Thu grant ở V720;
  sau đó bỏ hai policy cũ và bật RLS (Đợt 3, có policy cho role riêng V719 nếu dùng).
- `aka_customer`: policy `Allow anon select for realtime` (`USING (true)` cho `public`). Bảng nằm trong publication realtime nhưng
  không có client anon nghe realtime. Bật RLS mà giữ policy này thì anon vẫn đọc hết, nên phải bỏ policy cùng lúc. Thu grant ở V720,
  bỏ policy + bật RLS ở Đợt 3.

## 4. Hàm SECURITY DEFINER

- **Giữ cho anon (11, công khai thật):** `aka_agent_staff_access`, `aka_agent_staff_client`, `aka_agent_desktop_login_content`,
  `aka_agent_desktop_startup_policy`, `aka_agent_prepare_device_change(_v2)`, `aka_agent_reset_device_binding(_v2)`,
  `aka_agent_recover_staff_credentials`, `aka_agent_staff_security_status`, `akamap_staff_client`. Bản v1 hai hàm đổi máy không
  còn được gọi (Desktop luôn dùng v2) nhưng còn trong danh sách bootstrap `supabaseClient.ts:23-24`: thu sau khi bỏ khỏi danh sách.
  Hàm chặn IP `aka_agent_block_denied_ip_request` (invoker) phải giữ cho mọi role PostgREST.
- **Thu khỏi PUBLIC/anon/authenticated (50, V717):** 18 hàm trigger (trigger không kiểm EXECUTE của người ghi nên không ảnh hưởng)
  và 32 hàm khác: worker CRM/cron (`fn_birthday_care_*`, `fn_*phone_nudge*`, `fn_cron_catchup_*` (gọi AI tốn tiền),
  `fn_weekly_staff_digest`, `run_attitude_*`, `fn_opp_*`, `fn_dong_co_hoi_ban_hang`, `find_*_candidate`), đọc PII
  (`fn_zalo_contact_card_*`), ghi dữ liệu (`bulk_update_product_list` sửa `aka_order`, `increment_customer_score`,
  `aka_agent_take_expired_voice_tts_assets` xoá asset TTS, `aka_agent_set_voice_call_audio`),
  `aka_agent_lock_campaign_input_serialization`, `aka_agent_app_access_check_request`. Cả 50 hàm đã có ACL liệt kê rõ (không
  qua PUBLIC), nên role khác (service_role, chat API, CRM worker, Desktop) giữ nguyên; migration tự so quyền hữu hiệu trước/sau.
- 77 hàm SECURITY INVOKER anon gọi được: không đổi. Sau V720 chúng chạy bằng quyền anon nên không đụng được bảng đã thu.

## 5. Các đợt

| Đợt | File | Nạp lại schema? | Khi nào | Tác động |
|---|---|---|---|---|
| 1 | [V717](../migrations/migration_v717_anon_lockdown_p1_unused.sql) | Không (chỉ GRANT/REVOKE, không khoá bảng) | Khi anh nói "làm"; được cả trong giờ | anon/authenticated mất quyền 114 bảng nháp, 78 bảng thật, 6 view, 121 sequence, 50 hàm. Client hợp lệ đang chạy không bị ảnh hưởng (đo 7 ngày) |
| 1b | [V718](../migrations/migration_v718_anon_default_privileges.sql) | Không | cùng V717 | bảng / sequence / hàm **mới** do `postgres` tạo trong `public` không còn tự cấp cho anon/authenticated. Đội khác (CRM, gateway) tạo bảng mới cho client anon sẽ phải GRANT rõ ràng |
| 2a | [V719](../migrations/migration_v719_legacy_rest_roles.sql) | Không; `statement_timeout = 3s` của role mới chỉ có hiệu lực sau `NOTIFY pgrst, 'reload config'` (nên chạy kèm đợt DDL ngoài giờ) | trước khi đổi key máy chủ | tạo `aka_chat_backend_rest` (B, C), `aka_pancake_ingest_rest` (A), `aka_rpa_rest` (akabizrpa): NOLOGIN, không BYPASSRLS, `GRANT … TO authenticator`, EXECUTE hàm chặn IP, đúng bảng/thao tác code đang chạy cần (gồm quyền trigger và `uuid_generate_v7`) |
| — | ngoài DB | — | sau V719 | anh ký JWT cho từng role; sửa / deploy từng máy chủ (mục 6); xử lý trang WEB |
| 2b | [V720](../migrations/migration_v720_anon_lockdown_p2_used.sql) | Không | khi log 0 request anon/publishable tới 38 bảng ≥ 48 giờ | anon/authenticated hết quyền mọi bảng/view `public`. Cần `SET LOCAL aka_agent.v720_callers_migrated = 'confirmed-zero-anon-traffic'` |
| 3 | [V721](../migrations/migration_v721_draft_tables_archive.sql) | **Có** | ngoài giờ, gộp với DDL khác | chuyển 114 bảng + `_rn_v` sang schema `archive_nhap_20261204` (chỉ `service_role` có USAGE). Xoá hẳn: quyết định riêng sau 30 ngày |
| 3+ | chưa viết | Có | ngoài giờ | bật RLS cho 93 bảng thật còn tắt (policy cho role không BYPASSRLS đang dùng: role V719, `aka_agent_desktop` nếu có), bỏ 3 policy thừa ở mục 3, view SECURITY DEFINER → `security_invoker` |

Mọi migration: preflight so từng đối tượng với capture (loại, owner, RLS, **tập ACL**, với hàm thêm SECURITY DEFINER, volatility,
config, md5 `pg_get_functiondef`); lệch là dừng, không đổi gì, phải chụp lại (`scripts/anon-lockdown/capture.sql`) và sinh lại
(`python3 scripts/anon-lockdown/generate.py`). Hậu kiểm: tập ACL đúng dự kiến, anon/authenticated hết quyền trên phạm vi, quyền
hữu hiệu của mọi role khác không đổi (băm `has_*_privilege` trước/sau), đối tượng cố ý giữ cho anon còn nguyên.
Hoàn nguyên `rollback_v717…v721` mở lại đúng ACL cũ, có cổng `SET LOCAL aka_agent.v7xx_rollback = '…'` và preflight đòi trạng
thái đúng như ngay sau migration. V720 bỏ qua grant của role V719 khi so (V719 có thể đã chạy trước).

Câu kiểm trước V720 (chạy bằng MCP `query_logs`, mỗi lượt ≤ 24 giờ; phải ra 0 dòng ngoài RPC công khai):

```sql
select replaceRegexpOne(log_attributes['request.path'], '^/rest/v1/', '') as p, log_attributes['request.method'] as m,
       log_attributes['request.headers.x_client_info'] as xci, count() as n
from logs where source = 'edge_logs' and log_attributes['request.path'] like '/rest/v1/%'
  and (log_attributes['request.sb.jwt.authorization.payload.role'] = 'anon'
       or (log_attributes['request.sb.jwt.authorization.payload.role'] = ''
           and log_attributes['request.sb.apikey.apikey.prefix'] like 'sb_publishable_%'))
  and log_attributes['request.path'] not like '/rest/v1/rpc/aka_agent_%'
  and log_attributes['request.path'] not like '/rest/v1/rpc/akamap_staff_client'
group by p, m, xci order by n desc
```

## 6. Chuyển từng máy chủ (chưa làm; key do anh tạo)

1. Sau V719, anh ký một JWT cho mỗi role bằng **JWT secret cũ** (Dashboard → JWT Keys → Legacy JWT secret; project đang ký
   HS256): payload `{"role":"<role>","iss":"supabase","ref":"cgjbsmqtfhqvttudyjzq","iat":<giờ ký>,"exp":<+1 năm>}`. Không
   commit, chỉ đặt vào secret của máy chủ. Thu hồi tức thì: `REVOKE <role> FROM authenticator`. Nếu sau này tắt JWT secret cũ thì
   các JWT này cũng hết hiệu lực (phải ký lại bằng khoá mới).
2. Client gửi `apikey = publishable key` và `Authorization: Bearer <JWT role>`, ví dụ supabase-js:
   `createClient(url, publishableKey, { accessToken: async () => roleJwt, auth: { persistSession: false } })`.
   - **pancake-mess (A)**: `config/supabase.js` đọc JWT mới (thay `SUPABASE_KEY`), deploy nhánh đang chạy (`main_2`).
     Trigger `zalo_referral_backend_context_v1` chỉ coi `service_role` là backend nên role riêng giữ đúng hành vi hiện tại;
     **đổi sang secret key thay vì role riêng sẽ đổi hành vi trigger** (bỏ qua bảo vệ cột `zalo_referral_*`).
   - **akabiz-zalo-gateway (B)** và **akabiz-chat-web / akaBizChat (C)**: `server/src/config/supabase.js`. Storage bucket
     `outbox-attachments` hiện chỉ có 4 policy cho `anon` (đọc/ghi/xoá cả bucket): REST chuyển sang JWT role thì storage cũng chạy
     bằng role đó và sẽ lỗi; tạm giữ một client storage riêng với key cũ hoặc thêm policy storage cho role mới (chưa làm ở đây).
   - **akabizrpa**: key viết cứng trong `AkaSupabaseConstant.cs` → sửa code, build, deploy.
   - **WEB** (2.98.0 / `hnd-zalo-auto-origin`): chạy trong trình duyệt nên không thể giữ JWT role; phải tìm ra app và chuyển
     đọc/ghi qua backend, hoặc chấp nhận gãy nếu không phải công cụ hợp lệ.
3. Đổi từng máy, xem log 24 giờ (`42501` / 401 / 403 theo `x-client-info`), rồi mới V720. Lỗi thì đổi lại key cũ (V720 chưa chạy
   nên anon vẫn còn quyền).

## 7. Kiểm chứng

- `python3 scripts/anon-lockdown/local-test.py` (PostgreSQL 17.11 cục bộ, `LC_ALL=C`): dựng 21 role, ~940 relation `public` đúng
  tên/loại/owner/RLS/ACL theo capture, 76 hàm bằng **định nghĩa production thật** (md5 `pg_get_functiondef` khớp cả 74 hàm
  public/private), event trigger
  `pgrst_ddl_watch` như production. **56/56 đạt**: V717 từ chối khi lệch capture và không đổi gì; apply; 0 NOTIFY pgrst (V717,
  hoàn nguyên V717, V718, V719, V720); anon bị chặn đọc bảng nháp / `api_keys` / `aka_bank_account` / view `recent_conversations`,
  authenticated bị chặn sửa `aka_notifications`; anon vẫn đọc `messages`, ghi `contacts` tới V720; service_role, CRM worker giữ
  quyền; quyền EXECUTE của mọi role khác trên 50 hàm không đổi; 11 RPC công khai và hàm chặn IP vẫn chạy với anon; hoàn nguyên
  trả **đúng từng tuple ACL** như trước; apply lại được; V718 bảng/hàm mới không cấp anon; V719 authenticator `SET ROLE` sang
  role mới, chạy hàm chặn IP và `uuid_generate_v7()`, không đọc được bảng ngoài phạm vi; V720 cổng xác nhận, sau đó 0 bảng/view
  `public` anon/authenticated đọc/ghi được; V721 có NOTIFY (đúng dự kiến), anon không có USAGE schema lưu trữ. Biên nhận:
  `local-test.json`. Lần chạy đầu bắt được lỗi thật của bản nháp (`acldefault` nhận kiểu `"char"`), đã sửa trong bộ sinh.
- Preflight V717, V718, V719, V720 chạy trên production trong `BEGIN READ ONLY … ROLLBACK` 04/12: khớp, không ghi gì.
- Chưa kiểm: PostgREST thật với JWT role mới, trigger nghiệp vụ trên dữ liệu thật (bảng giả chỉ có cột id), Storage, trang WEB.
  Định nghĩa hàm production dùng cho bộ kiểm nằm ngoài Git (`~/.codex/audits/anon-lockdown-20261204/function-defs.json`, tạo bằng
  `scripts/anon-lockdown/capture-defs.sql`).

## 8. Cần anh quyết định

1. Apply **V717 + V718** (không nạp lại schema, có thể trong giờ)?
2. Máy chủ A/B/C/akabizrpa: dùng **role riêng V719 + JWT anh ký** (khuyến nghị: ít quyền, giữ hành vi trigger) hay chuyển sang
   secret key sẵn có (nhanh, nhưng toàn quyền và đổi hành vi trigger của A)?
3. Máy B (`akabiz-zalo-gateway`) ngừng gửi từ 22:46 VN 02/12: đã tắt hẳn hay sẽ chạy lại?
4. Trang WEB `supabase-js-web/2.98.0` / `hnd-zalo-auto-origin`: là công cụ nào, của ai?
5. Máy `python-requests` 08:00 VN 02/12 và các lệnh `curl` 29/11: có phải người nội bộ?
6. Bảng nháp: chuyển schema (V721, ngoài giờ) rồi xoá sau 30 ngày, hay xoá luôn?
7. Có thu `EXECUTE` mặc định cho `PUBLIC` trên hàm mới của `postgres` (toàn DB) không? Không làm ở V718 vì hàm mới của mọi đội
   sẽ không còn tự gọi được bởi các role nội bộ (chat API, CRM worker, Desktop) nếu migration không GRANT rõ.

## 9. Phát hiện phụ (chưa sửa)

- Storage `outbox-attachments`: anon đọc / ghi / xoá được cả bucket bằng publishable key.
- Secret nằm trong Git: `akaAgent_OpenCode/fly.toml` (OpenAI, OpenCode), `SupportPancake` nhánh `dev` (Lark webhook + app
  secret, JWT anon), `akaBizChat/server/.env` và `akaBizChatServer/.env` (publishable key). Nên xoay các secret đó.
- `pancake-mess` (`main_2`): `/api/logs`, `/api/gom-logs`, `/api/live/snapshot`, `/api/chatbot/*`, `PATCH /api/gom-settings`
  không xác thực.
- `pancake-mess` đọc `org_staff` bằng anon đã lỗi từ V435 nên `message_gom.answer_*_staff_id` để trống; role riêng V719 giữ nguyên
  hành vi này (không cấp `org_staff`), sửa là quyết định riêng.
- Các RPC đăng nhập công khai (`aka_agent_staff_client`, `akamap_staff_client`…) nhận tên + mật khẩu bằng anon: không có giới hạn
  thử sai ở tầng DB ngoài hook chặn IP.
