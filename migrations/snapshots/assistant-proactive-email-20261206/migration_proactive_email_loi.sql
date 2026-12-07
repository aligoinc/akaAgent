-- Tin chủ động Trợ lý aka (V697, docs/AKA_ASSISTANT_PROACTIVE.md): loại tin mới A6 "Email nhận thông báo đang lỗi".
-- Người dùng chốt 06/12/2026 ("Đồng ý với tất cả phương án của bạn, hãy bổ sung vào" — SqlServerDashboard
-- docs/email-loi-bounce-phuong-an-2026-11-27.md mục 14): ngoài email, Trợ lý aka báo cho khách khi địa chỉ email nhận thông báo
-- của họ đang bị ngừng gửi vì lỗi (bảng public.aka_email_loi do bộ đọc thư báo lỗi của dashboard ghi). Báo mọi loại lỗi đang bị
-- chặn, hiện địa chỉ đầy đủ, nhắc lại đúng một lần sau 7 ngày nếu chưa sửa.
--
-- CHƯA ÁP. Có thay đổi cấu trúc (hai ràng buộc CHECK) nên chỉ áp sau khi người dùng duyệt tệp này.
--
-- Bản này làm:
--   1. Nới hai ràng buộc CHECK cho mã 'A6' (không thêm bảng, cột, chỉ mục, job pg_cron):
--        private.auto_assistant_signals.auto_assistant_signals_code_check
--        private.auto_assistant_signal_prefs.auto_assistant_signal_prefs_code_check
--   2. private.aka_agent_proactive_item: thêm nhánh A6 (tiêu đề + câu theo loại lỗi, nút "Sửa email" kind
--      open_notification_settings, mức 'active'). Các nhánh A1–A5 không đổi.
--   3. public.aka_agent_control_assistant_proactive: nhận 'A6' ở set_pref và trả 'A6' trong prefs (bật / tắt loại tin).
--   4. Hàm mới private.aka_agent_proactive_detect_email_loi(p_now, p_budget_ms): đóng tin A6 khi việc đã hết, tạo tín hiệu A6
--      cho địa chỉ đang bị chặn (qua private.aka_agent_proactive_record như các loại khác).
--   5. Hàm mới public.aka_agent_notification_email_loi_notices(p_emails): chỉ đọc, chỉ service_role — tab "Email lỗi" của
--      dashboard hỏi "Trợ lý aka đã báo chưa / khách đã đọc chưa" (dashboard không đọc được schema private).
--   6. private.aka_agent_proactive_tick: thêm bước a2 gọi hàm dò ở mục 4, 5 phút một lần (phút chia 5 dư 2, cả ngày). Lỗi của
--      bước này chỉ ghi WARNING, không làm hỏng lượt tick (tin A1–A5 vẫn đi). Chấp nhận hai bản tick: bản production 06/12/2026
--      và bản đã áp scripts/sql/assistant-proactive-email/migration_proactive_email_new.sql (hai bản vá đổi hai chỗ khác nhau,
--      áp theo thứ tự nào cũng ra cùng kết quả).
--
-- Tin A6 hoạt động thế nào:
--   - Ai nhận: tài khoản có địa chỉ đang bị chặn (is_email_loi AND (chan_den IS NULL OR chan_den > now())) (a) còn nằm trong
--     danh sách nhận và kênh email đang bật, hoặc (b) là địa chỉ tự điền vừa bị aka_agent_notification_email_loi_remove bỏ khỏi
--     danh sách (cài đặt đang ghi updated_by_client = 'system', có lượt gửi email tới địa chỉ đó trong 30 ngày).
--   - Mỗi địa chỉ mỗi lần bị chặn: một tin; sau 7 ngày (tin đầu hết hạn ở tick) mà địa chỉ vẫn bị chặn: nhắc đúng một lần
--     ("Vẫn chưa xử lý: …"); sau đó thôi. Cờ đã gắn quá 21 ngày (aka_email_loi.updated_at) thì không tạo tin đầu nữa.
--     Việc hết rồi địa chỉ bị chặn lại (kể cả khi việc hết sau lúc tin đã hết hạn) là lần mới: tin đầu, không phải tin nhắc.
--     Tín hiệu đã đóng bị dọn sau 30 ngày; lúc đó nếu cờ vẫn còn và có thư trả về mới trong 21 ngày thì báo lại như tin đầu.
--   - Người đã tắt loại tin (hoặc ngoài nhóm gửi) bật lại trong lúc tín hiệu còn ghi bóng (3 ngày): tin đi ở lượt tick kế; quá
--     3 ngày thì lần bị chặn đó không báo nữa.
--   - Tin vào hộp Trợ lý aka và dải "Cần bạn xử lý", đẩy iPhone theo luật chung (giờ yên lặng 21:00–07:00, trần 5 tin / ngày,
--     "Đừng báo loại này"). Không kèm email: lượt 'new' chỉ kèm email cho A1 / A2, lượt nhắc 24 giờ của tick chỉ có A1 / A2.
--   - Tự đóng (5 phút một lần): cờ được gỡ, hết thời gian tạm dừng, khách bỏ / đổi địa chỉ, khách tắt kênh email, hoặc (trường
--     hợp b) khách đã tự sửa cài đặt nhận thông báo.
--   - Tắt riêng loại này không cần gỡ: thêm "signals": {"A6": false} vào auto_system_settings ai_assistant.proactive
--     (aka_agent_proactive_route trả 'off' → không tạo tin mới; tin đang chờ gửi chuyển về ghi bóng ở lượt tick kế).
--   - private.aka_agent_proactive_emit, _route, _record, _config không đổi: A6 xếp sau các loại khác trong tin gom, mức cảnh báo
--     'warning', category đẩy 'aka.proactive.open_notification_settings'.
--
-- An toàn: kiểm md5 của pg_get_functiondef trước và sau cho từng hàm sửa, đoạn cần thay phải xuất hiện đúng một lần; hai hàm
-- _record và _route (hàm dò dựa vào) phải đúng bản đã đọc; ràng buộc phải đúng nguyên văn đã đọc. Sai một điều kiện → báo lỗi,
-- không đổi gì (cả tệp là một giao dịch). Chủ hàm, quyền, SECURITY DEFINER, search_path, statement_timeout của các hàm sửa giữ
-- nguyên (CREATE OR REPLACE từ chính định nghĩa đang chạy).
--   private.aka_agent_proactive_item                 99949284971f3e24897ea2e1b3bf6a8a → fc739876a71113ae0df27b63a148e0cc
--   public.aka_agent_control_assistant_proactive     2f9a6863d3426ce6d27c7ee9a21264c5 → d195d8beab14dcf6ee5d1be16e7863e3
--   private.aka_agent_proactive_tick (bản production) 20a503a99217495d3c15fa33f4f60ad5 → 935a62b79bc9ca31f1c96fa765b245d6
--   private.aka_agent_proactive_tick (đã áp email)    e7178721c04ae580742fa8b71121607c → eb455f2a45f7f40bad36b218633baa75
-- Kiểm: PGBIN=/usr/lib/postgresql/16/bin sh scripts/test-assistant-proactive-email-loi-sql.sh
-- Gỡ: rollback_proactive_email_loi.sql (trả đúng md5 trước của các hàm; hai ràng buộc giữ bản đã nới, lý do ghi trong tệp gỡ).
BEGIN;
SET LOCAL lock_timeout = '10s';

