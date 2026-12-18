# Đăng tin BĐS: đợt 2 (tự đăng Batdongsan + Nhà Tốt)

Làm ngày 08/12/2026, theo [phương án](BDS_LISTING_POST_PLAN.md) mục 3.10–3.12 và [đợt 1](BDS_LISTING_POST_DOT1.md). Anh giao làm theo thứ tự
đợt 2 → 3 → 4 ("ok làm theo thứ tự đi"). Thử trên trang thật theo câu anh chốt: "Cho nhập thử, không đăng".

## 0. Tình trạng

- Code trên nhánh `claude/bds-listing-post`, **chưa mở PR, chưa merge**.
- **V740 chưa apply** (`migrations/migration_v740_listing_post_runner.sql` + bản gỡ, sinh bằng `node scripts/build-v740-sql.cjs`). Phải apply sau V738.
  V738 cũng đổi trong đợt này (RPC quyền trả thêm `autoPost`), vẫn chưa apply.
- Desktop chưa build / phát hành.
- **Chưa đăng thật tin nào.** Trang kết quả sau khi bấm gửi của cả hai trang chưa từng thấy (mục 7).
- Câu cho khách ở mục 5: anh đã duyệt từng câu 09/12/2026 (qua hộp chọn).
- Sửa một tin / cả nhóm đã làm (mục 1a), chỉ kiểm bằng DB giả và form trong Chromium, chưa chạy trong app thật.

## 1. Đã làm

| Phần | Chỗ |
|---|---|
| Một lượt data của chiến dịch đăng tin: đọc tin gốc, đổi sang dữ liệu của trang, tải ảnh về máy, chạy block theo thứ tự, so phí trang báo với phí tối đa, ghi dấu "sắp gửi" ngay trước cú bấm gửi, báo kết quả; đã bấm gửi mà không rõ kết quả thì không gửi lại | `src/main/engineAdapters/web/listingPostTarget.ts` |
| Tên block, mã lỗi WP01–WP08, đổi tin gốc sang dữ liệu block (giá trị + mã nút chọn của trang, chữ cần gõ theo dấu thập phân của trang), đọc cài đặt chiến dịch | `src/shared/listingPostRun.ts` |
| Nối vào engine v2 web: chiến dịch `web_post_*` chạy bằng tài khoản Website đúng trang, nghỉ giữa hai tin theo `minSleepSeconds` / cài đặt chiến dịch, cổng tổ chức + hạn mức riêng | `desktopWebRunner.ts`, `campaignScheduler.ts` (`openListingPostUnit`, `runListingPostEngineTarget`, `webBlockRunner`) |
| Lưu tin: chiến dịch tạo ở trạng thái tạm dừng, thêm data, rồi mới chuyển "chờ xử lý" khi `autoPost` bật (không để bộ lập lịch nhận chiến dịch trước khi có data) | `src/main/services/listingPostService.ts` |
| Block `[engine] web_post_<trang>_*`: code ở `scripts/listing-post/blocks/` (`*.block.js` + script trang `*.page.js`), bộ sinh ghép rồi chèn vào DB | `scripts/build-v740-sql.cjs` |
| DB (V740): hàm `aka_agent_web_post_org_enabled`, vá cổng claim (chiến dịch `web_post_*` theo `web_post.campaigns`, quét data giữ `web_scan.campaigns`), vá hạn mức (`web_post_*` mặc định 5 tin / ngày, trần 20, theo `web_post.campaigns.limits`), 8 mã lỗi + 11 chính sách (gồm NET01 riêng cho đăng tin), 6 block, `autoPost = true` | `migrations/migration_v740_listing_post_runner.sql` |

### 1a. Sửa một tin / cả nhóm (phương án mục 3.8)

