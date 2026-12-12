# Gửi ảnh / tệp Zalo: HTTP 5xx lúc tải lên (V769) và gửi lại phần chữ bị Zalo từ chối (127)

Trạng thái (12/12/2026): code + migration ở nhánh `claude/zalo-media-500-missing-text-1b89b0` (akaAgent) và `claude/zalo-media-upload-5xx` (akaAgentChatApi).
**V769 đã apply akachat 12:19:57 VN 12/12/2026** theo yêu cầu ("apply đi"; sổ `20261212051956`, md5 sổ = file `87a93479…`, không apply lại;
[biên nhận](../migrations/snapshots/zalo-upload-5xx-v769/apply-receipt.json)). Phần gửi lại chữ chưa có tác dụng: **chưa build Desktop / App Server, chưa deploy Fly.** Viết là V767, đổi số vì sổ đã có `migration_v767_facebook_page_inbox_recipient`.

## 1. HTTP 5xx lúc tải tệp lên

**Vấn đề.** Máy chủ tệp của Zalo (hoặc proxy của khách) trả HTTP 500 / 502 / 503 / 504 cho yêu cầu *tải tệp lên*. Lúc đó chưa có yêu cầu gửi tin nào nên người
nhận chắc chắn chưa nhận gì, nhưng engine ghi UNK01 "không rõ đã gửi" và đóng người nhận. 08 → 12/12/2026: 371 lượt, tất cả ở tài khoản có gắn proxy (4 tổ
chức), 0 lượt ở ~2.356 tài khoản không proxy.

**Sửa.** Xử lý như lỗi mạng NET01 đang có: về hàng đợi, không tính lượt, tạm ngưng tài khoản 5 phút, 4 lần liền thì tạm dừng chiến dịch. Không thêm mã, câu hay
chính sách.

| Tình huống | Trước | Sau |
|---|---|---|
| 5xx lúc tải lên, chưa có yêu cầu gửi (`uploads` ≥ 1, `zaloRequestStarted` = false) | UNK01, đóng người nhận, tính lượt | NET01, về hàng đợi |
| 5xx khi đã có yêu cầu gửi (`zaloRequestStarted` = true) | UNK01 | **không đổi** (gửi lại có thể trùng) |
| 5xx mà không có số đo hàng rào | UNK01 | không đổi |
| Chữ đã tới rồi tệp bị 5xx lúc tải lên | đóng | vẫn đóng, không gửi lại (người nhận đã có chữ) |
| HTTP 4xx (413…), mã Zalo | như cũ | không đổi |

- **DB**: [V769](../migrations/migration_v769_zalo_upload_http_5xx_not_sent.sql) thêm một đoạn vào `aka_agent_engine_report_v1` (md5 `e23b7abd…` (bản V765) → `36f0ae0f…`), có tác
  dụng ngay với app đang chạy có gửi số đo (Desktop ≥ 11.4, App Server, Fly). Thay thân hàm nên PostgREST nạp lại schema: **apply ngoài giờ làm việc**.
- **App**: hàng rào `CampaignMediaExecution` đánh dấu "chưa gửi" cho 5xx lúc tải lên (Desktop và ChatApi), lõi `classifyZaloError` nhận dấu đó. Nhờ vậy lần hỏng
  còn được thử lại tại chỗ một lần như các lỗi tải lên khác.

## 2. Người lạ đã nhận ảnh nhưng thiếu chữ (Z127)

**Vấn đề.** Từ 2 tệp trở lên (hoặc 1 video) app gửi tệp trước rồi gửi chữ riêng. Zalo từ chối phần chữ bằng mã 127 khi tài khoản vừa nhắn người lạ khác chưa lâu:
dưới 300 giây hỏng 8–19%, từ 360 giây gần như không còn (348.751 lượt, 26/11 → 12/12). 7.329 người nhận ở 326 tài khoản chỉ nhận được ảnh. 16 / 16 lần gửi lại
sau 5–30 phút đều được.

**Sửa.** Lõi chờ 6 phút rồi gửi lại **đúng phần chữ, một lần**, trong cùng lượt data đó. Không bao giờ gửi lại ảnh.

- Câu trong tiến trình (duyệt 12/12/2026): `⏳ Lan đã nhận ảnh nhưng Zalo chưa cho gửi chữ, 6 phút nữa gửi lại phần chữ` ("ảnh" / "video" / "tệp" theo loại đã gửi).
- Gửi lại được: một dòng "thành công", tính một lượt, **không** khoá "nhắn người lạ" 30 phút. Vẫn 127: ghi y như trước, không gửi lần ba.
- Chỉ áp cho nhắn người lạ, mã 127, tệp trước chữ sau. Tin một ảnh (chữ là chú thích), nhắn bạn bè, nhắn group, gửi dạng chia sẻ không đổi.
- Trong lúc chờ vẫn giữ lease bằng nhịp tim; tài khoản bận thêm 6 phút nên chiến dịch khác của tài khoản phải chờ (trước đây tài khoản bị khoá nhắn người lạ 30 phút).
- Dừng ngay và ghi như trước khi: khách tạm dừng trên máy (≤ 1 giây), tạm dừng trên Web / đăng xuất (≤ 1 nhịp tim 60 giây, và hỏi lại DB ngay trước lúc gửi), thoát
  app, mất quyền giữ lượt, lượt data đã bị đóng ở nơi khác, máy vừa ngủ dậy (chậm quá 2 phút).
