-- Gỡ V748: xoá hàm nguồn, bảng nguồn và sổ tin đã lấy (tin gốc đã tạo ở auto_listing_posts giữ nguyên).
BEGIN;
DROP FUNCTION IF EXISTS public.aka_agent_listing_source_v1(text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_listing_source_item_json(private.auto_listing_source_items);
DROP FUNCTION IF EXISTS private.aka_agent_listing_source_json(private.auto_listing_sources);
DROP FUNCTION IF EXISTS private.aka_agent_listing_source_settings_ok(jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_listing_source_next(jsonb, timestamptz);
DROP TABLE IF EXISTS private.auto_listing_source_items;
DROP TABLE IF EXISTS private.auto_listing_sources;
COMMIT;
