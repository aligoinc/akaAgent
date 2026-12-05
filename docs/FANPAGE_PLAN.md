# Phương án Fanpage: đăng một bài lên nhiều Page

**Bản 3, 04/12/2026, anh đã chốt mọi câu ở mục 11. Đã code ngày 04/12 theo yêu cầu ("Đồng ý thực thi") trên nhánh `claude/determined-carson-tqcgj5`, chưa merge, chưa apply V719, chưa build Desktop, chưa thử thật T1 / T2 (mục 10); tình trạng ở mục 0. Chưa đổi gì trên production.** Số đo là đọc chỉ đọc trên akachat ngày 04/12/2026
(câu SQL ở mục 13). Tài liệu Facebook đọc cùng ngày (Graph API v27.0).
Bản thiết kế bản 3 (4 màn: form chia Page theo nick + video / Reels, hộp "Chọn page" nhiều nick, các thông báo, tiến trình và lịch sử lúc
chạy), chưa duyệt: https://claude.ai/artifact/DVJFApskTRCAGkHA715TWw

Lịch sử:

- Bản 1 (04/12, anh: "Fanpage: tự nhắn tin qua Page, đăng một bài lên nhiều Page cùng lúc. Nghiên cứu phương án này"): đợt 1 trên Desktop
  (đăng nhiều Page + nhắn lại khách inbox nhiều Page), đợt 2 qua app Meta.
- Bản 2 (04/12): anh bỏ đợt 2 (app Meta) và phần inbox, đồng ý đợt 1, lịch đăng theo "Lịch chạy" hiện có; anh chốt cả 7 câu theo đề xuất
  ("Đồng ý theo đề xuất cả 7 câu, giữ inbox cũ"). Bản 2 đề xuất "chiến dịch gộp" (một chiến dịch khách thấy, bên dưới mỗi nick một chiến dịch con),
  có bản thiết kế 3 màn https://claude.ai/artifact/V8ivsbB7ycKypfRHoTajkD. Nội dung bản 2 ở commit `dbc12a5` của nhánh này.
- Bản 3 (04/12): anh chỉ ra form hiện tại đã cho chọn nhiều Page để đăng ("Cơ chế hiện tại đang cho phép chọn nhiều page để đăng rồi mà"), hỏi có cần
  làm nữa không; em đề xuất bỏ chiến dịch gộp, chỉ làm vài việc nhỏ; anh đồng ý ("Đồng ý - lên lại phương án theo hướng trên"), và yêu cầu
  "Đánh giá việc đăng video có dung lượng cao - chờ video tải lên để có thể đăng. Nghiên cứu và lên phương án". **Bỏ chiến dịch gộp; bản thiết kế
  3 màn của bản 2 không dùng nữa.**
- Chốt bản 3 (04/12, anh: "Giới hạn video 100 Mb là tối đa", "10 phút - mà video đang xử lý > ghi là video đang xử lý - facebook đang xử lý",
  "Reels > làm cùng đợt", "đồng ý còn lại", "bổ sung phương án"): video đăng fanpage tối đa 100 MB; chờ Facebook xử lý tối đa 10 phút, quá thì ghi
  "Facebook đang xử lý video"; Reels làm cùng đợt; các câu còn lại theo đề xuất. Phần bổ sung: mục 5.3–5.8, câu mới ở mục 11.2.

Loại chiến dịch "Nhắn tin khách inbox page" giữ nguyên, không sửa.

## 0. Tình trạng code (04/12/2026, anh: "Đồng ý thực thi")

Nhánh `claude/determined-carson-tqcgj5` của akaAgent. Chưa merge, chưa apply, chưa build. Mọi kiểm thử là cục bộ (Graph API giả, PostgreSQL cục bộ,
Chromium với IPC giả); **chưa đăng thật lên Facebook**, nên T1 / T2 ở mục 10 vẫn phải làm trên máy anh trước khi phát hành.

**DB: [V719](../migrations/migration_v719_engine_facebook_page_post_video.sql)** (chỉ dữ liệu, không nạp lại schema PostgREST; md5 tệp `330d93e2…`,
bản gỡ [rollback_v719](../migrations/rollback_v719_engine_facebook_page_post_video.sql) `2eb6057a…`; sinh bằng `node scripts/build-v719-sql.cjs`
từ `scripts/engine-v2-facebook/v719-page-post-tail.fragment.js`, kiểm md5 bản đang chạy ở `scripts/fixtures/engine-v2-facebook/v719-live-20261204.json`).
Sổ production 04/12 tới V716; V717 / V718 đã có ở nhánh khác (chưa apply), V719 chưa ai giữ. Kiểm lại sổ ngay trước khi apply.

- Block 2878 `[engine] fb_page_post_api` (md5 `e8e20974…` → `8b12083e…`). Block bộ cũ 2669 không đổi: máy khách chạy bản app cũ còn đọc nó
  (30 ngày tới 04/12: 548 lượt đăng fanpage / 6 tài khoản qua bộ chạy cũ, lượt cuối 23/11).
  - **Việc 3**: dùng lại mã Business khi trang chạy ngầm đang ở Business (không mở lại trang, không nghỉ 4 giây); mã hết hạn (190) thì mở lại một lần.
  - **Việc 1**: Facebook trả thông tin Page mà không kèm mã Page, hoặc trả lỗi (#100) mã phụ 33 → **FB58**
    `err_fb_page_not_managed` "Nick không quản lý Page này" (bước tiếp: "Chạy Page này bằng nick quản lý nó.").
  - **Việc 2, video thường**: tải theo phần `graph-video.facebook.com/{page}/videos` start → transfer (đoạn tệp đọc từ máy, không nạp cả tệp vào RAM)
    → finish `published=true`; dòng tiến trình "⏳ Đang tải video lên Page "…": N% (x/y MB)"; đoạn lỗi mạng thì gửi lại (nghỉ 2, 10, 30 giây),
    vẫn hỏng thì NET01 `not_committed` (data về hàng đợi; Facebook trả lỗi tạm thời 5xx / mã 1, 2 sau 3 lần thử cũng NET01); xong thì hỏi `GET /{video}?fields=status,permalink_url` tới 10 phút; lỗi xử lý → **FB59**
    `err_fb_page_video_failed`; quá 10 phút thì ghi "Facebook đang xử lý video" (bài đã gửi, data hoàn thành); video > 100 MB → **CFG22**
    `err_media_video_too_large` (tạm dừng chiến dịch, data giữ lại, như CFG20); kiểm tệp **trước mọi lời gọi Facebook**: video không còn trên máy
    → CFG20 `not_committed`, tệp rỗng → FB59 `not_committed`; Facebook trả đoạn kế tiếp sai (âm, lùi, vượt tệp) hoặc dừng nhận khi chưa đủ → FB59.
  - **Reels**: `/{page}/video_reels` start → `rupload.facebook.com` (gửi tiếp theo `bytes_transfered` khi đứt) → finish `video_state=PUBLISHED`;
    video sai quy cách → **FB60** `err_fb_page_reels_invalid`; đủ 30 Reels / Page / 24 giờ → **FB61** `err_fb_page_reels_daily_limit`.
  - Lỗi trước khi gửi bài trả `operationState: 'not_committed'` (bước 18 ghi dấu trước block, xem pitfall V690).
  - **Ảnh** (anh đồng ý 04/12): mất mạng / Facebook lỗi tạm thời (HTTP 5xx, mã 1, 2) khi mở trang Business, lấy mã Page, tải ảnh tạm thì gửi lại
    (nghỉ 2, 10, 30 giây), vẫn lỗi thì NET01 `not_committed` (data về hàng đợi, không tính lượt): "Đăng bài lên Page "…" bị gián đoạn vì mất mạng.
    Chưa đăng, Page này chạy lại sau." / "Facebook đang lỗi tạm thời khi nhận bài ở Page "…". …" / "Không mở được trang Facebook Business vì
    mất mạng. Chưa đăng lên Page "…", Page này chạy lại sau." Ba câu này chỉ nằm ở kết quả nội bộ (`auto_engine_outcomes.signal`), khách không thấy:
    chính sách NET01 của `fb_post_page` (id 497, V659) dùng câu riêng không chèn `{message}`, nên tiến trình hiện "⚠️ … "<Page>": Kết nối mạng bị gián
    đoạn, tạm ngưng tài khoản tới HH:MM DD/MM (NET01)" và ghi chú chiến dịch "⏳ Kết nối mạng bị gián đoạn, chạy tiếp lúc … (NET01)" (đọc production 04/12). Lỗi ở bước đăng bài (`/feed`) vẫn đóng "thất bại" như cũ (mạng
    rớt lúc đó có thể Facebook đã đăng, đăng lại dễ thành hai bài). Không lỗi thì ảnh gọi Facebook y bản đang chạy.
