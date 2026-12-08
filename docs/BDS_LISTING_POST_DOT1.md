# Đăng tin BĐS: đợt 1 (form + aka nhập liệu, chưa tự đăng)

Làm ngày 08/12/2026, theo [phương án](BDS_LISTING_POST_PLAN.md) mục 7 (đợt 1) và [kết quả đợt 0](BDS_LISTING_POST_DOT0.md). Anh tiếp quản từ dung688
và giao em code đợt 1.

## 0. Tình trạng

- Code trên nhánh `claude/bds-listing-post`, **chưa mở PR, chưa merge**.
- Migration **V738 chưa apply** (p1 + p2 + hai bản gỡ ở `migrations/`, sinh bằng `node scripts/build-v738-sql.cjs`, `--check` so tệp).
- Desktop chưa build / phát hành. Không đổi API / Web / ChatApi.
- AI đã gọi thật 08/12/2026 trên 8 tin mẫu tự soạn (mục 6), bằng thân yêu cầu y như app nhưng gửi thẳng Anthropic, không qua API Web (cấu hình
  `ai_form_configs` của V738 chưa có trên DB). Hai dòng `ai_form_configs` (`listing.post.read`, `listing.post.coordinator`, model 39 Sonnet 5.5)
  do V738 tạo; lời dặn ở `scripts/listing-post/prompts/`. Bài kiểm giao diện dùng câu trả lời AI giả.
- Câu cho khách ở mục 4 là bản nháp, chờ anh duyệt.

## 1. Đã làm

| Phần | Chỗ |
|---|---|
| Tin gốc, bộ trường Batdongsan / Nhà Tốt, đổi tin gốc sang trường của trang, bộ kiểm, gộp kết quả AI theo từng ô, Hoàn tác, chặn lưu | `src/shared/listingPost.ts` |
| DB: cột `auto_accounts.web_site`, tin gốc `private.auto_listing_posts`, bộ trường `private.auto_listing_site_specs`, nháp `private.auto_listing_post_drafts`, RPC `aka_agent_listing_post_v1`, 6 thao tác + 6 loại chiến dịch `web_post_<trang>` (tắt), công tắc `web_post.campaigns` (tổ chức 1), 2 cấu hình AI | `migrations/migration_v738_listing_post_p1.sql`, `_p2.sql` |
| Tài khoản theo trang (Batdongsan, Nhà Tốt) trong form thêm tài khoản; tab Trình duyệt mở trang chủ của trang | `AccountPanel.tsx`, `BrowserPage.tsx`, `accountRepository.ts` |
| Lưu = một tin gốc + mỗi tài khoản một chiến dịch `web_post_<trang>` (tạm dừng, ghi chú "Đã lưu tin, chờ bản app có tự đăng tin."), cùng `groupId`; lưu hỏng giữa chừng thì gỡ chiến dịch vừa tạo | `src/main/services/listingPostService.ts` |
| aka nhập liệu: AI đọc (chữ, nội dung tệp, ảnh; 5 ảnh mỗi lần gọi) rồi AI điều phối | `src/main/services/listingPostAiService.ts` |
| Kênh IPC `listing-post:call` (access, nháp, lưu, đọc tin, lượt AI) | `src/main/ipc/handlers/listingPostHandlers.ts` |
| Form hai cột: cột trái là trang + tài khoản + giờ đăng, tin gốc (ô nhập thật, ghi nguồn), tiêu đề / mô tả (đếm ký tự theo giới hạn từng trang, "Nhờ aka viết lại"), ảnh (thư viện media, đổi thứ tự, ảnh bìa), thẻ theo từng trang (giá trị gửi trang, sửa riêng / đưa về giá trị chung, cài đặt đăng); cột phải là aka nhập liệu (khung chat, mục cần xem kèm nút trả lời nhanh, gửi chữ / ảnh / Excel / CSV / TXT, kéo thả, dán ảnh, Hoàn tác từng lượt); chân form: Xem trước tin đăng, Lưu nháp, Lưu (N chiến dịch) kèm lý do chưa lưu được | `src/renderer/src/components/ListingPost/` |
| Nút "Đăng tin BĐS" cạnh "Thêm bằng Agent" (khi tổ chức bật); mở / sửa / nhân bản chiến dịch `web_post_*` mở form này (đợt 1 chỉ xem, có "Nhân bản tin") | `CampaignPanel.tsx` |

