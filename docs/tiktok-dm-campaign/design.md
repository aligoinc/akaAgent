# TikTok - Nhắn tin: thiết kế (bản 2, anh đã chốt 16/12/2026)

Viết 16/12/2026 theo yêu cầu: "Tiktok - Chiến dịch gửi tin nhắn. Input: link tài khoản hoặc link post. Từ post lấy tài khoản, thực hiện
gửi tin nhắn." **Chưa code, chưa đổi DB.** Đọc code `dev_3` `4c3ae19d`. Anh chốt 16/12/2026 qua hộp chọn (mục 11): code luôn, thử người lạ
sau; ảnh tối đa 9; giới hạn như comment TikTok (30 / ngày, 9 / 65 phút, nghỉ 30 giây); "Chia đều data" bật sẵn; mã lỗi theo đề xuất trừ
TT20 khoá 60 phút. Thiết kế giao diện: https://claude.ai/artifact/7pfHDsFi1UzzivDpeey4HJ

Dựa trên hai phần TikTok đã chạy: chiến dịch **TikTok - Comment seeding** ([phương án](../TIKTOK_COMMENT_SEEDING_PLAN.md), V758) và
**Bot từ khoá tin nhắn TikTok** ([phương án](../KEYWORD_BOT_TIKTOK_PLAN.md), V782). Chiến dịch mới dùng lại bộ chạy của Comment seeding
(engine v2, chỉ Desktop, block `[engine] tiktok_*` trong DB) và cách gửi tin của bot (mở `tiktok.com/messages?u=<uid>`, gõ vào ô Draft.js,
Enter, xác nhận tin đã đi).

Hợp đồng giữa hai phần: [api-contract.md](api-contract.md).

## 1. Mục tiêu

Khách đưa danh sách **link tài khoản TikTok** hoặc **link video / ảnh TikTok** (trộn được trong cùng một danh sách). Mỗi dòng:

- Link tài khoản (`@shopabc`, `https://www.tiktok.com/@shopabc`): nhắn cho tài khoản đó.
- Link video / ảnh (`https://www.tiktok.com/@shopabc/video/73…`): mở video, lấy **chủ video**, nhắn cho chủ video.

Mỗi người chỉ được nhắn một lần trong một chiến dịch (cùng tài khoản gửi), kể cả khi nhiều link video cùng chủ.

## 2. Phạm vi

**Làm:**

- Loại chiến dịch mới `tiktok_message` "TikTok - Nhắn tin", nền tảng `tiktok`, bật bằng setting `tiktok.campaigns` như Comment seeding.
- Form: phần chung (tài khoản, data, lịch, giới hạn, cài đặt thêm, sau khi chạy) **giữ nguyên như "Facebook - Nhắn tin theo UID"**
  (`facebook_message_uid`), chỉ khác danh sách data và nội dung.
- Nội dung: chữ với `|` xoay vòng, biến `#{FULL_NAME}` (tên hiển thị TikTok của người nhận), mẫu nội dung kênh mới `tiktok_message`,
  ảnh đính kèm (tuỳ chọn, tối đa 9, như cửa sổ gửi tệp của TikTok web).
- Data: nhập trực tiếp hoặc chọn Nhóm data loại "TikTok · Tài khoản" / "TikTok · Link video" (hai loại đã có từ V758).
- Lịch sử hành động: mỗi người một dòng "Nhắn tin TikTok".
- Sổ "đã nhắn" theo chiến dịch + tài khoản gửi, chống nhắn trùng.
- Mã lỗi riêng cho các trường hợp TikTok trả khi nhắn (mục 6).

**Không làm (đợt này):** follow trước khi nhắn, tìm người theo từ khoá, AI viết lại tin mỗi lượt, lấy data đẩy Nhóm data (SĐT / email
từ giới thiệu), Web / iOS / App Server / Fly, form Agent. Có thể thêm sau nếu anh muốn.