-- ---------------------------------------------------------------- 0. Kiểm trước khi đổi
DO $do$
DECLARE v text; v_checks integer := 0;
BEGIN
  v := md5(pg_get_functiondef('private.aka_agent_proactive_item(private.auto_assistant_signals)'::regprocedure));
  IF v <> '99949284971f3e24897ea2e1b3bf6a8a' THEN
    RAISE EXCEPTION 'proactive email lỗi: private.aka_agent_proactive_item đang chạy khác bản đọc 06/12/2026 (md5 %)', v;
  END IF;
  v := md5(pg_get_functiondef('public.aka_agent_control_assistant_proactive(bigint, bigint, text, jsonb)'::regprocedure));
  IF v <> '2f9a6863d3426ce6d27c7ee9a21264c5' THEN
    RAISE EXCEPTION 'proactive email lỗi: public.aka_agent_control_assistant_proactive đang chạy khác bản đọc 06/12/2026 (md5 %)', v;
  END IF;
  v := md5(pg_get_functiondef('private.aka_agent_proactive_tick(timestamptz)'::regprocedure));
  IF v NOT IN ('20a503a99217495d3c15fa33f4f60ad5', 'e7178721c04ae580742fa8b71121607c') THEN
    RAISE EXCEPTION 'proactive email lỗi: private.aka_agent_proactive_tick đang chạy khác hai bản đã kiểm (md5 %)', v;
  END IF;
  v := md5(pg_get_functiondef('private.aka_agent_proactive_record(bigint, bigint, text, text, bigint, bigint, jsonb, text, bigint)'::regprocedure));
  IF v <> 'fc0d9d4a9e3ff447a257741fcce057a4' THEN
    RAISE EXCEPTION 'proactive email lỗi: private.aka_agent_proactive_record đang chạy khác bản đọc 06/12/2026 (md5 %)', v;
  END IF;
  v := md5(pg_get_functiondef('private.aka_agent_proactive_route(bigint, bigint, text)'::regprocedure));
  IF v <> 'bbdf1c8349655b1a831100717cca2cee' THEN
    RAISE EXCEPTION 'proactive email lỗi: private.aka_agent_proactive_route đang chạy khác bản đọc 06/12/2026 (md5 %)', v;
  END IF;
  -- Hai ràng buộc: đúng bản đọc 06/12/2026 (A1–A5) hoặc đã nới sẵn cho A6 (áp lại sau khi gỡ: bản gỡ không thu hẹp ràng buộc).
  FOR v IN
    SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
     WHERE (c.conrelid = 'private.auto_assistant_signals'::regclass AND c.conname = 'auto_assistant_signals_code_check')
        OR (c.conrelid = 'private.auto_assistant_signal_prefs'::regclass AND c.conname = 'auto_assistant_signal_prefs_code_check')
  LOOP
    v_checks := v_checks + 1;
    IF v NOT IN ($q$CHECK ((code = ANY (ARRAY['A1'::text, 'A2'::text, 'A3'::text, 'A4'::text, 'A5'::text])))$q$,
                 $q$CHECK ((code = ANY (ARRAY['A1'::text, 'A2'::text, 'A3'::text, 'A4'::text, 'A5'::text, 'A6'::text])))$q$) THEN
      RAISE EXCEPTION 'proactive email lỗi: ràng buộc mã tin khác bản đọc 06/12/2026 (%)', v;
    END IF;
  END LOOP;
  IF v_checks <> 2 THEN
    RAISE EXCEPTION 'proactive email lỗi: không thấy đủ hai ràng buộc mã tin (thấy %)', v_checks;
  END IF;
  IF to_regprocedure('private.aka_agent_proactive_detect_email_loi(timestamptz, integer)') IS NOT NULL
     OR to_regprocedure('public.aka_agent_notification_email_loi_notices(text[])') IS NOT NULL THEN
    RAISE EXCEPTION 'proactive email lỗi: hàm của bản này đã có sẵn (đã áp rồi?)';
  END IF;
