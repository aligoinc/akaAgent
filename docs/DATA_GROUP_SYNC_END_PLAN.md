# Phương án: tuỳ chọn đồng bộ Nhóm data ngay trong chiến dịch

Ngày 04/12/2026. Anh yêu cầu "Lên phương án" sau khi kiểm thấy tính năng chưa làm (kiểm lại lần hai cùng ngày: không có code, PR, worktree hay thay đổi DB nào). **Anh đã duyệt từng câu ở mục 4 ngày 04/12 (đợt 1), rồi chốt lại một số câu sau khi thảo luận (đợt 2, cùng ngày). Chưa code, chưa đổi gì trên production.**

## 1. Yêu cầu

Ở chiến dịch chọn "Chọn nhóm data để chạy", thêm ngay trong form:

- Ô tích **"Liên tục đồng bộ data mới từ nhóm vào chiến dịch"**, mặc định tích.
- Ô **"Ngày kết thúc đồng bộ"** (chỉ chọn ngày).

## 2. Hiện trạng (đọc code `dev_3` `15bac335`, `dev_1` `eae02786` và hàm DB production ngày 04/12)

- Chọn Nhóm data thì DB tạo một dòng nguồn `auto_campaign_data_group_sources` (trạng thái `baselining` → `active` → `stopped`). Nguồn `active` thì mọi data thêm vào nhóm sau đó đều được đẩy vào chiến dịch. Form không có lựa chọn nào.
- Nguồn chỉ dừng khi:
  - khách bấm tay "Dừng nhận data mới" (lý do `manual_stop`);
  - chiến dịch hết ngày kết thúc (`hard_end_reached`): dừng **cả chiến dịch**;
  - chiến dịch hoặc nhóm bị xoá.
- Lịch Hàng ngày không có ngày kết thúc (form không hiện ô này, lưu trống), nên chiến dịch Nhóm data lịch Hàng ngày nhận data mãi tới khi khách bấm dừng. Lịch tuần / tháng bắt buộc có ngày kết thúc từ 27/11.
- Bảng nguồn không có cột nào cho mốc kết thúc đồng bộ.
- Khi nguồn đã dừng và chiến dịch chạy hết data, hàm kết thúc `aka_agent_internal_finalize_data_group_campaign_v219` cho chiến dịch "hoàn thành" (`source_stopped_and_drained`). Nhưng hàm này chỉ chạy ở cuối một lượt đã chạy data. Chiến dịch đang "chờ data mới" (không còn data nào) thì cả bộ cũ lẫn engine v2 đều trả `data_group_waiting` mà không gọi hàm kết thúc. Kết quả: nguồn đã dừng nhưng chiến dịch nằm "chờ xử lý" mãi.
- Hàm đẩy data đã kiểm trạng thái nguồn ở cả hai đường: đồng bộ (`aka_agent_internal_route_data_group_member`) và chạy nền V484 (`private.aka_agent_route_data_group_job_slice`, kiểm lại `status IN ('baselining','active')` lúc xử lý việc). Vì vậy chỉ cần đổi trạng thái nguồn là ngừng đẩy data, không phải sửa hàm đẩy data.

Số đo chỉ đọc ngày 04/12:

| Chỉ số | Số |
|---|---|
| Chiến dịch Nhóm data tạo trong 30 ngày | 1.424 (7% số chiến dịch), 113 tổ chức |
| Chiến dịch Nhóm data chưa xoá theo lịch | Hàng ngày 1.410 (0 có ngày kết thúc, 528 đang nhận data); tuần 187 (đều có ngày kết thúc, 50 đang nhận); tháng 19 |
| Nguồn đang nhận data | 1.394 |
| Khách bấm dừng tay / bật lại trong 30 ngày | 24 / 13 |
| Chiến dịch nguồn đã dừng, hết data mà vẫn "chờ xử lý" | 25 (18 do xoá nhóm, 7 do dừng tay, cũ nhất từ 20/08) |

## 3. Cách làm

Nguyên tắc: không sửa hàm đẩy data, không sửa engine hay bộ chạy cũ. Mốc kết thúc nằm trong DB, nên Desktop, App Server và Fly đều chạy đúng mà không cần bản mới.

### 3.1 Với khách (theo các câu đã chốt)

