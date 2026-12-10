# Phương án: lưu nguồn data tìm được trên Facebook + hoàn thiện tìm từ khóa trong group

Ngày 10/12/2026. Nhánh `feat/find-data-group-keyword-search` (akaAgent + akaAgentWebApp). Đã code 10/12/2026 (anh: "Code đi"), chưa commit, chưa deploy / build. V755 / V752 / V756 đã apply akachat 18:44 VN 10/12/2026 (biên nhận `migrations/snapshots/find-data-sources-v755-v752-v756/apply-receipt.json`). Tình trạng ở mục 8.

## 1. Anh đã chốt (10/12/2026)

Lưu nguồn data:
- Nội dung lưu một lần cho mỗi bài / comment; data chỉ trỏ tới bài, kèm mã lượt chạy.
- Một data gặp ở nhiều bài thì giữ tất cả; cột hiện bài mới nhất + "N bài khác", panel liệt kê đủ.
- Làm cho cả "Tìm kiếm data trong group" lẫn "Tìm kiếm data bằng search".
- Hiển thị: danh sách Nhóm data (Desktop + Web) và tab "Data tìm được" của chiến dịch (Desktop + Web). Bấm dòng mở panel chi tiết.
- AI: lưu câu khách gõ, khớp / không, lý do của AI, kèm mã `ai_log`. Data không qua AI để trống.
- Excel: mỗi data một dòng như hiện tại, thêm cột của bài mới nhất. Áp cho Nhóm data Desktop, Nhóm data Web, tab "Data tìm được".

Tìm từ khóa trong group:
- Giữ bộ lọc Facebook ("Mới đây nhất" / năm), thêm nhớ bài đã lấy của mỗi group 30 ngày: gặp lại thì bỏ, gặp nhiều bài cũ liên tiếp thì dừng cuộn.
- Bật từ khóa thì chỉ tìm theo từ khóa, không lướt feed thường.
- Tối đa 20 từ khóa; tách bằng dấu phẩy, chấm phẩy, xuống dòng.

Chốt thêm qua hộp chọn cùng ngày (mục 7 cũ):
- Nhớ bài theo chiến dịch; khách đổi từ khóa / điều kiện lọc / câu AI thì quên, đọc lại từ đầu.
- Gặp 10 bài đã nhớ liên tiếp chỉ dừng cuộn khi bật "Mới đây nhất".
- Không nhớ bài ở chế độ lướt feed thường.
- Nguồn giữ mãi, không dọn (bộ nhớ bài đã đọc vẫn dọn sau 30 ngày).
- Mã `ai_log` chỉ lưu trong DB, không hiện ở giao diện.
- Data là link group / quản trị viên group (loại search) cũng có nguồn, kiểu "group" (không có nội dung bài / AI).
- Câu chữ cột, panel, Excel dùng đúng bản nháp ở mục 3.4, 3.6.
- Panel giữ đủ các mục ở mục 3.4, kể cả "AI đánh giá", câu điều kiện AI và tên chiến dịch ở tab "Data tìm được".

## 2. Hiện trạng (đọc code + DB 10/12/2026)

- Block đọc bài / comment (group: 2863, 2864; search: 2904, 2905) đã có đủ thông tin của từng bài lúc chạy: link bài, tác giả, nội dung, kết quả lọc từ khóa, kết quả AI (câu khách gõ, prompt đầy đủ, khớp / không, lý do). Block ghi các thông tin này vào dòng sự kiện `extract_post_data` / `extract_comment_data` (`auto_campaign_run_events`), nhưng không gắn với data nào.
- Hàm gọi AI (`callAiUsing`) trả về mã `ai_log`, block chưa giữ lại. `ai_log` có sẵn `campaign_id`, `run_id`, `block_name`; không có job dọn bảng này.
- Data đẩy vào Nhóm data: mỗi lần đẩy là một lô (`auto_data_ingest_batches`, `request_id` dạng `find-data:<chiến dịch>:<data>:<lượt>:…`) và mỗi thành viên có một dòng nguồn cho mỗi lô (`auto_account_contact_group_member_origins`, gồm cả lần gặp lại thành viên đã có). Cột "Nguồn data" hiện chỉ in "Chiến dịch tìm data: <tên>". Phần `extraData` gửi kèm (mã chiến dịch, mã data, tên group, link hồ sơ) ghi vào liên hệ theo kiểu "giá trị đầu tiên thắng", không hiện ở đâu.
- Tab "Data tìm được" đọc từ dòng lịch sử "Tìm data" của chiến dịch (đã có cột "Từ khóa tìm" của V752).
- Số liệu 7 ngày tới 10/12 (24 chiến dịch tìm data có chạy):

  | Loại | Bài được nhận | Comment được nhận | Bài bị bỏ (không khớp) |
  | --- | --- | --- | --- |
  | Trong group | 2.199 | 1.500 | 17.016 |
  | Bằng search | 17 | 0 | 10.383 |

  Nội dung bài trung bình 280 ký tự, 99% dưới 1.700 ký tự. 240 lô đẩy vào Nhóm data. Bảng nguồn mới chỉ thêm vài nghìn dòng mỗi tuần.

