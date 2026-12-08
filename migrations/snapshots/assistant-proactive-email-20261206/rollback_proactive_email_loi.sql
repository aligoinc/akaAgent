-- Gỡ migration_proactive_email_loi.sql (tin chủ động A6 "Email nhận thông báo đang lỗi" của Trợ lý aka).
-- Trả ba hàm đã sửa về đúng bản trước (kiểm md5 trước / sau), xoá hai hàm mới, đóng các tin A6 đang mở (rời dải "Cần bạn xử
-- lý"; tin đã vào hộp Trợ lý aka của khách thì giữ nguyên trong hộp). Hàm đang chạy khác bản của migration thì báo lỗi và không
-- đổi gì (cả tệp là một giao dịch).
--   private.aka_agent_proactive_item                 fc739876a71113ae0df27b63a148e0cc → 99949284971f3e24897ea2e1b3bf6a8a
--   public.aka_agent_control_assistant_proactive     d195d8beab14dcf6ee5d1be16e7863e3 → 2f9a6863d3426ce6d27c7ee9a21264c5
--   private.aka_agent_proactive_tick                 935a62b79bc9ca31f1c96fa765b245d6 → 20a503a99217495d3c15fa33f4f60ad5 (bản production)
--   private.aka_agent_proactive_tick                 eb455f2a45f7f40bad36b218633baa75 → e7178721c04ae580742fa8b71121607c (bản đã áp email ngay)
-- KHÔNG thu hẹp hai ràng buộc CHECK (vẫn cho mã 'A6'): tin A6 đã gửi còn trong hộp của khách, nút "Hữu ích" / "Đừng báo loại
-- này" trên các tin đó ghi mã A6 vào private.auto_assistant_signal_prefs; thu hẹp lại thì các nút đó báo lỗi. Cho phép thêm một
-- mã không ai tạo ra thì không đổi hành vi nào. Muốn thu hẹp hẳn (sau khi không còn dòng A6): xem khối chú thích cuối tệp.
-- Chỉ muốn tắt tạm loại tin này thì không cần gỡ: thêm "signals": {"A6": false} vào auto_system_settings ai_assistant.proactive.
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $do$
DECLARE v text;
BEGIN
  v := md5(pg_get_functiondef('private.aka_agent_proactive_item(private.auto_assistant_signals)'::regprocedure));
  IF v <> 'fc739876a71113ae0df27b63a148e0cc' THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): private.aka_agent_proactive_item đang chạy khác bản của migration (md5 %)', v;
  END IF;
  v := md5(pg_get_functiondef('public.aka_agent_control_assistant_proactive(bigint, bigint, text, jsonb)'::regprocedure));
  IF v <> 'd195d8beab14dcf6ee5d1be16e7863e3' THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): public.aka_agent_control_assistant_proactive đang chạy khác bản của migration (md5 %)', v;
  END IF;
  v := md5(pg_get_functiondef('private.aka_agent_proactive_tick(timestamptz)'::regprocedure));
  IF v NOT IN ('935a62b79bc9ca31f1c96fa765b245d6', 'eb455f2a45f7f40bad36b218633baa75') THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): private.aka_agent_proactive_tick đang chạy khác bản của migration (md5 %)', v;
  END IF;
END
$do$;

-- 1. tick: bỏ bước a2 (làm trước để lượt tick kế không gọi hàm sắp xoá).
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
  IF (length(v_def) - length(replace(v_def, v_new, ''))) <> length(v_new) THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): bước a2 của aka_agent_proactive_tick không xuất hiện đúng một lần';
  END IF;
  EXECUTE replace(v_def, v_new, v_old);
  v_def := pg_get_functiondef(v_proc);
  IF md5(v_def) IS DISTINCT FROM (CASE v_before WHEN '935a62b79bc9ca31f1c96fa765b245d6' THEN '20a503a99217495d3c15fa33f4f60ad5'
                                                WHEN 'eb455f2a45f7f40bad36b218633baa75' THEN 'e7178721c04ae580742fa8b71121607c' END) THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): aka_agent_proactive_tick sau khi gỡ khác bản trước (md5 %)', md5(v_def);
  END IF;
END
$do$;

