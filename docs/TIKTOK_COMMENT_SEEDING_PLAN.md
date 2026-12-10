# TikTok - Comment seeding: phương án (bản nháp, chờ anh duyệt)

Viết 10/12/2026 theo yêu cầu "Thêm chiến dịch: Tiktok - Comment seeding. Thêm loại tài khoản tiktok tương ứng … Nghiên cứu và lên phương án chi tiết. Chưa code", rồi "hiểu flow sau đó tập trung đưa ra UI Form chiến dịch", "Lên phương án chưa code". **Chưa code, chưa đổi gì trên DB.** Số liệu DB đọc chỉ đọc ngày 10/12/2026.

Trọng tâm là **form chiến dịch** (mục 2). Luồng chạy ở mục 1; nghiên cứu TikTok web, phần kỹ thuật, rủi ro ở mục 3–6; câu chờ anh chốt ở mục 7.

## 0. Yêu cầu, em hiểu như sau

- Loại tài khoản mới **TikTok**, loại chiến dịch mới **TikTok - Comment seeding**.
- Comment theo:
  - **Bài mới trong danh sách tài khoản**: khách đưa danh sách tài khoản TikTok, app lấy video mới nhất của từng tài khoản để comment.
  - **Tìm theo danh sách từ khoá**, hai cách: lấy danh sách **tài khoản** theo từ khoá rồi comment video mới nhất của từng tài khoản; hoặc lấy danh sách **video** theo từ khoá để comment.
- Điều kiện: **caption có ý nghĩa gì** (AI đọc caption, như "Ý nghĩa bài viết là (dùng AI)" của Facebook).
- **Nội dung comment do AI** viết.
- Ô chọn **"Lấy data đẩy vào Nhóm data"**: tài khoản, danh sách video đã comment, email / SĐT / tên / link … → Nhóm data.

## 1. Luồng chạy

### 1.1 Một loại chiến dịch, ba nguồn video

Mã `tiktok_comment_seeding`, tên "TikTok - Comment seeding", nền tảng `tiktok`. Một loại với ba nguồn (không tách ba loại) vì phần sau khi đã có video (lọc caption, viết comment, comment, lấy data) giống hệt nhau.

| Nguồn ("Comment theo") | Mỗi data | Cách lấy video |
|---|---|---|
| **A. Bài mới của danh sách tài khoản** | Một tài khoản TikTok (`@username` hoặc link) | Mở trang tài khoản, lấy tối đa N video mới nhất chưa comment, đăng trong X ngày |
| **B1. Từ khoá → tài khoản → bài mới nhất** | Một từ khoá | Tìm tài khoản theo từ khoá, lấy tối đa M tài khoản chưa xét, mỗi tài khoản làm như A |
| **B2. Từ khoá → video** | Một từ khoá | Tìm video theo từ khoá, lấy tối đa N video chưa comment |

Đề xuất thêm **C. Danh sách link video** (comment thẳng, như "Comment seeding vào danh sách bài post" của Facebook): rẻ vì dùng lại phần comment, và là đích tự nhiên của Nhóm data "TikTok · Link video" (mục 2.7). Anh chọn có làm không (mục 7).

Mỗi data đầu vào là một dòng `auto_campaign_input_data` (như Comment seeding Facebook: mỗi data một group / page / profile). Một data cho ra nhiều comment, **mỗi comment một dòng Lịch sử hành động**.

### 1.2 Một lượt data

