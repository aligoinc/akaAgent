# Phương án: chiến dịch "TikTok - Tìm kiếm & tương tác"

17/12/2026. Chưa code. Bản thiết kế form và câu chữ anh đã duyệt: https://claude.ai/artifact/FyahCNfLrrmm4pQZegpFM4.
Các quyết định đã chốt ở ghi nhớ `tiktok-search-campaign-decisions`. Nhánh `claude/tiktok-keyword-ai` (từ `dev_v2`).

## 1. Chiến dịch chạy thế nào

Loại chiến dịch mới `tiktok_search`, chạy trên engine v2 Desktop như Comment seeding và Nhắn tin TikTok (lõi giữ lease, nhận từng data,
mọi thao tác trên trang là block `[engine] tiktok_*` trong DB). Mỗi data là **một từ khoá** (nguồn "Tìm theo từ khoá") hoặc **một link**
(nguồn "Link có sẵn").

### 1.1 Một từ khoá

1. **Mở rộng từ khoá** (khi "Tìm thêm theo gợi ý của TikTok" > 0): gõ từ khoá vào ô tìm kiếm, đọc các dòng gợi ý (đo 17/12: 8 dòng
   `[data-e2e="content-sug-item"]`), lấy N dòng đầu khác từ gốc. Block mới `[engine] tiktok_search_suggest`. Lỗi bước này chỉ ghi cảnh báo,
   tìm tiếp bằng từ gốc.
2. Với từ gốc và từng từ mở rộng:
   - **Tìm tài khoản** (khi tích "Tài khoản"): dùng block có sẵn `tiktok_search_accounts` (thẻ đã có số người theo dõi), bỏ tài khoản dưới
     "Người theo dõi tối thiểu", lấy đủ "Số tài khoản lấy trên mỗi từ khoá" (tính chung cho từ gốc và các từ mở rộng của nó).
   - **Tìm video** (khi tích "Video"): dùng block có sẵn `tiktok_search_videos`, lọc ngày đăng / lượt xem như Comment seeding, lấy đủ "Số video
     lấy trên mỗi từ khoá".
   - Không nghỉ riêng giữa các lần mở trang tìm kiếm (anh chốt).
3. **Lọc nội dung**: từ khoá caption như Comment seeding; AI lọc theo câu mô tả ở khung "aka gợi ý từ khoá" (video: đọc caption; tài khoản:
   đọc phần giới thiệu). Không có mô tả thì không lọc AI.
