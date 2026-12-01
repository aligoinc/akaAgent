# V696: tạo / sửa / thêm data chiến dịch Facebook từ Web

Ngày 30/11/2026. Phần DB của form Facebook trên Web (phương án [WEB_FACEBOOK_CAMPAIGN_FORM_PLAN.md](WEB_FACEBOOK_CAMPAIGN_FORM_PLAN.md);
API và giao diện ở akaAgentWebApp nhánh `claude/web-facebook-campaign-form`, `docs/WEB_FACEBOOK_CAMPAIGN_FORM.md`).

**Đã apply akachat 08:45:15 VN 01/12/2026** theo yêu cầu ("Hãy làm 1 và 2"; sổ `20261201014515`, md5 sổ = file `b16b2854…`, không apply lại; chạy thử trong giao dịch tự huỷ trước; PostgREST truy vấn schema 5,7 s, 0 lỗi 503; [biên nhận](../migrations/snapshots/web-facebook-campaign-form-v696/apply-receipt.json)). Công tắc `web.facebook_campaign_form` vẫn `audience: off`; API / Web chưa deploy.

## Nội dung ([migration](../migrations/migration_v696_web_facebook_campaign_form.sql), [gỡ](../migrations/rollback_v696_web_facebook_campaign_form.sql))

Chỉ thêm, không sửa bảng / hàm / quyền cũ:

- `auto_system_settings` `web.facebook_campaign_form` = `{"audience":"off","organizationIds":null,"actionIds":[5 loại]}`.
- `private.aka_agent_web_facebook_form_access(staff, org)` → `{enabled, actionIds}`: cần V476 bật cho tổ chức, đúng
  `audience` (admin akaBiz theo `org_staff.is_admin_akabiz`), gói Facebook (sản phẩm 3 / 10) còn hạn theo ngày Việt Nam,
  loại chiến dịch đang bật. `public.aka_agent_control_facebook_form_access` cho API.
- `private.aka_agent_web_facebook_validate_campaign`: loại Facebook, tài khoản Facebook của chính nhân viên, tài khoản phụ
  theo `allow_secondary_account`, chạy bằng Page chỉ ở loại hỗ trợ và Page phải có trong danh sách của tài khoản.
- `public.aka_agent_control_facebook_campaign_create(staff, org, key, campaign, inputs, status)`: một chiến dịch `direct`,
  tối đa 10.000 dòng (bỏ dòng UID rỗng), gọi lặp cùng khoá trả chiến dịch cũ.
- `public.aka_agent_control_facebook_campaign_update(staff, org, id, expected_updated_at, campaign)`: chỉ khi `tạm dừng`,
  đúng `updated_at`, không còn token / lease của bộ chạy, không đổi loại; cột không gửi giữ nguyên.
- `public.aka_agent_control_facebook_campaign_append(staff, org, id, key, inputs)`: từ chối khi đang chạy, lọc trùng,
  mở lại chiến dịch `hoàn thành`, gọi lặp cùng khoá không ghi thêm.
- EXECUTE chỉ `service_role` (hàm `private` không cấp cho ai).

Desktop không đổi gì: bản ghi Web tạo có cùng khoá bộ chạy đọc như bản ghi Desktop tạo (so trên 520 chiến dịch thật).

## Kiểm

`bash scripts/web-facebook-form/test_v696.sh` (PG16 cục bộ, 43 ca: quyền, từng mã lỗi, gọi lặp, sửa khi đang chạy, thêm data,
gỡ, apply lại). Kèm bản ghi thật của hàm dựng Web: `BUILDER_CASES=<cases.jsonl> bash …` (48 ca; tạo file bằng akaAgentWebApp
`npx tsx scripts/facebook-form/builder-sql-cases.mts`).

Thêm (kiểm thử 01/12/2026, anh: "Kiểm thử"):
- `DUMP_ROWS=<tệp>` in các hàng `auto_campaigns` hàm dựng Web vừa ghi; `AFTER_SETUP='<lệnh>'` chạy lệnh trên DB đã có V696
  (`PG_SOCKET`, `PG_PORT`), dùng cho service API thật của WebApp (`scripts/facebook-form/api-db-contract.mts`).
- `node scripts/web-facebook-form/runner-parity.cjs <pairs.jsonl>` nạp nguyên `CampaignScheduler` và so biến workflow
  (`buildVariablesV2`), mã + hạn mức từng thao tác (`campaignQuotaCodes`, `resolveCampaignActionQuotaLimit`) và thời gian nghỉ giữa
  2 data của bản ghi trước / sau khi qua form Web; `--fresh <rows.jsonl>` cho hàng Web tạo mới. Không gọi DB / Facebook (tải media,
  cài đặt Facebook là bản giả cố định, trần comment 20).
- Kết quả và 7 lỗi đã sửa ở phía WebApp: akaAgentWebApp `docs/WEB_FACEBOOK_CAMPAIGN_FORM.md` mục "Kiểm thử 01/12/2026". 485/485
  (hàm dùng chung) và 437/437 (qua API → DB) chiến dịch Desktop thật giữ nguyên mọi giá trị bộ chạy dùng; 48 bị từ chối khi sửa vì
  lịch sai mà Desktop cũng chặn. V696 không đổi.
