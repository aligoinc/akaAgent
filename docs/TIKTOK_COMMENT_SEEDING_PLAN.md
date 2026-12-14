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

"Nhập trực tiếp" / "Chọn nhóm data" như Facebook (`facebook_comment_seeding` là loại "portable", [types.ts:1093](../src/shared/types.ts:1093); thêm `tiktok_comment_seeding` vào cùng danh sách). Nhóm data chọn được theo nguồn: tài khoản → "TikTok · Tài khoản", từ khoá → "TikTok · Từ khoá" (hai loại Nhóm data mới, mục 4.1). Đã code 12/12, mục 5.2e.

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

- Không có "Media comment": ô comment của TikTok web không có nút gửi ảnh (đợt 0, mục 3.5).
- TikTok giới hạn độ dài comment nhưng chưa biết con số (150 ký tự hay được nhắc, một nguồn nói đã lên 1.200 từ 08/2026; mục 3.2). Con số để ở setting `tiktok.comment_max_chars` (đợt 0 đo được trần của TikTok web là 2.200 ký tự, mục 3.5; giá trị đặt chờ anh chốt), **không viết cứng trong app** (bản thiết kế gốc đang ghi cứng 150), để TikTok đổi thì chỉ sửa DB. Nội dung chắc chắn vượt thì lúc lưu hỏi "Sửa giúp / Vẫn lưu" (luật độ dài của bộ kiểm cú pháp nội dung, thêm kênh TikTok đọc số từ setting).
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

- Khoá (đã code, mục 5.2c): `tiktokSeeding.collect` = `{ enabled, groups: { account | phone | email | video: { groupId, groupName } }, fields: [...], infoMap: {info1..info5} }` ([tiktokCollect.ts](../src/shared/tiktokCollect.ts)); Nhóm data đích nằm trong `collect.groups`, không dùng `findDataTargetDataGroups`.
- Mỗi dòng đích chọn bằng `DataGroupPickerModal` (chỉ nhóm đúng loại) và `QuickCreateDataGroupDialog` (khoá loại theo dòng), [TiktokCollectSection.tsx](../src/renderer/src/components/CampaignPanels/TiktokCollectSection.tsx).
- "Thông tin lấy thêm" + "Đưa vào cột" theo khung của Tìm data Website.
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

### 3.5 Kết quả đợt 0 (11/12/2026, phần đã làm)

Anh đăng nhập tài khoản thử `@ke77299` (tài khoản tạo 2021, **chưa gắn SĐT / email**: `is_phone_binded: false`) trong trình duyệt của app Claude (Chrome 156, UA thật, IP Việt Nam); video tắt tiếng. Người lạ kiểm bằng một cửa sổ Electron 33 của app (UA thật của app, chưa đăng nhập).

Đọc trang (đã đăng nhập):

| Trang | Kết quả |
|---|---|
| Tìm tài khoản `/search/user?q=` | Chạy được. Trang tự gọi `/api/search/user/full/`, phản hồi có `user_list[].user_info`: `uid`, `nickname`, `unique_id`, `sec_uid`, **`signature` (giới thiệu)**, `follower_count`, `total_favorited`. DOM chỉ có tên, @, số người theo dõi, **không có giới thiệu** ⇒ đọc phản hồi mạng. 2/5 tài khoản đầu (từ khoá quán ăn) có SĐT trong giới thiệu (mẫu nhỏ) ⇒ lấy SĐT ngay từ kết quả tìm, không cần mở trang tài khoản |
| Tìm video `/search/video?q=` | 12 video mỗi lần tải (`/api/search/item/full/`); DOM `data-e2e` `search_video-item`, `search-card-video-caption`, `search-card-user-unique-id`, `video-views` |
| Trang tài khoản `/@user` | Lưới `[data-e2e="user-post-item"]` (19 ô lần đầu); video ghim có nhãn "Đã ghim" (`video-card-badge`); có cả **bài ảnh** `/photo/<id>` lẫn video |
| Trang video | `itemStruct` trong JSON nhúng: `createTime`, `itemCommentStatus`, `stats`, giới thiệu tác giả. Mã video và mã comment dịch phải 32 bit ra thời điểm đăng (giây) |

Comment (3 comment thật vào video công khai, cách nhau 2–4 phút, câu khen quán ăn / quán cà phê đúng nội dung video):

