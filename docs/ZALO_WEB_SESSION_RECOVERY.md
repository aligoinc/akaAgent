# Khôi phục phiên Zalo Web

Áp dụng cho `is_zalo_show_web=true`; Facebook, Zalo QR và Server giữ nguyên luồng cũ.

Tab Zalo có thể vẫn đăng nhập dù app mất bootstrap để dựng API. Vì vậy thiếu bootstrap, lỗi CDP, lỗi mạng và timeout trả kết quả **chưa xác minh được**, giữ `login_status` gần nhất. Cookie có mặt không được dùng để kết luận đăng nhập thành công. Chỉ xác nhận thiếu cookie xác thực trên tab không còn tải mới ghi trạng thái đăng xuất. Không thêm enum hoặc migration.

## Phục hồi

- Mỗi webview mới có một lượt phục hồi dự phòng trong RAM, sau thời gian chờ bootstrap 30 giây. CDP bị ngắt/crash làm mất API; lần re-arm giữ lý do ngắt để chẩn đoán.
- Poller dùng nhịp 30 giây và danh sách account hiện có, đọc cookie local kể cả account đang `chưa đăng nhập`. Account bận, đang có operation, inactive hoặc tab crash không nhận lượt phục hồi.
- Khi cần phục hồi và account rảnh/còn cookie, tiêu thụ lượt **trước** khi gọi claim `zalo.web.recover` với `requires_login=false`. Chỉ có một lượt phục hồi nền đang xử lý; vòng kiểm tra chung không chờ claim, xác minh hoặc cleanup của lượt đó. Claim thất bại cũng không tạo lượt claim mới mỗi nhịp. Producer kết thúc luôn đi qua release token hiện có; lifecycle đã abandon thì giữ cơ chế recovery chung.
- Lifecycle vẫn theo dõi lượt nền đến khi claim/cleanup kết thúc. Dừng rồi bật lại runtime, abandon rồi nhận quyền lại hoặc đổi staff không cho producer cũ chạy tiếp; dọn claim kiểm tra thế hệ ownership và đúng token. Timeout chờ lifecycle không tự bỏ khóa hay quên lượt đang chờ.
- Trong claim, bật CDP trước; nếu trang đang tải hoặc mới được arm thì cho bootstrap tối đa 30 giây để đến. Nếu vẫn thiếu và còn cookie, reload đúng một lần rồi chờ thêm tối đa 30 giây. Không tự reload guest đã crash hay tab đã điều hướng khỏi chat.zalo.me.
- Giữ luồng tự xác minh khi đủ bootstrap, kể cả dữ liệu đến sau timeout. Các caller dùng chung một API build. API chỉ sẵn sàng sau khi xác minh profile và lưu identity thành công.
- API mới dựng dùng kết quả xác minh profile của chính lần build, không gọi profile lần thứ hai. API đã có từ trước vẫn xác minh bằng một request mới. Lượt dự phòng chỉ được trả lại khi toàn bộ kiểm tra thành công, kể cả đọc account cuối cùng và kiểm tra API vẫn thuộc phiên hiện tại; lấy được API từ cache hoặc thành công một phần không trả lại lượt.
- Thành công mở lại lượt dự phòng cho sự cố tiếp theo. Re-register/dom-ready hoặc một bootstrap mới chưa xác minh thành công không mở lại lượt reload. Thất bại dừng, ghi lý do vào log trong app qua IPC hiện có; nút **Kiểm tra đăng nhập** cho phép thử một lượt mới.
- Scheduler chờ API Web sẵn sàng trước khi nhận lượt chiến dịch mới; không dùng trạng thái đăng nhập được giữ lại để retry claim/API liên tục. Preflight vẫn xác minh phiên trước khi chạy.

