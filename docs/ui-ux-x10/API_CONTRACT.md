# Hợp đồng phần nền và giao diện, đợt 1–2 (tốc độ và "Cần xử lý")

Phương án: [docs/UI_UX_SPEED_PLAN.md](../UI_UX_SPEED_PLAN.md), mục A và B.

Kiểu dữ liệu và hằng số nằm ở [src/shared/uiSpeed.ts](../../src/shared/uiSpeed.ts). Tệp này và tệp `.ts` đó là nguồn sự thật duy nhất. Chỉ phía giao diện (Claude) sửa chúng, và chỉ sau khi anh đồng ý.

Phần nền: `src/main`, `src/preload`. Giao diện: `src/renderer`. Không bên nào sửa thư mục của bên kia.

## 1. Gộp sự kiện tiến trình (`campaign:events-batch`)

**Vì sao.** Mỗi dòng tiến trình hiện là một sự kiện riêng gửi lên cửa sổ chính. Giao diện vẽ lại theo từng sự kiện, nên chiến dịch chạy càng nhiều thì app càng giật.

**Phần nền làm gì**
- Chỉ áp dụng cho **cửa sổ chính của app Desktop** (BrowserWindow tạo ở `src/main/index.ts`).
- Không đổi cách App Server (`src/server`) gửi sự kiện cho Desktop qua websocket. App Server dùng cửa sổ riêng, và các bản Desktop cũ đang nghe `campaign:log`.
- Ba kênh sau không gửi lên cửa sổ chính nữa, mà gom vào một lô gửi qua kênh `campaign:events-batch` (payload `CampaignEventsBatch`):
  - `campaign:log` (`IPC_EVENTS.CAMPAIGN_LOG`), payload `CampaignLogEntry`. Áp dụng ở mọi nguồn: bộ lập lịch, accountPoller, listingReviewHost, sự kiện chuyển tiếp từ App Server / ChatApi trong `handlers.ts`, `zaloRealtimeGroupCampaignManager`…
  - `campaign:log-updated` (`IPC_EVENTS.CAMPAIGN_LOG_UPDATED`), payload `{ id: number }`.
  - `campaign:status-updated` (`IPC_EVENTS.CAMPAIGN_STATUS_UPDATED`), payload `CampaignSummaryRefreshSignal`.
- Kênh khác gửi như cũ, không trễ.

**Nhịp gửi**
- Lô đầu tiên sau khi rảnh gửi ngay ở lượt sự kiện kế tiếp (`setImmediate` / `setTimeout(0)`), để mọi sự kiện phát cùng một lúc đi chung một lô.
- Lô sau gửi khi đã cách lô trước ít nhất `CAMPAIGN_EVENTS_BATCH_INTERVAL_MS` (250 ms). Tức là tối đa 4 lô mỗi giây.
- Không có sự kiện thì không gửi gì, không hẹn giờ chạy không.
- Cửa sổ đã huỷ hoặc `webContents` đã huỷ thì bỏ lô, không ném lỗi.

**Gộp trong một lô**
- `logs`:
  - giữ đúng thứ tự nhận;
  - quá `CAMPAIGN_EVENTS_BATCH_MAX_LOGS` (500) thì bỏ dòng cũ nhất, cộng số dòng bị bỏ vào `droppedLogs`;
  - giữ nguyên từng đối tượng, kể cả trường `source: 'server'` mà `handlers.ts` đang gắn cho sự kiện chuyển tiếp.
- `logUpdatedIds`:
  - mỗi id một lần, theo thứ tự xuất hiện đầu tiên;
  - id không phải số nguyên dương thì bỏ.
- `statusSignals`:
  - cùng `id` (số nguyên dương) thì gộp thành một đối tượng `{ ...trước, ...sau }`;
  - với `invalidateConfig`, chỉ cần một tín hiệu mang `true` thì kết quả là `true`; trường có giá trị `undefined` ở tín hiệu sau không xoá giá trị của tín hiệu trước;
  - tín hiệu không có id hợp lệ chỉ giữ một cái (cái cuối);
  - thứ tự theo lần xuất hiện đầu tiên.