- 5 mã mới + chính sách (`fb_post_page`, nguồn `v719`), thêm vào `engine.error_watch.knownCodes`.
- Apply được trước khi phát hành Desktop: nhánh ảnh không lỗi chạy y bản cũ trên Desktop cũ (bài kiểm so từng lời gọi), ảnh lỗi trước bước đăng
  bài về hàng đợi trên mọi bản Desktop chạy engine, nhánh video chỉ chạy khi chiến dịch
  có video, mà form Desktop cũ chặn video ở chế độ API.

**Desktop** (cần build):
- `pageController.apiCall` gửi thân dạng `binary` / multipart từ **đoạn** tệp trên máy (`file` + `range`), `fileInfo` đọc dung lượng; `PageTrace` giữ
  "đang có thao tác" trong lúc tải lâu ([pageController.ts](../src/main/v2/runtime/pageController.ts), [pageTrace.ts](../src/main/engineAdapters/facebook/pageTrace.ts)).
- Bộ lập lịch bỏ chặn video ở đăng fanpage API, truyền media + `postAsReels`.
- **Tài khoản bật "Chạy ngẫu nhiên" cũng đăng được video / Reels** (anh: "Làm đi" 04/12). Tài khoản này chạy bộ chạy cũ; bộ chạy cũ trên bản
  Desktop mới, khi đăng fanpage bằng API, chạy bản "[engine]" của workflow (326: bản chép 1:1 của workflow 226, các block khác cùng md5, chỉ
  khác block 2878) nên dùng đúng code đăng fanpage mới (`selectLegacyRunWorkflow` trong [campaignScheduler.ts](../src/main/services/campaignScheduler.ts),
  luật ở `resolveLegacyPagePostWorkflow` của [facebookPagePost.ts](../src/shared/facebookPagePost.ts)). Không dùng khi: đăng trên giao diện,
  nhân viên bật workflow test, engine Facebook đang tắt cho phiên (tắt khẩn cấp thì bộ chạy cũ về hẳn block cũ), chưa đọc được danh mục
  engine. Lượt còn chạy workflow cũ mà bài có video thì báo câu có sẵn "Chưa tải được workflow chạy chiến dịch này, vui lòng thử lại sau"
  (không còn câu "Tắt Chạy ngẫu nhiên…"). Bộ chạy cũ đọc `auto_error`, không đọc chính sách của engine, nên V719 khai thêm cột cho 5 mã
  mới: FB58–FB61 `detail_mode = 'inherit'` (dòng "thất bại", không tính lượt, không cộng chuỗi, chạy tiếp Page khác), CFG22
  `update_status_campaign = 'tạm dừng'` kèm `noti_campaign` (cùng câu với ghi chú dừng của engine). Khác engine ở ba chỗ, đều chỉ với tài khoản
  "Chạy ngẫu nhiên": mất mạng / Facebook lỗi tạm thời (NET01) thì Page đó ghi "lỗi" và đóng cho lượt này, không tự đăng lại (bộ chạy cũ
  không trả data về hàng đợi; đổi dòng NET01 dùng chung thì ảnh hưởng mọi nơi, không làm); FB61 đóng Page thay vì hẹn lại sau 24 giờ;
  CFG22 ghi thêm một dòng "lỗi" cho Page đang chạy rồi mới tạm dừng. Đo 04/12: 1 / 1.783 tài khoản Facebook bật "Chạy ngẫu nhiên", tài khoản
  đó không có chiến dịch đăng fanpage.
- Form ([CampaignFormModal.tsx](../src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx), form Agent chỉ phần lưu):
  - chế độ API nhận nhiều ảnh **hoặc** đúng 1 video ([pagePostMedia.ts](../src/renderer/src/components/CampaignPanels/pagePostMedia.ts)); thêm ảnh lẫn video thì hỏi
    "Mỗi bài chỉ 1 video, không kèm ảnh" (Dùng video / Giữ ảnh); video > 100 MB bị chặn khi chọn;
  - ô "Đăng dạng Reels (mỗi bài 1 video)", đọc thời lượng / kích thước video trên máy, chặn video Facebook chắc chắn từ chối;
  - chọn ≥ 2 nick thì "Chọn page" mở hộp mới [PagePickerModal](../src/renderer/src/components/CampaignPanels/PagePickerModal.tsx): Page của mọi nick, nhóm theo nick,
    Page nhiều nick cùng quản lý chỉ hiện ở nick đứng trước, nick chưa có danh sách có nút "Lấy danh sách Page";
  - bảng data có cột "Đăng bằng nick" + dòng tóm tắt; lưu thì mỗi nick chỉ nhận Page nó quản lý
    ([pagePostAssignment.ts](../src/renderer/src/components/CampaignPanels/pagePostAssignment.ts)); Page không thuộc nick nào / nick không có Page thì hỏi
    trước khi bỏ; nick chưa có danh sách Page hoặc đọc lỗi thì không lưu (tránh mất Page); "Chia đều data" không áp cho đăng fanpage.

