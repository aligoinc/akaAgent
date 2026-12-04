# Lướt newsfeed Facebook làm đứng app: nguyên nhân và phương án (bản 2)

Ngày 03/12/2026. Khách Quý (tổ chức 444, nhân viên 465, Windows) báo 20:29 ngày 02/12: "chạy lướt newfead nhiều quá nó đứng app luôn".
Tài liệu này là phương án, chưa sửa gì. Mọi số liệu đọc chỉ đọc từ production.

Bản 2 (03/12, sau khi anh hỏi "có giống hành vi người không" và "vì sao giảm lag"): đợt 1 đổi sang mô hình "phiên lướt"
với mọi con số ngẫu nhiên, bỏ việc dừng video bằng lệnh, thêm mục cuộn dần, ghi rõ từng mục giảm lag bằng cách nào.

## 1. Khách báo bao nhiêu

Lọc 11.681 câu hỏi / 2.230 hội thoại hỗ trợ (`message_gom`, 19/11 tới sáng 03/12): 1 khách báo đúng việc này (Quý).
Trong 14 ngày có 15 tổ chức chạy lướt newsfeed bằng engine (89 tài khoản, 603 lượt).

## 2. Nguyên nhân

### 2.1 Đã chứng minh bằng dữ liệu chạy

Đọc `auto_run_steps` của 6 lượt lướt newsfeed ngày 02/12 của khách (chiến dịch 62108 / 62109, mỗi lượt đặt 110 phút, like tối đa 50).

1. **Block chọn bài đếm theo số thứ tự cộng dồn, còn Facebook chỉ giữ khoảng 14–26 bài trên trang.**
   Khi lướt xuống, Facebook gỡ bài cũ khỏi trang. Block `[engine] fb_newsfeed_select_next_post` (2887) nhớ "đã tới bài thứ N" và
   lấy bài thứ N+1 trong danh sách bài đang có. Tới khoảng bài thứ 25–40, N lớn hơn số bài đang có nên block báo không còn bài
   (kết quả bước: `total` 14–26, `postIndex` 35, `hasPost: false`).

2. **Hết bài nhưng vòng lặp không dừng.**
   Block chọn bài đặt cờ dừng, nhưng block cuối vòng `fb_newsfeed_advance_cursor` (2898) tính lại cờ theo "còn thời gian và còn lượt
   like" nên bật lại. Từ đó tới hết thời gian đặt, mỗi vòng chỉ làm một việc: cuộn xuống cuối trang, chờ 5 giây, báo không còn bài.
   Lượt 8011140: 28 / 50 like, cả 28 nằm trong 40 phút đầu; 70 phút sau không like thêm bài nào.

3. **Cuộn liên tục làm trang nặng dần, tiến trình của cửa sổ ẩn bận gần như suốt.**
   Bước chọn bài chỉ cuộn rồi chờ tối đa 5 giây. Thời gian thật của bước này theo từng 20 phút của lượt 8011140:

   | Phút của lượt | Trung bình | Lâu nhất | Like |
   |---|---|---|---|
   | 0–20 | 0,02 giây | 0,07 giây | 15 |
   | 20–40 | 4,2 giây | 20,8 giây | 15 |
   | 40–60 | 16,9 giây | 30,3 giây | 0 |
   | 60–80 | 24,9 giây | 52,7 giây | 0 |
   | 80–100 | 39,8 giây | 88,8 giây | 0 |
   | 100–110 | 50,4 giây | 89,7 giây | 0 |

   Lượt khác cùng ngày có bước chọn bài 154 giây. Khách chạy 2 cửa sổ như vậy cùng lúc, kèm đăng trang cá nhân, đăng nhóm, nhắn tin.
   Trang đã chậm từ phút 20–40, lúc vẫn còn like được, nên chỉ bỏ vòng rỗng là chưa đủ.

4. **Mọi khách đều chạm điểm "hết bài", chỉ lượt dài mới thành vấn đề.**
   40 lượt gần nhất của 5 tổ chức khác: hết bài ở bài thứ 22–41 (phút 17–59). Họ đặt 10–60 phút nên chỉ quay rỗng 0–28 vòng,
   bước chọn bài lâu nhất 6–14 giây. Khách Quý đặt 110 phút nên quay rỗng khoảng 70 phút mỗi lượt.

5. **Tác dụng phụ:** mỗi vòng rỗng vẫn ghi khoảng 10 bước vào `auto_run_steps` (mỗi bước 2 request). Một lượt 110 phút ghi khoảng 1.700 bước.

### 2.2 Đọc code, chưa đo

- Cửa sổ ẩn dùng một trang suốt lượt, không tải lại. Xong lượt cửa sổ vẫn giữ nguyên trang đó tới khi bộ lập lịch dừng
  (`BackgroundPageManager.getOrCreate`, [backgroundPageManager.ts](../src/main/v2/runtime/backgroundPageManager.ts)).
- Cửa sổ ẩn 1920×1080, vẽ kiểu offscreen, tắt giảm tốc khi ẩn, không tắt tiếng, video trên feed tự phát.
- Tab Trình duyệt tải sẵn trang chủ Facebook cho mọi tài khoản và giữ suốt. Mỗi tài khoản có 1 tab + 1 cửa sổ ẩn (+ 1 trang Messenger nếu bật).
- Nút Thích tìm theo chữ "Thích". Khi số thứ tự lệch, một bài có thể được xử lý hai lần; chưa xác minh bấm lần hai có thành bỏ thích không.

### 2.3 Chưa biết

- RAM và CPU máy khách (hỗ trợ đã hỏi, khách chưa trả lời). App chưa ghi số này về DB.
- App đứng vì hết RAM hay vì CPU. Vì vậy chưa chứng minh được "trang nặng dần" là nguyên nhân duy nhất làm đứng cả app.
- Facebook dùng dấu hiệu nào để nhận ra máy. Phần "giống người" ở mục 3 là suy luận theo cách người dùng thật lướt, không có số đo.

