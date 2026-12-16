# Phương án phần nền (Codex), đợt 1–2

Hợp đồng: [API_CONTRACT.md](API_CONTRACT.md). Kiểu dữ liệu và hằng số: [src/shared/uiSpeed.ts](../../src/shared/uiSpeed.ts). Làm đúng hai tệp đó.

## Phạm vi

Được sửa / thêm:
- `src/main/**`
- `src/preload/index.ts`
- `scripts/ui-speed/**`: bài kiểm của phần nền.

Không được sửa:
- `src/renderer/**`: giao diện, do Claude làm song song.
- `src/shared/uiSpeed.ts`, `docs/ui-ux-x10/*`, `docs/UI_UX_SPEED_PLAN.md`.
- `src/server/**`: App Server.
- `packages/**`, `migrations/**`, `supabase/**`.
- `package.json`, `package-lock.json`, `electron.vite.config.ts`, `tsconfig*.json`.

Được đọc mọi tệp. Cần đổi một kiểu trong `src/shared/*` khác `uiSpeed.ts` thì không đổi, ghi vào báo cáo.

## Việc 1: gộp sự kiện tiến trình (hợp đồng mục 1)

- Tạo một module riêng, ví dụ `src/main/services/campaignEventsBatcher.ts`, gồm:
  - một lớp giữ lô và nhịp gửi;
  - hàm gộp thuần (không phụ thuộc Electron, để kiểm bằng Node) theo đúng luật gộp của hợp đồng.
- Gắn vào cửa sổ chính Desktop. Chọn một trong hai cách, ghi lý do vào "Decisions made":
  - bọc `webContents.send` của đúng cửa sổ tạo ở `src/main/index.ts`, chỉ chặn 3 kênh;
  - hoặc đổi các chỗ gửi trong `src/main` sang gọi lớp gộp.

  Phải bảo đảm App Server (`src/server`, dùng chung `CampaignScheduler` với cửa sổ riêng) không đổi hành vi.
- Đọc kỹ `src/main/index.ts` (tạo / tạo lại cửa sổ, macOS mở lại cửa sổ) và mọi chỗ gửi 3 kênh: `grep -rn "CAMPAIGN_LOG\b\|CAMPAIGN_LOG_UPDATED\|CAMPAIGN_STATUS_UPDATED" src/main`. Không bỏ sót nguồn nào. Cửa sổ huỷ rồi tạo lại thì lô mới gửi vào cửa sổ mới.
- Preload: thêm `onCampaignEventsBatch`; ba hàm cũ phát lại từ lô như hợp đồng ghi.
- Không đổi nội dung từng sự kiện, không đổi chỗ ghi DB của tiến trình (`appendCampaignLog`, log sink).

## Việc 2: danh sách lần trước (hợp đồng mục 2)

- Module mới, ví dụ `src/main/services/uiSnapshotStore.ts`:
  - phần đọc / ghi / hạn tuổi / lọc tài khoản tách khỏi Electron, nhận thư mục gốc qua tham số, để kiểm bằng Node;
  - IPC `ui-snapshot:call` đăng ký cùng chỗ các handler khác trong `src/main/ipc/`.
- Đọc người đang đăng nhập bằng `getCurrentUser()` và thông tin đăng nhập hiện tại bằng `getCurrentUserCredentials()` (`src/main/data/currentUser.ts`). Đọc tuỳ chọn tự đăng nhập và thông tin đang nhớ bằng store đăng nhập (`src/main/services/localLoginService.ts`, cách `authHandlers.ts` đang dùng).
- Xoá ở đủ các đường hợp đồng nêu: đăng xuất (mọi đường), bỏ nhớ đăng nhập, đổi người. Tìm mọi chỗ `setCurrentUser(null)` / đăng xuất trong `src/main` để không sót.
- Preload: thêm `uiSnapshot(request: UiSnapshotRequest): Promise<UiSnapshotResponse>`.
- Không log nội dung ảnh chụp, không log username.

## Kiểm tra phải chạy và báo kết quả

1. `npx tsc --noEmit -p tsconfig.node.json`: không lỗi mới. Có lỗi do `src/renderer` đang sửa dở thì ghi rõ, không sửa ở đó.
2. Bài kiểm Node `scripts/ui-speed/campaign-events-batcher-smoke.cjs`. Không cần Electron (dựng hàm gộp và lớp gộp bằng esbuild hoặc tsx có sẵn trong `node_modules`, đồng hồ giả). Các ca:
   - thứ tự giữ đúng;
   - tối đa 1 lô mỗi 250 ms, lô đầu sau khi rảnh gửi ngay;
   - 600 dòng trong một lô thì giữ 500, `droppedLogs` = 100;
   - gộp tín hiệu cùng id (trường sau đè, `undefined` không xoá, `invalidateConfig` dính `true`);
   - id trùng trong `logUpdatedIds`;
   - không có sự kiện thì không gửi;
   - cửa sổ huỷ giữa chừng không ném lỗi;
   - kênh khác không bị chặn.
3. Bài kiểm Node `scripts/ui-speed/ui-snapshot-store-smoke.cjs`, dùng thư mục tạm. Các ca:
   - `peek` theo 4 điều kiện;
   - `get` / `save` / `clear` khi chưa đăng nhập;
   - lọc trường tài khoản (mật khẩu, proxy, phiên không bị ghi);
   - `organizationId` / `staffId` lấy từ người đăng nhập, không lấy từ yêu cầu;
   - ghi trễ 20 s giữ bản mới nhất;
   - đổi người giữa lúc chờ ghi;
   - `too_large`;
   - tệp hỏng / quá 7 ngày / không khớp tên tệp;
   - đăng xuất xoá tệp và `remembered.json`;
   - bỏ nhớ đăng nhập xoá `remembered.json`;
   - quyền tệp 0600.
4. `NODE_OPTIONS=--max-old-space-size=8192 npx electron-vite build`: phần main và preload dựng được.

## Không làm

- Không commit, không đổi nhánh, không đẩy.
- Không chạy app thật (đăng nhập thật sẽ chạy chiến dịch thật của khách).
- Không gọi DB production.
- Không thêm bảng, cột, migration, kết nối DB, vòng đọc định kỳ.
- Hợp đồng thiếu hoặc mâu thuẫn ở điểm làm đổi hành vi: dừng lại và hỏi ở tin nhắn cuối, không tự chọn rồi làm tiếp. Chi tiết nhỏ thì tự quyết và liệt kê ở mục "Decisions made".
