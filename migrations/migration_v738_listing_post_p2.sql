-- V738 LISTING POST P2. SINH TỪ scripts/build-v738-sql.cjs, không sửa tay.
-- Đăng tin BĐS đợt 1, phần 2: bảng tin gốc / bộ trường / nháp (schema private), RPC Desktop, công tắc web_post.campaigns (tổ chức 1),
-- 6 mã thao tác + 6 loại chiến dịch web_post_* (is_active = false: Desktop cũ coi nền tảng lạ là Facebook), 2 cấu hình AI.
-- Không vá hàm có sẵn. CREATE FUNCTION làm PostgREST nạp lại schema: apply ngoài giờ làm việc. Gỡ: rollback_v738_listing_post_p2.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v738_listing_post_p2') THEN
      RAISE EXCEPTION 'V738 p2 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auto_accounts' AND column_name = 'web_site') THEN
    RAISE EXCEPTION 'V738 p2: chưa apply p1';
  END IF;
  IF to_regprocedure('private.aka_agent_staff_scope_for_request()') IS NULL THEN RAISE EXCEPTION 'V738 p2: thiếu private.aka_agent_staff_scope_for_request()'; END IF;
  IF to_regclass('private.auto_listing_posts') IS NOT NULL OR to_regprocedure('public.aka_agent_listing_post_v1(text,jsonb)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'web_post.campaigns')
     OR EXISTS (SELECT 1 FROM public.auto_campaign_actions WHERE id LIKE 'web\_post\_%')
     OR EXISTS (SELECT 1 FROM public.auto_account_actions WHERE code LIKE 'web\_post\_%')
     OR EXISTS (SELECT 1 FROM public.ai_form_configs WHERE desktop_section_id LIKE 'listing.post.%' OR code LIKE 'app\_listing\_post\_%') THEN
    RAISE EXCEPTION 'V738 p2: đã có dữ liệu đăng tin (lần chạy trước để lại?)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ai_model WHERE id = 39 AND is_active IS TRUE AND organization_id IS NULL AND provider = 'claude'
                   AND endpoint LIKE 'https://api.anthropic.com/v1/messages%') THEN
    RAISE EXCEPTION 'V738 p2: ai_model 39 không còn là mô hình Claude dùng chung';
  END IF;
END $pre$;

ALTER TABLE public.auto_accounts VALIDATE CONSTRAINT auto_accounts_web_site_check;

-- Tin gốc (thông tin chung của một tin, không phụ thuộc trang). Mỗi lần lưu form một dòng; các chiến dịch của lần lưu cùng group_id.
CREATE TABLE private.auto_listing_posts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id bigint NOT NULL,
  staff_id bigint NOT NULL,
  group_id uuid NOT NULL,
  request_id uuid NOT NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'copy')),
  source_key text CHECK (source_key IS NULL OR length(source_key) BETWEEN 1 AND 300),
  listing jsonb NOT NULL CHECK (jsonb_typeof(listing) = 'object'),
  media jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(media) = 'array'),
  title text NOT NULL DEFAULT '',
  is_delete boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (staff_id, request_id)
);
CREATE INDEX idx_auto_listing_posts_staff_created ON private.auto_listing_posts (staff_id, created_at DESC);
CREATE INDEX idx_auto_listing_posts_group ON private.auto_listing_posts (group_id);