1. Mở nguồn trong cửa sổ chạy ngầm của tài khoản TikTok (trang tài khoản, hoặc trang tìm kiếm tài khoản / video).
2. Đọc danh sách video **bằng chính trang** (đọc phản hồi mạng trang tự tải, hoặc lưới video trên trang), không tự gọi API của TikTok (mục 3.2).
3. Lọc: đã comment rồi → bỏ (không tốn lượt); quá X ngày / video ghim / ít lượt xem → bỏ; từ khoá caption → bỏ nếu không khớp; AI ý nghĩa caption → bỏ nếu không khớp. Mỗi video đã xét ghi một dòng "Log tìm video" kèm lý do.
4. Với mỗi video được chọn (tối đa N, không quá số lượt hạn mức còn lại):
   1. Mở trang video. Tắt comment / chỉ bạn bè / đã xoá → bỏ, không tốn lượt.
   2. Thả tim nếu bật.
   3. Lấy nội dung comment (mẫu / AI). AI lỗi hoặc từ chối → bỏ video này.
   4. Ghi dấu "sắp gửi" ngay trước cú bấm Đăng (như Đăng tin BĐS), gõ, bấm Đăng.
   5. Xác nhận comment đã lên. Không xác nhận được thì "không rõ đã gửi", **không gửi lại**.
   6. Ghi dòng Lịch sử hành động "Comment", ghi sổ "video đã comment", nghỉ.
5. Lấy data (nếu bật): chủ các video đã comment → tách email / SĐT trong phần giới thiệu → dòng "Tìm data" + đẩy Nhóm data.
6. Hằng ngày + "Lặp lại sau khi chạy xong" (có sẵn) để mỗi ngày comment video mới của cùng danh sách tài khoản.

### 1.3 Không comment trùng

Comment seeding Facebook hiện **không** chống comment lại bài đã comment ở lượt trước ("Chỉ comment vào bài mới nhất…" chỉ được lưu, bộ chạy không đọc, [types.ts:610](../src/shared/types.ts:610)). TikTok phải có từ đầu vì nguồn A chạy lặp hằng ngày trên cùng danh sách:

- Sổ "video đã comment" theo tài khoản TikTok của mình (bảng mới trong DB, như sổ tin đã quét của Website).
- **Một tài khoản TikTok không bao giờ comment lại video đã comment.**
- Trong **một chiến dịch** nhiều tài khoản: mặc định mỗi video chỉ một tài khoản comment (nhiều tài khoản cùng tổ chức comment cùng video dễ bị coi là spam phối hợp); có ô cho phép (mục 2.4).

## 2. Form chiến dịch (trọng tâm)

Theo khung form hiện có: cột bước bên trái, mỗi bước một khung ([CampaignFormModal.tsx:1676](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx:1676) `ALL_STEPS`). Ở bước chọn loại, thêm nút nền tảng **"TikTok"** (nút tự có khi có loại chiến dịch nền tảng `tiktok`, `renderActionPlatformSwitcher` lọc theo `flatform_type`).

Các bước, theo thứ tự:

| # | Bước | Hiện khi |
|---|---|---|
| 1 | Cài đặt chung | Luôn |
| 2 | Comment theo | Luôn |
| 3 | Danh sách tài khoản / từ khoá / link video | Luôn (tên đổi theo nguồn) |
| 4 | Chọn video | Luôn (ô đổi theo nguồn) |
| 5 | Điều kiện caption | Luôn |
| 6 | Nội dung comment | Luôn |
| 7 | Lấy data đẩy vào Nhóm data | Luôn (nội dung mở khi tích) |
| 8 | Lịch chạy | Luôn |
| 9 | Giới hạn hành động | Luôn |
| 10 | Cài đặt thêm | Luôn |

Mọi cài đặt riêng của TikTok lưu trong một khoá `extraSettings.tiktokSeeding` (tên khoá ghi ở từng ô); phần dùng chung giữ khoá sẵn có (`commentContent`, `rewriteCommentContentEachRun`, `actionLimits`, `findDataTargetDataGroups`, lịch).

### 2.1 Bước 1: Cài đặt chung

| Ô | Kiểu | Mặc định | Ghi chú |
|---|---|---|---|
| Hành động | Đã chọn "TikTok - Comment seeding" | | |
| Tài khoản | Chọn nhiều tài khoản TikTok | | Tài khoản "chưa đăng nhập" hiện mờ kèm chữ "Chưa đăng nhập TikTok" và nút "Mở trình duyệt"; vẫn cho chọn và lưu (như Facebook), lúc chạy chiến dịch chờ |
| Chia đều data cho các tài khoản | Ô chọn (khi chọn ≥ 2 tài khoản) | **Bật** | Cơ chế sẵn có (`campaignDataSplit.ts`). Đề xuất bật sẵn cho TikTok vì tắt thì mọi tài khoản đi cùng một danh sách, đụng luật "mỗi video một tài khoản" (mục 7) |
| Tên chiến dịch | Chữ | | |