| Phần | Chỗ |
|---|---|
| Nút **Sửa** ở danh sách chiến dịch mở form tin đã lưu rồi vào luôn bước sửa; form xem có thêm nút **Sửa tin** cạnh Nhân bản tin | `CampaignPanel.tsx`, `ListingPostFormModal.tsx` (`startEdit`, `startEditing`) |
| Đọc nhóm (chiến dịch tạo cùng lúc, cùng `groupId`) và trạng thái từng chiến dịch: **sửa được** (dòng data còn chờ / tạm dừng), **không đổi** (đã chạy tin: dòng data đã xong, chiến dịch hoàn thành), **đang đăng** | IPC `listing-post:call` `group` → `getListingGroup`; `listingMemberState` ở `src/shared/listingPost.ts` |
| Nhóm có từ 2 chiến dịch thì hỏi "Chỉ chiến dịch này" / "Cả nhóm (N chiến dịch)". Chiến dịch mở đã chạy tin mà còn chiến dịch khác sửa được thì hỏi sửa các chiến dịch còn lại; không còn gì sửa được thì báo lý do, giữ chế độ xem | `ListingPostFormModal.tsx` |
| Sửa một: chỉ hiện trang của chiến dịch đó, không đổi tài khoản. Cả nhóm: chiến dịch đã có giữ tài khoản, chiến dịch không đổi hiện lý do ở dòng của trang, chọn được tài khoản cho trang chưa có trong nhóm (thêm chiến dịch vào nhóm). Không bỏ được chiến dịch khỏi nhóm ở đây (muốn bỏ thì xoá chiến dịch) | form + `updateListingPost` |
| Lưu thay đổi: nội dung mới thành **một tin gốc mới** cùng nhóm; chiến dịch sửa được trỏ sang tin mới (tên, lịch, sửa riêng / cài đặt của trang, dòng data `listing:<mã mới>`), chiến dịch đã chạy tin giữ tin cũ (lịch sử đúng với tin đã đăng). Chiến dịch "chờ xử lý" được tạm dừng trước khi ghi (DB từ chối khi bộ lập lịch đang nhận ⇒ "đang đăng", bỏ qua) rồi bật lại; chiến dịch đang tạm dừng sửa xong vẫn tạm dừng. Tạm dừng xong mà tin vừa chạy xong thì không sửa, trả lại trạng thái cũ | IPC `update` → `updateListingPost`, `updateListingCampaign` |
| Bấm Lưu lại khi tin chưa đổi dùng lại mã lần lưu: không tạo tin gốc / chiến dịch trùng | `createListingPost` theo `requestId` |
| Đóng form sửa khi chưa lưu: hỏi bỏ thay đổi (không có Lưu nháp khi sửa) | form |

Không cần đổi DB: dùng lệnh `create` của RPC V738 (cùng `groupId`), `aka_agent_set_desktop_campaign_status_v2` để tạm dừng / bật lại,
`updateCampaign(..., requireEditReady)` (chỉ ghi khi chiến dịch đang tạm dừng). Dòng data chiến dịch đăng tin chèn thẳng nên không có khoá
canonical, đổi `uid` được (đã đọc trigger `aka_agent_guard_canonical_campaign_input_payload` production 08/12).

Block theo trang:

| Block | Việc | Trả |
|---|---|---|
| `web_post_batdongsan_fill` | Mở Tạo tin đăng, điền phần đầu (nhu cầu, địa chỉ, loại BĐS, đơn vị giá), gõ diện tích + giá, chờ phần sau hiện rồi điền (pháp lý, nội thất, số phòng / tầng, hướng), gõ đường vào, mặt tiền, tiêu đề, mô tả, bấm Tiếp tục | `{ step: 2 }` hoặc lý do dừng |
| `web_post_batdongsan_photos` | Tải ảnh lên (ảnh đầu là ảnh bìa), chờ bộ đếm "(N/25)" đủ, bấm Tiếp tục | `{ step: 3, count }` |
| `web_post_batdongsan_config` | Chọn gói (Tin Thường = `type=5`) + số ngày, đọc "Tổng tiền". Không bấm thanh toán | `{ fee, feeText, days, durations, promo }` |
| `web_post_batdongsan_submit` | Bấm nút gửi cuối (`click_continue`), chờ trang kết quả tối đa 90 giây | `{ posted, listingId, link }` / `needsTopUp` / `payStep` / `siteError` / `notClicked` / `timedOut` |
| `web_post_nhatot_fill` | Mở trang đăng tin, chọn danh mục + nhu cầu, địa chỉ (hộp Chọn địa chỉ, tên đường, số nhà), đặc điểm, "Bạn là", gõ diện tích / kích thước / tiêu đề / giá / mô tả, tải ảnh, đọc lỗi ô | `{ ready: true, address }` |
| `web_post_nhatot_submit` | Bấm "Đăng tin", chờ trang kết quả tối đa 90 giây | như Batdongsan |

