# Build akaAgent 11.0.0 — 30/11/2026

Anh yêu cầu "ok deploy rồi build akaAgent đi, trừ crm ra" (30/11): deploy ChatApi + Web, rồi build Desktop (Windows x64, macOS ARM64, macOS
Intel) từ `dev_3` mới nhất. Số liệu đầy đủ ở [build-receipt.json](build-receipt.json).

## Kết quả build

| Bản | Tệp | Byte | SHA-256 |
|---|---|---|---|
| Windows x64 | `akaAgent-Setup-11.0.0.exe` | 153.786.137 | `0ed410fced73fa1c3b0c87254152c4ac8fe31d7f1528622452156f8ad9b90b8d` |
| macOS ARM64 | `akaAgent.dmg` | 183.324.417 | `6ebd01249ab732a2d0e52240930a060904b0784de250c46137525a9f21600621` |
| macOS Intel | `akaAgentIntel.dmg` | 190.502.558 | `e98a8a2de750f6ef7d52e0b0954c23c614c30b4e67850007871d2fc1ca739b17` |

- Nguồn: worktree `release-11.0.0`, nhánh `codex/release-11.0.0` `234b16d8` (chỉ đổi version), nền `dev_3` `07fff1a4` (sau #861).
- Số bản: lên số chính sau 10.9.0, như 9.9.0 → 10.0.0. Bộ cập nhật và hai hàm DB so phiên bản (`aka_agent_proxy_shared_runtime_ready`,
  `aka_agent_send_exclusion_runtime_ready`) đều so từng phần bằng số (đọc code và thân hàm 30/11).
- Build 17:52:06–17:55:43 VN; đầu vào build (2.260 tệp) không đổi trước / sau.
- Bộ cài ở `dist/build-11.0.0/` của repo chính, bằng chứng ở `dist/build-11.0.0-work/`.
- **Chưa phát hành** (feed 19:40 VN trả 10.9.0). **App Server không build**: 14 / 278 tệp gói Server đổi từ 10.9.0, đều thuộc Facebook,
  email, Zalo trình duyệt, Bot từ khoá; không tệp nào chạy trên đường Zalo Server.

## Mới so với 10.9.0

- #836 chặn chiến dịch Zalo dùng danh sách quét bằng tài khoản khác, DAT04 (V679 / V680).
- #842 / #844 Hỏi đáp chiến dịch "khách tự xử lý"; #843 giao diện Quản lý nhân viên.
- #846 chuyển về danh tính ban đầu sau khi chạy bằng Page (FB07).
- #850 / #853 đọc block và lấy câu nội dung hỏng vì mạng (V689 / V690).
- #854 tab Zalo trình duyệt đã gắn thì không đọc DB lại; #855 đăng xuất / đổi loại Zalo trình duyệt.
- #857 / #858 / #859 Bot từ khoá Facebook (V692 / V693 / V695; công tắc `keyword_bot` mở cho mọi tổ chức từ 16:06 VN 30/11).
- #860 email: lỗi phía người gửi không đốt người nhận, bỏ qua email không nhận được thư (V691 / V694).
- Chỉ dữ liệu DB: V682, V683, V684–V688. Mọi migration trong `dev_3` đã apply trước lúc build.
- Không có #848 (PR đang mở, chưa merge lúc build).

## Kiểm

- Hai typecheck sạch. Hậu kiểm ba bộ cài đạt: version trong ASAR / `resources/version.txt` / PE / Info.plist, kiến trúc, quét khoá bí mật,
  payload NSIS và DMG khớp app, SQLite trong app Mac chạy được, 16 bộ cài cũ giữ checksum. Đối chứng dấu nguồn là bundle 10.9.0 trên feed.
- Bộ kiểm 231 bước (17:57–19:27 VN): 197 đạt, 34 hỏng đã giải thích, không bước nào chỉ ra lỗi của app.
  - 28 bước hỏng giống hệt 10.9.0.
  - `fb-v663-smoke` (trong 28 bước), `upgrade-portal-ui-smoke`, `data-scan-browser-help-smoke`, `fb-v684-smoke`: máy tải nặng (VMware, load
    25–53). Ba bài đầu chạy lại đạt. `fb-v684-smoke` chỉ lệch ở ca đối chứng "bản cũ" 1,5 giây: 3 lần hỏng, lần thứ tư 25/25 đạt.
  - `keyword-bot-match-fuzz`, `keyword-bot-messenger-electron-smoke`: gọi sai cách; chạy đúng thì 120.000 ca khớp Chat Web và 27/27 đạt.
  - `fb-page-identity-smoke-test`: harness thiếu hàm giả `isNativeGroupPostShare`, trên code 10.9.0 cũng hỏng.
- Không chạy được ba bài phát lại dữ liệu thật vì tệp dữ liệu đã bị dọn (như 10.9.0).

## Deploy cùng yêu cầu

- **API/Web v156** 17:51 VN: `dev_1` `61575f43`, image `web-61575f43-20261130@sha256:1fce9ed7…`; 282 tệp nguồn API trong máy trùng md5, test API
  2.989 ca đạt, typecheck sạch. Gỡ: `registry.fly.io/aka-agent-web-app@sha256:c25d55fdd1ef5920e09770700a05bb00074dcee5ac0c18f13aeb7e9ed1c38e14`
  (v155). Từ 18:03 VN máy chạy v157 `dev1-8a351bdda-20261130` do tài khoản Fly khác deploy (chỉ hơn một dòng `AGENTS.md`).
- **ChatApi `api` + `worker`** 17:52 VN: `dev` `e90527d` (#212, #213 và rút ngắn gom tin), image `dev-e90527d-20261130@sha256:5b0105fc…`; CI của
  commit này đạt, `npm run verify` trên máy 3.418 ca đạt. `zalo_runtime` giữ `dev-972e138-20261126`.
  - Thứ tự: SIGTERM Node của `worker` 17:52:23, `stopped` 17:52:28, đổi `api` tới 17:52:46, đổi image và bật `worker` 17:52:59. Lượt Fly cuối
    17:52:22, lượt đầu 17:53:18 (ngừng 56 giây).
  - Hai lượt RUN01: 1469951 (chưa gửi, về hàng đợi, chạy lại 17:53:46); 1469946 (nhắn group, lệnh Zalo `completed` tức tin đã tới, data đóng
    "Đã dừng theo yêu cầu (RUN01)", không gửi lại). 0 lệnh `command_result_unknown`.
  - 19:40 VN: 2.269 lượt Fly từ 17:53, 0 lượt mở quá 20 phút, 0 `stale`, hàng sự kiện trống.
  - Gỡ: `api` `dev-ca518ed-20261127@sha256:b6bec4291d06014e8aca783cd2618b5833d7507c9df942627f46c9809476eae3`, `worker`
    `fix-f56962d-20261127@sha256:296a9a605ef26a22ad2bce59d8af00eb94ba393a9686cbc543af8f87917cb4bc`.
- Không deploy: CRM (anh loại ra), Chat Web (đã là đầu `dev_1` `f6ab53b` từ 29/11).

## Lưu ý

- Windows chưa ký Authenticode, chưa chạy trên Windows thật. Mac ký ad-hoc, chưa notarize.
