# App Server: nhật ký engine v2 ghi với `synchronous = NORMAL` (03/12/2026)

## Vì sao đổi

VPS 103.153.72.222 chạy App Server chung với SQL Server, IIS và Makeonce của web akaBiz cũ. Từ sau lần VM sập lúc 18:31 ngày
01/12/2026, cùng lượng việc mà máy bận hơn hẳn vào ban ngày. Máy càng bận thì mỗi lần ghi đĩa đồng bộ càng chậm.

Mỗi kết quả gửi của engine v2 được ghi vào `campaign_engine_journal.db` (1 lần thêm trước khi gọi DB, 1 lần xoá sau khi DB
xác nhận). better-sqlite3 chạy trên luồng chính của App Server, và `synchronous = FULL` bắt mỗi lần ghi chờ đĩa.

Số liệu `[ServerHealth]` (App Server 11.2.0, sáng 03/12/2026, giờ VN):

| Khung | CPU cả máy | journal ms / lần ghi | journal ms / phút | CPU App Server (% 1 nhân) | lagP50 |
|---|---|---|---|---|---|
| 07:00–07:45 | 17–19% | 5,2–7,5 | 1.076–1.940 | 42–45 | 1 ms |
| 08:15 | 43% | 13,0 | 5.689 | 77 | 5 ms |
| 09:00 | 52% | 15,9 | 12.113 | 112 | 70 ms |

Lúc 9 giờ, riêng việc chờ ghi journal chiếm khoảng 12 giây mỗi phút của luồng chính (20%). Đây cũng là lúc luồng chính đã gần
kịch một nhân và số request DB đồng thời chạm trần 150. Bộ đo chuẩn AkaBench trên VPS cùng lúc: ghi 4 KB + `FlushFileBuffers`
trung vị 10 ms, p95 40 ms (ban đêm 3,3 ms và 7 ms).

## Đổi gì

- `src/main/engineAdapters/engineJournalSync.ts` (mới): App Server dùng `NORMAL`; đặt `AKA_AGENT_SERVER_JOURNAL_SYNC=full`
  trên VPS rồi mở lại App Server thì trả lại `FULL`, không cần build lại.
- `desktopEngineJournal.ts`: mức mặc định vẫn `FULL` cho Desktop; `configureServerEngineJournal()` đổi mức cho App Server.
- `src/server/main/index.ts`: chọn mức ngay khi tiến trình khởi động, trước `app.whenReady()`, và ghi
  `[akaAgent Zalo Server] Engine journal synchronous=NORMAL` vào `server.log`.

## Rủi ro

WAL + `NORMAL` không làm hỏng file. Khi App Server tắt, văng hoặc bị kill, các dòng đã ghi vẫn còn (bài kiểm dưới đây kill
tiến trình ngay sau khi ghi 500 dòng: đủ 500 dòng, `integrity_check` = ok).

Chỉ khi cả máy sập hoặc mất điện mới có thể mất các dòng ghi sau lần đồng bộ WAL gần nhất. Khi đó các kết quả gửi trong khoảng
đó không được gửi bù vào DB khi chạy lại; tin đã gửi thật vẫn nằm ở Zalo. Đánh đổi này áp dụng cho App Server, không áp dụng
cho Desktop của khách.

## Kiểm

- `node scripts/server-engine-journal-sync-smoke.cjs`: chọn mức theo biến môi trường; Desktop giữ `FULL`; chỉ entry App
  Server đổi mức; WAL + `NORMAL` không mất dòng khi tiến trình bị kill; đo thời gian ghi `FULL` / `NORMAL` trên máy chạy bài kiểm.
- Sau khi cài trên VPS: dòng `Engine journal synchronous=NORMAL` trong `server.log`; so `journalMs` của `[ServerHealth]` giờ cao
  điểm với bảng trên.