Script trang trả `{ pending }` khi trang chưa sẵn sàng, block gọi lại tới hạn (`evaluateReady`). Ô cần gõ chữ thật được đánh dấu `data-aka-post` rồi
block gõ bằng `page.type`. Script trang `bds-*` ghép sau `post-common` + `bds-common`, `nhatot-*` sau `nhatot-common`: không khai lại tên đã có trong
phần ghép (lần đầu trùng `counter` làm block không chạy).

## 2. Thử trên trang thật (08/12/2026, nhập thử, không đăng)

Chạy script trang bằng trình duyệt của app Claude trên tài khoản thử của anh, tin mẫu nhà hẻm Nguyễn Thị Thập, Quận 7.

**Batdongsan** (tới bước 3, dừng trước nút gửi cuối, nháp đã xoá ở `/nguoi-ban/quan-ly-tin-nhap`):
- Bước 1 chỉ có Nhu cầu, Địa chỉ, Loại BĐS, Diện tích, Mức giá, Đơn vị. Phần "Thông tin khác" (pháp lý, nội thất, số phòng ngủ / tắm, số tầng, hướng
  nhà / ban công, đường vào, mặt tiền), liên hệ, tiêu đề, mô tả chỉ hiện sau khi ô giá có số ⇒ block điền hai lượt.
- Trang tự định dạng giá ("5.500.000.000") và nhận diện tích có dấu phẩy ("62,5"). Có "Gợi ý giá" và "Tổng trị giá (~88 triệu/m²)".
- Bấm Tiếp tục là trang tự lưu nháp ("Đã lưu nháp").
- Bước 2: ít nhất 3 ảnh, tối đa 25 ("(N/25)"), ảnh JPG / PNG / GIF tối đa 15 MB, ít nhất 100×100; ảnh lên `file4.batdongsan.com.vn/temp/…`; trang báo
  "Đã thêm ảnh thành công" bằng `role="alert"` (không được tính là lỗi).
- Bước 3 "Cấu hình & thanh toán": gói `type=0` VIP Kim Cương, `1` VIP Vàng, `3` VIP Bạc (66.240 đ/ngày), `5` Tin Thường; số ngày 15 / 30 / 60
  (Tin Thường 4.410 đ/ngày cho 15 ngày, 3.310 cho 30, 3.090 cho 60). Tài khoản thử đang có khuyến mãi "Miễn phí 1 tin thường 15 ngày cho Khách hàng
  mới" nên "Tổng tiền" là **0 đ**. Nút cuối: `button[data-tracking-id="click_continue"]`, nhãn `flow=new,type=5,duration=15,price_type=price/day`.

**Nhà Tốt** (điền tới trước nút "Đăng tin", không bấm "Lưu nháp", trang không tự lưu nháp):
- Hộp "Chọn địa chỉ" là `data-clad="Drawer"`. Trang tự điền địa chỉ lần trước, và ô đã có giá trị thì bấm không mở danh sách: ô đã đúng thì giữ,
  ô khác thì bấm nút xoá của ô rồi chọn lại.
- Tên đường gõ vào thì trang gợi ý "Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, …" theo từng phường, và "+ Thêm tên đường".
- Sau khi chọn ảnh trang dựng lại ô chọn tệp (mất dấu `data-aka-post`) ⇒ đếm ảnh `cdn.chotot.com/raw/` trên cả trang. Ảnh lên ngay khi chọn.
- Nút cuối trang: "Xem trước", "Lưu nháp", "Đăng tin" (`type="submit"`).

## 3. Chạy block thật trong Electron trên trang giả

