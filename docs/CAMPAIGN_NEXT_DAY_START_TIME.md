# Ngày mới chạy tiếp lúc X (04/12/2026)

Anh yêu cầu 04/12/2026: ô tích "Nếu chưa chạy hết danh sách, hôm sau chiến dịch sẽ tiếp tục chạy theo thời gian hẹn giờ." của lịch
Hàng ngày hay bị khách lỡ bỏ tích, chiến dịch chạy cả nửa đêm. Bỏ tích thì form hiện "Chiến dịch sẽ tiếp tục chạy ở ngày mới vào giờ: X",
X mặc định 08:00, khách đổi được (muốn chạy nửa đêm thì tự đặt 00:00). Anh chốt qua hộp chọn cùng ngày: chiến dịch cũ cũng áp 08:00; làm
trên Desktop, Web (bản 1, bản 2, form Facebook), iOS; có giờ dừng mà bỏ tích thì cũng chạy tiếp lúc X ("Chạy tiếp lúc X").

## Hành vi

| Lịch Hàng ngày | Trước | Nay |
|---|---|---|
| Có tích | Ngày mới chạy lại theo giờ hẹn ban đầu | Như cũ |
| Bỏ tích, không giờ dừng | Lịch cũ giữ nguyên nên chạy tiếp ngay từ 00:00 (cả đêm) | Ngày mới chạy tiếp lúc X |
| Bỏ tích, có giờ dừng | Từ 24/11 (PR #784): chỉ chạy ngày đầu, 00:00 hôm sau đóng data còn lại ("Chưa gửi vì chiến dịch chỉ chạy trong ngày đầu…") và hoàn thành | Ngày mới chạy tiếp lúc X, tới giờ dừng nghỉ, hôm sau lại chạy lúc X; không đóng data |

- Ngày đầu không đổi (chạy từ giờ hẹn). App mở muộn hơn X thì chạy luôn.
- X lưu ở `auto_campaigns.extra_settings.nextDayStartTime` ("HH:mm"); không có migration. Chiến dịch chưa lưu X dùng 08:00.
- X không chạy được (từ 23:59, hoặc không trước giờ dừng; vd. 2 chiến dịch cũ có giờ dừng ≤ 08:00) thì ngày mới dùng giờ hẹn ban đầu.
- Không áp cho lướt newsfeed, chúc mừng sinh nhật, nhắn group thời gian thực (form ẩn ô tích, lưu "không tích" cố ý; giữ như cũ).
- Form kiểm lúc lưu: giờ hợp lệ, sớm hơn 23:59, trước giờ dừng nếu bật giờ dừng.
- Sửa chiến dịch mà không đổi giờ chạy thì giữ giờ hẹn ban đầu (`original_schedule`), để tích lại vẫn chạy theo giờ cũ.

Luật chung: akaAgentWebApp `packages/control-api/src/campaignNextDayStart.ts`, Desktop chép nguyên văn sang
[src/shared/campaignNextDayStart.ts](../src/shared/campaignNextDayStart.ts) (sửa ở WebApp trước; bài kiểm so md5), ChatApi có bản viết
lại `packages/database/src/campaignNextDayStart.ts`.

## Chỗ sửa

| Nơi | Việc |
|---|---|
| Desktop + App Server: `maintainCampaignSchedules` ([campaignRepository.ts](../src/main/data/repositories/campaignRepository.ts), `resolveNextDayStartSchedule`) | Bỏ nhánh "chỉ chạy ngày đầu"; bỏ tích → lịch hôm nay lúc X; kiểm 23:59 theo giờ thật của ngày mới |
| ChatApi `worker` (Fly): `maintainCampaign` (`campaignRuntimeRepository.ts`) | Như trên |
| Form Desktop thường + Agent | Ô giờ dưới ô tích, kiểm lúc lưu, ghi `nextDayStartTime`, giữ giờ hẹn gốc khi không đổi giờ chạy |
| "Lý do đang chờ" Desktop ([campaignPendingReasonService.ts](../src/main/services/campaignPendingReasonService.ts)) | Bỏ tích cũng là "Đang chờ hệ thống cập nhật lịch chạy ngày mới" khi lịch còn của hôm qua |
| Thông tin chiến dịch Desktop | Dòng "Ngày mới tiếp tục chạy vào giờ" |
| akaAgentWebApp (Web bản 1, bản 2, form Facebook, iOS, API) | Xem nhánh `claude/next-day-start-time` của akaAgentWebApp |
| DB: [V722](../migrations/migration_v722_campaign_next_day_start_claim.sql) (anh: "ok edit luôn đi", 04/12; **đã apply akachat 17:29:50 VN 04/12**, sổ `20261204102949`, [biên nhận](../migrations/snapshots/campaign-next-day-start-v722/apply-receipt.json)) | Hai hàm nhận lượt chặn chiến dịch mở lại giữa đêm chạy trước X (dưới đây) |

### V722: hai hàm nhận lượt

Bước cập nhật lịch đầu ngày chỉ xét chiến dịch đang "chờ xử lý" lúc 00:00. Chiến dịch tạm dừng / hoàn thành lúc đó rồi được mở lại (khách
bấm Tiếp tục, có data mới, đẩy data từ chiến dịch tìm data, Google Sheet…; khoảng 38 hàm DB và code app đưa chiến dịch về "chờ xử lý",
không đường nào đổi lịch) mang lịch của hôm qua, mà hai hàm nhận lượt cho chiến dịch bỏ tích có lịch hôm qua chạy ngay (luật cũ: bỏ tích là
"chạy tiếp luôn"), nên chạy trước X, kể cả 2–3 giờ sáng. Chiến dịch có tích không bị: hàm nhận lượt từ chối `daily_maintenance_required`,
app chạy lại bước cập nhật lịch rồi hỏi lại.

V722 (sinh bằng `node scripts/build-v722-sql.cjs` từ thân production đọc 04/12, `scripts/fixtures/campaign-next-day-start/claim-live-20261204.json`):
- `private.aka_agent_next_day_start_time(…)`: luật giờ X bằng SQL (trùng `resolveNextDayStartTime` + giờ hẹn gốc của `resolveNextSchedule`;
  bài giả lập so 4.000 đầu vào). Chỉ chủ gọi được.
- `private.aka_agent_next_day_start_defer(campaign, now)` (SECURITY DEFINER, khoá dòng chiến dịch): Hằng ngày bỏ tích, "chờ xử lý", lịch của
  hôm qua, chưa tới giờ chạy tiếp hôm nay thì dời lịch sang giờ đó (lịch + xoá ghi chú, như bước cập nhật lịch đầu ngày) và trả lịch mới.
- `aka_agent_claim_campaign_runtime_v2` (bộ cũ, md5 `9dae5143…` → `d42bca82…`): gọi hàm dời lịch trước bước kiểm lịch cũ, dời được thì trả
  `claim_rejected`. Không dùng `daily_maintenance_required`: Desktop / App Server chạy lại bảo trì rồi hỏi lại trong `while (true)` không nghỉ
  ([campaignScheduler.ts:4410](../src/main/services/campaignScheduler.ts:4410)), bảo trì của bản app cũ không dời lịch chiến dịch bỏ tích nên sẽ lặp mãi.
- `aka_agent_engine_claim_target_v1` (md5 `8d45e070…` → `c3f83e2a…`): như trên, trả `not_due` kèm lịch mới (lõi kết thúc lượt lặng lẽ).
- Lịch đã dời nên lượt quét sau (Desktop `getPendingCampaigns`, Fly tìm chiến dịch tới giờ) không lấy chiến dịch tới X; quá X thì chạy như trước.

**Có hiệu lực với mọi bản app ngay khi apply**, kể cả Desktop / App Server / ChatApi chưa có bước dời lịch sang X lúc 00:00: chiến dịch bỏ
tích của các bản đó tới 00:00 vẫn là lịch hôm qua, lượt nhận đầu tiên sau 00:00 sẽ dời sang 08:00. Phần Desktop bản cũ vẫn giữ: có giờ dừng
+ bỏ tích thì 00:00 đóng data sau ngày đầu (#784) tới khi cập nhật app.

Đã apply 17:29:50 VN 04/12 theo yêu cầu ("apply luôn bây giờ đi", giữa giờ đông khách): PostgREST truy vấn schema 7,8 s, 2 lỗi 500 hết 3 s
của Desktop, 0 lỗi 503. V717 p1 / p2 đã apply trước đó; p3 không cần chạy (V722 thay thân claim engine đã làm mới kế hoạch), đã bỏ khỏi repo. Gỡ:
`migrations/rollback_v722_campaign_next_day_start_claim.sql` (chiến dịch đã dời lịch giữ lịch đó).

## Giới hạn

- Desktop bản cũ (chưa có bản này) vẫn chạy kiểu cũ tới khi cập nhật: bỏ tích không giờ dừng thì chạy nửa đêm, có giờ dừng thì dừng sau
  ngày đầu. Đo 04/12: 16 chiến dịch / 13 nhân viên ở bản 9.1–11.1.
- Trước khi apply V722: chiến dịch bỏ tích được mở lại sau lượt cập nhật lịch đầu ngày (Tiếp tục, có data mới…) vẫn chạy ngay, kể cả
  trước X.

## Kiểm thử

- `WEBAPP_REPO=<akaAgentWebApp> node scripts/campaign-next-day-start-smoke.cjs` (luật + so md5 bản WebApp).
- `node scripts/campaign-schedule-fixes-smoke.cjs` (bảo trì đầu ngày thật với kho giả: không giờ dừng, có giờ dừng, X đã lưu, 00:00,
  X sau giờ dừng, 23:59, giờ hẹn gốc 23:59, group thời gian thực, nhóm data).
- `SIM_SEED=<n> SIM_PROD=0 SIM_ENGINE=0 CHATAPI_DIR=<ChatApi> LC_ALL=C node scripts/schedule-fixes-sim/run.cjs --out <thư mục>`: luật kiểm
  độc lập ↔ Desktop ↔ ChatApi; 04/12 seed 1–3: 0 lệch (~1.040 ca ChatApi mỗi vòng). Làm hỏng Desktop cố ý thì bộ giả lập báo lệch.
- `NEXT_DAY_START_UI_CHROMIUM=<Chrome> node scripts/run-campaign-next-day-start-ui-smoke.cjs` (form Desktop thật: 5 ca).
- `node scripts/campaign-pending-reason-smoke.cjs` (phần lịch; đoạn `verifyIpcBoundary` cuối bài hỏng sẵn trên `dev_3`).
- Giả lập qua nửa đêm: `CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/campaign-next-day-start-overnight-sim.cjs
  [--old-ref origin/dev_3] [--no-old] [--before-v722]` (~15 giây). Mặc định DB có V722 (apply, từ chối chạy lại, gỡ, apply lại; quyền gọi
  hàm dời lịch của ba vai trò, anon bị từ chối; luật giờ X SQL = TS ở 4.000 đầu vào); 04/12 13 ca đúng ở mọi nhịp, Desktop bản trước +
  V722 cũng chạy tiếp lúc X (trừ đóng data của #784). `--before-v722`: ca mở lại giữa đêm (J, K, M) chạy trước X.
- V722 với bộ chạy thật: `CHAT_REPO=… LC_ALL=C node scripts/campaign-next-day-start-v722-scheduler-smoke.cjs` (bộ lập lịch App Server thật,
  cùng mã với Desktop, + bộ chạy engine thật + Zalo giả; X đặt sau / trước giờ hiện tại, không giờ giả). 04/12 5/5: chưa tới X thì kết thúc
  lượt lặng lẽ (không gửi, không dòng tiến trình, nhả lease), lịch dời sang X, lượt quét sau không lấy; quá X chạy như trước; có tích như
  trước; hàm nhận lượt bộ cũ gọi bằng service_role trả `claim_rejected` rồi lịch dời. `V722_SMOKE_WITHOUT=1` (DB trước V722): hai ca chưa tới
  X hỏng đúng (engine gửi ngay, bộ cũ nhận lượt).
- Bộ kịch bản sự cố engine v2 có V722 (`SCENARIO_V722=1`, vá đúng hai chỗ của migration lên thân trong DB thử) cùng cờ như production
  (`SCENARIO_FACEBOOK_MIGRATIONS CAMPAIGN_REPEAT MULTI_SLOT_ARRAY TARGET_CHECK V575 V581 ORPHAN_RUNS PARALLEL_RUN ACCOUNT_HOLD V687 V698`),
  `--seed 7 --rounds 4 --targets 30 --chaos 3 --inject 0.01 --dbchaos 0.01`: 04/12 giống hệt lần chạy không V722 (814 lượt cùng phân bố lý do,
  3.835 lần gửi cùng phân bố, cùng bất biến, mọi kịch bản sự cố đạt). Bộ kịch bản chạy giờ thật buổi chiều nên không đi vào nhánh dời lịch. Ba ngày, 254 nhịp quét giờ giả; mỗi nhịp: bước cập nhật lịch đầu ngày thật của
  Desktop, `getPendingCampaigns` thật, hai hàm nhận lượt production trên PostgreSQL cục bộ (bộ cũ `aka_agent_claim_campaign_runtime_v2`
  + `…_checked`, engine `aka_agent_engine_claim_target_v1`, cùng md5 với DB thật 04/12; định nghĩa hàm phụ ở
  `scripts/fixtures/campaign-next-day-start/legacy-claim-live-20261204.json`), giờ DB giả bằng cách đổi `now()` trong thân hàm. Chạy
  cùng kịch bản trên bản trước để so. 04/12: 11 ca đúng kỳ vọng ở mọi nhịp; hai hàm nhận lượt đều từ chối trước X (`claim_rejected`,
  `not_due`); đổi X mặc định thành 07:00 cố ý thì bài báo 12 chỗ sai. Ca J / K (Tiếp tục lúc 02:00, có data mới lúc 03:00) chạy từ
  02:00 / 03:00, đúng giới hạn đã ghi ở trên.

## Theo dõi sau khi apply V722

`supabase db query --linked -f scripts/campaign-next-day-start-v722-monitor.sql -o json` (chỉ đọc; đặt ngày bằng `set local aka.monitor_date`):
md5 hai hàm nhận lượt, số chiến dịch bỏ tích có kết quả gửi trong ngày từ 00:00 tới trước giờ chạy tiếp. Mốc trước V722 (04/12): 01/12 6 chiến
dịch / 738 kết quả / 6 tổ chức, 02/12 3 / 164 / 2, 03/12 13 / 416 / 5, 04/12 17 / 1.441 / 8; sau V722 phải gần như 0. Số lần hàm nhận lượt dời
lịch: log Postgres có dòng `next_day_start_defer campaign=… schedule=… target=…`. Apply lúc 14:11 hay 21:00 thì không chiến dịch nào bị dời
ngay (đo 04/12: 31 chiến dịch "chờ xử lý" còn lịch hôm qua, đều đã quá 08:00); tác dụng bắt đầu từ 00:00 đêm kế. 990 chiến dịch bỏ tích đang
tạm dừng / hoàn thành với lịch cũ là nhóm được bảo vệ khi mở lại giữa đêm.

## Đo trên dữ liệu thật (04/12/2026, chỉ đọc)

298 chiến dịch Hàng ngày bỏ tích chưa xoá (64 chờ, 12 đang chạy, 222 tạm dừng). Trong 76 chiến dịch chờ / đang chạy, luật mới cho:
59 chạy tiếp lúc 08:00, 11 thuộc loại có luật riêng (sinh nhật, lướt newsfeed), 5 nhắn group thời gian thực giữ như cũ, 1 dùng giờ hẹn
gốc (giờ dừng 05:35, sớm hơn 08:00). Với luật cũ: 17 chiến dịch có giờ dừng sẽ bị đóng data sau ngày đầu, 48 chạy tiếp từ 00:00.
7 ngày tới 04/12 có 23 chiến dịch bỏ tích gửi trong 00:00–08:00: 2.707 / 12.546 hành động (một chiến dịch 809 / 809 hành động đều
trong đêm).
- ChatApi: `npx vitest run packages/database/src/campaignNextDayStart.test.ts packages/database/src/campaignScheduleMaintenance.integration.test.ts`, `npm run verify`.

## Thứ tự đưa lên

ChatApi `worker` → App Server trên VPS → Web → phát hành Desktop → iOS, V722 ngoài giờ làm việc. Mỗi nơi có hành vi mới ngay khi lên bản
mới. V722 đổi hành vi cho mọi bản app ngay khi apply (chiến dịch bỏ tích nghỉ 00:00–08:00 từ đêm kế), nên apply sau khi Web / Desktop có ô
giờ X để khách muốn chạy đêm tự đặt 00:00 được. Anh chọn apply trước (04/12 17:29 VN): từ 00:00 VN 05/12 tới khi Web / Desktop có ô X,
mọi chiến dịch bỏ tích chạy tiếp lúc 08:00 và khách chưa tự đổi được.
