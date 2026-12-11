# TikTok - Comment seeding: phương án (bản 3, chờ anh duyệt)

Viết 10/12/2026 theo yêu cầu "Thêm chiến dịch: Tiktok - Comment seeding. Thêm loại tài khoản tiktok tương ứng … Nghiên cứu và lên phương án chi tiết. Chưa code", rồi "hiểu flow sau đó tập trung đưa ra UI Form chiến dịch", "Lên phương án chưa code". **Bản 2 (10/12/2026)** theo câu trả lời của anh: "1- không, 2- không, 3- là chủ video, 4- do người dùng soạn - tương tự fb, 6- do người dùng cài đặt" và "các bộ cài đặt chung, thời gian, giới hạn, tài khoản, data từ form … phải giữ nguyên như các chiến dịch comment seeding fb". **Bản 3 (11/12/2026)** ghi 7 câu anh chốt qua hộp chọn ngày 11/12 (cách bật cho khách, captcha, nhiều tài khoản, đợt 0, mặc định nguồn "tìm tài khoản", đổi cách tìm, mẫu nội dung; bảng ở mục 7) và bổ sung các chỗ còn thiếu (độ dài comment để ở setting, sổ tài khoản đã xét, AutoCheck không nâng nhầm tài khoản đang cần xác minh, kênh mẫu nội dung TikTok). **Chưa code, chưa đổi gì trên DB.** Số liệu DB đọc chỉ đọc ngày 10/12/2026.

Trọng tâm là **form chiến dịch** (mục 2; phần chung giữ nguyên như Comment seeding Facebook, mục 2.0). Luồng chạy ở mục 1; nghiên cứu TikTok web, phần kỹ thuật, rủi ro ở mục 3–6; những gì anh đã chốt và câu còn chờ ở mục 7.