## 3. App đang lướt thế nào (để so với người)

Đọc code 19 block của workflow 325:

| Việc | App làm hôm nay | Đợt 1 có đổi không |
|---|---|---|
| Đọc bài | Chờ ngẫu nhiên theo số chữ: 1–3 giây + 20–40 giây cho mỗi 100 chữ | Không |
| Bấm Thích | Bấm bằng lệnh trong trang, nghỉ ngẫu nhiên khoảng 3,4–6,6 giây | Chỉ thêm kiểm "đã thích chưa" |
| Viết comment | Dán nội dung, chờ ngẫu nhiên 90–180 giây cho mỗi 100 chữ | Không |
| Sang bài kế | Nhảy thẳng tới bài (`scrollIntoView`), không cuộn dần | Có (mục 1.5) |
| Tải thêm bài | Nhảy xuống bài cuối, chờ đúng 5 giây | Có (mục 1.3) |
| Lướt bao lâu | Một mạch tới hết thời gian đặt, không tải lại trang, không nghỉ | Có (mục 1.1) |
| Hết bài | Cuộn xuống cuối trang liên tục tới hết giờ, không đọc, không bấm | Có (mục 1.3) |

Cú bấm của app (ở mọi loại chiến dịch Facebook) là sự kiện do lệnh tạo ra, không phải sự kiện chuột thật. Đổi việc này phải sửa
Desktop và ảnh hưởng mọi chiến dịch, nên nằm ngoài phương án này.

## 4. Phương án

### Việc làm ngay (không sửa gì)

Báo khách Quý đặt thời gian lướt 30 phút thay vì 110 phút. Số like không giảm vì sau phút 40 lượt không like thêm được bài nào.
Muốn lướt nhiều hơn thì dùng "Lặp lại sau khi chạy xong" hoặc nhiều khung giờ.

### Đợt 1: sửa block trong DB (chỉ dữ liệu, không phát hành app)

Có hiệu lực ở lượt kế tiếp trên mọi máy Desktop từ 9.9.0. Sửa bản "[engine]" của workflow 325.

Ý chính: một lượt lướt chia thành nhiều **phiên lướt** ngắn, như người mở Facebook lướt một lúc rồi bấm Trang chủ lướt tiếp.
Mọi con số đều lấy ngẫu nhiên trong khoảng, không có nhịp cố định.

| # | Sửa | Block | Giảm lag bằng cách nào | So với người |
|---|---|---|---|---|
| 1.1 | **Phiên lướt.** Mỗi phiên dài ngẫu nhiên 12–30 bài hoặc 8–20 phút, cái nào tới trước. Hết phiên: nghỉ ngẫu nhiên 20–90 giây, tải lại trang chủ, bắt đầu phiên mới. Lượt vẫn kết thúc khi hết thời gian đặt hoặc đủ lượt like / comment. | 2886, 2898 | Mỗi lần tải lại, trang về trạng thái như lúc mới mở (20 phút đầu bước chọn bài chỉ 0,02 giây). Trang không kịp nặng. | Gần hơn: người không lướt một mạch 110 phút trên một trang. |
| 1.2 | **Chọn bài theo dấu gắn trên bài**, không theo số thứ tự. Nhớ khoá bài (link người đăng + đoạn đầu nội dung) trong cả lượt để không xử lý lại bài cũ sau khi tải lại trang. | 2887 | Hết lỗi "hết bài" giả ở bài thứ 22–41. | Gần hơn: không đọc và like lại cùng một bài. |
| 1.3 | **Hết bài mới:** cuộn thêm 1–3 lần, mỗi lần chờ ngẫu nhiên 3–8 giây. Vẫn không có thì kết thúc phiên sớm (nghỉ rồi tải lại như 1.1). Hai phiên liền không có bài mới thì kết thúc lượt. Block cuối vòng không bật lại cờ dừng nữa. | 2887, 2898 | Bỏ hẳn 70 phút quay rỗng, là phần lớn thời gian trang bận. Số bước ghi lên DB giảm mạnh. | Gần hơn: bỏ việc cuộn xuống cuối trang hàng trăm lần mà không đọc gì. |
| 1.4 | **Không bấm Thích bài đã thích** (kiểm trạng thái nút trước khi bấm; cần xem DOM thật). | 2891, element 1691 | Không liên quan lag. | Gần hơn. |
| 1.5 | **Cuộn dần tới bài kế** bằng nhiều đoạn ngắn, khoảng cách và nhịp ngẫu nhiên, thay cho nhảy thẳng. | 2887 | Không giảm lag. Có thể tốn thêm chút CPU, phải đo khi thử thật. | Gần hơn, nhưng vẫn không có sự kiện lăn chuột thật. |
| 1.6 | **Xong lượt thì tải lại trang chủ** để cửa sổ ẩn không giữ trang nặng. | 2899 | Cửa sổ ẩn nhẹ lại ngay sau lượt, thay vì giữ trang nặng tới khi tắt app. | Không đổi. |

Bỏ so với bản 1: dừng mọi video bằng lệnh (người thật không làm vậy, trang Facebook thấy được). Tắt tiếng cửa sổ ẩn chuyển sang đợt 2,
Facebook không thấy việc đó.

Ước tính cho lượt 110 phút / 50 like của khách, nếu giữ được nhịp like của 40 phút đầu (28 like): đủ 50 like sau khoảng 70–75 phút
rồi kết thúc lượt. Đây là ước tính, không phải cam kết: số like còn tuỳ bài nào khớp điều kiện like của chiến dịch.

Lưu ý kỹ thuật khi viết block:
- Tải lại trang giữa hai bài, không bao giờ giữa lúc đang like / comment.
- Sau lệnh mở trang phải nghỉ rồi mới làm việc kế (pitfall Electron 33: hai lệnh mở trang liền nhau có thể sập app).
- Kết quả bước ghi thêm số đo: số phiên, số lần tải lại, số bài bỏ qua vì đã xử lý, lý do kết thúc lượt.