## 3. Luồng người dùng (form)

Theo đúng thứ tự form "Facebook - Nhắn tin theo UID", chỉ đổi chữ:

| Bước | Nội dung |
|---|---|
| 1. Cài đặt chung | Hành động "TikTok - Nhắn tin" (nút nền tảng TikTok ở bước chọn loại đã có), Tài khoản \* (nhiều, chỉ tài khoản TikTok), Tên chiến dịch \* |
| 2. Cách thêm data | "Nhập trực tiếp" / "Chọn nhóm data" (nhóm TikTok · Tài khoản, TikTok · Link video) |
| 3. Danh sách người nhận | Bảng data như Facebook. Chữ mờ: `@shopabc` / `https://www.tiktok.com/@shopabc` / `https://www.tiktok.com/@shopabc/video/7350…`. Dòng không phải link TikTok bị loại kèm lý do. "Chia đều data cho các tài khoản" hiện từ 2 tài khoản, **mặc định bật** như Nhắn tin theo UID Facebook |
| 4. Nội dung | "Nội dung tin nhắn \*" + thanh AI viết giúp / nhiều phiên bản + "Mẫu nội dung" (kênh `tiktok_message`), "Ảnh đính kèm" (tối đa 9). Nút chèn biến tên |
| 5. Lịch chạy | Giữ nguyên |
| 6. Giới hạn hành động | Thẻ "Nhắn tin TikTok" (giới hạn ngày / khung giờ, mặc định 30 / 9 như comment TikTok), "Nghỉ giữa 2 lần" mặc định 30 giây, sàn 30 giây |
| 7. Cài đặt thêm | Giữ nguyên các ô chung (không có kết bạn, không có chạy bằng Page) |
| 8. Sau khi chạy: đưa khách vào nhóm | Giữ nguyên, đưa người nhận (TikTok · Tài khoản) vào nhóm theo kết quả |

Kiểm khi lưu: như Nhắn tin theo UID (chưa chọn tài khoản, danh sách trống, nội dung trống khi không có ảnh…), thêm: tin quá độ dài cho
phép (setting `tiktok.message_max_chars`, chờ đo ở đợt 0) thì hỏi "Sửa giúp / Vẫn lưu".

Chi tiết chiến dịch: tab Lịch sử hành động, Lịch sử chạy, Lý do đang chờ (tài khoản cần xác minh / chưa đăng nhập như Comment seeding).

## 4. Luồng chạy (một data)

1. Claim (engine v2, chế độ workflow, như Comment seeding): thao tác bắt buộc `tiktok_message`; DB trả lượt còn lại.
2. **Xác định người nhận:**
   - Data là tài khoản: mở `tiktok.com/@<username>`, đọc dữ liệu nhúng `webapp.user-detail`: `user.id` (uid số), `uniqueId`, `nickname`,
     `privateAccount`. Không tồn tại → TT05.
   - Data là video / ảnh: mở `tiktok.com/@<user>/video/<id>` (ảnh cũng mở bằng `/video/`, bài học 12/12), đọc `webapp.video-detail`:
     `author.id`, `author.uniqueId`, `author.nickname`. Video không còn → TT05.
   - Người nhận là chính tài khoản gửi → bỏ, "hoàn thành", không tính lượt (như DAT03 của Zalo).
3. **Sổ đã nhắn:** đã nhắn người này trong chiến dịch bằng tài khoản này → "hoàn thành" ghi chú "Đã nhắn người này trong chiến dịch",
   không dòng lịch sử, không tính lượt.
4. **Mở đoạn chat** `tiktok.com/messages?u=<uid>` (không bấm chọn trong danh sách: tránh khách thấy "Đã xem" trước khi gửi). Gặp
   captcha → TT01, chưa đăng nhập → TT02, khách không nhận tin từ mình / tài khoản bị đình chỉ / không có ô nhập → mã ở mục 6.