**Kiểm (04/12, đều đạt):** `CHAT_REPO=<thư mục có pg> LC_ALL=C node scripts/engine-v2-facebook/v719-smoke.cjs` 23/23 (code block thật trên Graph giả:
ảnh như bản cũ, dùng lại mã, 190, FB58, video theo phần đúng từng byte + %, đoạn rớt, NET01, FB59, quá 10 phút, CFG22, Reels, FB60 / FB61; migration +
bản gỡ trên PG cục bộ), `node scripts/fanpage-form-logic-smoke.cjs` 9/9, `FANPAGE_UI_CHROMIUM=<Chrome> node scripts/run-fanpage-form-ui-smoke.cjs` 6/6
(form thật: hộp chọn Page 2 nick, cột "Đăng bằng nick", lưu ra 2 chiến dịch đúng Page, hỏi khi nick không có Page, Reels, ảnh + video, 100 MB),
`desktop-fb-smoke.cjs` 123/123, `page-trace-smoke.cjs` 6/6, hai typecheck, `electron-vite build`.

**Kiểm thử lặp (04/12, anh: "Kiểm thử cả trên giao diện và data … ít nhất 3 vòng không còn vấn đề"):** bộ `scripts/fanpage-fuzz/`, một vòng =
`CHAT_REPO=<thư mục có pg> FANPAGE_UI_CHROMIUM=<Chrome> [FUZZ_SCALE=3] bash scripts/fanpage-fuzz/round.sh <hạt giống> [<mẫu thật ngoài repo>]`, bốn tầng
cùng hạt giống: logic form (`logic-fuzz.cjs`, 3.000 ca: chia Page so mô hình độc lập, data thật + dữ liệu sai cố ý: link Page, mã có khoảng trắng,
danh sách Page rỗng / lỗi / dạng lạ, dòng trùng), block thật trên Facebook giả (`block-fuzz.cjs`, 160 ca: mất mạng từng lời gọi, lỗi Graph thật
lấy từ lịch sử production, đoạn kế tiếp sai, tệp mất / rỗng / > 100 MB, nhánh ảnh so từng lời gọi với bản đang chạy), bộ lập lịch Desktop thật +
PG cục bộ có V719 + Facebook giả nhiều Page (`scheduler-fuzz.cjs`, 12 chiến dịch, nhiều lượt: không đăng trùng, data về hàng đợi đúng, không lộ mã),
form thật trên Chromium (`ui-fuzz.cjs`, 10 ca: nhiều nick, Page dùng chung, nick lỗi / chưa có danh sách, so chiến dịch tạo ra với mô hình).
Mẫu thật lấy chỉ đọc (mẫu 1: 663 chiến dịch / 265 Page / 37 nick; mẫu 2 lấy ngẫu nhiên lại 04/12: 154 Page / 53 nick / 21 chiến dịch), để ngoài repo.
15 vòng, ba vòng cuối (13, 14, 15; vòng 14 và 15 số ca gấp 3) sạch liền. Lỗi tìm ra và đã sửa:
- block: video > 100 MB gặp lỗi mạng lúc lấy mã Page thì không ra CFG22 (kiểm dung lượng sau lời gọi đầu) → kiểm tệp trước mọi lời gọi; video
  không còn trên máy ném lỗi "file not found" (đóng data, không rõ đã gửi) → CFG20 `not_committed`; tệp rỗng, Facebook trả đoạn kế tiếp sai / dừng
  nhận giữa chừng thì đọc ngoài tệp hoặc báo nhầm mất mạng → FB59; lỗi tạm thời của Facebook sau 3 lần thử thành FB59 (đóng data) → NET01 về hàng đợi;
- form: data thật có link Page (`facebook.com/<tên>`, `profile.php?id=`, `m.` / `web.`, `?ref=`) không khớp danh sách Page nên bị coi là Page không
  thuộc nick nào → so khớp theo mã hoặc tên trong link (`normalizePageUid`, `pageContactKeys`; dòng data giữ nguyên chữ khách nhập); một nick thì
  không chia (trước đó bị chặn khi nick chưa lấy danh sách Page, khác bản đang chạy); Page nhập trùng bị nêu hai lần trong câu hỏi; câu cho nhiều
  nick không có Page; hộp chọn Page báo "chưa có danh sách Page" khi đọc danh sách lỗi → câu "Không đọc được danh sách Page của nick này." + nút "Thử lại".
- bài kiểm: vòng 12 bộ lập lịch báo Page mất mạng một lần chưa đăng, là đúng thiết kế (data NET01 về hàng đợi được nhận lại đầu tiên nên Page mất mạng
  mãi làm chiến dịch dừng sau 4 lần liền trước khi Page kia tới lượt), sửa kỳ vọng của bài kiểm.
Nhánh **ảnh** (đổi sau 3 vòng trên): anh chọn "Giữ như cũ" rồi hỏi lại ý em, em đề xuất và anh đồng ý 04/12: lỗi trước bước đăng bài về hàng đợi,
bước đăng bài giữ đóng. Số đo 90 ngày tới 04/12 (chỉ đọc): 2.122 lượt đăng ảnh thành công, 14 lượt đóng "thất bại" vì mạng / Facebook lỗi tạm thời
(12 tính lượt), 10 lượt lỗi trước bước đăng bài (mở Business 2, lấy mã Page 2, tải ảnh tạm 6) nay về hàng đợi, 4 lượt ở bước đăng bài giữ như cũ.
Mọi bản Desktop chạy engine (≥ 9.9.0) đều hiểu "chưa gửi" (`milestoneOutcomes.ts` `phaseOf`, đã kiểm ở các bản đã phát hành), nên có hiệu lực ngay
khi apply V719. Bài kiểm thêm: nhóm "ảnh: mất mạng / Facebook lỗi tạm thời trước bước đăng bài…" của `v719-smoke.cjs`, bất biến ảnh ở `block-fuzz.cjs`
(lỗi tạm thời trước bước đăng bài không được đóng "thất bại", NET01 không được sau bước đăng bài, gửi lại ≤ 3 lần, mở Business lỗi; thử bản cố tình
giữ hành vi cũ thì bộ kiểm bắt được), ảnh mất mạng ở `scheduler-fuzz.cjs` phải về hàng đợi rồi đăng đúng một lần. Vòng 16, 17, 18 (gấp 3 số ca) sạch liền.

Kiểm thử lại 04/12/2026 chiều (anh: "Kiểm thử"), không phải sửa gì:
- production (chỉ đọc, 07:5x UTC): sổ chưa có V719 (mới nhất `migration_v716`), block 2878 / 2669 vẫn `e8e20974…`, bước 18 như bản đọc,
  FB58–FB61 / CFG22 chưa có; chỉ nhánh này giữ số V719 (nhánh khác có V717, V718, V722) ⇒ V719 vẫn apply được nguyên văn;
- hai typecheck, `electron-vite build`, `v719-smoke` 23/23, logic form 9/9, giao diện form 6/6, `desktop-fb-smoke` 123/123;
- mẫu thật mới (chỉ đọc, ngoài repo): 70 nhân viên có từ 2 nick Facebook, 326 Page (có nhóm 3 nick dùng chung khoảng 40 Page,
  12 Page đã xoá), 6 chiến dịch đăng fanpage thật + 66 chiến dịch dựng từ Page thật, 90 nội dung bài 30 ngày;
  vòng 19, 20, 21 (gấp 3 số ca: mỗi vòng 9.000 ca logic, 480 lượt block, 36 chiến dịch qua bộ lập lịch, 30 lượt form) sạch liền.