-- 2. Đóng tin A6 đang mở: hàm dựng tin sắp mất nhánh A6, tin còn mở sẽ hiện sai ở dải "Cần bạn xử lý".
UPDATE private.auto_assistant_signals
   SET status = CASE WHEN status = 'sent' THEN 'resolved' ELSE 'dropped' END, reason = coalesce(reason, 'rolled_back'),
       resolved_at = clock_timestamp(), updated_at = clock_timestamp()
 WHERE code = 'A6' AND status IN ('pending', 'shadow', 'sent');

-- 3. Hai hàm mới.
DROP FUNCTION private.aka_agent_proactive_detect_email_loi(timestamp with time zone, integer);
DROP FUNCTION public.aka_agent_notification_email_loi_notices(text[]);

-- 4. Bật / tắt loại tin: bỏ mã A6.
DO $do$
DECLARE
  v_proc constant regprocedure := 'public.aka_agent_control_assistant_proactive(bigint, bigint, text, jsonb)'::regprocedure;
  v_def text := pg_get_functiondef(v_proc);
  v_old1 constant text := $q$IF v_code NOT IN ('A1', 'A2', 'A3', 'A4', 'A5') OR v_mode NOT IN ('on', 'off') THEN$q$;
  v_new1 constant text := $q$IF v_code NOT IN ('A1', 'A2', 'A3', 'A4', 'A5', 'A6') OR v_mode NOT IN ('on', 'off') THEN$q$;
  v_old2 constant text := $q$FROM unnest(ARRAY['A1', 'A2', 'A3', 'A4', 'A5']) AS k(code)$q$;
  v_new2 constant text := $q$FROM unnest(ARRAY['A1', 'A2', 'A3', 'A4', 'A5', 'A6']) AS k(code)$q$;
BEGIN
  IF (length(v_def) - length(replace(v_def, v_new1, ''))) <> length(v_new1)
     OR (length(v_def) - length(replace(v_def, v_new2, ''))) <> length(v_new2) THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): danh sách mã A1–A6 của aka_agent_control_assistant_proactive không xuất hiện đúng một lần mỗi chỗ';
  END IF;
  EXECUTE replace(replace(v_def, v_new1, v_old1), v_new2, v_old2);
  v_def := pg_get_functiondef(v_proc);
  IF md5(v_def) <> '2f9a6863d3426ce6d27c7ee9a21264c5' THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): aka_agent_control_assistant_proactive sau khi gỡ khác bản production 06/12/2026 (md5 %)', md5(v_def);
  END IF;
END
$do$;

-- 5. Hàm dựng tin: bỏ nhánh A6.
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
  IF (length(v_def) - length(replace(v_def, v_new, ''))) <> length(v_new) THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): nhánh A6 của aka_agent_proactive_item không xuất hiện đúng một lần';
  END IF;
  EXECUTE replace(v_def, v_new, v_old);
  v_def := pg_get_functiondef(v_proc);
  IF md5(v_def) <> '99949284971f3e24897ea2e1b3bf6a8a' THEN
    RAISE EXCEPTION 'proactive email lỗi (gỡ): aka_agent_proactive_item sau khi gỡ khác bản production 06/12/2026 (md5 %)', md5(v_def);
  END IF;
END
$do$;
COMMIT;

-- Thu hẹp lại hai ràng buộc (KHÔNG nằm trong bản gỡ; chỉ chạy khi người dùng yêu cầu, sau khi không còn dòng mã A6 nào):
--   DELETE FROM private.auto_assistant_signals WHERE code = 'A6';
--   DELETE FROM private.auto_assistant_signal_prefs WHERE code = 'A6';
--   ALTER TABLE private.auto_assistant_signals
--     DROP CONSTRAINT auto_assistant_signals_code_check,
--     ADD CONSTRAINT auto_assistant_signals_code_check CHECK (code = ANY (ARRAY['A1', 'A2', 'A3', 'A4', 'A5']));
--   ALTER TABLE private.auto_assistant_signal_prefs
--     DROP CONSTRAINT auto_assistant_signal_prefs_code_check,
--     ADD CONSTRAINT auto_assistant_signal_prefs_code_check CHECK (code = ANY (ARRAY['A1', 'A2', 'A3', 'A4', 'A5']));
