# Kiểm thử phương án gửi video Zalo trước khi làm (04/12/2026)

Không phải code của app. Bản thử (`ban-thu.diff`) chưa được áp vào nhánh nào; bộ giả lập chỉ để chạy lại phép thử ở mục 5.1 của
[phương án](../ZALO_VIDEO_SEND_PLAN.md).

- `sim.cjs`: code thật của app (zca-js 2.1.2 `uploadAttachment` / `sendMessage`, `CampaignMediaExecution`, `zaloRuntimeService.sendMessage`,
  cổng Desktop, lõi engine v2) chạy với một máy Zalo giả có tiêm lỗi (mạng đứt lúc tải lên, `file_done` tới sớm / không tới / tới muộn,
  kết nối nghe đóng, lỗi ở lệnh gửi) và DB thử PostgreSQL cục bộ dựng bằng `scripts/engine-v2-scenarios/bootstrap.cjs` (hàm engine như production).
  Máy Zalo giả đếm số tin chữ và số tệp mỗi người nhận thật sự nhận được rồi so với kết quả app ghi.
- `ban-thu.diff`: V1 (hết hạn khi chưa gọi gửi = "chưa gửi", tín hiệu kèm `errorCode` NET01), V2 (giữ `file_done` tới sớm),
  V3 (kết nối nghe đóng khi đang chờ = "chưa gửi"), V5 (thử lại tại chỗ 1 lần, bật bằng `PROTO_RETRY_IN_PLACE=1`), V6 cách A (1 video + chữ thường: video trước rồi chữ).
  Áp lên `9fcdae4` (nhánh `claude/zalo-video-send-plan`).
- `t1.cjs`: quy tắc T1 / T2, 1.000 lần hết hạn đúng lúc lệnh gửi vừa đi.
- `agg.py`: gộp kết quả các lượt `sim.cjs --out`.

Chạy (container cloud): `npm ci --ignore-scripts`, `node node_modules/electron/install.js`, `npx electron-builder install-app-deps`, cài `pg@8` vào một
thư mục ngoài repo rồi

```
git worktree add --detach <thư mục bản thử> 9fcdae4 && (cd <thư mục bản thử> && git apply <repo>/docs/zalo-video-send-test/ban-thu.diff && ln -s <repo>/node_modules node_modules)
CHAT_REPO=<thư mục có pg> LC_ALL=C node sim.cjs --root <repo hoặc thư mục bản thử> --label <tên> --config one_video_text|two_videos_text \
  --faults video|stress|none --seed N --targets 50 --port <cổng trống> --out <tệp.json>
node t1.cjs <thư mục bản thử> 1000
```

Giới hạn: chỉ đường Desktop / App Server (Fly không chạy ở đây); hành vi Zalo là giả định đọc từ zca-js (mỗi lần tải lên một `fileId` mới,
`file_done` tới qua kết nối nghe); bộ lỗi `video` chỉ gồm các lỗi đã thấy trên production, tỉ lệ cao hơn thực tế để đi qua mọi nhánh.
