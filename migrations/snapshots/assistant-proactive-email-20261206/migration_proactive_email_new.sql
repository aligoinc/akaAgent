-- Tin chủ động Trợ lý aka (V697, docs/AKA_ASSISTANT_PROACTIVE.md): tin MỚI về việc kẹt kèm EMAIL NGAY.
-- Người dùng chốt 06/12/2026: "Chiến dịch tạm dừng, tài khoản mất đăng nhập. Có gửi mail."
--
-- Trước bản này: tin mới (A1 chiến dịch bị hệ thống tạm dừng, A2 tài khoản mất đăng nhập / checkpoint) chỉ vào hộp Trợ lý aka +
-- đẩy iPhone; email chỉ có ở lượt nhắc sau 24 giờ chưa đọc. Khoảng 74 % tin không được đọc và chỉ 11 tài khoản có iPhone nhận
-- đẩy, nên phần lớn khách biết việc kẹt trễ một ngày.
--
-- Bản này chỉ đổi MỘT câu trong private.aka_agent_proactive_tick (bước c, lượt 'new'): tham số p_email của
-- private.aka_agent_proactive_emit từ false thành điều kiện dưới đây. Không đổi bảng, cột, hàm khác, quyền, lịch pg_cron.
--   Kèm email khi ĐỦ các điều kiện:
--     1. "email" trong ai_assistant.proactive không phải false, và "emailNew" là true hoặc không có (thiếu = bật; giá trị khác
--        true đều là tắt). Tắt riêng email của tin mới mà giữ email của lượt nhắc: thêm "emailNew": false vào
--        ai_assistant.proactive (có hiệu lực ở lượt tick kế, không cần gỡ).
--     2. Chưa quá trần tin mỗi ngày của người đó (dailyCap + stuckExtra = 5), như lượt đẩy.
--     3. Nhóm tin có ít nhất một việc A1 / A2 CHƯA được báo trong 24 giờ qua (cùng chiến dịch / tài khoản đã báo thì không gửi
--        email lần nữa). Tin chỉ có A3 (hết data) / A4 (app máy tính chưa mở) không kèm email.
--   Không xét "năm tin gần nhất chưa đọc" (luật đó chỉ để thôi đẩy): email là kênh tới người không mở app.
--   Phần còn lại do aka_agent_proactive_emit lo như lượt nhắc: chỉ khi khách bật nhận email, tới địa chỉ đã xác nhận (tối đa 5),
--   notifications.delivery_mode = live, trần notifications.email.hourly_cap (20 thông báo / tài khoản / giờ). Email đi theo hạn
--   mức mỗi phút và cờ email lỗi như mọi email thông báo (xếp nhóm ưu tiên 1: sự kiện, trước báo cáo).
--   Lượt nhắc sau remindHours (24 giờ) giữ nguyên, vẫn kèm email.
-- Ước lượng trên dữ liệu 01–05/12/2026: thêm 113–223 email / ngày tới 77–147 tài khoản, mỗi tài khoản tối đa 5 email / ngày.
--
-- An toàn: kiểm md5 của pg_get_functiondef trước và sau; hàm đang chạy khác bản đọc 06/12/2026, hoặc câu cần thay không xuất
-- hiện đúng một lần, thì báo lỗi và không đổi gì. Chủ hàm, quyền, SECURITY DEFINER, search_path, statement_timeout giữ nguyên
-- (CREATE OR REPLACE từ chính định nghĩa đang chạy).
--   md5 trước 20a503a99217495d3c15fa33f4f60ad5 (8.525 ký tự) → sau e7178721c04ae580742fa8b71121607c (9.514 ký tự).
-- Bản tick đã áp scripts/sql/assistant-proactive-email-loi/migration_proactive_email_loi.sql (tin A6, thêm bước a2 ở chỗ khác)
-- cũng được nhận; hai bản vá áp theo thứ tự nào cũng ra cùng một bản:
--   md5 trước 935a62b79bc9ca31f1c96fa765b245d6 (đã có A6) → sau eb455f2a45f7f40bad36b218633baa75.
-- Kiểm: PGBIN=/usr/lib/postgresql/16/bin sh scripts/test-assistant-proactive-email-sql.sh
-- Gỡ: rollback_proactive_email_new.sql (trả đúng md5 trước).
BEGIN;
DO $do$
DECLARE
  v_proc constant regprocedure := 'private.aka_agent_proactive_tick(timestamptz)'::regprocedure;
  v_def text := pg_get_functiondef(v_proc);
  v_before constant text := md5(v_def);
  v_old constant text := $q$
      PERFORM private.aka_agent_proactive_emit(r.staff_id, r.organization_id, v_ids, 'new', v_push, false, p_now);
$q$;
  v_new constant text := $q$
      -- Email ngay cho việc kẹt (06/12/2026): nhóm có chiến dịch bị tạm dừng (A1) hoặc tài khoản mất đăng nhập (A2) chưa được báo
      -- trong 24 giờ thì kèm email, theo trần mỗi ngày như lượt đẩy; không xét "năm tin chưa đọc" (email là để tới người không
      -- mở app). Tắt riêng: "emailNew": false trong ai_assistant.proactive. Lượt nhắc sau remindHours vẫn kèm email như trước.
      PERFORM private.aka_agent_proactive_emit(r.staff_id, r.organization_id, v_ids, 'new', v_push,
              coalesce((c ->> 'email')::boolean, true) AND coalesce(c ->> 'emailNew', 'true') = 'true' AND v_today < v_cap
              AND EXISTS (SELECT 1 FROM private.auto_assistant_signals s
                           WHERE s.id = ANY (v_ids) AND s.code IN ('A1', 'A2')
                             AND NOT EXISTS (SELECT 1 FROM private.auto_assistant_signals o
                                              WHERE o.staff_id = s.staff_id AND o.code = s.code AND o.subject_key = s.subject_key
                                                AND o.id <> s.id AND o.sent_at > p_now - interval '24 hours')), p_now);
$q$;
BEGIN
  IF v_before NOT IN ('20a503a99217495d3c15fa33f4f60ad5', '935a62b79bc9ca31f1c96fa765b245d6') THEN
    RAISE EXCEPTION 'proactive email: private.aka_agent_proactive_tick đang chạy khác bản đọc 06/12/2026 (md5 %)', v_before;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) THEN
    RAISE EXCEPTION 'proactive email: câu PERFORM của lượt ''new'' không xuất hiện đúng một lần';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
  v_def := pg_get_functiondef(v_proc);
  IF md5(v_def) IS DISTINCT FROM (CASE v_before WHEN '20a503a99217495d3c15fa33f4f60ad5' THEN 'e7178721c04ae580742fa8b71121607c'
                                                WHEN '935a62b79bc9ca31f1c96fa765b245d6' THEN 'eb455f2a45f7f40bad36b218633baa75' END) THEN
    RAISE EXCEPTION 'proactive email: kết quả sau khi thay khác bản đã kiểm (md5 %)', md5(v_def);
  END IF;
END
$do$;
COMMIT;