END
$do$;

-- ---------------------------------------------------------------- 1. Ràng buộc: thêm mã 'A6'
DO $do$
DECLARE
  v_old constant text := $q$CHECK ((code = ANY (ARRAY['A1'::text, 'A2'::text, 'A3'::text, 'A4'::text, 'A5'::text])))$q$;
BEGIN
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
       WHERE c.conrelid = 'private.auto_assistant_signals'::regclass AND c.conname = 'auto_assistant_signals_code_check') = v_old THEN
    ALTER TABLE private.auto_assistant_signals
      DROP CONSTRAINT auto_assistant_signals_code_check,
      ADD CONSTRAINT auto_assistant_signals_code_check CHECK (code = ANY (ARRAY['A1', 'A2', 'A3', 'A4', 'A5', 'A6']));
  END IF;
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
       WHERE c.conrelid = 'private.auto_assistant_signal_prefs'::regclass AND c.conname = 'auto_assistant_signal_prefs_code_check') = v_old THEN
    ALTER TABLE private.auto_assistant_signal_prefs
      DROP CONSTRAINT auto_assistant_signal_prefs_code_check,
      ADD CONSTRAINT auto_assistant_signal_prefs_code_check CHECK (code = ANY (ARRAY['A1', 'A2', 'A3', 'A4', 'A5', 'A6']));
  END IF;
