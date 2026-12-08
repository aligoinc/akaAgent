#!/usr/bin/env node
/*
 * Sinh SQL chạy thử V723 trên production trong MỘT giao dịch rồi ROLLBACK (không lưu gì, không nạp lại schema PostgREST vì
 * NOTIFY chỉ gửi khi COMMIT). Thân migration nguyên văn (chỉ hạ lock_timeout xuống 1 giây), rồi:
 *   - md5 thân 10 hàm production mà bản dựng thử / giả lập dùng (so với scripts/fixtures/data-group-sync-end/live-20261204.json);
 *   - số nguồn job phần 1 sẽ dừng ở lượt đầu, và đúng các chiến dịch phần 2 sẽ hoàn thành (gọi hàm kết thúc thật, có giờ chạy);
 *   - gọi RPC đặt ngày trên một chiến dịch thật đang nhận data; trigger bật lại với một nguồn thật đã dừng.
 * Chạy:
 *   node scripts/data-group-sync-end/build-prod-dryrun-sql.cjs > <scratchpad>/v723-dryrun.sql
 *   supabase db query --linked --workdir <checkout đã link> -f <scratchpad>/v723-dryrun.sql -o json
 */
'use strict'
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')
const migration = fs.readFileSync(path.join(ROOT, 'migrations/migration_v723_data_group_sync_end.sql'), 'utf8')
const live = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/data-group-sync-end/live-20261204.json'), 'utf8'))

const lines = migration.split('\n')
const begin = lines.indexOf('BEGIN;')
const commit = lines.lastIndexOf('COMMIT;')
if (begin < 0 || commit < 0) throw new Error('không thấy BEGIN; / COMMIT; của migration')
const body = lines.slice(begin + 1, commit).join('\n').replace("SET LOCAL lock_timeout = '3s';", "SET LOCAL lock_timeout = '1s';")
if (!body.includes("SET LOCAL lock_timeout = '1s';")) throw new Error('không hạ được lock_timeout')

const sigs = live.functions.map(fn => fn.sig.includes('.') ? fn.sig : `public.${fn.sig}`)