Lượt thử trên trang thật chạy script trang bằng công cụ trình duyệt (cửa sổ đang hiện, gõ bằng phím của công cụ). Để thử đúng đường của app
(`PageController.type` / `uploadFile`, cửa sổ chạy ẩn), `scripts/listing-post/blocks-electron-smoke.cjs` chạy nguyên bộ chạy với code block V740
trong cửa sổ ẩn Electron trên trang giả dựng theo DOM thật (`fake-sites.cjs`; chặn mọi request https của phiên thử, không ra mạng). Tìm ra và đã sửa:
- **Cửa sổ chạy ẩn không phát `focus` / `blur` khi gọi `focus()`**: danh sách thả xuống của Nhà Tốt mở bằng focus nên không mở (lượt thử trên trang
  thật không thấy vì cửa sổ đang hiện). Nay phát tay `focus` + `focusin`, chưa mở thì bấm vào ô; rời ô phát `blur` + `focusout`.
- **Nhà Tốt có cả "Diện tích đất" lẫn "Diện tích sử dụng"**: hàm tìm ô theo nhãn lấy ô đứng sau trên trang nên diện tích gõ vào "Diện tích sử dụng",
  ô bắt buộc "Diện tích đất" bỏ trống. Nay xét nhãn theo thứ tự ưu tiên. Lượt thử trên trang thật nhiều khả năng cũng gõ nhầm ô như vậy.

## 4. Mã lỗi và cách xử lý (V740)

Tin đăng được thì theo mặc định của engine: tính một lượt, data hoàn thành, nghỉ đủ trước tin sau. Đã bấm gửi mà không rõ kết quả (block lỗi, không
thấy trang kết quả, trang đòi xác minh sau khi gửi) thì "không rõ kết quả", không gửi lại.

| Mã | Khi nào | Xử lý |
|---|---|---|
| WP01 | Trang đòi đăng nhập | Tin giữ lại, khoá riêng thao tác đăng tin của trang trên tài khoản 30 phút rồi thử lại |
| WP02 | Trang báo không đủ số dư / đòi nạp tiền | Tạm dừng chiến dịch, tin giữ lại |
| WP03 | Phí trang báo cao hơn phí tối đa | Tạm dừng chiến dịch trước khi gửi, tin giữ lại |
| WP04 | Trang báo ô sai / tin trùng / không có địa chỉ của tin | Ghi thất bại kèm câu trang báo, không gửi lại, chiến dịch chạy tiếp |
| WP05 | Không thấy ô / nút của form | Tạm dừng chiến dịch, tin giữ lại |
| WP06 | Tin gốc không còn / không qua bộ kiểm của trang lúc chạy (kể cả chưa đặt phí tối đa) | Tạm dừng chiến dịch, tin giữ lại |
| WP07 | Sau khi bấm gửi trang còn đòi thanh toán | Đóng tin, không gửi lại, tạm dừng chiến dịch |
| WP08 | Ảnh không có trên máy / kho hoặc trang không nhận ảnh | Tạm dừng chiến dịch, tin giữ lại |

Trang đòi xác minh truy cập trước khi gửi dùng lại WB01 của quét data; dừng lượt RUN01. Lỗi mạng trước khi bấm gửi là NET01, V740 thêm chính sách riêng cho hai thao tác đăng tin giống NET01 của Zalo (V500) và Facebook (V659): tin về hàng đợi, khoá thao tác đăng tin của trang đó 5 phút, 4 lần liền thì tạm dừng chiến dịch, dòng tiến trình "Kết nối mạng bị gián đoạn, tạm ngưng đăng tin <trang> tới <giờ>" (anh duyệt câu 09/12/2026). Không có dòng này thì dòng chung (chạy lại ngay, không bao giờ dừng) làm lượt mở trang + điền tin lặp lại mỗi vòng quét khi trang sập. Đây là em chọn theo cách anh đã chốt cho Zalo / Facebook, anh xem lại.

## 5. Câu cho khách (anh duyệt từng câu từ 09/12/2026; dòng ghi "duyệt" là đã chốt, còn lại là bản nháp)