5. Lấy nội dung (xoay vòng theo lease, spin `{a|b}`, `#{FULL_NAME}` = nickname), gõ bằng `focus()` + `page.insertText` (không `page.type`).
6. **Ghi dấu "sắp gửi" + ghi sổ đã nhắn** rồi mới Enter (như Comment seeding ghi sổ video trước cú bấm Đăng): bị ngắt sau đó thì
   "không rõ đã gửi", **không nhắn lại**.
7. Xác nhận: tin của mình hiện trong khung và không có cảnh báo `dm-warning` (cách của bot V782). Có ảnh thì gửi ảnh sau chữ qua nút gửi
   tệp (`Page.setInterceptFileChooserDialog` + `DOM.setFileInputFiles`); chữ đi mà ảnh lỗi → "đã gửi một phần".
8. Báo kết quả: một dòng "Nhắn tin TikTok" `thành công` kèm `data.tiktok` (uid, username, nickname, nguồn link). Nghỉ theo
   `sleepBetweenActions`, sàn 30 giây.

## 5. Mô hình dữ liệu

- **Data đầu vào** (`auto_campaign_input_data`): `uid` = `@username` (chữ thường) cho dòng tài khoản, hoặc link video chuẩn hoá
  `https://www.tiktok.com/@<user>/video/<id>` cho dòng video; `name` = nhãn hiển thị. Loại data `tiktok_person` / `tiktok_video_url`.
- **Kết quả** (`auto_campaign_details`): `action_code = 'tiktok_message'`, `action_name = 'Nhắn tin TikTok'`, `data.tiktok` = `{ recipientUid,
  username, nickname, source: 'account'|'video', videoUrl? , sentText, images }`.
- **Sổ đã nhắn** (bảng mới `private.auto_tiktok_messaged_users`): `campaign_id`, `account_id`, `recipient_uid`, `username`,
  `target_run_id`, `created_at`; khoá duy nhất (`campaign_id`, `account_id`, `recipient_uid`); giữ mãi (như sổ video đã comment).
- **Cài đặt chiến dịch**: không có khoá riêng ngoài các khoá chung của Nhắn tin theo UID (nội dung ở cột `content`, ảnh ở `images` /
  `extraSettings` như hiện có). Chỉ thêm `extraSettings.tiktokMessage = { version: 1 }` để bộ chạy nhận dạng bản cấu hình.

## 6. Mã lỗi (anh duyệt 16/12/2026)

Dùng lại TT01 (captcha, chặn cả tài khoản), TT02 (chưa đăng nhập), TT05 (tài khoản / video không còn, riêng tư → "không tồn tại"),
TT10 (trang lỗi / 200 rỗng), NET01. Mã mới:

| Mã | Khi nào | Đề xuất xử lý |
|---|---|---|
| TT15 | Khung chat ghi người này không nhận tin từ mình (cài đặt quyền riêng tư) | Thất bại, không tính lượt, không cộng chuỗi, chạy tiếp (như Z122) |
| TT16 | Tài khoản người nhận bị đình chỉ | "Không tồn tại", không tính lượt |
| TT17 | TikTok chặn tin: "vi phạm Nguyên tắc Cộng đồng" | Thất bại, tính lượt, cộng chuỗi; 4 người liền thì tạm dừng chiến dịch (nội dung có vấn đề) |
| TT18 | Đã Enter mà không xác nhận được | "Không rõ đã gửi", tính lượt, không nhắn lại |
| TT19 | Không thấy ô nhập / khung chat không mở được | Thất bại, 4 người liền thì tạm dừng (như TT07) |
| TT20 | TikTok báo giới hạn tin nhắn / gửi quá nhanh | Khoá "Nhắn tin TikTok" của tài khoản 60 phút (anh chốt), data về hàng đợi |
| TT21 | Đã gửi chữ, ảnh lỗi | "Đã gửi một phần", tính lượt, không gửi lại |

