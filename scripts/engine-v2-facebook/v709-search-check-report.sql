-- Đọc số kết quả tìm kiếm V709 của các lượt FB23 (khách inbox Page không tìm thấy). Chỉ đọc, không có tên khách trong kết quả.
-- Đổi khoảng giờ ở hai dòng created_at rồi chạy:
--   supabase db query --linked --workdir <checkout chính> -f <đường dẫn tuyệt đối của tệp này> -o json
-- Nhóm kết quả:
--   khong_ket_qua    : 0 kết quả ngay lúc đọc và 2 giây sau (Facebook không trả ai cho tên này)
--   hien_cham       : lúc đọc 0 / không trùng, 2 giây sau có kết quả trùng đúng tên (khoảng chờ cố định chưa đủ)
--   lech_ten        : có kết quả trùng khi bỏ dấu / emoji / khoảng trắng nhưng không trùng nguyên văn (cách so tên)
--   chua_ten        : có kết quả chứa tên / nằm trong tên (tên trên Facebook đã đổi thêm bớt chữ)
--   co_ket_qua_khac : có kết quả nhưng không giống tên
--   chua_co_so      : lượt chưa có searchCheck (trước V709 hoặc app đọc block cũ)
begin read only;
set local statement_timeout = '80s';
with o as materialized (
  select o.target_run_id, o.detail_id, o.campaign_id, o.signal, o.created_at
  from public.auto_engine_outcomes o
  where o.created_at >= now() - interval '24 hours' and o.created_at < now()
    and o.action_code = 'fb_message_page_inbox_customer' and o.error_code = 'err_fb_page_inbox_customer_not_found'
), s as materialized (
  select o.*, tr.organization_id org, st.output is not null co_buoc, st.output->'searchCheck' sc, (st.output->>'evidenceSample')::boolean sample
  from o
  join public.auto_engine_target_runs tr on tr.id = o.target_run_id
  left join public.auto_campaign_details d on d.id = o.detail_id
  left join lateral (
    select st.output from public.auto_run_steps st
    where st.run_id = nullif(coalesce(o.signal->>'runId', d.data->>'runId'), '')::bigint and st.node_id = 'send_message'
    order by st.id desc limit 1
  ) st on true
), k as (
  select s.*, case
    when sc is null then 'chua_co_so'
    when coalesce((sc->'now'->>'count')::int, 0) = 0 and coalesce((sc->'late'->>'count')::int, 0) = 0 then 'khong_ket_qua'
    when coalesce((sc->'late'->>'exact')::int, 0) > 0 then 'hien_cham'
    when greatest(coalesce((sc->'now'->>'looseMatch')::int, 0), coalesce((sc->'late'->>'looseMatch')::int, 0)) > 0 then 'lech_ten'
    when greatest(coalesce((sc->'now'->>'contains')::int, 0), coalesce((sc->'late'->>'contains')::int, 0)) > 0 then 'chua_ten'
    else 'co_ket_qua_khac' end nhom
  from s
)
select json_build_object(
  'tong', (select count(*) from k),
  'tim_thay_buoc', (select count(*) filter (where co_buoc) from k),
  'theo_nhom', (select json_agg(x order by x.n desc) from (select nhom, (sc->>'genericName')::boolean nhan_chung, count(*) n,
      count(*) filter (where coalesce((sc->'now'->>'progressbars')::int, 0) > 0) dang_tai, count(*) filter (where sample) mau
    from k group by 1, 2) x),
  'theo_to_chuc', (select json_agg(x order by x.n desc) from (select org, nhom, count(*) n from k group by 1, 2) x),
  'luot_mau_co_anh', (select json_agg(x) from (select target_run_id, campaign_id, org, signal->>'screenshotId' anh, created_at
    from k where sample and signal->>'screenshotId' is not null order by created_at desc limit 20) x)
);
rollback;