## 3. Thiết kế

### 3.1. DB: migration mới V755 (V753, V754 đã có nhánh khác giữ)

Ba bảng trong schema `private`, chỉ đọc / ghi qua RPC:

1. `auto_find_data_sources`: một dòng cho mỗi bài / comment đã ra data, theo chiến dịch.
   - `organization_id`, `staff_id`, `campaign_id`, `campaign_action_id`, `account_id`.
   - `source_kind`: `post` / `comment` / `group` (group tìm được bằng search) / `group_admin` (quản trị viên của group).
   - Nơi đăng: `container_kind` (`group` / `profile` / `page` / `unknown`), `container_name`, `container_url`.
   - `post_url`, `post_key` (mã bài chuẩn hoá), `comment_url`, `comment_key`, `author_name`, `author_uid`, `author_url`.
   - `post_content`, `comment_content` (đủ nội dung, chặn an toàn 20.000 ký tự).
   - `search_keyword` (từ khóa tìm trong group, nếu có).
   - AI: `ai_prompt` (câu khách gõ), `ai_matched`, `ai_reason`, `ai_log_id` (không khoá ngoại). `keyword_filter` (từ khóa lọc bài khách nhập, nếu có).
   - `first_run_id`, `last_run_id`, `first_found_at`, `last_found_at`.
   - Khoá duy nhất `(campaign_id, source_kind, post_key, comment_key)`: gặp lại cùng bài trong chiến dịch thì cập nhật `last_*`, không thêm dòng.
2. `auto_find_data_value_sources`: liên kết data ↔ bài. `(campaign_id, value_kind, value_key, source_id)` duy nhất. `value_kind`: `phone` / `uid` / `zalo_group` / `post_link` / `facebook_group`. `value_key` chuẩn hoá giống bước lọc trùng khi đẩy data. Chỉ mục `(campaign_id, value_kind, value_key, source_id)`.
3. `auto_find_data_seen_posts`: nhớ bài đã đọc khi tìm từ khóa trong group. `(campaign_id, group_key, condition_hash, post_key)` duy nhất, `first_seen_at`, `last_seen_at`. `condition_hash` là băm của từ khóa tìm + từ khóa lọc + câu AI: khách đổi điều kiện thì bộ nhớ cũ không dùng nữa. Job pg_cron xoá dòng quá 30 ngày.

RPC theo mẫu các tính năng gần đây:
- `aka_agent_find_data_sources(p_action, p_payload)`: phiên Desktop (`aka_agent_desktop`), nhân viên / tổ chức lấy từ phiên.
- `aka_agent_control_find_data_sources(p_staff_id, p_organization_id, p_action, p_payload)`: `service_role`, cho API Web.
- Lõi chung `private.aka_agent_find_data_sources_core`.

| Thao tác | Ai gọi | Làm gì |
| --- | --- | --- |
| `record` | Desktop | Ghi nguồn của một lượt (upsert bài, thêm liên kết data ↔ bài). Gọi lại cùng lượt không thêm trùng. |
| `seen_list` | Desktop | Trả mã bài đã đọc của group (tối đa 5.000) cho điều kiện hiện tại. |
| `seen_record` | Desktop | Ghi mã các bài đã đọc trong lượt. |
| `members` | Desktop, Web | Theo `groupId` + danh sách mã thành viên (≤ 500): mỗi thành viên trả nguồn mới nhất + số nguồn. `includeContent` cho Excel. |
| `campaign_values` | Desktop, Web | Theo `campaignId` + danh sách (loại, giá trị): như trên, cho tab "Data tìm được". |
| `detail` | Desktop, Web | Toàn bộ nguồn của một thành viên / một giá trị, có nội dung, cho panel. |