Kiểm trước khi apply:
- Trang giả mô phỏng feed tự gỡ bài cũ và trả lại bài cũ sau khi tải lại, chạy code block thật trên Chromium
  (như các bộ `scripts/engine-v2-facebook/v6xx-smoke.cjs`), có đối chứng bản đang chạy.
- Thử thật 60–110 phút trên tài khoản thử, xem cả mục 1.4 và 1.5 trên Facebook thật.

Đo sau apply (bằng `auto_run_steps`, so với số ở mục 2.1):
- Thời gian bước chọn bài suốt lượt: mục tiêu dưới 10 giây ở mọi phút, hôm nay tới 154 giây.
- Số vòng không có bài mỗi lượt: mục tiêu tối đa 3 mỗi phiên, hôm nay hàng trăm.
- Số like đạt so với số đặt: hôm nay 28 / 50.
- Hỏi lại khách Quý sau 2–3 ngày.

### Đợt 2: Desktop (cần phát hành)

Đợt 1 chỉ xử lý phần lag do trang nặng dần. Mỗi tài khoản vẫn có một tab và một cửa sổ ẩn, nên máy yếu chạy nhiều tài khoản vẫn có thể lag.

Vào bản Desktop kế tiếp:

| # | Sửa |
|---|---|
| 2a | Ghi RAM / CPU từng tiến trình (`app.getAppMetrics`) và RAM máy vào `runtime_state` của presence, đi chung nhịp 30 giây đang có, không thêm request. Từ DB biết máy nào quá tải, cửa sổ nào nặng. Đây là việc trả lời mục 2.3. |
| 2b | Cửa sổ ẩn: tắt tiếng. |
| 2c | Xong lượt mà tài khoản không còn chiến dịch tới giờ thì huỷ cửa sổ ẩn. Lượt sau tạo lại, mất vài giây. |

Chỉ làm sau khi có số đo của 2a:

| # | Sửa |
|---|---|
| 2d | Chốt chặn: cửa sổ ẩn vượt ngưỡng RAM, hoặc máy sắp hết RAM, thì tải lại cửa sổ ở ranh giới an toàn (giữa hai data / hai bài). Không cắt giữa lúc đang gửi. |
| 2e | Mặc định giới hạn số tài khoản Facebook chạy cùng lúc theo RAM máy. Cài đặt `facebookMax` đã có, hiện mặc định không giới hạn. |
| 2f | Giảm tốc độ vẽ và kích thước cửa sổ ẩn. Phải đo trên máy thật vì Facebook tải bài theo khung nhìn. |

### Đợt 3: tab Trình duyệt (chỉ làm nếu số đo 2a cho thấy đáng)

Tab không dùng tới để ở trang nhẹ hoặc cho ngủ. Phụ thuộc AutoCheck (đọc cookie từ tab) và điều kiện "tài khoản đang mở tab".

## 5. Thứ tự làm

1. Báo khách đặt 30 phút (ngay).
2. Đợt 1: viết block + bộ kiểm trang giả, thử thật, anh duyệt, apply migration chỉ dữ liệu, đo 2–3 ngày.
3. Đợt 2a–2c vào bản Desktop kế tiếp.
4. Có số đo 2a rồi mới quyết 2d–2f và đợt 3.

## 6. Câu chờ anh chốt

1. Các khoảng của phiên lướt (12–30 bài hoặc 8–20 phút, nghỉ 20–90 giây giữa hai phiên): anh duyệt hay đổi số?
2. Bộ cũ (workflow 238, tài khoản "chạy ngẫu nhiên" và Desktop dưới 9.9.0) có cùng lỗi. Em đề xuất sửa luôn trong cùng migration.
3. Mục 1.5 cuộn dần: làm cùng đợt 1 (em đề xuất, áp sau khi thử thật không tốn thêm CPU đáng kể), hay để sau?
4. Hai phiên liền không có bài mới thì kết thúc lượt sớm (em đề xuất), hay vẫn chờ tới hết thời gian đặt?

## 7. Tình trạng đợt 1 (03/12/2026)

Anh duyệt đợt 1 và cả 4 câu ở mục 6 theo đề xuất ("Hãy thực thi theo phương án của bạn ở như đợt 1, chưa làm đợt 2"). Đã code, **chưa apply production**.

- Migration [V716](../migrations/migration_v716_engine_facebook_newsfeed_sessions.sql) + [bản gỡ](../migrations/rollback_v716_engine_facebook_newsfeed_sessions.sql),
  sinh bằng `node scripts/build-v716-sql.cjs` từ code ở `scripts/engine-v2-facebook/newsfeed-v716/*.block.js` và bản production đọc 03/12
  (`scripts/fixtures/engine-v2-facebook/v716-live-20261203.json`). Chỉ dữ liệu, không DDL. Đổi 5 block, cả bản engine (2886, 2887, 2891, 2898, 2899)
  lẫn bộ cũ (2700, 2701, 2705, 2712, 2713; hai bộ giống hệt nhau từng byte), sổ chép block và md5 đã duyệt của dòng danh mục bước block thích (id 21).
  Preflight kiểm md5 từng block; không apply lại được; bản gỡ dừng khi có ai sửa block sau V716.
- Mục 1.1–1.6 đều có trong bản này. Số trong mục 1.1 / 1.3 nằm ở `vars.newsfeedState.session` do block khởi tạo đặt.
- Kết quả bước ghi thêm: `sessionIndex`, `sessionPosts`, `sessionEnd` (`no_new_post` / `post_limit` / `session_time`), `restMs`, `reloaded`,
  `emptySessions`, `postsTotal`, `skippedSeen`, `reloads`, `endReason` (`time_up` / `limit_reached` / `no_more_posts` / `reload_failed`) ở bước
  cuối vòng và bước kết thúc lượt; bước thích có `alreadyLiked`.