Cách gộp kết quả AI (phương án mục 3.5): AI không ghi đè ô khách tự nhập / đã trả lời; dữ kiện mới khác ô đó thì code tạo mục "Khác với ô bạn nhập".
Tiêu đề / mô tả AI chỉ viết khi ô trống hoặc đang là bản AI viết. Khách điền thẳng vào ô thì mục hỏi về ô đó tự đóng. Bấm Lưu khi còn ô khách tự nhập
chưa được aka xem thì aka kiểm một lượt (chỉ AI điều phối) trước; aka lỗi thì vẫn lưu khi bộ kiểm của code đạt. Ảnh AI xếp là "ảnh để đăng" được tải
bản gốc lên thư viện media rồi thêm vào phần Ảnh; ảnh gửi AI là bản thu nhỏ (cạnh dài 1.600 px, JPEG).

## 2. Chưa làm (theo phương án)

- Bộ chạy đăng tin, mã lỗi, hạn mức, phí tối đa khi chạy, "Điền thử lên trang", sửa một / cả nhóm chiến dịch: đợt 2.
- Chọn đúng mục trong danh sách địa chỉ / dự án của từng trang (code so tên): cần danh mục của trang, làm cùng bộ chạy ở đợt 2. Đợt 1 giữ chữ AI tách.
- Đọc PDF / Word, đọc link: để sau (app chưa có bộ đọc). Tệp nhiều tin (mỗi dòng một tin): sau đợt 2.
- 4 trang còn lại (Cafeland, Alonhadat, Muaban, Guland): sau 2 trang đầu.

## 3. Thứ tự đưa lên

1. Apply V738 p1 rồi p2 **ngoài giờ làm việc** (thêm cột vào `auto_accounts`, tạo hàm: PostgREST nạp lại schema). p1 kiểm quyền Desktop theo cột.
2. Build + phát hành Desktop. Desktop cũ không đọc cột `web_site` nên không ảnh hưởng; Desktop mới gặp DB chưa có V738 thì tắt tính năng.
3. Thử với tổ chức 1 (`web_post.campaigns` = `{"organizationIds":[1]}`): tạo tài khoản Batdongsan / Nhà Tốt, nhập tin bằng aka với dữ liệu thật,
   lưu, xem chiến dịch.

## 4. Câu cho khách (bản nháp, chờ anh duyệt)

Form:
- Nút "Đăng tin BĐS"; tiêu đề "Đăng tin BĐS" / "Tin đăng BĐS" (chỉ xem).
- "Đăng lên đâu", "Không đăng lên {trang}", "Chưa có tài khoản {trang}. Thêm ở Tài khoản, chọn loại {trang}.", "Mở trình duyệt".
- "Thời gian đăng": "Ngay khi lưu" / "Hẹn giờ".
- "Thông tin tin đăng" (Loại tin, Địa chỉ, Diện tích và giá, Đặc điểm, Tiêu đề và mô tả, Ảnh); nguồn dưới ô: "Bạn nhập", "Bạn trả lời aka",
  "aka điền · {nguồn}", "aka viết"; lỗi ô: "Không đọc được giá trị này.", "Giá trị ngoài khoảng cho phép."; "Nhờ aka viết lại".
- Ảnh: "Ảnh bìa", "Thêm ảnh", "{trang} 3–24 ảnh", "{trang} ít nhất 3 ảnh".
- "Theo từng trang": "Đủ thông tin" / "Chưa đủ: N mục", "Sửa riêng", "Đưa về giá trị chung", "Chưa có", "Cài đặt đăng", "Gói đăng", "Số ngày đăng",
  "Ít nhất trang cho phép", "Bạn là", "Phí tối đa mỗi tin", "App không tự nạp tiền vào tài khoản trang.", "Không đọc được số tiền này.".
- Chân form: "Xem trước tin đăng", "Lưu nháp", "Lưu (N chiến dịch)", "Bấm Lưu: aka kiểm các ô bạn vừa nhập trước khi lưu.",
  "Bản app này lưu tin thành chiến dịch, chưa tự đăng lên trang."
- Lưu xong: "Đã lưu N chiến dịch đăng tin. Bản app này lưu tin thành chiến dịch, chưa tự đăng lên trang."
- aka còn mục chặn lúc bấm Lưu: "aka cần bạn xác nhận N mục trước khi lưu (xem cột bên phải)."
- Nháp: "Bạn có nháp tin đăng lưu lúc {giờ}." ("Mở nháp" / "Bỏ nháp"), "Nháp lưu lúc {giờ}", đóng khi chưa lưu: "Tin chưa lưu. Lưu nháp trước khi đóng?"
  ("Lưu nháp" / "Bỏ thay đổi").
