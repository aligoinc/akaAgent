#!/usr/bin/env node
// Sinh migration V759 + bản gỡ: Zalo trả mã 112 cho yêu cầu tải ảnh / video / tệp lên (chưa có yêu cầu gửi tin nào) thì thử lại như lỗi mạng,
// không còn bị hiểu là "nội dung quá dài".
// 11/12/2026 16:03–16:17 VN Zalo trả 112 "Lỗi không xác định" cho bước tải tệp lên ở mọi tài khoản và mọi nơi chạy (VPS, Fly, Desktop):
// 1.023 lượt / 331 tài khoản / 168 tổ chức, người nhận chưa nhận gì (số đo hàng rào media: zaloRequestStarted = false, đã có lượt tải lên;
// stack zca-js ở uploadAttachment). Luật V509 / V725 xếp 112 khi nhắn tin cá nhân là "Nội dung quá dài": data đóng "thất bại", không gửi lại,
// 4 data liền thì dừng, nên 135 chiến dịch / 85 tổ chức bị dừng với câu "Rút ngắn nội dung tin nhắn" và ~1.000 người nhận bị đóng dù chưa nhận
// gì. 09/12 cũng có hai đợt nhỏ (153 lượt). Từ khi có số đo (09/12) chưa lần nào 112 xảy ra sau khi đã có yêu cầu gửi.
// Anh chốt 11/12/2026 (qua hộp chọn): xử lý như lỗi mạng (NET01 / V687: data về hàng đợi, tạm ngưng tài khoản 5 phút, không tính lượt, 4 lần liền
// mới tạm dừng chiến dịch); câu từng lần "Zalo báo lỗi khi tải ảnh, video hoặc tệp lên; thử lại lúc …"; câu dừng "Zalo báo lỗi khi tải ảnh,
// video hoặc tệp lên (Z112). Bấm Tiếp tục chiến dịch để chạy lại."; chỉ mã 112 (114 ở bước tải lên là lỗi của tệp / người nhận, giữ nguyên).
// Đổi:
//   1. auto_error: mã nội bộ mới err_engine_zalo_upload_rejected (Z112, nhóm transient), không gắn mã Zalo nên bộ chạy cũ không khớp.
//   2. auto_outcome_policies: chép các dòng NET01 của Zalo (dòng chung + từng thao tác Zalo), chỉ thay câu.
//   3. aka_agent_engine_classify_signal: nhánh mới trước bước xét mã gửi kèm: tín hiệu zalo_code 112 khi nhắn người lạ / bạn bè / nhóm, số đo media
//      ghi chưa có yêu cầu gửi nào và đã có lượt tải lên, không phải lượt chữ đã tới trước (content_then_media: để report_v1 xét).
//   4. aka_agent_engine_report_v1: câu dừng khi đủ ngưỡng của mã mới là tên mã kèm bước tiếp theo (chung nhánh của Z112 V727); đổi "Nội dung quá
//      dài" của người lạ / bạn bè khi 112 không thể do chữ dài (anh chốt 11/12/2026): giao một phần mà chữ đã tới rồi tệp lỗi (mã tải tệp, cộng chuỗi,
//      4 lần liền mới dừng, người nhận không gửi lại, câu không có "thử lại lúc"); mọi trường hợp còn lại (không có số đo, đã gửi yêu cầu gửi tin, tệp
//      đã tới rồi chữ bị 112) mà mẫu chữ dài nhất của chiến dịch ≤ 2.000 ký tự, không AI viết lại ("Áp luật chữ ngắn"): chưa có yêu cầu gửi tin và có
//      tệp ra mã tải tệp, còn lại ra mã thứ hai err_engine_zalo_send_rejected ("Zalo báo lỗi khi gửi tin"), cùng chính sách NET01 (giao một phần thì
//      người nhận không gửi lại). Hàm đo private.aka_agent_engine_zalo_112_short_kind.
// Không cần build Desktop / App Server hay deploy Fly.
// Nguồn: thân production đọc 11/12/2026 (classify = bản V698, report_v1 = bản V732; md5 kiểm trước khi thay).
// Chạy: node scripts/build-v759-sql.cjs   Kiểm: CHAT_REPO=<akaAgentChatApi> LC_ALL=C V759_CATALOG=<tệp export-engine-catalog.cjs> node scripts/campaign-outcome-engine-v759-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ROOT = path.resolve(__dirname, '..')
const md5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const V698 = require('./build-v698-sql.cjs')
const V732 = require('./build-v732-sql.cjs')
const V687 = require('./build-v687-sql.cjs')

const NUMBER = 759
const NAME = `migration_v${NUMBER}_zalo_upload_112_retry`
const ROLLBACK_NAME = `rollback_v${NUMBER}_zalo_upload_112_retry`
const SOURCE = `v${NUMBER}`
const READ = '11/12/2026'
const CODE = 'err_engine_zalo_upload_rejected'
const NET01 = 'err_network_offline'
const OLD_CODES = { zalo_message_stranger: 'err_engine_zalo_112_message_too_long', zalo_message_friend: 'err_engine_zalo_112_message_too_long',
  zalo_message_group: 'err_zalo_112_message_group' }