| Lựa chọn trong form | Kết quả |
|---|---|
| Tích (mặc định) | Bắt buộc chọn ngày kết thúc đồng bộ, mọi lịch, chỉ chọn ngày (dừng lúc hết ngày đó giờ Việt Nam, như ô Ngày kết thúc của chiến dịch). Mặc định: lịch tuần / tháng bằng ngày kết thúc của chiến dịch; lịch Hàng ngày là hôm nay + 30 ngày. Nhận data mới tới hết ngày đó, rồi dừng; chiến dịch gửi nốt data còn lại rồi tự "Hoàn thành" |
| Bỏ tích | Chỉ lấy data đang có trong nhóm lúc tạo chiến dịch. Data thêm vào nhóm sau đó không vào chiến dịch. Chiến dịch vẫn hiện nguồn là nhóm. Gửi hết thì "Hoàn thành" |

- Ngày kết thúc đồng bộ từ hôm nay tới tối đa hôm nay + 365 ngày. Ô chọn ngày không cho chọn ngoài khoảng này (anh dặn chặn ngay ở giao diện); câu báo lỗi chỉ để phòng khi gõ tay hoặc để form qua ngày, và API / DB kiểm lại.
- Không ràng buộc với ngày kết thúc của chiến dịch (anh chốt đợt 2): chọn sau ngày kết thúc cũng được, hết ngày kết thúc thì chiến dịch dừng hẳn và nguồn Nhóm data tự dừng (đã có sẵn). Khách kéo dài ngày kết thúc thì ngày kết thúc đồng bộ không tự đổi theo.
- Form sửa: ô tích theo trạng thái thật (đang nhận → tích, đã dừng → không tích); bỏ tích ở form sửa = dừng nhận data ngay như nút "Dừng nhận data mới"; tích lại = bật lại, phải chọn ngày. Nhóm vẫn khoá như hôm nay. Chiến dịch tạo trước tính năng chưa có mốc: giữ nguyên nhận data như hôm nay; khi khách mở Sửa thì ô ngày điền sẵn mặc định và bắt buộc.
- Hết ngày đồng bộ rồi, khách bấm "Nhận data mới trở lại": app mới mở hộp hỏi ngày kết thúc mới. App cũ (không có hộp này) bấm thì DB tự đặt ngày mới = hôm nay + 30 ngày.
- Nhân bản chiến dịch: chiến dịch mới nên luôn tích + ngày mặc định, không chép mốc cũ.
- Làm cùng đợt trên Desktop, Web, iOS.

### 3.2 DB (một migration, chỉ thêm, apply ngoài giờ làm việc vì làm PostgREST nạp lại schema)

1. Cột `auto_campaign_data_group_sources.sync_end_date date NULL` (ngày theo giờ Việt Nam; NULL = chiến dịch cũ, chưa có mốc, nhận như hôm nay). Bảng chỉ ~4.800 dòng, thêm cột không mặc định chỉ đổi danh mục. Kèm chỉ mục một phần `(sync_end_date) WHERE status = 'active' AND sync_end_date IS NOT NULL`.
2. RPC mới `aka_agent_set_campaign_data_group_sync(staff, org, campaign, sync_enabled, sync_end_date, reactivate, request_id)` và bản kèm tên đăng nhập / mật khẩu như các RPC nguồn hiện có (Desktop và API Web đều gọi bản này):
   - Khoá theo đúng thứ tự đang dùng: khoá nạp data của chiến dịch → nhóm → chiến dịch → nguồn.
   - Từ chối: chiến dịch không phải Nhóm data, đã xoá, đã hết ngày kết thúc; ngày trước hôm nay hoặc sau hôm nay + 365 ngày (giờ Việt Nam). Mã lỗi riêng để app hiện đúng câu (mục 4, câu chữ 7). Không so với ngày kết thúc của chiến dịch.
   - Bỏ tích (`sync_enabled = false`): lúc tạo là chỉ lấy data lúc tạo, ở form sửa là dừng nhận ngay. Nhóm không còn việc đẩy data đang chờ thì dừng nguồn ngay, lý do mới `sync_ended`; còn thì để job dừng.
   - `reactivate = true` (hộp "Nhận data mới trở lại" của app mới): đặt mốc mới rồi bật lại nguồn bằng đúng phần thân của `aka_agent_reactivate_campaign_data_group_source` (nạp lại nhóm, mở lại chiến dịch đã "hoàn thành").
   - Trả về nguyên dòng nguồn như `aka_agent_get_campaign_data_group_source`. Hàm đọc nguồn trả `to_jsonb(source)` nên tự có cột mới, không phải sửa.