- Chỉ xem: "Tin đã lưu. Bản app này chưa sửa được tin đã lưu; muốn đổi thì nhân bản thành tin mới." ("Nhân bản tin").
- Xem trước: "Đây là bản dựng của app, không phải giao diện thật của trang."
- Tổ chức chưa bật: "Tính năng này chưa được kích hoạt hoặc đã hết hạn."

aka nhập liệu:
- "aka nhập liệu", "Gửi chữ, ảnh hoặc tệp; aka điền vào form. Bạn vẫn sửa được mọi ô."
- Khi trống: "Dán nội dung tin, kéo thả ảnh nhà, ảnh chụp tin nhắn / sổ, hoặc tệp Excel vào đây." "Ảnh và tệp gửi cho aka sẽ được AI đọc."
- Ô nhắn: "Nhắn cho aka, ví dụ: đổi giá thành 8,9 tỷ"; "Ảnh / tệp", "Gửi"; tệp không nhận: "Chưa đọc được: {tên}. aka nhận ảnh (PNG, JPEG, WebP), Excel, CSV, TXT."
- Sau mỗi lượt: "Đã điền N ô: {ô}." / "Không có thông tin mới để điền.", "Đã thêm N ảnh vào phần Ảnh.", "N ảnh chỉ dùng để lấy thông tin, không đăng.",
  "N ảnh không nên đăng.", "Dữ liệu gửi lên không giống tin bất động sản.", "Còn N mục cần bạn xác nhận." / "Có N mục để bạn xem." /
  "Tin đã đủ thông tin cho các trang đã chọn."
- "Hoàn tác lượt này", "Đã hoàn tác.", "Mục cần bạn xem (N)", "Giữ như hiện tại", "Bỏ qua".
- Loại mục: Còn thiếu, Hai nguồn khác nhau, Nghi sai, Không đọc rõ, Không hợp quy định của trang, Ảnh không dùng được, Khác với ô bạn nhập,
  Dữ liệu không dùng được, Cần thêm dữ liệu. Mục "Khác với ô bạn nhập": "{ô}: bạn nhập {giá trị}, dữ liệu gửi sau ghi {giá trị}."
- Lỗi: "aka chưa kiểm được lần này. Bạn vẫn có thể tự điền và lưu khi đủ thông tin.", "Mỗi lần gửi tối đa 15 ảnh. Bạn gửi bớt rồi gửi tiếp phần
  còn lại.", "Không đọc được tệp {tên}.", "Không đọc được ảnh {tên}.", "Không tải được N ảnh lên thư viện.", "Chọn ít nhất một trang để aka biết
  yêu cầu của trang."

Khác:
- Thêm tài khoản: "Tài khoản {trang} là một trình duyệt riêng để đăng tin lên {trang}. Lưu xong, mở trình duyệt của tài khoản này và tự đăng nhập
  {trang}; app không lưu mật khẩu."
- Ghi chú chiến dịch đã lưu: "Đã lưu tin, chờ bản app có tự đăng tin."; "Lý do đang chờ": "Bản app này chưa tự đăng tin. Tin đã lưu sẽ được đăng khi
  có bản cập nhật."
- Câu của bộ kiểm (thiếu ô, quá dài, có SĐT, thiếu ảnh, chưa đặt phí tối đa, chưa chọn "Bạn là"…) ở `validateListingForSite` và `listingSaveBlockers`
  trong `src/shared/listingPost.ts`.

## 5. Kiểm thử

| Lệnh | Nội dung | Kết quả 08/12 |
|---|---|---|
| `node scripts/listing-post/logic-smoke.cjs` | đọc số / tiền tiếng Việt, đổi tin gốc sang trường trang, bộ kiểm, gộp lượt AI (không đè ô khách nhập, mục "Khác với ô bạn nhập", ảnh để đăng), Hoàn tác, chặn lưu | 145 đạt |
| `LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/listing-post/v738-smoke.cjs` | V738 p1 / p2 / gỡ trên PG17, RPC theo phiên Desktop, quyền, bản DB tin gốc trùng bản code | 52 đạt |
| `node scripts/build-v738-sql.cjs --check` | tệp migration trùng bản sinh | đạt |
| `node scripts/listing-post/run-form-ui-smoke.cjs` (`LISTING_UI_CHROMIUM`, `LISTING_UI_SHOTS`) | form thật trong Chromium với IPC giả: nhập tay đủ cho Batdongsan rồi lưu (aka kiểm trước), xem trước, aka nhập liệu (chữ + 3 ảnh, 2 ảnh để đăng), trả lời nhanh, Hoàn tác, ô khách nhập không bị đè, lưu hỏng rồi lưu lại (cùng / khác mã lần lưu), aka lỗi vẫn lưu được, chỉ xem + nhân bản | 6 nhóm đạt |
| `npx tsc --noEmit -p tsconfig.node.json`, `-p tsconfig.web.json`, `electron-vite build` | | đạt |

