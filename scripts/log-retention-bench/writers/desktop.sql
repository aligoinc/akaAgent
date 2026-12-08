-- Desktop / App Server: một lượt workflow + 5 bước, mỗi bước INSERT 'running' rồi UPDATE khi xong (workflowEngine.ts:205/307/355/462).
\set camp random(1, 20000)
\set acc random(1, 5000)
INSERT INTO public.auto_runs (workflow_id, campaign_id, account_id, status, variables, started_at, created_at) VALUES (316, :camp, :acc, 'running', jsonb_build_object('vars', repeat(md5(random()::text), 50)), now(), now()) RETURNING id AS run_id \gset
INSERT INTO public.auto_run_steps (run_id, node_id, block_name, status, input, started_at) VALUES (:run_id, 'n1', 'Mở trang', 'running', jsonb_build_object('x', repeat(md5(random()::text), 6)), now()) RETURNING id AS s1 \gset
UPDATE public.auto_run_steps SET status = 'success', output = jsonb_build_object('o', repeat(md5(random()::text), 8)), completed_at = now(), duration_ms = 900 WHERE id = :s1;
INSERT INTO public.auto_run_steps (run_id, node_id, block_name, status, input, started_at) VALUES (:run_id, 'n2', 'Tìm data group', 'running', jsonb_build_object('x', repeat(md5(random()::text), 6)), now()) RETURNING id AS s2 \gset
UPDATE public.auto_run_steps SET status = 'success', output = jsonb_build_object('o', repeat(md5(random()::text), 8)), completed_at = now(), duration_ms = 900 WHERE id = :s2;
INSERT INTO public.auto_run_steps (run_id, node_id, block_name, status, input, started_at) VALUES (:run_id, 'n3', 'Đăng bài nhóm', 'running', jsonb_build_object('x', repeat(md5(random()::text), 6)), now()) RETURNING id AS s3 \gset
UPDATE public.auto_run_steps SET status = 'success', output = jsonb_build_object('o', repeat(md5(random()::text), 8)), completed_at = now(), duration_ms = 900 WHERE id = :s3;
INSERT INTO public.auto_run_steps (run_id, node_id, block_name, status, input, started_at) VALUES (:run_id, 'n4', 'Kiểm tra đăng nhập', 'running', jsonb_build_object('x', repeat(md5(random()::text), 6)), now()) RETURNING id AS s4 \gset
UPDATE public.auto_run_steps SET status = 'success', output = jsonb_build_object('o', repeat(md5(random()::text), 8)), completed_at = now(), duration_ms = 900 WHERE id = :s4;
INSERT INTO public.auto_run_steps (run_id, node_id, block_name, status, input, started_at) VALUES (:run_id, 'n5', 'Comment bài viết', 'running', jsonb_build_object('x', repeat(md5(random()::text), 6)), now()) RETURNING id AS s5 \gset
UPDATE public.auto_run_steps SET status = 'success', output = jsonb_build_object('o', repeat(md5(random()::text), 8)), completed_at = now(), duration_ms = 900 WHERE id = :s5;
UPDATE public.auto_runs SET status = 'completed', output = jsonb_build_object('out', repeat(md5(random()::text), 25)), completed_at = now() WHERE id = :run_id;
