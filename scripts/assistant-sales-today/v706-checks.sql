-- V706: chạy sau v706-data.sql khi V706 đã áp. Mốc so với bản cũ do v706-smoke.sh kiểm sau khi gỡ.
\set ON_ERROR_STOP 1
\set QUIET 1
SELECT fixture_assert((public.aka_agent_assistant_sales_today_v1(601, 6001) -> 'waiting' -> 'counts' ->> 'replied')::int = 51,
  'đếm đủ 50 người nhiều dòng + sys2 (bản cũ thiếu vì lấy 300 dòng trước khi gộp; auto1 ở nhóm tự động)');
SELECT fixture_assert((public.aka_agent_assistant_sales_today_v1(601, 6001) -> 'waiting' -> 'counts' ->> 'systemSkipped')::int = 1,
  'sys1 chỉ có tin hệ thống "Bạn vừa kết bạn với": không tính là khách chờ');
SELECT fixture_assert((public.aka_agent_assistant_sales_today_v1(601, 6001) -> 'waiting' -> 'counts' ->> 'refusedOrAuto')::int = 1,
  'auto1 tin chào tự động: vào nhóm tự động / từ chối');
SELECT fixture_assert((SELECT i ->> 'kind' = 'interest' FROM jsonb_array_elements(public.aka_agent_assistant_sales_today_v1(601, 6001) -> 'waiting' -> 'items') i
  WHERE i ->> 'chatConversationPublicId' = md5('600352')::uuid::text), 'sys2: đọc tin thật sau tin hệ thống, ra hỏi giá');
DELETE FROM private.auto_assistant_signals WHERE staff_id = 601;
SELECT private.aka_agent_proactive_detect_replies(fx_at('12:00'));
SELECT fixture_assert((SELECT count(*) = 1 AND bool_and((data ->> 'count')::int = 1 AND data -> 'people' -> 0 ->> 'conversationId' = md5('600352')::uuid::text)
  FROM private.auto_assistant_signals WHERE staff_id = 601 AND code = 'A5'), 'A5: nhắc đúng sys2, không nhắc tin chào tự động');
SELECT fixture_assert(private.aka_agent_reply_kind('webchat', 'Chào bạn, bạn cần tư vấn gì ạ?') = 'auto'
  AND private.aka_agent_reply_kind('webchat', 'M giám đốc kệ mẹ m chứ') = 'other'
  AND private.aka_agent_reply_kind('webchat', 'Anh cảm ơn Em nhé! Anh mua ở HLX rồi') = 'refusal'
  AND private.aka_agent_reply_kind('webchat', 'Bạn vừa kết bạn với X') = 'system'
  AND private.aka_agent_reply_kind('webchat', 'Tấm thơm này có không anh?') = 'interest'
  AND private.aka_agent_reply_kind('webchat', repeat('giá ', 40)) = 'other', 'luật phân loại bản 2');
SELECT fixture_assert(NOT has_function_privilege('anon', 'public.aka_agent_assistant_sales_today_v1(bigint,bigint)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.aka_agent_assistant_sales_today_v1(bigint,bigint)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'private.aka_agent_proactive_detect_replies(timestamptz)', 'EXECUTE'), 'quyền giữ nguyên');
SELECT 'DONE';