Chưa chạy: Electron thật, DB thật (V738 chưa apply), AI qua đường API Web của app.

## 6. Gọi AI thật (08/12/2026)

`node scripts/listing-post/ai-live-check.cjs [--only a,b] [--repeat N] [--read-only] [--effort high] --out <thư mục>`: 8 tin mẫu tự soạn
(`live-samples.cjs`: nhà hẻm Q7, cho thuê căn hộ, tin quá ít, đất nền giá theo m², tin không phải BĐS, ảnh tin nhắn + ảnh sổ hồng dựng bằng HTML, tin khác
ô khách đã nhập, tệp CSV nhiều dòng). Dựng thân yêu cầu như app (ảnh JPEG trước chữ, `output_config` json_schema), gửi Anthropic qua `pg_net` trên DB
production (khoá lấy trong `ai_model` 39, không rời DB, không ghi dữ liệu app), kiểm khuôn bằng `compileFormAiSchema`, gộp bằng
`applyListingAiTurnResult` rồi in báo cáo. Mỗi bước 13–20 giây; tin có 2 ảnh ~5.000 token vào.

Tìm ra và đã sửa:

| Vấn đề | Sửa |
|---|---|
| AI đọc đôi khi trả về dở dang: một dữ kiện `quote` trống (thường `deal`) rồi dừng, bỏ cả ảnh (lượt đầu 6/46 lượt trả lời được ở effort medium / high; mọi lượt hỏng đều mở đầu bằng `quote` trống) | lời dặn: `quote` bắt buộc, đọc hết mọi nguồn (còn 1/20); service đọc lại một lần khi gặp dấu hiệu (`listingReadLooksCut`) |
| AI điều phối đôi khi trả về một mục có câu hỏi trống và không điền gì (1/16) | service gọi lại một lần (`listingCoordinatorLooksCut`) |
| Phường ghi kèm quận cũ ("P. Tân Hưng, Q7") có lượt ghi cả `ward` | lời dặn: ghi kèm quận / huyện là địa chỉ cũ, chỉ ghi `oldWard` |
| Thiếu Bán / Cho thuê thì Batdongsan báo nhầm "không có lựa chọn Nhà riêng / Tổng giá" | lựa chọn còn tuỳ ô khác chưa điền (`waitingFor`) không báo, chỉ báo thiếu Nhu cầu |
| AI nêu mục chặn lưu về số ảnh / quy định trang mà bộ kiểm đã báo, khách không đóng được | `site_rule` luôn không chặn; lời dặn: không lặp lỗi đã có trong `issues` |
| Có mục "xin thêm dữ liệu" mà vẫn hỏi từng ô thiếu | đã có `need_more` thì bỏ các mục `missing` |
| Dữ kiện mới khác ô khách nhập (giá 8,9 tỷ / 8,5 tỷ) mà AI viết tiêu đề theo giá mới | còn mục "Khác với ô bạn nhập" thì chưa viết tiêu đề / mô tả lượt đó; khách chọn xong lượt kiểm lại sẽ viết |
| AI đưa phường / đường đoán thử làm lựa chọn trả lời nhanh | lời dặn: lựa chọn chỉ là giá trị có trong dữ liệu, lựa chọn sẵn của ô hoặc tỉnh / thành của quận đã ghi |

Lần chạy cuối (16 lượt, mỗi tin 2 lần): AI đọc 16/16 đủ dữ kiện, 0 lượt phải đọc lại; tiêu đề / mô tả không có SĐT; diện tích tin nhắn 58,8 m² và ảnh sổ
56,7 m² thành mục chọn số; tin không phải BĐS và tin quá ít ra đúng một mục. Còn lại, chấp nhận được: tỉnh / thành lúc AI tự suy từ quận ("Bình Thạnh" →
Hồ Chí Minh, ghi nguồn), lúc hỏi kèm nút chọn sẵn; một lượt AI vừa điền Bán vừa hỏi Bán / Cho thuê nên chưa viết tiêu đề (bấm Lưu thì aka kiểm lại và
viết). Mỗi lần gọi lại tốn thêm một lượt AI, chỉ khi gặp dấu hiệu dở dang.