3. Job pg_cron mỗi phút `aka-agent-data-group-sync-end`:
   - Phần 1, hết ngày: lấy tối đa 200 nguồn `active` có `sync_end_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date` và không nằm trong việc đẩy data nào đang `pending` / `running` (`private.auto_data_group_route_jobs.source_ids`). Mỗi nguồn: khoá như trên với `SKIP LOCKED`, đổi sang `stopped` lý do `sync_ended`, ghi dòng lịch sử chạy (câu chữ 8) bằng `append_auto_campaign_log`, rồi gọi `aka_agent_internal_finalize_data_group_campaign_v219`. Hàm này tự xử lý: còn data thì để chạy tiếp, đang tạm dừng thì giữ, hết data thì "hoàn thành".
   - Phần 2, chiến dịch kẹt (câu 8 đã chốt): chiến dịch Nhóm data "chờ xử lý" có nguồn `stopped` (lý do bất kỳ), không còn data "chờ xử lý" / "đang chạy" thì gọi cùng hàm kết thúc v219 để "hoàn thành". Lần chạy đầu xử lý 25 chiến dịch đang kẹt.
   - Mỗi chiến dịch một khối riêng (lỗi một cái không làm hỏng cả lượt), ngân sách thời gian dưới 30 giây (pg_cron bị cắt ở 120 giây).
   - Chờ việc đẩy data chạy nền xong mới dừng, nên data vào nhóm trước mốc vẫn vào chiến dịch dù được đẩy muộn (tổ chức 701 đang chạy nền).
4. Sửa `aka_agent_reactivate_campaign_data_group_source` (kiểm md5 thân hàm production `b185fd22…` trước khi thay): nguồn có ngày đồng bộ đã qua thì đặt ngày mới = hôm nay + 30 ngày rồi bật lại như hôm nay. Sau khi có tính năng, chỉ app cũ gọi hàm này cho nguồn đã hết ngày đồng bộ; app mới gọi RPC ở mục 2 với `reactivate = true`.

Giới hạn: dừng trong khoảng một phút sau 00:00 của ngày kế tiếp (nhịp job). Data vào nhóm trong phút đó có thể vẫn vào chiến dịch.

### 3.3 Desktop

- Form tạo (cả form thường và form Agent), phần "Chọn data bằng cách chọn nhóm", dưới nút chọn nhóm: ô tích + ô ngày (`min` hôm nay, `max` hôm nay + 365). Lưu: sau bước gắn nguồn gọi RPC mới qua một kênh IPC mới. Chiến dịch nhiều tài khoản (gói tạo nhiều chiến dịch) thì gọi cho từng chiến dịch.
- Form sửa: ô tích theo trạng thái thật, ô ngày bắt buộc khi tích (mục 3.1).
- Chi tiết chiến dịch, dòng "Nhận data mới": câu chữ 4 / 5. Thêm nhãn cho lý do `sync_ended`.
- Danh sách chiến dịch: nút "Nhận data mới trở lại" khi nguồn đã hết ngày đồng bộ mở hộp câu chữ 6.

### 3.4 Web và iOS (akaAgentWebApp, nhánh từ `dev_1`)

- API: `bindCampaignSource` nhận thêm cờ đồng bộ + thời gian rồi gọi RPC mới; thêm route đổi mốc / bật lại kèm mốc.
- Web `CampaignFormPage`, panel nguồn trong chi tiết: cùng ô và câu chữ (bản Web / iOS).
- iOS: form tạo (Zalo và Facebook đều có chế độ nhóm), màn "Người nhận" trong chi tiết.

### 3.5 Bản cũ

- Desktop, Web, iOS cũ không gửi mốc → cột NULL → chạy như hôm nay.
- Bản cũ hiện trạng thái nguồn như cũ (không biết mốc), không lỗi.
- Bản cũ bấm bật lại khi đã hết ngày đồng bộ: DB tự đặt ngày mới = hôm nay + 30 ngày (mục 3.2.4).