-- Bộ trường của từng trang (sửa ở đây khi trang đổi form, không cần phát hành app). Khuôn ở src/shared/listingPost.ts (ListingSiteSpec).
CREATE TABLE private.auto_listing_site_specs (
  site text PRIMARY KEY CHECK (site IN ('batdongsan', 'nhatot', 'cafeland', 'alonhadat', 'muaban', 'guland')),
  version integer NOT NULL CHECK (version > 0),
  spec jsonb NOT NULL CHECK (jsonb_typeof(spec) = 'object' AND spec->>'site' = site),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Nháp của form Đăng tin BĐS (mỗi nhân viên 5 nháp mới nhất).
CREATE TABLE private.auto_listing_post_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id bigint NOT NULL,
  organization_id bigint NOT NULL,
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_auto_listing_post_drafts_staff ON private.auto_listing_post_drafts (staff_id, updated_at DESC);

ALTER TABLE private.auto_listing_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_listing_site_specs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.auto_listing_post_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.auto_listing_posts, private.auto_listing_site_specs, private.auto_listing_post_drafts FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE private.auto_listing_posts, private.auto_listing_site_specs, private.auto_listing_post_drafts FROM %I', r);
      EXECUTE format('REVOKE ALL ON SEQUENCE private.auto_listing_posts_id_seq FROM %I', r);
    END IF;
  END LOOP;
END $grants$;

INSERT INTO private.auto_listing_site_specs (site, version, spec) VALUES
  ('batdongsan', 1, $spec${"site":"batdongsan","version":1,"paid":true,"photos":{"min":3,"max":24},"packages":[{"value":"normal","label":"Tin thường","paid":true}],"days":[15,30,60],"requireOneOf":[{"label":"Địa chỉ","groups":[["province","district","oldWard"],["province","newWard"]]}],"fields":[{"key":"demand","label":"Nhu cầu","from":"deal","type":"select","required":true,"options":[{"value":"Bán","from":["sell"]},{"value":"Cho thuê","from":["rent"]}]},{"key":"province","label":"Tỉnh / Thành","from":"province","type":"text"},{"key":"district","label":"Quận / Huyện","from":"district","type":"text"},{"key":"oldWard","label":"Phường / Xã","from":"oldWard","type":"text"},{"key":"newWard","label":"Phường / Xã (địa chỉ mới)","from":"ward","type":"text"},{"key":"street","label":"Đường / Phố","from":"street","type":"text"},{"key":"address","label":"Địa chỉ chi tiết","from":"houseNumber","type":"text"},{"key":"project","label":"Dự án","from":"project","type":"text"},{"key":"propertyType","label":"Loại bất động sản","from":"propertyType","type":"select","required":true,"options":[{"value":"Căn hộ chung cư","code":"324","from":["apartment"],"when":{"field":"deal","in":["sell"]}},{"value":"Chung cư mini, căn hộ dịch vụ","code":"650","from":["mini_apartment"],"when":{"field":"deal","in":["sell"]}},{"value":"Nhà riêng","code":"41","from":["house"],"when":{"field":"deal","in":["sell"]}},{"value":"Nhà biệt thự, liền kề","code":"325","from":["villa"],"when":{"field":"deal","in":["sell"]}},{"value":"Nhà mặt phố","code":"163","from":["street_house"],"when":{"field":"deal","in":["sell"]}},{"value":"Shophouse, nhà phố thương mại","code":"575","from":["shophouse"],"when":{"field":"deal","in":["sell"]}},{"value":"Đất nền dự án","code":"40","from":["project_land"],"when":{"field":"deal","in":["sell"]}},{"value":"Đất","code":"283","from":["land"],"when":{"field":"deal","in":["sell"]}},{"value":"Trang trại, khu nghỉ dưỡng","code":"44","from":["farm"],"when":{"field":"deal","in":["sell"]}},{"value":"Condotel","code":"562","from":["condotel"],"when":{"field":"deal","in":["sell"]}},{"value":"Kho, nhà xưởng","code":"45","from":["warehouse"],"when":{"field":"deal","in":["sell"]}},{"value":"Loại bất động sản khác","code":"48","from":["other","room","office"],"when":{"field":"deal","in":["sell"]}},{"value":"Căn hộ chung cư","code":"326","from":["apartment","condotel"],"when":{"field":"deal","in":["rent"]}},{"value":"Chung cư mini, căn hộ dịch vụ","code":"651","from":["mini_apartment"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà riêng","code":"52","from":["house"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà biệt thự, liền kề","code":"577","from":["villa"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà mặt phố","code":"51","from":["street_house"],"when":{"field":"deal","in":["rent"]}},{"value":"Shophouse, nhà phố thương mại","code":"576","from":["shophouse"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà trọ, phòng trọ","code":"57","from":["room"],"when":{"field":"deal","in":["rent"]}},{"value":"Văn phòng","code":"50","from":["office"],"when":{"field":"deal","in":["rent"]}},{"value":"Kho, nhà xưởng, đất","code":"53","from":["warehouse","land","project_land","farm"],"when":{"field":"deal","in":["rent"]}},{"value":"Loại bất động sản khác","code":"59","from":["other"],"when":{"field":"deal","in":["rent"]}}]},{"key":"area","label":"Diện tích (m²)","from":"area","type":"number","required":true,"min":1},{"key":"price","label":"Mức giá","from":"price","type":"number","required":true,"min":1,"when":{"field":"priceUnit","in":["total","per_m2","per_month"]}},{"key":"priceUnit","label":"Đơn vị giá","from":"priceUnit","type":"select","required":true,"options":[{"value":"VND","code":"1","from":["total"],"when":{"field":"deal","in":["sell"]}},{"value":"Giá / m²","code":"2","from":["per_m2"]},{"value":"VND / tháng","code":"1","from":["per_month","total"],"when":{"field":"deal","in":["rent"]}},{"value":"Thoả thuận","code":"0","from":["negotiable"]}]},{"key":"legal","label":"Giấy tờ pháp lý","from":"legal","type":"select","allowCustom":true,"options":[{"value":"Sổ đỏ/ Sổ hồng","from":["red_book"]},{"value":"Hợp đồng mua bán","from":["contract"]},{"value":"Đang chờ sổ","from":["pending"]}]},{"key":"furniture","label":"Nội thất","from":"furniture","type":"select","allowCustom":true,"options":[{"value":"Đầy đủ","from":["full","premium"]},{"value":"Cơ bản","from":["basic"]},{"value":"Không nội thất","from":["none"]}]},{"key":"bedrooms","label":"Số phòng ngủ","from":"bedrooms","type":"number","min":0,"max":99},{"key":"bathrooms","label":"Số phòng tắm, vệ sinh","from":"bathrooms","type":"number","min":0,"max":99},{"key":"floors","label":"Số tầng","from":"floors","type":"number","min":0,"max":199},{"key":"direction","label":"Hướng nhà","from":"direction","type":"select","options":[{"value":"Đông","from":["east"],"code":"1"},{"value":"Tây","from":["west"],"code":"2"},{"value":"Nam","from":["south"],"code":"3"},{"value":"Bắc","from":["north"],"code":"4"},{"value":"Đông Bắc","from":["north_east"],"code":"5"},{"value":"Tây Bắc","from":["north_west"],"code":"6"},{"value":"Đông Nam","from":["south_east"],"code":"8"},{"value":"Tây Nam","from":["south_west"],"code":"7"}]},{"key":"roadWidth","label":"Đường vào (m)","from":"roadWidth","type":"number","min":0},{"key":"frontage","label":"Mặt tiền (m)","from":"frontage","type":"number","min":0},{"key":"title","label":"Tiêu đề","from":"title","type":"text","required":true,"min":30,"max":99,"noPhone":true},{"key":"description","label":"Mô tả","from":"description","type":"longtext","required":true,"min":30,"max":3000}]}$spec$::jsonb),
  ('nhatot', 1, $spec${"site":"nhatot","version":1,"paid":true,"photos":{"min":3,"max":null},"packages":[{"value":"normal","label":"Tin thường","paid":true}],"days":[],"posterTypes":[{"value":"personal","label":"Cá nhân"},{"value":"broker","label":"Môi giới"}],"fields":[{"key":"category","label":"Loại bất động sản","from":"propertyType","type":"select","required":true,"options":[{"value":"Nhà ở","from":["house","street_house","villa","shophouse"]},{"value":"Căn hộ/Chung cư","from":["apartment","mini_apartment","condotel"]},{"value":"Phòng trọ","from":["room"]},{"value":"Đất","from":["land","project_land","farm"]},{"value":"Văn phòng, Mặt bằng kinh doanh","from":["office","warehouse"]}]},{"key":"want","label":"Tôi muốn","from":"deal","type":"select","required":true,"options":[{"value":"Bán","from":["sell"]},{"value":"Cho thuê","from":["rent"]}]},{"key":"project","label":"Tên toà nhà / khu dân cư / dự án","from":"project","type":"text"},{"key":"province","label":"Tỉnh, thành phố","from":"province","type":"text","required":true},{"key":"district","label":"Quận, huyện, thị xã","from":"district","type":"text","required":true},{"key":"ward","label":"Phường, xã, thị trấn","from":"oldWard","type":"text","required":true},{"key":"street","label":"Tên đường","from":"street","type":"text","required":true},{"key":"houseNumber","label":"Số nhà","from":"houseNumber","type":"text"},{"key":"houseType","label":"Loại hình","from":"propertyType","type":"select","required":true,"when":{"field":"propertyType","in":["house","street_house","villa","shophouse"]},"options":[{"value":"Nhà mặt phố, mặt tiền","from":["street_house","shophouse"]},{"value":"Nhà ngõ, hẻm","from":["house"]},{"value":"Nhà biệt thự","from":["villa"]}]},{"key":"area","label":"Diện tích đất (m²)","from":"area","type":"number","required":true,"min":1,"when":{"field":"propertyType","in":["house","street_house","villa","shophouse"]}},{"key":"areaOther","label":"Diện tích (m²)","from":"area","type":"number","min":1,"when":{"field":"propertyType","in":["apartment","mini_apartment","condotel","room","land","project_land","farm","office","warehouse","other"]}},{"key":"bedrooms","label":"Số phòng ngủ","from":"bedrooms","type":"number","required":true,"min":0,"max":99,"when":{"field":"propertyType","in":["house","street_house","villa","shophouse"]}},{"key":"bathrooms","label":"Số phòng vệ sinh","from":"bathrooms","type":"number","min":0,"max":99},{"key":"width","label":"Chiều ngang (m)","from":"width","type":"number","min":0},{"key":"length","label":"Chiều dài (m)","from":"length","type":"number","min":0},{"key":"floors","label":"Tổng số tầng","from":"floors","type":"number","min":0,"max":199},{"key":"direction","label":"Hướng cửa chính","from":"direction","type":"select","options":[{"value":"Đông","from":["east"]},{"value":"Tây","from":["west"]},{"value":"Nam","from":["south"]},{"value":"Bắc","from":["north"]},{"value":"Đông Bắc","from":["north_east"]},{"value":"Tây Bắc","from":["north_west"]},{"value":"Đông Nam","from":["south_east"]},{"value":"Tây Nam","from":["south_west"]}]},{"key":"legal","label":"Giấy tờ pháp lý","from":"legal","type":"select","options":[{"value":"Đã có sổ","from":["red_book"]},{"value":"Đang chờ sổ","from":["pending"]},{"value":"Không có sổ","from":["none"]},{"value":"Sổ chung / công chứng vi bằng","from":["shared_book"]},{"value":"Giấy tờ viết tay","from":["handwritten","contract"]}]},{"key":"furniture","label":"Tình trạng nội thất","from":"furniture","type":"select","options":[{"value":"Nội thất cao cấp","from":["premium"]},{"value":"Nội thất đầy đủ","from":["full"]},{"value":"Hoàn thiện cơ bản","from":["basic"]},{"value":"Bàn giao thô","from":["none"]}]},{"key":"title","label":"Tiêu đề tin đăng","from":"title","type":"text","required":true,"max":100,"noPhone":true},{"key":"price","label":"Giá","from":"price","type":"number","required":true,"min":1,"priceAsTotal":true},{"key":"description","label":"Mô tả","from":"description","type":"longtext","required":true,"max":1500}]}$spec$::jsonb),
  ('cafeland', 1, $spec${"site":"cafeland","version":1,"paid":false,"photos":{"min":1,"max":16},"packages":[{"value":"normal","label":"Tin Thường (miễn phí)","paid":false}],"days":[],"fields":[{"key":"deal","label":"Nhu cầu","from":"deal","type":"select","required":true,"options":[{"value":"Bán","code":"sale","from":["sell"]},{"value":"Cho thuê","code":"rent","from":["rent"]}]},{"key":"category","label":"Loại bất động sản","from":"propertyType","type":"select","required":true,"options":[{"value":"Bán nhà riêng","code":"1-2","from":["house","street_house"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán nhà phố dự án","code":"1-1","from":["shophouse"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán biệt thự","code":"1-3","from":["villa"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán căn hộ chung cư","code":"1-5","from":["apartment","condotel"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán căn hộ Mini, Dịch vụ","code":"1-56","from":["mini_apartment"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán đất nền dự án","code":"2-8","from":["project_land"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán đất thổ cư","code":"2-11","from":["land"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán đất nông, lâm nghiệp","code":"2-10","from":["farm"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán kho, nhà xưởng","code":"1-14","from":["warehouse"],"when":{"field":"deal","in":["sell"]}},{"value":"Nhà phố","code":"3-1","from":["street_house","shophouse"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà riêng","code":"3-2","from":["house"],"when":{"field":"deal","in":["rent"]}},{"value":"Biệt thự","code":"3-3","from":["villa"],"when":{"field":"deal","in":["rent"]}},{"value":"Căn hộ chung cư","code":"3-5","from":["apartment","condotel","mini_apartment"],"when":{"field":"deal","in":["rent"]}},{"value":"Văn phòng","code":"3-6","from":["office"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà Kho - Xưởng","code":"3-14","from":["warehouse"],"when":{"field":"deal","in":["rent"]}},{"value":"Phòng trọ","code":"3-15","from":["room"],"when":{"field":"deal","in":["rent"]}}]},{"key":"province","label":"Tỉnh / Thành","from":"province","type":"text","required":true},{"key":"ward","label":"Phường / Xã (địa chỉ mới)","from":"ward","type":"text","required":true},{"key":"street","label":"Đường","from":"street","type":"text","required":true,"max":100},{"key":"houseNumber","label":"Số nhà","from":"houseNumber","type":"text","max":100},{"key":"area","label":"Diện tích (m²)","from":"area","type":"number","required":true,"min":0.1},{"key":"price","label":"Giá","from":"price","type":"number","min":1000,"priceAsTotal":true,"when":{"field":"priceUnit","in":["total","per_m2","per_month"]}},{"key":"width","label":"Chiều rộng (m)","from":"width","type":"number","min":0},{"key":"length","label":"Chiều sâu (m)","from":"length","type":"number","min":0},{"key":"roadWidth","label":"Đường / hẻm trước nhà (m)","from":"roadWidth","type":"number","min":0},{"key":"floors","label":"Số tầng","from":"floors","type":"number","min":1,"max":50},{"key":"bedrooms","label":"Phòng ngủ","from":"bedrooms","type":"number","min":0,"max":99},{"key":"bathrooms","label":"Phòng tắm / WC","from":"bathrooms","type":"number","min":0,"max":99},{"key":"direction","label":"Hướng nhà","from":"direction","type":"select","options":[{"value":"Đông","from":["east"],"code":"1"},{"value":"Tây","from":["west"],"code":"2"},{"value":"Nam","from":["south"],"code":"3"},{"value":"Bắc","from":["north"],"code":"4"},{"value":"Đông Bắc","from":["north_east"],"code":"5"},{"value":"Tây Bắc","from":["north_west"],"code":"7"},{"value":"Đông Nam","from":["south_east"],"code":"6"},{"value":"Tây Nam","from":["south_west"],"code":"8"}]},{"key":"legal","label":"Pháp lý","from":"legal","type":"select","options":[{"value":"Sổ hồng","code":"1","from":["red_book"]},{"value":"Giấy tay","code":"3","from":["handwritten"]},{"value":"Đang hợp thức hóa","code":"5","from":["pending"]},{"value":"Hợp đồng","code":"7","from":["contract"]}]},{"key":"furniture","label":"Nội thất","from":"furniture","type":"select","options":[{"value":"Đầy đủ nội thất","code":"3","from":["full","premium"]},{"value":"Nội thất cơ bản","code":"2","from":["basic"]},{"value":"Không nội thất","code":"1","from":["none"]}]},{"key":"title","label":"Tiêu đề","from":"title","type":"text","required":true,"max":100},{"key":"description","label":"Mô tả chi tiết","from":"description","type":"longtext","required":true,"max":2000}]}$spec$::jsonb),
  ('alonhadat', 1, $spec${"site":"alonhadat","version":1,"paid":false,"photos":{"min":0,"max":null},"packages":[{"value":"normal","label":"Tin thường","paid":false}],"days":[],"requireOneOf":[{"label":"Phường / Xã","groups":[["oldWard"],["newWard"]]}],"fields":[{"key":"deal","label":"Loại tin","from":"deal","type":"select","required":true,"options":[{"value":"Cần bán","code":"1","from":["sell"]},{"value":"Cho thuê","code":"2","from":["rent"]}]},{"key":"propertyType","label":"Loại BĐS","from":"propertyType","type":"select","required":true,"options":[{"value":"Nhà mặt tiền","code":"1","from":["street_house","shophouse"]},{"value":"Nhà trong hẻm","code":"2","from":["house"]},{"value":"Biệt thự, nhà liền kề","code":"3","from":["villa"]},{"value":"Căn hộ chung cư","code":"4","from":["apartment","condotel"]},{"value":"Phòng trọ, nhà trọ","code":"8","from":["room"]},{"value":"Văn phòng","code":"7","from":["office"]},{"value":"Kho, xưởng","code":"5","from":["warehouse"]},{"value":"Trang trại","code":"9","from":["farm"]},{"value":"Đất thổ cư, đất ở","code":"11","from":["land"]},{"value":"Đất nền, liền kề, đất dự án","code":"12","from":["project_land"]},{"value":"Các loại khác","code":"14","from":["mini_apartment","other"]}]},{"key":"province","label":"Tỉnh / Thành","from":"province","type":"text","required":true},{"key":"district","label":"Quận / Huyện","from":"district","type":"text","required":true},{"key":"oldWard","label":"Phường / Xã","from":"oldWard","type":"text"},{"key":"newWard","label":"Phường / Xã (địa chỉ mới)","from":"ward","type":"text"},{"key":"street","label":"Đường / Phố","from":"street","type":"text","required":true},{"key":"houseNumber","label":"Số nhà","from":"houseNumber","type":"text","max":100},{"key":"project","label":"Dự án","from":"project","type":"text","required":true,"when":{"field":"propertyType","in":["apartment","condotel"]}},{"key":"projectOther","label":"Dự án","from":"project","type":"text","when":{"field":"propertyType","in":["mini_apartment","house","street_house","villa","shophouse","land","project_land","room","office","warehouse","farm","other"]}},{"key":"area","label":"Diện tích (m², số nguyên)","from":"area","type":"number","required":true,"min":1},{"key":"priceUnit","label":"Cách tính giá","from":"priceUnit","type":"select","required":true,"options":[{"value":"Tổng diện tích","code":"1","from":["total","per_month"]},{"value":"Theo m²","code":"2","from":["per_m2"]}]},{"key":"price","label":"Giá","from":"price","type":"number","required":true,"min":1000,"when":{"field":"priceUnit","in":["total","per_m2","per_month"]}},{"key":"width","label":"Chiều ngang (m)","from":"width","type":"number","min":0},{"key":"length","label":"Chiều dài (m)","from":"length","type":"number","min":0},{"key":"roadWidth","label":"Đường trước nhà (m)","from":"roadWidth","type":"number","required":true,"min":0,"when":{"field":"propertyType","in":["street_house","shophouse","house","villa","farm","land","project_land"]}},{"key":"roadWidthOther","label":"Đường trước nhà (m)","from":"roadWidth","type":"number","min":0,"when":{"field":"propertyType","in":["apartment","mini_apartment","room","office","warehouse","condotel","other"]}},{"key":"floors","label":"Số lầu","from":"floors","type":"number","required":true,"min":0,"max":199,"when":{"field":"propertyType","in":["street_house","shophouse","house","villa","apartment","condotel"]}},{"key":"floorsOther","label":"Số lầu","from":"floors","type":"number","min":0,"max":199,"when":{"field":"propertyType","in":["mini_apartment","land","project_land","room","office","warehouse","farm","other"]}},{"key":"bedrooms","label":"Số phòng ngủ","from":"bedrooms","type":"number","required":true,"min":0,"max":99,"when":{"field":"propertyType","in":["street_house","shophouse","house","villa","apartment","condotel"]}},{"key":"bedroomsOther","label":"Số phòng ngủ","from":"bedrooms","type":"number","min":0,"max":99,"when":{"field":"propertyType","in":["mini_apartment","land","project_land","room","office","warehouse","farm","other"]}},{"key":"direction","label":"Hướng","from":"direction","type":"select","options":[{"value":"Đông","code":"1","from":["east"]},{"value":"Tây","code":"2","from":["west"]},{"value":"Nam","code":"3","from":["south"]},{"value":"Bắc","code":"4","from":["north"]},{"value":"Đông Bắc","code":"6","from":["north_east"]},{"value":"Tây Bắc","code":"8","from":["north_west"]},{"value":"Đông Nam","code":"5","from":["south_east"]},{"value":"Tây Nam","code":"7","from":["south_west"]}]},{"key":"legal","label":"Pháp lý","from":"legal","type":"select","options":[{"value":"Sổ đỏ/ Sổ hồng","code":"1","from":["red_book"]},{"value":"Giấy tờ hợp lệ","code":"2","from":["shared_book","contract"]},{"value":"","from":["pending","none","handwritten"]}]},{"key":"title","label":"Tiêu đề","from":"title","type":"text","required":true,"min":30,"max":90,"noPhone":"strict"},{"key":"description","label":"Nội dung","from":"description","type":"longtext","required":true,"min":200,"max":40000,"noPhone":"strict"}]}$spec$::jsonb);

-- Desktop: nhân viên lấy từ phiên. Mọi đọc / ghi tin gốc, bộ trường, nháp của form Đăng tin BĐS đi qua đây.
CREATE FUNCTION public.aka_agent_listing_post_v1(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public SET statement_timeout = '15s' AS $fn$
DECLARE
  v_staff bigint := private.aka_agent_staff_scope_for_request();
  v_org bigint;
  v_setting jsonb;
  v_enabled boolean := false;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_row private.auto_listing_posts%ROWTYPE;
  v_id bigint;
  v_request uuid;
  v_group uuid;
  v_draft uuid;
  v_listing jsonb;
  v_media jsonb;
BEGIN
  IF coalesce(v_staff, 0) <= 0 THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_no_session'; END IF;
  SELECT organization_id INTO v_org FROM public.org_staff WHERE id = v_staff AND is_active IS TRUE AND deleted_at IS NULL;
  IF v_org IS NULL THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_no_session'; END IF;
  BEGIN
    SELECT value::jsonb INTO v_setting FROM public.auto_system_settings WHERE key = 'web_post.campaigns' AND is_active IS TRUE;
  EXCEPTION WHEN invalid_text_representation THEN v_setting := NULL;
  END;
  v_enabled := coalesce(jsonb_typeof(v_setting) = 'object' AND (v_setting->>'mode' = 'all'
    OR (jsonb_typeof(v_setting->'organizationIds') = 'array' AND v_setting->'organizationIds' @> to_jsonb(v_org))), false);

  IF p_action = 'access' THEN
    RETURN jsonb_build_object('ok', true, 'enabled', v_enabled, 'limits', coalesce(v_setting->'limits', '{}'::jsonb),
      'autoPost', coalesce(v_enabled AND v_setting->'autoPost' = 'true'::jsonb, false),
      'specs', CASE WHEN v_enabled THEN coalesce((SELECT jsonb_agg(jsonb_build_object('site', s.site, 'version', s.version, 'spec', s.spec) ORDER BY s.site)
        FROM private.auto_listing_site_specs s), '[]'::jsonb) ELSE '[]'::jsonb END);
  END IF;
  IF NOT v_enabled THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'listing_post_not_enabled'; END IF;

  IF p_action = 'create' THEN
    BEGIN
      v_request := (v_payload->>'requestId')::uuid;
      v_group := (v_payload->>'groupId')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END;
    v_listing := v_payload->'listing';
    v_media := coalesce(v_payload->'media', '[]'::jsonb);
    IF v_request IS NULL OR v_group IS NULL OR jsonb_typeof(v_listing) IS DISTINCT FROM 'object' OR jsonb_typeof(v_media) IS DISTINCT FROM 'array'
       OR octet_length(v_listing::text) > 200000 OR jsonb_array_length(v_media) > 60 OR octet_length(v_media::text) > 100000 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    -- Bấm Lưu lại sau khi lưu dở: cùng mã yêu cầu thì trả tin đã tạo.
    SELECT * INTO v_row FROM private.auto_listing_posts WHERE staff_id = v_staff AND request_id = v_request;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'groupId', v_row.group_id, 'existing', true);
    END IF;
    INSERT INTO private.auto_listing_posts (organization_id, staff_id, group_id, request_id, source, listing, media, title)
    VALUES (v_org, v_staff, v_group, v_request, 'manual', v_listing, v_media, left(coalesce(v_payload->>'title', ''), 300))
    ON CONFLICT (staff_id, request_id) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT id INTO v_id FROM private.auto_listing_posts WHERE staff_id = v_staff AND request_id = v_request;
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'groupId', v_group, 'existing', false);
  END IF;

  IF p_action = 'get' THEN
    BEGIN
      v_id := (v_payload->>'id')::bigint;
    EXCEPTION WHEN invalid_text_representation THEN v_id := NULL;
    END;
    SELECT * INTO v_row FROM private.auto_listing_posts WHERE id = v_id AND staff_id = v_staff AND NOT is_delete;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'groupId', v_row.group_id, 'listing', v_row.listing, 'media', v_row.media,
      'title', v_row.title, 'createdAt', v_row.created_at);
  END IF;

  IF p_action = 'draft_latest' THEN
    RETURN jsonb_build_object('ok', true, 'draft', (SELECT jsonb_build_object('id', d.id, 'data', d.data, 'updatedAt', d.updated_at)
      FROM private.auto_listing_post_drafts d WHERE d.staff_id = v_staff ORDER BY d.updated_at DESC LIMIT 1));
  END IF;

  IF p_action = 'draft_save' THEN
    IF jsonb_typeof(v_payload->'data') IS DISTINCT FROM 'object' OR octet_length((v_payload->'data')::text) > 300000 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END IF;
    BEGIN
      v_draft := nullif(v_payload->>'id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_payload';
    END;
    IF v_draft IS NOT NULL THEN
      UPDATE private.auto_listing_post_drafts SET data = v_payload->'data', updated_at = clock_timestamp()
       WHERE id = v_draft AND staff_id = v_staff;
      IF NOT FOUND THEN v_draft := NULL; END IF;
    END IF;
    IF v_draft IS NULL THEN
      INSERT INTO private.auto_listing_post_drafts (staff_id, organization_id, data) VALUES (v_staff, v_org, v_payload->'data') RETURNING id INTO v_draft;
      -- Mỗi nhân viên giữ 5 nháp mới nhất.
      DELETE FROM private.auto_listing_post_drafts d WHERE d.staff_id = v_staff
        AND d.id NOT IN (SELECT x.id FROM private.auto_listing_post_drafts x WHERE x.staff_id = v_staff ORDER BY x.updated_at DESC LIMIT 5);
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_draft, 'updatedAt', clock_timestamp());
  END IF;

  IF p_action = 'draft_delete' THEN
    BEGIN
      v_draft := nullif(v_payload->>'id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN v_draft := NULL;
    END;
    DELETE FROM private.auto_listing_post_drafts WHERE id = v_draft AND staff_id = v_staff;
    RETURN jsonb_build_object('ok', true, 'deleted', FOUND);
  END IF;

  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'listing_post_invalid_action';
END
$fn$;

REVOKE ALL ON FUNCTION public.aka_agent_listing_post_v1(text, jsonb) FROM PUBLIC;
DO $fgrants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_listing_post_v1(text, jsonb) FROM %I', r);
    END IF;
  END LOOP;
END $fgrants$;
GRANT EXECUTE ON FUNCTION public.aka_agent_listing_post_v1(text, jsonb) TO aka_agent_desktop;

-- Công tắc: tổ chức thấy loại tài khoản theo trang + form Đăng tin BĐS (hoặc "mode": "all"); limits = mặc định / trần tin mỗi ngày, nghỉ tối thiểu.
INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
VALUES ('web_post.campaigns', '{"organizationIds":[1],"limits":{"defaultDaily":5,"maxDaily":20,"minSleepSeconds":60}}',
  'Đăng tin BĐS (V738): organizationIds = tổ chức thấy tài khoản theo trang (Batdongsan, Nhà Tốt…) và form Đăng tin BĐS (hoặc "mode": "all"); limits = mặc định / trần số tin mỗi ngày, nghỉ tối thiểu giữa hai tin (giây).',
  false, true);

-- Mã thao tác tính hạn mức: mỗi tin gửi đi một lượt (đợt 2 mới có bộ chạy).
INSERT INTO public.auto_account_actions (flatform_type, name, code, is_active, is_delete, operation_class) VALUES
  ('web', 'Đăng tin Batdongsan', 'web_post_batdongsan', true, false, 'delivery'),
  ('web', 'Đăng tin Nhà Tốt', 'web_post_nhatot', true, false, 'delivery'),
  ('web', 'Đăng tin Cafeland', 'web_post_cafeland', true, false, 'delivery'),
  ('web', 'Đăng tin Alonhadat', 'web_post_alonhadat', true, false, 'delivery'),
  ('web', 'Đăng tin Muaban', 'web_post_muaban', true, false, 'delivery'),
  ('web', 'Đăng tin Guland', 'web_post_guland', true, false, 'delivery');

-- Loại chiến dịch (tắt sẵn; Desktop mới đọc riêng khi tổ chức bật web_post.campaigns).
INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active, is_delete, workflow_id, limit_check_action_codes, allow_multiple_accounts,
  allow_secondary_account, show_staff_delivery_cooldown) VALUES
  ('web_post_batdongsan', 'Đăng tin Batdongsan', 'web', false, false, NULL, ARRAY['web_post_batdongsan']::text[], false, false, false),
  ('web_post_nhatot', 'Đăng tin Nhà Tốt', 'web', false, false, NULL, ARRAY['web_post_nhatot']::text[], false, false, false),
  ('web_post_cafeland', 'Đăng tin Cafeland', 'web', false, false, NULL, ARRAY['web_post_cafeland']::text[], false, false, false),
  ('web_post_alonhadat', 'Đăng tin Alonhadat', 'web', false, false, NULL, ARRAY['web_post_alonhadat']::text[], false, false, false),
  ('web_post_muaban', 'Đăng tin Muaban', 'web', false, false, NULL, ARRAY['web_post_muaban']::text[], false, false, false),
  ('web_post_guland', 'Đăng tin Guland', 'web', false, false, NULL, ARRAY['web_post_guland']::text[], false, false, false);

-- Cấu hình AI của form (lời dặn ở scripts/listing-post/prompts/; khuôn trả về ở src/shared/listingPost.ts).
INSERT INTO public.ai_form_configs (code, name, desktop_section_id, model_id, prompt_system, prompt_user, output_schema, campaign_scope, campaign_action_ids,
  is_active, is_reasoning, timeout_ms, response_parser, response_path, request_options) VALUES
  ('app_listing_post_read', 'Đăng tin BĐS: AI đọc dữ liệu (chữ, tệp, ảnh)', 'listing.post.read', 39,
   $sys$Bạn đọc dữ liệu khách gửi để đăng tin bất động sản lên các trang mua bán nhà đất ở Việt Nam. Dữ liệu là chữ (tin nhắn, ghi chú), nội dung tệp (Excel, CSV, TXT) và ảnh (đính kèm theo thứ tự). Đầu vào JSON có "sources" (danh sách nguồn chữ, mỗi nguồn có "name" và "text") và "images" (tên ảnh theo thứ tự đính kèm, bắt đầu từ 1).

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

notListing: true khi toàn bộ dữ liệu không phải tin bất động sản.$sys$,
   '{{listingContext}}', $schema${"type":"object","additionalProperties":false,"required":["facts","images","notListing"],"properties":{"facts":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["field","value","source","quote"],"properties":{"field":{"type":"string","enum":["deal","propertyType","province","ward","district","oldWard","street","houseNumber","project","area","width","length","frontage","roadWidth","price","priceUnit","legal","bedrooms","bathrooms","floors","direction","furniture"]},"value":{"type":"string"},"source":{"type":"string"},"quote":{"type":"string"}}}},"images":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["index","kind","note"],"properties":{"index":{"type":"integer"},"kind":{"type":"string","enum":["photo","info","unusable","other"]},"note":{"type":"string"}}}},"notListing":{"type":"boolean"}}}$schema$::jsonb, 'selected', ARRAY['web_post_batdongsan', 'web_post_nhatot', 'web_post_cafeland', 'web_post_alonhadat', 'web_post_muaban', 'web_post_guland']::text[],
   true, false, 120000, 'auto', NULL, '{"output_config":{"effort":"medium"}}'::jsonb),
  ('app_listing_post_coordinator', 'Đăng tin BĐS: AI điều phối', 'listing.post.coordinator', 39,
   $sys$Bạn là AI điều phối nhập liệu tin đăng bất động sản. Bạn nhận tin gốc hiện có, các dữ kiện mới đọc từ dữ liệu khách gửi, yêu cầu của các trang khách chọn đăng và lỗi do bộ kiểm của phần mềm tìm ra. Việc của bạn: điền tin gốc từ dữ kiện, viết tiêu đề / mô tả, và liệt kê những mục khách cần xem.

Đầu vào JSON:
- listing: tin gốc hiện có, mỗi ô { value, source }. source = "user" (khách tự nhập), "answer" (khách trả lời câu hỏi), "ai" (aka điền).
- facts: dữ kiện mới đọc được { field, value, source, quote } (có thể rỗng khi khách chỉ trả lời hoặc tự sửa ô).
- images: phân loại ảnh khách gửi { index, kind, note }.
- sites: trang khách chọn, mỗi trang { site, required (ô tin gốc trang bắt buộc), titleMin, titleMax, descriptionMin, descriptionMax, photosMin }.
- issues: lỗi bộ kiểm của phần mềm theo từng trang (thiếu ô, quá dài, có số điện thoại…).
- photos: số ảnh sẽ đăng.
- answered: câu khách đã trả lời ở các lượt trước { question, answer }.
- titleLocked / descriptionLocked: true khi khách đã tự sửa tiêu đề / mô tả.
- message: điều khách vừa nhắn cho aka (có thể là yêu cầu sửa: "đổi giá thành 8,9 tỷ").
- received: dữ liệu khách gửi lượt này { message (có chữ không), files [{ name, lines (số dòng có chữ), preview (đầu nội dung) }], images (số ảnh) }. facts rỗng mà received có tệp / ảnh thì không nói là chưa nhận được dữ liệu.

Trả về JSON đúng khuôn:

updates: giá trị nên điền vào tin gốc { field, value, source }.
- Chỉ dùng dữ kiện trong facts, câu trả lời trong answered, hoặc yêu cầu sửa rõ ràng trong message. Không tự đặt giá, diện tích, pháp lý, địa chỉ, số phòng.
- Không điền ô có source "user" hoặc "answer"; phần mềm sẽ tự hỏi khách khi dữ kiện mới khác ô khách đã nhập.
- Hai nguồn ghi khác nhau mà chưa biết đúng sai: không điền, thêm một mục conflict. Hai cách viết của cùng một thứ (tên dự án "Q7 Riverside" và "Q7 Riverside Complex", số lệch dưới 2% như 76 m² và 4,5 x 17 = 76,5 m²) không phải khác nhau: điền cách viết đầy đủ / số dữ liệu ghi, không hỏi.
- value ghi gọn như dữ kiện ("8,5 tỷ", "62", "Sổ đỏ / sổ hồng riêng"). source: nơi lấy, ngắn ("Tin nhắn", "Ảnh 2", "Bạn trả lời aka").
- Có thể suy ra ô lựa chọn khi dữ kiện nói rõ: "nhà hẻm 3m" → propertyType Nhà riêng; "cho thuê 15 triệu/tháng" → priceUnit Mỗi tháng; giá tổng → priceUnit Tổng giá; giá tính bằng tỷ không kèm thời gian (/tháng, /năm) → deal Bán.

title / description: chuỗi rỗng = không đổi.
- Chỉ viết khi titleLocked / descriptionLocked là false và đã đủ dữ kiện chính (loại giao dịch, loại BĐS, khu vực, diện tích hoặc giá).
- Tiêu đề: tiếng Việt có dấu, viết hoa đầu câu, không viết hoa toàn bộ, không số điện thoại, không emoji, không ký tự lặp; độ dài trong khoảng mọi trang chấp nhận (từ titleMin lớn nhất tới titleMax nhỏ nhất của sites).
- Mô tả: mô tả bất động sản thuần (vị trí, diện tích, kết cấu, pháp lý, tiện ích xung quanh), không số điện thoại, không nội dung không liên quan, không bịa chi tiết ngoài dữ kiện; độ dài trong khoảng mọi trang chấp nhận. Trang batdongsan từ chối mô tả có câu không liên quan tới bất động sản đang bán / cho thuê.
- Tin gốc đã có tiêu đề / mô tả do aka viết mà dữ kiện đổi: viết lại cho khớp.
- Ô đang chờ khách chọn (dữ kiện mới khác ô có source "user" / "answer", hoặc có mục conflict): tiêu đề / mô tả dùng giá trị đang có trong listing hoặc bỏ chi tiết đó, không dùng giá trị đang chờ chọn.

items: mục khách cần xem { kind, field, question, options, blocking }, mục chặn lưu xếp trước.
- missing: ô một trang bắt buộc mà dữ liệu chưa có (xem sites.required và issues). Ô ghi kèm "(khi … là …)" trong sites.required là bắt buộc khi ô kia đúng giá trị đó, tính cả giá trị bạn điền ở lượt này (ví dụ điền propertyType Nhà riêng thì Nhà Tốt cần bedrooms). Mỗi ô bắt buộc còn thiếu phải nằm trong một mục; nhiều ô cùng thiếu thì hỏi gọn trong ít mục (field ghi ô đầu tiên, câu hỏi nêu đủ các ô).
- conflict: hai nguồn ghi khác nhau (nêu rõ từng nguồn ghi gì).
- suspect: nghi sai: giá mỗi m² lệch bất thường (thừa / thiếu một số 0), diện tích không khớp ngang × dài, số tầng / số phòng vô lý, phường không thuộc quận.
- unclear: chữ trong ảnh không đọc rõ; không chắc thì hỏi, không điền bừa.
- site_rule: quy định trang mà issues chưa nêu (ví dụ mô tả có nội dung trang không cho phép). Không lặp lại lỗi đã có trong issues; không nêu số ảnh, phí, gói đăng, "Bạn là": phần mềm tự kiểm và tự báo.
- unusable: ảnh không dùng được (theo images kind unusable), không chặn lưu.
- not_listing: dữ liệu không phải tin bất động sản.
- need_more: dữ liệu quá ít ("bán nhà quận 7"): xin thêm dữ liệu (diện tích, giá, địa chỉ, ảnh) trong một mục. Đã có mục need_more thì không thêm mục missing riêng cho từng ô.
- Dữ liệu có nhiều BĐS mà khách chưa chỉ căn nào (tệp nhiều dòng trong received.files, tin nhắn kể nhiều căn): một mục need_more, field rỗng, hỏi khách đăng căn nào; options là tên ngắn từng căn (tối đa 4, ví dụ "Dòng 2: Căn hộ Masteri Thảo Điền", "Căn 2: Căn hộ Saigon Pearl"). Khách bấm thì phần mềm đọc lại dữ liệu theo căn đã chọn. Không điền ô nào của các căn và không thêm mục khác.
- field: tên ô tin gốc liên quan (deal, propertyType, province, district, oldWard, ward, street, houseNumber, project, area, width, length, frontage, roadWidth, price, priceUnit, legal, bedrooms, bathrooms, floors, direction, furniture), hoặc chuỗi rỗng.
- question: câu ngắn, tiếng Việt tự nhiên, xưng "bạn", nêu cụ thể (ví dụ "Diện tích: tin nhắn ghi 62 m², ảnh sổ ghi 58,4 m². Dùng số nào?").
- options: tối đa 4 câu trả lời nhanh, mỗi câu là giá trị điền thẳng được vào ô (ví dụ "62 m²", "58,4 m²", "Sổ đỏ / sổ hồng riêng"); không có thì để mảng rỗng. Chỉ đưa giá trị có trong dữ liệu, lựa chọn có sẵn của ô (Bán / Cho thuê, loại BĐS, pháp lý…) hoặc tỉnh / thành của quận / huyện đã ghi; không đoán tên phường, đường, số nhà, dự án.
- blocking: true khi chưa trả lời thì chưa nên lưu (thiếu ô trang bắt buộc, hai nguồn khác nhau ở giá / diện tích / địa chỉ, nghi sai); false với mục để khách biết.
- Không hỏi lại điều đã có trong answered. Không hỏi ô mà không trang nào cần và dữ liệu không có.

status: "ready" khi không còn mục blocking, "need_info" khi còn.$sys$,
   '{{listingContext}}', $schema${"type":"object","additionalProperties":false,"required":["updates","title","description","items","status"],"properties":{"updates":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["field","value","source"],"properties":{"field":{"type":"string","enum":["deal","propertyType","province","ward","district","oldWard","street","houseNumber","project","area","width","length","frontage","roadWidth","price","priceUnit","legal","bedrooms","bathrooms","floors","direction","furniture"]},"value":{"type":"string"},"source":{"type":"string"}}}},"title":{"type":"string"},"description":{"type":"string"},"items":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["kind","field","question","options","blocking"],"properties":{"kind":{"type":"string","enum":["missing","conflict","suspect","unclear","site_rule","unusable","not_listing","need_more"]},"field":{"type":"string"},"question":{"type":"string"},"options":{"type":"array","items":{"type":"string"}},"blocking":{"type":"boolean"}}}},"status":{"type":"string","enum":["need_info","ready"]}}}$schema$::jsonb, 'selected', ARRAY['web_post_batdongsan', 'web_post_nhatot', 'web_post_cafeland', 'web_post_alonhadat', 'web_post_muaban', 'web_post_guland']::text[],
   true, false, 120000, 'auto', NULL, '{"output_config":{"effort":"medium"}}'::jsonb);

