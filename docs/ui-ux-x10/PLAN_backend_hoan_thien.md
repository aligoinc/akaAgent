# Phương án phần nền (Codex), đợt hoàn thiện

Hợp đồng: [API_CONTRACT.md](API_CONTRACT.md) mục 3. Hằng số: `UPDATE_STARTUP_CONTINUE_IPC`, `UPDATE_STARTUP_CHECK_MAX_WAIT_MS` trong [src/shared/uiSpeed.ts](../../src/shared/uiSpeed.ts). Làm đúng hai tệp đó. Hợp đồng thiếu hoặc mâu thuẫn thì dừng lại hỏi.

## Phạm vi

Được sửa / thêm: `src/main/**`, `src/preload/index.ts`, `scripts/ui-speed/**`.

Không được sửa: `src/renderer/**` (Claude đang sửa song song), `src/shared/**`, `docs/**`, `CLAUDE.md`, `src/server/**`, `packages/**`, `migrations/**`, `supabase/**`, `package.json`, `package-lock.json`, `electron.vite.config.ts`, `tsconfig*.json`. Không commit. Không thêm bảng / cột, không gọi DB mới. Không chạy app thật (app tự đăng nhập và chạy chiến dịch của khách).

Nhánh này đã có sẵn thay đổi chưa commit của đợt 1–2 (cả phần nền bạn viết trước đó). Giữ nguyên chúng.

## Việc duy nhất: cổng chờ kiểm cập nhật

- Module mới, ví dụ `src/main/services/startupUpdateGate.ts`: lớp thuần, không import Electron, nhận đồng hồ / hẹn giờ qua tham số để kiểm bằng Node. Trạng thái: chưa kiểm, đang kiểm, chờ khách trả lời, đã mở. Mọi lần gọi sau khi đã mở đều không có tác dụng.
- `src/main/ipc/handlers/updateHandlers.ts`: lượt `UPDATE_CHECK` có `isStartupCheck === true` báo cho cổng lúc bắt đầu và lúc xong; thêm handler `UPDATE_STARTUP_CONTINUE_IPC`.
- `src/main/ipc/handlers/authHandlers.ts`: nhận cổng qua tham số / hooks. Đường tự động chờ cổng đúng chỗ hợp đồng nêu, có `assertCurrent()` ngay sau khi chờ. Giữ nguyên thứ tự các bước khác và mọi thông báo lỗi.
- Nối ở `src/main/ipc/handlers.ts`. `src/preload/index.ts` thêm `startupUpdateContinue`.
- Đọc kỹ cách `runLogin` dùng `generation`, `loginRunning`, `assertCurrent`, `finishLogout` trước khi sửa. Trong lúc chờ cổng, người dùng có thể bấm huỷ, đăng nhập tay, đăng xuất hoặc đóng app.

## Kiểm tra phải chạy và báo kết quả

1. `npx tsc --noEmit -p tsconfig.node.json`: không lỗi mới. Lỗi do `src/renderer` hay `src/shared` đang sửa dở thì ghi rõ, không sửa ở đó.
2. Bài kiểm Node mới `scripts/ui-speed/startup-update-gate-smoke.cjs` (đồng hồ giả, không cần Electron), các ca:
   - kiểm xong trước khi đăng nhập xong: không chờ;
   - đăng nhập xong trước: chờ tới lúc kiểm xong;
   - `promptOnStartup = true`: chờ quá 8 giây vẫn chưa mở, mở khi nhận `startup-continue`;
   - kiểm quá 8 giây: cổng mở; sau đó kết quả `promptOnStartup = true` về muộn không đóng lại;
   - kiểm lỗi: mở;
   - giao diện chưa từng gọi kiểm: mở sau 8 giây tính từ lúc bắt đầu chờ;
   - gọi `startup-continue` hai lần, gọi trước khi kiểm xong: không lỗi;
   - huỷ đăng nhập trong lúc chờ: `afterLogin` không được gọi (dựng `registerAuthHandlers` thật với ipcMain / store / login giả; xem các bài kiểm đăng nhập có sẵn trong `scripts/` để lấy cách dựng);
   - đăng nhập tay không chờ cổng.
3. Chạy lại `node scripts/ui-speed/campaign-events-batcher-smoke.cjs`, `node scripts/ui-speed/ui-snapshot-store-smoke.cjs` và các bài kiểm đăng nhập có sẵn liên quan tới `authHandlers` (tìm bằng `grep -ln authHandlers scripts -r`). Bài nào hỏng sẵn thì chứng minh bằng cách chạy trên bản gốc (`git show HEAD:<tệp>` vào thư mục tạm ngoài repo; không dùng `git stash`, không `git checkout`).