- Không chờ khi chờ xong sẽ quá giờ dừng trong ngày của chiến dịch (không cài thì 23:59), hoặc không đọc được giờ của DB.
- App tắt đột ngột giữa lúc chờ: lượt đóng SYS02 như mọi lượt đang gửi dở, người nhận không bị gửi lại.

**Tắt nhanh, không cần phát hành app** (thêm khoá vào dòng `zalo.media_send`, hiện chưa có dòng nào = mọi phần bật; Desktop / App Server / Fly đọc lại trong vài phút):

```sql
INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
VALUES ('zalo.media_send', '{"resendText": false}', 'Công tắc gửi tệp Zalo (docs/ZALO_VIDEO_SEND_PLAN.md V10)', false, true);
```

**Chỗ sửa**: `StepResume` ([contracts.ts](../packages/campaign-engine/src/contracts.ts)), `resumeStep` ([runUnit.ts](../packages/campaign-engine/src/runUnit.ts)), `resendText`
([messagePhone.ts](../packages/campaign-engine/src/zalo/messagePhone.ts)), hằng 6 phút + `withinDispatchDay` ([media.ts](../packages/campaign-engine/src/zalo/media.ts)), hai cổng gửi.
Trên Fly lần gửi lại dùng khoá lệnh riêng `send_content-retry1` (cùng khoá thì Chat Core trả kết quả cũ chứ không gửi).

**Đo sau khi phát hành**: `auto_campaign_details.data->'resume'->>'result'` = `sent` (gửi lại được) / `failed` (vẫn hỏng) / `skipped_stopping`, `skipped_late`,
`skipped_ownership_lost`, `skipped_check_failed` (không gửi). Lọc `account_id` hoặc `campaign_id`, đừng quét cả bảng theo thời gian.

## Kiểm

```bash
CHAT_REPO=../akaAgentChatApi LC_ALL=C node scripts/campaign-outcome-engine-v769-smoke.cjs
```
```bash
CHAT_REPO=../akaAgentChatApi LC_ALL=C node scripts/campaign-outcome-engine-text-resend-smoke.cjs --seeds 80
```

- V769: bảng so mọi tổ hợp tín hiệu trước / sau, chỉ đúng nhóm ở mục 1 đổi; bản lõi cũ lẫn lõi mới; gỡ trả đúng thân cũ.
- Gửi lại phần chữ: đồng hồ ảo + lõi thật + PostgreSQL 17, các ca dừng ở trên, chạy ngẫu nhiên; bất biến không ai nhận hai album hay hai phần chữ.
  Thêm `--full`: DB dựng với mọi hàm engine như production (có job dọn V761): job chạy giữa lúc chờ không đụng lượt đang chờ; mất mạng tới khi lease hết hạn
  (job đóng lượt, hoặc chiến dịch khác của tài khoản nhận chỗ) thì có mạng lại cũng không gửi, người đã nhận ảnh không về hàng đợi.
- Bộ lập lịch App Server thật (`scripts/engine-v2-server-runtime-scheduler-smoke.cjs`, chờ rút còn 4 giây): gửi lại được; lượt quét và bộ lập lịch thứ hai chen vào
  không gửi gì; tạm dừng, dừng App Server, App Server chết giữa lúc chờ đều không gửi trùng, chạy lại chỉ gửi người còn lại.
- Bản cố tình làm hỏng (gửi lại cả ảnh, gửi chữ hai lần, bỏ kiểm dừng) bị cả hai bài trên bắt.
- Giả lập gửi bằng zca-js thật, máy Zalo giả trả 5xx / 127 ngẫu nhiên: `scripts/zalo-video-fuzz/send-sim.cjs` (Desktop), `fly-sim.cjs` (Fly).
- Bộ kịch bản sự cố: `SCENARIO_V687=1 SCENARIO_V698=1 SCENARIO_V759=1 SCENARIO_V769=1 SCENARIO_UPLOAD_5XX=0.06 SCENARIO_TEXT_127=0.25 node scripts/engine-v2-scenarios/run.cjs`.

Chưa gửi thử trên Zalo thật.

## Thứ tự đưa lên

1. ~~Apply V769~~ (xong 12/12/2026, có tác dụng ngay cho việc 1).
2. ChatApi: deploy `zalo_runtime` rồi `worker`. Worker bản cũ gặp runtime mới thì vẫn xử lý như trước.
3. Build Desktop + App Server.

Gỡ: [bản gỡ V769](../migrations/rollback_v769_zalo_upload_http_5xx_not_sent.sql); việc 2 tắt bằng công tắc.