### 2.2 Bước 2: Comment theo

```
Comment theo
 ( ) Bài mới của danh sách tài khoản
     Mỗi dòng một tài khoản TikTok. App comment các video mới nhất của từng tài khoản.
 ( ) Tìm theo từ khoá
       (•) Tìm tài khoản, rồi comment video mới nhất của họ
       ( ) Tìm video, rồi comment vào video đó
     Mỗi dòng một từ khoá.
 ( ) Danh sách link video                      ← nếu anh chọn làm nguồn C
     Mỗi dòng một link video TikTok.
```

- Khoá: `tiktokSeeding.source` = `accounts` | `keyword_accounts` | `keyword_videos` | `video_links`. Mặc định `accounts`.
- Đổi nguồn khi đã nhập danh sách: hỏi "Danh sách đang nhập là <tài khoản>, đổi sang <từ khoá> sẽ xoá danh sách. Đổi?" (data đầu vào khác loại).

### 2.3 Bước 3: Danh sách (tên bước đổi theo nguồn)

Dùng lại "Cách thêm data vào chiến dịch" sẵn có: **Nhập trực tiếp** / **Tải file** / **Chọn Nhóm data**.

| Nguồn | Tên bước | Chữ mờ trong ô nhập | Chuẩn hoá khi nhập | Loại Nhóm data chọn được |
|---|---|---|---|---|
| A | Danh sách tài khoản TikTok | `@shopabc` / `https://www.tiktok.com/@shopxyz` | Về `@username` chữ thường, bỏ trùng | TikTok · Tài khoản (mới) |
| B1, B2 | Danh sách từ khoá | `quán ăn quận 7` / `review mỹ phẩm` | Bỏ khoảng trắng thừa, bỏ trùng | TikTok · Từ khoá (mới) |
| C | Danh sách link video | `https://www.tiktok.com/@abc/video/7…` | Về mã video, bỏ trùng; nhận cả link rút gọn `vt.tiktok.com` (mở ra lúc chạy) | TikTok · Link video (mới) |

- Dưới ô hiện "12 tài khoản hợp lệ · 1 dòng bị bỏ (dòng 3: không phải tài khoản TikTok)", như kiểm file data hiện có.
- Tải file: mẫu Excel một cột (Tài khoản / Từ khoá / Link video).

### 2.4 Bước 4: Chọn video

| Ô | Kiểu | Mặc định | Hiện khi | Khoá |
|---|---|---|---|---|
| Số video comment trên mỗi tài khoản | Số 1–10 | 3 | A, B1 | `videosPerTarget` |
| Số video comment trên mỗi từ khoá | Số 1–20 | 5 | B2 | `videosPerTarget` |
| Số tài khoản lấy trên mỗi từ khoá | Số 1–20 | 5 | B1 | `accountsPerKeyword` |
| Chỉ video đăng trong … ngày | Số, 0 = không giới hạn | 7 (A, B1), 30 (B2) | A, B1, B2 | `maxVideoAgeDays` |
| Bỏ qua video ghim | Ô chọn | Bật | A, B1 | `skipPinned` |
| Lượt xem tối thiểu | Số | 0 | B2 | `minViews` |
| Cho nhiều tài khoản cùng comment một video | Ô chọn | Tắt | Chọn ≥ 2 tài khoản | `allowSharedVideo` |

Dòng dặn cố định: "Video đã comment bằng tài khoản nào thì tài khoản đó không comment lại."

Trần các số để ở DB (`tiktok.campaigns`), như `facebook.max_comments`.

### 2.5 Bước 5: Điều kiện caption

Giống khung "Điều kiện nội dung bài viết" của Comment seeding Facebook ([CampaignFormModal.tsx:13532](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx:13532)), đổi chữ sang caption:

```
Điều kiện caption video
 [ ] Caption phải chứa 1 trong các từ khoá (cách nhau dấu phẩy)
     [ review, ăn thử, quận 7                                   ]
 [ ] Ý nghĩa caption là (dùng AI)
     [ Ví dụ: Video review quán ăn ở TP.HCM. Loại bỏ: video      ]
     [ quảng cáo của chính quán, video tuyển dụng.               ]
     Viết như đang dặn nhân viên. Muốn bỏ loại video nào thì ghi "Loại bỏ: …".
     AI đọc caption và hashtag, không xem video.
```

- Khoá: `captionKeywordsEnabled`, `captionKeywords`, `captionMeaningEnabled`, `captionMeaning`.
- Tích AI mà để trống: chặn lưu, báo đỏ dưới ô (như `isCampaignAiFilterEmpty`).
- Bật cả hai: từ khoá lọc trước, AI đọc sau (như Facebook).
- Nguồn A (khách đã chọn tài khoản cụ thể): dòng gợi ý "Có thể để trống: mọi video mới của tài khoản đều được comment."

### 2.6 Bước 6: Nội dung comment

```
Cách tạo comment
 ( ) Dùng mẫu nội dung
 ( ) Dùng mẫu, AI viết lại mỗi lượt
 (•) AI viết theo caption từng video

 Hướng dẫn cho AI *
 [ Mình là shop mỹ phẩm X. Khen video tự nhiên, nhắc nhẹ shop  ]
 [ có ưu đãi 20% tháng này, không để link, không để SĐT.       ]
 Comment dự phòng khi AI lỗi (tuỳ chọn)
 [ Video hay quá ạ {❤️|🔥}                                       ]
 Tối đa 150 ký tự mỗi comment.
```

| Cách | Ô hiện | Khoá |
|---|---|---|
| Dùng mẫu nội dung | Ô "Nội dung comment" (biến thể `|`, spin, chèn biến, nút "Mẫu nội dung") như Comment seeding Facebook | `commentMode = template`, `commentContent` |
| Dùng mẫu, AI viết lại mỗi lượt | Ô mẫu + dòng "AI viết lại câu mẫu cho mỗi video, giữ ý chính" | `commentMode = template_ai_rewrite`, `commentContent`, `rewriteCommentContentEachRun = true` |
| AI viết theo caption từng video | "Hướng dẫn cho AI" (bắt buộc, tối đa 1.000 ký tự) + "Comment dự phòng khi AI lỗi" (tuỳ chọn) | `commentMode = ai_caption`, `aiGuide`, `aiFallbackComment` |

- Mặc định: **AI viết theo caption** (đúng ý "Nội dung comment - AI"); anh chốt mặc định ở mục 7.
- Biến chèn được: `#{FULL_NAME}` = tên hiển thị chủ video. Không có biến SĐT / ngày sinh (TikTok không có).
- Bộ đếm ký tự dưới ô mẫu; mẫu chắc chắn vượt 150 ký tự thì hỏi lúc lưu (như kiểm cú pháp nội dung hiện có).
- Đợt đầu **chỉ chữ** (không ảnh / sticker trong comment).
- Không có nút "Xem thử AI" ở đợt đầu (mỗi lần bấm là một lượt AI); có thể thêm sau.

### 2.7 Bước 7: Lấy data đẩy vào Nhóm data