const ACTIONS = Object.keys(OLD_CODES)
const TITLE = 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên'
const HELP = 'Bấm Tiếp tục chiến dịch để chạy lại.'
const LOG = `${TITLE}; thử lại lúc {until}`
// Tin chỉ có chữ, chữ ngắn mà Zalo trả 112 (anh chốt 11/12/2026: thêm luật; chưa từng xảy ra): Zalo đã trả lỗi cho lệnh gửi duy nhất nên
// người nhận chưa nhận gì; cùng chính sách NET01, câu riêng vì không có tệp.
const CODE_SEND = 'err_engine_zalo_send_rejected'
const TITLE_SEND = 'Zalo báo lỗi khi gửi tin'
const LOG_SEND = `${TITLE_SEND}; thử lại lúc {until}`
/** [mã, tên mã, câu, câu từng lần, mô tả]. */
const NEW_CODES = [
  [CODE, 'Zalo báo lỗi khi tải tệp lên (112)', TITLE, LOG, 'Zalo trả mã 112 cho yêu cầu tải ảnh / video / tệp lên khi chưa có yêu cầu gửi tin nào, hoặc sau khi chữ đã tới (giao một phần), hoặc bản app không gửi số đo mà chữ của chiến dịch ngắn'],
  [CODE_SEND, 'Zalo báo lỗi khi gửi tin (112)', TITLE_SEND, LOG_SEND, 'Zalo trả mã 112 khi gửi tin chỉ có chữ mà chữ của chiến dịch ngắn (không thể do nội dung quá dài), người nhận chưa nhận gì']
]
const SIG = V698.SIG
const META = V687.META
const REPORT_SIG = V732.REPORT_SIG
const REPORT_META = V687.REPORT_META

const sqlText = s => s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`
const sqlArr = a => `ARRAY[${a.map(sqlText).join(', ')}]`
const count = (text, part) => text.split(part).length - 1
const once = (text, from, to, label) => {
  if (count(text, from) !== 1) throw new Error(`${label}: chỗ thay phải xuất hiện đúng 1 lần (thấy ${count(text, from)})`)
  return text.replace(from, () => to)
}

// ---- aka_agent_engine_classify_signal -----------------------------------------------------------------------------------------------
const OLD = V698.NEW
const OLD_MD5 = V698.NEW_MD5
const ANCHOR = `  IF v_direct IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = v_direct AND e.is_active AND NOT e.is_delete) THEN\n`
const INSERT = `  -- Zalo trả 112 cho yêu cầu tải ảnh / video / tệp lên khi chưa có yêu cầu gửi tin nào (số đo hàng rào media của lần gửi): người nhận chưa nhận
  -- gì, không phải nội dung quá dài; thử lại như lỗi mạng. Lượt chữ đã tới trước (content_then_media) là giao một phần, giữ như cũ.
  IF v_kind = 'zalo_code' AND v_code = '112' AND p_action_code IN (${ACTIONS.map(sqlText).join(', ')})
     AND p_signal->'media'->>'zaloRequestStarted' = 'false' AND coalesce(p_signal->'media'->>'uploads', '') ~ '^[1-9][0-9]*$'
     AND coalesce(p_signal->'media'->>'sequence', '') <> 'content_then_media'
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = '${CODE}' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT '${CODE}'::text, NULL::bigint, 'media_upload'::text, false;
    RETURN;
  END IF;
`
const NEW = once(OLD, ANCHOR, INSERT + ANCHOR, 'classify')
const NEW_MD5 = md5(NEW)

// ---- aka_agent_engine_report_v1 -----------------------------------------------------------------------------------------------------
const REPORT_OLD_DEF = V732.REPORT_NEW_DEF
const REPORT_OLD_MD5 = V732.REPORT_NEW_MD5
const STOP_FROM = `          (SELECT e.customer_title || ' (' || e.public_code || ')' || coalesce('. ' || nullif(btrim(e.customer_help), ''), '')
             FROM public.auto_error e WHERE v_last_error_code = 'err_engine_zalo_112_message_too_long' AND e.error_code = v_last_error_code),`
const STOP_TO = `          -- V${NUMBER}: Zalo trả 112 ở bước tải tệp lên / khi gửi tin chữ ngắn 4 lần liền cũng dừng với tên mã kèm bước tiếp theo (anh chốt ${READ}).
          (SELECT e.customer_title || ' (' || e.public_code || ')' || coalesce('. ' || nullif(btrim(e.customer_help), ''), '')
             FROM public.auto_error e WHERE v_last_error_code IN ('err_engine_zalo_112_message_too_long', '${CODE}', '${CODE_SEND}') AND e.error_code = v_last_error_code),`
// Bản app không gửi số đo hàng rào (Zalo trình duyệt, Desktop cũ) và tin chỉ có chữ: không biết 112 ở bước nào, xét độ dài chữ của chiến dịch
// (anh chốt "Bổ sung" và luật tin chỉ có chữ 11/12/2026). Zalo trả lỗi nên người nhận chưa nhận gì; chữ ngắn thì 112 không phải do nội dung quá dài
// (Zalo nhận khoảng 2.100 ký tự khi làm chú thích ảnh, dài hơn khi gửi chữ riêng).
const SHORT_TEXT_MAX = 2000
const HELPER_SIG = 'private.aka_agent_engine_zalo_112_short_kind(text, jsonb, jsonb, boolean)'
const HELPER = String.raw`CREATE OR REPLACE FUNCTION private.aka_agent_engine_zalo_112_short_kind(p_content text, p_extra jsonb, p_images jsonb,
  p_has_media_record boolean)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