`Network.enable`, đọc cookie phục vụ xác minh và `fetchAccountInfo` có hạn chờ 30 giây. Hạn HTTP bao gồm body và truyền AbortSignal xuống `session.fetch`; không áp hạn này lên upload/tác vụ campaign. Claim và ghi DB vẫn dùng cơ chế ownership/drain hiện có, không bỏ ngang mutation rồi giải phóng khóa bằng timer. Không thêm timer định kỳ, SQL pool, connection hoặc truy vấn Supabase định kỳ; chỉ khi có lượt phục hồi mới claim/release và lưu kết quả xác minh. Các lượt xác minh bootstrap có giới hạn trước đây được giữ nguyên.

## Đăng ký lại tab

Trang Trình duyệt gọi `webview:register` cho mọi tab mỗi lần vẽ lại (React gọi lại ref viết thẳng trong JSX), tức mỗi dòng tiến trình chiến dịch một lần. Hợp đồng:

- `attachWebSession` chỉ đọc tài khoản ở lần **gắn**: tab mở lần đầu, tab có webContents khác, sau `detach`, `clearAll` hoặc đổi loại. Tab đang gắn đúng webContents và đang ở một trang thật (kể cả vừa đăng xuất, vì đăng xuất không gỡ tab) thì lượt đăng ký lại không đọc DB.
- Tab ở trang trống (`about:blank` hoặc chưa có địa chỉ) vẫn đọc ở mọi lượt, đừng bỏ. Đăng xuất và đổi loại (`clearPersistentSession`) đưa tab về `about:blank` rồi mới xoá dữ liệu phiên; trang thấy `about:blank` thì tự mở lại Zalo ngay khi lượt đăng ký được trả lời. Trả lời trong vài mili giây thì lệnh mở đó cắt ngang `about:blank`: đăng xuất báo `ERR_ABORTED` và cookie phiên còn nguyên (đo trên Electron thật 30/11/2026: 18/30 lần). Khoảng cách này hiện chỉ do lượt đọc DB tạo ra. Khe còn lại: lượt đăng ký vừa được trả lời ngay trước khi `about:blank` bắt đầu tải; với dòng tiến trình dồn dập (16 dòng mỗi giây) 1/360 lần bước về trang trống bị cắt ngang kiểu này (trước bản sửa là 7/120), nay bước đó mở lại (mục Đăng xuất).
- Giữ lượt đăng ký lại ở trang và lời gọi `webRuntime.attach` ở mọi lượt: đó là đường bật lại CDP khi CDP bị ngắt hoặc tab sập, và gắn lại tab sau `clearAll` giữa phiên (mất gói, chuyển giao runtime).
- Lần gắn mà đọc tài khoản lỗi hoặc tài khoản không hợp lệ thì tab bị gỡ khỏi sổ như trước. Lượt đăng ký lại của tab đang gắn không đọc nên lỗi DB lúc đó không gỡ tab.
- Tài khoản bị xoá, mất gói hoặc đổi loại ở nơi khác thì tab còn trong sổ tới khi trang tải lại danh sách tài khoản. Không bộ chạy nào dùng sổ này để kiểm quyền: bộ lập lịch đọc lại tài khoản mỗi lượt quét, engine nhận data ở DB, `ensureApi` đọc lại tài khoản trước lệnh Zalo.

Trước bản này (từ `d69df713`, 17/07/2026) lượt đăng ký nào cũng đọc `auto_accounts`: máy 46 tài khoản Zalo trình duyệt đang chạy chiến dịch gửi khoảng 80 lượt đọc mỗi giây (đo 30/11/2026).

## Đăng xuất

`logout` chạy ba bước: đưa tab về `about:blank` rồi xoá phiên (`clearForLogout`), ghi DB, mở lại trang đăng nhập (`loadLoginPage`). Đổi loại tài khoản (`clearForAccountTypeChange`) dùng chung bước đầu.

Cả hai lượt `loadURL` đều có thể bị Electron báo `errno` -3 (`code` trống hoặc `ERR_ABORTED`) dù trang cần mở vẫn mở được: lượt tải trước đã mở ra mà còn tải tiếp thì bị cắt, và lượt sau nhận nhầm lỗi đó. `ConfirmModal` không bắt lỗi nên lệnh hỏng là khách không thấy thông báo nào.

