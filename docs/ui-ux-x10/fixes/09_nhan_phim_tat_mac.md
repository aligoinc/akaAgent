# 09. Nút "Tạo chiến dịch" ghi "Ctrl N" trên máy Mac

**Phát hiện:** vòng 10, Codex bấm thử app trên màn hình Mac mini (bản chạy thử cả app, `run-pool-ui.cjs --build-only --app full`): chữ gợi ý của nút "Tạo chiến dịch" là "Tạo chiến dịch (Ctrl N)", trong khi chân bảng lệnh ghi "⌘N tạo chiến dịch" và ô tìm ghi "⌘ K".

**Mong đợi:** trên Mac ghi ⌘N (phím Command), trên Windows ghi Ctrl N, như ô tìm và chân bảng lệnh.

**Nguyên nhân:** `title` của nút viết cứng "Ctrl N" ở `CampaignTopRow.tsx`.

**Sửa:** thêm `CREATE_KEY_LABEL` (⌘N / Ctrl N theo `window.electronAPI.platform`) cạnh `PALETTE_KEY_LABEL`, dùng cho `title` của nút.

**Bộ kiểm:** `ui.shortcutLabel` (trang chạy như máy Mac: ô tìm "⌘ K", nút "Tạo chiến dịch (⌘N)"); chạy trên bản cũ thì hỏng.

**Phạm vi:** chỉ chữ gợi ý của nút, giao diện mới.
