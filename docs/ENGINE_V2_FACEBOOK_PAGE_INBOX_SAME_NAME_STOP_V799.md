# V799: ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" của chiến dịch Nhắn tin khách inbox page

Ngày 15/12/2026. Nhánh `claude/page-inbox-same-name`. Dựng trên [V796](ENGINE_V2_FACEBOOK_PAGE_INBOX_SAME_NAME_V796.md).

**Trạng thái: V799 đã apply akachat 18:51:21 VN 15/12/2026 theo yêu cầu ("Apply rồi thử"; sổ `20261215115108`, md5 sổ = tệp `e3d8be0b…`, không
apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v799/apply-receipt.json)). Đã thử trên Page Flyby bằng app dev, không gửi tin nào.
Code Desktop (ô chọn + biến) merge `dev_3` qua [PR #1027](https://github.com/aligoinc/akaAgent/pull/1027) 15/12/2026 theo yêu cầu, chưa build: tới khi có bản Desktop mới, mọi lượt của khách chạy như V796.**

## Vì sao

Chiến dịch `facebook_page_to_message` tìm khách bằng cách gõ tên vào ô tìm kiếm của hộp thư Page. Tới V796, khi ô tìm kiếm ra từ 2 người trùng nguyên
tên mà app không xác định được ai là khách (lượt không có số của mã cuộc trò chuyện, quá 6 người, không ai khớp), khối 2885 bấm người **đầu tiên** và
gửi. Mã trùng tên FB61 (V776) chỉ xét ở bước chọn dòng phía sau, nơi gần như không còn gặp trùng tên (0 lượt từ V795).

Số đo 20 phút đầu sau V796 (16:53–17:14 VN 15/12): 34 / 171 lượt của khách gặp trùng tên ở ô tìm kiếm, 33 lượt vẫn gửi cho người đầu.

Anh chốt 15/12/2026: chuyển mã trùng tên lên bước tìm đầu, và cho khách một ô chọn có gửi cho người cùng tên hay không.

## Quyết định của anh

| Việc | Chốt |
|---|---|
| Chữ ô chọn | "Vẫn gửi khi Page có nhiều người trùng tên với khách" |
| Dòng nhỏ dưới ô | "Tin có thể đến nhầm người cùng tên." |
| Mặc định | Không tích |
| Bản app chưa có ô | Cách 2: chạy như cũ (bấm người đầu) tới khi cập nhật app |
| Mã và câu khi không gửi | FB61 có sẵn: "Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người" |

## Hành vi

App đưa lựa chọn của ô vào lượt bằng biến `pageInboxSendSameName` (`true` / `false`). Khối rẽ nhánh theo biến này:

| Biến trong lượt | Ô tìm kiếm ra từ 2 người đang hiện trùng nguyên tên, không xác định được ai là khách |
|---|---|
| `false` (ô không tích; cả chiến dịch cũ chưa có cài đặt khi chạy trên Desktop mới) | Không bấm, không gõ, không gửi. Trả FB61. |
| `true` (ô có tích) | Bấm người đầu và gửi, như V796. |
| không có biến (bản app chưa có ô) | Như V796. |

- Xác định được khách nhờ số của mã cuộc trò chuyện (V796) thì vẫn bấm đúng người và gửi, ở cả ba kiểu.
- Luật áp ở cả ba lần tìm: tên đầy đủ, tên rút gọn (V772), sau khi tải lại hộp thư (V797). Hai lần sau trước đây báo "không tìm thấy khách" (FB23)
  khi trùng tên; ô không tích thì nay báo FB61 cho đúng lý do. Ô có tích / bản app cũ vẫn FB23 như cũ.
- Chỉ tính người **đang hiện**. Người trùng tên đang bị ẩn, hoặc một người hiện tên hai lần trong khung của mình, không tính là trùng tên.
- Bước chọn dòng (FB61 khi danh sách đã lọc còn từ 2 dòng Messenger trùng tên) không đổi.
- FB61 giữ nguyên chính sách: thất bại, không tính lượt, không cộng chuỗi lỗi, chiến dịch chạy tiếp. Lượt luôn `ok: false` để app chụp ảnh; khối
  giữ ô tìm kiếm để ảnh thấy những người trùng tên.
- Số đo: `output.sameName[<search|retry|reload>].stopped = true`, `actionResult.data.stage`. Không có tên hay mã người.

Hệ quả cần biết: sau khi khách cập nhật Desktop, chiến dịch cũ (chưa có cài đặt) tính là không tích. Các lượt trùng tên mà app không xác định được
khách sẽ ra FB61 thay vì gửi cho người đầu, tới khi khách tích ô.

Số đo thật từ lúc apply V796 tới 18:34 VN 15/12 (1 giờ 40 phút, chỉ đọc, bản app nào cũng chưa có biến): 811 lượt / 17 chiến dịch, 781 gửi được.
178 lượt (22%) ở 10 chiến dịch gặp từ 2 người trùng nguyên tên ở ô tìm kiếm, 175 lượt trong đó vẫn gửi cho người đầu. Số người trùng tên: 2 người
67 lượt, 3 người 30, 4 người 21, 5 người 14, 6 người 3, từ 7 người 43. Trên Desktop mới, các lượt 2–6 người (135 / 178) được đối chiếu bằng số của
khách (V796) khi máy chạy là máy đã quét khách; các lượt từ 7 người (43 lượt, 5% tổng số lượt), và các lượt máy không có số của khách hoặc không ai
khớp, là phần sẽ ra FB61 khi ô không tích.

## Thay đổi

**Database (V799, chỉ dữ liệu):** khối 2885 `[engine] fb_send_page_inbox_message` md5 `f30be95b7623693a23012d2d4c56af81` →
`4362d7db35535a24229d74ccb8fd4c6b`, bước 20 `reviewed_code_md5` theo. Khối bộ cũ 2679 không đổi (tài khoản "Chạy ngẫu nhiên" chạy như trước).
Sinh bằng `node scripts/build-v799-sql.cjs` (`--check` so tệp). Tiền kiểm: sổ chưa có V799, khối và bước đúng md5 V796, có mã FB61 đang bật.
Bản gỡ trả khối về đúng từng byte bản V796.

**Desktop:**

- Ô chọn ở mục "Danh sách khách inbox Page" của form thường và form Agent; lưu `extraSettings.pageInboxSendSameName` (`true` / `false`).
- Chữ ô chọn ở [pageInboxCustomerName.ts](../src/shared/pageInboxCustomerName.ts) (`PAGE_INBOX_SEND_SAME_NAME_LABEL` / `_HINT`).
- `buildVariablesV2` ([campaignScheduler.ts](../src/main/services/campaignScheduler.ts)) đưa `pageInboxSendSameName` vào lượt của chiến dịch hộp
  thư Page.
- Màn chi tiết chiến dịch có dòng Có / Không cho ô này.

## Thứ tự đưa lên

Hai phần độc lập, thứ tự nào cũng an toàn:

- V799 có trước Desktop mới: không bản app nào đưa biến, mọi lượt chạy như V796.
- Desktop mới có trước V799: khối V796 bỏ qua biến, mọi lượt chạy như V796.

Luật "không gửi khi trùng tên" chỉ có hiệu lực khi có cả hai.

## Kiểm

| Bài kiểm | Kết quả 15/12 |
|---|---|
| `CHROMIUM_PATH=<Chrome> CHAT_REPO=… LC_ALL=C node scripts/engine-v2-facebook/v799-smoke.cjs` | 39 nhóm đạt |
| `FB_DESKTOP_ONLY=V799 CHAT_REPO=… LC_ALL=C node scripts/engine-v2-facebook/desktop-fb-smoke.cjs` | đạt |
| `CHROMIUM_PATH=<Chrome> node scripts/engine-v2-facebook/v799-fuzz.cjs --seed N [--n 150]` | hạt giống 11, 12, 13 × 150 kịch bản đạt |
| `PAGE_INBOX_UI_CHROMIUM=<Chrome> node scripts/run-page-inbox-same-name-ui-smoke.cjs` | 12 ca đạt (form thường + form Agent) |
| `npx tsc --noEmit -p tsconfig.node.json`, `-p tsconfig.web.json` | 0 lỗi |

Bài kiểm khối (`v799-smoke.cjs`):

- PostgreSQL 17 cục bộ: cần V796 và mã FB61 trước, từ chối nguồn lệch và chạy lặp, chạy thử rồi huỷ, áp dụng, không gỡ được V796 khi còn V799,
  gỡ về đúng từng byte.
- 149 ca cũ của hộp thư giả (90 V773, 5 V779, 11 V795, 14 V797, 29 trùng tên V796) chạy 3 kiểu, 447 lượt. Bản app chưa có ô và ô có tích: kết
  quả, mọi cú bấm, mọi dòng tiến trình như V796. Ô không tích: dừng 19 lượt ở lần tìm đầu, 4 ở tên rút gọn, 2 sau tải lại (đúng các lượt có từ
  2 người đang hiện trùng tên mà không xác định được khách), còn lại như V796.
- 25 ca mới của ô không tích / có tích / không có biến.
- 12 bản cố tình làm hỏng, mỗi bản phải bị ít nhất một ca bắt được.

Bài kiểm ngẫu nhiên (`v799-fuzz.cjs`): mỗi kịch bản sinh ngẫu nhiên 1–9 người trùng tên, người đang ẩn, người hiện tên hai lần, tên có tên đệm,
ô tìm kiếm kẹt, số của khách (không có / của một người / không của ai), mã trang tải lỗi, không đọc được mã người; chạy V796 một lần rồi V799 ba
kiểu. Ngoài việc so với V796 còn có luật độc lập: ô không tích mà có từ 2 người đang hiện trùng tên thì chỉ được gửi cho người có bản ghi chứa số của
khách, không xác định được thì không gửi cho ai. `V799_MUTANT=cach1|nguoidau|motnguoi|bomanguoi|moikieu` chạy bản khối cố tình làm hỏng: cả 5 đều
bị bắt.

Ba hạt giống trước khi apply (15/12, mỗi hạt 150 kịch bản = 450 lượt V799, đều đạt):

| Hạt giống | Kịch bản có từ 2 người đang hiện trùng tên | Ô không tích: dừng ở lần tìm đầu / tên rút gọn / sau tải lại | Gửi đúng người đã xác định | Ô có tích gửi người chưa xác định (như V796) |
|---|---|---|---|---|
| 11 | 109 | 61 / 9 / 13 | 26 | 61 |
| 12 | 109 | 57 / 14 / 15 | 23 | 55 |
| 13 | 106 | 40 / 24 / 20 | 22 | 38 |

## Apply và thử thật (15/12/2026)

- Trước apply: sổ production chưa có V799, khối 2885 và bước 20 đúng bản V796; chạy nguyên migration trong giao dịch tự huỷ, khối ra `4362d7db…`.
- Apply 18:51:19–18:51:21 VN. Sau apply: khối 2885 và bước 20 `4362d7db35535a24229d74ccb8fd4c6b`, khối bộ cũ 2679 không đổi, sổ một dòng.
- 5 phút đầu sau apply (chiến dịch của khách, chỉ đọc): 36 lượt / 9 chiến dịch, 35 gửi được, 1 FB23; 8 lượt gặp từ 2 người trùng tên đều gửi như
  V796; 0 lượt bị dừng FB61; 0 lượt có biến `pageInboxSendSameName` (chưa bản app nào của khách có ô). Nhịp khoảng 7 lượt / phút như trước apply.

Thử trên Page Flyby bằng app dev chạy từ nhánh này (tài khoản thử fb LD, chiến dịch thử 77688, nội dung "hi", ô không tích), theo cách không gửi
tin nào: khách thử mang mã giả nên app không có số của khách.

| Lượt | Khách thử | Kết quả |
|---|---|---|
| 18:51:37 | Tên không có trên Page | FB23 như cũ. Biến của lượt: `pageInboxSendSameName: false` (app dev đưa đúng lựa chọn của ô). |
| 18:52:38 | Tên có 2 người trùng nguyên tên trên Page | FB61 sau 4 giây, `stage: search`, `operationState: not_committed`, `sameName.search = { people: 2, skip: "no_thread", stopped: true }`. Không bấm ai, không gõ, không gửi. Dòng lịch sử "thất bại", không tính lượt, không cộng chuỗi, chiến dịch chạy tiếp tới hoàn thành. |

- Hộp thư Flyby đọc lại sau khi tải lại trang (18:53:34): tin mới nhất của Page vẫn là hai tin "hi" lúc 16:56 / 16:57 của lượt thử V796, không có tin nào sau đó.
- Form thật trong app: "Xem chiến dịch" hiện ô không tích; mở "Sửa", tích ô rồi "Lưu, để tạm dừng" thì DB lưu `pageInboxSendSameName: true`; mở lại
  thấy ô đang tích, bỏ tích rồi lưu thì DB lưu `false`.
- Dọn: chiến dịch 77688 tạm dừng, không còn dòng khách nào, không lease / dấu giữ lượt; app dev đã tắt.

Chưa thử trên Facebook thật: ô có tích với khách không xác định được (sẽ gửi tin thật cho người đầu, như V796 đã thử), và hai lần tìm sau (tên rút
gọn, sau tải lại) của ô không tích (mới kiểm trên hộp thư giả).