```
 [x] Lấy data đẩy vào Nhóm data
     Lấy từ: (•) Chủ các video đã comment
             ( ) Mọi tài khoản đã xét (cả tài khoản không có video phù hợp)

     [x] Đẩy tài khoản TikTok sang Nhóm data   [ TikTok KH quận 7  v ] [Tạo nhóm mới]
     [x] Đẩy SĐT sang Nhóm data                 [ SĐT TikTok        v ] [Tạo nhóm mới]
     [ ] Đẩy Email sang Nhóm data               [ Chọn nhóm         v ] [Tạo nhóm mới]
     [ ] Đẩy link video đã comment sang Nhóm data [ Chọn nhóm       v ] [Tạo nhóm mới]
     SĐT, email chỉ có khi chủ tài khoản tự ghi vào phần giới thiệu.

     Thông tin lấy thêm
     [x] Tên hiển thị  [x] @username  [x] Link tài khoản  [x] Giới thiệu
     [ ] Link trong giới thiệu  [x] Người theo dõi  [ ] Số video
     [x] Link video đã comment  [ ] Caption  [ ] Nội dung đã comment
     Đưa vào cột: Info1 [@username v]  Info2 [Link tài khoản v]  Info3 [Người theo dõi v]
                  Info4 [Link video v]  Info5 [— v]
```

- Khoá: `tiktokSeeding.collect` = `{ enabled, scope: 'commented' | 'all_seen', fields: [...], infoMap: {info1..info5} }`; Nhóm data đích ở `findDataTargetDataGroups` với 4 loại đích mới `tiktok_account`, `tiktok_video`, `phone`, `email` (`email` chưa có trong `FindDataGroupDestinationKind`, [types.ts:558](../src/shared/types.ts:558)).
- Mỗi dòng đích dùng lại khung `FIND_DATA_GROUP_DESTINATION_CONFIG` ([CampaignFormModal.tsx:835](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx:835)): chỉ hiện Nhóm data đúng loại, nút "Tạo nhóm mới" khoá loại theo dòng (`QuickCreateDataGroupDialog`).
- "Thông tin lấy thêm" + "Đưa vào cột" dùng lại khung "Thông tin lấy thêm" của Tìm data Website (`WebScanFormSections.tsx`). Trường đã chọn mà không vào Info thì vẫn có ở tab "Data tìm được" và file Excel.
- Kiểm khi lưu: tích "Lấy data" mà không chọn Nhóm data nào → chặn ("Chọn ít nhất một Nhóm data để đẩy data"). Không tích → không lấy gì, tab "Data tìm được" không hiện.
- Dòng dặn nhỏ: "Dữ liệu cá nhân lấy từ TikTok: chỉ dùng để chăm sóc khách có liên quan." (câu anh duyệt khi code; lý do ở mục 3.4).
- Người đã comment dưới video: không lấy ở đợt đầu (mục 7).

### 2.8 Bước 8: Lịch chạy

Dùng nguyên bước "Lịch chạy" có sẵn (Một lần / Hằng ngày / Hằng tuần / Hằng tháng, giờ dừng, "Lặp lại sau khi chạy xong"). Dòng gợi ý khi nguồn A: "Muốn mỗi ngày comment video mới của các tài khoản này: chọn Hằng ngày."

### 2.9 Bước 9: Giới hạn hành động

Dùng khung giới hạn theo từng thao tác có sẵn (`actionLimits.byActionCode`):

| Thao tác | Trong ngày | Trong giờ | Nghỉ giữa 2 lần | Ghi chú |
|---|---|---|---|---|
| Comment TikTok (`tiktok_comment`) | 20 (trần 100) | 8 / 60 phút | 90 giây (thấp nhất 60) | Luôn hiện |
| Thả tim TikTok (`tiktok_like`) | 30 (trần 150) | | trong lúc mở video | Chỉ khi bật thả tim |

- Số là đề xuất thận trọng: TikTok không công bố mức an toàn (mục 3.3). Mặc định và trần để ở DB (`tiktok.campaigns.limits`), sửa không phát hành app.
- Dòng dặn: "TikTok không công bố mức an toàn. Tài khoản mới tạo nên để dưới 10 comment mỗi ngày."
- Nhập quá trần / nghỉ dưới mức thấp nhất: kẹp lại và báo, như Website.

### 2.10 Bước 10: Cài đặt thêm

| Ô | Mặc định | Khoá |
|---|---|---|
| Thả tim video trước khi comment | Tắt | `likeBeforeComment` |

### 2.11 Kiểm khi bấm Lưu