### 3.6 Kiểm thử

- SQL trên PG17 với thân hàm production: đặt / đổi mốc, bỏ tích, job dừng đúng lúc, chờ việc đẩy nền, chiến dịch hoàn thành khi hết data, đang tạm dừng thì giữ, bật lại kèm mốc mới, app cũ bật lại tự đặt mốc, chiến dịch kẹt được hoàn thành, chạy đồng thời với lượt nạp data.
- Chạy thử job trên production trong giao dịch tự huỷ (đếm chiến dịch sẽ đổi trạng thái).
- Giao diện form, chi tiết, hộp bật lại trên Desktop (Electron), Web và iOS.

### 3.7 Thứ tự đưa lên

Apply migration (buổi tối) → deploy API/Web → build Desktop → phát hành iOS. App mới gặp DB chưa có RPC thì bỏ qua phần đồng bộ, chạy như trước (thứ tự trên bảo đảm DB có trước).

## 4. Câu đã chốt (anh duyệt từng câu ngày 04/12/2026; đợt 2 chốt lại câu 1 và thêm câu 9–12 sau khi thảo luận)

1. **Ngày kết thúc đồng bộ bắt buộc với mọi lịch, chỉ chọn ngày** (dừng lúc hết ngày đó giờ Việt Nam). Mặc định: tuần / tháng bằng ngày kết thúc của chiến dịch, Hàng ngày là hôm nay + 30 ngày.
2. **Bỏ tích** = chỉ lấy data đang có trong nhóm lúc tạo chiến dịch.
3. **Hết ngày đồng bộ và đã gửi hết data** thì chiến dịch tự "Hoàn thành".
4. **Bấm "Nhận data mới trở lại" sau khi hết ngày** thì bắt chọn ngày mới.
5. **Chiến dịch tạo trước tính năng** (578 cái đang nhận data hôm nay) giữ nguyên; khi khách mở Sửa thì ô ngày điền sẵn mặc định và bắt buộc.
6. **App cũ bấm bật lại khi đã hết ngày**: tự đặt ngày mới = hôm nay + 30 ngày.
7. **Làm cùng đợt Desktop + Web + iOS.**
8. **Job hoàn thành luôn chiến dịch kẹt** (nguồn đã dừng vì lý do bất kỳ, đã gửi hết data, vẫn "chờ xử lý"; 25 cái hôm nay).
9. **Tối đa 365 ngày** kể từ hôm nay; ô chọn ngày chặn ngay ở giao diện, không cho chọn quá (anh dặn).
10. **Sửa / nhân bản:** ô tích theo trạng thái thật ở form Sửa (đang nhận → tích, đã dừng → không tích); nhân bản luôn tích + ngày mặc định.
11. **Không ràng buộc với ngày kết thúc của chiến dịch**: chọn sau ngày kết thúc cũng được, chiến dịch hết ngày kết thúc thì tự dừng (đã có sẵn). Bỏ câu báo lỗi "không được sau ngày kết thúc".
12. **Khách kéo dài ngày kết thúc của chiến dịch thì ngày kết thúc đồng bộ không tự đổi theo.**

Câu chữ cho khách (Web / iOS đổi "data" thành "người", "nhóm" thành "nhóm khách hàng"):

1. Ô tích: Desktop "Liên tục đồng bộ data mới từ nhóm vào chiến dịch"; Web / iOS "Liên tục đồng bộ người mới từ nhóm khách hàng vào chiến dịch".
2. Ô ngày: "Ngày kết thúc đồng bộ".
3. Khi bỏ tích: "Chỉ lấy data đang có trong nhóm lúc tạo chiến dịch. Data thêm vào nhóm sau đó không vào chiến dịch."
4. Đang nhận: "Đang nhận data mới đến hết ngày 05/12/2026" (chiến dịch cũ chưa có mốc vẫn "Đang nhận data mới").
5. Đã hết ngày: "Đã dừng nhận data mới (hết ngày đồng bộ 05/12/2026)".
6. Hộp bật lại: tiêu đề "Nhận data mới trở lại", dòng "Chọn ngày kết thúc đồng bộ mới.", ô ngày, nút "Huỷ" / "Nhận data mới".
7. Báo lỗi khi lưu (ô chọn ngày đã chặn sẵn, câu này cho khi gõ tay / để form qua ngày, và lỗi API): "Ngày kết thúc đồng bộ phải từ hôm nay trở đi." và "Ngày kết thúc đồng bộ tối đa sau 365 ngày kể từ hôm nay."
8. Dòng lịch sử chạy khi hết ngày: "⏹ Đã dừng nhận data mới từ Nhóm data (hết ngày đồng bộ 05/12/2026)".