- Mục 1.4 chưa xem được DOM Facebook thật: block coi là "đã thích" khi nút có `aria-pressed="true"`, nhãn bắt đầu bằng "Gỡ" / "Remove", hoặc trong bài có nút
  "Gỡ Thích" / "Gỡ cảm xúc" / "Remove like" / "Remove reaction". Nhận nhầm chỉ làm bỏ một lượt thích, không bấm sai.

Kiểm (03/12, `node scripts/engine-v2-facebook/v716-smoke.cjs`, 23 / 23 đạt):
- SQL trên Postgres 16 tạm: apply chỉ đổi đúng các dòng trên, không apply lại được, bản gỡ trả về đúng từng byte, gỡ dừng khi block bị sửa tay.
- Chromium: code block thật (bản đang chạy và V716) chạy qua vòng lặp như workflow 325 trên trang feed giả (gỡ bài cũ khi lướt, tải thêm khi gần cuối,
  tải lại thì đầu feed lặp lại bài cũ, một số bài đã thích sẵn), đồng hồ ảo.
  - Bản đang chạy: hết bài giả ở bài thứ 11 của trang giả, rồi 990 / 1.000 vòng không có bài tới hết 86 phút, 10 like.
  - V716, feed dài: 50 / 50 like trong 15 phút ảo, 3–4 phiên, 0 vòng không có bài, mỗi bài thích đúng một lần, không đụng bài đã thích sẵn.
  - V716, feed hết bài: kết thúc lượt sau 2 phiên không có bài mới (3 vòng không có bài, 5 phút ảo) thay vì chờ hết 110 phút.
  - V716, lượt 10 phút: kết thúc vì hết giờ ở 10,1–10,4 phút ảo.
- Electron 33.4.11 thật, cửa sổ ẩn cấu hình như `BackgroundPageManager` (offscreen, không hiện), cùng vòng lặp: kết quả như Chromium; bản đang chạy còn
  bấm vào 2 bài đã thích sẵn (thành bỏ thích). Script ở scratchpad phiên, không vào repo.

Kiểm thử lặp (03/12, anh: "Kiểm thử và cải tiến … ít nhất 3 vòng không còn vấn đề"; `scripts/engine-v2-facebook/v716-fuzz.cjs`):
- Chạy đúng bộ chạy workflow của app (WorkflowEngineV2 + BlockExecutor + PageController thật) trong cửa sổ ẩn Electron 33 cấu hình như
  `BackgroundPageManager`, với workflow 325 và code mọi block đọc từ production 03/12 (`scripts/fixtures/engine-v2-facebook/v716-workflow325-20261203.json`;
  workflow 238 cùng cấu trúc). Đồng hồ tăng tốc 60 lần (`v716-fuzz-clock.mjs`).
- Trang www.facebook.com giả sinh ngẫu nhiên theo hạt giống (`v716-fuzz-feed.cjs`): bài là `role=article` hoặc lớp `x1lliihq` (cả khung bọc cùng lớp,
  khung bình luận cùng lớp), cuộn cửa sổ hoặc cuộn trong khung riêng, tải thêm khi cuộn hoặc tự tải khi thấy cuối feed, feed không hết / hết sau N bài /
  hết ngay / nhỏ giọt, gỡ hoặc làm rỗng bài cũ, bài lặp lại sau khi tải lại, bài trùng trong một lần tải, bài đăng lại, bài chưa có tên / đang tải /
  không chữ / "Xem thêm", bài chia sẻ lồng trong bài, bình luận lồng có nút Thích, 4 kiểu nút Thích (cả kiểu chỉ đổi màu, cố ý không nhận ra được),
  bình luận tại chỗ / hộp thoại, trang bị chặn, mở trang hỏng, báo giới hạn tần suất. Nội dung / tên / link bài lấy từ bước đọc bài thật (2 mẫu:
  947 và 204 bài, chỉ đọc, để ngoài repo), cấu hình từ 400 chiến dịch newsfeed thật; 25% kịch bản có cấu hình sai cố ý (số phút "abc", âm, 0, 200.000,
  số like là chữ / âm).
- Điều kiện kiểm mỗi kịch bản: không bỏ thích, không thích hai lần, không bấm Thích của bình luận, chỉ bấm / bình luận đúng bài đang xử lý, dòng lịch sử
  ghi đúng người đăng và nội dung bài đã bấm, không quá số like / comment đặt, không quay rỗng, feed không hết mà báo hết bài là lỗi, không thấy nút
  Thích dù bài nào cũng có là lỗi, lượt kết thúc có lý do và không quá giờ đặt quá một vòng, phiên ≤ 30 bài, nghỉ 20–90 giây, sau khi mở trang luôn
  nghỉ rồi mới thao tác, không bước nào lỗi, không lỗi JS trên trang.
- Lỗi tìm ra và đã sửa trong V716 (md5 mới ở migration): (1) trang cuộn trong khung riêng thì block chọn bài không cuộn để tải thêm nên báo hết bài giả;
  (2) bài cuối đã nằm trong khung nhìn thì không cuộn chút nào nên trang không tải thêm: nay cuộn lên xuống nhẹ trên đúng khung đang cuộn; (3) bài vừa
  tải còn khung chờ thì chờ thêm 1,5–3 giây trước khi báo hết bài; (4) số phút không phải số làm lượt không bao giờ hết giờ (cả bản đang chạy): nay về
  20 phút, số like / comment không phải số về 0; (5) bài không có tên người đăng của chính nó mà có bài chia sẻ lồng bên trong thì dòng lịch sử ghi tên
  người của bài được chia sẻ: nay chỉ chọn bài khi tên đầu tiên trong bài là của chính bài; (6) khung bình luận / bài chia sẻ khớp XPath bài được chọn
  như bài riêng, khung bọc nhiều bài được chọn như một bài: nay bỏ phần tử lồng trong bài khác và bỏ khung chỉ chứa bài; (7) block thích chỉ dùng nút
  Thích của chính bài (không bấm Thích của bình luận lồng bên trong) và bản sửa đầu tìm khung lồng bằng XPath tuyệt đối nên không like được bài nào
  khi có khung bọc cùng lớp (bộ thử bắt được); (8) tải lại trang chủ hỏng thì chờ 5–10 giây thử lại một lần rồi mới kết thúc lượt.
