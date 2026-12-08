-- Dòng tiến trình chiến dịch: khoá advisory theo chiến dịch rồi INSERT, như append_auto_campaign_log.
\set camp random(1, 20000)
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('auto_campaign_logs:' || :camp, 0));
INSERT INTO public.auto_campaign_logs (campaign_id, log) VALUES (:camp, to_char(now(), 'HH24:MI:SS DD/MM/YYYY') || ' - TK - CD - Xử lý - ' || md5(random()::text) || md5(random()::text) || md5(random()::text));
END;