4. **Làm với từng kết quả**, mỗi thao tác cách nhau khoảng nghỉ chung của chiến dịch (tối thiểu 30 giây như TikTok hiện nay):
   - Video: Kiêm comment (bỏ video đã comment trong chiến dịch) → nếu bật Kiêm nhắn tin thì nhắn chủ video ngay sau đó (anh chốt "làm liền
     nhau").
   - Tài khoản: Kiêm nhắn tin chủ tài khoản (bỏ người đã nhắn trong chiến dịch).
   - Đưa vào Nhóm data: tài khoản tìm được + chủ video tìm được vào "Nhóm data tài khoản" (`tiktok_person`), link video vào "Nhóm data link
     video" (`tiktok_video_url`), một lượt nạp ở cuối data như Comment seeding.
5. Ghi tab "Log tìm kiếm" (kết quả nào bị bỏ, vì sao).

### 1.2 Một link

- Link tài khoản: Kiêm nhắn tin chủ tài khoản; Nhóm data tài khoản. Không comment (anh chốt: comment chỉ vào video).
- Link video: Kiêm comment vào video đó, Kiêm nhắn tin chủ video; Nhóm data cả hai loại.
- Không có bước tìm, không áp điều kiện tìm kiếm.

### 1.3 Không làm trùng

Chỉ trong từng chiến dịch, nhớ mãi (anh chốt). Dùng lại hai sổ có sẵn:
- `private.auto_tiktok_commented_videos` (V758): video đã comment, ghi ngay trước cú bấm Đăng.
- `private.auto_tiktok_messaged_users` (V800): người đã nhắn, theo mã số người dùng TikTok.

Thẻ tìm kiếm chỉ có tên tài khoản, chưa có mã số, nên trước khi nhắn phải mở trang tài khoản để đọc mã số (block có sẵn
`tiktok_dm_resolve`, như chiến dịch Nhắn tin hiện nay). Kết quả bị lọc bỏ thì không ghi sổ: lần lặp lại sau sẽ xét lại.

### 1.4 Tên chủ video (không sửa block tìm video)

Đo 17/12: trên trang kết quả, link video có dạng `/@<mã số>/video/…`, nên tên lấy từ thẻ có thể là mã số. Bộ chạy không sửa block
`tiktok_search_videos`: mỗi video được mở bằng `tiktok_open_video` trước khi comment / nhắn / đẩy Nhóm data, và lấy tên thật từ `author.uniqueId`
của trang video (`tiktokSearchTarget.ts`). Comment seeding không đổi.

## 2. Giới hạn lượt, nhận data

- Dùng chung thao tác có sẵn: "Comment TikTok" (`tiktok_comment`), "Thả tim TikTok" (`tiktok_like`), "Nhắn tin TikTok" (`tiktok_message`).
  Giới hạn ngày / khung giờ cộng chung với hai chiến dịch cũ (anh chốt).
- Bước nhận data của engine xét lượt còn lại theo danh sách thao tác chiến dịch gửi lên. Đề xuất:
  - Chỉ bật Kiêm comment: comment bắt buộc (như Comment seeding).
  - Chỉ bật Kiêm nhắn tin: nhắn tin bắt buộc.
  - Bật cả hai: cả hai không bắt buộc, bộ chạy bỏ phần đã hết lượt. Hết cả hai thì không nhận data. Phải xem bước nhận data có xử lý được ca
    "mọi thao tác đều không bắt buộc" không; nếu không thì cần sửa hàm DB.
  - Chỉ có Nhóm data (không comment, không nhắn): không có thao tác nào để tính lượt. Lõi engine từng bỏ lượt khi không có thao tác (lướt
    newsfeed), nên đợt 1 em đề xuất **bắt buộc chọn ít nhất Kiêm comment hoặc Kiêm nhắn tin**; chỉ đẩy Nhóm data thì để đợt sau.

## 3. Khung "aka gợi ý từ khoá"

- Một dòng cấu hình AI mới trong `ai_form_configs` (mã khu vực Desktop `tiktok_search_keywords`), cùng cách gọi với các ô AI điền form đang có
  (`getFormAiConfig` → `callAiUsing`, kênh IPC trong `campaignFormAiHandlers.ts`). Mô hình: theo ô từ khoá Facebook (gpt-6.1-sol). Form AI trên
  Desktop không có mô hình dự phòng: AI lỗi thì hiện câu "AI tạm thời chưa phản hồi…" + "Thử lại".
- Khuôn trả về: 3 nhóm (sát nhất / mở rộng / không dấu), hoặc 1 câu hỏi kèm 2 lựa chọn khi mô tả chưa rõ.
- Câu mô tả lưu trong cấu hình chiến dịch, dùng làm điều kiện cho AI lọc kết quả lúc chạy. AI lọc dùng lại mã AI lọc bài của Comment seeding
  (`fb_prepare_seeding_iterations_ai_filter_v2` + mô hình dự phòng), như Comment seeding TikTok đang làm.

## 4. Thay đổi DB (một migration, apply ngoài giờ làm việc)

- `auto_campaign_actions`: dòng `tiktok_search`, `limit_check_action_codes` = comment, like, message.
- `auto_campaign_action_data_types`: các loại data nhận vào (từ khoá, link TikTok) và hai loại Nhóm data TikTok.
- Vá các hàm viết cứng danh sách loại chiến dịch TikTok (V800 phải vá 10 hàm: gắn / đổi / xem trước / chép Nhóm data, kết thúc lượt engine,
  lặp lại chiến dịch, Quy trình tự động…). Đọc lại thân production lúc viết, sinh bằng script như `build-v800-sql.cjs`, có md5 trước / sau.
- Block mới `[engine] tiktok_search_suggest` (chỉ đọc gợi ý của ô tìm kiếm, không bấm Enter); không sửa block tìm video (mục 1.4).
- Dòng `ai_form_configs` cho khung aka.
- Hàm sổ đã nhắn đọc theo mã số; không cần bảng mới.

## 5. Thay đổi Desktop

- `src/shared/tiktokSearch.ts`: cấu hình chiến dịch (nguồn, tìm gì, số lượng, điều kiện, mô tả aka, kiêm comment / nhắn tin / Nhóm data),
  hàm chuẩn hoá dùng chung cho form và bộ chạy.
- Bộ chạy `src/main/engineAdapters/tiktok/tiktokSearchTarget.ts`. Tách phần comment một video và phần nhắn một người khỏi
  `tiktokSeedingTarget.ts` / `tiktokMessageTarget.ts` thành hàm dùng chung, để hai chiến dịch cũ chạy y như cũ (bài kiểm cũ phải đạt nguyên).
- `campaignScheduler.ts` (mở lượt, nối sổ, đẩy Nhóm data), `desktopTiktokRunner.ts` (danh sách thao tác nhận data).
- Form trong `CampaignFormModal` theo bản vẽ đã duyệt; tự ẩn ô không hợp (anh chốt).
- Các chỗ phải thêm loại mới để không trống / sai: `campaignActionDescriptors.ts` (tab Hành động, cột Giới hạn lượt, báo cáo),
  `campaignPendingReasonService.ts`, `campaignResultGroups.ts`, `campaignDataSplit.ts`, `campaignRepeat.ts`, `types.ts`.
- Chỉ Desktop như hai loại TikTok hiện có; Web / iOS không có form này.

## 6. Kiểm thử

- Bộ chạy với block giả (như `scripts/tiktok/runner-smoke.cjs`): mở rộng từ khoá, lọc, comment rồi nhắn chủ video, trùng, hết lượt một bên,
  captcha, dừng giữa chừng. Chạy lại bài kiểm của Comment seeding và Nhắn tin TikTok sau khi tách hàm.
- Migration trên PG17 cục bộ (apply / gỡ, md5 các hàm vá).
- Form: bài kiểm giao diện như `scripts/tiktok/run-form-ui-smoke.cjs`.
- Thử thật trên TikTok bằng tài khoản thử, mỗi lần gửi comment / tin nhắn thật đều hỏi anh trước. Nhắn người lạ mới thử được 1 tin tới tài khoản
  từng nhắn với nhau, nên phải thử thêm với người lạ thật.

## 7. Anh chốt (17/12/2026)

1. Bật theo `tiktok.campaigns` như hai loại TikTok cũ (đang bật mọi tổ chức: phát hành Desktop là mọi khách thấy).
2. Bật cả Kiêm comment và Kiêm nhắn tin mà một bên hết lượt: vẫn chạy bên còn lượt.
3. Không bắt chọn việc nào (đổi 17/12/2026: "làm như fb đi, không bắt chọn việc nào"; trước đó chốt chọn 1 trong 3). Chỉ tìm thì kết quả
   xem ở tab "Data tìm được" + Xuất Excel, như Tìm kiếm data Facebook.
4. Làm một lượt, không chia đợt; migration apply ngoài giờ.
5. Câu cho khách lúc chạy: em viết sau khi xong bộ chạy, anh duyệt từng câu.

## 8. Tình trạng (17/12/2026)

Code trên nhánh `claude/tiktok-keyword-ai` (từ `dev_v2`), chưa commit. Migration V805 (p1 / p2 + bản gỡ, `node scripts/build-v805-sql.cjs`) chưa
apply: thêm loại `tiktok_search`, loại data nhận, block gợi ý, dòng `ai_form_configs` (`campaign.tiktok.search_keywords`), dòng chính sách riêng
của `tiktok_search` (lỗi theo người nhận / theo video không đóng cả data, chạy tiếp), và cho `aka_agent_engine_report_v1` nhận kết quả không có
thao tác của nền tảng `tiktok` (chiến dịch chỉ đẩy Nhóm data).

Desktop: `src/shared/tiktokSearch.ts`, `src/shared/tiktokSearchKeywordsAi.ts`, bộ chạy `tiktokSearchTarget.ts`, IPC
`campaign-tiktok-keywords-ai:*` (`campaignTiktokKeywordsAiService.ts`), form `TiktokSearchFormSections.tsx` + `CampaignFormModal`, "Thêm data",
"Sửa nhanh nội dung". Khi sửa chiến dịch đã lưu hoặc chạy bằng Nhóm data, mô tả khách hàng sửa ở mục "Điều kiện tìm kiếm".

Kết quả tìm được: mỗi data có kết quả thì bộ chạy ghi một dòng lịch sử "Tìm kiếm TikTok" (không tính lượt) với mọi tài khoản / video tìm được
ở `data.tiktok.found` (tối đa 300, chữ dài cắt 500 ký tự; kèm từ khoá tìm ra). Tab "Data tìm được" luôn có với chiến dịch này, đọc các dòng
đó, bỏ trùng giữa các lượt (video theo link, tài khoản theo tên); Xuất Excel = 9 cột mẫu nhập Nhóm data + mọi thông tin
(`tiktokFoundModel.ts`, `tiktokFoundData.ts`). Chỉ tìm (không comment / nhắn tin / Nhóm data) thì vẫn mở trang tài khoản để lấy tên, giới
thiệu, người theo dõi.

Sau lần rà 17/12 (anh: "Sửa 1, 2, 4"): tab "Log tìm kiếm" (dùng chung tab Log tìm bài / Log tìm video, cột Link và Caption / giới thiệu,
ghi cả tài khoản lẫn video); "Thông tin" hiện đủ cài đặt của chiến dịch, cùng chữ với form; bộ chạy nghỉ ngẫu nhiên 3–8 giây giữa hai lần mở
trang (tìm kiếm, gợi ý, trang tài khoản, trang video; `TIKTOK_SEARCH_PAGE_GAP_MS`). Chưa có trần mở trang mỗi ngày khi chỉ tìm (để sau).

Chiến dịch mới để trống Kiêm comment, Kiêm nhắn tin và Nhóm data, tức mặc định chỉ tìm như tìm data Facebook (anh chốt 17/12/2026 tối "đổi đi, để trống cả ba"; trước đó form bật sẵn comment + nhắn tin).

Kiểm (đều đạt 17/12): `node scripts/tiktok-search/shared-smoke.cjs` (10), `node scripts/tiktok-search/runner-smoke.cjs` (17),
`LC_ALL=C CHAT_REPO=… node scripts/tiktok-search/v805-smoke.cjs` (14; 5 ca cuối dựng DB engine riêng, chạy report_v1 trước / sau V805:
dòng "Tìm kiếm TikTok" không gắn thao tác ghi sau dòng comment trong cùng data, không tính lượt, báo lại không trùng, chỉ tìm, không tìm được
gì thì TT11 không ghi dòng), `node scripts/tiktok-search/run-form-ui-smoke.cjs` (10 ca),
`node scripts/tiktok-search/run-found-tab-ui-smoke.cjs` (5), `node scripts/tiktok-search/run-saved-campaign-ui-smoke.cjs` (6: "Thêm data"
nguồn link / từ khoá / thêm bằng nhóm, "Sửa nội dung và ảnh" khi chỉ comment / chỉ nhắn tin / chỉ tìm), bài cũ của
Comment seeding / Nhắn tin TikTok (bộ chạy, form, Nhóm data), hai typecheck, `npm run build`. Chưa: apply V805, chạy thật trên TikTok, câu cho
khách lúc chạy (chờ anh duyệt).