Thành viên Nhóm data tìm nguồn qua đường có sẵn: dòng nguồn của thành viên (`member_origins`, chỉ mục theo `membership_id`) → lô (`batches`, `request_id` `find-data:<chiến dịch>:…`) → liên kết theo (chiến dịch, giá trị của liên hệ). Nhờ vậy cùng một SĐT do hai chiến dịch đẩy vào cùng nhóm sẽ hiện nguồn của cả hai, còn chiến dịch không đẩy vào nhóm thì không hiện. Kiểm quyền: `members` dùng đúng hàm kiểm quyền đọc nhóm mà danh sách data đang dùng (có tính nhóm được chia sẻ); `campaign_values` / `detail` kiểm như đọc lịch sử chiến dịch.

Không sửa hàm cũ nào: danh sách Nhóm data, bộ lọc cột, hàm nạp data giữ nguyên. Giao diện gọi RPC mới sau khi tải xong một trang.

### 3.2. Block (engine Facebook, chỉ bản "[engine]"; bộ cũ 2599–2605 / workflow 206, 239 không đổi)

Group (gộp vào V752, chưa apply): 2860 (tách `;`, lấy tối đa 20 từ khóa), 2862 (bỏ bài đã nhớ, dừng cuộn), 2863, 2864, 2866.
Search (migration mới, cùng V755 hoặc riêng): 2904, 2905, 2910.

- Hàm AI trong block trả thêm `logId`.
- Khi một bài / comment được nhận và ra data, block thêm một mục vào `vars.findDataResults.sources`: thông tin ở mục 3.1, kèm các giá trị nó ra (SĐT, UID, link Zalo, link bài). Tối đa 300 mục mỗi lượt group, nội dung chặn 20.000 ký tự.
- Block tổng kết (2866, 2910) đưa `sources` ra kết quả như `valueKeywords` hiện nay. Kết quả bước được lưu ở `auto_run_steps`; với số liệu trên, mỗi tuần chỉ thêm vài MB.
- Nhớ bài (chỉ khi bật tìm từ khóa): 2862 nhận `vars.findDataSeenPostKeys`, bỏ qua bài đã có; nếu bật "Mới đây nhất" và gặp 10 bài đã nhớ liên tiếp thì dừng cuộn từ khóa đó. Block tổng kết trả `seenPostKeys` (mọi bài đã đọc, kể cả bài bị bỏ).
- Mã bài lấy từ link (`/posts/`, `/permalink/`, `story_fbid`, `multi_permalinks`, `pfbid…`); bài không có link thì băm tác giả + 200 ký tự đầu nội dung.

Desktop bản cũ chạy block mới vẫn như hiện nay: bỏ qua `sources` / `seenPostKeys`, không có `findDataSeenPostKeys` thì không bỏ bài nào.

Nguồn kiểu group (loại search) không cần sửa block: bộ lập lịch tự dựng từ danh sách group tìm được (`facebookGroups`: tên, link, từ khóa search) và danh sách quản trị viên (`groupsWithAdmins`), rồi gửi chung trong `record`. Khoá của nguồn group là link group chuẩn hoá.

### 3.3. Desktop: bộ lập lịch

- `buildVariablesV2`: chiến dịch bật tìm từ khóa thì gọi `seen_list` cho group của data, đặt `findDataSeenPostKeys`. Lỗi thì để trống (chạy như không nhớ).
- Sau khi ghi dòng lịch sử "Tìm data" (cùng chỗ đẩy data sang Nhóm data / chiến dịch): gọi `record` với `sources` của lượt, rồi `seen_record` với `seenPostKeys`. Thử lại lỗi mạng như bước đẩy data (`retryFindDataTransient`); lỗi hẳn thì ghi log máy, không ảnh hưởng kết quả lượt. DB chưa có RPC (`PGRST202`) thì bỏ qua.
- Form Desktop (thường + Agent): kiểm tối đa 20 từ khóa khi lưu; `parseGroupSearchKeywords` tách thêm `;`.

### 3.4. Desktop: giao diện