Kiểm thử lại 04/12/2026 tối, sau khi cho tài khoản "Chạy ngẫu nhiên" đăng video (anh: "Làm đi"):
- V719 sinh lại (md5 tệp `330d93e2…`; code block 2878 và bản gỡ không đổi), `v719-smoke` 23/23 (thêm kiểm cột bộ chạy cũ của 5 mã mới);
- bài mới `node scripts/fanpage-legacy-runner-smoke.cjs` 11/11: luật chọn workflow, bộ lập lịch thật chọn bản engine khi đủ điều kiện và báo lỗi
  khi không lấy được, kết quả từng mã (FB58–FB61, CFG22, CFG20, NET01) qua đúng code nhận kết quả của bộ chạy cũ
  ([legacy-contract.cjs](../scripts/fanpage-fuzz/legacy-contract.cjs)); tầng block của bộ kiểm thử lặp nay kiểm thêm mọi kết quả lỗi của block
  theo hợp đồng bộ chạy cũ (thử bỏ cột `detail_mode` của mã mới thì bộ kiểm bắt được);
- hai typecheck, `electron-vite build`, logic form 9/9, giao diện form 6/6, `desktop-fb-smoke` 123/123;
- vòng 22, 23, 24 (gấp 3 số ca, mẫu thật của buổi chiều) sạch liền.
- **Chưa chạy được ở máy thử:** trọn đường của bộ chạy cũ (nhận lượt → workflow 326 → ghi kết quả → áp `auto_error`) với Facebook; các bài trên
  kiểm từng khâu. Vì vậy thêm ca thử thật T1g (mục 10).

Kiểm thử lại 05/12/2026 sau khi gộp `dev_3` mới (anh: "rà soát rồi giả lập test hoặc test lại xem đã ổn chưa? có code mới rồi đó"), không phải sửa gì:
- gộp 89 commit của `dev_3` (bản 11.3.0; biến Tên / Họ / Tên đệm, ngày mới chạy tiếp lúc X + V722, đồng bộ Nhóm data có ngày kết thúc + V723,
  báo lỗi file data, V717 / V718 / V724); chỉ xung đột ở CLAUDE.md; code mới không đụng phần fanpage (chỉ đổi nhãn cột "ID Page Facebook",
  tắt tiếng cửa sổ ẩn). Biến Tên / Họ cũng được điền trong bài đăng fanpage (tách từ tên Page, như `#{FULL_NAME}` hôm nay), form đăng bài
  không có nút chèn ba biến này (đúng thiết kế của tính năng đó);
- production (chỉ đọc): sổ chưa có V719 / V720 / V721 (mới nhất V722–V724), block 2878 / 2669 vẫn `e8e20974…`, bước 18 như bản đọc, mã FB lớn nhất
  FB57, CFG lớn nhất CFG21, FB58–FB61 / CFG22 chưa có, chính sách NET01 / CFG20 của `fb_post_page` y hệt bản đã đọc ⇒ V719 vẫn apply được nguyên văn
  (`node scripts/build-v719-sql.cjs --check` khớp);
- hai typecheck, `electron-vite build`, `v719-smoke` 23/23, `fanpage-legacy-runner-smoke` 11/11, logic form 9/9, giao diện form 6/6,
  `desktop-fb-smoke` 123/123; bài của `dev_3` chạy trên code đã gộp: giờ chạy tiếp 4/4 + giao diện 5 ca, sửa lịch 13/13, tách tên 255 ca,
  chuyển về danh tính ban đầu đạt, form đồng bộ Nhóm data 9 ca;
- mẫu thật mới (chỉ đọc, ngoài repo): 70 nhân viên có từ 2 nick Facebook, 401 Page (45 nick có Page), 12 chiến dịch đăng fanpage thật + 117 dựng
  từ Page thật, 90 nội dung bài 30 ngày; vòng 25, 26, 27 (gấp 3 số ca) sạch liền.

**Còn lại, theo thứ tự:** thử thật T1 / T2 trên máy anh (bản Desktop dựng từ nhánh) → apply V719 (chỉ dữ liệu) → build Desktop. Mọi bước đều chờ anh bảo.

## 1. Tóm tắt

- Một nick đăng một bài lên nhiều Page **đã có**: chọn nick, bấm "Chọn page", chọn nhiều Page, mỗi Page là một dòng data. Không làm lại.
- Bỏ "chiến dịch gộp" (bản 2): ít khách cần (6 tổ chức đăng fanpage trong 30 ngày, 2 tổ chức dùng nhiều nick), tốn công nhất, khách đang tự tạo mỗi nick
  một chiến dịch và vẫn chạy được.
- Làm 3 việc:
  1. **Sửa lỗi chọn nhiều nick**: mỗi nick chỉ nhận đúng các Page nó quản lý (hôm nay nick nào cũng nhận cả danh sách, gặp Page không phải của mình thì
     Facebook báo thiếu quyền). Desktop, cần build. Kèm câu lỗi riêng "Nick không quản lý Page này" (chỉ sửa code trong DB, có hiệu lực ngay).
  2. **Đăng video và Reels lên Page (tối đa 100 MB)**: tải video lên Facebook theo từng phần, tải xong mới đăng, chờ Facebook xử lý tối đa 10 phút
     rồi báo kết quả; quá 10 phút ghi "Facebook đang xử lý video". Phải thử thật trước (mục 10). Desktop (build) + code trong DB.
  3. **Đăng nhanh hơn**: dùng lại mã Business đã lấy cho các Page sau của cùng nick, bớt ~10–15 giây mỗi Page. Chỉ sửa code trong DB.
- Để sau: hạn mức tính theo Page.

## 2. Hiện trạng

### 2.1 Cách chạy

Workflow engine 326, block `[engine] fb_page_post_api` (2878, đọc từ `auto_blocks` mỗi lượt; bản bộ cũ 2669 cùng code):

- Data của chiến dịch là danh sách Page (`uid` = Page ID). Mỗi Page là một data, chạy lần lượt, nghỉ theo "Nghỉ giữa 2 lần".
- Chế độ "API" (mặc định, 100% chiến dịch đang dùng): mở `business.facebook.com/content_management`, nghỉ 4 giây, đọc mã Business (`EAAG…`) trong mã
  trang, đổi sang mã của Page (`GET /{page}?fields=access_token`), tải ảnh lên `/{page}/photos` (chưa công bố), rồi đăng `/{page}/feed`.
  Làm lại cả chuỗi cho **từng Page**, kể cả mở lại trang Business và nghỉ 4 giây.
- Chỉ đăng được ảnh: form chỉ cho chọn ảnh ở chế độ API (`mainMediaSelectionMode` trong `CampaignFormModal.tsx`), bộ chạy Desktop chặn thêm một lần
  ("Đăng fanpage bằng API hiện chỉ hỗ trợ ảnh", `prepareSelectedCampaignContent` trong `campaignScheduler.ts`).