const sql = `-- Chạy thử V723 rồi huỷ (sinh bằng scripts/data-group-sync-end/build-prod-dryrun-sql.cjs).
BEGIN;
${body}

CREATE TEMP TABLE dry_p2 (campaign_id bigint, staff_id bigint, result jsonb, ms numeric) ON COMMIT DROP;
CREATE TEMP TABLE dry_misc (k text PRIMARY KEY, v jsonb) ON COMMIT DROP;

DO $dry$
DECLARE
  r record;
  t0 timestamptz;
  v_res jsonb;
  v_started timestamptz := clock_timestamp();
BEGIN
  -- Phần 2 của job: đúng câu chọn của thủ tục, gọi hàm kết thúc thật.
  FOR r IN
    SELECT campaign.id, campaign.staff_id, campaign.organization_id
    FROM public.auto_campaigns AS campaign
    JOIN public.auto_campaign_data_group_sources AS source ON source.campaign_id = campaign.id
    JOIN public.org_staff AS staff
      ON staff.id = campaign.staff_id AND staff.organization_id = campaign.organization_id AND staff.is_active = true
    WHERE campaign.data_target_source_mode = 'data_group'
      AND campaign.status = 'chờ xử lý'
      AND COALESCE(campaign.is_delete, false) = false
      AND source.status = 'stopped'
      AND NOT EXISTS (
        SELECT 1 FROM public.auto_campaign_input_data AS input
        WHERE input.campaign_id = campaign.id
          AND COALESCE(input.is_delete, false) = false
          AND input.status IN ('chờ xử lý', 'đang chạy')
      )
    ORDER BY campaign.id
    LIMIT 200
  LOOP
    t0 := clock_timestamp();
    BEGIN
      v_res := public.aka_agent_internal_finalize_data_group_campaign_v219(r.staff_id, r.organization_id, r.id, NULL);
    EXCEPTION WHEN OTHERS THEN
      v_res := jsonb_build_object('error', SQLERRM);
    END;
    INSERT INTO dry_p2 VALUES (r.id, r.staff_id, v_res, round(extract(epoch FROM clock_timestamp() - t0) * 1000, 1));
  END LOOP;
  INSERT INTO dry_misc VALUES ('phase2_total_ms', to_jsonb(round(extract(epoch FROM clock_timestamp() - v_started) * 1000, 1)));

  -- RPC đặt ngày trên chiến dịch thật đang nhận data, mỗi loại tài khoản một cái, qua bản 9 tham số như API Web / Desktop
  -- (tài khoản để trống, vai trò service_role theo claims; bản này tự chọn nơi chạy theo tài khoản).
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  FOR r IN
    SELECT DISTINCT ON (kind) kind, id, staff_id, organization_id FROM (
      SELECT CASE WHEN account.flatform_type <> 'zalo' THEN account.flatform_type
                  WHEN COALESCE(account.is_zalo_server, false) THEN 'zalo_server'
                  WHEN COALESCE(account.is_zalo_show_web, false) THEN 'zalo_web' ELSE 'zalo_qr' END AS kind,
        campaign.id, campaign.staff_id, campaign.organization_id
      FROM public.auto_campaigns AS campaign
      JOIN public.auto_accounts AS account ON account.id = campaign.account_id AND COALESCE(account.is_delete, false) = false
      JOIN public.auto_campaign_data_group_sources AS source ON source.campaign_id = campaign.id AND source.status = 'active'
      JOIN public.org_staff AS staff
        ON staff.id = campaign.staff_id AND staff.organization_id = campaign.organization_id AND staff.is_active = true
      WHERE COALESCE(campaign.is_delete, false) = false AND campaign.status IN ('chờ xử lý', 'tạm dừng')
        AND (campaign.schedule_end_date IS NULL OR campaign.schedule_end_date > now())
    ) AS c
    ORDER BY kind, id DESC
  LOOP
    t0 := clock_timestamp();
    BEGIN
      v_res := public.aka_agent_set_campaign_data_group_sync(r.staff_id, r.organization_id, r.id, true,
        private.aka_agent_vn_today() + 30, false, 'v723-dryrun-' || r.id, NULL, NULL);
    EXCEPTION WHEN OTHERS THEN
      v_res := jsonb_build_object('error', SQLERRM);
    END;
    INSERT INTO dry_misc VALUES ('rpc_set_date:' || r.kind, jsonb_build_object('campaign', r.id, 'ms',
      round(extract(epoch FROM clock_timestamp() - t0) * 1000, 1), 'status', v_res -> 'status',
      'sync_end_date', v_res -> 'sync_end_date', 'expected', private.aka_agent_vn_today() + 30, 'error', v_res -> 'error'));
    -- Gọi sai: ngày quá 365 ngày phải bị từ chối.
    BEGIN
      PERFORM public.aka_agent_set_campaign_data_group_sync(r.staff_id, r.organization_id, r.id, true,
        private.aka_agent_vn_today() + 366, false, 'v723-dryrun-far-' || r.id, NULL, NULL);
      INSERT INTO dry_misc VALUES ('rpc_too_far:' || r.kind, '"không bị từ chối"');
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO dry_misc VALUES ('rpc_too_far:' || r.kind, to_jsonb(SQLERRM));
    END;
  END LOOP;

  -- Trigger bật lại kiểu app cũ, trên một nguồn thật đã dừng (đặt ngày đã qua rồi đổi trạng thái).
  SELECT source.id INTO r FROM public.auto_campaign_data_group_sources AS source
  WHERE source.status = 'stopped' ORDER BY source.id DESC LIMIT 1;
  IF r.id IS NOT NULL THEN
    UPDATE public.auto_campaign_data_group_sources SET sync_end_date = private.aka_agent_vn_today() - 1 WHERE id = r.id;
    UPDATE public.auto_campaign_data_group_sources SET status = 'baselining' WHERE id = r.id;
    INSERT INTO dry_misc SELECT 'trigger_reopen', jsonb_build_object('source', r.id, 'sync_end_date', source.sync_end_date,
      'sync_once', source.sync_once, 'expected', private.aka_agent_vn_today() + 30)
    FROM public.auto_campaign_data_group_sources AS source WHERE source.id = r.id;
  END IF;
END
$dry$;

SELECT json_build_object(
  'vn_today', private.aka_agent_vn_today(),
  'cron_job', (SELECT json_build_object('schedule', schedule, 'command', command) FROM cron.job WHERE jobname = 'aka-agent-data-group-sync-end'),
  'new_columns', (SELECT json_agg(column_name ORDER BY column_name) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'auto_campaign_data_group_sources' AND column_name IN ('sync_end_date', 'sync_once')),
  'sources_by_status', (SELECT json_object_agg(status, n) FROM (SELECT status, count(*) AS n FROM public.auto_campaign_data_group_sources GROUP BY status) s),
  'phase1_candidates_first_run', (SELECT count(*) FROM public.auto_campaign_data_group_sources AS source
    WHERE source.status = 'active' AND (source.sync_once OR source.sync_end_date < private.aka_agent_vn_today())),
  'phase2_total_ms', (SELECT v FROM dry_misc WHERE k = 'phase2_total_ms'),
  'phase2', (SELECT json_agg(json_build_object('campaign', campaign_id, 'staff', staff_id, 'completed', result -> 'completed',
    'reason', result -> 'reason', 'error', result -> 'error', 'ms', ms) ORDER BY campaign_id) FROM dry_p2),
  'rpc', (SELECT json_object_agg(k, v) FROM dry_misc WHERE k LIKE 'rpc_%'),
  'trigger_reopen', (SELECT v FROM dry_misc WHERE k = 'trigger_reopen'),
  'function_md5', (SELECT json_object_agg(p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid)))
    FROM pg_proc p WHERE p.oid::regprocedure::text IN (${sigs.map(sig => `'${sig.replace(/^public\./, '')}'`).join(', ')})
      OR p.oid::regprocedure::text IN (${sigs.map(sig => `'${sig}'`).join(', ')}))
) AS r;
ROLLBACK;
`
process.stdout.write(sql)