END
$do$;

-- ---------------------------------------------------------------- 2. Hàm dựng tin: nhánh A6
DO $do$
DECLARE
  v_proc constant regprocedure := 'private.aka_agent_proactive_item(private.auto_assistant_signals)'::regprocedure;
  v_def text := pg_get_functiondef(v_proc);
  v_old constant text := $q$
  ELSE
    v_title := 'App máy tính chưa mở';
$q$;
  v_new constant text := $q$
  ELSIF s.code = 'A6' THEN
    -- Email nhận thông báo đang lỗi (06/12/2026): máy chủ người nhận trả thư về, bộ đọc thư báo lỗi của dashboard ghi
    -- public.aka_email_loi. Hiện địa chỉ đầy đủ (không che dãy số): là địa chỉ của chính người nhận, để họ thấy chỗ gõ sai.
    -- data.remind = true: tin nhắc lại sau 7 ngày chưa sửa.
    v_name := left(btrim(coalesce(d ->> 'email', '')), 120);
    v_note := CASE WHEN coalesce(d ->> 'chanDen', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}'
                   THEN ' đến ' || to_char((d ->> 'chanDen')::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh', 'DD/MM') ELSE '' END;
    v_title := CASE d ->> 'loaiLoi'
                 WHEN 'khong_ton_tai' THEN 'Email nhận thông báo không tồn tại'
                 WHEN 'ten_mien_loi' THEN 'Tên miền email không nhận thư'
                 WHEN 'hop_thu_khoa' THEN 'Hộp thư nhận thông báo bị khóa'
                 WHEN 'hop_thu_day' THEN 'Hộp thư nhận thông báo đã đầy'
                 ELSE 'Email nhận thông báo đang lỗi' END;
    v_line := CASE d ->> 'loaiLoi'
                WHEN 'khong_ton_tai' THEN format('akaBiz không gửi được thư tới %s vì địa chỉ này không tồn tại. Nhập lại email đúng để tiếp tục nhận thông báo qua email.', v_name)
                WHEN 'ten_mien_loi' THEN format('akaBiz không gửi được thư tới %s vì tên miền của địa chỉ này không nhận thư. Kiểm tra lại phần sau chữ @ rồi nhập email đúng.', v_name)
                WHEN 'hop_thu_khoa' THEN format('akaBiz không gửi được thư tới %s vì hộp thư này đang bị khóa hoặc ngừng hoạt động. Đổi sang email khác để tiếp tục nhận thông báo.', v_name)
                WHEN 'hop_thu_day' THEN
                  CASE WHEN v_note <> ''
                       THEN format('akaBiz tạm ngừng gửi thư tới %s%s vì hộp thư đã đầy. Dọn hộp thư để nhận lại thông báo, hoặc đổi sang email khác.', v_name, v_note)
                       ELSE format('akaBiz đã ngừng gửi thư tới %s vì hộp thư đầy nhiều lần. Dọn hộp thư rồi thêm lại email này để xác nhận, hoặc đổi sang email khác.', v_name) END
                ELSE format('akaBiz %s gửi thư tới %s%s vì thư gửi tới địa chỉ này liên tục bị trả về. Kiểm tra lại hộp thư hoặc đổi sang email khác.',
                            CASE WHEN v_note <> '' THEN 'tạm ngừng' ELSE 'đã ngừng' END, v_name, v_note) END;
    IF d ->> 'remind' = 'true' THEN v_title := 'Vẫn chưa xử lý: ' || lower(left(v_title, 1)) || substr(v_title, 2); END IF;
    v_actions := jsonb_build_array(jsonb_build_object('kind', 'open_notification_settings', 'label', 'Sửa email'));
    v_level := 'active';
  ELSE
    v_title := 'App máy tính chưa mở';
$q$;
BEGIN
  IF (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) THEN
    RAISE EXCEPTION 'proactive email lỗi: nhánh ELSE (A4) của aka_agent_proactive_item không xuất hiện đúng một lần';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
  v_def := pg_get_functiondef(v_proc);
  IF md5(v_def) <> 'fc739876a71113ae0df27b63a148e0cc' THEN
    RAISE EXCEPTION 'proactive email lỗi: aka_agent_proactive_item sau khi thay khác bản đã kiểm (md5 %)', md5(v_def);
  END IF;
END
$do$;

-- ---------------------------------------------------------------- 3. Bật / tắt loại tin: nhận mã A6
DO $do$
DECLARE
  v_proc constant regprocedure := 'public.aka_agent_control_assistant_proactive(bigint, bigint, text, jsonb)'::regprocedure;
  v_def text := pg_get_functiondef(v_proc);
  v_old1 constant text := $q$IF v_code NOT IN ('A1', 'A2', 'A3', 'A4', 'A5') OR v_mode NOT IN ('on', 'off') THEN$q$;
  v_new1 constant text := $q$IF v_code NOT IN ('A1', 'A2', 'A3', 'A4', 'A5', 'A6') OR v_mode NOT IN ('on', 'off') THEN$q$;
  v_old2 constant text := $q$FROM unnest(ARRAY['A1', 'A2', 'A3', 'A4', 'A5']) AS k(code)$q$;
  v_new2 constant text := $q$FROM unnest(ARRAY['A1', 'A2', 'A3', 'A4', 'A5', 'A6']) AS k(code)$q$;
BEGIN
  IF (length(v_def) - length(replace(v_def, v_old1, ''))) <> length(v_old1)
     OR (length(v_def) - length(replace(v_def, v_old2, ''))) <> length(v_old2) THEN
    RAISE EXCEPTION 'proactive email lỗi: danh sách mã A1–A5 của aka_agent_control_assistant_proactive không xuất hiện đúng một lần mỗi chỗ';
  END IF;
  EXECUTE replace(replace(v_def, v_old1, v_new1), v_old2, v_new2);
  v_def := pg_get_functiondef(v_proc);
  IF md5(v_def) <> 'd195d8beab14dcf6ee5d1be16e7863e3' THEN
    RAISE EXCEPTION 'proactive email lỗi: aka_agent_control_assistant_proactive sau khi thay khác bản đã kiểm (md5 %)', md5(v_def);
  END IF;
END
$do$;

-- ---------------------------------------------------------------- 4. Hàm dò A6
CREATE FUNCTION private.aka_agent_proactive_detect_email_loi(p_now timestamp with time zone, p_budget_ms integer DEFAULT 3000)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  r record; v_sig private.auto_assistant_signals%ROWTYPE; v_has boolean; v_start timestamptz := clock_timestamp(); v_n integer := 0;
  v_route text; v_data jsonb; v_remind boolean;
BEGIN
  -- 1. Việc đã hết: cờ được gỡ / hết thời gian tạm dừng, khách bỏ hoặc đổi địa chỉ, tắt kênh email, hoặc (địa chỉ tự điền đã bị
  -- bỏ khỏi danh sách) khách đã tự sửa cài đặt. Tin chưa gửi thì bỏ, tin đã gửi thì rời dải "Cần bạn xử lý".
  -- Tín hiệu đã đóng vì hết hạn (tin đã gửi 7 ngày, ghi bóng 3 ngày) mà việc hết SAU đó: chỉ đổi lý do thành 'condition_cleared'
  -- (giữ trạng thái, mốc đóng), để lần bị chặn sau được báo như tin đầu. Thiếu bước này, lần bị chặn mới của cùng địa chỉ nhận tin
  -- "Vẫn chưa xử lý" (khi tin đầu đã hết hạn) hoặc không nhận gì (khi đã nhắc) — kiểm thử mô phỏng 06/12/2026.
  UPDATE private.auto_assistant_signals s
     SET status = CASE s.status WHEN 'pending' THEN 'dropped' WHEN 'shadow' THEN 'resolved' WHEN 'sent' THEN 'resolved' ELSE s.status END,
         reason = CASE WHEN s.status IN ('pending', 'shadow', 'sent') THEN coalesce(s.reason, 'condition_cleared') ELSE 'condition_cleared' END,
         resolved_at = CASE WHEN s.status IN ('pending', 'shadow', 'sent') THEN p_now ELSE s.resolved_at END,
         updated_at = p_now
   WHERE s.code = 'A6' AND (s.status IN ('pending', 'shadow', 'sent') OR s.reason = 'expired')
     AND NOT (
       EXISTS (SELECT 1 FROM public.aka_email_loi e
                WHERE e.email = s.data ->> 'email' AND e.is_email_loi AND (e.chan_den IS NULL OR e.chan_den > p_now))
       AND EXISTS (SELECT 1 FROM public.auto_email_notification_settings es
                    WHERE es.staff_id = s.staff_id AND es.is_delete IS NOT TRUE
                      AND CASE WHEN EXISTS (SELECT 1 FROM unnest(es.recipient_emails) AS x(e) WHERE lower(btrim(x.e)) = s.data ->> 'email')
                               THEN es.is_enabled ELSE es.updated_by_client = 'system' END));

  IF NOT EXISTS (SELECT 1 FROM public.aka_email_loi e WHERE e.is_email_loi AND (e.chan_den IS NULL OR e.chan_den > p_now)) THEN
    RETURN 0;
  END IF;

  -- 2. Địa chỉ đang bị chặn của từng tài khoản.
  FOR r IN
    WITH loi AS (
      SELECT e.email, e.loai_loi, e.chan_den, e.updated_at
        FROM public.aka_email_loi e
       WHERE e.is_email_loi AND (e.chan_den IS NULL OR e.chan_den > p_now)
    ), cand AS (
      -- (a) Địa chỉ còn trong danh sách nhận, kênh email đang bật (kể cả địa chỉ chưa xác nhận: thư xác nhận bị trả về).
      SELECT es.staff_id, l.email, l.loai_loi, l.chan_den, l.updated_at, false AS removed
        FROM public.auto_email_notification_settings es
        CROSS JOIN LATERAL unnest(es.recipient_emails) AS x(e)
        JOIN loi l ON l.email = lower(btrim(x.e))
       WHERE es.is_delete IS NOT TRUE AND es.is_enabled
      UNION
      -- (b) Địa chỉ tự điền đã bị aka_agent_notification_email_loi_remove bỏ khỏi danh sách (cài đặt ghi 'system'): nhận ra qua
      -- lượt gửi email tới địa chỉ đó trong 30 ngày. Khách tự sửa cài đặt sau đó thì thôi.
      SELECT es.staff_id, l.email, l.loai_loi, l.chan_den, l.updated_at, true
        FROM public.auto_email_notification_settings es
        CROSS JOIN LATERAL (SELECT DISTINCT lower(btrim(d.destination)) AS email
                              FROM public.auto_notification_deliveries d
                             WHERE d.staff_id = es.staff_id AND d.channel = 'email' AND d.created_at > p_now - interval '30 days') d
        JOIN loi l ON l.email = d.email
       WHERE es.is_delete IS NOT TRUE AND es.updated_by_client = 'system'
         AND NOT EXISTS (SELECT 1 FROM unnest(es.recipient_emails) AS x(e) WHERE lower(btrim(x.e)) = l.email)
    )
    SELECT c.staff_id, st.organization_id, c.email, c.loai_loi, c.chan_den, c.updated_at, c.removed
      FROM cand c
      JOIN public.org_staff st ON st.id = c.staff_id AND st.is_active IS TRUE AND st.deleted_at IS NULL
     ORDER BY c.staff_id, c.email
  LOOP
    EXIT WHEN clock_timestamp() - v_start > make_interval(secs => p_budget_ms / 1000.0);
    v_route := private.aka_agent_proactive_route(r.staff_id, r.organization_id, 'A6');
    CONTINUE WHEN v_route = 'off';
    v_data := jsonb_build_object('email', r.email, 'loaiLoi', r.loai_loi, 'chanDen', r.chan_den, 'removed', r.removed);
    SELECT * INTO v_sig FROM private.auto_assistant_signals s
     WHERE s.staff_id = r.staff_id AND s.code = 'A6' AND s.subject_key = 'email:' || r.email
     ORDER BY s.detected_at DESC, s.id DESC LIMIT 1;
    v_has := FOUND;
    IF v_has AND v_sig.status IN ('pending', 'shadow', 'sent') THEN
      -- Đang mở: chỉ ghi lại khi loại lỗi / hạn tạm dừng đổi (dải "Cần bạn xử lý" dựng câu từ data), hoặc khi người đã tắt
      -- loại tin vừa bật lại (ghi bóng → chờ gửi).
      IF NOT (v_sig.data @> v_data) OR (v_sig.status = 'shadow' AND v_route = 'send') THEN
        PERFORM private.aka_agent_proactive_record(r.staff_id, r.organization_id, 'A6', 'email:' || r.email, NULL, NULL, v_data, v_route, NULL);
        -- Ghi bóng → chờ gửi: tính 24 giờ chờ gửi từ lúc này. _record giữ mốc dò cũ, nên tín hiệu đã ghi bóng hơn một ngày bị bước
        -- hết hạn của chính lượt tick này bỏ ngay ('expired') và tin không bao giờ tới (kiểm thử mô phỏng 06/12/2026).
        IF v_sig.status = 'shadow' AND v_route = 'send' THEN
          UPDATE private.auto_assistant_signals SET detected_at = p_now, updated_at = p_now WHERE id = v_sig.id AND status = 'pending';
        END IF;
      END IF;
      CONTINUE;
    END IF;
    IF NOT v_has OR v_sig.reason = 'condition_cleared' THEN
      -- Lần bị chặn mới: tin đầu. Cờ gắn đã lâu (không có thư trả về mới trong 21 ngày) thì không báo: tín hiệu đã đóng bị dọn
      -- sau 30 ngày, thiếu mốc này thì địa chỉ không bao giờ được sửa sẽ bị báo lại mãi.
      CONTINUE WHEN r.updated_at <= p_now - interval '21 days';
      v_remind := false;
    ELSIF v_sig.status = 'resolved' AND v_sig.reason = 'expired' AND coalesce(v_sig.data ->> 'remind', 'false') <> 'true' THEN
      v_remind := true;    -- tin đầu đã hết 7 ngày mà địa chỉ vẫn bị chặn: nhắc đúng một lần
    ELSE
      CONTINUE;            -- đã nhắc rồi, hoặc tin chưa từng tới người này (đã tắt loại tin / ngoài nhóm gửi)
    END IF;
    PERFORM private.aka_agent_proactive_record(r.staff_id, r.organization_id, 'A6', 'email:' || r.email, NULL, NULL,
        v_data || jsonb_build_object('remind', v_remind), v_route, NULL);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END
$function$;
REVOKE ALL ON FUNCTION private.aka_agent_proactive_detect_email_loi(timestamp with time zone, integer) FROM PUBLIC;

-- ---------------------------------------------------------------- 5. Trạng thái tin cho tab "Email lỗi" của dashboard (chỉ đọc)
CREATE FUNCTION public.aka_agent_notification_email_loi_notices(p_emails text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  -- Mỗi địa chỉ: số tài khoản akaAgent được Trợ lý aka báo "email nhận thông báo đang lỗi" (tin A6, giữ 30 ngày), bao nhiêu tài
  -- khoản đã đọc (đã mở tin hoặc bấm nút), đã nhắc lại chưa. Không trả tên / mã tài khoản.
  WITH want AS (
    SELECT DISTINCT lower(btrim(e)) AS email FROM unnest(coalesce(p_emails, '{}'::text[])) AS e
     WHERE e IS NOT NULL AND btrim(e) <> '' LIMIT 500
  ), per_staff AS (
    SELECT w.email, s.staff_id,
           bool_or(s.sent_at IS NOT NULL) AS sent,
           bool_or(s.status = 'pending') AS pending,
           bool_or(s.sent_at IS NOT NULL AND s.data ->> 'remind' = 'true') AS reminded,
           bool_or(s.acted_at IS NOT NULL OR n.read_at IS NOT NULL) AS seen,
           min(s.sent_at) AS first_sent_at, max(s.sent_at) AS last_sent_at,
           max(greatest(n.read_at, s.acted_at)) AS last_seen_at
      FROM want w
      JOIN private.auto_assistant_signals s ON s.code = 'A6' AND s.subject_key = 'email:' || w.email
      LEFT JOIN public.auto_notifications n ON n.id = s.notification_id
     GROUP BY w.email, s.staff_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'email', t.email, 'accounts', t.accounts, 'sent', t.sent, 'seen', t.seen, 'pending', t.pending, 'reminded', t.reminded,
           'firstSentAt', t.first_sent_at, 'lastSentAt', t.last_sent_at, 'lastSeenAt', t.last_seen_at) ORDER BY t.email), '[]'::jsonb)
    FROM (SELECT p.email, count(*) AS accounts, count(*) FILTER (WHERE p.sent) AS sent, count(*) FILTER (WHERE p.seen) AS seen,
                 count(*) FILTER (WHERE p.pending AND NOT p.sent) AS pending, count(*) FILTER (WHERE p.reminded) AS reminded,
                 min(p.first_sent_at) AS first_sent_at, max(p.last_sent_at) AS last_sent_at, max(p.last_seen_at) AS last_seen_at
            FROM per_staff p GROUP BY p.email) t