**Preload**
- Thêm `onCampaignEventsBatch(callback: (batch: CampaignEventsBatch) => void): () => void`.
- `onCampaignLog`, `onCampaignLogUpdated`, `onCampaignStatusUpdated` giữ nguyên chữ ký. Mỗi hàm gọi `callback` cho từng phần tử của lô, đúng thứ tự, và vẫn nghe kênh cũ để không mất sự kiện nào nếu còn nơi gửi thẳng.

## 2. Danh sách lần trước (`ui-snapshot:call`)

**Vì sao.** Mở app phải chờ đăng nhập xong rồi mới tải danh sách. Hiện ngay danh sách lần trước (ghi "Cập nhật lúc …", nút bấm khoá) trong lúc chờ.

**Gọi**: `ipcRenderer.invoke('ui-snapshot:call', request: UiSnapshotRequest): Promise<UiSnapshotResponse>`. Preload thêm `uiSnapshot(request)`. Lời gọi không bao giờ ném lỗi: lỗi trả về dạng `{ ok: false, code, message }`.

**Lưu ở đâu**
- `app.getPath('userData')/local-data/ui-snapshots/`.
  - Mỗi nhân viên một tệp: `<organizationId>-<staffId>.json`, nội dung là `UiSnapshot`.
  - Tệp `remembered.json` có dạng `{ username, organizationId, staffId }`. Đây là tài khoản được nhớ để tự đăng nhập, ứng với tệp nào.
- Ghi bằng tệp tạm rồi đổi tên, quyền 0600.
- Không gọi DB, không gọi mạng.

**Các lệnh**

| action | Điều kiện | Trả về |
|---|---|---|
| `peek` | Phải có đủ 4 điều kiện: đang bật tự đăng nhập, đang nhớ thông tin đăng nhập, `remembered.json` có `username` trùng username đang nhớ, và tệp của nhân viên đó tồn tại. Thiếu một điều kiện là trả `snapshot: null` | `{ ok: true, snapshot }` hoặc `snapshot: null`. Không cần đã đăng nhập. |
| `get` | Đã đăng nhập (`getCurrentUser()`) | Ảnh chụp của đúng nhân viên đang đăng nhập, hoặc `null`. Chưa đăng nhập thì `not_logged_in`. |
| `save` | Đã đăng nhập | Lọc tài khoản bằng `pickUiSnapshotAccount` (giao diện gửi thừa trường nào thì bỏ). Lấy `organizationId` / `staffId` từ người đang đăng nhập, không lấy từ yêu cầu. `savedAt` là giờ lúc nhận. Ghi đĩa tối đa một lần mỗi `UI_SNAPSHOT_SAVE_INTERVAL_MS` (20 s) cho mỗi nhân viên, giữ bản mới nhất (lần đầu ghi ngay, các lần sau ghi trễ). Bản lọc xong lớn hơn `UI_SNAPSHOT_MAX_BYTES` thì không ghi, trả `too_large`. Ghi `remembered.json` khi đang nhớ thông tin đăng nhập (username lấy từ thông tin đăng nhập hiện tại). Trả `{ ok: true, snapshot: <bản vừa nhận> }`. |
| `clear` | Đã đăng nhập | Xoá tệp của nhân viên đó, huỷ lần ghi đang chờ, và xoá `remembered.json` nếu nó trỏ tới nhân viên đó. |

**Khi nào trả `snapshot: null` dù tệp có**
- Ảnh chụp cũ hơn `UI_SNAPSHOT_MAX_AGE_MS` (7 ngày).
- Tệp hỏng.
- Tệp không đúng dạng (`data` thiếu, `organizationId` / `staffId` không khớp tên tệp).

**Phần nền tự xoá**
- **Đăng xuất** (`AUTH_LOGOUT`, và mọi đường đăng xuất do hết phiên hay hết gói): xoá tệp của nhân viên vừa đăng xuất, huỷ lần ghi đang chờ, xoá `remembered.json` nếu trỏ tới nhân viên đó.
- **Bỏ nhớ đăng nhập** (`AUTH_REVOKE_REMEMBERED_LOGIN`, hoặc `AUTH_UPDATE_LOGIN_PREFERENCES` với `rememberLogin: false`): xoá `remembered.json`.
- **Đăng nhập bằng tài khoản khác**: một lần ghi đang chờ của nhân viên cũ không được ghi sau khi đã đổi người.