| Trường hợp | Xử lý |
|---|---|
| Chưa chọn tài khoản TikTok | Chặn |
| Danh sách trống (không chọn Nhóm data) | Chặn |
| Tích từ khoá caption / AI ý nghĩa mà trống | Chặn, báo đỏ dưới ô |
| Cách "AI viết theo caption" mà "Hướng dẫn cho AI" trống | Chặn |
| Cách "Dùng mẫu" mà nội dung trống | Chặn |
| Mẫu comment chắc chắn vượt 150 ký tự | Hỏi "Sửa giúp / Vẫn lưu" |
| Tích "Lấy data" mà chưa chọn Nhóm data | Chặn |
| Tài khoản đã chọn đang "chưa đăng nhập" | Cho lưu, nhắc "Mở trình duyệt đăng nhập TikTok trước khi chạy" |

### 2.12 Form tài khoản TikTok

Ở trang Tài khoản, nút Thêm tài khoản có thêm nền tảng **TikTok** (chỉ khi tổ chức được bật, mục 4.5):

- Ô: Tên gợi nhớ, Proxy (tuỳ chọn), Nhóm tài khoản. Không có ô mật khẩu.
- Dòng dặn: "Sau khi lưu, mở Trình duyệt của tài khoản để đăng nhập TikTok (quét mã QR bằng app TikTok). Tài khoản phải xác thực SĐT Việt Nam mới comment được."
- Trạng thái trên danh sách: "Đã đăng nhập" / "Chưa đăng nhập" (đọc cookie phiên, không mở trang TikTok theo nhịp).
- Menu chuột phải: "Mở trình duyệt", "Kiểm tra đăng nhập".

### 2.13 Chi tiết chiến dịch (sau khi lưu)

| Tab | Nội dung |
|---|---|
| Lịch sử hành động | Mỗi comment một dòng "💬 Comment" — "Đã comment vào video của @abc: <nội dung>", kèm link video; thả tim một dòng "Thả tim" |
| Tiến trình | "🔎 "quán ăn quận 7": 23 video, 4 video phù hợp", "ℹ️ Không có video mới của @abc trong 7 ngày", "📥 Đã đẩy 3 tài khoản, 1 SĐT sang Nhóm data" |
| Log tìm video (mới, như "Log tìm bài" của Facebook) | Mỗi video đã xét một dòng: link, chủ video, caption, ngày đăng, kết quả (Đã comment / Đã comment trước đó / Quá 7 ngày / Không chứa từ khoá / AI: không khớp + lý do / Tắt comment) |
| Data tìm được (khi bật lấy data) | Cột theo "Thông tin lấy thêm", SĐT / email hiện đầy đủ, nút Xuất Excel |
| Hành động, Báo cáo | Như các loại khác (cần thêm loại mới vào `campaignActionDescriptors.ts`) |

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

- **p1** (DDL ngắn): CHECK `auto_outcome_signal_rules.platform` thêm `tiktok`; bảng sổ `private.auto_tiktok_commented_videos` (tài khoản + mã video, chiến dịch, thời điểm) và `private.auto_tiktok_seen_accounts` (B1); 3 dòng `category_item` loại 5: `tiktok_person` "TikTok · Tài khoản", `tiktok_video_url` "TikTok · Link video", `tiktok_search_keyword` "TikTok · Từ khoá".
- **p2** (thân hàm, sinh từ thân production bằng script, kiểm md5 trước / sau, bản gỡ, chạy thử trong giao dịch huỷ, apply ngoài giờ làm việc): nhánh `tiktok` trong `aka_agent_engine_claim_target_v1` (chỉ Desktop, tổ chức bật, trả lượt còn lại), `report_v1` (dòng "Tìm data" không mã thao tác), `action_limit` (mặc định / trần từ setting), `finish_campaign_v2`, `close_run_v1`, snapshot tài khoản Desktop, `aka_agent_campaign_drafts`, nạp Nhóm data (`aka_agent_ingest_data_group_v186_internal` hiện chỉ nhận `facebook` / `zalo` / `email` / `sms` và `web`; nền tảng khác bị bỏ im lặng); RPC Desktop đọc / ghi sổ video đã comment.
- **p3** (dữ liệu): setting `tiktok.campaigns` = `{"organizationIds":[1], "limits":{…}}`; mã thao tác `tiktok_comment`, `tiktok_like` (`delivery`); loại chiến dịch `is_active = false` (Desktop bản cũ coi nền tảng lạ là Facebook, [campaignActionRepository.ts:85](../src/main/data/repositories/campaignActionRepository.ts:85)); `auto_campaign_action_data_types`; block + element + workflow + bước gửi mức 3; mã lỗi TT01–TT10 + chính sách; `ai_using` / `ai_prompt` cho lọc caption (Haiku 5.5, dự phòng gpt-6-luna, như V640) và viết comment (**gpt-6-luna, không dùng Claude**: Haiku 5.5 từng từ chối viết nội dung quảng cáo và trả câu từ chối).

