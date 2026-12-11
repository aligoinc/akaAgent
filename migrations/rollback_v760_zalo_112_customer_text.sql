-- Gỡ V760: trả câu cho khách của hai mã Z112 về bản V759. Chỉ dữ liệu. Không xoá dòng sổ migration V760.
BEGIN;
SET LOCAL lock_timeout = '3s';
UPDATE public.auto_error
   SET customer_title = 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên', customer_help = 'Bấm Tiếp tục chiến dịch để chạy lại.', updated_at = now()
 WHERE id = 222 AND error_code = 'err_engine_zalo_upload_rejected';
UPDATE public.auto_error
   SET customer_title = 'Zalo báo lỗi khi gửi tin', updated_at = now()
 WHERE id = 223 AND error_code = 'err_engine_zalo_send_rejected';
UPDATE public.auto_outcome_policies
   SET log_template = replace(log_template, 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo', 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên'),
       campaign_note_template = replace(campaign_note_template, 'Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo', 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên')
 WHERE error_code = 'err_engine_zalo_upload_rejected';
UPDATE public.auto_outcome_policies
   SET log_template = replace(log_template, 'Lỗi tạm thời phía Zalo khi gửi tin', 'Zalo báo lỗi khi gửi tin'),
       campaign_note_template = replace(campaign_note_template, 'Lỗi tạm thời phía Zalo khi gửi tin', 'Zalo báo lỗi khi gửi tin')
 WHERE error_code = 'err_engine_zalo_send_rejected';
COMMIT;