- Một lỗi của chính bộ thử: trang giả có chữ "giới hạn tần suất" trong script làm câu kiểm của block gửi bình luận (2896, không thuộc V716) khớp nhầm.
  Trên production 66 / 66 lần gửi bình luận newsfeed gần đây thành công, nên trang Facebook thật không khớp nhầm.
- 7 vòng (≥ 15 kịch bản mỗi vòng, hạt giống mới mỗi vòng, vòng 7 dùng mẫu bài thật thứ hai), vòng 5–7 sạch liền (54 kịch bản, 0 vi phạm).
  Còn lại một giới hạn đã biết: kiểu nút Thích chỉ đổi màu (không đổi nhãn / `aria-pressed`) thì không nhận ra đã thích (mục 1.4).
- Đối chứng cùng bộ thử trên code đang chạy (9 kịch bản, vòng 7): 6 / 9 hỏng, 46 vi phạm: bỏ thích bài đã thích sẵn, thích hai lần, bấm Thích của bình
  luận, 234 / 242 vòng không có bài, dòng "đã like" cho bài thật ra bị bỏ thích.
- Chạy: `xvfb-run -a node scripts/engine-v2-facebook/v716-fuzz.cjs --seed N --n 18 --posts <mẫu bài ngoài repo> --configs <mẫu cấu hình ngoài repo>`
  (`--code live` để chạy code đang chạy; cần `node node_modules/electron/install.js`). Bài kiểm cũ `v716-smoke.cjs` vẫn 23 / 23.

Chưa làm (tình trạng mới nhất ở mục 9):
- Thử thật trên Facebook với tài khoản thử (cuộn dần, nhận "đã thích", tải lại trang chủ giữa phiên) trước khi apply.
- Apply V716 (sau khi thử thật). Kiểm lại sổ migration ngay trước khi apply.
- Đo sau apply theo mục 4 (bước chọn bài < 10 giây, ≤ 3 vòng không có bài mỗi phiên, số like so với số đặt), hỏi lại khách Quý sau 2–3 ngày.

Đổi số 04/12: bản này viết là V711; sổ production đã có `migration_v711_engine_facebook_group_post_page_check` (apply 03/12) nên đổi thành V716
(đổi số trong bộ sinh rồi sinh lại; code block không ghi số migration nên md5 block không đổi vì đổi số).

## 8. Còn gì làm app giật ngoài phần V716 sửa (03/12/2026, anh hỏi "còn điều gì khiến app bị giật lag nữa không")

Đọc chỉ đọc production + đo trên Electron 33 của repo. Chưa sửa gì.

### 8.1 Dữ kiện mới của khách Quý (nhân viên 465, một máy Windows, 6 tài khoản Facebook)

- Khách chạy lướt newsfeed từ tháng 8 với 10–20 phút mỗi lượt, không có vấn đề. Từ 23/11 khách tạo loạt chiến dịch 110–160 phút trên 3–5 tài khoản:
  23/11 có 10 lượt / 846 phút (lượt dài nhất 162 phút), 24/11 791 phút, 25/11 761 phút; trước đó 22/11 chỉ 1 lượt 35 phút.
- Bước mở trang cá nhân của các chiến dịch đăng bài khác trên cùng máy (`nav_profile`, cùng tài khoản, cùng loại chiến dịch) chậm lên đúng từ ngày đó:

  | Ngày | 50% lượt | 90% lượt | Lâu nhất |
  |---|---|---|---|
  | 17–22/11 | 1,0–1,2 giây | 1,5–2,5 giây | 3–6 giây |
  | 23/11 | 2,6 giây | 17,2 giây | 68 giây |
  | 24/11 | 9,9 giây | 29,4 giây | 100 giây |
  | 26/11, lúc 2 lượt newsfeed đang chạy | 33,6 giây | 61,2 giây | 66 giây |
  | 03/12 sáng (app vừa mở lại, bản 11.2.0) | 1,1 giây | 1,5–1,9 giây | 2 giây |

- Trong các ngày đó, lúc không có lượt newsfeed nào đang chạy máy vẫn chậm (90% lượt 16–37 giây): khớp với việc cửa sổ ẩn giữ nguyên trang đã
  lướt lâu sau khi lượt xong (mục 1.6 của V716 xử lý).
- Lỗi "Không tìm thấy ô đăng bài" (FB35) khách này báo từ 11:23 ngày 23/11, trước đây ghi "chưa rõ nguyên nhân", bắt đầu cùng ngày. Nhiều khả năng
  cùng gốc (máy chậm nên trang chưa kịp hiện ô đăng bài); chưa ghép từng lượt để chứng minh.

Kết luận: với khách này, lượt newsfeed dài là nguyên nhân chính, và nó làm chậm cả các chiến dịch khác trên máy. V716 nhắm đúng phần này.

### 8.2 Phần V716 không đụng tới

1. **Cửa sổ ẩn vẽ 60 hình mỗi giây và phần việc này rơi vào tiến trình chính của app.** Đo trên Electron 33 (Linux không có card đồ hoạ, trang giả có
   một vùng 640×360 chuyển động như video; số trên Windows sẽ khác, chỉ dùng để so tương đối):

   | Cửa sổ ẩn | CPU cả app | Riêng tiến trình chính |
   |---|---|---|
   | Trang đứng yên | 0% | 0% |
   | Có vùng chuyển động, 60 hình/giây (hôm nay) | 13,6% | 9,1% |
   | 10 hình/giây | 2,9% | 1,8% |
   | 3 hình/giây | 0,8% | 0,5% |
   | 10 hình/giây, cửa sổ 1280×800 | 1,8% | 0,8% |

   Tiến trình chính là nơi chạy bộ lập lịch và mọi lệnh của giao diện, nên nó bận thì cả app đứng, đúng lời khách tả. Feed Facebook tự phát video,
   V716 không đổi việc này. Mỗi tài khoản đang lướt là một cửa sổ như vậy.
