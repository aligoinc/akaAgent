# Index thừa ở bảng gateway chat cũ / CRM (03/12/2026)

Tài liệu để báo chủ bảng. **Không apply, không có migration**: `messages`, `contacts` (gateway chat cũ `akabiz-zalo-gateway`, ghi
qua `akachat_ingest_messages_v2`) và `message_gom` (CRM / Pancake) không thuộc akaAgent. Chủ bảng quyết định và tự chạy.

Đo trên akachat `cgjbsmqtfhqvttudyjzq` lúc khoảng 17:11 VN 03/12/2026, chỉ đọc. Bộ đếm `idx_scan` tính từ lần khởi động 28/09 22:33
VN, khoảng 66 ngày. Định nghĩa lấy bằng `pg_get_indexdef`.

## Đề xuất bỏ

| Chỉ mục | Định nghĩa | Kích thước | Lượt đọc | Lý do |
|---|---|---|---|---|
| `messages.idx_messages_unique` | UNIQUE `(shop_id, uid_from, date_action, type)` WHERE cả 4 cột NOT NULL | 9.718 MB | 0 | Trùng `idx_messages_unique_full` |
| `messages.idx_messages_shop_id` | `(shop_id)` | 610 MB | 89.549 | Trùng cột đầu `idx_messages_shop_message`; báo cáo Zalo đang dùng, cần chủ báo cáo xác nhận |
| `messages.idx_messages_shop_staff_date` | `(shop_id, staff_id, date_action)` WHERE `sender_type = 'ADMIN'` | 0 byte, INVALID | 0 | Chưa từng dựng xong |
| `messages.idx_messages_shop_sender_date` | `(shop_id, sender_type, date_action)` | 0 byte, INVALID | 0 | Chưa từng dựng xong |
| `messages.idx_messages_shop_zalo_conversation_date` | `(shop_id, zalo_conversation_uid, date_action DESC)` | 0 byte, INVALID | 0 | Chưa từng dựng xong |
| `contacts.idx_contacts_last_updated_time` | `(last_updated_time DESC)` | 741 MB | 0 | Không ai đọc |
| `message_gom.idx_message_gom_question_embedding` | HNSW `(question_embedding vector_cosine_ops)` WHERE `question_embedding IS NOT NULL` | 921 MB | 0 | Tìm kiếm embedding không được gọi |

Bỏ hết bảng trên trả lại khoảng 12 GB đĩa (9.718 + 610 + 741 + 921 MB).

### `messages.idx_messages_unique`

- `idx_messages_unique_full` là UNIQUE trên đúng 4 cột, không điều kiện (7.391 MB, 26.860 lượt đọc). Chỉ mục duy nhất coi NULL là
  khác nhau, nên `idx_messages_unique_full` chặn trùng trên đúng tập dòng mà `idx_messages_unique` chặn (dòng đủ 4 cột). Bỏ
  `idx_messages_unique` không nới ràng buộc nào.
- Không ràng buộc nào dựa vào nó (`pg_constraint.conindid`).
- Hàm `akachat_ingest_messages_v2(jsonb)` (md5 định nghĩa `2e52931a…`; nguồn gateway
  `server/migrations/20260812_message_identity_ledger_v2.sql` dòng 1668 và 1811) bắt `unique_violation` và nhận cả hai tên. Sau
  khi bỏ, dòng trùng sẽ báo tên `idx_messages_unique_full` và vẫn được bắt.
- Upsert của gateway (`server/src/repositories/messageRepository.js` dòng 102, `onConflict "shop_id,uid_from,date_action,type"`
  không kèm điều kiện) chỉ suy ra được chỉ mục duy nhất không phải một phần, tức đang dùng `idx_messages_unique_full`. Chú thích
  dòng 100 ("match idx_messages_unique") nên sửa theo.
- `server/src/config/schema.sql` dòng 173 (gateway `origin/main` `15d7311`) còn `CREATE UNIQUE INDEX IF NOT EXISTS
  idx_messages_unique`. Code không đọc file này lúc khởi động, nhưng nếu ai chạy tay lại file sau khi bỏ thì lệnh sẽ dựng lại
  9,7 GB không CONCURRENTLY và khoá ghi `messages` suốt lúc dựng. Nên xoá dòng này cùng lúc với việc bỏ chỉ mục.
- Lợi: 9,7 GB đĩa. Mỗi dòng mới (12,2 triệu dòng từ 28/09) bớt một lượt kiểm trùng và ghi vào chỉ mục 9,7 GB.

### `messages.idx_messages_shop_id`

- 89.549 lượt đọc, gần nhất 01:15 VN 03/12, đúng giờ job báo cáo Zalo. Migration SqlServerDashboard
  `supabase/migrations/20261026075324_zalo_report_rollup.sql` dòng 12–14 ghi rõ báo cáo dựa vào
  `BitmapAnd(idx_messages_date_action, idx_messages_shop_id)`.
- EXPLAIN 03/12, ẩn chỉ mục bằng `hypopg_hide_index` (chỉ trong phiên), câu 1 shop × 1 ngày:
  - shop khoảng 50 tin / ngày: BitmapAnd chuyển sang `idx_messages_shop_message (shop_id, message_id)` (658 MB), chi phí 293 → 297;
  - shop nhiều tin nhất: planner dùng `idx_messages_date_action`, không dùng chỉ mục này, kế hoạch không đổi.