- Nhóm data ([DataGroupManagerModal.tsx](../src/renderer/src/components/DataScan/DataGroupManagerModal.tsx)): cột mới "Nguồn bài" sau "Nguồn data", hiện nơi đăng + đầu nội dung bài + "N bài khác". Bấm dòng (hoặc ô) mở panel "Nguồn data". Gọi `members` sau mỗi trang (một lời gọi / 500 dòng).
- Tab "Data tìm được" ([CampaignPanel.tsx](../src/renderer/src/components/CampaignPanels/CampaignPanel.tsx)): cùng cột, cùng panel, gọi `campaign_values`.
- Panel (dùng chung): mỗi nguồn một khối, bài mới nhất trước:
  - Thời gian, chiến dịch, từ khóa tìm.
  - Nơi đăng (tên + link), link bài (mở trình duyệt).
  - Nội dung bài (đủ, cuộn được); comment, nếu nguồn là comment.
  - Điều kiện AI (câu khách gõ), AI đánh giá (Khớp / Không khớp), lý do. Mã `ai_log` không hiện.
  - Nguồn kiểu group: tên + link group, từ khóa search đã ra group; quản trị viên thì ghi group họ quản trị.
- Hợp đồng dùng chung `src/shared/findDataSources.ts`, chép nguyên văn từ WebApp `packages/control-api` (sửa ở WebApp trước), như các tính năng khác.

### 3.5. Web

- API: route mới gọi `aka_agent_control_find_data_sources`.
- Nhóm data (`DataGroupWorkspace`), tab "Data tìm được" (`CampaignFoundDataView`): cùng cột + panel như Desktop.

### 3.6. Excel

Mỗi data một dòng như hiện nay, thêm cột lấy từ bài mới nhất:

| Cột | Nội dung |
| --- | --- |
| Nơi đăng | Tên group / trang |
| Link nơi đăng | Link group / trang |
| Link bài | |
| Nội dung bài | Đủ nội dung |
| Comment | Nội dung comment, nếu nguồn là comment |
| Từ khóa tìm | Đã có ở tab "Data tìm được"; thêm cho Nhóm data |
| AI đánh giá | Khớp / Không khớp, trống nếu không qua AI |
| Lý do AI | |
| Số bài khác | Số nguồn còn lại |

Lấy bằng `members` / `campaign_values` có `includeContent`, theo từng trang 500 dòng như bước xuất hiện nay. Nguồn kiểu group: "Nơi đăng" / "Link nơi đăng" là group, các cột bài / AI để trống.

## 4. Thứ tự đưa lên

1. Apply V755 (bảng + RPC, có DDL nên làm ngoài giờ làm việc) và V752 (chỉ dữ liệu, block group). Cả hai không đổi gì với Desktop đang chạy.
2. Apply migration block search (chỉ dữ liệu).
3. Deploy API / Web: Web hiện được nguồn ngay khi Desktop mới bắt đầu ghi.
4. Build và phát hành Desktop.

## 5. Kiểm thử

- PG17 cục bộ: V755 apply / gỡ, quyền (Desktop chỉ thấy của mình, nhóm chia sẻ, nhân viên khác tổ chức bị từ chối), `record` gọi lại không trùng, `members` đi đúng đường origins → lô → liên kết, job dọn bộ nhớ bài 30 ngày.
- `v752-smoke.cjs` mở rộng: trang giả có `sources` đúng bài, bỏ bài đã nhớ, dừng cuộn khi bật "Mới đây nhất", tách `;`, chặn 21 từ khóa.
- `desktop-fb-smoke.cjs`: ca ghi nguồn qua bộ lập lịch thật (RPC giả), ca DB chưa có RPC.
- Giao diện Desktop (Electron, IPC giả): cột, panel, Excel. WebApp: test API + giao diện.
- Phát lại một ít lượt thật (đọc chỉ đọc dòng sự kiện 7 ngày) để kiểm mỗi data ra đúng bài.

## 6. Giới hạn

- Tài khoản "Chạy ngẫu nhiên" và Desktop dưới bản mới không ghi nguồn (bộ chạy cũ không đổi). Data cũ, đẩy trước khi có tính năng, không có nguồn.
- Không lọc / sắp xếp danh sách theo cột "Nguồn bài" (bộ lọc cột V421 không đổi).
- Data đẩy thẳng sang chiến dịch khác (không qua Nhóm data) chưa hiện nguồn.

## 7. Câu hỏi còn mở

Không còn. Các điểm ở bản trước đã chốt ở mục 1.

## 8. Tình trạng (10/12/2026)

Đã code trên máy, chưa commit. Migration đã apply 18:44 VN 10/12/2026 (V755 → V752 → V756), không apply lại, không sửa file migration nữa:

| Phần | File |
| --- | --- |
| DB | [V755](../migrations/migration_v755_find_data_sources.sql) (bảng nguồn, liên kết data ↔ nguồn, bộ nhớ bài 30 ngày, RPC Desktop + API, job dọn) + bản gỡ |
| Block group | V752 sinh lại (`node scripts/build-v752-sql.cjs`): 2860 tách `;`, tối đa 20; 2862 bỏ bài đã nhớ, dừng cuộn sau 10 bài đã nhớ liền khi bật "Mới đây nhất"; 2863 / 2864 gửi nguồn + mã `ai_log`; 2866 trả `sources` / `seenPostKeys` |
| Block search | [V756](../migrations/migration_v756_find_data_search_sources.sql) (`node scripts/build-v756-sql.cjs`): 2904 / 2905 gửi nguồn, 2910 trả `sources`; chỉ dữ liệu, bộ cũ 2718 / 2719 / 2724 không đổi |
| Hợp đồng | `src/shared/findDataSources.ts` chép nguyên văn WebApp `packages/control-api/src/findDataSources.ts` (sửa ở WebApp trước) |
| Desktop chạy | `findDataSourcesRepository.ts`, `findDataSourceRecord.ts`, bộ lập lịch (`loadFindDataSeenPostKeys`, `recordFindDataSourcesAfterRun`), `auto_runs.variables` chỉ lưu số khoá bài đã đọc |
| Desktop giao diện | IPC `find-data-sources:call` (chỉ đọc), `components/FindDataSources/`, cột + bảng + Excel ở Nhóm data và tab "Data tìm được"; form chặn quá 20 từ khóa |
| Web | API `POST /find-data/sources` (`apps/api/src/modules/find-data-sources/`), `controlApi.findDataSources`, cột + bảng + Excel ở `DataGroupsPage` và `CampaignFoundDataView`; Thông tin chiến dịch tách `;` |

Bài kiểm (đều đạt 10/12/2026):
- `CHAT_REPO=… LC_ALL=C node scripts/find-data-sources/v755-smoke.cjs` (17 nhóm), `v756-smoke.cjs` (5), `blocks-smoke.cjs` (13, code block thật + trang giả Chromium), `desktop-record-smoke.cjs` (9), `data-group-sources-ui-smoke.cjs` (4, cửa sổ Nhóm data thật trên Electron).
- `v752-smoke.cjs` 11/11, `desktop-fb-smoke.cjs` 133/133, `run-campaign-found-data-export-ui-smoke.cjs` (thêm ca nguồn), hai typecheck, `electron-vite build`.
- WebApp: `npm run typecheck`, control-api 1.149, campaign-core 632, api 3.260 (có `findDataSources.test.ts` 7 bài), control-client 84, web (`CampaignFoundDataView.test.tsx` thêm 2 bài). `npm run build -w @aka-agent/web` đạt, file JS chính 2.065.658 byte (trần precache 2 MiB = 2.097.152).
- Hỏng sẵn, không do phần này: Desktop `data-group-member-matches-ui-smoke.cjs` (câu báo đổi từ #912, hỏng cả trên HEAD); Web `CampaignDetailDock.test.tsx` 5 bài (`UiFeedbackProvider`), `DataGroupsPage.test.tsx` "Thêm nhóm bằng Agent" chập chờn (HEAD cũng hỏng 1/3 lần).

Khác với phương án đã chốt:
- Khoá "đổi điều kiện thì quên bài đã nhớ" tính thêm loại data đang tìm (SĐT / UID / link group Zalo / link bài) và nơi tìm (bài / comment), để bật thêm loại data sau này không bỏ qua bài đã đọc.
- Nguồn kiểu quản trị viên group gồm cả tài khoản đang chạy chiến dịch (không đọc thêm DB để lọc).
- Excel sheet "Group Facebook" của chiến dịch tìm bằng search không thêm cột nguồn (đã có Từ khóa / Tài khoản / Thời gian); cột nguồn chỉ ở sheet data.
- Câu báo quá 20 từ khóa (chưa duyệt): "Chỉ nhập tối đa 20 từ khóa tìm kiếm trong group (đang có N)."; dòng dặn dưới ô: "Phân tách bằng dấu phẩy (,), chấm phẩy (;) hoặc xuống dòng, tối đa 20 từ khóa."