2. **Không giới hạn số tài khoản Facebook chạy cùng lúc** (`facebookMax` mặc định không giới hạn). Khách này có lúc 2–5 lượt newsfeed cùng chạy.
3. **Mỗi tài khoản luôn có thêm một tab ở trang Trình duyệt** giữ trang chủ Facebook suốt lúc app mở (6 tài khoản = 6 tab + tối đa 6 cửa sổ ẩn).
4. **Cửa sổ ẩn không bao giờ được huỷ** sau khi lượt xong (V716 chỉ tải lại trang chủ cho nhẹ).
5. **App chưa ghi RAM / CPU về DB**, nên sau khi sửa vẫn không biết máy nào còn quá tải nếu khách không báo.

Đo thêm 04/12/2026 (anh hỏi vẽ 10 hình/giây có ảnh hưởng gì; Electron 33, cửa sổ ẩn như app, trang giả tải thêm bài bằng IntersectionObserver
khi cuộn; `setFrameRate` chỉ áp cho cửa sổ ẩn, tab Trình duyệt khách xem không đổi):

| | 60 hình/giây | 10 hình/giây | 3 hình/giây |
|---|---|---|---|
| Cuộn xuống có tải thêm bài | 10/10 | 10/10 | 10/10 |
| Từ lúc cuộn tới lúc trang báo cần tải thêm (trung vị) | 9 ms | 85 ms | 151 ms |
| Hẹn giờ trong trang (`setTimeout` 50 ms) lệch | 0,1 ms | 0,2 ms | 0,2 ms |
| `requestAnimationFrame` mỗi giây | 60 | 10 | 3 |
| `document.visibilityState` | visible | visible | visible |