- Chế độ "giao diện" (đổi danh tính nick sang Page rồi đăng như người dùng, có video): 30 ngày **0 chiến dịch**.
- Chọn nhiều nick trong form: lưu thành nhiều chiến dịch rời, mặc định "dùng chung data" nên **mỗi nick nhận cả danh sách Page**, kể cả Page nó không
  quản lý. Nút "Chọn page" chỉ mở danh sách Page của nick đầu tiên đã chọn (`initialAccountId = formData.accountIds[0]`), dòng data không ghi nick.
  90 ngày: 31/980 dòng data (13/507 chiến dịch) là Page không có trong danh sách Page của nick chạy; Facebook trả "missing permissions".
- Bước 18 trong `auto_engine_block_steps` (block 2878, `commit_level` 1, `send_ops` rỗng): engine ghi dấu "đang gửi" **trước** khi block chạy, nên mọi lỗi
  trong block đều bị coi là "không rõ đã gửi" và data bị đóng, không chạy lại (trừ khi block tự trả `operationState: 'not_committed'`, cách V690 đã làm
  cho hộp thư Page).

### 2.2 Số đo đăng fanpage

| | |
|---|---|
| Chiến dịch chạy trong 30 ngày | 219, **6 tổ chức**, 8 nick (90 ngày: 19 tổ chức; từ trước tới nay 28) |
| Ba tổ chức chiếm 98% | 813: 107 chiến dịch, 1,1 Page / chiến dịch · 2303: 90 chiến dịch, 2,4 Page · 238: 19 chiến dịch, 4,5 Page |
| Page mỗi chiến dịch | trung vị 2, tối đa 5 |
| Kết quả 30 ngày | 1.419 lượt: 94,7% thành công, 61 lỗi, 14 thất bại |
| Lỗi chính (5 ngày) | ~42 / ~45 lượt lỗi là "Facebook đang yêu cầu nhập mã xác minh" (không lấy được mã Business) |
| Thời gian | ~20 giây mỗi Page + nghỉ (khoảng cách hai Page liền nhau trung vị 50 giây khi nghỉ 30 giây) |
| Cùng nội dung, nhiều nick (90 ngày) | 35 nội dung đăng bằng từ 2 nick trở lên, khách tạo tay từng chiến dịch. Tổ chức 813: 3 nick / 318 chiến dịch; 238: 3 nick / 64 |

### 2.3 Page khách quản lý

1.239 Page ở 142 tổ chức; 28 tổ chức có từ 10 Page. Mỗi nick: trung vị 3 Page, p90 18, tối đa 112. 213 Page (17%) do từ 2 nick trở lên cùng quản lý.

### 2.4 Khách hỏi (tin hỗ trợ 90 ngày, `message_gom`)

- "A chỉ dùng 2 tài khoản fb thôi. Nhưng nhiều fanpage." (27/11) · "chạy nhiều page trong 1 tk… tầm 15-20 page" (27/10)
- "Anh đang cần đăng nhiều bài (hình & video) lên hàng loạt fanpage & có lịch đăng cho tất cả các page đó." (19/10)

### 2.5 Video khách đang dùng (chiến dịch Facebook có chạy hoặc tạo trong 90 ngày)

| Loại | Chiến dịch có video | Tổ chức | Số video | Trung vị | p90 | Lớn nhất | > 25 MB | > 100 MB |
|---|---|---|---|---|---|---|---|---|
| Đăng bài vào group | 456 | 42 | 543 | 6,5 MB | 14,7 MB | 162 MB | 25 | 3 |
| Đăng trang cá nhân | 15 | 4 | 70 | 11,1 MB | 12,6 MB | 50 MB | 1 | 0 |
| Đăng bài fanpage | 0 (bị chặn) | | | | | | | |

- Giới hạn 100 MB anh chốt (mục 5.3) chỉ áp cho đăng fanpage; theo số đo này 540/543 video đăng group và mọi video đăng trang cá nhân dưới 100 MB.
- 92% video đăng group chỉ có tệp trên máy khách (44/543 có bản trên kho). Thư viện media giới hạn video 25 MB (`MEDIA_FILE_MAX_SIZE_BYTES`), còn chọn
  thẳng tệp trên máy cho bài đăng Facebook thì **không giới hạn dung lượng** (`localCampaignMedia.ts`, `unlimitedPostVideo`). Vậy video lớn luôn nằm
  trên máy khách, Desktop phải tự tải lên.
- Đăng group có video (2 ngày tới 04/12, theo video lớn nhất của chiến dịch): video ≤ 10 MB 35 chiến dịch, 10–25 MB 4, > 25 MB 2. Lỗi tải tệp của Facebook
  ("Không thể tải file", FB49) chỉ 3 lượt, đều video ≤ 10 MB. Chưa thấy lỗi nào theo dung lượng video.

## 3. Phạm vi bản 3

Làm: việc 1 (mục 4), việc 2 (mục 5), việc 3 (mục 6). Để sau: hạn mức theo Page (mục 7). Không làm: chiến dịch gộp (mục 12), app Meta / API chính thức,
mọi thay đổi về inbox Page, hẹn giờ trên Facebook (`scheduled_publish_time`), nội dung riêng cho từng Page, Instagram.

## 4. Việc 1: sửa chọn nhiều nick

**Desktop (cần build):**

- Khi đã chọn nhiều nick, "Chọn page" liệt kê Page của **mọi nick đã chọn**, có ghi nick bên cạnh từng Page (hôm nay chỉ Page của nick đầu tiên).
- Lúc lưu, mỗi nick chỉ nhận các Page nó quản lý (theo danh sách Page đã quét, `auto_account_contacts` `contact_type = 'page'`):
  - Page do nhiều nick đã chọn cùng quản lý: giao cho nick đầu tiên trong danh sách nick đã chọn (giữ cách anh chốt ở bản 2), không đăng hai lần.
  - Page không nick nào đã chọn quản lý: hỏi trước khi lưu ("3 Page không thuộc nick nào đã chọn sẽ bị bỏ ra. Tiếp tục?").
  - Form hiện dòng tóm tắt "Ngọc Anh: 12 Page · Minh Hà: 6 Page".
- Vẫn lưu thành mỗi nick một chiến dịch rời như hôm nay; danh sách, chi tiết, thao tác không đổi.
- Chiến dịch đã tạo sai từ trước giữ nguyên tới khi khách mở ra sửa và lưu lại.

**Code trong DB (block 2878, có hiệu lực ngay với mọi bản app chạy engine):** lấy mã Page bị Facebook từ chối vì nick không quản lý Page thì báo câu
riêng "Nick này không quản lý Page "<tên>"" bằng mã lỗi mới (thất bại, không tính lượt, không cộng chuỗi lỗi, chạy tiếp Page khác), thay cho câu
"missing permissions" hiện nay. Cần một dòng chính sách lỗi mới (migration chỉ dữ liệu).

## 5. Việc 2: đăng video và Reels lên Page (tối đa 100 MB)

### 5.1 Vì sao hôm nay chưa làm được

1. Block 2878 chỉ có nhánh ảnh (`/{page}/photos` + `attached_media`).
2. Form và bộ chạy Desktop chặn video ở chế độ API (mục 2.1).
3. Cách gửi tệp hiện có (`page.apiCall` kiểu multipart, `pageController.ts`) đọc cả tệp vào bộ nhớ rồi gửi một lần, không gửi được một đoạn tệp: mất mạng
   giữa chừng là gửi lại từ đầu, không có phần trăm. Với giới hạn 100 MB (mục 5.3) bộ nhớ không còn là vấn đề.