Bản thiết kế form (anh chưa duyệt): [bản gốc](https://claude.ai/artifact/685f5qL6kbK9hD2s4L4D54) (nguồn "bài mới của danh sách tài khoản", 4 artboard) và [bản bổ sung nguồn tìm theo từ khoá](https://claude.ai/artifact/LM4FZUUQ2vuDQmpG8QDai9) (tìm tài khoản, tìm video, hộp hỏi khi đổi nguồn; vẽ 11/12).

## 0. Yêu cầu, em hiểu như sau

- Loại tài khoản mới **TikTok**, loại chiến dịch mới **TikTok - Comment seeding**.
- Comment theo:
  - **Bài mới trong danh sách tài khoản**: khách đưa danh sách tài khoản TikTok, app lấy video mới nhất của từng tài khoản để comment.
  - **Tìm theo danh sách từ khoá**, hai cách: lấy danh sách **tài khoản** theo từ khoá rồi comment video mới nhất của từng tài khoản; hoặc lấy danh sách **video** theo từ khoá để comment.
- Điều kiện: **caption có ý nghĩa gì** (AI đọc caption, như "Ý nghĩa bài viết là (dùng AI)" của Facebook).
- **Nội dung comment**: người dùng tự soạn như Comment seeding Facebook, có tuỳ chọn AI viết lại mỗi lượt (anh chốt 10/12).
- Ô chọn **"Lấy data đẩy vào Nhóm data"**: tài khoản (chủ video, anh chốt 10/12), danh sách video đã comment, email / SĐT / tên / link … → Nhóm data.
- Các bộ cài đặt chung (tài khoản, data, lịch chạy, giới hạn …) **giữ nguyên như Comment seeding Facebook** (anh chốt 10/12).

## 1. Luồng chạy

### 1.1 Một loại chiến dịch, ba nguồn video

Mã `tiktok_comment_seeding`, tên "TikTok - Comment seeding", nền tảng `tiktok`. Một loại với ba nguồn (không tách ba loại) vì phần sau khi đã có video (lọc caption, lấy nội dung comment, comment, lấy data) giống hệt nhau.

| Nguồn ("Comment theo") | Mỗi data | Cách lấy video |
|---|---|---|
| **A. Bài mới của danh sách tài khoản** | Một tài khoản TikTok (`@username` hoặc link) | Mở trang tài khoản, lấy tối đa N video mới nhất chưa comment, đăng trong X ngày |
| **B1. Từ khoá → tài khoản → bài mới nhất** | Một từ khoá | Tìm tài khoản theo từ khoá, lấy tối đa M tài khoản chưa xét, mỗi tài khoản làm như A |
| **B2. Từ khoá → video** | Một từ khoá | Tìm video theo từ khoá, lấy tối đa N video chưa comment |

Không làm nguồn "Danh sách link video" (anh chốt 10/12).

Mỗi data đầu vào là một dòng `auto_campaign_input_data` (như Comment seeding Facebook: mỗi data một group / page / profile). Một data cho ra nhiều comment, **mỗi comment một dòng Lịch sử hành động**.

### 1.2 Một lượt data

1. Mở nguồn trong cửa sổ chạy ngầm của tài khoản TikTok (trang tài khoản, hoặc trang tìm kiếm tài khoản / video).
2. Đọc danh sách video **bằng chính trang** (đọc phản hồi mạng trang tự tải, hoặc lưới video trên trang), không tự gọi API của TikTok (mục 3.2).
3. Lọc: đã comment rồi → bỏ (không tốn lượt); quá X ngày / video ghim / ít lượt xem → bỏ; từ khoá caption → bỏ nếu không khớp; AI ý nghĩa caption → bỏ nếu không khớp. Mỗi video đã xét ghi một dòng "Log tìm video" kèm lý do.
4. Với mỗi video được chọn (tối đa N, không quá số lượt hạn mức còn lại):
   1. Mở trang video. Tắt comment / chỉ bạn bè / đã xoá → bỏ, không tốn lượt.
   2. Thả tim nếu bật.
   3. Lấy nội dung comment như Comment seeding Facebook: xoay vòng các nội dung khách soạn (dấu `|`); bật "Viết nội dung comment cho mỗi lượt chạy" thì AI viết lại, AI lỗi thì xử lý như Facebook.
   4. Ghi dấu "sắp gửi" ngay trước cú bấm Đăng (như Đăng tin BĐS), gõ, bấm Đăng.
   5. Xác nhận comment đã lên. Không xác nhận được thì "không rõ đã gửi", **không gửi lại**.
   6. Ghi dòng Lịch sử hành động "Comment", ghi sổ "video đã comment", nghỉ.
5. Lấy data (nếu bật): chủ các video đã comment → tách email / SĐT trong phần giới thiệu → dòng "Tìm data" + đẩy Nhóm data.
6. Hằng ngày + "Lặp lại sau khi chạy xong" (có sẵn) để mỗi ngày comment video mới của cùng danh sách tài khoản.

### 1.3 Không comment trùng

Comment seeding Facebook hiện **không** chống comment lại bài đã comment ở lượt trước ("Chỉ comment vào bài mới nhất…" chỉ được lưu, bộ chạy không đọc, [types.ts:610](../src/shared/types.ts:610)). TikTok phải có từ đầu vì nguồn "bài mới của danh sách tài khoản" chạy lặp hằng ngày trên cùng danh sách:

- Sổ "video đã comment" **theo chiến dịch** (anh chốt 11/12, "khách có thể lên nhiều chiến dịch với nhiều mục đích khác nhau, như fb"): mỗi dòng là chiến dịch + tài khoản TikTok của mình + mã video (bảng mới trong DB, như sổ tin đã quét của Website).
- **Trong một chiến dịch, một tài khoản TikTok không comment lại video đã comment.** Chiến dịch khác vẫn comment được video đó, kể cả bằng cùng tài khoản, như Facebook (Facebook hiện không chặn trùng ở cả hai mức).
- Nhiều tài khoản trong một chiến dịch: như Comment seeding Facebook (anh chốt 11/12). "Chia đều data cho các tài khoản" mặc định tắt, mỗi tài khoản chạy hết danh sách, nên một video có thể được nhiều tài khoản của khách cùng comment (đúng nghĩa seeding). Muốn mỗi tài khoản một phần danh sách thì bật "Chia đều data".
- Sổ "video đã comment" **giữ mãi** (anh chốt 11/12): trong chiến dịch không bao giờ comment lại, nên không dọn theo ngày như các bảng nhật ký của engine (30 ngày). Mỗi dòng chỉ có chiến dịch, tài khoản, mã video, thời điểm.
- Nguồn "tìm tài khoản" (B1) có thêm sổ **"tài khoản đã xét"** (anh chốt 11/12). Chỉ có tác dụng khi chiến dịch chạy lại cùng từ khoá ("Lặp lại sau khi chạy xong", lịch tuần / tháng có làm mới data, khách thêm lại từ khoá). Không có sổ thì lượt nào cũng lấy đúng mấy tài khoản đầu của kết quả tìm kiếm: không tới được người mới, và cùng mấy người đó bị comment mỗi ngày (dễ bị coi là spam).
  - Tính **theo chiến dịch + tài khoản TikTok của khách** (anh chốt 11/12): chiến dịch khác cùng từ khoá vẫn lấy được tài khoản đó; trong một chiến dịch nhiều tài khoản (Chia đều data tắt), mỗi tài khoản của khách có sổ riêng nên các tài khoản cùng comment những người đầu kết quả (đúng kiểu seeding đã chốt), không chia nhau người.
  - **Giữ 90 ngày**: trong 90 ngày chiến dịch không lấy lại tài khoản đó, sau đó được xét lại. Sổ chỉ chặn việc lấy lại tài khoản; khi được lấy lại, video mới chưa comment vẫn được comment (sổ "video đã comment" bỏ video cũ).
  - **Ghi cả tài khoản không có video nào hợp điều kiện** (ví dụ không đăng video trong 7 ngày); không ghi thì lượt sau lại xét đúng mấy tài khoản đó, không tới được tài khoản khác.
- Hai nguồn chia việc: tìm theo từ khoá để **tìm người mới**, "bài mới của danh sách tài khoản" để **bám theo video mới** của một tài khoản. Muốn bám theo người tìm được thì bật "Lấy data đẩy vào Nhóm data" (mục 2.7) đẩy chủ video vào nhóm "TikTok · Tài khoản", rồi chạy chiến dịch nguồn danh sách tài khoản bằng nhóm đó.

## 2. Form chiến dịch (trọng tâm)

### 2.0 Nguyên tắc: phần chung giữ nguyên như Comment seeding Facebook

Anh chốt 10/12/2026: các bộ cài đặt chung (thời gian, giới hạn, tài khoản, data từ form …) **giữ nguyên như chiến dịch "Facebook - Comment seeding vào danh sách group/page/profile"** (`facebook_comment_seeding`): cùng khung, cùng ô, cùng chữ, cùng mặc định, cùng kiểm khi lưu, cùng khoá lưu. Chỉ đổi từ "group / page / profile / bài post" sang "tài khoản / từ khoá / video". Phần riêng TikTok chỉ có ba: **Comment theo**, các ô video trong **Điều kiện tìm kiếm video**, **Lấy data đẩy vào Nhóm data**.

Đối chiếu từng bước (thứ tự bước của form Facebook ở [CampaignFormModal.tsx:3871](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx:3871)):

| Bước Comment seeding Facebook | Bước TikTok | |
|---|---|---|
| 1. Cài đặt chung | 1. Cài đặt chung | Giữ nguyên, không có "Chạy bằng Page" |
| | 2. **Comment theo** | Riêng TikTok |
| 2. Cách thêm data vào chiến dịch | 3. Cách thêm data vào chiến dịch | Giữ nguyên |
| 3. Danh sách group/page/profile | 4. Danh sách tài khoản TikTok / Danh sách từ khoá | Giữ nguyên, đổi chữ |
| 4. Điều kiện tìm kiếm bài post | 5. Điều kiện tìm kiếm video | Giữ khung; ô sắp xếp bài thay bằng ô video |
| 5. Nội dung | 6. Nội dung | Giữ nguyên, trừ media |
| | 7. **Lấy data đẩy vào Nhóm data** | Riêng TikTok |
| 6. Lịch chạy | 8. Lịch chạy | Giữ nguyên |
| 7. Giới hạn hành động | 9. Giới hạn hành động | Giữ nguyên, người dùng tự đặt |
| 8. Facebook: Kiêm nghỉ và lướt Facebook | (không có ở đợt đầu) | Riêng Facebook |
| 9. Cài đặt thêm | 10. Cài đặt thêm | Giữ nguyên |
| 10. Sau khi chạy: đưa khách vào nhóm | 11. Sau khi chạy: đưa khách vào nhóm | Giữ nguyên |

Khi code: TikTok đi cùng nhánh comment seeding sẵn có của form (`isCommentSeedingCampaign`, các hàm render của Facebook), không dựng khung mới; chỉ thêm ba phần riêng. Khoá lưu dùng lại đúng khoá của Facebook: `accountIds`, `splitDataAcrossAccounts`, `commentContent`, `rewriteCommentContentEachRun`, `postsPerTarget`, `enablePostLike`, `isFindPostByKeywords` / `postKeywords` / `isFindPostByContentAI` / `postContentAI`, `actionLimits` (`sleepBetweenActions`, `byActionCode`, `continueWhenActionLimitReached`), lịch, `findDataTargetDataGroups`. Phần riêng TikTok lưu ở `extraSettings.tiktokSeeding`.

### 2.1 Cài đặt chung (giữ nguyên)

- **Hành động**: "TikTok - Comment seeding" (ở bước chọn loại có thêm nút nền tảng **TikTok**; nút tự có khi có loại chiến dịch nền tảng `tiktok`).
- **Tài khoản \***: chọn nhiều, bộ chọn theo nhóm tài khoản, nút "Chọn tất cả", trạng thái thao tác từng tài khoản, như Facebook. Dòng loại chiến dịch đặt `allow_multiple_accounts = true`, `allow_secondary_account = false` như dòng `facebook_comment_seeding` (đọc DB 10/12). Không có "Chạy bằng Page", không có tài khoản phụ. Tài khoản "chưa đăng nhập" vẫn chọn và lưu được như Facebook; lúc chạy, chiến dịch chờ.
- **Tên chiến dịch \***.
- Ngôi sao "aka Cài đặt" của bước: như Facebook (cấu hình AI Cài đặt chung dùng chung mọi nền tảng; khi code thêm nền tảng `tiktok` vào danh mục nó nhận).

### 2.2 Comment theo (riêng TikTok)

```
Comment theo
 (•) Bài mới của danh sách tài khoản
     Mỗi dòng một tài khoản TikTok. App comment các video mới nhất của từng tài khoản.
 ( ) Tìm theo từ khoá
       (•) Tìm tài khoản, rồi comment video mới nhất của họ
       ( ) Tìm video, rồi comment vào video đó
     Mỗi dòng một từ khoá.
```

- Khoá: `tiktokSeeding.source` = `accounts` | `keyword_accounts` | `keyword_videos`. Mặc định `accounts`.
- Không có nguồn "Danh sách link video" (anh chốt 10/12).
- Đổi giữa danh sách tài khoản và tìm theo từ khoá khi đã nhập danh sách: hỏi "Danh sách đang nhập là tài khoản, đổi sang từ khoá sẽ xoá danh sách. Đổi?" (đổi chiều ngược lại cũng hỏi, câu thay "tài khoản" / "từ khoá" cho nhau).
- Đổi giữa hai cách tìm theo từ khoá ("Tìm tài khoản …" ↔ "Tìm video …"): **giữ nguyên danh sách từ khoá, không hỏi** (anh chốt 11/12). Các ô riêng của từng cách (mục 2.5) hiện / ẩn theo cách đang chọn.

### 2.3 Cách thêm data vào chiến dịch (giữ nguyên)

"Nhập trực tiếp" / "Chọn nhóm data" như Facebook (`facebook_comment_seeding` là loại "portable", [types.ts:1093](../src/shared/types.ts:1093); thêm `tiktok_comment_seeding` vào cùng danh sách). Nhóm data chọn được theo nguồn: tài khoản → "TikTok · Tài khoản", từ khoá → "TikTok · Từ khoá" (hai loại Nhóm data mới, mục 4.1).

### 2.4 Danh sách tài khoản TikTok / Danh sách từ khoá (giữ nguyên)

Khung "Danh sách group/page/profile" của Facebook: bảng data, "Thêm data", tải file, xoá, phân trang, kiểm data khi nhập, **"Chia đều data cho các tài khoản"** (hiện khi chọn từ 2 tài khoản; **mặc định tắt** như Comment seeding Facebook, tức mọi tài khoản chạy hết danh sách). Chỉ khác chữ và cách chuẩn hoá:

| Nguồn | Tên bước | Chữ mờ | Chuẩn hoá khi nhập |
|---|---|---|---|
| Bài mới của danh sách tài khoản | Danh sách tài khoản TikTok | `@shopabc` / `https://www.tiktok.com/@shopxyz` | Về `@username` chữ thường, bỏ trùng; dòng không phải tài khoản TikTok bị loại kèm lý do |
| Tìm theo từ khoá | Danh sách từ khoá | `quán ăn quận 7` / `review mỹ phẩm` | Bỏ khoảng trắng thừa, bỏ trùng |

### 2.5 Điều kiện tìm kiếm video (khung như "Điều kiện tìm kiếm bài post")

Facebook có: "Tùy chọn sắp xếp bài post", ô "Chỉ comment vào bài mới nhất (Không comment trùng lặp …)", rồi "Điều kiện nội dung bài viết" (từ khoá bài viết, ý nghĩa bài viết (AI), từ khoá comment, ý nghĩa comment (AI)). TikTok giữ khung và phần điều kiện nội dung, thay các ô đầu bằng ô video:

| Ô TikTok | Thay cho ô Facebook | Mặc định | Hiện khi | Khoá |
|---|---|---|---|---|
| Chỉ video đăng trong … ngày (0 = không giới hạn) | Tùy chọn sắp xếp bài post (trang tài khoản TikTok luôn xếp mới nhất) | 7 (theo tài khoản, tìm tài khoản; anh chốt 11/12), 30 (tìm video) | Mọi nguồn | `tiktokSeeding.maxVideoAgeDays` |
| Bỏ qua video ghim | | Bật | Theo tài khoản, tìm tài khoản (anh chốt 11/12; kết quả tìm video không có video ghim) | `tiktokSeeding.skipPinned` |
| Số tài khoản lấy trên mỗi từ khoá | | 5, dòng dặn "Lấy tài khoản chưa xét ở lượt trước." (sổ ở mục 1.3) | Tìm tài khoản | `tiktokSeeding.accountsPerKeyword` |
| Lượt xem tối thiểu | | 0 | Tìm video | `tiktokSeeding.minViews` |
| Dòng cố định "Không comment trùng lặp: trong chiến dịch này, video nào tài khoản đã comment thì tài khoản đó không comment lại." | Ô "Chỉ comment vào bài mới nhất …" (bên Facebook ô này chỉ được lưu, bộ chạy chưa đọc, [types.ts:610](../src/shared/types.ts:610)) | Luôn bật | Mọi nguồn | |

**Điều kiện nội dung video**: giữ nguyên hai ô đầu của "Điều kiện nội dung bài viết" ([CampaignFormModal.tsx:13530](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx:13530)), đổi chữ:

```
Điều kiện nội dung video
 [ ] Caption phải chứa 1 trong các từ khoá (cách nhau dấu phẩy)
     [ review, ăn thử, quận 7                                   ]
 [ ] Ý nghĩa caption là (dùng AI)
     [ Ví dụ: Video review quán ăn ở TP.HCM. Loại bỏ: video      ]
     [ quảng cáo của chính quán, video tuyển dụng.               ]
     AI đọc caption và hashtag, không xem video.
```

- Khoá, kiểm khi lưu (tích AI mà trống thì chặn, báo đỏ dưới ô), lời dặn và mô hình AI lọc (Haiku 5.5, dự phòng gpt-6-luna) giữ như Facebook.
- Không có hai ô "Comment phải chứa …" / "Ý nghĩa comment là (dùng AI)": phải đọc comment dưới từng video, chưa làm ở đợt đầu.

### 2.6 Nội dung (giữ nguyên, người dùng tự soạn)

Anh chốt: nội dung comment do người dùng soạn, như Facebook. Khung "Nội dung" của Comment seeding Facebook (`renderCommentSeedingSettings`): ô **"Nội dung comment \*"** kèm thanh AI (viết giúp / tạo nhiều phiên bản) và "Mẫu nội dung", dấu `|` để xoay vòng nhiều nội dung, ô **"Viết nội dung comment cho mỗi lượt chạy"** (AI viết lại mỗi lượt, khoá `rewriteCommentContentEachRun`), chế độ nội dung nâng cao. Khác Facebook:

- Không có "Media comment" ở đợt đầu: chưa biết TikTok web có cho gửi ảnh trong comment không (kiểm ở đợt 0; có thì bật lại đúng ô của Facebook).
- TikTok giới hạn độ dài comment nhưng chưa biết con số (150 ký tự hay được nhắc, một nguồn nói đã lên 1.200 từ 08/2026; mục 3.2). Con số để ở setting `tiktok.comment_max_chars` (mặc định 150 tới khi đợt 0 đo được), **không viết cứng trong app** (bản thiết kế gốc đang ghi cứng 150), để TikTok đổi thì chỉ sửa DB. Nội dung chắc chắn vượt thì lúc lưu hỏi "Sửa giúp / Vẫn lưu" (luật độ dài của bộ kiểm cú pháp nội dung, thêm kênh TikTok đọc số từ setting).
- Biến `#{FULL_NAME}` = tên hiển thị của chủ video.
- Mẫu nội dung: **thêm loại mẫu TikTok riêng** (anh chốt 11/12), kênh `tiktok_comment`, không dùng chung kênh `facebook_comment`. Nút "Mẫu nội dung" của form TikTok chỉ hiện mẫu có kênh này. Chỗ sửa ở mục 4.1 (p3) và 4.3.

### 2.7 Lấy data đẩy vào Nhóm data (riêng TikTok)

Anh chốt: "lấy tài khoản" là **chủ video** (không lấy người comment dưới video).

```
 [x] Lấy data đẩy vào Nhóm data
     Lấy chủ các video đã comment.

     [x] Đẩy tài khoản TikTok sang Nhóm data     [ TikTok KH quận 7  v ] [Tạo nhóm mới]
     [x] Đẩy SĐT sang Nhóm data                   [ SĐT TikTok        v ] [Tạo nhóm mới]
     [ ] Đẩy Email sang Nhóm data                 [ Chọn nhóm         v ] [Tạo nhóm mới]
     [ ] Đẩy link video đã comment sang Nhóm data [ Chọn nhóm         v ] [Tạo nhóm mới]
     SĐT, email chỉ có khi chủ tài khoản tự ghi vào phần giới thiệu.

     Thông tin lấy thêm
     [x] Tên hiển thị  [x] @username  [x] Link tài khoản  [x] Giới thiệu
     [ ] Link trong giới thiệu  [x] Người theo dõi  [ ] Số video
     [x] Link video đã comment  [ ] Caption  [ ] Nội dung đã comment
     Đưa vào cột: Info1 [@username v]  Info2 [Link tài khoản v]  Info3 [Người theo dõi v]
                  Info4 [Link video v]  Info5 [— v]
```

- Khoá: `tiktokSeeding.collect` = `{ enabled, fields: [...], infoMap: {info1..info5} }`; Nhóm data đích ở `findDataTargetDataGroups` với 4 loại đích mới `tiktok_account`, `tiktok_video`, `phone`, `email` (`email` chưa có trong `FindDataGroupDestinationKind`, [types.ts:558](../src/shared/types.ts:558)).
- Mỗi dòng đích dùng lại khung `FIND_DATA_GROUP_DESTINATION_CONFIG` của các chiến dịch tìm data ([CampaignFormModal.tsx:835](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx:835)): chỉ hiện Nhóm data đúng loại, nút "Tạo nhóm mới" khoá loại theo dòng.
- "Thông tin lấy thêm" + "Đưa vào cột" dùng lại khung của Tìm data Website (`WebScanFormSections.tsx`).
- Kiểm khi lưu: tích "Lấy data" mà không chọn Nhóm data nào thì chặn ("Chọn ít nhất một Nhóm data để đẩy data").
- Khác bước 2.11: bước này lấy **chủ video** (với nguồn tìm theo từ khoá đó là người mới), bước 2.11 xếp lại chính data khách đã nhập theo kết quả.

### 2.8 Lịch chạy (giữ nguyên)

Nguyên bước "Lịch chạy" của Comment seeding Facebook: Lịch Hàng ngày / Theo tuần / Theo tháng, Giờ chạy, Ngày chạy, Ngày kết thúc (bắt buộc với tuần / tháng), nhiều khung giờ, "Nếu chưa chạy hết data, hôm sau chiến dịch sẽ tiếp tục chạy theo thời gian hẹn giờ" (kèm giờ chạy tiếp ngày mới), "Giờ dừng chạy trong ngày", "Dữ liệu sẽ được làm mới lại khi chạy hết data" (tuần / tháng), "Lặp lại sau khi chạy xong" / "Chạy lại sau mỗi (giờ)" (`facebook_comment_seeding` có trong `campaignRepeat.ts`; thêm loại TikTok cùng danh sách).

Nhờ luật không comment trùng (mục 1.3), nguồn "bài mới của danh sách tài khoản" chạy Hàng ngày là mỗi ngày comment video mới của cùng danh sách.

### 2.9 Giới hạn hành động (giữ nguyên, người dùng tự đặt)

Anh chốt: giới hạn do người dùng cài đặt. Khung và mặc định như Comment seeding Facebook (mặc định đọc ở form và chiến dịch thật 10/12):

| Ô | Mặc định |
|---|---|
| Nghỉ giữa 2 lần (giây) | 30 |
| Thẻ "Comment TikTok" (`tiktok_comment`): Giới hạn trong ngày (đến 24h) / Giới hạn trong giờ (65 phút) | 30 / 9 |
| Thẻ "Thả tim TikTok" (`tiktok_like`), chỉ hiện khi bật thả tim ở bước 2.10 | 30 / 9 |
| "Chiến dịch sẽ tiếp tục chạy khi 1 trong các hành động đạt giới hạn" | Bật (chiến dịch mới) |
| "Số video cần comment trên mỗi tài khoản" (nguồn tài khoản và tìm tài khoản; anh chốt 11/12) / "… trên mỗi từ khoá" (tìm video) | 3, trần theo setting như `facebook.max_comments` (20) |

- Nguồn tìm tài khoản: một từ khoá comment tối đa (số tài khoản lấy trên mỗi từ khoá × số video trên mỗi tài khoản), ví dụ 5 × 3 = 15 video, và không quá số lượt "Comment TikTok" còn lại trong ngày / trong giờ. Form hiện dòng này dưới ô (như bản vẽ bổ sung).
- Tài khoản thuộc nhóm tài khoản thì giới hạn của nhóm được ưu tiên, như Facebook.
- Loại chiến dịch đặt `limit_check_action_codes = ['tiktok_comment']` như Facebook `['fb_comment']`.
- Không có mức trần / mức thấp nhất riêng cho TikTok, không câu dặn riêng.

### 2.10 Cài đặt thêm (giữ nguyên)

"Thả tim video khi comment" (Facebook: "Like bài post khi comment", khoá `enablePostLike`), mặc định tắt.

### 2.11 Sau khi chạy: đưa khách vào nhóm (giữ nguyên)

Khung `CampaignResultGroups` như Facebook: đưa data đầu vào (tài khoản TikTok / từ khoá) vào Nhóm data theo kết quả comment. Khi code thêm `tiktok_comment_seeding` vào `campaignResultGroups.ts` (thao tác `tiktok_comment`, loại data TikTok).

### 2.12 Kiểm khi bấm Lưu

Mọi luật của Comment seeding Facebook giữ nguyên (chưa chọn tài khoản, danh sách trống, nội dung comment trống, tích AI mà trống, giới hạn / lịch sai …), thêm hai luật riêng:

| Trường hợp | Xử lý |
|---|---|
| Nội dung comment chắc chắn vượt độ dài TikTok cho phép | Hỏi "Sửa giúp / Vẫn lưu" |
| Tích "Lấy data" mà chưa chọn Nhóm data | Chặn |

### 2.13 Form tài khoản TikTok

Ở trang Tài khoản, nút Thêm tài khoản có thêm nền tảng **TikTok**:

- Ô: Tên gợi nhớ, Proxy (tuỳ chọn), Nhóm tài khoản. Không có ô mật khẩu.
- Dòng dặn: "Sau khi lưu, mở Trình duyệt của tài khoản để đăng nhập TikTok (quét mã QR bằng app TikTok). Tài khoản phải xác thực SĐT Việt Nam mới comment được."
- Trạng thái trên danh sách: "Đã đăng nhập" / "Chưa đăng nhập" (đọc cookie phiên, không mở trang TikTok theo nhịp), và **"checkpoint" khi TikTok đòi xác minh / captcha** (anh chốt 11/12: chặn cả tài khoản, mục 4.2 TT01).
- Lúc bị captcha cookie phiên vẫn còn, nên kiểm theo cookie sẽ nâng nhầm tài khoản lên "đã đăng nhập" ngay rồi engine lại chạy vào trang xác minh. Làm như Facebook ([accountPoller.ts:67](../src/main/domain/accounts/accountPoller.ts:67)): kiểm theo cookie chỉ được hạ ("chưa đăng nhập" khi mất cookie), không được đưa tài khoản ra khỏi "checkpoint"; chỉ ra khỏi "checkpoint" khi mở trang TikTok thấy không còn trang xác minh (AutoCheck vài phút một lần, hoặc khách bấm "Kiểm tra đăng nhập" sau khi tự xác minh trong tab Trình duyệt).
- Menu chuột phải: "Mở trình duyệt", "Kiểm tra đăng nhập".

### 2.14 Chi tiết chiến dịch (sau khi lưu)

| Tab | Nội dung |
|---|---|
| Lịch sử hành động | Mỗi comment một dòng "💬 Comment" — "Đã comment vào video của @abc: <nội dung>", kèm link video; thả tim một dòng "Thả tim" |
| Tiến trình | "🔎 "quán ăn quận 7": 23 video, 4 video phù hợp", "ℹ️ Không có video mới của @abc trong 7 ngày", "📥 Đã đẩy 3 tài khoản, 1 SĐT sang Nhóm data" |
| Log tìm video (như "Log tìm bài" của Facebook) | Mỗi video đã xét một dòng: link, chủ video, caption, ngày đăng, kết quả (Đã comment / Đã comment trước đó / Quá 7 ngày / Không chứa từ khoá / AI: không khớp + lý do / Tắt comment) |
| Data tìm được (khi bật lấy data) | Cột theo "Thông tin lấy thêm", SĐT / email hiện đầy đủ, nút Xuất Excel |
| Hành động, Báo cáo | Như các loại khác (thêm loại mới vào `campaignActionDescriptors.ts`) |

## 3. TikTok web hôm nay (nghiên cứu 10/12/2026)

Đọc tài liệu chính thức, điều khoản, mã nguồn mở của vài bộ tự động hoá TikTok, và **8 lần mở trang tiktok.com ẩn danh** bằng Chromium từ máy chủ ở Mỹ (không đăng nhập, không gửi gì). Kết quả từ IP Việt Nam, đã đăng nhập, trong Electron của app có thể khác: phải thử lại ở đợt 0 (mục 5). **[thử]** em mở trang thấy; **[tài liệu]** tài liệu chính thức; **[ngoài]** nguồn cộng đồng, chưa kiểm.

### 3.1 Không có API chính thức để comment vào video người khác

Display API và Content Posting API chỉ làm việc với tài khoản của chính người cấp quyền; Research API chỉ cấp cho nghiên cứu học thuật, cấm thương mại [tài liệu]; API for Business chỉ quản lý comment trên video / quảng cáo của chính doanh nghiệp [ngoài]. ⇒ **Chỉ làm được bằng trình duyệt đã đăng nhập**, như app đang chạy Facebook.

### 3.2 Cấu trúc trang

| Trang | Đọc được |
|---|---|
| Tài khoản `/@username` | JSON nhúng `__UNIVERSAL_DATA_FOR_REHYDRATION__` → `webapp.user-detail`: tên, `uniqueId`, `signature` (giới thiệu), `secUid`, số người theo dõi / video / tim [thử]. **Không có email / SĐT, không có danh sách video** (lưới tải bằng `/api/post/item_list/`, có sắp xếp Mới nhất) [thử] |
| Video `/@user/video/<id>` | `webapp.video-detail.itemInfo.itemStruct`: caption, ngày đăng, lượt xem / tim / comment, hashtag, trạng thái comment, **tác giả kèm giới thiệu và số người theo dõi** [thử] ⇒ một lần mở trang video có đủ caption và giới thiệu chủ video |
| Tìm kiếm `/search/video?q=`, `/search/user?q=` | Không nhúng kết quả; mở ẩn danh thì trang **không gửi yêu cầu lấy kết quả** [thử] ⇒ coi như cần đăng nhập |

- Mọi lệnh mạng của trang ký bằng `msToken` / `X-Bogus` / `X-Gnarly` / `X-Dynosaur` [thử] ⇒ không tự gọi API, để trang tự gọi rồi đọc phản hồi (app đã có cách đọc phản hồi mạng bằng `webContents.debugger` ở [zaloWebRuntimeService.ts:691](../src/main/services/zaloWebRuntimeService.ts:691)) hoặc đọc DOM.
- **Khi nghi máy tự động, TikTok trả 200 với thân rỗng**, lưới báo "Something went wrong" [thử]. Phải coi là "bị chặn" (mã TT10), không phải "không có video".
- Chỗ tìm phần tử ổn định là thuộc tính `data-e2e` [thử]: `user-bio`, `followers-count`, `video-desc`, `comment-icon`, `like-icon`, `login-modal`…; ô comment `[data-e2e="comment-input"] [contenteditable]`, nút `comment-post`, comment đã đăng `comment-level-1` [ngoài]. Để ở `auto_elements`.
- Đăng nhập web: QR bằng app, SĐT / email, Facebook, Google, Apple [thử]; cookie phiên `sessionid` / `sid_tt` / `uid_tt` [ngoài].
- Độ dài comment: 150 ký tự hay được nhắc; một nguồn nói đã lên 1.200 từ 08/2026 [ngoài, chưa kiểm].

### 3.3 Chống bot và giới hạn

- Captcha kéo mảnh ghép / xoay ảnh / vật 3D [ngoài]. **App không tự giải**: vượt biện pháp chặn bị cấm thẳng trong điều khoản; gặp captcha thì dừng, khách tự xác minh trong tab Trình duyệt.
- **Không có con số chính thức** về số comment được phép. Cộng đồng truyền tai [ngoài]: "bình luận quá nhanh" khoá ~24 giờ (có khi 72 giờ), dồn dập bị hạn chế ~14 ngày, comment giống nhau ở nhiều video bị lọc spam, comment spam **bị ẩn với người khác mà người đăng vẫn thấy**.
- Nghị định 147/2024/NĐ-CP: tài khoản mạng xã hội tại Việt Nam phải xác thực SĐT Việt Nam mới được comment [ngoài, tin báo chí].

### 3.4 Email / SĐT và pháp lý

- JSON hồ sơ trên web không có email / SĐT, kể cả tài khoản doanh nghiệp [thử]. Chỉ lấy được **khi chủ tài khoản tự gõ vào phần giới thiệu**; tỷ lệ chưa đo (đợt 0).
- Điều khoản TikTok cấm script tự động tương tác / thu thập, vượt biện pháp chặn, spam, đăng SĐT / email người khác; Hướng dẫn cộng đồng (hiệu lực 24/09/2026) cấm công cụ tự động [thử: đọc trang]. ⇒ Tính năng **vi phạm điều khoản TikTok theo đúng chữ**; hậu quả thực tế là tài khoản của khách bị hạn chế / khoá, comment bị ẩn.
- Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15: thu thập SĐT / email cá nhân rồi nhắn quảng cáo có rủi ro như đã ghi ở [WEB_DATA_SCAN_PLAN.md](WEB_DATA_SCAN_PLAN.md) mục 5 (em không phải luật sư).

## 4. Phần kỹ thuật (tóm tắt)

Đi đúng đường của nền tảng Website (V618, quét data) và Đăng tin BĐS (V738 / V740, có thao tác gửi + dấu "sắp gửi"): engine v2 chế độ workflow, chỉ Desktop, code làm việc với trang nằm trong block "[engine] tiktok_*" ở DB (sửa khi TikTok đổi giao diện không cần phát hành app).

### 4.1 DB (một nhánh migration chia phần như V618; số lấy ngay trước khi apply)

- **p1** (DDL ngắn): CHECK `auto_outcome_signal_rules.platform` thêm `tiktok`; bảng sổ `private.auto_tiktok_commented_videos` (chiến dịch + tài khoản + mã video, thời điểm; khoá duy nhất theo chiến dịch + tài khoản + mã video; giữ mãi) và `private.auto_tiktok_seen_accounts` (B1: chiến dịch + tài khoản TikTok của khách + tài khoản TikTok được tìm ra + thời điểm; dọn sau 90 ngày) (anh chốt 11/12, mục 1.3); 3 dòng `category_item` loại 5: `tiktok_person` "TikTok · Tài khoản", `tiktok_video_url` "TikTok · Link video", `tiktok_search_keyword` "TikTok · Từ khoá".
- **p2** (thân hàm, sinh từ thân production bằng script, kiểm md5 trước / sau, bản gỡ, chạy thử trong giao dịch huỷ, apply ngoài giờ làm việc): nhánh `tiktok` trong `aka_agent_engine_claim_target_v1` (chỉ Desktop, tổ chức bật, trả lượt còn lại), `report_v1` (dòng "Tìm data" không mã thao tác), `action_limit` (mặc định / trần từ setting), `finish_campaign_v2`, `close_run_v1`, snapshot tài khoản Desktop, `aka_agent_campaign_drafts`, nạp Nhóm data (`aka_agent_ingest_data_group_v186_internal` hiện chỉ nhận `facebook` / `zalo` / `email` / `sms` và `web`; nền tảng khác bị bỏ im lặng); RPC Desktop đọc / ghi sổ video đã comment.
- **p3** (dữ liệu): setting `tiktok.max_comments` (trần "Số video cần comment trên mỗi tài khoản / từ khoá", như `facebook.max_comments`); setting `tiktok.comment_max_chars` (độ dài comment tối đa, mục 2.6); setting bật cho khách `tiktok.campaigns` (mục 4.5); dòng loại nội dung `tiktok_comment` "Comment TikTok" trong `aka_crm_status` (`type = 'content_type'`, bảng dùng chung với CRM, nơi Desktop đọc danh sách kênh mẫu nội dung, [contentTemplateRepository.ts:377](../src/main/data/repositories/contentTemplateRepository.ts:377)); mã thao tác `tiktok_comment`, `tiktok_like` (`delivery`); loại chiến dịch (`allow_multiple_accounts = true`, `allow_secondary_account = false`, `limit_check_action_codes = [tiktok_comment]` như `facebook_comment_seeding`) `is_active = false` (Desktop bản cũ coi nền tảng lạ là Facebook, [campaignActionRepository.ts:85](../src/main/data/repositories/campaignActionRepository.ts:85)); `auto_campaign_action_data_types`; block + element + workflow + bước gửi mức 3; mã lỗi TT01–TT10 + chính sách; `ai_using` / `ai_prompt` cho lọc caption (Haiku 5.5, dự phòng gpt-6-luna, như V640 / V646) và viết lại comment mỗi lượt (cùng mô hình với bản viết lại comment của Facebook, **không dùng Claude**: Haiku 5.5 từng từ chối viết lại nội dung quảng cáo và trả câu từ chối).

### 4.2 Mã lỗi (anh duyệt cách xử lý 11/12)

| Mã | Khi nào | Xử lý |
|---|---|---|
| TT01 | Trang xác minh / captcha | **Chặn cả tài khoản** (anh chốt 11/12, như checkpoint Facebook): tài khoản sang "checkpoint", data về hàng đợi, mọi chiến dịch của tài khoản chờ tới khi khách tự xác minh trong tab Trình duyệt (cách đưa tài khoản ra khỏi "checkpoint" ở mục 2.13); không tạm dừng chiến dịch. "Lý do đang chờ" của chiến dịch ghi tài khoản đang cần xác minh, kèm nút "Mở trình duyệt" |
| TT02 | Chưa đăng nhập / phiên hết | Hạ tài khoản "chưa đăng nhập", chiến dịch chờ |
| TT03 | Bình luận quá nhanh / bị chặn comment tạm thời | Khoá thao tác `tiktok_comment` của tài khoản 24 giờ, data về hàng đợi |
| TT04 | Video tắt comment / chỉ bạn bè | Bỏ video, không tính lượt |
| TT05 | Video / tài khoản không còn, riêng tư | Data hoàn thành "không tồn tại", không tính lượt |
| TT06 | Tài khoản của mình bị hạn chế comment | Khoá thao tác `tiktok_comment` của tài khoản tới ngày TikTok ghi (không ghi thì 24 giờ), data về hàng đợi, mọi chiến dịch của tài khoản chờ, hết khoá tự chạy tiếp (anh chốt 11/12; bản 2 ghi tạm dừng chiến dịch, nhưng chiến dịch khác của tài khoản vẫn gặp lại lỗi) |
| TT07 | Không thấy ô comment / nút Đăng | Thất bại, 4 data liền thì tạm dừng (như FB41) |
| TT08 | Đã bấm Đăng mà không xác nhận được | "Không rõ đã gửi", không gửi lại |
| TT09 | AI lọc caption lỗi cả hai mô hình | Bỏ video; nhiều lần liền thì tạm dừng (như FB53) |
| TT10 | Trang trả "200 rỗng" / "Something went wrong" | Data về hàng đợi, khoá 60 phút; 3 lần liền thì **chặn cả tài khoản như TT01** (cùng là TikTok nghi máy tự động nên xử lý theo tài khoản như captcha; bản 2 ghi tạm dừng chiến dịch) |

Câu cho khách anh duyệt từng câu khi code.

### 4.3 Desktop

- Theo danh sách điểm sửa của Website: cờ đăng nhập `AuthUser.tiktokEnabled` đọc lúc đăng nhập như `webPostEnabled` của Đăng tin BĐS ([authRepository.ts:191](../src/main/data/repositories/authRepository.ts:191), [listingPostRepository.ts:80](../src/main/data/repositories/listingPostRepository.ts:80): DB trả tổ chức có được bật không theo setting, mục 4.5), quyền nền tảng ([entitlementRepository.ts:744](../src/main/data/repositories/entitlementRepository.ts:744) + bản renderer), AccountPanel ([AccountPanel.tsx:194](../src/renderer/src/components/CampaignPanels/AccountPanel.tsx:194)), nhãn, UA (tab Trình duyệt và cửa sổ chạy ngầm **không đặt UA giả Chrome 120** cho TikTok, như Website, [BrowserPage.tsx:493](../src/renderer/src/pages/BrowserPage.tsx:493); thử ở đợt 0), AutoCheck đọc cookie TikTok ([accountPoller.ts:59](../src/main/domain/accounts/accountPoller.ts:59) đang bỏ qua mọi tài khoản khác Facebook) và không đưa tài khoản ra khỏi "checkpoint" theo cookie (mục 2.13, như nhánh Facebook ở [accountPoller.ts:67](../src/main/domain/accounts/accountPoller.ts:67)); "Lý do đang chờ" ([campaignPendingReasonService.ts](../src/main/services/campaignPendingReasonService.ts)) nói tài khoản TikTok đang cần xác minh.
- Mẫu nội dung kênh `tiktok_comment`: thêm vào `ContentTemplateChannelName` ([types.ts:2753](../src/shared/types.ts:2753)), `SUPPORTED_CHANNEL_NAMES` ([contentTemplateRepository.ts:27](../src/main/data/repositories/contentTemplateRepository.ts:27)), trang Mẫu nội dung ([ContentTemplateWorkspace.tsx:67](../src/renderer/src/components/ContentTemplates/ContentTemplateWorkspace.tsx:67)), bộ lọc kênh của form (như `FACEBOOK_CONTENT_TEMPLATE_CHANNELS`, [CampaignFormModal.tsx:603](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx:603)). Desktop bản cũ chỉ đọc các kênh nó biết và **giữ nguyên kênh lạ khi lưu mẫu** ([contentTemplateRepository.ts:264](../src/main/data/repositories/contentTemplateRepository.ts:264) `serializeChannels`), nên sửa mẫu trên bản cũ không làm mất kênh TikTok. Có một chỗ vướng: mẫu **chỉ có** kênh TikTok thì Desktop bản cũ báo "Vui lòng bật và nhập nội dung cho ít nhất một kênh." khi sửa.
- Engine adapter mới `src/main/engineAdapters/tiktok/` (host như `desktopWebRunner.ts`, phần ghi dấu "sắp gửi" như `listingPostTarget.ts`), host mới trong `DesktopEngineRunner`, bộ lập lịch như `runWebEngineTarget`; lõi `packages/campaign-engine/src/tiktok/registry.ts`. `PageController` thêm cách đọc phản hồi mạng theo mẫu link (hiện chỉ dùng `debugger` cho `uploadFile`).
- Form: đi cùng nhánh comment seeding sẵn có trong `CampaignFormModal.tsx` (mục 2.0), chỉ thêm ba phần riêng (Comment theo, ô video, Lấy data) trong `TiktokSeedingFormSections.tsx`; `campaignActionDescriptors.ts`, `campaignRepeat.ts`, `campaignResultGroups.ts`, danh sách loại "portable" ở `types.ts`; "Lý do đang chờ"; tab Log tìm video, Data tìm được. "aka Cài đặt" của Cài đặt chung / Lịch / Giới hạn như Facebook; form Agent (AI) không làm đợt đầu.
- `src/shared/tiktok.ts`: chuẩn hoá @username / link video, tách SĐT / email từ giới thiệu, hằng số.

### 4.4 Web / iOS / App Server / Fly

Không làm đợt đầu. Kiểm Web / iOS không vỡ khi gặp tài khoản / chiến dịch nền tảng `tiktok`, và trang Mẫu nội dung của Web giữ nguyên kênh `tiktok_comment` khi khách sửa mẫu trên Web (chưa kiểm).

### 4.5 Bật cho khách

Anh chốt 11/12: **bật bằng setting giống hệt Đăng tin BĐS** (`web_post.campaigns`): setting `tiktok.campaigns` = `{"organizationIds":[1]}` lúc đầu, mở thêm tổ chức chỉ sửa setting; không làm gói riêng, không thêm cột cờ trên bảng tổ chức. Desktop đọc lúc đăng nhập (mục 4.3), nên đổi setting có hiệu lực khi khách đăng nhập lại. (Ngày 10/12 anh trả lời "không" cho câu này ở bản 2; ngày 11/12 anh chọn setting như BĐS.)

Dù vậy, loại chiến dịch vẫn phải `is_active = false` tới khi bản Desktop có TikTok phát hành (Desktop cũ coi nền tảng lạ là Facebook).

## 5. Các đợt

| Đợt | Nội dung |
|---|---|
| 0 | Thử thật bằng tài khoản TikTok thử của anh trong Electron của app: đăng nhập (UA thật / UA giả), cookie, đọc trang tài khoản / tìm kiếm / video khi đã đăng nhập, đăng 3–5 comment **thật vào video công khai của người khác** (anh chốt 11/12), cách nhau khoảng 90 giây, cách xác nhận comment đã lên, **độ dài comment tối đa thật** (đặt `tiktok.comment_max_chars`), captcha xuất hiện lúc nào và cookie phiên còn không khi đang bị captcha (mục 2.13), tỷ lệ tài khoản có SĐT / email trong giới thiệu. Không có đợt 0 thì luồng ở mục 1.2 chỉ là giả định |
| 1 | Tài khoản TikTok; form với phần chung như Comment seeding Facebook (mục 2.0); nguồn "theo tài khoản" + "tìm video"; nội dung như Facebook (kể cả AI viết lại mỗi lượt); lọc từ khoá + AI caption; sổ video đã comment; Lịch sử hành động, Log tìm video |
| 2 | Nguồn "tìm tài khoản", thả tim, lấy data + Nhóm data loại mới + tab Data tìm được, "Sau khi chạy: đưa khách vào nhóm" |
| 3 | Mở cho khách bằng setting `tiktok.campaigns` (mục 4.5), câu cho khách hoàn chỉnh |

## 6. Rủi ro

- **Tài khoản TikTok của khách bị hạn chế / khoá**, comment bị ẩn mà khách không biết: rủi ro sản phẩm lớn nhất, không loại được, chỉ giảm bằng giới hạn thấp, nghỉ dài, comment khác nhau, dừng ngay khi có dấu hiệu.
- Sổ "video đã comment" tính theo chiến dịch (anh chốt 11/12), nên khi khách nhân bản / tạo lại chiến dịch cùng danh sách, hoặc chạy hai chiến dịch có từ khoá gần nhau, cùng một tài khoản có thể comment lại video đã comment ở chiến dịch kia. Đây là chủ ý (mỗi chiến dịch một mục đích, như Facebook); TikTok có thể coi là spam.
- TikTok đổi giao diện / cách chặn thường xuyên: code trên trang để ở DB, có mã lỗi riêng cho "không thấy phần tử" và "bị chặn".
- Vi phạm điều khoản TikTok và rủi ro dữ liệu cá nhân (mục 3.4). Anh chốt 11/12: không hiện câu báo trước cho khách.
- Giới hạn do người dùng tự đặt; mặc định lấy theo Comment seeding Facebook (30 / ngày, 9 / 65 phút, nghỉ 30 giây) chưa biết có an toàn với TikTok. Cần số đo từ tài khoản thật sau đợt 1 rồi mới bàn có đổi mặc định không.

## 7. Anh đã chốt, câu còn chờ

Anh chốt 10/12/2026:

| # | Câu | Anh chốt | Đã sửa ở |
|---|---|---|---|
| 2 | Nguồn "Danh sách link video" | Không làm | 1.1, 2.2 |
| 3 | "Lấy tài khoản" | Chủ video | 2.7 |
| 4 | Nội dung comment | Người dùng soạn, như Facebook | 1.2, 2.6 |
| 6 | Giới hạn | Người dùng tự cài đặt | 2.9 |
| | Cài đặt chung, thời gian, giới hạn, tài khoản, data từ form | Giữ nguyên như Comment seeding Facebook | 2.0 và các mục 2.x |

Anh chốt 11/12/2026 (hộp chọn):

| Câu | Anh chốt | Đã sửa ở |
|---|---|---|
| Câu 1, bật cho khách bằng gì | Setting giống hệt Đăng tin BĐS (`tiktok.campaigns`), không gói riêng, không cột cờ | 4.1 p3, 4.3, 4.5, 5 |
| Gặp captcha / trang xác minh | Chặn cả tài khoản (như checkpoint Facebook), mọi chiến dịch của tài khoản chờ; không tự giải | 2.13, 4.2 TT01, 4.3 |
| Câu 5, nhiều tài khoản cùng comment một video | Giữ như Comment seeding Facebook ("Chia đều data" mặc định tắt) | 1.3 |
| Đợt 0 | Được comment thật vào video công khai của người khác (3–5 câu, cách ~90 giây) | 5 |
| Nguồn tìm tài khoản: mặc định | 7 ngày, có ô "Bỏ qua video ghim" | 2.5 |
| Nguồn tìm tài khoản: "Số video cần comment" | Tính trên mỗi tài khoản | 2.9 |
| Đổi giữa hai cách tìm theo từ khoá | Giữ danh sách, không hỏi | 2.2 |
| Mẫu nội dung | Thêm loại mẫu TikTok riêng | 2.6, 4.1 p3, 4.3 |
| Sổ "video đã comment" | Theo chiến dịch (như Facebook, chiến dịch khác vẫn comment được), giữ mãi | 1.3, 2.5, 4.1 p1, 6 |
| Sổ "tài khoản đã xét" (nguồn tìm tài khoản) | Theo chiến dịch + tài khoản TikTok của khách (các tài khoản cùng comment một người), giữ 90 ngày, ghi cả tài khoản không có video hợp điều kiện | 1.3, 4.1 p1 |
| TT06, tài khoản bị hạn chế comment | Khoá comment của tài khoản tới ngày TikTok ghi (không ghi thì 24 giờ), không tạm dừng chiến dịch | 4.2 |
| Các mã lỗi còn lại (TT02–TT05, TT07–TT10) | Duyệt theo đề xuất (TT03 khoá 24 giờ; TT10 3 lần liền chặn cả tài khoản) | 4.2 |
| Câu báo trước rủi ro điều khoản TikTok | Không cần | 6 |

Còn chờ:

1. **Đợt 0**: anh cho một tài khoản TikTok thử đã xác thực SĐT Việt Nam.
2. **Phạm vi và chia đợt** (mục 5): đợt đầu chưa làm comment kèm ảnh, lọc theo nội dung comment, form Agent, Web / iOS.
3. **Câu cho khách** của từng mã lỗi / thông báo: anh duyệt từng câu khi code.
4. **Form**: anh chưa duyệt hai bản thiết kế (link ở đầu tài liệu). Bước 11 "Sau khi chạy: đưa khách vào nhóm" ở bản gốc mới là khung giữ chỗ.