TT20 và câu chữ thật của các trường hợp chỉ biết sau đợt 0.

## 7. Quyết định kỹ thuật

| Quyết định | Lý do |
|---|---|
| Một loại chiến dịch, một danh sách nhận cả link tài khoản lẫn link video | Đúng yêu cầu; bước sau khi có người nhận giống hệt nhau |
| Engine v2 chế độ workflow, dùng lại `DesktopTiktokHost` / phiên chạy ngầm của Comment seeding | Đã chạy thật; lease, hạn mức, nhật ký, Lý do đang chờ có sẵn |
| Block mới trong DB: `[engine] tiktok_dm_resolve`, `[engine] tiktok_dm_open`, `[engine] tiktok_dm_type`, `[engine] tiktok_dm_submit`, `[engine] tiktok_dm_images` | Tách trước / sau cú Enter để app ghi dấu "sắp gửi" ở giữa (như comment). Code trang dựng từ block bot `[bot] tiktok_dm_reply` (đã thử thật 14/12); TikTok đổi giao diện thì sửa DB |
| Sổ đã nhắn ghi **trước** Enter | Bị ngắt giữa chừng không nhắn lại (chống gửi trùng) |
| Mở chat bằng `messages?u=<uid>` | Đợt 0 của bot: không gửi lệnh "đã đọc" trước khi gửi |
| Không tự gọi API TikTok | Mọi lệnh của trang có chữ ký; chỉ đọc trang |
| Loại chiến dịch `is_active = false`, Desktop có TikTok đọc riêng khi tổ chức trong `tiktok.campaigns` | Desktop cũ coi nền tảng lạ là Facebook (như Comment seeding) |
| Hạn mức mặc định "Nhắn tin TikTok" 30 / ngày, 9 / 65 phút, nghỉ 30 giây | Anh chốt như comment TikTok |
| Ảnh tối đa 9 | Trần của TikTok web: hộp gửi ảnh ghi "Chọn tối đa 9 mục" |

**DB (một migration chia phần, số lấy ngay trước khi apply, apply ngoài giờ làm việc vì có DDL + thay thân hàm):**

- p1 (DDL ngắn): bảng `private.auto_tiktok_messaged_users`.
- p2 (thân hàm, sinh từ thân production bằng script, kiểm md5): RPC sổ đã nhắn; thêm `tiktok_message` vào các hàm đang ghi cứng
  `tiktok_comment_seeding`: `aka_agent_engine_finish_campaign_v2`, `private.aka_agent_campaign_repeat_config`,
  `private.aka_agent_journey_non_person_action`, `private.aka_agent_journey_tiktok_group_row`, sáu hàm Nhóm data của V778 (gắn nhóm, đổi
  nhóm, xem trước, khoá chống trùng, đẩy thành viên, chép nhóm). Danh sách đủ do bên backend rà lại bằng `grep` thân production.
- p3 (dữ liệu): mã thao tác `tiktok_message`, loại chiến dịch, `auto_campaign_action_data_types`, loại nội dung `tiktok_message` trong
  `aka_crm_status`, setting `tiktok.message_max_chars`, block / element / workflow, mã lỗi TT15–TT21 + chính sách.

## 8. Việc của từng bên

**Backend (Codex):**

1. Migration p1–p3 + bản gỡ + bộ sinh `scripts/build-vNNN-sql.cjs` + bài kiểm PG17 (`scripts/tiktok-message/vNNN-smoke.cjs`).
2. Code block trang ở `scripts/tiktok-message/blocks/` (dựng từ `scripts/keyword-bot/tiktok/tiktok-dm-reply.block.js` và
   `scripts/tiktok/blocks/profile.page.js`, `video.page.js`).