### 4.2 Mã lỗi đề xuất

| Mã | Khi nào | Xử lý |
|---|---|---|
| TT01 | Trang xác minh / captcha | Tạm dừng chiến dịch, data về hàng đợi, ghi chú kèm nút "Mở trình duyệt" |
| TT02 | Chưa đăng nhập / phiên hết | Hạ tài khoản "chưa đăng nhập", chiến dịch chờ |
| TT03 | Bình luận quá nhanh / bị chặn comment tạm thời | Khoá thao tác `tiktok_comment` theo giờ, data về hàng đợi |
| TT04 | Video tắt comment / chỉ bạn bè | Bỏ video, không tính lượt |
| TT05 | Video / tài khoản không còn, riêng tư | Data hoàn thành "không tồn tại", không tính lượt |
| TT06 | Tài khoản của mình bị hạn chế comment | Tạm dừng chiến dịch |
| TT07 | Không thấy ô comment / nút Đăng | Thất bại, 4 data liền thì tạm dừng (như FB41) |
| TT08 | Đã bấm Đăng mà không xác nhận được | "Không rõ đã gửi", không gửi lại |
| TT09 | AI lỗi / từ chối cả hai mô hình | Bỏ video; nhiều lần liền thì tạm dừng (như FB53) |
| TT10 | Trang trả "200 rỗng" / "Something went wrong" | Data về hàng đợi, khoá 60 phút, 3 lần liền thì tạm dừng kèm "Mở trình duyệt" |

Câu cho khách anh duyệt từng câu khi code.

### 4.3 Desktop

- Theo danh sách điểm sửa của Website: cờ đăng nhập `AuthUser.tiktokEnabled` ([authRepository.ts:191](../src/main/data/repositories/authRepository.ts:191)), quyền nền tảng ([entitlementRepository.ts:744](../src/main/data/repositories/entitlementRepository.ts:744) + bản renderer), AccountPanel ([AccountPanel.tsx:194](../src/renderer/src/components/CampaignPanels/AccountPanel.tsx:194)), nhãn, UA (tab Trình duyệt và cửa sổ chạy ngầm **không đặt UA giả Chrome 120** cho TikTok, như Website, [BrowserPage.tsx:493](../src/renderer/src/pages/BrowserPage.tsx:493); thử ở đợt 0), AutoCheck đọc cookie TikTok ([accountPoller.ts:59](../src/main/domain/accounts/accountPoller.ts:59) đang bỏ qua mọi tài khoản khác Facebook).
- Engine adapter mới `src/main/engineAdapters/tiktok/` (host như `desktopWebRunner.ts`, phần ghi dấu "sắp gửi" như `listingPostTarget.ts`), host mới trong `DesktopEngineRunner`, bộ lập lịch như `runWebEngineTarget`; lõi `packages/campaign-engine/src/tiktok/registry.ts`. `PageController` thêm cách đọc phản hồi mạng theo mẫu link (hiện chỉ dùng `debugger` cho `uploadFile`).
- Form: phần riêng `TiktokSeedingFormSections.tsx` (như `WebScanFormSections.tsx`), nhánh trong `CampaignFormModal.tsx`; `campaignActionDescriptors.ts`; "Lý do đang chờ"; tab Log tìm video, Data tìm được. Form Agent (AI) và "aka Cài đặt": không làm đợt đầu.
- `src/shared/tiktok.ts`: chuẩn hoá @username / link video, tách SĐT / email từ giới thiệu, hằng số.

