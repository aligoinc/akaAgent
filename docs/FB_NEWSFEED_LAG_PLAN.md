# Lướt newsfeed Facebook làm đứng app: nguyên nhân và phương án

Ngày 03/12/2026. Khách Quý (tổ chức 444, nhân viên 465, Windows) báo 20:29 ngày 02/12: "chạy lướt newfead nhiều quá nó đứng app luôn".
Tài liệu này là phương án, chưa sửa gì. Mọi số liệu đọc chỉ đọc từ production.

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
   Thời gian bước chọn bài (đáng lẽ dưới 5 giây) theo từng 20 phút của lượt 8011140:

   | Phút của lượt | Trung bình | Lâu nhất | Like |
   |---|---|---|---|
   | 0–20 | 0,02 giây | 0,07 giây | 15 |
   | 20–40 | 4,2 giây | 20,8 giây | 15 |
   | 40–60 | 16,9 giây | 30,3 giây | 0 |
   | 60–80 | 24,9 giây | 52,7 giây | 0 |
   | 80–100 | 39,8 giây | 88,8 giây | 0 |
   | 100–110 | 50,4 giây | 89,7 giây | 0 |

   Lượt khác cùng ngày có bước chọn bài 154 giây. Khách chạy 2 cửa sổ như vậy cùng lúc, kèm đăng trang cá nhân, đăng nhóm, nhắn tin.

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
- App đứng vì hết RAM hay vì CPU. Phải đo trên máy thật (mục 3, đợt 2a).

## 3. Phương án

### Việc làm ngay (không sửa gì)

Báo khách Quý đặt thời gian lướt 30 phút thay vì 110 phút. Số like không giảm vì sau phút 40 lượt không like thêm được bài nào.
Muốn lướt nhiều hơn thì dùng "Lặp lại sau khi chạy xong" hoặc nhiều khung giờ.

### Đợt 1: sửa block trong DB (chỉ dữ liệu, không phát hành app)

Có hiệu lực ở lượt kế tiếp trên mọi máy Desktop từ 9.9.0. Sửa bản "[engine]" của workflow 325.

| # | Sửa | Block |
|---|---|---|
| 1a | Chọn bài theo dấu gắn trên bài, không theo số thứ tự. Nhớ khoá bài (link người đăng + đoạn đầu nội dung) để không xử lý trùng khi Facebook dựng lại bài. | 2887 |
| 1b | Hết bài mới: cuộn thêm tối đa 3 lần. Vẫn không có thì tải lại trang chủ để lấy feed mới. Tải lại 2 lần liền vẫn không có bài thì kết thúc lượt. Không còn vòng rỗng. | 2887, 2898 |
| 1c | Sau mỗi khoảng 20 bài hoặc 15 phút, tải lại trang chủ ở ranh giới giữa hai bài để trang không nặng dần. | 2898 |
| 1d | Không bấm Thích bài đã thích (kiểm trạng thái nút trước khi bấm; cần xem DOM thật). | 2891, element 1691 |
| 1e | Dừng video đang phát trong trang sau mỗi lần chọn bài. | 2887 |
| 1f | Kết thúc lượt: tải lại trang chủ để cửa sổ ẩn không giữ trang nặng. | 2899 |

Kiểm trước khi apply:
- Trang giả mô phỏng feed tự gỡ bài cũ, chạy code block thật trên Chromium (như các bộ `scripts/engine-v2-facebook/v6xx-smoke.cjs`), có đối chứng bản đang chạy.
- Thử thật 60 phút trên tài khoản thử.
- Đo sau apply bằng `auto_run_steps`: thời gian bước chọn bài, số vòng không có bài, số like đạt so với số đặt.

### Đợt 2: Desktop (cần phát hành)

| # | Sửa |
|---|---|
| 2a | Ghi RAM / CPU từng tiến trình (`app.getAppMetrics`) và RAM máy vào `runtime_state` của presence, đi chung nhịp 30 giây đang có, không thêm request. Từ DB biết máy nào quá tải, cửa sổ nào nặng. |
| 2b | Cửa sổ ẩn: tắt tiếng. Giảm tốc độ vẽ và kích thước chỉ áp sau khi đo trên máy thật, vì Facebook tải bài theo khung nhìn. |
| 2c | Xong lượt mà tài khoản không còn chiến dịch tới giờ thì huỷ cửa sổ ẩn. Lượt sau tạo lại, mất vài giây. |
| 2d | Chốt chặn: cửa sổ ẩn vượt ngưỡng RAM, hoặc máy sắp hết RAM, thì tải lại cửa sổ ở ranh giới an toàn (giữa hai data / hai bài). Không cắt giữa lúc đang gửi. |
| 2e | Mặc định giới hạn số tài khoản Facebook chạy cùng lúc theo RAM máy. Cài đặt `facebookMax` đã có, hiện mặc định không giới hạn. |

### Đợt 3: tab Trình duyệt (chỉ làm nếu số đo 2a cho thấy đáng)

Tab không dùng tới để ở trang nhẹ hoặc cho ngủ. Phụ thuộc AutoCheck (đọc cookie từ tab) và điều kiện "tài khoản đang mở tab".

## 4. Câu chờ anh chốt

1. Hết bài mới thì tải lại trang rồi lướt tiếp tới hết thời gian (em đề xuất), hay kết thúc lượt sớm?
2. Bộ cũ (workflow 238, tài khoản "chạy ngẫu nhiên" và Desktop dưới 9.9.0) có cùng lỗi. Sửa luôn hay chỉ sửa engine?
3. 1e dừng video trong cửa sổ ẩn: làm hay không?
4. 2e giới hạn mặc định theo RAM: làm hay để khách tự đặt?