Tiến trình:
- `📝 Đã đăng tin lên {trang}, đang chờ duyệt: {link}` (duyệt, anh đổi từ "Đã gửi tin lên {trang}, chờ trang duyệt")
- `ℹ️ Phí đăng tin trên {trang}: {phí} đ` (duyệt, anh đổi cách viết)

Lịch sử / ghi chú chiến dịch (tên mã, câu bước tiếp theo):
- WP01 "Chưa đăng nhập {trang}" · "Mở tab Trình duyệt của tài khoản, đăng nhập trang rồi chờ chiến dịch tự chạy lại" (duyệt)
- WP02 "Tài khoản trên trang không đủ số dư để đăng tin" · "Nạp tiền trên trang rồi bấm Tiếp tục chiến dịch" (duyệt)
- WP03 "Phí đăng tin cao hơn mức tối đa đã đặt: {Batdongsan báo phí 66.150 đ, mức tối đa đã đặt 50.000 đ}" · "Sửa phí tối đa của chiến dịch rồi bấm Tiếp tục" (duyệt)
- WP04 "Trang không nhận tin: {câu trang báo}" (duyệt)
- WP05 "Không điền được form đăng tin trên trang" (duyệt)
- WP06 "Tin chưa đủ thông tin để đăng lên trang: {lý do}" · "Sửa tin rồi bấm Tiếp tục" (duyệt)
- WP07 "Trang đòi thanh toán sau khi gửi tin: {…}" · "Kiểm tra tin trong trang quản lý tin của trang" (duyệt)
- WP08 "Không tải được ảnh của tin lên trang: {lý do}" · "Kiểm tra ảnh của tin rồi bấm Tiếp tục" (duyệt)
- Form (khi `autoPost` bật): "Tin sẽ được đăng lên trang theo lịch đã chọn khi app đang mở." (duyệt)

Sửa tin (`LISTING_EDIT_TEXT` ở `src/shared/listingPost.ts`, câu trong form ở `ListingPostFormModal.tsx` / `listingFormModel.ts`):
- Hỏi phạm vi: "Tin này đăng lên N trang (mỗi trang một chiến dịch). Sửa riêng chiến dịch này hay cả N chiến dịch?" (duyệt, anh chọn nói theo trang) · nút "Chỉ chiến dịch này" / "Cả N chiến dịch" (duyệt)
- Chiến dịch đã chạy tin: "Tin đã chạy (đã đăng hoặc trang đã trả kết quả), không đổi theo. Muốn sửa tin đã đăng phải sửa trên trang đó." (duyệt)
- Đang đăng: "Chiến dịch đang đăng tin, chưa sửa được. Bạn thử lại sau vài phút." (duyệt, anh bỏ "Vui lòng")
- Dải trên form: "Đang sửa riêng chiến dịch này. Các chiến dịch khác trong nhóm không đổi." / "Đang sửa cả nhóm: N chiến dịch đổi theo, K chiến dịch không đổi (xem phần Đăng lên đâu)." (duyệt)
- Sau khi lưu: "Đã lưu thay đổi cho N chiến dịch. Đã thêm M chiến dịch. {Trang} không đổi: {lý do}"; bật lại không được: "K chiến dịch chưa bật lại được, bấm Tiếp tục ở chiến dịch đó." (duyệt)
- Đóng khi chưa lưu: "Các thay đổi chưa lưu sẽ mất. Đóng form?" · "Bỏ thay đổi" / "Tiếp tục sửa" (duyệt)

## 6. Kiểm thử