3. `src/shared/tiktokMessage.ts` (hằng số, chuẩn hoá dòng data, nhận dạng loại chiến dịch) theo api-contract.
4. `src/main/engineAdapters/tiktok/tiktokMessageTarget.ts` (một data, theo mục 4), nối vào `desktopTiktokRunner.ts` /
   `DesktopEngineRunner` / `campaignScheduler.ts` (chọn target theo `actionId`).
5. `campaignActionRepository.ts` đọc dòng loại chiến dịch mới khi tổ chức bật TikTok; `contentTemplateRepository.ts` nhận kênh
   `tiktok_message`; `campaignActionDescriptors.ts`, `campaignRepeat.ts`, `campaignResultGroups.ts`, danh sách loại "portable" ở `types.ts`.
6. Bài kiểm bộ chạy với block giả `scripts/tiktok-message/runner-smoke.cjs`.

**Frontend (Claude):**

1. Form trong `CampaignFormModal.tsx` (nhánh nhắn tin sẵn có) + `TiktokMessageFormSections.tsx`: danh sách người nhận, nội dung, ảnh,
   kiểm khi lưu, mẫu nội dung kênh `tiktok_message`.
2. Trang Mẫu nội dung: kênh "Tin nhắn TikTok" (chỉ khi tổ chức bật TikTok và DB có loại nội dung).
3. Chi tiết chiến dịch: nhãn thao tác, cột người nhận / link nguồn ở Lịch sử hành động.
4. Bài kiểm giao diện `scripts/tiktok-message/run-form-ui-smoke.cjs` (form thật trên Electron, IPC giả).

## 9. Thử với người lạ (anh chốt: code luôn, thử sau)

Bot TikTok mới thử gửi tin cho người **đã từng nhắn qua lại**. Chiến dịch này nhắn **người lạ**, anh chốt 16/12 code trước, thử sau khi
code xong. Lúc thử cần biết: `messages?u=<uid>` với người chưa từng nhắn có mở đoạn chat mới và ô nhập không (không thì bấm nút "Tin nhắn"
ở trang tài khoản); tin có tới không / vào "Yêu cầu tin nhắn"; gửi được mấy tin trước khi họ chấp nhận; câu chữ khi không được nhắn, khi
gửi quá nhanh; độ dài tin tối đa. Code để các câu chữ / phần tử này ở block + element trong DB để sửa sau khi thử mà không phát hành app.

## 10. Tiêu chí hoàn thành

1. Tạo được chiến dịch "TikTok - Nhắn tin" với danh sách trộn link tài khoản + link video; dòng sai bị loại kèm lý do.
2. Chạy trong app dev (tổ chức 1): link tài khoản và link video đều nhắn đúng người; hai link video cùng chủ chỉ nhắn một lần.
3. Mỗi người một dòng Lịch sử hành động đúng trạng thái; lỗi ra đúng mã mục 6.
4. Tắt app giữa lúc gửi không làm nhắn trùng khi chạy lại.
5. Hạn mức "Nhắn tin TikTok" ngày / khung giờ và nghỉ giữa 2 lần được tôn trọng.
6. Tổ chức không bật `tiktok.campaigns` không thấy loại chiến dịch; Desktop bản cũ không thấy / không chạy nhầm.
7. Bài kiểm DB, bộ chạy, giao diện đều đạt; typecheck hai tsconfig sạch, `electron-vite build` đạt.

## 11. Anh đã chốt (16/12/2026, hộp chọn)

1. Code luôn, thử nhắn người lạ sau khi code xong (mục 9).
2. Có ảnh đính kèm, tối đa 9 (trần của TikTok).
3. Giới hạn mặc định như comment TikTok: 30 / ngày, 9 / 65 phút, nghỉ 30 giây.
4. "Chia đều data cho các tài khoản" mặc định bật.
5. TT15 / TT16 bỏ người đó, chạy tiếp, không tính lượt; TT17 / TT19 4 người liền thì tạm dừng; TT18 / TT21 tính lượt, không gửi lại;
   TT20 khoá "Nhắn tin TikTok" 60 phút.
