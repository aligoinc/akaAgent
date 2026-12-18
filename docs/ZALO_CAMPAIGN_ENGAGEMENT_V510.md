# V510: tối ưu hàm tương tác Zalo trước khi bật lại

Trạng thái 12/11/2026: **V510 đã apply akachat lúc 17:46:02 VN** (`20261112104557 / migration_v510_zalo_engagement_id_driven_lookups`; không apply lại; md5 sổ migration = file `c8188111…`; [biên nhận](../migrations/snapshots/zalo-engagement-v510/apply-receipt.json)). **Công tắc `zalo.campaign_engagement.enabled` bật lại lúc 18:02:06 VN 12/11/2026** (revision `2026-11-12 11:02:06.56172+00`); App Server trên VPS khởi động lại ~18:06 và đã tham gia (bước 3). Theo dõi tới 12:10 VN 13/11 (bước 5, qua cao điểm sáng): ba hàm 0 lỗi, lúc cao điểm ~0,03 core (0,36% của 8 vCPU), VPS vẫn đọc công tắc; REST lúc cao điểm chậm hơn 12/11, nhanh hơn 11/11, không do tương tác (0,23% request REST). **Hạn theo dõi đổi 48 → 168 giờ lúc 17:02:34 VN 13/11** (bước 6). Nền: [Kiểm tra 12/11/2026](ZALO_CAMPAIGN_ENGAGEMENT.md#kiểm-tra-12112026).

## Vấn đề

Ba hàm `aka_agent_register/record/read_campaign_engagement` cùng gọi `aka_agent_campaign_engagement_batch`. Cột `organization_id`, `staff_id`, `account_id` tương quan với nhau (tài khoản thuộc một nhân viên, nhân viên thuộc một tổ chức), nên planner ước tính "các dòng của một nhân viên" chỉ ~1 dòng và chọn đi từ phía nhân viên:

- **Đăng ký** (CTE `sources`): đi từ mọi chiến dịch của nhân viên rồi đọc mọi kết quả gửi Zalo thành công của từng chiến dịch, cuối cùng mới so với vài `detailId` cần đăng ký. Đo trên production (chỉ đọc): staff 1988, 36 chiến dịch, ~68 nghìn kết quả: **19,5 s, 346.587 buffer** (20.801 đọc đĩa) cho một lượt, vượt trần 15 s của hàm. Bước đối chiếu sự kiện Chat (`matches`) và câu trả kết quả cuối quét mọi dòng tương tác của (tổ chức, nhân viên).
- **Ghi sự kiện / tra theo dõi**: quét mọi lượt theo dõi còn hạn của nhân viên (index catalog) hoặc của tài khoản (index deadline) thay vì tra đúng người nhận.
- **Quét nguồn còn treo lúc đăng nhập**: lặp qua mọi chiến dịch của nhân viên (staff 1190 có 8.859 chiến dịch).

Chi phí tăng theo lịch sử gửi, nên tháng 10 đã thấy hàm đăng ký chậm dần (p95 VPS 0,4 s → 1,2 s trong 3 ngày) và bây giờ còn nặng hơn.

## Thay đổi

[Migration](../migrations/migration_v510_zalo_engagement_id_driven_lookups.sql) chỉ thay thân `aka_agent_campaign_engagement_batch` (giữ chữ ký, owner, SECURITY DEFINER, VOLATILE, `search_path`, `statement_timeout=15s`, ACL; preflight đòi đúng thân V341 `2bacb504…`, postflight kiểm `md5(prosrc)=dd6cf2bd…`):

- Nhánh đăng ký: lấy mảng `detailId` một lần, mọi tra cứu dùng `CROSS JOIN LATERAL (… WHERE id = … LIMIT 1)` theo khóa chính (kết quả, chiến dịch, tài khoản, `zalo_accounts`, dòng tương tác); `LIMIT 1` ngăn planner gộp lại thành join đi từ phía nhân viên. Đối chiếu sự kiện Chat dùng `chat_runtime_engagement_reconcile` với đủ cột.
- Nhánh ghi sự kiện/tra theo dõi: mỗi sự kiện một lần tra `LATERAL … OFFSET 0`.
- Quét nguồn còn treo: đi theo partial index `auto_campaign_engagement_source` (chỉ chứa dấu pending) và kiểm chủ sở hữu từng dòng.
- Thêm `CREATE STATISTICS auto_campaign_engagement_owner_stats (dependencies) ON organization_id, staff_id, account_id, account_zalo_uid` cho bảng tương tác và `ANALYZE` (bảng nhỏ, dưới 1 giây). Thiếu thống kê này, câu tra sự kiện vẫn chọn index catalog/deadline dù đã viết lại.
- Nhánh nạp danh mục lúc khởi động và tra theo operation giữ nguyên (đã tra theo khoảng `tracking_until` và theo index operation).

Không đổi bảng/index/quyền/công tắc, không cần phát hành Desktop/App Server/Chat. [Rollback](../migrations/rollback_v510_zalo_engagement_id_driven_lookups.sql) trả đúng thân V341 và bỏ thống kê.

## Kiểm chứng

`node scripts/run-zalo-engagement-v510-smoke.cjs` (PostgreSQL 17 riêng, `LC_ALL=C`): V339 → V341 → đo → V510 → đo → chạy lại bị từ chối → rollback về đúng md5 V341 → áp lại V510 → 203 dòng kiểm thử cũ (`scripts/fixtures/zalo-engagement/assertions.sql`) → bài tranh chấp khóa Chat. Dữ liệu đo ([scale_v510.sql](../scripts/fixtures/zalo-engagement/scale_v510.sql)): 2.000 nhân viên, một nhân viên có 40 chiến dịch, 70 nghìn kết quả và 50 nghìn lượt theo dõi còn hạn; mỗi hàm gọi 7 lần (PL/pgSQL đổi sang generic plan sau 5 lần), lấy lượt tệ nhất.

| Số dòng đọc trong một lượt gọi | V341 | V510 |
|---|---:|---:|
| Đăng ký: kết quả gửi | 140.013 | 17 |
| Đăng ký: dòng tương tác | 50.008 | 7 |
| Đăng ký: chiến dịch | 60.061 | 9 |
| Ghi sự kiện: dòng tương tác | 50.006 | 2 |
| Quét nguồn còn treo: kết quả gửi / chiến dịch | 4 / 6 | 4 / 2 |

Production (chỉ đọc, ép generic plan): câu lấy nguồn mới cho staff 1988 chạy **4,2 ms, 59 buffer** (trước 19,5 s); câu xóa dấu pending, đối chiếu Chat và trả kết quả đều tra khóa chính; quét nguồn còn treo cho staff 1190 292 ms lúc trang nguội vì còn 368 dấu pending sót từ 06/10 (client tự dọn ở lần khôi phục đầu sau khi bật). Câu tra sự kiện cần thống kê mới nên chỉ kiểm được sau khi apply.

## Triển khai

1. **Đã làm 17:46:02–17:46:05 VN 12/11** (REST p50 45 ms, 0 lỗi 5xx trước đó): PostgREST nạp lại schema 17:46:04→17:46:12 (truy vấn schema 5,7 s), phút 17:46 p99 REST 995 ms, 0 lỗi 5xx/503. Hậu kiểm đạt: thân `md5(prosrc)=dd6cf2bd…` (`md5(pg_get_functiondef)=6b40a8b7b51490287f7b39cb6b3c62ba`), owner/ACL/cấu hình và quyền 3 hàm bọc giữ nguyên, thống kê có phụ thuộc `staff_id→organization_id` 1,0 và `account_id→staff_id` 1,0, câu tra sự kiện (generic plan, staff 936) dùng `auto_campaign_engagement_target` với 6 điều kiện, 3 buffer (trước: index catalog, 688 buffer). Lúc công tắc tắt, hàm trả về ngay nên apply không đổi hành vi. Kiểm: sổ migration `md5(statements[1])` = md5 file, `md5(prosrc)=dd6cf2bd1f75998521d98ee46d8fff0e`, `pg_statistic_ext_data.stxddependencies` có dữ liệu, EXPLAIN generic câu tra sự kiện dùng `auto_campaign_engagement_target` với 6 điều kiện.
2. Bật công tắc ngoài giờ cao điểm: `UPDATE auto_system_settings SET value='true' WHERE key='zalo.campaign_engagement.enabled'`. Desktop 9.x và Chat nhận trong khoảng 1 phút.
3. **Khởi động lại App Server trên VPS** (VPS gửi ~70% lượt Zalo tới người). Từ 11:41 VN 12/11 tiến trình App Server không còn đọc công tắc dù vẫn gửi bình thường; chưa rõ vì sao (bộ nhớ đệm `EngagementConfigCache` không có gì tự thoát nếu một lượt đọc treo hoặc đồng hồ máy lùi). Sau khởi động phải thấy VPS gọi `aka_agent_register_campaign_engagement` trong `edge_logs`.
4. Ba phút đầu (18:02:06–18:04:50): 21 dòng mới của 9 nhân viên (18 tin nhắn, 3 lời mời); đăng ký từ Desktop 13 lượt TB 13,5 ms, 890 buffer/lượt (tháng 10: 169,6 ms, 44.095 buffer), từ Chat 4 lượt TB 13,5 ms, 314 buffer; đọc (danh mục lúc khởi động) Desktop TB 24,6 ms, Chat 6,6 ms; 0 lỗi; VPS chưa tham gia. Sau khi khởi động lại App Server (~18:06): VPS đọc công tắc mỗi phút, tới 18:09 có 58 lượt từ VPS, 14 từ Chat, 27 từ Desktop (54 nhân viên, 2 dấu đã xem); từ lúc bật tới 18:09:21 ba hàm tốn tổng 3,9 s chạy DB (đăng ký VPS 93 lượt TB 18,5 ms, 572 buffer); REST toàn hệ p50 44–48 ms, 0 lỗi 5xx; 8 lỗi 406 `auto_campaigns` lúc khởi động là hành vi sẵn có. Tiếp tục theo dõi qua một buổi sáng cao điểm: `pg_stat_statements` của ba hàm (trung bình nên dưới ~20 ms, vài trăm buffer/lượt), độ trễ `edge_logs`, số dòng mới trong `auto_campaign_detail_zalo_engagement`. Có vấn đề thì đặt lại `false` (không cần rollback V510).
5. **Theo dõi 13/11/2026 (đọc 09:17–09:35 VN, chỉ đọc).** Từ lúc bật (18:02:06 12/11) tới 09:17 13/11, ba hàm chạy 18.575 lượt, tổng **152 s chạy DB, trung bình 0,003 core** (0,035% của 8 vCPU), TB 8,2 ms/lượt:

   | Hàm | Desktop | VPS (`service_role`) | Chat |
   |---|---|---|---|
   | Đăng ký | 1.355 lượt, 10,6 ms, 436 buffer | 11.624 lượt, 9,1 ms, 428 buffer | 729 lượt, 8,9 ms, 338 buffer |
   | Ghi sự kiện | 177 lượt, 4,1 ms | 1.492 lượt, 4,2 ms | 79 lượt, 4,3 ms |
   | Đọc | 591 lượt, 5,5 ms | 2.236 lượt, 5,6 ms | 292 lượt, 8,0 ms |

   Tháng 10 (V341) đăng ký TB 169,6 ms, 44.095 buffer/lượt. Qua PostgREST: 18.158 lượt (0,11% số request REST; VPS 15.945, Desktop 162 IP), **0 lỗi**, p50 52 ms, p99 163 ms (gồm đường mạng); 15 lượt > 1 s, trừ một lượt (21:06) đều rơi đúng các phút PostgREST thay bộ kết nối (đoạn dưới). `postgres_logs` không có dòng lỗi, quá giờ hay chờ khóa nào nhắc hàm tương tác. REST toàn hệ 18:00–09:00 so với cùng giờ hôm trước: p50 bằng nhau (44–46 ms), p95/p99 bằng hoặc thấp hơn trừ giờ có DDL. VPS vẫn đọc công tắc 50–60 lần/giờ lúc đang gửi (bộ đệm cấu hình chưa kẹt lại). Dữ liệu: 17.821 dòng mới (13.198 tin nhắn, 4.623 lời mời; 332 nhân viên, 690 tài khoản), đã có 1.345 đã xem, 247 phản hồi, 67 cảm xúc, 125 kết bạn; giờ đông nhất 4.615 dòng (08:00–09:00 13/11); bảng 66 MB cho 107.487 dòng (~645 byte/dòng kể cả index), 1.158 dòng chết; còn 169 dấu chờ đăng ký (163 từ trước khi bật, cũ nhất 06/10; index 104 kB).

   Đuôi chậm của REST các ngày này không do tương tác. Mỗi lần nạp lại schema (mọi DDL) PostgREST tạo lại cả pool 70 kết nối cùng lúc (`postgrest_logs`: "Connection Pool initialized with a maximum size of 70 connections"), rồi cả pool hết tuổi thọ 30 phút cùng lúc và được thay một lượt. Lấy mẫu `pg_stat_activity` 0,2 giây/lần qua đợt 09:33 13/11: 65/71 kết nối `authenticator` có `backend_start` 09:33:50–09:33:59; 09:33:55–09:34:10 có 60–65 backend hoạt động, ~22 chạy CPU và ~11 chờ `LWLock:LockManager` (trước đó ~2 và ~0), giảm dần tới 09:34:30; ba hàm tương tác chiếm 0,8% thời gian DB của cửa sổ 72 giây đó (129 lượt, đăng ký VPS TB 48 ms lúc nghẽn). 12/11 07:00–18:00 VN (công tắc còn tắt) 95% request > 1 giây (46.353/48.856) nằm trong 43 phút nghẽn như vậy; nhịp 13/11 là :03:47/:33:47 vì lần nạp lại cuối là V514 lúc 23:03:47 VN 12/11.

   **Kiểm lại sau cao điểm sáng (đọc 12:05–12:15 VN 13/11, chỉ đọc).** Cửa sổ 09:17:53–12:08:29 (2 giờ 51 phút, gồm cao điểm): ba hàm chạy 22.755 lượt, **298 s chạy DB, trung bình 0,029 core** (0,36% của 8 vCPU), TB 13,1 ms/lượt:

   | Hàm | Desktop | VPS (`service_role`) | Chat |
   |---|---|---|---|
   | Đăng ký | 3.623 lượt, 14,3 ms, ~323 buffer | 12.580 lượt, 15,0 ms, ~385 buffer | 1.136 lượt, 11,4 ms, ~318 buffer |
   | Ghi sự kiện | 449 lượt, 9,0 ms | 2.133 lượt, 8,9 ms | 146 lượt, 4,7 ms |
   | Đọc | 2.004 lượt, 8,4 ms | 684 lượt, 5,9 ms | 0 lượt |

   Mỗi lượt lâu hơn đoạn 18:02–09:17 (đăng ký VPS 9,1 → 15,0 ms) trong khi buffer mỗi lượt không tăng (428 → ~385), tức chậm theo tải chung của giờ cao điểm chứ không làm thêm việc; lượt lâu nhất trên DB từ lúc bật là 2,8 s (`max_exec_time`; trần của hàm 15 s). Qua PostgREST 09:00–12:10: 23.189 lượt (0,23% số request REST), **0 lỗi**, 47 lượt > 1 s (lâu nhất 6,5 s, đăng ký từ VPS lúc 10 giờ); p50 đi theo p50 của cả REST (đăng ký VPS 61 / 149 / 132 ms các giờ 9/10/11, REST 52 / 108 / 111). VPS đọc công tắc 60 / 59 / 59 lần các giờ 9/10/11, lần cuối 12:10:19 (30 lần sau 11:41, mốc tiến trình kẹt hôm trước). `postgres_logs` không có lỗi, quá giờ hay chờ khóa nào của hàm tương tác; 45 câu quá giờ trong 09:00–12:00 đều là câu khác (`auto_campaign_details`, `contacts`, `auto_account_contacts`, `auto_run_steps`…). Dữ liệu tới 12:08: 43.284 dòng từ lúc bật (32.717 tin nhắn, 10.567 lời mời; 441 nhân viên, 1.068 tài khoản), 3.408 đã xem, 649 phản hồi, 206 cảm xúc, 322 kết bạn; giờ đông nhất 9.630 dòng (11:00–12:00); bảng 77 MB cho 132.947 dòng (~605 byte/dòng); vẫn 177 dấu chờ đăng ký (163 từ trước khi bật).

   REST toàn hệ cùng giờ ba ngày (p50 / p95 / p99 ms; số request > 1 s):

   | Giờ VN | 11/11 | 12/11 | 13/11 |
   |---|---|---|---|
   | 09 | 52 / 351 / 741; 14.877 | 59 / 341 / 579; 4.838 (sự cố DB chỉ đọc 09:06–09:26) | 52 / 225 / 452; 4.347 |
   | 10 | 187 / 793 / 1.377; 95.699 | 60 / 315 / 547; 8.000 | 108 / 409 / 594; 5.921 |
   | 11 | 160 / 686 / 911; 20.977 | 55 / 289 / 591; 5.936 | 111 / 466 / 669; 5.930 |

   p50 lúc 10–11 giờ gấp đôi 12/11 nhưng thấp hơn 11/11; phần tăng nằm ở PostgREST/DB (`x_envoy_upstream_service_time` p50 72–76 ms, 12/11 13–20 ms), không ở đường mạng. 10:00–12:00 hôm nay nhiều việc chiến dịch nhất trong ba ngày: 81.492 lượt `aka_agent_write_action_result_v1` (12/11: 57.821, 11/11: 73.324), VPS gửi nhiều hơn 12/11 35–39% request. Tương tác chỉ chiếm 0,23% request REST và ~0,03 core nên không phải thứ làm REST chậm. 83% request > 1 s của 09:00–12:00 (13.505/16.198) nằm trong 12 phút PostgREST thay pool (:03, :04, :33, :34); ngoài ra có một đợt 5 giây lúc 09:45:30 (1.181 lượt, 2 lượt là tương tác), chưa rõ nguồn (cron CRM `reconcile_aka_order_org_status` chạy 09:45:00–09:45:19).
6. **Đổi hạn theo dõi 48 → 168 giờ lúc 17:02:34 VN 13/11** (người dùng chọn "Đổi ngay"): `UPDATE auto_system_settings SET value='168', updated_at=now() WHERE id=63 AND key='zalo.campaign_engagement.tracking_window_hours' AND value='48'` qua `supabase db query --linked`, kèm guard md5 thân hàm `dd6cf2bd…`. Chỉ sửa dữ liệu nên không nạp lại schema; revision (`updated_at` của dòng `enabled`) giữ nguyên nên lượt đang chờ đăng ký không bị từ chối. Lượt đăng ký từ đó nhận hạn 168 giờ (20 giây đầu: 18/18 lượt của VPS, Desktop và Chat), lượt đã đăng ký trước giữ 48 giờ; 0 lỗi REST, 0 dòng lỗi trong `postgres_logs`. Chưa đổi theo: App Server trên VPS chỉ giữ ~73 nghìn lượt nên thực tế vẫn ~1 ngày (mục dưới); chữ "48 giờ" trong báo cáo Web/iOS/Desktop/email/Excel (9 chỗ): người dùng chốt không hiển thị thời hạn cho khách (hạn là cấu hình hệ thống, sẽ còn đổi), đã bỏ ở nhánh `claude/engagement-labels-no-window` (PR akaAgent #665 vào `dev_3`, WebApp #223 vào `dev_1`) (chưa commit, chưa phát hành/deploy); hằng số `EFFECTIVENESS_TRACKING_WINDOW_MS` (48 giờ) giữ nguyên, chỉ quyết định khi nào hiện dòng "vẫn đang được cập nhật". Gỡ: đặt lại `'48'`; lượt đăng ký trong lúc để 168 giữ hạn 168 giờ.

## Chi phí còn lại khi bật

- Mỗi lượt gửi thành công tới người thêm một lần UPDATE `auto_campaign_details` để xóa dấu pending (không HOT vì partial index trên `data`); 13/11 tối đa 9.630 lượt/giờ (11:00–12:00).
- Bảng tương tác ~605 byte/dòng kể cả index; 12/11 18:02 → 13/11 12:08 thêm 43.284 dòng (~26 MB), giờ đông nhất 9.630 dòng (~5,8 MB). Chưa có cơ chế dọn.
- Bộ nhớ lượt theo dõi trong mỗi tiến trình Desktop/App Server (`EngagementWatchCache`, `src/shared/zaloCampaignEngagement.ts`) giới hạn 64 MB, tính mỗi lượt bằng 2 × độ dài JSON (13/11 trung bình 459 ký tự) ⇒ ~73 nghìn lượt; không tự bỏ lượt đã hết hạn, đầy thì bỏ lượt cũ nhất và bỏ qua sự kiện của chúng. App Server trên VPS giữ lượt của mọi tài khoản Server không Chat (13/11 16:40: 59.487/75.237 lượt đang theo dõi), nên ngày bận chỉ theo dõi được khoảng một ngày gần nhất thay vì hạn đã đặt (48 giờ, từ 17:02 VN 13/11 là 168 giờ); Desktop (tối đa ~1.200 lượt/máy) không bị. Tháng 10, dấu đến sau 24 giờ chiếm 3–9% (đã xem 6%, phản hồi 9%, cảm xúc 3%, kết bạn 7%).
- Hạn 168 giờ (từ 13/11): số lượt đang theo dõi tăng khoảng 3,5 lần (ước ~500 nghìn lượt vào ngày thường); bảng không lớn nhanh hơn vì mỗi lượt gửi vẫn một dòng. Phản hồi và đồng ý kết bạn khớp theo người nhận nên hạn dài dễ tính một tin trả lời cho nhiều lượt gửi tới cùng người; đã xem và thả cảm xúc khớp theo mã tin.
- Dữ liệu từ 06/10 tới lúc bật không bù lại được.