## 5. Kết quả kiểm thử (04/12/2026)

- **Giả lập nhiều ngày** `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/data-group-sync-end/sim-days.cjs --seed N [--days 10]`: PostgreSQL cục bộ, V723 nguyên văn + thân 10 hàm production, đồng hồ giả (mọi `now()` đổi sang `private.sim_now()`), bộ đẩy data mô hình theo luật production (chỉ đẩy vào nguồn "active"; tổ chức 2 đẩy chạy nền như V484). Mỗi bước 1–3 việc ngẫu nhiên rồi chạy job, so với mô hình độc lập: không dừng trước hết ngày đồng bộ (giờ VN, có mốc 23:59:30 / 00:00 / 00:00:30 / 00:05 mỗi ngày); dừng ngay lượt job đầu khi nhóm hết việc chạy nền; người thêm vào nhóm lúc còn nhận data đều vào chiến dịch kể cả khi việc chạy nền xong sau nửa đêm; chỉ "Hoàn thành" khi nguồn đã dừng và hết data; không bỏ sót chiến dịch hết data; tạm dừng giữ nguyên; dòng ⏹ / ✅ đúng một lần, đúng ngày giờ; app cũ bật lại tự đặt hôm nay + 30; gọi sai bị từ chối, không đổi gì. 15 hạt giống (12 × 10 ngày, 3 × 30 ngày) sạch. 6 bản cố tình làm hỏng (`--mutate`: dừng ngay ngày cuối, bỏ chờ việc chạy nền, tính ngày theo UTC, trigger không đặt ngày, bỏ phần 2, bỏ tích không dừng ngay) đều bị bắt.
- **Chạy đồng thời với lượt nạp data**: mọi hàm nạp / chuyển / chép nhóm trên production (`aka_agent_ingest_data_group_v186_internal`, `aka_agent_internal_sync_dataset_auto_group_member`, `aka_agent_sync_scan_dataset_group_origins`, `aka_agent_move_data_group_members`, `private.copy_shared_group`) khoá dòng nhóm `FOR UPDATE` trước khi ghi việc chạy nền; job khoá cùng dòng bằng `SKIP LOCKED` trước khi xét việc còn chờ, nên lượt nạp dở lúc nửa đêm không lọt. Giới hạn đã biết: bỏ tích lúc tạo ở tổ chức đẩy chạy nền, người thêm vào nhóm trong lúc việc đẩy ban đầu chưa xong (vài chục giây) vẫn vào chiến dịch.
- **Chạy thử trên production rồi huỷ** (16:56–16:57 VN, `node scripts/data-group-sync-end/build-prod-dryrun-sql.cjs`, lock_timeout 1 giây; bảng nguồn 4.776 dòng, ~2,7 lượt đọc/giây lúc chạy): migration chạy trọn; md5 10 hàm production khớp bản dựng thử; lượt job đầu dừng 0 nguồn (chưa nguồn nào có ngày), phần 2 hoàn thành đúng 25 chiến dịch đã dừng nhận data và hết data (8 nhân viên, nhiều nhất nhân viên 129: 10), 68–176 ms; RPC qua bản 9 tham số chạy với email, Facebook, Zalo QR, Zalo Server, Zalo trình duyệt (1–7 ms), ngày quá 365 bị từ chối; trigger bật lại đặt đúng hôm nay + 30. Sau khi huỷ không còn cột / hàm / job / dòng sổ nào. Gọi thẳng bản 7 tham số mà không đặt nơi chạy thì chiến dịch Zalo không phải Server báo `data_group_campaign_not_found`, giống hàm dừng / bật lại hiện có (API Web chỉ gọi thẳng bản này khi nhân viên không dùng tài khoản Desktop).