Chưa biết, phải thử Facebook thật: trang đếm được số khung hình mỗi giây (Facebook có coi 10 là lạ không), và nút / hộp thoại nào chờ hiệu ứng
xong mới bấm được. Đề xuất (chưa duyệt): cửa sổ ẩn lúc không có chiến dịch vẽ 1 hình/giây hoặc huỷ (2c, không ảnh hưởng chiến dịch); lúc chạy
chiến dịch chỉ xuống 10 hình/giây khi thử thật đạt. Tắt tiếng (`setAudioMuted`) chỉ để khách không nghe tiếng video lạ, gần như không giảm lag. **2b đã code 04/12 (anh: "Chỉ làm cái
này")**: nhánh `claude/fb-hidden-window-mute` (`975ff30b`, từ `dev_3`), chưa merge / build; thu tiếng thật qua PulseAudio: bản mới 0, bản cũ
~8.500 (`scripts/background-page-mute-smoke.cjs`). 2a, 2c, 2d–2f và đợt 3 chưa làm.

### 8.3 Đề xuất để xử lý dứt điểm

- Bước 1: thử thật rồi áp V716 (gốc chính, không cần phát hành app).
- Bước 2, vào bản Desktop kế tiếp (đợt 2, đưa việc giảm tốc độ vẽ lên trước): ghi RAM / CPU vào presence (2a); cửa sổ ẩn tắt tiếng (2b) và vẽ
  10 hình/giây (trước là 2f, phải thử thật trên Facebook xem bài có tải thêm bình thường không); huỷ cửa sổ ẩn khi tài khoản không còn việc (2c).
- Bước 3, sau 2–3 ngày có số đo: quyết giới hạn số tài khoản chạy cùng lúc (2e) và tab Trình duyệt (đợt 3).

## 9. Bước 1 (04/12/2026, anh: "Đẩy lên nhánh riêng. Làm bước 1 ở nhánh riêng này")

Nhánh `claude/fb-newsfeed-v711` (tên nhánh giữ số cũ; migration đã đổi thành V716). **Chưa apply production, chưa thử trên Facebook thật.**

### 9.1 Đã làm

- Đổi số V711 → V716 (sổ production đã có V711 của bản khác), gộp `dev_3` mới vào nhánh.
- Phần kiểm trước của V716 chạy trên production trong giao dịch chỉ đọc (04/12): đạt. 10 block, sổ chép block, dòng danh mục bước 21 còn đúng bản đã
  đọc 03/12; workflow 325 / 238 và 4 element newsfeed không đổi; sổ chưa có V716.
- Thử phần đọc trang của V716 trên **DOM Facebook thật đã lưu** (`scripts/engine-v2-facebook/v716-real-dom-check.cjs <thư mục DOM ngoài repo>`):
  5 trang lấy chỉ đọc từ `auto_desktop_diagnostic_doms` (3 trang chủ của 3 khách, bản app 10.8.0–11.0.0, chụp lúc chuyển danh tính; 2 trang cá nhân).
  Trang phục vụ lại ở đúng địa chỉ `https://www.facebook.com/` trong Chromium, chạy nguyên code block (chọn bài → đọc bài → thích → cuối vòng).
  - Trang chủ thật không có `role=feed`; bài khớp nhánh `//*[@class='x1lliihq']//*[@class='x1lliihq']` của XPath bài. Mỗi trang chỉ mới có 1 bài (trang
    vừa mở vài giây). Cả 3 bài: V716 chọn đúng bài, đọc được tên + nội dung, bấm đúng nút "Bày tỏ cảm xúc Thích về bài viết của …" của chính bài, đúng
    một lần; sau khi tải lại trang (cùng bài hiện lại) không chọn lại.
  - Trang cá nhân (không phải nơi lướt newsfeed): XPath bài khớp cả khung trống; V716 không chọn phần tử nào không có tên người đăng, bản đang chạy
    chọn cả 4 (có 1 phần tử `span` và 2 khung rỗng).
  - **Lỗi tìm ra trên DOM thật, đã sửa:** khoá nhận ra bài dùng `innerText`, mà `innerText` của cùng một bài cho chữ khác nhau tuỳ lúc phần nội dung
    đã được vẽ hay chưa (bài nhiều dòng: có / không có khoảng trắng giữa hai dòng; cả 3 bài thật đều lệch trong 114 ký tự đầu). Cùng một bài ra hai khoá
    nên bị chọn lại sau khi tải lại trang chủ (thích lại / bình luận lại bài đã xử lý). Nay khoá đọc bằng `textContent` và bỏ hết khoảng trắng.
- Bộ kiểm thử lặp thêm đúng tình huống này: nội dung nhiều dòng, phần nội dung chỉ vẽ khi bài gần khung nhìn, và điều kiện mới "một bài chỉ được chọn
  một lần trong cả lượt" (trang giả báo mỗi lần một bài được đánh dấu đang xử lý). Trên code trước khi sửa, điều kiện mới bắt được lỗi ở kịch bản 8002.
- Chạy tiếp các vòng với bộ thử mới tìm thêm **một lỗi nữa, đã sửa** (kịch bản 14000): bài không có tên người đăng của chính nó nhưng có bình luận
  hiện bên dưới (`role=article`, không khớp XPath bài) mà tên người bình luận nằm trong thẻ tiêu đề thì block lấy tên người bình luận làm người đăng,
  dòng lịch sử ghi sai tên. Nay mọi `role=article` nằm trong bài đều tính là phần lồng (tên / nút Thích trong đó không phải của bài), như block thích.
- Ba lỗi của chính bộ thử cũng được sửa: trang chặn giả thiếu đồng hồ tăng tốc (lượt chạy bị tính quá giờ); bài đăng lại và bản lặp của nó trùng mã
  (báo nhầm "thích hai lần"); so nội dung dòng lịch sử nay bỏ khoảng trắng (bài nhiều dòng đọc lúc chưa vẽ thì hai dòng dính liền; bước đọc bài
  không thuộc V716).
- Các vòng 04/12 (18 kịch bản mỗi vòng, hạt giống mới): vòng 8–14 còn tìm ra lỗi (2 lỗi của V716 ở trên, 3 lỗi của bộ thử), **vòng 16–18 sạch liền**
  với code và bộ thử cuối cùng (54 kịch bản, 0 vi phạm; vòng 18 dùng mẫu bài thật thứ hai). Đối chứng code đang chạy trên cùng bộ thử (9 kịch bản):
  5 / 9 hỏng, 24 vi phạm. `v716-smoke.cjs` 23 / 23, `v716-real-dom-check.cjs` 5 trang 0 vi phạm sau lần sửa cuối.
- md5 V716 sau các lần sửa: migration `8a0b74cc…`, block chọn bài (2887 / 2701) đổi, 4 block còn lại như 03/12.
- Script thử thật `scripts/engine-v2-facebook/v716-live-check.cjs` (mục 9.2).

### 9.2 Thử thật trên Facebook (chưa chạy: cần máy có tài khoản Facebook thử)

Phiên cloud không có tài khoản Facebook và không nối được máy của anh, nên bước này chưa chạy. Chạy trên máy có checkout nhánh này + `node_modules`:

```bash
node scripts/engine-v2-facebook/v716-live-check.cjs --minutes 30 --likes 2
```

- Không chạm DB, không cần app akaAgent (tắt hay mở đều được): script dựng đúng bộ chạy workflow của app với workflow 325 production và 5 block V716,
  cửa sổ ẩn cấu hình như app. Lần đầu hiện một cửa sổ Facebook để đăng nhập **tài khoản thử** (phiên lưu ở `~/.aka-agent-v716-live`).
- Lượt thử bấm Thích thật tối đa `--likes` bài (cách nhau ít nhất 5 bài đọc được), không bình luận, lướt đủ số phút đặt. `--likes 0` = chỉ lướt.
  `--code live` chạy code đang chạy trên production để đối chứng. `--show` dùng cửa sổ thường để nhìn.
- In từng bài (thời gian chọn bài, số bài / số phần tử trên trang, đã thích hay bỏ qua vì đã thích từ trước, hết phiên, nghỉ, tải lại) và bảng tổng kết;
  tự kiểm: không bấm vào nút đang ở trạng thái đã thích, chỉ bấm nút của bài đang xử lý, sau khi bấm 2,5 giây nút phải chuyển sang đã thích (chưa chuyển
  thì ghi chú để nhìn lại), không chọn lại bài, không quay rỗng, phiên ≤ 30 bài, nghỉ 20–90 giây trước khi tải lại, không quá giờ đặt. Kèm số đo trang:
  bộ nhớ, CPU của trang và của tiến trình chính, số video đang phát (phục vụ bước 2).
- Kết quả cần xem trước khi apply: (1) tải lại trang chủ giữa lượt có chạy và bài sau đó vẫn tải thêm bình thường trong cửa sổ ẩn; (2) nút Thích của
  Facebook thật có đổi nhãn sau khi thích như block giả định không (chạy lần hai để gặp lại bài đã thích); (3) thời gian chọn bài và bộ nhớ trang có giữ
  ổn định qua các phiên.
- Đã thử máy móc của script trên trang giả cục bộ (`--url`, chỉ dùng để thử script).

Tự kiểm thêm 04/12 (anh: "Bạn hãy tự kiểm thử đi"; phiên cloud vẫn không có tài khoản Facebook, không có máy nào nối vào):

- DOM Facebook thật mới trong `auto_desktop_diagnostic_doms` (chỉ đọc, tới 04/12): 2 trang chủ của hai tài khoản khác (một chụp sáng 04/12),
  1 trang cá nhân, 2 trang nhóm. V716: 0 vi phạm. Trang chủ: chọn đúng bài, bấm đúng nút "Bày tỏ cảm xúc Thích về bài viết của …" của bài đó.
  Trang nhóm / trang cá nhân đã lưu chỉ còn khung bài chưa vẽ (không có tên người đăng): V716 không chọn bài nào, bản đang chạy vẫn chọn
  (lướt newsfeed chỉ chạy ở trang chủ nên không ảnh hưởng). DOM lưu chỉ giữ 1 bài đã vẽ mỗi trang chủ (Facebook gỡ bài ngoài màn hình).
- `v716-smoke.cjs` 23/23; kiểm thử lặp hạt giống 19, 20, 21 (54 kịch bản mới) sạch cả ba vòng.
- `v716-live-check.cjs` trên trang giả 12 phút: V716 không vi phạm (hết bài sau 3 phiên, 2 lần tải lại, 2 like, bỏ qua 1 bài đã thích);
  bản đang chạy quay rỗng 65 / 131 vòng, chọn lại 4 bài, bấm "Gỡ Thích" một bài (script báo vi phạm, mã thoát 1).
- Vẫn chưa kiểm được 3 điều chỉ Facebook thật trả lời được (đầu mục này): tải lại trang chủ trong cửa sổ ẩn, nhãn nút sau khi thích, độ ổn định
  qua nhiều phiên.

### 9.3 Đã áp V716 (04/12/2026, anh: "Áp V716 luôn đi", bỏ bước thử trên Facebook thật)

- Áp akachat 11:22:17 VN 04/12 (sổ `20261204042217`, md5 sổ = tệp `8a0b74cc…`, không áp lại), qua MCP `apply_migration` nguyên văn tệp;
  kiểm trước (chỉ đọc) 11:19 VN đạt; sau áp 10 block, sổ chép block, dòng bước 21 đúng md5 mới; chỉ dữ liệu, không nạp lại schema, không có lỗi
  5xx nào do lần áp. [Biên nhận](../migrations/snapshots/engine-facebook-v716/apply-receipt.json).
- Lúc áp đang có lượt 2137491 của chiến dịch 62109 (khách Quý, 110 phút) chạy từ 10:07 VN bằng code cũ; lượt sau của khách mới dùng V716.
  3 giờ trước khi áp cả hệ thống chỉ có 2 lượt lướt newsfeed trên engine.
- Còn lại: theo dõi các lượt đầu chạy V716 (kết quả bước `advance_cursor` / `finalize` có `sessionEnd`, `endReason`, `reloads`; bước `select_post`
  không còn `hasPost` false kèm `duration_ms` lớn ở giữa lượt), đo theo mục 4 trong 2–3 ngày, hỏi lại khách Quý. Ba điều chỉ Facebook thật trả lời
  được (mục 9.2) sẽ lộ ra ở các lượt này: thấy lượt nào `endReason` = `reload_failed` hay bấm Thích bài đã thích thì gỡ bằng
  `migrations/rollback_v716_engine_facebook_newsfeed_sessions.sql` (có hiệu lực ở lượt sau).

Kiểm các lượt đầu chạy V716 (17:15–17:30 VN 04/12, chỉ đọc; hẹn sẵn lúc áp):

- 20 lượt lướt newsfeed bắt đầu sau lúc áp, 4 nhân viên (465, 316, 2427, 1572): 19 lượt đã xong, 1 lượt đang chạy (2242821, chiến dịch 62109
  của khách Quý, bắt đầu 15:58).
- **Không có điều kiện nào phải gỡ**: 0 bước lỗi, 0 `endReason` = `reload_failed`, 0 `reloadError`; 27 lần tải lại trang chủ giữa lượt đều chạy,
  sau đó vẫn lấy được bài. 157 lượt thích, mỗi lượt một bài khác nhau (so theo tên người đăng + nội dung). Không lần nào gặp bài đã thích từ trước
  (`alreadyLiked`), nên chưa kiểm được trên Facebook thật nhãn nút Thích sau khi đã thích (điều 2 ở mục 9.2). 3 lượt có `skippedSeen` = 1: bài đã
  chọn hiện lại sau khi tải lại trang, được bỏ qua đúng.
- `hasPost` false giữa lượt: 0. Chỉ gặp ở 3 lượt mà trang chủ không có bài nào ngay từ đầu (`total` = 0 dù cuộn 86–240 lần; tài khoản 13861,
  13857, 1209): V716 dừng sau 2 phiên (1,8–2,8 phút, `no_more_posts`, FB45 không ghi lịch sử). Tài khoản 1209 ở 3 lượt cũ 01–03/12 quay rỗng đủ
  40 phút (300–650 lần chọn bài, đều rỗng, 0 thích), đúng chỗ V716 nhắm sửa.
- Lượt dừng sớm khi đã hết lượt thích và bình luận (`limit_reached`, 8–13 phút) giống code cũ (code cũ cũng dừng khi `remainingLike` và
  `remainingComment` đều bằng 0).
- "Không tìm thấy nút Thích trong post hiện tại" ở mọi bài của 2 tài khoản (9139 tổ chức 1, 12044): đã như vậy từ trước V716 (lượt 25/11,
  02/12, 03/12 đều 100%). Không do V716, chưa rõ nguyên nhân. Ngoài ra lẻ 3 lần ở 2 lượt khác.
- Khách Quý (lượt đang chạy, số liệu tới 17:18): 52 bài, 42 thích, 0 lần chọn bài rỗng, 6 phiên, 5 lần tải lại (nghỉ 21–79 giây trước mỗi lần).
  Hai lượt cũ: 04/12 10:07 (110 phút) 216 lần chọn bài, 169 rỗng (78%), 34 thích; 03/12 21:19 161 lần, 103 rỗng, 44 thích.
  Thời gian chọn bài: bài đầu lượt 315 giây (trang chủ đầu tiên mất 5 phút mới có bài), bài đầu sau mỗi lần tải lại 25–46 giây, giữa phiên phần
  lớn 1–15 giây (vài lần 24–39 giây). Bấm Thích trung bình 9,2 giây (máy khác ~6 giây), khớp với máy khách chậm.
- Còn chưa biết: khách có thấy máy bớt giật không (hỏi lại sau 2–3 ngày) và RAM / CPU (2a chưa làm).