- Khung comment **ẩn sau nút "Đọc hoặc viết bình luận"**: bấm `button` bên trong `[aria-label^="Đọc hoặc viết bình luận"]`; bấm vào khung ngoài (`div`) không mở. Trang video có sẵn video kế tiếp bên dưới (hai nút cùng nhãn) ⇒ chọn nút đang nằm trong màn hình. Bấm bằng `click()` giả lập được.
- Ô nhập là Draft.js `[data-e2e="comment-input"] [contenteditable="true"]`; nút `button[data-e2e="comment-post"]` (nhãn "Đăng"). Bộ đếm ghi **"/2200" ⇒ tối đa 2.200 ký tự**, không phải 150.
- **Gõ bằng `document.execCommand('insertText')` làm sập khung comment** (React báo lỗi `removeChild`, khung hiện "Đã xảy ra lỗi"), 2/2 lần. Đây là cách `page.type` đang gõ vào ô contentEditable ([pageController.ts:403](../src/main/v2/runtime/pageController.ts:403)) ⇒ block TikTok **không dùng `page.type`**. Gõ bằng bàn phím của trình duyệt (không qua script trong trang) sau khi `focus()` ô nhập thì đúng 3/3 lần; trong app tương ứng là `page.insertText` (`webContents.insertText`, có sẵn ở [pageController.ts:577](../src/main/v2/runtime/pageController.ts:577)), phải thử lại trong Electron (việc 2 bên dưới).
- Ô comment trên web chỉ có nút gắn thẻ `@` (`comment-at-icon`) và emoji (`comment-emoji-icon`), **không có nút gửi ảnh**, trang không có ô chọn tệp ⇒ bỏ hẳn "Media comment" (mục 2.6).
- Gửi: bấm nút Đăng bằng `click()` giả lập được; **phím Enter cũng gửi** ⇒ nội dung nhiều dòng phải nối thành một dòng trước khi gõ (xuống dòng là gửi luôn).
- Trang gửi `POST /api/comment/publish/` (nội dung nằm trong link), trả `status_code: 0`, `status_msg: "Comment sent successfully"`, `comment.cid`, **`comment.status: 2`**. Comment hiện ngay trong `[data-e2e="comment-level-1"]` của người đăng, `comment-count` tăng 1 ⇒ xác nhận đã gửi bằng phản hồi publish (`status_code` 0 + có `cid`), không bằng DOM.
- Trang gọi `/api/comment/list/` liên tục khi khung comment mở (47 lần trong vài phút).
- **Cả 3 comment bị TikTok ẩn với người khác.** Người lạ (Electron chưa đăng nhập) mở lại sau 5–12 phút: không thấy comment nào, tổng số comment của 3 video giữ nguyên số trước khi đăng (0 / 29 / 3). Phía tài khoản đăng, `/api/comment/list/` trả comment của mình với **`status: 2`, `update_reason: "Shark,"`** (tên hệ thống chống spam của TikTok), `share_info.acl.code: 1`; comment của người khác là `status: 1`, `update_reason: "pass"`. Số comment trên nút video phía tài khoản đăng cũng không tính comment của mình. Comment 1 gõ hoàn toàn bằng tay vẫn bị ẩn ⇒ không phải do cách gõ; nghi do tài khoản chưa gắn SĐT (Nghị định 147, mục 3.3), chưa kiểm được.
- Comment thứ 4 (11/12 13:32) bằng tài khoản thứ hai `@kjuenn` (anh nói đã gắn SĐT), cùng trình duyệt: vẫn `status: 2`, người lạ không thấy (tổng số comment giữ 84). Phản hồi publish ghi `is_phone_binded: false`, `bind_phone: ""` cho cả hai tài khoản, và trang cài đặt TikTok web không hiện SĐT ⇒ web không cho biết tài khoản đã gắn SĐT hay chưa. Hai tài khoản đều trống (0 video, 0 người theo dõi) và dùng chung một trình duyệt (cùng `device_id`) ⇒ chưa tách được nguyên nhân là tài khoản hay thiết bị.
- Comment thứ 5 (11/12 13:35) bằng `@kjuenn` từ **cửa sổ Electron 33 của app** (thiết bị khác, UA thật của Electron; anh quét QR): mở khung bằng `click()` giả lập, `focus()` ô nhập, chèn chữ bằng CDP `Input.insertText` (đường của `webContents.insertText`) thì gõ đúng, bấm Đăng bằng `click()` giả lập thì gửi được ⇒ cách gõ dự định cho block chạy được trong Electron. Vẫn `status: 2`, `update_reason: "Shark,"`, tổng 270 không đổi (số trên nút tăng lên 271 chỉ là trang tự cộng tạm, tải lại về 270). Thân phản hồi `/api/comment/publish/` đọc qua CDP trong Electron ra rỗng (1/1 lần, trong trình duyệt Claude đọc được) ⇒ cách xác nhận chắc hơn là đọc lại `/api/comment/list/` tìm comment của mình (`status`, `update_reason`).
- **Tổng cộng 5/5 comment bị ẩn**, 2 tài khoản, 2 thiết bị, cùng một mạng. Comment gõ tay cũng bị ⇒ không do cách gõ. Còn lại hai khả năng: tài khoản trống / ít hoạt động bị hệ thống chống spam giữ comment, hoặc comment từ web (cùng mạng) bị giữ. Tách được bằng một comment anh tự đăng từ app TikTok trên điện thoại với `@kjuenn`.
- **Comment từ app TikTok trên điện thoại không bị ẩn**: anh comment bằng `@kjuenn` từ điện thoại (11/12 13:41, một sticker, không có chữ) vào video 13 comment: `status: 1`, `update_reason: "pass"`, số comment tăng thật lên 14. Cùng tài khoản, comment từ web (trình duyệt Claude và Electron của app) đều `status: 2` "Shark" ⇒ tài khoản không bị chặn comment; TikTok giữ comment đăng từ web của tài khoản này. Anh xác nhận không do nội dung (11/12). Cả hai nơi đăng từ web đều có UA lạ (`Claude/19.9903.0`, `Electron/33.4.11` kèm `aka-biz-auto/11.7.0`) và chữ được chèn bằng công cụ (CDP), chưa có comment nào gõ tay trên Chrome thường ⇒ chưa tách được "TikTok giữ mọi comment từ web" với "TikTok nhận ra trình duyệt lạ / tự động".
- Anh comment "hay" bằng `@ke77299` (chưa gắn SĐT, gõ tay) vào video 504 comment (11/12 ~13:55): phía người đăng thấy comment, nhưng **`@kjuenn` cuộn hết 504 comment (37 trang tới `has_more: 0`) không thấy** ⇒ bị ẩn với người khác. Comment luôn hiện với chính người đăng kể cả khi bị ẩn ⇒ muốn biết người khác có thấy không phải xem bằng tài khoản khác (hoặc đọc `status` / `update_reason` phía người đăng).
- Anh comment "nhìn ngon" vào video 62 comment (11/12 ~14:00): `@kjuenn` cuộn hết (7 trang, `has_more: 0`) không thấy comment nào chứa "ngon" và không có comment nào của hai tài khoản thử ⇒ bị ẩn với người khác (nếu là comment của `@kjuenn` thì chính `@kjuenn` phải thấy, nên đây là comment của tài khoản khác, nhiều khả năng `@ke77299`).
- Danh sách comment chỉ tải thêm khi cuộn **khung chứa danh sách** (phần tử cha có `overflow-y: auto`), `scrollIntoView` comment cuối không đủ.
- Chrome hệ thống do Playwright mở (hồ sơ mới, chưa đăng nhập) nhận `/api/comment/list/` 200 với thân rỗng (TikTok chặn trình duyệt tự động, đúng hiện tượng TT10 ở mục 3.2); cửa sổ Electron của app chưa đăng nhập thì đọc được (mục trên).
- **Phép thử quyết định (11/12 ~14:10): anh gõ tay comment bằng `@kjuenn` trên Chrome thường của máy: `status: 1`, `update_reason: "pass"`, `acl.code: 0`, số comment tăng thật 14 → 15.** ⇒ TikTok không giữ comment từ web nói chung; nó giữ comment mà em đăng bằng công cụ (UA lạ `Claude/…` / `Electron/…`, chèn chữ và bấm bằng sự kiện không phải người dùng thật). Tài khoản chưa gắn SĐT (`@ke77299`) thì bị ẩn cả khi anh gõ tay ⇒ khách phải dùng tài khoản đã gắn SĐT.
- **Anh gõ tay trong cửa sổ Electron (cùng `@kjuenn`, 11/12 ~14:15): vẫn `status: 2` "Shark", `acl.extra` `{"reason":"2"}`** ⇒ không do cách nhập; TikTok nhận ra chính trình duyệt Electron. Những gì cửa sổ Electron để lộ (so với Chrome thường): UA có `aka-biz-auto/11.7.0` và `Electron/33.4.11`, Chromium 130 (Chrome thật lúc đó ~156), Client Hints chỉ có `Chromium` (không có `Google Chrome`), `window.chrome` rỗng; `navigator.webdriver` vẫn `false`.
- **Cửa sổ Electron hồ sơ mới khai như Chrome ngay từ đầu (UA Chrome 130, Client Hints có `Google Chrome` ở cả trang lẫn header request, `window.chrome` có `app`/`csi`/`loadTimes`), anh đăng nhập `@kjuenn` bằng QR rồi gõ tay (11/12 ~14:20): vẫn `status: 2` "Shark", số comment không tăng.** Hai giả thuyết còn lại, chưa tách được: (1) TikTok nhận ra Electron / Chromium 130 ở tầng sâu hơn UA (tính năng JS, bản Chromium cũ); (2) phiên đăng nhập mới trên thiết bị mới bị giữ comment một thời gian (mọi phiên bị ẩn đều mới đăng nhập trong ngày 11/12; anh xác nhận phiên `@kjuenn` trên Chrome thường đã đăng nhập từ trước). Phép thử tách: anh đăng nhập `@kjuenn` mới trong cửa sổ ẩn danh của Chrome thật rồi gõ tay một comment (công khai ⇒ loại (2), vấn đề ở Electron; bị ẩn ⇒ phiên mới bị giữ); song song để cửa sổ khai như Chrome mở, hôm sau gõ tay lại.
- (Đã làm, ghi lại phép thử) Việc còn phải thử để biết app làm được không: cửa sổ Electron hồ sơ mới, ngay từ đầu (trước khi đăng nhập) khai như Chrome thường (UA Chrome, Client Hints có `Google Chrome` qua `Emulation.setUserAgentOverride`), anh đăng nhập lại rồi gõ tay một comment. Công khai ⇒ tab TikTok của app phải khai như Chrome; vẫn ẩn ⇒ TikTok nhận ra Electron ở tầng sâu hơn (hoặc bản Chromium 130 quá cũ), hướng chạy bằng trình duyệt của app khó làm.
- ⇒ Phản hồi publish đã cho biết comment có bị ẩn không: `comment.status` 1 là công khai, 2 là chỉ người đăng thấy. Bộ chạy phải đọc trường này, không coi "Comment sent successfully" là đã comment thành công.
- **Đọc lại 14/12/2026 (anh: "Cho thử comment bằng 14842 đi"): comment chạy trong app phần lớn công khai.** 27 comment bộ chạy đăng bằng 14842 (`@kjuenn`, phiên đăng nhập trong app từ 12/12; cửa sổ Electron UA mặc định như app) 12/12 và 14/12: lúc đăng 22 ra `status: 7` (đang xét), 4 ra `status: 2`. Đọc lại 14/12 ~17:10 VN từ bản sao phiên (phía người đăng): mọi comment `7` đã thành `status: 1`, `update_reason: "pass"`; 4 comment `2` vẫn `"Shark,"` (1 video không đọc được). Người lạ (Electron chưa đăng nhập) thấy 3/3 comment `1` đã thử, không thấy 2/2 comment `2` (cuộn hết danh sách). 4 comment bị ẩn đều ở 12/12 09:30–10:29 (lượt chạy dồn ~18 comment / 1,5 giờ); cùng câu "Nhìn là muốn ghé liền" bị ẩn lúc 10:16 mà công khai lúc 10:30 ⇒ không do nội dung; 14/12 9/9 công khai. ⇒ Electron không bị chặn toàn bộ như phép thử 11/12 (hồ sơ mới đăng nhập trong ngày); TikTok giữ một phần comment (4/26), chưa rõ theo tần suất hay điểm rủi ro. `status` lúc đăng là đủ để biết bị ẩn (`2`) hay không; `7` cần đọc lại để chốt nhưng tới nay luôn thành công khai. Bộ chạy hiện ghi mọi lượt là "Đã comment" (lưu `commentStatus` trong dữ liệu dòng lịch sử, chưa xử lý `2`).
- Không gặp captcha trong ~25 lần mở trang và 3 comment.

