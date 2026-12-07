# V731: tài khoản SMS tự tạo cho nhân viên mới theo quyền tách akaAgent / akaChat

07/12/2026. Người dùng báo thêm nhân viên trong akaChat Web bị lỗi "Chưa tạo được nhân viên. app_access_package_required.", duyệt cách
sửa rồi yêu cầu "Ok, viết migration đi". Nhánh `claude/kind-goodall-be68g5`.

**Tình trạng: ĐÃ apply akachat 17:01:32 VN 07/12/2026** theo yêu cầu ("áp dụng lúc 17h tránh giờ cao điểm"; sổ `20261207100132`,
md5 sổ = tệp `411fefd5…`, **không apply lại**; thân hàm `dbe56be1…`, ACL không đổi; PostgREST nạp lại schema 7,1 s, phút đó 274
request quá 1 giây và 1 lỗi 500 (Desktop `aka_agent_claim_account_operation` hết hạn 4 s), 0 lỗi 503; thêm nhân viên ở tổ chức 2481 trong
lượt tự huỷ sau apply: được, tài khoản SMS tắt cả hai; [biên nhận](../migrations/snapshots/sms-auto-account-app-access-v731/apply-receipt.json)).
Merge `dev_3` qua [#945](https://github.com/aligoinc/akaAgent/pull/945) theo yêu cầu ("Pr và nege", 07/12/2026).
Đã viết migration + bản gỡ, kiểm trên PostgreSQL cục bộ, chạy phần kiểm trước khi thay hàm trên production trong giao dịch chỉ đọc
(15:36 VN 07/12/2026: đạt), và **chạy thử nguyên migration trên production rồi huỷ 15:50 VN 07/12/2026: đạt** (người dùng: "Cho tôi
chạy thử trên production rồi huỷ"; kết quả ở mục Kiểm thử). Chỉ đổi một hàm DB, không cần build Desktop / App Server,
không cần deploy Chat API / Web.

Số migration: viết là V729, đổi thành V730 trước khi đẩy vì nhánh `claude/quirky-johnson-vrdx7q` đã đẩy
`migration_v729_zalo_blocked_by_account` trước; rồi đổi thành V731 vì lúc 15:45:27 VN 07/12 một phiên khác apply
`migration_v730_facebook_page_inbox_conversation_xpath` (lần chạy thử V730 trên production dừng ở chốt sổ migration, không đổi gì).
Chú thích trong thân hàm không ghi số nên md5 thân hàm không đổi theo số. Số chỉ chắc khi đã có dòng trong sổ: đọc lại sổ production
ngay trước khi apply.

## Lỗi

Tổ chức 2481 (tạo 04/12/2026) chỉ có gói akaChat dùng thử, hết 11:39 VN 09/12/2026. Quản trị thêm nhân viên trong akaChat Web thì nhận
"app_access_package_required" (mã lỗi của DB, Chat API trả nguyên văn).

Mỗi lần thêm một nhân viên (`org_staff`), trigger `trg_ensure_sms_auto_account_on_staff_insert` gọi
`public.ensure_sms_auto_account_for_staff(bigint)` để tạo sẵn một tài khoản SMS (`auto_accounts`, `flatform_type = 'sms'`, tên đăng
nhập là SĐT của nhân viên) cho tính năng SMS của akaAgent. Hàm không ghi hai cờ quyền nên dòng mới lấy mặc định của cột:
`is_aka_agent_enabled = true`, `is_akachat_enabled = false`.

Ở tổ chức tách quyền (có dòng sản phẩm 5, [hợp đồng](APP_ACCESS_SPLIT.md)), trigger `app_access_guard_flags` trên `auto_accounts` gọi
`private.app_access_validate_account`: tài khoản bật akaAgent phải có gói akaAgent đúng nền tảng còn hạn, với SMS là sản phẩm 17. Tổ
chức không có gói đó thì dòng tài khoản SMS bị từ chối, và vì trigger chạy trong cùng giao dịch nên cả lệnh thêm nhân viên bị huỷ.

Lỗi không riêng akaChat: nhân viên thêm từ akaAgent ở tổ chức tách quyền không có gói SMS cũng bị (đối chứng ở bộ kiểm, pha "trước").
Đo chỉ đọc 07/12/2026: 20 tổ chức tách quyền, 2 tổ chức có gói SMS còn hạn. Từ lúc bật tách quyền (03/11/2026) chỉ 1 nhân viên được
thêm sau khi tổ chức đã tách quyền, ở tổ chức có cả gói SMS và akaChat. Quản trị viên đầu tiên của tổ chức 2481 không bị vì tài khoản
SMS của họ được tạo trước khi tổ chức có dòng sản phẩm 5 (lúc đó chưa tách quyền nên hàm kiểm quyền bỏ qua).

## Thay đổi

Chỉ thay thân `public.ensure_sms_auto_account_for_staff(bigint)`: thêm hai biến, một khối tính cờ trước lệnh ghi, và ghi rõ hai cờ.
md5 `pg_get_functiondef`: `734f2729275a42f020bfa6b79222abb4` → `dbe56be11e651351e435676dc09043e5`.

| Tổ chức | Tài khoản SMS tự tạo |
|---|---|
| Chưa tách quyền (không có dòng sản phẩm 5) | akaAgent bật, akaChat tắt: dòng ghi ra như trước (trùng mặc định của cột) |
| Tách quyền, nhân viên được dùng akaAgent **và** tổ chức còn gói SMS của akaAgent còn suất | akaAgent bật, akaChat tắt (như trước) |
| Tách quyền, không đủ điều kiện trên | Vẫn tạo, akaAgent tắt, akaChat tắt. Trước V731: báo lỗi và không thêm được nhân viên |

"Đủ điều kiện" lặp lại đúng những gì `private.app_access_validate_account` kiểm cho akaAgent lúc ghi, nên tài khoản SMS tự tạo không
còn là lý do chặn việc thêm nhân viên:

```sql
IF public.aka_agent_app_access_separate(v_staff.organization_id) THEN
  v_sms_quota := private.app_access_quota(v_staff.organization_id, v_staff.id, 'akaAgent', 'account', 'sms');
  v_agent_enabled := COALESCE(
    public.aka_agent_app_access_staff_allowed(v_staff.id, 'akaAgent')
    AND (v_sms_quota->>'hasPackage')::boolean
    AND (v_sms_quota->>'limit' IS NULL OR (v_sms_quota->>'used')::integer < (v_sms_quota->>'limit')::integer),
    false);
END IF;
```

Không tự cấp quyền nào ngoài gói. Tài khoản SMS tạo ra ở trạng thái tắt akaAgent thì về sau quản trị bật ở phần quyền sử dụng, và hàm
kiểm quyền vẫn từ chối khi tổ chức chưa có gói SMS (có trong bộ kiểm). akaChat luôn tắt vì tài khoản SMS không thuộc akaChat (bật thì
hàm kiểm quyền báo `app_access_zalo_only`).

Không đổi: chữ ký, chủ (`postgres`), `SECURITY DEFINER`, `search_path=public`, quyền gọi hàm, khoá `auto_accounts_sms_username`, cách
chọn tên đăng nhập (SĐT, trùng thì `<tổ chức>.<SĐT>`, trùng cả hai thì báo lỗi), SĐT trống thì không tạo, đã có tài khoản SMS thì trả
tài khoản đó; trigger; các hàm kiểm quyền; chốt quyền của chính nhân viên (hết suất nhân viên, không có gói của ứng dụng vẫn bị từ chối).
Tài khoản SMS đã có không bị sửa.

## Nguồn và chốt an toàn

Hàm này chưa từng nằm trong migration nào của repo (chỉ có các dòng quyền ở V435), nên bản production là nguồn duy nhất. Bản chụp chỉ
đọc 07/12/2026 (hàm, cột, trigger; không có dữ liệu khách): `scripts/fixtures/sms-auto-account-app-access/live-20261207.json`.
`scripts/build-v731-sql.cjs` dựng thân mới từ bản chụp bằng 4 chỗ thay, mỗi chỗ phải xuất hiện đúng một lần, rồi in migration và bản gỡ
(không sửa tay hai tệp SQL).

Migration dừng, không đổi gì, khi:

- sổ migration đã có V731;
- thân hàm khác md5 `734f2729…`, hoặc chủ / `SECURITY DEFINER` / volatile / parallel / cost / `search_path` / ngôn ngữ / kiểu trả khác bản
  đã đọc;
- hàm đang cấp EXECUTE cho PUBLIC, `anon`, `authenticated` hoặc `aka_agent_desktop` (bản đã đọc: không cấp);
- một trong bốn hàm mà thân mới gọi hoặc lặp lại điều kiện đã đổi so với bản đã đọc: `public.aka_agent_app_access_separate(bigint)`
  `38a48745…`, `public.aka_agent_app_access_staff_allowed(bigint,text)` `1cfd48cf…`,
  `private.app_access_quota(bigint,bigint,text,text,text)` `0ac3b350…`,
  `private.app_access_validate_account(auto_accounts,auto_accounts)` `f9f8f66c…`;
- mặc định của `auto_accounts.is_aka_agent_enabled` / `is_akachat_enabled` không còn là `true` / `false`.

Sau khi thay: thân phải ra md5 `dbe56be1…`, thuộc tính như trên, quyền gọi hàm (ACL) y như trước lúc thay. ACL production lúc đọc có
md5 `b257be0dc1313a267e398a36e2bdad60` (33 vai trò, không có PUBLIC / anon / authenticated / aka_agent_desktop).

## Kiểm thử

`bash scripts/sms-auto-account-app-access/v731-smoke.sh` (PostgreSQL 17 mặc định; `PGBIN=/usr/lib/postgresql/16/bin` cho bản 16).
07/12/2026: 222 phép kiểm đạt trên 17.12 và 16.15.

DB thử dựng từ bản chụp: 5 bảng đúng cột / kiểu / mặc định, 20 hàm và 12 trigger nguyên văn production (md5 từng hàm sau khi dựng lại
bằng md5 đã chụp). Như Supabase, vai trò `postgres` không phải superuser, là chủ hàm và là vai trò apply. Phần thay thế, không phải
production, ghi ở đầu `scripts/sms-auto-account-app-access/build-fixture.cjs` (hàm đọc phiên Desktop trả NULL, hàm gói Zalo trả rỗng,
hai bảng nhóm tài khoản / proxy tối thiểu, không có khoá ngoại / chỉ mục / RLS, hai trigger thêm nhân viên không liên quan không dựng).

- **Đối chứng trước migration**: lỗi tái hiện đúng như chẩn đoán (chỉ akaChat; akaChat + Zalo; gói SMS hết hạn / đã xoá; nhân viên
  Chat ở tổ chức có gói SMS ra `app_access_owner_agent_required`; nhân viên bị khoá / hết hạn ra `app_access_denied`).
- **Sau migration**: các ca trên thêm được nhân viên, tài khoản SMS tắt akaAgent; tổ chức chưa tách quyền và tổ chức có gói SMS cho
  kết quả y như trước; chốt của chính nhân viên giữ nguyên; hành vi sẵn có của hàm giữ nguyên; bật sau khi có quyền thì được, bật khi
  không có gói thì bị từ chối.
- Thêm nhân viên bằng vai trò `aka_agent_chat_api` (Chat API) và `service_role` (API Web), không chỉ bằng chủ hàm.
- Chạy lại migration bị từ chối (có và không có dòng sổ); gỡ trả đúng md5 production và lỗi cũ; gỡ lần hai bị từ chối; apply lại được.
- 9 ca DB khác bản đã đọc (thuộc tính, chủ, quyền, thân có bản vá khác, hai hàm phụ thuộc, mặc định cột): migration dừng, thân hàm không đổi.

Chạy thử trên production rồi huỷ (15:50:32 VN 07/12/2026; một lượt `execute_sql` gồm thêm nhân viên đối chứng, nguyên thân migration
từ chốt sổ tới hậu kiểm, ba ca thêm nhân viên, rồi một khối ném lỗi mang kết quả nên cả lượt bị huỷ; kịch bản dựng từ tệp V731 ở
scratchpad của phiên, không vào repo):

| Ca | Kết quả |
|---|---|
| 1. Trước V731, tổ chức 2481 (chỉ akaChat), thêm nhân viên như Chat (akaAgent tắt, akaChat bật) | lỗi `app_access_package_required` (đúng lỗi khách gặp) |
| 2. Sau V731, cùng ca | thêm được; tài khoản SMS tự tạo `agent=false chat=false` |
| 3. Sau V731, tổ chức 7 (chưa tách quyền), cờ mặc định | thêm được; `agent=true chat=false` như trước |
| 4. Sau V731, tổ chức 27 (tách quyền, có gói SMS), cờ mặc định | lỗi `app_access_staff_limit` của chính nhân viên (hết suất nhân viên akaAgent), không liên quan tài khoản SMS; nhánh bật akaAgent cho tài khoản SMS chỉ có bài kiểm cục bộ |

Thân hàm trong lượt thử `dbe56be1…`, hậu kiểm của migration đạt. Đọc lại 15:50:43 VN: thân hàm vẫn `734f2729…`, ACL `b257be0d…`, không
có nhân viên / tài khoản thử nào, sổ chưa có V731. Chạy thử V730 trước đó (15:4x VN) dừng ở chốt sổ vì số đã bị lấy, không đổi gì.
Lượt thử chạy trigger thật nên làm nhảy dãy số id của `org_staff` / `auto_accounts` (không có dòng nào còn lại).

Chưa làm: khách thêm nhân viên thật sau khi apply.

## Đưa lên

Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply **ngoài giờ làm việc** ([luật 03/12/2026](POSTGREST_POOL_RECYCLE_20261203.md)),
trừ khi người dùng yêu cầu apply ngay và đã biết tác động. Gói dùng thử của tổ chức 2481 hết 11:39 VN 09/12/2026, nên muốn khách kịp
dùng thì apply tối 07/12 hoặc tối 08/12.

1. Đọc lại sổ migration (V731 còn trống; nếu đã có bản khác lấy số thì đổi số trong `scripts/build-v731-sql.cjs` rồi sinh lại) và md5
   hàm ngay trước khi apply; md5 khác thì dừng, đọc lại bản production.
2. ~~Chạy thử nguyên tệp trên production rồi huỷ, kèm một ca thêm nhân viên thử ở tổ chức tách quyền không có gói SMS~~ (15:50 VN
   07/12/2026, đạt). Qua `execute_sql` không dùng `BEGIN` / `ROLLBACK` tường minh: để cả chuỗi lệnh là một giao dịch ngầm và kết thúc
   bằng một khối `RAISE EXCEPTION` mang kết quả, lỗi giữa chừng hay ở cuối đều huỷ hết.
3. ~~Apply~~ (17:01:32 VN 07/12/2026, sổ `20261207100132`) đúng một tệp `migrations/migration_v731_sms_auto_account_app_access.sql`, ghi dòng sổ `migration_v731_sms_auto_account_app_access`
   với `statements` = nguyên văn tệp (md5 sổ = md5 tệp `411fefd5c5a3d2c956f5e69780d1e731`).
4. ~~Hậu kiểm~~ (đạt, xem biên nhận): md5 hàm `dbe56be1…`, chủ / thuộc tính / ACL (`b257be0d…`), thời gian PostgREST nạp lại schema, lỗi 5xx; ghi biên nhận ở
   `migrations/snapshots/sms-auto-account-app-access-v731/apply-receipt.json` và cập nhật tài liệu này.

Có hiệu lực ngay sau khi apply với mọi ứng dụng (akaChat Web, akaAgent Web / Desktop / iOS), không cần cập nhật app.

Gỡ: `migrations/rollback_v731_sms_auto_account_app_access.sql` (md5 `e718ddc54ecf62af6930232ce5c56abc`; chỉ chạy khi thân hàm đang là
bản V731; cũng nạp lại schema). Sau khi gỡ, lỗi cũ quay lại; tài khoản SMS đã tạo trong lúc V731 chạy giữ nguyên.

## Giới hạn và việc chưa làm

- Chat API trả nguyên mã lỗi DB cho các lỗi quyền khác khi thêm nhân viên (ví dụ `app_access_staff_limit` khi hết suất): **đã sửa,
  chưa deploy**. Câu lỗi Chat API (07/12/2026; người dùng: "Chạy đi" sau khi được hỏi có đổi sang câu tiếng Việt không): akaAgentChatApi nhánh `claude/kind-goodall-be68g5` (từ `dev` `f0d7b75`, commit `9bef4fe`, merge `dev` qua aligoinc/akaAgentChatApi#248, chưa deploy): `sendFailure` của `apps/chat-api/src/chatStaffManagementRoutes.ts` nhận mã `app_access_*` trong câu lỗi DB qua `appAccessErrorFromDatabase` (`appAccessRoutes.ts`, dùng chung bộ câu sẵn có của route quyền sử dụng) và trả `{ error: <mã>, message: <câu tiếng Việt> }`, vẫn HTTP 400 vì ChatWeb (`isStaleRecordError`) coi 404 / 409 lúc đang sửa là "bản ghi vừa bị thay đổi" và thay mất câu; lỗi khác giữ nguyên. Kiểm: typecheck, bài route mới (hỏng trên mã cũ), cả bộ vitest 3.803 đạt / 52 bỏ qua. ChatWeb không cần sửa (hiện `message`).
- Tài khoản SMS tạo ở trạng thái tắt akaAgent không tự bật khi tổ chức mua gói SMS sau này; quản trị bật ở phần quyền sử dụng.
- Hàm tính suất trước lệnh ghi mà không lấy khoá riêng của nhân viên. Nếu đúng lúc đó có lệnh khác thêm tài khoản SMS bật akaAgent cho
  cùng nhân viên làm hết suất, hàm kiểm quyền vẫn từ chối như trước V731 (không cấp quá suất).