DO $post$
BEGIN
  IF (SELECT count(*) FROM private.auto_listing_site_specs) <> 4 THEN RAISE EXCEPTION 'V738 p2 postflight: bộ trường'; END IF;
  IF (SELECT count(*) FROM public.auto_campaign_actions WHERE id LIKE 'web\_post\_%' AND is_active IS FALSE) <> 6 THEN RAISE EXCEPTION 'V738 p2 postflight: loại chiến dịch'; END IF;
  IF (SELECT count(*) FROM public.auto_account_actions WHERE code LIKE 'web\_post\_%') <> 6 THEN RAISE EXCEPTION 'V738 p2 postflight: mã thao tác'; END IF;
  IF (SELECT count(*) FROM public.ai_form_configs WHERE desktop_section_id LIKE 'listing.post.%' AND is_active) <> 2 THEN RAISE EXCEPTION 'V738 p2 postflight: cấu hình AI'; END IF;
  IF NOT has_function_privilege('aka_agent_desktop', 'public.aka_agent_listing_post_v1(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.aka_agent_listing_post_v1(text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.aka_agent_listing_post_v1(text,jsonb)', 'EXECUTE')
     OR has_table_privilege('aka_agent_desktop', 'private.auto_listing_posts', 'SELECT')
     OR has_table_privilege('anon', 'private.auto_listing_posts', 'SELECT') THEN
    RAISE EXCEPTION 'V738 p2 postflight: quyền';
  END IF;
  IF (SELECT md5(spec::text) FROM private.auto_listing_site_specs WHERE site = 'batdongsan') IS DISTINCT FROM md5($spec${"site":"batdongsan","version":1,"paid":true,"photos":{"min":3,"max":24},"packages":[{"value":"normal","label":"Tin thường","paid":true}],"days":[15,30,60],"requireOneOf":[{"label":"Địa chỉ","groups":[["province","district","oldWard"],["province","newWard"]]}],"fields":[{"key":"demand","label":"Nhu cầu","from":"deal","type":"select","required":true,"options":[{"value":"Bán","from":["sell"]},{"value":"Cho thuê","from":["rent"]}]},{"key":"province","label":"Tỉnh / Thành","from":"province","type":"text"},{"key":"district","label":"Quận / Huyện","from":"district","type":"text"},{"key":"oldWard","label":"Phường / Xã","from":"oldWard","type":"text"},{"key":"newWard","label":"Phường / Xã (địa chỉ mới)","from":"ward","type":"text"},{"key":"street","label":"Đường / Phố","from":"street","type":"text"},{"key":"address","label":"Địa chỉ chi tiết","from":"houseNumber","type":"text"},{"key":"project","label":"Dự án","from":"project","type":"text"},{"key":"propertyType","label":"Loại bất động sản","from":"propertyType","type":"select","required":true,"options":[{"value":"Căn hộ chung cư","code":"324","from":["apartment"],"when":{"field":"deal","in":["sell"]}},{"value":"Chung cư mini, căn hộ dịch vụ","code":"650","from":["mini_apartment"],"when":{"field":"deal","in":["sell"]}},{"value":"Nhà riêng","code":"41","from":["house"],"when":{"field":"deal","in":["sell"]}},{"value":"Nhà biệt thự, liền kề","code":"325","from":["villa"],"when":{"field":"deal","in":["sell"]}},{"value":"Nhà mặt phố","code":"163","from":["street_house"],"when":{"field":"deal","in":["sell"]}},{"value":"Shophouse, nhà phố thương mại","code":"575","from":["shophouse"],"when":{"field":"deal","in":["sell"]}},{"value":"Đất nền dự án","code":"40","from":["project_land"],"when":{"field":"deal","in":["sell"]}},{"value":"Đất","code":"283","from":["land"],"when":{"field":"deal","in":["sell"]}},{"value":"Trang trại, khu nghỉ dưỡng","code":"44","from":["farm"],"when":{"field":"deal","in":["sell"]}},{"value":"Condotel","code":"562","from":["condotel"],"when":{"field":"deal","in":["sell"]}},{"value":"Kho, nhà xưởng","code":"45","from":["warehouse"],"when":{"field":"deal","in":["sell"]}},{"value":"Loại bất động sản khác","code":"48","from":["other","room","office"],"when":{"field":"deal","in":["sell"]}},{"value":"Căn hộ chung cư","code":"326","from":["apartment","condotel"],"when":{"field":"deal","in":["rent"]}},{"value":"Chung cư mini, căn hộ dịch vụ","code":"651","from":["mini_apartment"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà riêng","code":"52","from":["house"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà biệt thự, liền kề","code":"577","from":["villa"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà mặt phố","code":"51","from":["street_house"],"when":{"field":"deal","in":["rent"]}},{"value":"Shophouse, nhà phố thương mại","code":"576","from":["shophouse"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà trọ, phòng trọ","code":"57","from":["room"],"when":{"field":"deal","in":["rent"]}},{"value":"Văn phòng","code":"50","from":["office"],"when":{"field":"deal","in":["rent"]}},{"value":"Kho, nhà xưởng, đất","code":"53","from":["warehouse","land","project_land","farm"],"when":{"field":"deal","in":["rent"]}},{"value":"Loại bất động sản khác","code":"59","from":["other"],"when":{"field":"deal","in":["rent"]}}]},{"key":"area","label":"Diện tích (m²)","from":"area","type":"number","required":true,"min":1},{"key":"price","label":"Mức giá","from":"price","type":"number","required":true,"min":1,"when":{"field":"priceUnit","in":["total","per_m2","per_month"]}},{"key":"priceUnit","label":"Đơn vị giá","from":"priceUnit","type":"select","required":true,"options":[{"value":"VND","code":"1","from":["total"],"when":{"field":"deal","in":["sell"]}},{"value":"Giá / m²","code":"2","from":["per_m2"]},{"value":"VND / tháng","code":"1","from":["per_month","total"],"when":{"field":"deal","in":["rent"]}},{"value":"Thoả thuận","code":"0","from":["negotiable"]}]},{"key":"legal","label":"Giấy tờ pháp lý","from":"legal","type":"select","allowCustom":true,"options":[{"value":"Sổ đỏ/ Sổ hồng","from":["red_book"]},{"value":"Hợp đồng mua bán","from":["contract"]},{"value":"Đang chờ sổ","from":["pending"]}]},{"key":"furniture","label":"Nội thất","from":"furniture","type":"select","allowCustom":true,"options":[{"value":"Đầy đủ","from":["full","premium"]},{"value":"Cơ bản","from":["basic"]},{"value":"Không nội thất","from":["none"]}]},{"key":"bedrooms","label":"Số phòng ngủ","from":"bedrooms","type":"number","min":0,"max":99},{"key":"bathrooms","label":"Số phòng tắm, vệ sinh","from":"bathrooms","type":"number","min":0,"max":99},{"key":"floors","label":"Số tầng","from":"floors","type":"number","min":0,"max":199},{"key":"direction","label":"Hướng nhà","from":"direction","type":"select","options":[{"value":"Đông","from":["east"],"code":"1"},{"value":"Tây","from":["west"],"code":"2"},{"value":"Nam","from":["south"],"code":"3"},{"value":"Bắc","from":["north"],"code":"4"},{"value":"Đông Bắc","from":["north_east"],"code":"5"},{"value":"Tây Bắc","from":["north_west"],"code":"6"},{"value":"Đông Nam","from":["south_east"],"code":"8"},{"value":"Tây Nam","from":["south_west"],"code":"7"}]},{"key":"roadWidth","label":"Đường vào (m)","from":"roadWidth","type":"number","min":0},{"key":"frontage","label":"Mặt tiền (m)","from":"frontage","type":"number","min":0},{"key":"title","label":"Tiêu đề","from":"title","type":"text","required":true,"min":30,"max":99,"noPhone":true},{"key":"description","label":"Mô tả","from":"description","type":"longtext","required":true,"min":30,"max":3000}]}$spec$::jsonb::text) THEN
    RAISE EXCEPTION 'V738 p2 postflight: bộ trường batdongsan';
  END IF;
  IF (SELECT md5(spec::text) FROM private.auto_listing_site_specs WHERE site = 'nhatot') IS DISTINCT FROM md5($spec${"site":"nhatot","version":1,"paid":true,"photos":{"min":3,"max":null},"packages":[{"value":"normal","label":"Tin thường","paid":true}],"days":[],"posterTypes":[{"value":"personal","label":"Cá nhân"},{"value":"broker","label":"Môi giới"}],"fields":[{"key":"category","label":"Loại bất động sản","from":"propertyType","type":"select","required":true,"options":[{"value":"Nhà ở","from":["house","street_house","villa","shophouse"]},{"value":"Căn hộ/Chung cư","from":["apartment","mini_apartment","condotel"]},{"value":"Phòng trọ","from":["room"]},{"value":"Đất","from":["land","project_land","farm"]},{"value":"Văn phòng, Mặt bằng kinh doanh","from":["office","warehouse"]}]},{"key":"want","label":"Tôi muốn","from":"deal","type":"select","required":true,"options":[{"value":"Bán","from":["sell"]},{"value":"Cho thuê","from":["rent"]}]},{"key":"project","label":"Tên toà nhà / khu dân cư / dự án","from":"project","type":"text"},{"key":"province","label":"Tỉnh, thành phố","from":"province","type":"text","required":true},{"key":"district","label":"Quận, huyện, thị xã","from":"district","type":"text","required":true},{"key":"ward","label":"Phường, xã, thị trấn","from":"oldWard","type":"text","required":true},{"key":"street","label":"Tên đường","from":"street","type":"text","required":true},{"key":"houseNumber","label":"Số nhà","from":"houseNumber","type":"text"},{"key":"houseType","label":"Loại hình","from":"propertyType","type":"select","required":true,"when":{"field":"propertyType","in":["house","street_house","villa","shophouse"]},"options":[{"value":"Nhà mặt phố, mặt tiền","from":["street_house","shophouse"]},{"value":"Nhà ngõ, hẻm","from":["house"]},{"value":"Nhà biệt thự","from":["villa"]}]},{"key":"area","label":"Diện tích đất (m²)","from":"area","type":"number","required":true,"min":1,"when":{"field":"propertyType","in":["house","street_house","villa","shophouse"]}},{"key":"areaOther","label":"Diện tích (m²)","from":"area","type":"number","min":1,"when":{"field":"propertyType","in":["apartment","mini_apartment","condotel","room","land","project_land","farm","office","warehouse","other"]}},{"key":"bedrooms","label":"Số phòng ngủ","from":"bedrooms","type":"number","required":true,"min":0,"max":99,"when":{"field":"propertyType","in":["house","street_house","villa","shophouse"]}},{"key":"bathrooms","label":"Số phòng vệ sinh","from":"bathrooms","type":"number","min":0,"max":99},{"key":"width","label":"Chiều ngang (m)","from":"width","type":"number","min":0},{"key":"length","label":"Chiều dài (m)","from":"length","type":"number","min":0},{"key":"floors","label":"Tổng số tầng","from":"floors","type":"number","min":0,"max":199},{"key":"direction","label":"Hướng cửa chính","from":"direction","type":"select","options":[{"value":"Đông","from":["east"]},{"value":"Tây","from":["west"]},{"value":"Nam","from":["south"]},{"value":"Bắc","from":["north"]},{"value":"Đông Bắc","from":["north_east"]},{"value":"Tây Bắc","from":["north_west"]},{"value":"Đông Nam","from":["south_east"]},{"value":"Tây Nam","from":["south_west"]}]},{"key":"legal","label":"Giấy tờ pháp lý","from":"legal","type":"select","options":[{"value":"Đã có sổ","from":["red_book"]},{"value":"Đang chờ sổ","from":["pending"]},{"value":"Không có sổ","from":["none"]},{"value":"Sổ chung / công chứng vi bằng","from":["shared_book"]},{"value":"Giấy tờ viết tay","from":["handwritten","contract"]}]},{"key":"furniture","label":"Tình trạng nội thất","from":"furniture","type":"select","options":[{"value":"Nội thất cao cấp","from":["premium"]},{"value":"Nội thất đầy đủ","from":["full"]},{"value":"Hoàn thiện cơ bản","from":["basic"]},{"value":"Bàn giao thô","from":["none"]}]},{"key":"title","label":"Tiêu đề tin đăng","from":"title","type":"text","required":true,"max":100,"noPhone":true},{"key":"price","label":"Giá","from":"price","type":"number","required":true,"min":1,"priceAsTotal":true},{"key":"description","label":"Mô tả","from":"description","type":"longtext","required":true,"max":1500}]}$spec$::jsonb::text) THEN
    RAISE EXCEPTION 'V738 p2 postflight: bộ trường nhatot';
  END IF;
  IF (SELECT md5(spec::text) FROM private.auto_listing_site_specs WHERE site = 'cafeland') IS DISTINCT FROM md5($spec${"site":"cafeland","version":1,"paid":false,"photos":{"min":1,"max":16},"packages":[{"value":"normal","label":"Tin Thường (miễn phí)","paid":false}],"days":[],"fields":[{"key":"deal","label":"Nhu cầu","from":"deal","type":"select","required":true,"options":[{"value":"Bán","code":"sale","from":["sell"]},{"value":"Cho thuê","code":"rent","from":["rent"]}]},{"key":"category","label":"Loại bất động sản","from":"propertyType","type":"select","required":true,"options":[{"value":"Bán nhà riêng","code":"1-2","from":["house","street_house"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán nhà phố dự án","code":"1-1","from":["shophouse"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán biệt thự","code":"1-3","from":["villa"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán căn hộ chung cư","code":"1-5","from":["apartment","condotel"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán căn hộ Mini, Dịch vụ","code":"1-56","from":["mini_apartment"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán đất nền dự án","code":"2-8","from":["project_land"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán đất thổ cư","code":"2-11","from":["land"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán đất nông, lâm nghiệp","code":"2-10","from":["farm"],"when":{"field":"deal","in":["sell"]}},{"value":"Bán kho, nhà xưởng","code":"1-14","from":["warehouse"],"when":{"field":"deal","in":["sell"]}},{"value":"Nhà phố","code":"3-1","from":["street_house","shophouse"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà riêng","code":"3-2","from":["house"],"when":{"field":"deal","in":["rent"]}},{"value":"Biệt thự","code":"3-3","from":["villa"],"when":{"field":"deal","in":["rent"]}},{"value":"Căn hộ chung cư","code":"3-5","from":["apartment","condotel","mini_apartment"],"when":{"field":"deal","in":["rent"]}},{"value":"Văn phòng","code":"3-6","from":["office"],"when":{"field":"deal","in":["rent"]}},{"value":"Nhà Kho - Xưởng","code":"3-14","from":["warehouse"],"when":{"field":"deal","in":["rent"]}},{"value":"Phòng trọ","code":"3-15","from":["room"],"when":{"field":"deal","in":["rent"]}}]},{"key":"province","label":"Tỉnh / Thành","from":"province","type":"text","required":true},{"key":"ward","label":"Phường / Xã (địa chỉ mới)","from":"ward","type":"text","required":true},{"key":"street","label":"Đường","from":"street","type":"text","required":true,"max":100},{"key":"houseNumber","label":"Số nhà","from":"houseNumber","type":"text","max":100},{"key":"area","label":"Diện tích (m²)","from":"area","type":"number","required":true,"min":0.1},{"key":"price","label":"Giá","from":"price","type":"number","min":1000,"priceAsTotal":true,"when":{"field":"priceUnit","in":["total","per_m2","per_month"]}},{"key":"width","label":"Chiều rộng (m)","from":"width","type":"number","min":0},{"key":"length","label":"Chiều sâu (m)","from":"length","type":"number","min":0},{"key":"roadWidth","label":"Đường / hẻm trước nhà (m)","from":"roadWidth","type":"number","min":0},{"key":"floors","label":"Số tầng","from":"floors","type":"number","min":1,"max":50},{"key":"bedrooms","label":"Phòng ngủ","from":"bedrooms","type":"number","min":0,"max":99},{"key":"bathrooms","label":"Phòng tắm / WC","from":"bathrooms","type":"number","min":0,"max":99},{"key":"direction","label":"Hướng nhà","from":"direction","type":"select","options":[{"value":"Đông","from":["east"],"code":"1"},{"value":"Tây","from":["west"],"code":"2"},{"value":"Nam","from":["south"],"code":"3"},{"value":"Bắc","from":["north"],"code":"4"},{"value":"Đông Bắc","from":["north_east"],"code":"5"},{"value":"Tây Bắc","from":["north_west"],"code":"7"},{"value":"Đông Nam","from":["south_east"],"code":"6"},{"value":"Tây Nam","from":["south_west"],"code":"8"}]},{"key":"legal","label":"Pháp lý","from":"legal","type":"select","options":[{"value":"Sổ hồng","code":"1","from":["red_book"]},{"value":"Giấy tay","code":"3","from":["handwritten"]},{"value":"Đang hợp thức hóa","code":"5","from":["pending"]},{"value":"Hợp đồng","code":"7","from":["contract"]}]},{"key":"furniture","label":"Nội thất","from":"furniture","type":"select","options":[{"value":"Đầy đủ nội thất","code":"3","from":["full","premium"]},{"value":"Nội thất cơ bản","code":"2","from":["basic"]},{"value":"Không nội thất","code":"1","from":["none"]}]},{"key":"title","label":"Tiêu đề","from":"title","type":"text","required":true,"max":100},{"key":"description","label":"Mô tả chi tiết","from":"description","type":"longtext","required":true,"max":2000}]}$spec$::jsonb::text) THEN
    RAISE EXCEPTION 'V738 p2 postflight: bộ trường cafeland';
  END IF;
  IF (SELECT md5(spec::text) FROM private.auto_listing_site_specs WHERE site = 'alonhadat') IS DISTINCT FROM md5($spec${"site":"alonhadat","version":1,"paid":false,"photos":{"min":0,"max":null},"packages":[{"value":"normal","label":"Tin thường","paid":false}],"days":[],"requireOneOf":[{"label":"Phường / Xã","groups":[["oldWard"],["newWard"]]}],"fields":[{"key":"deal","label":"Loại tin","from":"deal","type":"select","required":true,"options":[{"value":"Cần bán","code":"1","from":["sell"]},{"value":"Cho thuê","code":"2","from":["rent"]}]},{"key":"propertyType","label":"Loại BĐS","from":"propertyType","type":"select","required":true,"options":[{"value":"Nhà mặt tiền","code":"1","from":["street_house","shophouse"]},{"value":"Nhà trong hẻm","code":"2","from":["house"]},{"value":"Biệt thự, nhà liền kề","code":"3","from":["villa"]},{"value":"Căn hộ chung cư","code":"4","from":["apartment","condotel"]},{"value":"Phòng trọ, nhà trọ","code":"8","from":["room"]},{"value":"Văn phòng","code":"7","from":["office"]},{"value":"Kho, xưởng","code":"5","from":["warehouse"]},{"value":"Trang trại","code":"9","from":["farm"]},{"value":"Đất thổ cư, đất ở","code":"11","from":["land"]},{"value":"Đất nền, liền kề, đất dự án","code":"12","from":["project_land"]},{"value":"Các loại khác","code":"14","from":["mini_apartment","other"]}]},{"key":"province","label":"Tỉnh / Thành","from":"province","type":"text","required":true},{"key":"district","label":"Quận / Huyện","from":"district","type":"text","required":true},{"key":"oldWard","label":"Phường / Xã","from":"oldWard","type":"text"},{"key":"newWard","label":"Phường / Xã (địa chỉ mới)","from":"ward","type":"text"},{"key":"street","label":"Đường / Phố","from":"street","type":"text","required":true},{"key":"houseNumber","label":"Số nhà","from":"houseNumber","type":"text","max":100},{"key":"project","label":"Dự án","from":"project","type":"text","required":true,"when":{"field":"propertyType","in":["apartment","condotel"]}},{"key":"projectOther","label":"Dự án","from":"project","type":"text","when":{"field":"propertyType","in":["mini_apartment","house","street_house","villa","shophouse","land","project_land","room","office","warehouse","farm","other"]}},{"key":"area","label":"Diện tích (m², số nguyên)","from":"area","type":"number","required":true,"min":1},{"key":"priceUnit","label":"Cách tính giá","from":"priceUnit","type":"select","required":true,"options":[{"value":"Tổng diện tích","code":"1","from":["total","per_month"]},{"value":"Theo m²","code":"2","from":["per_m2"]}]},{"key":"price","label":"Giá","from":"price","type":"number","required":true,"min":1000,"when":{"field":"priceUnit","in":["total","per_m2","per_month"]}},{"key":"width","label":"Chiều ngang (m)","from":"width","type":"number","min":0},{"key":"length","label":"Chiều dài (m)","from":"length","type":"number","min":0},{"key":"roadWidth","label":"Đường trước nhà (m)","from":"roadWidth","type":"number","required":true,"min":0,"when":{"field":"propertyType","in":["street_house","shophouse","house","villa","farm","land","project_land"]}},{"key":"roadWidthOther","label":"Đường trước nhà (m)","from":"roadWidth","type":"number","min":0,"when":{"field":"propertyType","in":["apartment","mini_apartment","room","office","warehouse","condotel","other"]}},{"key":"floors","label":"Số lầu","from":"floors","type":"number","required":true,"min":0,"max":199,"when":{"field":"propertyType","in":["street_house","shophouse","house","villa","apartment","condotel"]}},{"key":"floorsOther","label":"Số lầu","from":"floors","type":"number","min":0,"max":199,"when":{"field":"propertyType","in":["mini_apartment","land","project_land","room","office","warehouse","farm","other"]}},{"key":"bedrooms","label":"Số phòng ngủ","from":"bedrooms","type":"number","required":true,"min":0,"max":99,"when":{"field":"propertyType","in":["street_house","shophouse","house","villa","apartment","condotel"]}},{"key":"bedroomsOther","label":"Số phòng ngủ","from":"bedrooms","type":"number","min":0,"max":99,"when":{"field":"propertyType","in":["mini_apartment","land","project_land","room","office","warehouse","farm","other"]}},{"key":"direction","label":"Hướng","from":"direction","type":"select","options":[{"value":"Đông","code":"1","from":["east"]},{"value":"Tây","code":"2","from":["west"]},{"value":"Nam","code":"3","from":["south"]},{"value":"Bắc","code":"4","from":["north"]},{"value":"Đông Bắc","code":"6","from":["north_east"]},{"value":"Tây Bắc","code":"8","from":["north_west"]},{"value":"Đông Nam","code":"5","from":["south_east"]},{"value":"Tây Nam","code":"7","from":["south_west"]}]},{"key":"legal","label":"Pháp lý","from":"legal","type":"select","options":[{"value":"Sổ đỏ/ Sổ hồng","code":"1","from":["red_book"]},{"value":"Giấy tờ hợp lệ","code":"2","from":["shared_book","contract"]},{"value":"","from":["pending","none","handwritten"]}]},{"key":"title","label":"Tiêu đề","from":"title","type":"text","required":true,"min":30,"max":90,"noPhone":"strict"},{"key":"description","label":"Nội dung","from":"description","type":"longtext","required":true,"min":200,"max":40000,"noPhone":"strict"}]}$spec$::jsonb::text) THEN
    RAISE EXCEPTION 'V738 p2 postflight: bộ trường alonhadat';
  END IF;
END $post$;

COMMIT;