**Mã lỗi**

| Mã | Khi nào |
|---|---|
| `not_logged_in` | `get` / `save` / `clear` khi chưa đăng nhập |
| `invalid_request` | `action` lạ, hoặc `save` thiếu `data` / `data` không phải object |
| `too_large` | Như bảng trên |
| `io_error` | Đọc / ghi đĩa lỗi. `message` là câu tiếng Việt ngắn, không lộ đường dẫn. |

## 3. Không đổi

- Không thêm bảng, cột, hàm DB hay migration.
- Không thêm vòng đọc định kỳ, không thêm kết nối.
- Không đổi bộ lập lịch, giới hạn, lịch chạy, engine, thứ tự khởi động sau đăng nhập.

## 3. Kiểm cập nhật song song với đăng nhập (đợt hoàn thiện, A3)

**Vì sao.** Mở app đang làm nối tiếp: hỏi phiên bản mới xong mới bắt đầu đăng nhập. Chạy cùng lúc thì app vào nhanh hơn bằng đúng thời gian hỏi phiên bản.

**Giữ nguyên ý cũ:** khi có bản mới thuộc loại phải hỏi lúc mở app (`promptOnStartup = true`) thì chưa việc nào của khách được chạy (chiến dịch, bot, dọn lượt cũ, cập nhật lịch, kết nối Zalo…) cho tới khi khách trả lời.

**Giao diện làm gì**
- Mở app: gọi `checkForUpdate(true)` và `bootstrapAuth()` cùng lúc, `checkForUpdate(true)` gọi trước trong cùng lượt JS.
- `promptOnStartup = true`: hiện bảng cập nhật ngay, kể cả khi đang đăng nhập.
- Khách đóng bảng đó: gọi `startupUpdateContinue()` một lần. Bấm "Cập nhật" thì `downloadAndInstall` như cũ.

**Phần nền làm gì**
- Một "cổng" trong tiến trình chính, mở đúng một lần cho mỗi lần chạy app. Cổng mở khi gặp điều đầu tiên trong các điều sau:
  1. lượt kiểm `checkForUpdate(true)` đầu tiên xong và `promptOnStartup` không phải `true` (kể cả khi lỗi);
  2. nhận `update:startup-continue`;
  3. quá `UPDATE_STARTUP_CHECK_MAX_WAIT_MS` kể từ lúc cổng bắt đầu được chờ mà lượt kiểm chưa xong. Riêng khi lượt kiểm đã xong và đang chờ khách trả lời bảng (`promptOnStartup = true`) thì không có hạn.
- Nếu hết hạn chờ ở điều 3 thì cổng mở luôn, kết quả kiểm về sau không đóng lại được. Bảng cập nhật vẫn hiện ở giao diện như thường.
- Chỉ **đăng nhập tự động lúc mở app** (`AUTH_BOOTSTRAP` → `runLogin(..., 'automatic')`) chờ cổng. Chỗ chờ: sau khi máy chủ xác thực xong và trước `setCurrentUser` / `hooks.afterLogin`. Nhờ vậy phần xác thực chạy song song với lượt kiểm.
- Trong lúc chờ mà lượt đăng nhập bị huỷ (`generation` đổi) thì dừng như mọi điểm kiểm `assertCurrent()` khác, không chạy `afterLogin`.
- Cửa sổ đóng / app thoát trong lúc chờ: không giữ tiến trình lại, không ném lỗi ra ngoài.
- Đăng nhập tay, đăng nhập bằng thông tin đã nhớ, chấp nhận chính sách: không chờ cổng.
- `downloadAndInstall` không mở cổng (app sắp thoát). Tải / mở bộ cài thất bại thì cổng vẫn đóng cho tới khi giao diện gọi `startupUpdateContinue()`.
- `checkForUpdate()` không có tham số `true` (kiểm tay, kiểm định kỳ) không đụng tới cổng.

**Preload**: thêm `startupUpdateContinue(): Promise<void>` gọi `ipcRenderer.invoke('update:startup-continue')`.