4. Tệp trên kho được tải về máy bằng `downloadCampaignMediaUrl`: cả tệp vào bộ nhớ, hạn 60 giây. Video trên kho tối đa 25 MB (giới hạn thư viện media) nên
   không cần đổi.
5. Mọi lỗi trong block hiện bị coi là "không rõ đã gửi" (mục 2.1): lỗi mạng lúc đang tải video lên sẽ đóng data thay vì chạy lại.

### 5.2 Facebook nhận video thế nào (Graph API v27.0, đọc 04/12/2026)

| Cách | Cách gọi | Ghi chú |
|---|---|---|
| Gửi một lần | `POST /{page}/videos` với `source` (tệp) hoặc `file_url` (Facebook tự tải từ link công khai) | Không tiếp tục được khi mất mạng |
| **Tải theo phần (đề xuất)** | `POST graph-video.facebook.com/{page}/videos`: `upload_phase=start` + `file_size` → nhận `upload_session_id`, `video_id`, `start_offset`, `end_offset`; lặp `upload_phase=transfer` gửi đoạn tệp (`video_file_chunk`) từ `start_offset` tới `end_offset` Facebook chỉ định; `upload_phase=finish` kèm nội dung bài (`description`) và `published` | Mỗi phần một lần gọi; mất mạng thì gửi lại phần đó |
| Tải một lần, dùng nhiều lần | `POST /{app-id}/uploads` (mã người dùng) → `POST upload:<phiên>` (header `file_offset`) → nhận mã tệp `h`; rồi `POST /{page}/videos` với `fbuploader_video_file_chunk=<h>` cho từng Page | Hỏi `GET upload:<phiên>` để biết đã nhận tới đâu. Chưa biết mã Business dùng được không |
| rupload (tài liệu chỉ ghi cho Reels) | `POST rupload.facebook.com/video-upload/v27.0/{video-id}`, header `Authorization: OAuth`, `offset`, `file_size` | Hỏi `status.uploading_phase.bytes_transfered` để tiếp tục |

- Theo dõi xử lý: `GET /{video-id}?fields=status`. `video_status`: `uploading`, `upload_complete`, `processing`, `ready`, `error`, `upload_failed`,
  `expired`; kèm `uploading_phase` (`bytes_transfered`), `processing_phase` (`status`, `error.message`), `publishing_phase` (`publish_status`:
  `published` / `draft` / `scheduled` / `error`).
- Tài liệu hiện tại **không ghi** giới hạn dung lượng / thời lượng của video thường đăng qua API, không ghi thời gian xử lý, và không ghi rõ đăng với
  `published=true` thì bài có tự hiện khi xử lý xong hay không. Phải đo ở T1.
- Lỗi đã ghi: 382 tệp quá nhỏ, 389 không tải được từ link, 6000 / 6001 lỗi tải video, 368 bị coi là lạm dụng; lỗi xử lý ví dụ "Video must have a minimum
  resolution of 540p".
- Quyền: `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`, mã Page. Mã Page lấy từ mã Business đang dùng cho ảnh; chưa thử với video.
- Reels (`/{page}/video_reels`): video dọc 9:16, 3–90 giây, tối thiểu 540×960, 24–60 khung hình / giây; tối đa **30 Reels đăng qua API mỗi Page trong
  24 giờ**.
- Một bài đăng qua API là **nhiều ảnh hoặc đúng 1 video**, không trộn ảnh với video (`attached_media` chỉ nhận ảnh).

### 5.3 Giới hạn 100 MB (anh chốt)

- Chỉ áp cho đăng fanpage (video thường và Reels). Đăng group / trang cá nhân giữ nguyên. Theo số đo mục 2.5, 540/543 video đăng group và mọi video đăng
  trang cá nhân đều dưới 100 MB.
- Form: chọn video trên 100 MB thì báo "Video "<tên>" nặng <x> MB. Video đăng fanpage tối đa 100 MB." và không thêm vào bài. Kiểm cả khi sửa, nhân bản
  chiến dịch.
- Bộ chạy: trước khi tải lên, đọc lại dung lượng tệp trên máy (tệp có thể bị thay sau khi chọn). Trên 100 MB thì tạm dừng chiến dịch như lỗi tệp hiện nay
  (CFG01 / CFG20), cùng câu trên, data giữ lại. Mã lỗi mới.
- Số 100 MB là một hằng dùng chung cho form và bộ chạy (`src/shared`); đổi số phải build Desktop.
- Với 100 MB, đọc cả tệp vào bộ nhớ không còn là vấn đề; vẫn tải theo phần để mất mạng thì gửi tiếp được và có phần trăm cho khách xem.

### 5.4 Luồng đăng video thường: tải lên xong mới đăng

Với mỗi Page, block 2878 chạy nhánh video khi bài có video:

1. Lấy mã Business → mã Page như nhánh ảnh (dùng lại mã Business theo việc 3).
2. **Tải video lên theo phần** (`graph-video.facebook.com/{page}/videos`): `start` gửi dung lượng tệp, rồi `transfer` từng đoạn đúng khoảng Facebook chỉ định,
   đọc thẳng từ tệp trên máy. Một đoạn lỗi mạng thì gửi lại đoạn đó tối đa 3 lần (sau 2, 10, 30 giây). Vẫn hỏng thì data về hàng đợi, không tính lượt
   (chưa có gì được đăng), báo như lỗi mạng hiện nay (NET01).
3. **Đăng** (`finish`, kèm nội dung bài ở `description`, `published=true`). Đây là mốc "đã gửi": từ đây không đăng lại data này. Mọi lỗi trước mốc này
   block trả `operationState: 'not_committed'` để data về hàng đợi (bước 18 ghi dấu "đang gửi" trước khi block chạy, mục 2.1).
4. **Chờ Facebook xử lý tối đa 10 phút** (anh chốt). Hỏi `GET /{video-id}?fields=status` 10 giây một lần:
   - đã đăng (`publish_status = published`) → ✅ "Đăng video thành công lên Page "<tên>"" kèm link bài;
   - Facebook báo lỗi xử lý → ❌ câu của Facebook (ví dụ độ phân giải thấp): thất bại, không đăng lại (lỗi nằm ở tệp), không tính lượt (anh chốt);
   - quá 10 phút vẫn đang xử lý → ⏳ "Đã tải video lên Page "<tên>", Facebook đang xử lý video" (anh chốt), chạy tiếp Page sau. Trạng thái dòng lịch sử
     ở câu 11.2.1. Facebook tự đăng khi xử lý xong nếu T1b xác nhận; nếu không tự đăng thì báo lại anh trước khi code.