| Lệnh | Kiểm |
|---|---|
| `node scripts/listing-post/logic-smoke.cjs` | 209: logic tin gốc, bộ trường, đổi sang trang |
| `node scripts/listing-post/runner-smoke.cjs` | 40: bộ chạy với block giả (thứ tự block, phí, dấu sắp gửi, mã WP + pha, dọn ảnh tạm, mã khớp bộ sinh) |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v740-smoke.cjs` | 49: V740 trên PostgreSQL 17 (từ chối khi thiếu V738 / NET01 / thân khác bản đã đọc, apply, công tắc theo tổ chức, hạn mức 5 / 20 tách khỏi quét data, chính sách gồm NET01, gỡ (bỏ cả khoá NET01 của đăng tin) rồi apply lại) |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v738-smoke.cjs` | 54: V738 (thêm `autoPost` của RPC quyền) |
| `node scripts/listing-post/blocks-electron-smoke.cjs [thư mục ra]` | 7: block thật trong Electron trên trang giả (mục 3) |
| `node scripts/listing-post/edit-smoke.cjs` | 14: sửa một / cả nhóm bằng dịch vụ thật trên DB giả (không đụng chiến dịch khác, bỏ qua chiến dịch đã chạy / đang đăng, thứ tự tạm dừng → ghi → bật lại, dòng data trỏ tin mới, thêm trang, Lưu lại không trùng, từ chối đổi tài khoản, giờ hẹn) |
| `node scripts/listing-post/run-form-ui-smoke.cjs` | 7 nhóm: form thật trong Chromium với IPC giả, nhóm 7 là sửa tin (hỏi phạm vi, khoá trang đã chạy tin, Lưu thay đổi, sửa một chỉ hiện trang đó, đóng khi chưa lưu, tin đã chạy thì giữ chế độ xem) |

Thân claim / hạn mức của V740 dựng từ `pg_get_functiondef` production đọc 08/12/2026 (`scripts/fixtures/listing-post/v740-live-20261208.json`);
migration dừng nếu thân đang chạy khác bản đó (một migration khác đã thay claim / hạn mức thì sinh lại V740 từ thân mới).

## 7. Chưa làm / chưa biết

- **Trang kết quả sau khi bấm gửi** của cả hai trang chưa từng thấy: script đọc kết quả mới nhận theo chữ / địa chỉ chung ("thành công", "chờ duyệt",
  mã tin trong địa chỉ). Cần đăng thật một tin trên mỗi trang (hỏi anh trước), rồi sửa `bds-result.page.js` / `nhatot-result.page.js`.
- **Phí Nhà Tốt**: chỉ biết sau khi bấm "Đăng tin" (trang có thể đòi đồng tốt / thanh toán) ⇒ hiện xử lý là WP07 (đóng tin, tạm dừng để khách kiểm tra).
  Chưa so được phí với phí tối đa trước khi gửi.
- Batdongsan đơn vị giá "Thoả thuận" (không gõ giá): chưa thử phần sau của form có hiện khi không nhập giá không.
- Batdongsan địa chỉ theo bản mới sau sáp nhập (bật nút chuyển, chọn phường mới) và hộp gợi ý phường mới sau khi xác nhận: chưa thử trên trang thật.
- Nhà Tốt tên đường: lấy gợi ý đầu khớp tên đường, chưa ưu tiên gợi ý cùng phường của tin.
- Chạy nguyên block trong app Desktop với tài khoản thật: cần V738 + V740 có trên DB (app đọc block từ DB).
- Sửa tin: tin bị trang từ chối (WP04) cũng tính là đã chạy (dòng data đã xong) nên không sửa được, muốn đăng lại thì Nhân bản tin. Sửa không đổi
  tin đã lên trang (batdongsan tính phí từ lần sửa thứ 4). Chưa chạy trong app thật.

## 8. Thứ tự đưa lên

1. Apply V738 p1 → p2 → V740 **ngoài giờ làm việc** (thêm cột, tạo / thay hàm: PostgREST nạp lại schema). V740 đặt `autoPost = true`, công tắc
   `web_post.campaigns` vẫn chỉ tổ chức 1 (mở mọi tổ chức từ 09:10 VN 12/12/2026).
2. Build Desktop, thử với tổ chức 1: tài khoản Batdongsan / Nhà Tốt thật, chạy tới trước nút gửi; rồi đăng thật một tin mỗi trang (hỏi anh trước),
   sửa script đọc kết quả theo trang thật.
3. Mở cho tổ chức khác bằng `web_post.campaigns` (`organizationIds` hoặc `mode: all`), không cần migration. Tắt tự đăng mà vẫn cho lưu tin:
   bỏ `autoPost`.
