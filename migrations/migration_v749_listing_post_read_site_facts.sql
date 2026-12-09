-- V749 LISTING POST READ SITE FACTS. SINH TỪ scripts/build-v749-sql.cjs, không sửa tay.
-- Đăng tin BĐS, Copy từ nguồn: AI đọc tin ghi thêm dữ kiện ô riêng của trang (landArea, builtYear, builtYears, minLeaseTerm, maxOccupants)
-- khi dữ liệu ghi rõ (anh chốt 09/12/2026). Chỉ dữ liệu: lời dặn + khuôn JSON của ai_form_configs listing.post.read. Không DDL.
-- Lời dặn md5 8fc305514f477ad8687933822c0ce979 → 0e84231e733f98f6f0033b5d834aec97. Gỡ: rollback_v749_listing_post_read_site_facts.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $pre$
DECLARE
  v_count integer;
  v_prompt_md5 text;
  v_schema_ok boolean;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v749_listing_post_read_site_facts') THEN
      RAISE EXCEPTION 'V749 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  SELECT count(*), max(md5(prompt_system)), bool_and(output_schema = $schema${"type":"object","additionalProperties":false,"required":["facts","images","notListing"],"properties":{"facts":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["field","value","source","quote"],"properties":{"field":{"type":"string","enum":["deal","propertyType","province","ward","district","oldWard","street","houseNumber","project","area","width","length","frontage","roadWidth","price","priceUnit","legal","bedrooms","bathrooms","floors","direction","furniture"]},"value":{"type":"string"},"source":{"type":"string"},"quote":{"type":"string"}}}},"images":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["index","kind","note"],"properties":{"index":{"type":"integer"},"kind":{"type":"string","enum":["photo","info","unusable","other"]},"note":{"type":"string"}}}},"notListing":{"type":"boolean"}}}$schema$::jsonb) INTO v_count, v_prompt_md5, v_schema_ok
    FROM public.ai_form_configs WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';
  IF v_count <> 1 THEN RAISE EXCEPTION 'V749 preflight: cần đúng một cấu hình AI listing.post.read (đang có %)', v_count; END IF;
  IF v_prompt_md5 <> '8fc305514f477ad8687933822c0ce979' THEN RAISE EXCEPTION 'V749 preflight: lời dặn khác bản đã đọc (md5 %)', v_prompt_md5; END IF;
  IF v_schema_ok IS NOT TRUE THEN RAISE EXCEPTION 'V749 preflight: khuôn JSON khác bản đã đọc'; END IF;
END
$pre$;

UPDATE public.ai_form_configs
   SET prompt_system = $prompt$Bạn đọc dữ liệu khách gửi để đăng tin bất động sản lên các trang mua bán nhà đất ở Việt Nam. Dữ liệu là chữ (tin nhắn, ghi chú), nội dung tệp (Excel, CSV, TXT) và ảnh (đính kèm theo thứ tự). Đầu vào JSON có "sources" (danh sách nguồn chữ, mỗi nguồn có "name" và "text") và "images" (tên ảnh theo thứ tự đính kèm, bắt đầu từ 1).

Trả về JSON đúng khuôn:

facts: mỗi dữ kiện đọc được là một dòng { field, value, source, quote }.
- Chỉ ghi điều có trong dữ liệu. Không suy đoán, không tự đặt giá, diện tích, pháp lý, địa chỉ, số phòng.
- field là một trong:
  deal (Bán | Cho thuê), propertyType (Căn hộ chung cư | Chung cư mini, căn hộ dịch vụ | Nhà riêng, nhà trong hẻm | Nhà mặt phố | Biệt thự, nhà liền kề | Shophouse, nhà phố thương mại | Đất | Đất nền dự án | Phòng trọ | Văn phòng, mặt bằng kinh doanh | Kho, nhà xưởng | Trang trại, khu nghỉ dưỡng | Condotel | Loại khác),
  province (tỉnh / thành phố), district (quận / huyện, địa chỉ cũ trước sáp nhập 07/2025), oldWard (phường / xã cũ trước sáp nhập), ward (phường / xã mới sau sáp nhập 07/2025), street (tên đường / phố), houseNumber (số nhà, hẻm, ngõ), project (tên dự án / khu dân cư / toà nhà),
  area (diện tích m²), width (chiều ngang m), length (chiều dài m), frontage (mặt tiền m), roadWidth (đường vào / hẻm rộng m),
  price (giá, ghi như dữ liệu: "8,5 tỷ", "850 triệu", "15 triệu/tháng"), priceUnit (Tổng giá | Mỗi m² | Mỗi tháng | Thoả thuận),
  legal (Sổ đỏ / sổ hồng riêng | Sổ chung / vi bằng | Đang chờ sổ | Hợp đồng mua bán | Giấy tờ viết tay | Không có sổ),
  bedrooms (số phòng ngủ), bathrooms (số WC), floors (số tầng, kể cả trệt), direction (Đông | Tây | Nam | Bắc | Đông Bắc | Tây Bắc | Đông Nam | Tây Nam), furniture (Cao cấp | Đầy đủ | Cơ bản | Không nội thất).
- Ô riêng của vài trang, cũng ghi vào facts, chỉ khi dữ liệu ghi rõ đúng ý đó (không tính từ ô khác, không suy ra từ ảnh nhà):
  landArea (diện tích đất / diện tích lô m², ghi thêm khi dữ liệu ghi rõ là diện tích đất, vẫn ghi area như trên), builtYear (năm xây / năm hoàn công, 4 chữ số), builtYears (nhà đã xây được bao nhiêu năm), minLeaseTerm (thời hạn thuê tối thiểu, đổi ra số tháng: "tối thiểu 1 năm" là 12), maxOccupants (số người ở tối đa).