5. Tiến trình cho khách: "⏳ Đang tải video lên Page "<tên>": 50% (50/100 MB)" mỗi 25%, "⏳ Facebook đang xử lý video ở Page "<tên>"" khi đã tải xong.
6. Nhiều Page cùng một video: mỗi Page tải lại (10 Page × 100 MB ≈ 7 phút tải ở 20 Mbit/s). "Tải một lần, đăng nhiều Page" (`/{app-id}/uploads`) chỉ thử ở
   T1d, không bắt buộc.

Bộ canh block treo của engine (10 phút không có thao tác) không cắt luồng này: mỗi đoạn tải lên và mỗi lần hỏi trạng thái đều tính là thao tác.

### 5.5 Luồng đăng Reels (anh chốt làm cùng đợt)

- **Form:** ô "Đăng dạng Reels" cho đăng fanpage chế độ API, như đăng trang cá nhân: mỗi bài đúng 1 video, không ảnh, tối đa 100 MB. Lúc chọn video, form đọc
  thời lượng và kích thước khung hình bằng thẻ video của app (không gửi tệp đi đâu) rồi chặn video Facebook sẽ từ chối: dưới 3 giây hoặc trên 90 giây,
  nhỏ hơn 540×960, khung hình ngoài khoảng 16:9 tới 9:16. Video không phải dọc 9:16 thì chỉ nhắc (Facebook nhận nhưng Reels hiển thị tốt nhất ở 9:16).
  Tốc độ khung hình (24–60) app không đọc được, để Facebook kiểm.
- **Bộ chạy (block 2878, nhánh Reels):**
  1. `POST /{page}/video_reels` với `upload_phase=start` → nhận `video_id`.
  2. Tải tệp lên `rupload.facebook.com/video-upload/v27.0/{video_id}` (header `Authorization: OAuth <mã Page>`, `offset`, `file_size`). Mất mạng thì hỏi
     `status.uploading_phase.bytes_transfered` rồi gửi tiếp từ đó, tối đa 3 lần; vẫn hỏng thì data về hàng đợi (NET01).
  3. `POST /{page}/video_reels` với `upload_phase=finish`, `video_state=PUBLISHED`, `description` = nội dung bài → mốc "đã gửi".
  4. Chờ xử lý tối đa 10 phút như video thường (mục 5.4 bước 4); câu thành công "Đăng Reels thành công lên Page "<tên>"".
- **Giới hạn của Facebook:** 30 Reels đăng qua API mỗi Page trong 24 giờ. Gặp giới hạn này: xử lý theo câu 11.2.2. Khách hiện đăng 1–5 Page mỗi chiến dịch,
  khó chạm.
- **Lỗi quy cách Reels Facebook trả** (1363040 tỉ lệ khung hình, 1363127 độ phân giải dưới 540×960, 1363128 thời lượng ngoài 3–90 giây, 1363129 tốc độ khung
  hình ngoài 24–60): đổi sang câu cho khách ("Reels cần video dọc, dài 3–90 giây…"), thất bại, không đăng lại, không tính lượt, như video lỗi khi xử lý.

### 5.6 Thời gian (video ≤ 100 MB)

- Tải lên: 100 MB ≈ 8 giây ở 100 Mbit/s, ≈ 40 giây ở 20 Mbit/s, ≈ 160 giây ở 5 Mbit/s. Video khách đang dùng (trung vị 6,5 MB) chỉ thêm vài giây mỗi Page.
- Cộng thời gian Facebook xử lý, chờ tối đa 10 phút. Trường hợp xấu nhất một Page ~13 phút; thường Facebook xử lý video ngắn trong vài chục giây (đo ở T1).

### 5.7 Form (tổng hợp)

- Chế độ API: mỗi bài nhiều ảnh, hoặc đúng 1 video (giới hạn của Facebook, không trộn ảnh với video); video tối đa 100 MB; ô "Đăng dạng Reels".
- Xoay media theo biến thể vẫn giữ quy tắc trên cho từng biến thể (nội dung nâng cao kiểm từng mục).
- Chế độ "giao diện" giữ nguyên.

### 5.8 Phần đổi

| Phần | Đổi gì |
|---|---|
| Desktop (build) | Form: video ở chế độ API, 100 MB, 1 video / bài, ô Reels + kiểm thời lượng / khung hình. Bộ chạy: bỏ chặn "chỉ hỗ trợ ảnh", kiểm lại 100 MB lúc chạy. `page.apiCall` gửi được một đoạn tệp (vị trí, độ dài), cả kiểu multipart (video thường) lẫn thân nhị phân (rupload của Reels) |
| Block 2878 (chỉ dữ liệu) | Nhánh video thường, nhánh Reels, `not_committed` trước mốc đăng, tiến trình phần trăm, chờ xử lý 10 phút |
| Chính sách lỗi (migration chỉ dữ liệu) | Mã mới: video trên 100 MB (tạm dừng chiến dịch, data giữ); Facebook không xử lý được video / Reels sai quy cách (thất bại, không tính lượt, không cộng chuỗi); Page đủ 30 Reels trong 24 giờ (câu 11.2.2). Lỗi mạng lúc tải lên dùng NET01 có sẵn |

Không cần đổi `downloadCampaignMediaUrl`: video trên kho bị thư viện media giới hạn 25 MB.

Bản app cũ không bao giờ gửi video vào block này (form và bộ chạy cũ đều chặn), nên áp block mới trước hay sau khi phát hành Desktop đều an toàn.

## 6. Việc 3: đăng nhanh hơn

Block 2878 (chỉ dữ liệu, có hiệu lực ngay): nếu trang chạy ngầm của nick đang ở `business.facebook.com` (Page trước của cùng nick vừa dùng) thì đọc lại
mã Business ngay trên trang, không mở lại trang, không nghỉ 4 giây; đọc không ra mới mở lại trang như cũ. Ước bớt ~10–15 giây mỗi Page từ Page thứ hai
(đo lại sau khi áp). Không đổi "Nghỉ giữa 2 lần" của khách; không đề xuất đăng mọi Page trong vài giây (cùng một bài lên nhiều Page cùng lúc dễ bị Facebook
coi là spam).

## 7. Việc 4 (để sau): hạn mức theo Page

Hôm nay hạn mức `fb_post_page` đếm theo nick (mặc định 30 bài / ngày cho cả nick). Khách đăng fanpage hiện có 1–5 Page mỗi chiến dịch nên chưa chạm.
Làm khi có khách đăng nhiều Page mỗi ngày.

## 8. Video nặng ở đăng group / trang cá nhân (đánh giá, chưa đổi)

- Hai loại này đăng qua giao diện Facebook. Block bấm Đăng (2847, V684) chờ nút Đăng hết khoá / hộp hết vòng tải tối đa 120 giây khi có video, quá thì
  vẫn bấm; sau đó block chờ form đóng (2871, V703) chờ thêm tới 5 phút khi Facebook còn hiện "Đang đăng". Tổng ~7 phút.
- Số đo 2 ngày (mục 2.5) không có lỗi nào theo dung lượng video; video lớn nhất khách dùng 162 MB. Rủi ro chỉ với video vài trăm MB trở lên trên mạng
  chậm (tải lên lâu hơn ~7 phút). Đề xuất chưa đổi; khi có khách dùng video lớn hơn thì cho thời gian chờ tăng theo dung lượng video.