- **Về trang trống (`loadBlankPage`)**: tab còn đang tải lúc bấm đăng xuất thì lượt này báo -3. Trước bản sửa lệnh dừng ở đó, phiên chưa xoá, khách tưởng đã đăng xuất. Giờ mở lại tối đa 3 lần, vẫn hỏng thì báo lỗi và không xoá khi trang còn sống.
  - Không gọi `loadURL` lần nữa ngay trong `catch`: lời hứa bị từ chối bên trong sự kiện điều hướng của Chromium, mở tiếp tại chỗ làm sập cả app (SIGSEGV ở `CrBrowserMain`, 4/8 lần chạy 30 lượt vừa tải vừa có dòng tiến trình). Phải ra khỏi sự kiện bằng `setTimeout(0)`; sau đó 0/360 lượt.
  - Không chờ lâu hơn: trang Trình duyệt tự mở lại Zalo ngay khi lượt đăng ký ở trang trống được trả lời, chờ 25 ms thì DB trả lời trong 20 ms trở xuống làm hỏng 19–29/30 lượt.
- **Mở lại trang đăng nhập (`loadLoginPage`)**: chỉ để hiện trang, phiên và DB đã xoá xong trước đó. Trang Trình duyệt cũng tự mở lại Zalo nên hai lượt hay đè nhau; bỏ qua đúng -3, lỗi khác (mạng, proxy) vẫn ném. Giữ lượt mở này: nó chắc chắn chạy sau khi xoá xong, còn lượt của trang có thể bắt đầu khi đang xoá.

Đo 30/11/2026 trên trang Zalo thật lúc chưa đăng nhập: mở lại trang đăng nhập hỏng 38/80 lần đăng xuất, đăng xuất lúc tab đang tải sót phiên 4/40, đổi loại lúc tab đang tải sót phiên 8/25; sau bản sửa 0/182 ở mọi kiểu (đang tải, dòng tiến trình dồn dập, kho dữ liệu 40 MB, mạng chậm). Trang giả trả về tức thì không lộ các lỗi này: phải là trang đã mở mà còn đang tải tiếp.

## Kiểm chứng

`node scripts/zalo-web-session-recovery-smoke-test.cjs` chạy code service/check/poller với Electron/API/DB giả lập: dữ liệu đến muộn, mất bootstrap, reload một lần, retry thủ công, cookie mất/tạm thiếu khi navigation, CDP ngắt/crash, timeout headers/body, claim bận/thất bại, producer lỗi và giới hạn số request DB. Các ca hồi quy giữ claim/cleanup pending để kiểm tra Facebook và account Zalo khác vẫn được kiểm tra, đổi lifecycle không chạy producer cũ, API mới chỉ gọi profile một lần và chỉ trả lượt phục hồi sau thành công trọn vẹn. Không dùng tài khoản hay DB production.

Đăng ký lại tab và đăng xuất, thêm `--ref <git ref>` để chạy đối chứng trên mã khác:

- `node scripts/zalo-web-attach-smoke.cjs`: 29 ca trên dịch vụ và handler thật, tab và DB giả.
- `node scripts/zalo-web-attach-electron-smoke.cjs`: 12 bước trên Electron thật với trang Trình duyệt, webview, CDP và cookie thật (có đăng xuất, đăng xuất khi trang mở chậm, đăng xuất / đổi loại lúc tab đang tải kèm dòng tiến trình dồn dập, đổi loại); trang https cục bộ, không ra mạng, không đọc DB.

Chạy thêm hai typecheck và production build. Khi kiểm tra với tài khoản thật: mở tab đang đăng nhập → Kiểm tra đăng nhập phải thành công; khi phải phục hồi chỉ reload một lần; đăng xuất thật không được tự báo đã đăng nhập; tài khoản đang chạy tác vụ không bị reload nền.