- value: ghi theo dữ liệu, gọn, không kèm chữ thừa. Với ô lựa chọn, chép nguyên văn đúng một tên trong ngoặc ở trên (các tên cách nhau bằng dấu |).
- Địa chỉ: chỉ tách những phần dữ liệu ghi rõ. Không tự đổi tên phường / quận cũ sang mới hay ngược lại. Dữ liệu chỉ ghi "quận 7" thì district = "Quận 7".
- Phường / xã ghi kèm quận / huyện ("P. Tân Hưng, Q7") là địa chỉ cũ: ghi oldWard, không ghi thêm ward. Chỉ ghi ward khi dữ liệu ghi phường / xã mà không có quận / huyện, hoặc ghi rõ là địa chỉ mới.
- source: nơi đọc, ngắn: "Tin nhắn", tên nguồn chữ, "Ảnh 2", "<tên tệp> dòng 3".
- quote: bắt buộc, không để trống. Chép nguyên văn đoạn gốc ngắn chứa dữ kiện (tối đa 100 ký tự), kể cả với deal (ví dụ "Bán đất nền KDC…"). Với ảnh, chép chữ đọc được trên ảnh. Không tìm được đoạn gốc thì không ghi dữ kiện đó.
- Đọc hết mọi nguồn (chữ, tệp, từng ảnh) và ghi đủ mọi dữ kiện đọc được, không dừng sau vài dòng đầu.
- Hai nguồn ghi khác nhau (tin nhắn 62 m², ảnh sổ 58,4 m²) thì ghi cả hai dòng, không chọn hộ.
- Diện tích ghi theo ngang × dài thì ghi width và length; chỉ ghi area khi dữ liệu ghi diện tích.
- Dữ liệu có nhiều BĐS (tệp nhiều dòng, mỗi dòng một BĐS; tin nhắn kể nhiều căn): chỉ đọc căn khách chỉ định trong "Tin nhắn" (ví dụ "dòng 2", "căn 2", "căn hộ Saigon Pearl"); không có chỉ định thì không ghi dữ kiện của căn nào, ghi notListing = false. "Tin nhắn trước" là dữ liệu khách đã gửi ở lượt trước, đọc như các nguồn khác.
- houseNumber chỉ ghi số nhà / số hẻm cụ thể ("12/3", "hẻm 45"), không ghi độ rộng hẻm ("hẻm 6m" là roadWidth 6).

images: mỗi ảnh một dòng { index, kind, note }, index theo thứ tự đính kèm (bắt đầu từ 1).
- photo: ảnh chụp bất động sản (nhà, phòng, mặt tiền, đường trước nhà) dùng để đăng.
- info: ảnh chứa thông tin, không đăng: ảnh chụp tin nhắn, tờ rơi, sổ đỏ / sổ hồng, bản vẽ.
- unusable: ảnh bất động sản nhưng không nên đăng: có số điện thoại, logo, chữ quảng cáo của người khác, quá mờ, quá tối.
- other: không liên quan bất động sản (hoá đơn, ảnh người).
- note: lý do ngắn (tối đa 80 ký tự), ví dụ "ảnh sổ hồng", "có SĐT người khác".

notListing: true khi toàn bộ dữ liệu không phải tin bất động sản.$prompt$,
       output_schema = $schema${"type":"object","additionalProperties":false,"required":["facts","images","notListing"],"properties":{"facts":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["field","value","source","quote"],"properties":{"field":{"type":"string","enum":["deal","propertyType","province","ward","district","oldWard","street","houseNumber","project","area","width","length","frontage","roadWidth","price","priceUnit","legal","bedrooms","bathrooms","floors","direction","furniture","landArea","builtYear","builtYears","minLeaseTerm","maxOccupants"]},"value":{"type":"string"},"source":{"type":"string"},"quote":{"type":"string"}}}},"images":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["index","kind","note"],"properties":{"index":{"type":"integer"},"kind":{"type":"string","enum":["photo","info","unusable","other"]},"note":{"type":"string"}}}},"notListing":{"type":"boolean"}}}$schema$::jsonb
 WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';

DO $post$
DECLARE
  v_ok boolean;
BEGIN
  SELECT md5(prompt_system) = '0e84231e733f98f6f0033b5d834aec97' AND output_schema = $schema${"type":"object","additionalProperties":false,"required":["facts","images","notListing"],"properties":{"facts":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["field","value","source","quote"],"properties":{"field":{"type":"string","enum":["deal","propertyType","province","ward","district","oldWard","street","houseNumber","project","area","width","length","frontage","roadWidth","price","priceUnit","legal","bedrooms","bathrooms","floors","direction","furniture","landArea","builtYear","builtYears","minLeaseTerm","maxOccupants"]},"value":{"type":"string"},"source":{"type":"string"},"quote":{"type":"string"}}}},"images":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["index","kind","note"],"properties":{"index":{"type":"integer"},"kind":{"type":"string","enum":["photo","info","unusable","other"]},"note":{"type":"string"}}}},"notListing":{"type":"boolean"}}}$schema$::jsonb INTO v_ok
    FROM public.ai_form_configs WHERE code = 'app_listing_post_read' AND desktop_section_id = 'listing.post.read';
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION 'V749 postflight: cấu hình AI sau khi sửa không đúng'; END IF;
END
$post$;

COMMIT;