## 9. Thứ tự

1. Thử thật T1, T2 (mục 10). Cần máy của anh (Desktop đã đăng nhập tài khoản thử và Page thử).
2. Việc 3 + câu lỗi "Nick không quản lý Page" (code trong DB, migration chỉ dữ liệu; có hiệu lực ngay).
3. Việc 1 + phần Desktop của việc 2 (form video / Reels, 100 MB, gửi một đoạn tệp): một bản build Desktop.
4. Nhánh video và nhánh Reels của block 2878 + mã lỗi mới (migration chỉ dữ liệu).
5. Việc 4 khi cần.

## 10. Cần thử thật trước khi code (tài khoản thử, Page thử, anh cho phép)

| | Thử gì | Quyết định gì |
|---|---|---|
| T1a | Mã Page lấy từ mã Business tải video theo phần lên Page thử: 20 MB và 100 MB; đo thời gian tải, thời gian xử lý | Có làm được video qua API không |
| T1b | Đăng với `published=true` ở bước cuối: bài có tự hiện khi Facebook xử lý xong không; lúc đang xử lý Page hiện gì | Mục 5.4 bước 4, câu 11.2.1 |
| T1c | Ngắt mạng giữa lúc tải rồi gửi lại đoạn đang dở | Cách tiếp tục, số lần thử lại |
| T1d | (không bắt buộc) "Tải một lần" (`/{app-id}/uploads`) bằng mã Business, dùng mã tệp đăng lên 2 Page | Mục 5.4 bước 6 |
| T1e | Video hỏng / độ phân giải thấp | Câu lỗi Facebook trả |
| T1f | Reels bằng mã Page lấy từ mã Business: video dọc 30 giây (start → rupload → finish), ngắt mạng giữa lúc tải rồi gửi tiếp theo `bytes_transfered`, video ngang / dài hơn 90 giây để xem lỗi | Mục 5.5 |
| T1g | Một tài khoản bật "Chạy ngẫu nhiên" (bản Desktop dựng từ nhánh, đã apply V719) đăng 1 video và 1 Reels lên Page thử; rút mạng giữa lúc tải một lần | Đường bộ chạy cũ mượn workflow của engine (mục 0); phần này chưa chạy trọn đường ở máy thử |
| T2 | 2–3 nick chạy song song, mỗi nick 10 Page liền nhau, dùng lại mã Business; xem có bị checkpoint / đòi mã Business / Facebook gỡ bài không | Việc 3 |

## 11. Câu hỏi

### 11.1 Đã chốt (04/12)

1. Chờ Facebook xử lý tối đa **10 phút**; quá thì ghi "Facebook đang xử lý video" (anh: "10 phút - mà video đang xử lý > ghi là video đang xử lý").
2. Facebook báo video lỗi khi xử lý: thất bại, không đăng lại, không tính lượt (theo đề xuất).
3. Reels **làm cùng đợt** (anh: "Reels > làm cùng đợt").
4. Video đăng fanpage **tối đa 100 MB** (anh: "Giới hạn video 100 Mb là tối đa"); thay cho đề xuất cảnh báo trên 1 GB.
5. Page do nhiều nick đã chọn cùng quản lý: giao nick đầu tiên (theo đề xuất).

### 11.2 Câu mới khi bổ sung (chốt 04/12, anh: "Đồng ý cả 3 đề xuất")

1. Quá 10 phút, dòng "Facebook đang xử lý video" ở Lịch sử hành động mang trạng thái nào? (chốt: theo đề xuất) "thành công", tính lượt (video đã gửi, Facebook tự
   đăng khi xử lý xong), link bài để trống. Cách khác: một trạng thái riêng "đang xử lý", không tính lượt (phải thêm trạng thái mới vào danh mục, việc lớn hơn).
2. Page đã đăng đủ 30 Reels trong 24 giờ (chốt: theo đề xuất): hẹn data đó lại sau 24 giờ, không tính lượt, không cộng chuỗi lỗi, chạy tiếp Page khác, câu
   "Page "<tên>" đã đăng đủ 30 Reels trong 24 giờ, sẽ đăng lại sau".
3. Reels: chặn ngay lúc chọn video nếu Facebook chắc chắn từ chối (dưới 3 giây / trên 90 giây, nhỏ hơn 540×960, khung hình ngoài 16:9 tới 9:16), chỉ nhắc
   khi video không dọc 9:16? (chốt: có)

## 12. Vì sao không làm chiến dịch gộp

Cả hệ thống dựng trên "một chiến dịch = một nick":

| Chỗ | Giả định một nick |
|---|---|
| Dữ liệu | `auto_campaigns.account_id` chỉ một nick; data không có cột nick |
| Bộ chạy engine | `aka_agent_engine_claim_target_v1` trả `account_mismatch` khi nick khác nick của chiến dịch; hàm dùng chung mọi loại chiến dịch Facebook và Zalo |
| Bộ chạy cũ | Giữ chiến dịch bằng một `runtime_claim_token` |
| Bộ lập lịch Desktop | Tìm chiến dịch theo nick (`getPendingCampaigns(account.id)`) |
| Trạng thái, hạn mức, báo cáo | Một trạng thái / ghi chú cho cả chiến dịch; hạn mức, "Lý do đang chờ", báo cáo tính theo nick; ~130 hàm DB đọc nick của chiến dịch |

Chiến dịch gộp (bản 2) né được bộ chạy bằng bảng nhóm + chiến dịch con, nhưng vẫn phải làm form, danh sách, chi tiết, thao tác cả nhóm và thông báo gộp
cho 2 tổ chức dùng nhiều nick. Bản 3 chỉ sửa chỗ khách đang bị lỗi (việc 1). Nếu sau này nhiều loại chiến dịch khác cũng cần một chiến dịch chạy nhiều nick
thì làm thành một phương án riêng.

## 13. Cách đo lại (chỉ đọc)

- Chiến dịch, tổ chức: `auto_campaigns` theo `action_id = 'facebook_page_post'`, `last_run_at` / `created_at`.
- Kết quả: lấy id chiến dịch trước (CTE materialized) rồi `cross join lateral` `auto_campaign_details` theo `campaign_id = c.id`.
- Mã lỗi: `auto_engine_outcomes` theo `created_at` (chỉ mục), tối đa 2 ngày mỗi câu (5 ngày quá 50 giây khi trang nguội).
- Video của chiến dịch: phần tử của `auto_campaigns.images` (`mimeType` `video/%` hoặc đuôi `.mp4`…), dung lượng ở `sizeBytes`, có kho nếu `cloudUrl`
  khác rỗng.
- Lỗi đăng group theo dung lượng video: `auto_engine_outcomes` `action_code = 'fb_post_group'` 2 ngày, ghép chiến dịch, nhóm theo video lớn nhất.
- Page của nick: `auto_account_contacts` `contact_type = 'page'`, `is_delete = false`.
- Cùng nội dung nhiều nick: nhóm theo `(organization_id, md5(content))`, đếm `account_id` khác nhau.
- Tin hỗ trợ: `message_gom.question_content` theo `created_at` 90 ngày, lọc regex page / fanpage.