Phần đợt 0 còn lại:

1. Thử bằng tài khoản **đã gắn SĐT Việt Nam** (mục 7 còn chờ #1): comment có ra `status: 1` (người khác thấy) không. Nếu tài khoản đã gắn SĐT vẫn ra `status: 2` thì tính năng không có giá trị với khách.
2. Trong Electron của app đã đăng nhập: UA thật / UA giả Chrome 120, cửa sổ chạy ngầm ẩn (`focus()` + `webContents.insertText` khi cửa sổ không có tiêu điểm), đọc phản hồi mạng bằng `webContents.debugger`.
3. Captcha xuất hiện lúc nào, cookie phiên còn không khi đang bị captcha (mục 2.13).

## 4. Phần kỹ thuật (tóm tắt)

Đi đúng đường của nền tảng Website (V618, quét data) và Đăng tin BĐS (V738 / V740, có thao tác gửi + dấu "sắp gửi"): engine v2 chế độ workflow, chỉ Desktop, code làm việc với trang nằm trong block "[engine] tiktok_*" ở DB (sửa khi TikTok đổi giao diện không cần phát hành app).

### 4.1 DB (một nhánh migration chia phần như V618; số lấy ngay trước khi apply)

V758 (p1–p3, đã apply 11/12, mục 5.2c) và V778 (Nhóm data làm nguồn, chưa apply, mục 5.2e).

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

Loại chiến dịch giữ `is_active = false` cả sau khi phát hành (Desktop cũ coi nền tảng lạ là Facebook, mà máy cũ còn trong đàn): bản Desktop có TikTok đọc riêng dòng này khi tổ chức nằm trong `tiktok.campaigns` ([campaignActionRepository.ts:98](../src/main/data/repositories/campaignActionRepository.ts:98)), như ba loại quét data website của V618. Mở cho khách chỉ là thêm tổ chức vào setting, không bật `is_active`.

## 5. Các đợt

| Đợt | Nội dung |
|---|---|
| 0 | Thử thật bằng tài khoản TikTok thử của anh trong Electron của app: đăng nhập (UA thật / UA giả), cookie, đọc trang tài khoản / tìm kiếm / video khi đã đăng nhập, đăng 3–5 comment **thật vào video công khai của người khác** (anh chốt 11/12), cách nhau khoảng 90 giây, cách xác nhận comment đã lên, **độ dài comment tối đa thật** (đặt `tiktok.comment_max_chars`), captcha xuất hiện lúc nào và cookie phiên còn không khi đang bị captcha (mục 2.13), tỷ lệ tài khoản có SĐT / email trong giới thiệu. Không có đợt 0 thì luồng ở mục 1.2 chỉ là giả định |
| 1 | Tài khoản TikTok; form với phần chung như Comment seeding Facebook (mục 2.0); nguồn "theo tài khoản" + "tìm video"; nội dung như Facebook (kể cả AI viết lại mỗi lượt); lọc từ khoá + AI caption; sổ video đã comment; Lịch sử hành động, Log tìm video |
| 2 | Nguồn "tìm tài khoản", thả tim, lấy data + Nhóm data loại mới + tab Data tìm được, "Sau khi chạy: đưa khách vào nhóm" |
| 3 | Mở cho khách bằng setting `tiktok.campaigns` (mục 4.5), câu cho khách hoàn chỉnh |

### 5.1 Kế hoạch code đợt 1 (theo đường của Website V618, commit `34ebb09a`)

Nhánh `claude/tiktok-comment-seeding` (worktree `.claude/worktrees/tiktok-seeding`). Đã có: `src/shared/tiktok.ts` (hằng số, chuẩn hoá @username / link video, mã → thời điểm, nối comment một dòng, tách SĐT / email từ giới thiệu), kiểm `node scripts/tiktok/shared-smoke.cjs`.

| Phần | Chỗ sửa | Ghi chú |
|---|---|---|
| DB p1 | CHECK `platform` thêm `tiktok`; `private.auto_tiktok_commented_videos`, `private.auto_tiktok_seen_accounts`; 3 dòng `category_item` | Bộ sinh `scripts/build-vNNN-sql.cjs`, bài kiểm PG17 |
| DB p2 | claim / report / action_limit / finish / close_run / snapshot tài khoản Desktop / nháp; RPC sổ video đã comment | Sinh từ thân production đọc ngay trước khi viết, kiểm md5, apply ngoài giờ |
| DB p3 | 3 setting, loại nội dung `tiktok_comment`, mã thao tác, loại chiến dịch `is_active = false`, data types, block / element / workflow `[engine] tiktok_*`, TT01–TT10 + chính sách, `ai_using` lọc caption | Code block ở `scripts/tiktok/blocks/`; gõ comment bằng `focus()` + `page.insertText`, không `page.type` |
| Đăng nhập | `AuthUser.tiktokEnabled` ([authRepository.ts](../src/main/data/repositories/authRepository.ts), `currentUser.ts`), quyền nền tảng ([entitlementRepository.ts](../src/main/data/repositories/entitlementRepository.ts) + `src/renderer/src/utils/entitlements.ts`) | Như `webScanEnabled` / `webPostEnabled` |
| Tài khoản | `accountRepository` tạo tài khoản `tiktok`, `AccountPanel`, `accountLabels`, `accountPoller` (cookie `sessionid`, không nâng tài khoản "checkpoint"), `BrowserPage` + `backgroundPageManager` (UA theo kết quả đợt 0 trong Electron) | |
| Engine | `packages/campaign-engine/src/tiktok/registry.ts`, `contracts.ts`; `src/main/engineAdapters/tiktok/` (host như `desktopWebRunner.ts`, dấu "sắp gửi" như `listingPostTarget.ts`); `DesktopEngineRunner`, `campaignScheduler` | Xác nhận đã gửi bằng phản hồi `/api/comment/publish/` (`status_code` 0 + `cid`) đọc qua `webContents.debugger` |
| Form | `CampaignFormModal.tsx` (nhánh comment seeding sẵn có) + `TiktokSeedingFormSections.tsx`; `campaignActionDescriptors.ts`, `campaignRepeat.ts`, `campaignResultGroups.ts`, loại "portable" ở `types.ts`; mẫu nội dung kênh `tiktok_comment` | Câu cho khách anh duyệt từng câu |
| Chi tiết chiến dịch | Lịch sử hành động, Log tìm video, "Lý do đang chờ" | |

### 5.2 Bộ chạy comment (11/12/2026, anh: "bỏ qua phần comment ko lên này đi, bây giờ triển khai trước phần comment thôi")

Phần comment bị ẩn (`comment.status` 2) để xử lý sau cùng. Đã code, chưa commit, chưa apply V758:

- [tiktokSeedingTarget.ts](../src/main/engineAdapters/tiktok/tiktokSeedingTarget.ts): một data (một tài khoản TikTok / một từ khoá). Đọc lưới video (trang tài khoản) hoặc kết quả tìm kiếm; bỏ video đã comment trong chiến dịch (sổ V758), video ghim, quá ngày (theo mã video, rồi theo `createTime` của trang video), ít lượt xem, video quảng cáo, caption không khớp từ khoá / AI; gõ comment, ghi dấu "sắp gửi" + ghi sổ video rồi mới bấm Đăng. Số comment mỗi data = min("Số video cần comment", lượt còn lại trong ngày / khung giờ do claim trả). Mỗi comment một mốc (`quietOk`, dòng tiến trình "💬 Đã comment vào video của @…: "…"" do bộ chạy in, kèm dòng "🔗 <link video>"). Nghỉ giữa hai comment cùng data = nghỉ giữa hai data (`sleepBetweenActions`, tối thiểu 30 giây, `TIKTOK_MIN_SLEEP_SECONDS`, anh chốt 11/12).
- Mã lỗi: trang captcha TT01, chưa đăng nhập TT02, TikTok trả lỗi "quá nhanh" TT03 / "bị hạn chế" TT06 / lỗi khác TT09 (đều chưa gửi), tài khoản trong data không còn / riêng tư TT05, ô bình luận / nút Đăng không dùng được TT07, đã bấm Đăng mà không rõ kết quả TT08 (không comment lại vì video đã vào sổ), trang tài khoản / tìm kiếm lỗi hoặc hai video liền nhau không tải được TT10, không còn video phù hợp TT11, AI lọc caption lỗi cả mô hình chính lẫn dự phòng FB53 (dùng chung với Comment seeding Facebook), lỗi mạng NET01. Một video tắt bình luận / không tải được thì bỏ video đó, xét video kế.
- AI lọc caption dùng chung lời dặn + mô hình của bộ lọc bài Facebook (`fb_prepare_seeding_iterations_ai_filter_v2` thử 3 lần, `fb_ai_content_filter_fallback` thử 2 lần). Nội dung comment qua `prepareFacebookCampaignContent` (xoay vòng theo lease, spin, biến, AI viết lại `fb_comment_at_position_rewrite`, `#{FULL_NAME}` = tên chủ video).
- [desktopTiktokRunner.ts](../src/main/engineAdapters/tiktok/desktopTiktokRunner.ts) + `DesktopEngineRunner.runTiktok` (dùng chung phần chạy lượt với Website, `runSessionUnit`) + bộ lập lịch (`createTiktokEngineHost`, `openTiktokEngineUnit`, `runTiktokEngineTarget`, `checkTiktokCaption`, `logTiktokSearch`); tài khoản TikTok không có bộ cũ nên engine không nhận thì bộ lập lịch bỏ qua. Tab "Log tìm video" (cùng tab Log tìm bài, `extract_post_data` + tổng kết).
- Block sửa sau khi chạy thật: trang trắng (`<html><head></head><body></body></html>`, TikTok thỉnh thoảng trả, mở lại thì bình thường) thì block mở lại một lần (`openReady` ở `block-common.js`); trang tự tải lại lúc gõ comment ("Execution context was destroyed") thì block gõ lại một lần.
- Kiểm: `node scripts/tiktok/runner-smoke.cjs` (63, block giả), chạy thật bằng block thật qua CDP `node scripts/tiktok/live-runner-cdp.cjs [--dry] [--source keyword_videos] …` (sổ / báo kết quả giả, comment thật). Chạy thật 11/12: theo tài khoản @cafe_powerspot 1 comment, tìm video "cà phê sài gòn" 1 comment, "trà sữa hà nội" 2 comment cách nhau ~33 giây; cả 4 comment `status` 2 (ẩn) như đợt 0.
- Mẫu nội dung kênh `tiktok_comment` (11/12, anh: "Làm vậy đi"): `ContentTemplateChannelName` thêm `tiktok_comment`, repository nhận kênh này (0 ảnh) và bỏ qua kênh đang tắt mà DB chưa có loại nội dung (DB chưa có V758 p3 thì lưu mẫu không lỗi); màn Mẫu nội dung chỉ hiện "Comment TikTok" khi tổ chức bật TikTok và DB có loại `tiktok_comment`, xem trước dạng comment dưới video; form TikTok chọn / lưu mẫu theo kênh `tiktok_comment`. Form TikTok không có chế độ nội dung nâng cao (bộ chạy chỉ đọc `commentContent`). Nhãn giới hạn "Comment TikTok" / "Thả tim TikTok", đơn vị "comment" / "tim" (trước hiện mã thô `tiktok_comment`).
- Kiểm form: `node scripts/tiktok/run-form-ui-smoke.cjs` (8 ca, form thật trên Electron ẩn, IPC giả, chặn mạng; `TIKTOK_FORM_SHOTS=<thư mục>` để chụp, `TIKTOK_FORM_EXPLORE=1` in nội dung form): nút TikTok, tạo theo tài khoản (chuẩn hoá `@username`, bỏ trùng, báo dòng sai), theo từ khoá (30 ngày, lượt xem tối thiểu), comment quá dài hỏi một lần, lọc caption từ khoá + AI, chọn mẫu chỉ kênh TikTok, sửa chiến dịch giữ `tiktokSeeding`, hai tài khoản ra hai chiến dịch.
- Chưa làm: chạy trọn đường trong app (cần V758 trên DB), "Lặp lại sau khi chạy xong" (sửa `campaignRepeat.ts` ở WebApp trước), nội dung nâng cao cho TikTok, comment bị ẩn.

### 5.2b Nguồn "Tìm tài khoản, rồi comment video mới nhất của họ" (11/12/2026, anh: "làm nguồn tìm tài khoản đi")

Đã code, commit `e5dba4f6` đẩy GitHub 11/12 (nhánh `claude/tiktok-comment-seeding`), chưa apply V758:

- Block mới `[engine] tiktok_search_accounts` (`scripts/tiktok/blocks/search-accounts.block.js` + `search-users.page.js`): mở `https://www.tiktok.com/search/user?q=<từ khoá>`, đọc thẻ tài khoản trong element mới `tiktok_search_user_results` (`//*[@data-e2e='search-user-results']`, link `/@tên`), chỉ đọc DOM, không tự gọi API của TikTok. Trang tải 10 tài khoản đầu, cuộn thêm 10 mỗi lần, nhưng cuộn trong thẻ `<main>` chứ không cuộn cửa sổ (đo 11/12): hàm chung `scrollToBottom` (block-common) cuộn mọi phần tử cuộn được từ `<main>` trở lên; block tìm video dùng chung: trước đó tìm video chỉ lấy được lượt tải đầu (đo 11/12: trang "trà sữa hà nội" 24 video, cuộn cửa sổ vẫn 24, cuộn `<main>` lên 36; block tìm video nay lấy được 48 video với 3 lần cuộn).
- V758 p2 thêm `aka_agent_tiktok_seen_accounts_v1(run, lease, usernames[])` (tài khoản đã xét trong chiến dịch + tài khoản của khách trong 90 ngày, tối đa 200 tên một lần) và `aka_agent_tiktok_seen_account_mark_v1(run, lease, username)` (xét lại sau 90 ngày thì làm mới mốc); xác thực bằng lease engine như sổ video, chỉ Desktop / service_role gọi.
- Bộ chạy: một data = một từ khoá; tìm tài khoản (lấy dư: số tài khoản × 3 + 10, tối đa 100), bỏ chính tài khoản đang chạy và tài khoản đã xét, lấy `accountsPerKeyword` tài khoản đầu; mỗi tài khoản làm như nguồn "theo tài khoản" (bỏ ghim, quá ngày, không xét lượt xem), tối đa "Số video cần comment trên mỗi tài khoản"; cả từ khoá tối đa số tài khoản × số video và không quá số lượt còn lại trong ngày / khung giờ. Ghi tài khoản vào sổ đã xét sau khi xét xong (kể cả riêng tư, chưa có video, không có video hợp điều kiện); lượt bị dừng giữa tài khoản mà đã thử comment video của tài khoản đó thì vẫn ghi; lỗi trang (TT10, captcha, mạng) thì không ghi để lượt sau xét lại. Không tìm được tài khoản / mọi tài khoản đã xét / không comment được video nào: TT11.
- Form: hiện lựa chọn thứ ba; bấm "Tìm theo từ khoá" chọn sẵn "Tìm tài khoản …" như bản vẽ; ô "Số tài khoản lấy trên mỗi từ khoá" (mặc định 5) + câu "Lấy tài khoản chưa xét ở lượt trước."; nhãn ô số video "… trên mỗi tài khoản" và dòng "Mỗi từ khoá comment tối đa M tài khoản × N video = … video, và không quá số lượt "Comment TikTok" còn lại trong ngày / trong giờ." (câu theo bản vẽ bổ sung); đổi qua lại hai cách tìm giữ danh sách, không hỏi.
- Block gõ comment: chữ không vào ô (ô vẫn trống sau khi gõ; gặp một lần lúc chạy thật 11/12) thì mở lại khung và gõ thêm một lần.
- Kiểm: `runner-smoke.cjs` 87 (thêm 9 ca nguồn tìm tài khoản), `v758-smoke.cjs` 18 (thêm sổ tài khoản đã xét), `run-form-ui-smoke.cjs` 9 ca; block thật `node scripts/tiktok/live-blocks-cdp.cjs accounts <từ khoá>` (30 tài khoản sau 2 lần cuộn); bộ chạy thật `node scripts/tiktok/live-runner-cdp.cjs --source keyword_accounts --accounts 2 --posts 1 --age 30 "quán ăn quận 7"`: tìm 20 tài khoản, tài khoản đầu comment 1 video (`status` 2 như các comment web khác), tài khoản thứ hai không có video trong 30 ngày, cả hai vào sổ đã xét. Lúc thử TikTok trả HTTP 403 trang trắng cho mọi trang video khoảng 10 phút (trang tài khoản vẫn mở được); bộ chạy báo TT10 đúng cách, tự hết sau đó.
- Câu mới trong tab "Log tìm video" anh duyệt 11/12/2026 ("Duyệt như vậy"): lý do "Tài khoản không tồn tại hoặc để riêng tư", "Tài khoản chưa có video"; dòng tổng kết "<từ khoá>: xét N tài khoản, M video, comment K".

### 5.2c Thả tim, lấy data, sau khi chạy, lặp lại, nội dung nâng cao (11/12/2026, anh: "Làm cả lượt")

Đã code trên cùng nhánh, commit `1114a472` đẩy GitHub 11/12 theo yêu cầu ("Commit và đẩy"); WebApp nhánh `claude/tiktok-comment-seeding` từ `dev_1`, commit `0503e49a` đã đẩy; chưa mở PR, chưa apply V758; câu mới cho khách anh duyệt nguyên văn 11/12/2026 qua hộp chọn (4 nhóm: thả tim, mục Lấy data, dòng đẩy data + tab Data tìm được, nội dung nâng cao + Sau khi chạy):

- **Thả tim video khi comment** (ô ở "Cài đặt thêm", khoá `extra_settings.enablePostLike`): sau mỗi comment thành công, nếu video chưa được thả tim (`digged`) và claim còn lượt thao tác `tiktok_like` (thao tác không bắt buộc của claim: hết lượt / bị khoá thì vẫn comment, chỉ không thả tim). Block `[engine] tiktok_like_video` (`like-video.block.js` + `like.page.js` + `like-result.page.js`, element `tiktok_like_icon` = `[data-e2e="like-icon"]` trong khung nhìn) bấm nút rồi đọc trả lời của `/api/commit/item/digg/` (`status_code` 0). Mỗi lần thả tim một dòng Lịch sử hành động "Thả tim TikTok" + tiến trình "👍 Đã thả tim video của @…". Lỗi: TT12 `err_tiktok_like_failed` "Không thả tim được video này" (không bấm được / TikTok từ chối, chưa gửi), TT13 `err_tiktok_like_unknown` "Chưa xác nhận được đã thả tim video này" (bấm rồi không thấy trả lời, tính lượt nếu đã ghi dấu); cả hai không dừng data, không cộng chuỗi, comment chạy tiếp. Captcha sau khi bấm: TT01 như comment.
- **Lấy data đẩy vào Nhóm data** (mục 2.7): bộ chạy ghi chủ video vào `data.tiktok.author` của dòng comment (tên, tên hiển thị, giới thiệu, link giới thiệu, người theo dõi, số video) và đẩy một lần ở cuối mỗi data bằng `ingestDataGroup` kiểu `scan` (`campaignScheduler.pushTiktokOwners`): tài khoản → nhóm "TikTok · Tài khoản" (`tiktok_person`, liên hệ `person` / `tiktok`, uid `@tên`), SĐT / email tách từ giới thiệu → nhóm SĐT / Email, link video → "TikTok · Link video" (`tiktok_video_url`, `campaign_input` / `tiktok`). Tiến trình "✅ Đã đẩy N tài khoản TikTok sang Nhóm data "X"." / "⚠️ Không thể đẩy … sang Nhóm data "X": …". Tab "Data tìm được" (chỉ khi bật lấy data) mỗi tài khoản một dòng, cột theo "Thông tin lấy thêm", nút Xuất Excel 9 cột mẫu Nhóm data rồi các trường ([tiktokFoundData.ts](../src/renderer/src/components/CampaignPanels/tiktokFoundData.ts)).
- **Sau khi chạy: đưa khách vào nhóm** (mục 2.11): chỉ nguồn "Bài mới của danh sách tài khoản" (data đầu vào là tài khoản TikTok); thao tác `tiktok_comment` / `tiktok_like`; nhóm đích phải là "Tài khoản TikTok". WebApp `campaignResultGroups.ts` (chép nguyên văn sang Desktop), hàm DB `private.aka_agent_journey_tiktok_group_row` + nhánh `tiktok_person` trong `aka_agent_journey_engine_group_adds` (V758 p2), `tiktok_comment_seeding` là loại "không phải người" trong `aka_agent_journey_non_person_action` và journey-core.
- **Lặp lại sau khi chạy xong**: `tiktok_comment_seeding` vào danh sách cho đơn vị phút (WebApp `campaignRepeat.ts`, chép sang Desktop; V758 p2 vá `private.aka_agent_campaign_repeat_config`).
- **Nội dung nâng cao**: bật cho TikTok, mỗi mục là một comment, không có ô media (mục chỉ có media là mục rỗng); cảnh báo comment dài xét từng mục. Câu chế độ nội dung đổi riêng cho TikTok.
- Hai loại Nhóm data `tiktok_person` / `tiktok_video_url` tạo bật sẵn trong p3: Desktop đang chạy (11.7) hiện mọi loại đang bật trong ô chọn loại khi tạo / lọc Nhóm data nên mọi khách thấy ngay sau khi apply (Web lọc theo danh sách mã trong code nên không thấy). Anh chốt 11/12/2026 "Giữ như hiện tại" (không tắt sẵn).
- **V758 p1 → p2 → p3 đã apply akachat 21:44:40–21:44:51 VN 11/12/2026** theo yêu cầu ("vậy giờ apply đi"); sổ `20261211144440` / `20261211144444` / `20261211144449`, md5 sổ = file, không apply lại; [biên nhận](../migrations/snapshots/tiktok-comment-seeding-v758/apply-receipt.json). Chưa deploy API/Web, chưa build Desktop.
- V758: p2 vá thêm 4 hàm (md5 production đọc 11/12, `scripts/fixtures/tiktok/live-20261211/`): `aka_agent_ingest_data_group_v186_internal` nhận nền tảng `tiktok` cho `person` / `phone` / `email` / `campaign_input`, `aka_agent_campaign_repeat_config`, `aka_agent_journey_engine_group_adds`, `aka_agent_journey_non_person_action`; p3 thêm `limit_check_action_codes` `tiktok_like`, hai loại Nhóm data `tiktok_person` / `tiktok_video_url` (category_item hệ thống) và chính sách TT12 / TT13.
- Kiểm: `runner-smoke.cjs` 104, `shared-smoke.cjs` 50, `run-form-ui-smoke.cjs` 12 ca, `v758-smoke.cjs` 21, `run-campaign-result-groups-ui-smoke.cjs` 8 (`CRG_UI_CHROMIUM=<Chrome>`), `run-campaign-repeat-ui-smoke.cjs` 8, `campaign-result-groups-desktop-smoke.cjs` 5; WebApp typecheck mọi gói + `campaignRepeat` / `campaignResultGroups` / journey-core 204 bài. `campaign-repeat-scheduler-smoke.cjs` hỏng sẵn trên `dev_3` (bản giả thiếu `handleRecurringRefreshAfterCompletion` của #784). Thả tim thật đã thử trên tài khoản thử (2 video), chưa chạy cả lượt lấy data trên TikTok thật.

### 5.2d Chạy thật trong app dev (12/12/2026, anh: "nếu trước sau gì cũng phải test bằng app sao ko test luôn bằng app luôn", "Chạy luôn")

App dev từ nhánh, tổ chức 1, tài khoản thử 14842; chiến dịch 75025 (theo tài khoản), 75069 (tìm video), 75083 (tìm tài khoản), 75153 (bản nhân bản). Comment và tim đều gửi lên TikTok thật.

**Chạy đúng:** ba nguồn video, thả tim, lấy data vào Nhóm data (tài khoản, SĐT, email, link video), lọc caption bằng AI, AI viết lại, nội dung cơ bản và nâng cao, Thêm data, sửa, sửa nhanh nội dung và giới hạn, nhân bản (cài đặt TikTok và nội dung trùng bản gốc), giới hạn giờ, xuất Excel, mọi tab chi tiết, tắt tiếng tab.

**Ngắt giữa lượt:**

| Tình huống | Kết quả |
|---|---|
| App chết ngay lúc bấm Đăng | SYS02: data đóng, không gửi lại; video nằm trong sổ nên không comment lần hai |
| App chết khi vừa mở video | SYS01: data về "chờ xử lý", mở lại app thì chạy tiếp và xong |
| Bấm Tạm dừng giữa data | Xong comment đang làm (cả thả tim, đẩy data) rồi dừng; data đó đóng "hoàn thành" dù chưa đủ số video |

**Lỗi tìm ra và đã sửa:**

- Bài ảnh (`/photo/<mã>`) ra TT10 và khoá tài khoản 60 phút: trang này không có dữ liệu nhúng. Bộ chạy mở bằng `/video/<mã>` (TikTok vẫn hiện đúng bài ảnh); link trong lịch sử giữ `/photo/`.
- Nhãn "Đã ghim" hiện sau lưới video 0,2–0,5 giây nên có lúc đọc mất. Khi đó video ghim cũ làm cả tài khoản bị bỏ qua "Đăng quá N ngày", hoặc video ghim bị comment. Nay mỗi video xét theo ngày của chính nó, và trong 3 ô đầu, ô cũ hơn một video phía sau quá 10 ngày là video ghim (`withPinnedByOrder`; 10 ngày vì video đăng hẹn giờ có mã tạo sớm hơn lúc đăng). Còn sót: video ghim mất nhãn mà chỉ lệch trong 10 ngày thì không phân biệt được.
- Thẻ tìm kiếm không ghi lượt xem thì xét "Lượt xem tối thiểu" theo số của trang video.
- Sửa nhanh "Cập nhật nội dung + media" ghi vào ô mà bộ chạy TikTok không đọc và có ô chọn ảnh; nay sửa đúng nội dung comment, không có media.
- Mã thô `tiktok_comment` hiện cho khách ở sửa nhanh giới hạn và cột "Giới hạn lượt" (tên ngắn "Comment" / "Thả tim" ở `campaignLimitProgress.ts`, sửa ở WebApp trước rồi chép).

**Giả lập phần app không thử hết** (`node scripts/tiktok/runner-fuzz.cjs --seed N --cases 20000`): bộ chạy thật trên một TikTok giả biết sự thật của từng video, cài đặt ngẫu nhiên, 1–3 lượt mỗi data trên cùng sổ video, có captcha, đăng xuất, mất mạng, mất lượt, dừng giữa chừng, TikTok từ chối / không trả lời. Hạt giống 1–11, 220.000 chiến dịch, ~413.000 comment: không comment trùng, không comment video ngoài điều kiện, không vượt số lượng / lượt còn lại, không bỏ sót ở ca sạch. `--mutants` làm hỏng mã theo 9 kiểu, bắt đủ 9.

Lấy danh sách từ Nhóm data (mục 2.3): mục 5.2e. **Chưa thử:** TT03 / TT06 trên TikTok thật, nhiều tài khoản cùng lúc.

**Thử lại bằng app dev 14/12/2026** (anh: "test thử thật đi"; `dev_3` `e0a6c851` + bản sửa dưới, DB đã có V758 + V778, API Web đã deploy; tổ chức 1, tài khoản thử 14842; comment / tim gửi lên TikTok thật):

| Phần | Chiến dịch | Kết quả |
|---|---|---|
| Nhóm data "TikTok · Tài khoản" làm nguồn | 76423 | Nhập file: link chuẩn hoá `@username`, trùng không phân biệt HOA / thường, dòng sai bị loại; cửa sổ chọn nhóm chỉ hiện nhóm mọi loại + nhóm tài khoản TikTok; 4 data vào chiến dịch; thêm tài khoản vào nhóm khi chiến dịch đang chạy thì được đồng bộ vào và comment; hết data thì "Chờ data mới" |
| Nhóm data "TikTok · Từ khoá" làm nguồn | 76435 | Bỏ từ khoá trùng không phân biệt HOA / thường; mỗi từ khoá tìm 1 video và comment; khung "Sau khi chạy" ẩn đúng |
| "Thêm bằng nhóm" (nhập trực tiếp) | 76436 (đã xoá) | Lưu thì DB thêm 5 tài khoản của nhóm + tài khoản nhập tay |
| Sau khi chạy: đưa khách vào nhóm | 76423 | Tạo nhóm đích ngay trong form; 3 tài khoản comment thành công vào nhóm sau 2–3 phút, kèm tên hiển thị; TT05 / TT07 không vào; form xem lại ghi "đã đưa 3 khách vào nhóm" |
| Lặp lại sau khi chạy xong (5 phút, 2 lượt) | 76429 | Lượt 2 chạy đúng 5 phút sau lượt 1, comment video khác (không trùng lượt 1), dừng "đã chạy đủ 2 lượt" |

- **Lỗi tìm ra và đã sửa** (nhánh `claude/tiktok-live-test-fixes`): bật "Thả tim video khi comment" sau khi đã mở khung "Sau khi chạy" thì không hiện kết quả "Thả tim TikTok", vì `useMemo` các hành động đang bật thiếu `flags.enablePostLike` ([useCampaignResultGroups.ts](../src/renderer/src/components/CampaignResultGroups/useCampaignResultGroups.ts)). Web / iOS cùng thiếu nhưng không tạo chiến dịch TikTok. Ca kiểm mới trong `run-campaign-result-groups-ui-smoke.cjs` (hỏng trên mã cũ).
- **Đã sửa ở V781, đã apply akachat 12:28 VN 14/12/2026 (anh chốt "làm cách 2 đi", rồi "Apply ngay"; sổ `20261214052733`, không apply lại):** một lần TT07 "Không thấy ô bình luận dưới video" ở bài ảnh của `@yummycake.works`: ảnh lỗi cho thấy khung bình luận của TikTok báo "Đã xảy ra lỗi. Vui lòng thử lại sau"; 7 phút sau chính bài đó comment được. TT07 hôm nay đóng data, nên lỗi tạm thời của TikTok làm mất người đó.
  - Script mở khung comment nhận ra khung báo lỗi: element mới `tiktok_comment_panel_error` (`//*[contains(@class,'DivErrorContainer')]`) và chữ "Đã xảy ra lỗi" / "Something went wrong" / "Có lỗi xảy ra".
  - Gặp khung báo lỗi thì block `[engine] tiktok_comment_type` mở lại video bằng link `/video/<mã>` (bài ảnh cũng vậy), chờ 1,5 giây rồi làm lại một lần. Vẫn lỗi thì báo như cũ (TT07). Chưa gõ gì trước lúc mở lại nên không gửi trùng.
  - Không đổi mã lỗi, chính sách, câu cho khách. Kết quả bước có `panelError` / `panelRetry` (`recovered`, `failed`, `no_url`, `other`) để đo.
  - [V781](../migrations/migration_v781_tiktok_comment_panel_retry.sql) chỉ dữ liệu: code khối 2974 (md5 `06af9159…` → `6b5a3b15…`) và một dòng `auto_elements`. Sinh bằng `node scripts/build-v781-sql.cjs` (`--check`). Code block V758 đóng băng ở `scripts/tiktok/blocks/v758/` (bộ sinh V758 đọc ở đó); sửa block sau này ở `scripts/tiktok/blocks/` rồi viết migration mới.
  - Kiểm: `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/tiktok/v781-smoke.cjs` (10: khối thật V758 và V781 trên trang giả làm theo DOM lỗi thật, cùng apply / gỡ / apply lại trên PG17).

### 5.2e Lấy danh sách từ Nhóm data (12/12/2026, anh: "Làm tiếp")

Đã code trên cùng nhánh, commit `b3d4fb1f` đẩy GitHub 13/12/2026 theo yêu cầu ("Commit và đẩy"), PR #997 (akaAgent) + WebApp #409 mở 13/12, đã merge 13/12 theo yêu cầu ("Merge cả hai"; `dev_3` `871b666c`, WebApp `dev_1` `c5a21e24`); **V778 đã apply akachat 21:49:15 VN 13/12/2026** theo yêu cầu ("vậy apply và deploy đi"; [biên nhận](../migrations/snapshots/tiktok-data-group-v778/apply-receipt.json)), Web/API đã deploy 21:55 VN cùng ngày (bản đang chạy `dev_1` + 2 commit của WebApp #409); chưa thử trong app với DB thật, chưa build Desktop.

- [V778](../migrations/migration_v778_tiktok_data_group_source.sql) (+ [bản gỡ](../migrations/rollback_v778_tiktok_data_group_source.sql); sinh bằng `node scripts/build-v778-sql.cjs` từ thân production đọc 12/12, `--check` để so): loại Nhóm data mới `tiktok_search_keyword` "TikTok · Từ khoá", hai dòng khai báo của `tiktok_comment_seeding` (tài khoản, từ khoá), nhánh TikTok trong sáu hàm gắn nhóm / kiểm trước khi đổi nhóm / xem trước / khoá chống trùng / đẩy thành viên vào chiến dịch / chép nhóm vào danh sách. Chiến dịch chỉ nhận đúng thứ nguồn của nó cần (`tiktokSeeding.source`): tài khoản thành `@username`, từ khoá bỏ trùng không phân biệt HOA / thường; nhóm "mọi loại" thì lọc ra đúng loại. Thay thân hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
- Form: ô "Cách thêm data vào chiến dịch" (Thêm trực tiếp / Chọn nhóm data để chạy) và nút "Thêm bằng nhóm" như Facebook; cửa sổ chọn nhóm chỉ hiện nhóm đúng nguồn và nhóm mọi loại; đổi nguồn thì bỏ nhóm sai loại (câu báo có sẵn); mở form từ một nhóm từ khoá thì chọn sẵn "Tìm theo từ khoá". Form "Thêm data" của chiến dịch đã có cũng có "Thêm bằng nhóm".
- "Thêm từ file data" của Nhóm data nhận hai loại TikTok: dán danh sách, Excel / CSV; tài khoản chuẩn hoá `@username`, lý do loại dùng câu anh đã duyệt ở mục 5.3. Nhóm mọi loại chỉ hiện hai lựa chọn này với tổ chức được bật TikTok.
- DB chưa có V778 thì form như trước (chỉ nhập trực tiếp), nên thứ tự apply / phát hành nào cũng chạy được.
- Bộ chạy không đổi: đọc `uid` / `name` của data như khi nhập tay.
- Chưa có: đồng bộ Google Sheet vào nhóm TikTok, form Agent. Xem trước số data của nhóm "mọi loại" tính cả tài khoản lẫn từ khoá (hàm xem trước không biết nguồn), nên có thể lớn hơn số chiến dịch nhận.
- Kiểm: `LC_ALL=C CHAT_REPO=… node scripts/tiktok/v778-smoke.cjs` (17, PG17 với thân hàm production), `node scripts/tiktok/run-form-ui-smoke.cjs` (17 ca, 5 ca mới), `node scripts/tiktok/run-data-group-ui-smoke.cjs` (7), `node scripts/tiktok/shared-smoke.cjs` (57).

### 5.3 Câu cho khách anh duyệt (11/12/2026, anh: "Duyệt câu ngay", chốt qua hộp chọn)

| Mã | Câu (tiến trình / Lịch sử hành động; ghi chú chiến dịch thêm câu hướng dẫn nếu có) |
|---|---|
| TT01 | "TikTok yêu cầu giải captcha để xác minh tài khoản" + "Mở trình duyệt của tài khoản, giải captcha trên TikTok rồi bấm Kiểm tra đăng nhập" (anh hỏi "sao ko nói liên quan tới captcha cho khách hiểu?") |
| TT02 | "Tài khoản TikTok đã bị đăng xuất" + "Mở trình duyệt của tài khoản và đăng nhập lại TikTok" |
| TT03 | "TikTok báo tài khoản bình luận quá nhanh" |
| TT05 | "Tài khoản TikTok không tồn tại hoặc đang để riêng tư" (anh tự viết) |
| TT06 | "TikTok đang hạn chế tài khoản bình luận" |
| TT07 | "Không thấy ô bình luận dưới video" |
| TT08 | "Chưa xác nhận được comment đã lên video này, không comment lại để tránh trùng" (cùng giọng FB56 / V737) |
| TT09 | "TikTok từ chối comment này" |
| TT10 | "TikTok không tải được trang" |
| TT11 | "Không có video mới phù hợp để comment" |

- Tài khoản checkpoint: giữ như Facebook, "Tài khoản đang bị TikTok yêu cầu xác minh (checkpoint)".
- Dòng tiến trình mỗi comment: "💬 Đã comment vào video của @<tài khoản>: "<nội dung rút gọn>"" rồi dòng "🔗 <link video>".
- Lý do trong tab "Log tìm video": giữ danh sách ở mục 5.2, chỉ đổi "TikTok đòi xác minh sau khi bấm Đăng" thành "TikTok bắt giải captcha sau khi bấm Đăng"; dòng tổng kết "<tài khoản / từ khoá>: xét N video, comment M".
- Nguồn "tìm tài khoản" (duyệt sau, 11/12/2026): lý do "Tài khoản không tồn tại hoặc để riêng tư", "Tài khoản chưa có video"; dòng tổng kết "<từ khoá>: xét N tài khoản, M video, comment K".
- Mẫu nội dung: "Nội dung comment TikTok, chỉ gửi chữ trên một dòng.", "Comment TikTok chỉ gửi chữ nên không đính kèm ảnh.", "Video mẫu".
- Hai con số: nghỉ tối thiểu 30 giây giữa hai comment; `tiktok.comment_max_chars` = 2.200 (trần TikTok web, đổi bằng setting không cần migration).
- Lưu form TikTok (anh duyệt 13/12/2026 qua hộp chọn, bỏ phần "chọn media" của câu Facebook vì TikTok không có media): "Vui lòng nhập nội dung comment.", "Nội dung nâng cao số N đang rỗng. Vui lòng nhập nội dung hoặc xoá nội dung này."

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
5. **Comment bị TikTok ẩn** (`status: 2`, đợt 0 mục 3.5): bộ chạy ghi kết quả gì, có tính lượt không, mấy lần liền thì dừng tài khoản.
   **Anh chốt 14/12/2026** (hộp chọn, "Làm phần báo ẩn"): mã mới **TT14** `err_tiktok_comment_hidden`, câu "Comment bị TikTok ẩn"; dòng lịch sử "thất bại", **vẫn tính lượt** (comment đã lên TikTok), data hoàn thành (video ở sổ, không comment lại), cộng chuỗi data lỗi; **3 data liền thì tài khoản nghỉ "Comment TikTok" 6 giờ** (anh đổi từ 24 giờ cùng ngày, cho khớp bot sự kiện) rồi tự chạy tiếp, chiến dịch không tạm dừng (cơ chế V762). Chủ video vẫn đẩy Nhóm data và hiện ở tab "Data tìm được"; vẫn thả tim nếu bật. `status: 7` coi như đã comment. Đã code: bộ chạy (`tiktokSeedingTarget.ts`), [V793](../migrations/migration_v793_tiktok_comment_hidden.sql) (`node scripts/build-v793-sql.cjs`, chỉ dữ liệu, viết là V791 rồi đổi số; **đã apply akachat 17:40:25 VN 14/12/2026**, sổ `20261214104025`, không apply lại). Kiểm: `runner-smoke.cjs` (ca 26), `runner-fuzz.cjs --seed N` (có status 2), `LC_ALL=C CHAT_REPO=… node scripts/tiktok/v793-smoke.cjs` (8, chạy nguyên V793 + thân report_v1 production sau V769).
6. **`tiktok.comment_max_chars`**: đặt đúng trần của TikTok (2.200) hay thấp hơn.