### 4.4 Web / iOS / App Server / Fly

Không làm đợt đầu. Kiểm Web / iOS không vỡ khi gặp tài khoản / chiến dịch nền tảng `tiktok`.

### 4.5 Bật theo tổ chức

`tiktok.campaigns.organizationIds` đọc chung câu đọc cài đặt lúc đăng nhập (không thêm request): hiện loại tài khoản TikTok, hiện loại chiến dịch, claim từ chối tổ chức không bật. Lúc đầu chỉ tổ chức 1.

## 5. Các đợt

| Đợt | Nội dung |
|---|---|
| 0 | Thử thật bằng tài khoản TikTok thử của anh trong Electron của app: đăng nhập (UA thật / UA giả), cookie, đọc trang tài khoản / tìm kiếm / video khi đã đăng nhập, đăng 3–5 comment cách 90 giây, cách xác nhận comment đã lên, captcha xuất hiện lúc nào, tỷ lệ tài khoản có SĐT / email trong giới thiệu. Không có đợt 0 thì luồng ở mục 1.2 chỉ là giả định |
| 1 | Tài khoản TikTok, form đủ 10 bước, nguồn A + B2, mẫu + AI viết lại, lọc từ khoá + AI caption, sổ video đã comment, Lịch sử hành động, Log tìm video; tổ chức 1 |
| 2 | Nguồn B1 (và C nếu làm), AI viết theo caption, thả tim, lấy data + Nhóm data loại mới + tab Data tìm được |
| 3 | Mở cho khách (setting / gói), câu cho khách hoàn chỉnh |

## 6. Rủi ro

- **Tài khoản TikTok của khách bị hạn chế / khoá**, comment bị ẩn mà khách không biết: rủi ro sản phẩm lớn nhất, không loại được, chỉ giảm bằng giới hạn thấp, nghỉ dài, comment khác nhau, dừng ngay khi có dấu hiệu.
- TikTok đổi giao diện / cách chặn thường xuyên: code trên trang để ở DB, có mã lỗi riêng cho "không thấy phần tử" và "bị chặn".
- Vi phạm điều khoản TikTok và rủi ro dữ liệu cá nhân (mục 3.4): nên có câu báo trước cho khách khi bật tính năng.
- Mức giới hạn đề xuất là phỏng đoán; cần số đo từ tài khoản thật sau đợt 1.

## 7. Câu chờ anh chốt

1. **Bật cho khách bằng gì**: setting theo tổ chức như Website (đề xuất, lúc đầu tổ chức 1) hay tạo gói "akaAgent TikTok" trong CRM?
2. **Nguồn C "Danh sách link video"**: làm thêm không (đề xuất có, ở đợt 2)?
3. **"Lấy tài khoản"** là chủ video (đề xuất) hay cả **người comment dưới video** (mỗi người mở thêm một trang, chậm và dễ bị chặn)?
4. **Mặc định cách tạo comment**: "AI viết theo caption" (đề xuất) hay "Dùng mẫu, AI viết lại"?
5. **Nhiều tài khoản cùng comment một video** trong một chiến dịch: mặc định tắt (đề xuất)? Và "Chia đều data cho các tài khoản" bật sẵn?
6. **Giới hạn mặc định**: Comment 20 / ngày (trần 100), 8 / giờ, nghỉ 90 giây (thấp nhất 60); Thả tim 30 / ngày.
7. **Gặp captcha**: tạm dừng chiến dịch, khách tự xác minh trong tab Trình duyệt rồi bấm Tiếp tục (đề xuất), không tự giải.
8. **Đợt 0**: anh cho một tài khoản TikTok thử (đã xác thực SĐT Việt Nam) và cho đăng vài comment thật lên video công khai hoặc video của chính tài khoản thử.