- Cần chủ báo cáo Zalo (SqlServerDashboard) xác nhận trước khi bỏ. `schema.sql` dòng 180 cũng còn lệnh tạo.

### Ba chỉ mục INVALID của `messages`

- `indisvalid = false`, `indisready = false`, 0 byte: lệnh dựng dừng ở bước đầu, chỉ mục chưa từng được đọc hay ghi. Lúc đo không
  có lệnh dựng nào đang chạy (`pg_stat_progress_create_index` rỗng).
- Hại duy nhất: `CREATE INDEX IF NOT EXISTS` cùng tên sẽ bỏ qua lặng lẽ, ai đọc file tưởng đã có chỉ mục. Báo cáo Zalo đã gặp
  chuyện này: migration rollup ghi `idx_messages_shop_sender_date` đang INVALID. Nguồn tạo: gateway
  `server/src/migrations/add_reports_functions.sql` dòng 9 và 14, `server/migrations/20260505_add_zalo_conversation_uid_to_messages.sql`
  dòng 13, `server/src/config/schema.sql` dòng 178.
- Bỏ không tốn gì. Nếu báo cáo còn cần chỉ mục nào, dựng lại bằng `CREATE INDEX CONCURRENTLY` sau khi bỏ bản INVALID.

### `contacts.idx_contacts_last_updated_time`

- 741 MB cho 679 nghìn dòng (phình vì cập nhật liên tục: 35,9 triệu lần cập nhật từ 28/09, 26,2 triệu lần không-HOT), 0 lượt đọc.
- `idx_contacts_shop_status_lastupd (shop_id, status, last_updated_time DESC)` (440 MB, 6.880 lượt đọc) phục vụ câu theo shop.
- Không hàm DB nào nhắc `last_updated_time`. Lệnh tạo ở `schema.sql` dòng 123.
- Bỏ thì mỗi lần cập nhật không-HOT bớt một lượt ghi chỉ mục. Cập nhật vẫn không thành HOT được, vì
  `idx_contacts_shop_status_lastupd` còn chứa cột này.

### `message_gom.idx_message_gom_question_embedding`

- HNSW 921 MB, 0 lượt đọc; 123.185 dòng có embedding.
- Phục vụ hàm `search_gom_history` / `search_gom_history_v2` (`ORDER BY question_embedding <=> p_embedding`). Lúc đo không thấy
  lượt gọi nào. Tài liệu akaAgentChatApi `docs/ZALO_MESSAGE_GOM_AI_AGENT_CONTEXT_APIS.md` ghi các hàm `*_v2` là tìm Q&A theo
  embedding của hệ cũ, "để đợt sau".
- `message_gom` có 0 lần cập nhật HOT trong 456 nghìn lần cập nhật từ 28/09, nên mỗi lần cập nhật một dòng có embedding lại chèn
  thêm một nút HNSW (đắt).
- Còn định dùng tìm kiếm này thì giữ. Không dùng thì bỏ; khi cần lại thì dựng lại, hoặc chấp nhận quét tuần tự khoảng 123 nghìn
  vector.

## Cần chủ xác nhận

Có ít lượt đọc, chưa biết câu nào đọc (câu tay hay tính năng ít dùng). Không bỏ khi chủ chưa xác nhận.

| Chỉ mục | Định nghĩa | Kích thước | Lượt đọc | Lần đọc gần nhất (VN) |
|---|---|---|---|---|
| `messages.idx_messages_customer_id` | `(customer_id)` | 529 MB | 21 | 02/10 15:48 |
| `messages.idx_messages_agent_qa_cache_id` | `(agent_qa_cache_id)` | 520 MB | 1 | 02/11 11:47 |
| `messages.idx_messages_source` | `(source)` | 522 MB | 90 | 03/12 06:37 |

## Cách bỏ (cho chủ bảng)

1. Đo lại `pg_stat_user_indexes` (`idx_scan`, `last_idx_scan`) ngay trước khi bỏ. Lượt đọc tăng so với số trên thì tìm nguồn
   trước.
2. Chạy từng lệnh, mỗi lệnh một lần gửi, ngoài giao dịch, ngoài giờ cao điểm. `DROP INDEX CONCURRENTLY` không khoá đọc / ghi, chỉ
   chờ các giao dịch đang mở bảng kết thúc. Lệnh bị ngắt có thể để lại chỉ mục INVALID: chạy lại lệnh đó.

```sql
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_unique;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_shop_staff_date;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_shop_sender_date;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_shop_zalo_conversation_date;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_contacts_last_updated_time;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_message_gom_question_embedding;
-- chỉ khi chủ báo cáo Zalo đồng ý:
DROP INDEX CONCURRENTLY IF EXISTS public.idx_messages_shop_id;
```

3. Sửa các file nguồn còn lệnh tạo (gateway `schema.sql` dòng 123, 173, 178, 180; `add_reports_functions.sql` dòng 9, 14) để không
   ai dựng lại nhầm.

Bỏ chỉ mục không làm PostgREST nạp lại schema (`pgrst_drop_watch` không xét index). Gỡ bằng `CREATE INDEX CONCURRENTLY` đúng định
nghĩa ở bảng trên. `messages` có 53,5 triệu dòng (heap 33 GB), nên dựng lại lâu hơn trần 2 phút của Management API: cần phiên đặt
được `SET statement_timeout = 0;` trước.