$function$;
REVOKE ALL ON FUNCTION public.aka_agent_notification_email_loi_notices(text[]) FROM PUBLIC;
DO $do$
DECLARE v_role text;
BEGIN
  -- Như public.aka_agent_notification_email_loi_remove: chỉ service_role (dashboard và API dùng khoá service) được gọi.
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_notification_email_loi_notices(text[]) FROM %I', v_role);
      EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_proactive_detect_email_loi(timestamp with time zone, integer) FROM %I', v_role);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON FUNCTION private.aka_agent_proactive_detect_email_loi(timestamp with time zone, integer) FROM service_role;
    GRANT EXECUTE ON FUNCTION public.aka_agent_notification_email_loi_notices(text[]) TO service_role;
  END IF;
END
$do$;

-- ---------------------------------------------------------------- 6. tick: bước a2 gọi hàm dò A6
DO $do$
DECLARE
  v_proc constant regprocedure := 'private.aka_agent_proactive_tick(timestamptz)'::regprocedure;
  v_def text := pg_get_functiondef(v_proc);
  v_before constant text := md5(v_def);
  v_old constant text := $q$
    v_detected := private.aka_agent_proactive_detect_desktop(p_now, 4000);
  END IF;
$q$;
  v_new constant text := $q$
    v_detected := private.aka_agent_proactive_detect_desktop(p_now, 4000);
  END IF;
  -- a2. Dò A6 "email nhận thông báo đang lỗi" (06/12/2026): 5 phút một lần, cả ngày (tin tạo trong giờ yên lặng chờ tới 07:00).
  -- Lỗi của bước này không được làm hỏng lượt tick: chỉ ghi cảnh báo, tin A1–A5 vẫn đi.
  IF extract(minute FROM v_vn)::integer % 5 = 2 THEN
    BEGIN
      v_detected := v_detected + private.aka_agent_proactive_detect_email_loi(p_now, 3000);
    EXCEPTION WHEN others THEN
      RAISE WARNING 'aka_agent_proactive_detect_email_loi: % (%)', SQLERRM, SQLSTATE;
    END;
  END IF;
$q$;
BEGIN
  IF (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) THEN
    RAISE EXCEPTION 'proactive email lỗi: bước a (dò A4) của aka_agent_proactive_tick không xuất hiện đúng một lần';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
  v_def := pg_get_functiondef(v_proc);
  IF md5(v_def) IS DISTINCT FROM (CASE v_before WHEN '20a503a99217495d3c15fa33f4f60ad5' THEN '935a62b79bc9ca31f1c96fa765b245d6'
                                                WHEN 'e7178721c04ae580742fa8b71121607c' THEN 'eb455f2a45f7f40bad36b218633baa75' END) THEN
    RAISE EXCEPTION 'proactive email lỗi: aka_agent_proactive_tick sau khi thay khác bản đã kiểm (md5 %)', md5(v_def);
  END IF;
END
$do$;
COMMIT;