-- Mẫu chữ dài nhất của chiến dịch nhắn tin Zalo không quá ${SHORT_TEXT_MAX} ký tự (đo trên nội dung đã lưu, trước khi điền biến; đếm như độ dài chuỗi
-- của lõi: ký tự ngoài BMP như emoji tính 2) thì trả 'media' (chắc chắn có tệp) hoặc 'text' (không có tệp, hoặc nội dung nâng cao có mục có tệp
-- lẫn mục không); chữ dài hơn, hoặc AI viết lại mỗi lượt (chữ gửi đi có thể dài hơn), trả NULL.
-- Mẫu tách như splitContentVariants của lõi: dấu | ngoài mọi cặp ngoặc {…}, ký tự sau \ được giữ; ngoặc { không đóng thì phần sau không tách.
-- Nội dung định dạng bỏ thẻ HTML trước khi đo; nội dung nâng cao mỗi mục là một mẫu.
DECLARE
  v_extra jsonb := CASE WHEN jsonb_typeof(p_extra) = 'object' THEN p_extra ELSE '{}'::jsonb END;
  v_items jsonb := CASE WHEN jsonb_typeof(p_extra->'advancedContentItems') = 'array' THEN p_extra->'advancedContentItems' ELSE '[]'::jsonb END;
  v_chars text[];
  v_n integer;
  v_i integer := 1;
  v_depth integer := 0;
  v_seg integer := 0;
  v_max integer := 0;
  v_ch text;
  v_with integer;
BEGIN
  IF v_extra->>'rewriteContentEachRun' = 'true' THEN RETURN NULL; END IF;
  IF v_extra->>'advancedContentEnabled' = 'true' THEN
    IF coalesce((SELECT max(char_length(coalesce(it->>'content', '')) + (SELECT count(*) FROM regexp_split_to_table(coalesce(it->>'content', ''), '') ch
        WHERE ascii(ch) > 65535)) FROM jsonb_array_elements(v_items) it), 0) > ${SHORT_TEXT_MAX} THEN
      RETURN NULL;
    END IF;
    SELECT count(*) FILTER (WHERE coalesce(it->>'mediaOption', 'none') <> 'none' AND jsonb_typeof(it->'mediaItems') = 'array'
             AND jsonb_array_length(it->'mediaItems') > 0)
      INTO v_with FROM jsonb_array_elements(v_items) it;
    RETURN CASE WHEN coalesce(p_has_media_record, false) OR (v_with > 0 AND v_with = jsonb_array_length(v_items)) THEN 'media' ELSE 'text' END;
  END IF;
  v_chars := regexp_split_to_array(CASE WHEN v_extra->>'formattedContentEnabled' = 'true'
    THEN regexp_replace(coalesce(p_content, ''), '<[^>]*>', '', 'g') ELSE coalesce(p_content, '') END, '');
  v_n := coalesce(array_length(v_chars, 1), 0);
  WHILE v_i <= v_n LOOP
    v_ch := v_chars[v_i];
    IF v_ch = '\' AND v_i < v_n AND v_chars[v_i + 1] IN ('{', '}', '|', '\') THEN
      v_seg := v_seg + 1 + CASE WHEN ascii(v_chars[v_i + 1]) > 65535 THEN 2 ELSE 1 END;
      v_i := v_i + 2;
      CONTINUE;
    END IF;
    IF v_ch = '{' THEN
      v_depth := v_depth + 1;
    ELSIF v_ch = '}' AND v_depth > 0 THEN
      v_depth := v_depth - 1;
    ELSIF v_ch = '|' AND v_depth = 0 THEN
      v_max := greatest(v_max, v_seg);
      v_seg := 0;
      v_i := v_i + 1;
      CONTINUE;
    END IF;
    v_seg := v_seg + CASE WHEN ascii(v_ch) > 65535 THEN 2 ELSE 1 END;
    v_i := v_i + 1;
  END LOOP;
  IF greatest(v_max, v_seg) > ${SHORT_TEXT_MAX} THEN RETURN NULL; END IF;
  RETURN CASE WHEN coalesce(p_has_media_record, false) OR (coalesce(v_extra->>'imageOption', 'all') <> 'none' AND jsonb_typeof(p_images) = 'array'
    AND jsonb_array_length(p_images) > 0) THEN 'media' ELSE 'text' END;
END
$fn$`
const HELPER_ACL = `REVOKE ALL ON FUNCTION ${HELPER_SIG} FROM PUBLIC;
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION ${HELPER_SIG} FROM %I', r); END IF;
  END LOOP;
END $acl$;`
const OVR_FROM = `        v_error_code := coalesce(v_error_code, 'err_undefined');\n`
const OVR_TO = OVR_FROM + `        -- V${NUMBER} (anh chốt ${READ}): Zalo trả 112 khi nhắn người lạ / bạn bè mà không phải do chữ dài thì xử lý như lỗi tạm thời của Zalo.
        --   * Giao một phần, chữ đã tới rồi tệp bị 112: chữ đi được nên không phải nội dung quá dài (lỗi lúc tải tệp lên).
        --   * Còn lại (không có số đo, đã gửi yêu cầu gửi tin, tệp đã tới rồi chữ bị 112): chữ của chiến dịch ngắn (mẫu dài nhất ≤ ${SHORT_TEXT_MAX} ký
        --     tự, không AI viết lại) thì không thể do chữ dài: lỗi lúc tải tệp lên khi chưa có yêu cầu gửi tin nào và có tệp, còn lại lỗi khi gửi
        --     tin. Zalo đã trả lỗi nên người nhận chưa nhận gì ở lần gửi đó. Chữ dài / AI viết lại thì giữ "Nội dung quá dài".
        IF v_error_code = 'err_engine_zalo_112_message_too_long' AND v_signal->>'kind' = 'zalo_code' AND v_signal->>'code' = '112'
           AND (SELECT count(*) FROM public.auto_error e WHERE e.error_code IN ('${CODE}', '${CODE_SEND}') AND e.is_active AND NOT e.is_delete) = 2 THEN
          IF coalesce(v_evidence->>'partialDelivery', '') = 'true' AND v_evidence->>'partialStage' = 'media_after_content' THEN
            v_error_code := '${CODE}';
            v_matched_by := 'v${NUMBER}_partial_media';
          ELSE
            v_error_code := coalesce((
              SELECT CASE WHEN k.kind IS NULL THEN NULL
                          WHEN coalesce(v_evidence->>'partialDelivery', '') = 'true' THEN '${CODE_SEND}'
                          WHEN v_signal->'media'->>'zaloRequestStarted' = 'true' OR v_signal->'media'->>'sequence' = 'content_then_media'
                               OR k.kind = 'text' THEN '${CODE_SEND}'
                          ELSE '${CODE}' END
                FROM private.aka_agent_engine_zalo_112_short_kind(c.content, c.extra_settings, to_jsonb(c.images), v_signal->'media' IS NOT NULL) AS k(kind)), v_error_code);
            IF v_error_code <> 'err_engine_zalo_112_message_too_long' THEN
              v_matched_by := CASE WHEN coalesce(v_evidence->>'partialDelivery', '') = 'true' THEN 'v${NUMBER}_partial_text'
                                   WHEN v_signal->'media'->>'zaloRequestStarted' = 'true' THEN 'v${NUMBER}_short_send'
                                   ELSE 'v${NUMBER}_short_text' END;
            END IF;
          END IF;
        END IF;
`
// Giao một phần mang mã mới (chữ đã tới rồi tệp bị 112; tệp đã tới rồi chữ ngắn bị 112): cộng chuỗi data lỗi, 4 lần liền mới dừng (anh chốt
// ${READ}); người nhận không gửi lại vì đã nhận một phần (khối giao một phần đặt target_effect = complete).
const STREAK_FROM = `          'target_streak_effect', CASE WHEN v_signal->>'code' = 'campaign_media_timeout' THEN v_policy->>'target_streak_effect' ELSE 'ignore' END,\n`
const STREAK_TO = `          'target_streak_effect', CASE WHEN v_signal->>'code' = 'campaign_media_timeout' OR v_error_code IN ('${CODE}', '${CODE_SEND}')
                                       THEN v_policy->>'target_streak_effect' ELSE 'ignore' END,\n`
const EFFECT_FROM = `          'campaign_effect', CASE WHEN v_signal->>'code' IS DISTINCT FROM 'campaign_media_timeout' AND (v_policy->>'streak_threshold') IS NOT NULL\n`
const EFFECT_TO = `          'campaign_effect', CASE WHEN v_signal->>'code' IS DISTINCT FROM 'campaign_media_timeout' AND (v_policy->>'streak_threshold') IS NOT NULL
                                       AND v_error_code NOT IN ('${CODE}', '${CODE_SEND}')\n`
// Câu của giao một phần mang mã mới: không có "thử lại lúc …" vì người nhận này không được gửi lại.
const PLOG_FROM = `            ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END || v_log;\n`
const PLOG_TO = `            ELSE 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ' END
                 || CASE WHEN v_error_code IN ('${CODE}', '${CODE_SEND}') THEN v_err.customer_title || ' (' || v_err.public_code || ')' ELSE v_log END;\n`
const REPORT_PAIRS = [['câu dừng', STOP_FROM, STOP_TO], ['đổi mã 112', OVR_FROM, OVR_TO], ['chuỗi lỗi của giao một phần', STREAK_FROM, STREAK_TO],
  ['ngưỡng dừng của giao một phần', EFFECT_FROM, EFFECT_TO], ['câu của giao một phần', PLOG_FROM, PLOG_TO]]
const REPORT_NEW_DEF = REPORT_PAIRS.reduce((def, [label, from, to]) => once(def, from, to, `report_v1 (${label})`), REPORT_OLD_DEF)
const REPORT_NEW_MD5 = md5(REPORT_NEW_DEF)
if ([...REPORT_PAIRS].reverse().reduce((def, [, from, to]) => def.replace(to, () => from), REPORT_NEW_DEF) !== REPORT_OLD_DEF
  || NEW.replace(INSERT + ANCHOR, () => ANCHOR) !== OLD) {
  throw new Error('bản gỡ không ra đúng thân cũ')
}

/** [nội dung, extra_settings, images, có bản ghi media, kết quả]: kiểm hàm đo trong migration và bài kiểm. */
const IMG = [{ name: 'a.jpg', cloudUrl: 'https://cdn/a.jpg' }]
const long = n => 'a'.repeat(n)
const HELPER_SAMPLES = [
  ['Chào #{FULL_NAME}, bên em có ưu đãi', {}, IMG, false, 'media'],
  [long(SHORT_TEXT_MAX), {}, IMG, false, 'media'],
  [long(SHORT_TEXT_MAX + 1), {}, IMG, false, null],
  [`${long(SHORT_TEXT_MAX - 100)}${'😀'.repeat(50)}`, {}, IMG, false, 'media'],
  [`${long(SHORT_TEXT_MAX - 100)}${'😀'.repeat(51)}`, {}, IMG, false, null],
  [`${long(1400)}|${long(1400)}|${long(900)}`, {}, IMG, false, 'media'],
  [`{${long(SHORT_TEXT_MAX / 2 + 100)}|${long(SHORT_TEXT_MAX / 2 + 100)}}`, {}, IMG, false, null],
  [`${long(SHORT_TEXT_MAX - 100)}\\|${long(200)}`, {}, IMG, false, null],
  [`${long(SHORT_TEXT_MAX - 100)}{chưa đóng|${long(200)}`, {}, IMG, false, null],
  ['Ngắn', { rewriteContentEachRun: true }, IMG, false, null],
  ['Ngắn', { rewriteContentEachRun: true }, [], false, null],
  ['Ngắn', {}, [], false, 'text'],
  [long(SHORT_TEXT_MAX + 1), {}, [], false, null],
  ['Ngắn', {}, [], true, 'media'],
  ['Ngắn', { imageOption: 'none' }, IMG, false, 'text'],
  [`<p>${long(1400)}</p>${'<b></b>'.repeat(100)}`, { formattedContentEnabled: true }, IMG, false, 'media'],
  ['x', { advancedContentEnabled: true, advancedContentItems: [{ content: 'Ngắn', mediaOption: 'all', mediaItems: IMG }] }, [], false, 'media'],
  ['x', { advancedContentEnabled: true, advancedContentItems: [{ content: long(SHORT_TEXT_MAX + 100), mediaOption: 'all', mediaItems: IMG }] }, [], false, null],
  ['x', { advancedContentEnabled: true, advancedContentItems: [{ content: 'Ngắn', mediaOption: 'none', mediaItems: [] }] }, IMG, false, 'text'],
  ['x', { advancedContentEnabled: true, advancedContentItems: [{ content: 'Ngắn', mediaOption: 'all', mediaItems: IMG }, { content: 'Ngắn', mediaOption: 'none' }] }, [], false, 'text'],
  ['x', { advancedContentEnabled: true, advancedContentItems: [{ content: 'Ngắn', mediaOption: 'all', mediaItems: IMG }, { content: 'Ngắn', mediaOption: 'none' }] }, [], true, 'media']
]
const helperChecks = HELPER_SAMPLES.map(([content, extra, images, record, expected], i) =>
  `  IF private.aka_agent_engine_zalo_112_short_kind(${sqlText(content)}, ${sqlText(JSON.stringify(extra))}::jsonb, ${sqlText(JSON.stringify(images))}::jsonb, ${record})
     IS DISTINCT FROM ${expected === null ? 'NULL' : sqlText(expected)} THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu ${i + 1}'; END IF;`).join('\n')

// ---- khối SQL -----------------------------------------------------------------------------------------------------------------------
const guard = (label, sig, meta, expected, err) => `DO $${label}$
DECLARE
  v_oid regprocedure := to_regprocedure('${sig}');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${err} (md5 %, cần ${expected})', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM '${meta.owner}' OR p.prosecdef IS DISTINCT FROM ${meta.secdef} OR p.provolatile IS DISTINCT FROM '${meta.volatility}'
     OR p.proconfig IS DISTINCT FROM ARRAY['${meta.config}']::text[] OR p.acl IS DISTINCT FROM '${meta.acl}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của ${sig} khác bản đã đọc ${READ}: %', row_to_json(p);
  END IF;
END $${label}$;`
const patchReport = (label, pairs, before, after) => `DO $${label}$
DECLARE v_def text := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '${before}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc ${READ} (md5 %)', md5(v_def); END IF;
${pairs.map(([from, to]) => `  v_def := replace(v_def, ${sqlText(from)}, ${sqlText(to)});`).join('\n')}
  EXECUTE v_def;
  v_def := pg_get_functiondef('${REPORT_SIG}'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '${after}' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $${label}$;`
const ledgerGuard = `DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\\_v${NUMBER}\\_%') THEN
      RAISE EXCEPTION 'V${NUMBER} đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;`

/** Tín hiệu mẫu của lượt hỏng thật 11/12 (số đo hàng rào: tải xong, chưa có yêu cầu gửi). */
const media = (extra = {}) => ({ sequence: 'media_then_content', kind: 'image', stage: 'wait_file_done', zaloRequestStarted: false, uploads: 2,
  uploadMs: 900, attempts: 1, files: [{ ext: 'jpg', kind: 'image' }, { ext: 'jpg', kind: 'image' }], ...extra })
const z112 = m => ({ kind: 'zalo_code', code: '112', message: 'Lỗi không xác định', ...(m ? { media: m } : {}) })
/** [thao tác, pha, tín hiệu, mã phải ra]: phân loại chạy ngay trong migration (và trong bài kiểm). */
const SAMPLES = [
  ['zalo_message_stranger', 'after_send', z112(media()), CODE],
  ['zalo_message_friend', 'after_send', z112(media({ sequence: 'combined', uploads: 1, stage: 'upload' })), CODE],
  ['zalo_message_group', 'after_send', z112(media({ sequence: 'media_only' })), CODE],
  ['zalo_message_stranger', 'before_send', z112(media({ kind: 'video', uploads: 1, files: [{ ext: 'mp4', kind: 'video' }] })), CODE],
  // Đã có yêu cầu gửi / chưa tải lên / chữ đã tới trước / không có số đo: giữ mã cũ.
  ['zalo_message_stranger', 'after_send', z112(media({ zaloRequestStarted: true, stage: 'send' })), OLD_CODES.zalo_message_stranger],
  ['zalo_message_friend', 'after_send', z112(media({ uploads: 0, stage: 'upload' })), OLD_CODES.zalo_message_friend],
  ['zalo_message_stranger', 'after_send', z112(media({ sequence: 'content_then_media' })), OLD_CODES.zalo_message_stranger],
  ['zalo_message_stranger', 'after_send', z112(media({ zaloRequestStarted: undefined, stage: undefined, uploads: undefined })), OLD_CODES.zalo_message_stranger],
  ['zalo_message_group', 'after_send', z112(null), OLD_CODES.zalo_message_group],
  ['zalo_message_stranger', 'after_send', z112(null), OLD_CODES.zalo_message_stranger],
  // Mã khác ở bước tải lên giữ nguyên.
  ['zalo_message_group', 'after_send', { kind: 'zalo_code', code: '114', message: 'Tham số không hợp lệ', media: media() }, 'err_zalo_invalid_param'],
  ['zalo_message_stranger', 'after_send', { kind: 'zalo_code', code: '600', message: 'zpw_sek bị thiếu hoặc không đúng', media: media() }, 'err_zalo_session_invalid']
]
const sampleChecks = SAMPLES.map(([action, phase, signal, expected]) =>
  `  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', '${action}', '${phase}', ${sqlText(JSON.stringify(signal))}::jsonb) cs;
  IF v IS DISTINCT FROM '${expected}' THEN RAISE EXCEPTION 'Phân loại mẫu sai: ${action} ${phase} ra %, cần ${expected}', coalesce(v, 'không có'); END IF;`).join('\n')

// Dòng NET01 của Zalo (dòng chung + từng thao tác Zalo) chép sang mã mới, chỉ thay câu.
const BASE_ROWS = `p.error_code = '${NET01}' AND p.is_active AND NOT p.is_delete AND (p.action_code IS NULL OR p.action_code LIKE 'zalo\\_%')`
const COLS = `error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id,
  quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps,
  lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect`
const COPIED = COLS.split(',').map(c => 'p.' + c.trim()).join(', ')
const TEXT_KEYS = `'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template'`
const ZALO_ACTIONS = `(SELECT code FROM public.auto_account_actions WHERE code LIKE 'zalo\\_%')`
/** Chính sách của hai mã mới = NET01 (bỏ câu) ở mọi thao tác Zalo × nơi chạy × pha; câu của 3 thao tác nhắn tin đúng câu đã duyệt. */
const policyChecks = label => NEW_CODES.map(([code, , , log]) => `  SELECT count(*) INTO n FROM ${ZALO_ACTIONS} a(code), (VALUES ('desktop'), ('fly'), ('server')) rt(t),
       (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
   WHERE (public.aka_agent_engine_resolve_policy('${code}', NULL, a.code, NULL, rt.t, ph.p) - ${TEXT_KEYS})
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('${NET01}', NULL, a.code, NULL, rt.t, ph.p) - ${TEXT_KEYS});
  IF n > 0 THEN RAISE EXCEPTION '${label}: % cặp (thao tác Zalo, nơi chạy, pha) của ${code} có chính sách khác NET01', n; END IF;
  FOREACH a IN ARRAY ${sqlArr(ACTIONS)} LOOP
    FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      p := public.aka_agent_engine_resolve_policy('${code}', NULL, a, NULL, t, 'after_send');
      IF p->>'log_template' IS DISTINCT FROM ${sqlText(log)} OR p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5'
         OR p->>'streak_threshold' IS DISTINCT FROM '4' OR p->>'campaign_effect' IS DISTINCT FROM 'pause' OR p->>'quota_effect' IS DISTINCT FROM 'no_count' THEN
        RAISE EXCEPTION '${label}: chính sách ${code} % × % chưa đúng: %', a, t, p;
      END IF;
    END LOOP;
  END LOOP;`).join('\n')
/** Chính sách đã gộp của mọi mã khác × thao tác Zalo × nơi chạy × pha, trước / sau: phải y nguyên. */
const SNAPSHOT = name => `CREATE TEMP TABLE ${name} ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN ${ZALO_ACTIONS} a(code)
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code NOT IN ('${CODE}', '${CODE_SEND}');
CREATE TEMP TABLE ${name}_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;`
const sameAsBefore = (name, label) => `  SELECT count(*) INTO n FROM ${name} b
   WHERE (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION '${label}: % cặp (mã, thao tác, nơi chạy, pha) của mã khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM ${name}_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '${label}: % dòng lint mới', n; END IF;`

const insertCode = ([code, name, title, log, desc]) => `INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', '${code}', ${sqlText(name)},
  ${sqlText(`V${NUMBER} (engine v2): ${desc}. Chính sách của NET01: data về hàng đợi, tạm ngưng tài khoản 5 phút, 4 lần liền mới tạm dừng (anh chốt ${READ}).`)},
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, 'Z112', 'transient', ${sqlText(title)}, ${sqlText(HELP)})
-- Gỡ chỉ tắt dòng (is_delete): apply lại sau khi gỡ bật lại đúng dòng đó.
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, description, source, log_template, campaign_note_template, ${COLS})
SELECT '${code}', '[V${NUMBER}] Chép từ ${NET01} (id ' || p.id || ') chỉ thay câu: ${title} (112) (anh chốt ${READ}).', '${SOURCE}',
  CASE WHEN p.log_template IS NULL THEN NULL WHEN position('{until}' IN p.log_template) > 0 THEN ${sqlText(log)} ELSE ${sqlText(title)} END,
  CASE WHEN p.campaign_note_template IS NULL THEN NULL ELSE ${sqlText(title)} END,
  ${COPIED}
  FROM public.auto_outcome_policies p WHERE ${BASE_ROWS};`

const pre = `DO $pre$
DECLARE
  a text;
  p jsonb;
BEGIN
  FOREACH a IN ARRAY ${sqlArr(ACTIONS)} LOOP
    p := public.aka_agent_engine_resolve_policy('${NET01}', NULL, a, NULL, 'desktop', 'before_send');
    IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4'
       OR p->>'campaign_effect' IS DISTINCT FROM 'pause' OR p->>'quota_effect' IS DISTINCT FROM 'no_count' THEN
      RAISE EXCEPTION 'Chính sách NET01 của % khác bản đã đọc ${READ}: %', a, p;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code IN ('${CODE}', '${CODE_SEND}') AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code IN ('${CODE}', '${CODE_SEND}') OR source = '${SOURCE}') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã hoặc chính sách của V${NUMBER}, dừng';
  END IF;
  IF (SELECT count(*) FROM public.auto_error WHERE error_code IN ('err_engine_zalo_112_message_too_long', 'err_zalo_112_message_group')
        AND public_code = 'Z112' AND is_active AND NOT is_delete) <> 2 THEN
    RAISE EXCEPTION 'Hai mã Z112 hiện có khác bản đã đọc ${READ}';
  END IF;
END $pre$;`

const migration = `-- V${NUMBER} (${READ}): Zalo trả mã 112 cho yêu cầu tải ảnh / video / tệp lên, chưa có yêu cầu gửi tin nào, thì thử lại như lỗi mạng thay vì
-- "Nội dung quá dài". 11/12/2026 16:03–16:17 VN Zalo trả 112 ở bước tải lên cho mọi tài khoản: 1.023 lượt, 135 chiến dịch / 85 tổ chức bị dừng với
-- câu "Rút ngắn nội dung tin nhắn", ~1.000 người nhận bị đóng dù chưa nhận gì.
--   * Mã nội bộ mới ${CODE} (Z112, "${TITLE}"): chính sách của NET01 (data về hàng đợi, tạm ngưng tài khoản 5 phút,
--     không tính lượt, 4 lần liền mới tạm dừng chiến dịch), câu từng lần "${LOG}", câu dừng "${TITLE} (Z112). ${HELP}" (anh chốt ${READ}).
--   * Nhận ra theo số đo hàng rào media của lần gửi (zaloRequestStarted = false, có lượt tải lên), chỉ khi nhắn người lạ / bạn bè / nhóm.
--   * Người lạ / bạn bè, 112 không thể do chữ dài: giao một phần mà chữ đã tới rồi tệp lỗi (4 lần liền mới dừng, người nhận không gửi lại); không có
--     số đo (Zalo trình duyệt, Desktop dưới 11.4, tin chỉ có chữ) mà mẫu chữ dài nhất ≤ ${SHORT_TEXT_MAX} ký tự, không AI viết lại. Tin chỉ có chữ ra mã
--     ${CODE_SEND} ("${TITLE_SEND}"), cùng chính sách.
--   * Giữ nguyên: 112 sau khi đã có yêu cầu gửi (có số đo), giao một phần mà tệp đã tới rồi chữ lỗi, chữ dài / AI viết lại, 114 / 600.
-- Thay thân aka_agent_engine_classify_signal (md5 ${OLD_MD5} → ${NEW_MD5}) và ${REPORT_PAIRS.length} chỗ trong aka_agent_engine_report_v1
-- (md5 ${REPORT_OLD_MD5} → ${REPORT_NEW_MD5}); thêm hàm đo, 2 dòng auto_error, chép dòng chính sách NET01 của Zalo cho mỗi mã.
-- Có hiệu lực ngay ở mọi bản app chạy engine v2. Sinh bằng: node scripts/build-v${NUMBER}-sql.cjs   Kiểm: scripts/campaign-outcome-engine-v${NUMBER}-smoke.cjs
-- Gỡ: migrations/${ROLLBACK_NAME}.sql. Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

${ledgerGuard}

${guard('pre', SIG, META, OLD_MD5, `Thân ${SIG} khác bản đã đọc ${READ}, dừng`)}
${guard('prereport', REPORT_SIG, REPORT_META, REPORT_OLD_MD5, `Thân ${REPORT_SIG} khác bản đã đọc ${READ}, dừng`)}

${pre}

${SNAPSHOT(`v${NUMBER}_before`)}

${NEW_CODES.map(insertCode).join('\n\n')}

${NEW};

${HELPER};
${HELPER_ACL}

${patchReport('report', REPORT_PAIRS.map(([, from, to]) => [from, to]), REPORT_OLD_MD5, REPORT_NEW_MD5)}

${guard('post', SIG, META, NEW_MD5, 'Thân phân loại mới không như bản sinh')}
${guard('postreport', REPORT_SIG, REPORT_META, REPORT_NEW_MD5, 'Thân report_v1 mới không như bản sinh')}

DO $post$
DECLARE
  v text;
  n integer;
  a text;
  t text;
  p jsonb;
BEGIN
${sampleChecks}
${helperChecks}
  IF has_function_privilege('service_role', '${HELPER_SIG}', 'EXECUTE') THEN RAISE EXCEPTION 'Hàm đo chữ ngắn còn quyền gọi'; END IF;
${policyChecks(`V${NUMBER} postflight`)}
${sameAsBefore(`v${NUMBER}_before`, `V${NUMBER} postflight`)}
END $post$;

COMMIT;
`

const rollback = `-- Gỡ V${NUMBER}: trả aka_agent_engine_classify_signal và aka_agent_engine_report_v1 về thân đọc ${READ}, bỏ chính sách và tắt mã ${CODE},
-- ${CODE_SEND}.
-- Sinh bằng scripts/build-v${NUMBER}-sql.cjs. Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
${guard('pre', SIG, META, NEW_MD5, `Thân ${SIG} không phải bản V${NUMBER}, dừng`)}
${guard('prereport', REPORT_SIG, REPORT_META, REPORT_NEW_MD5, `Thân ${REPORT_SIG} không phải bản V${NUMBER}, dừng`)}

${OLD};

${patchReport('report', [...REPORT_PAIRS].reverse().map(([, from, to]) => [to, from]), REPORT_NEW_MD5, REPORT_OLD_MD5)}
DROP FUNCTION IF EXISTS ${HELPER_SIG};
DELETE FROM public.auto_outcome_policies WHERE source = '${SOURCE}' AND error_code IN ('${CODE}', '${CODE_SEND}');
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code IN ('${CODE}', '${CODE_SEND}');

${guard('post', SIG, META, OLD_MD5, 'Thân phân loại sau khi gỡ không như bản đã đọc')}
${guard('postreport', REPORT_SIG, REPORT_META, REPORT_OLD_MD5, 'Thân report_v1 sau khi gỡ không như bản đã đọc')}
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = '${NAME}';
  END IF;
END $ledger$;
COMMIT;
`

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, `migrations/${NAME}.sql`), migration)
  fs.writeFileSync(path.join(ROOT, `migrations/${ROLLBACK_NAME}.sql`), rollback)
  console.log(`${NAME}.sql md5 ${md5(migration)}: phân loại ${OLD_MD5} -> ${NEW_MD5}, report_v1 ${REPORT_OLD_MD5} -> ${REPORT_NEW_MD5}`)
  console.log(`${ROLLBACK_NAME}.sql md5 ${md5(rollback)}`)
}
module.exports = { NUMBER, NAME, ROLLBACK_NAME, SOURCE, READ, CODE, NET01, OLD_CODES, ACTIONS, TITLE, HELP, LOG, SIG, META, REPORT_SIG, REPORT_META,
  CODE_SEND, TITLE_SEND, LOG_SEND, NEW_CODES,
  OLD, NEW, OLD_MD5, NEW_MD5, REPORT_OLD_DEF, REPORT_NEW_DEF, REPORT_OLD_MD5, REPORT_NEW_MD5, STOP_FROM, STOP_TO, OVR_FROM, OVR_TO, REPORT_PAIRS,
  SHORT_TEXT_MAX, HELPER, HELPER_SIG, HELPER_ACL, HELPER_SAMPLES, SAMPLES, migration, rollback }
