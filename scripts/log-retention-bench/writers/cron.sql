-- pg_cron: ghi dòng 'running' rồi cập nhật khi job xong.
\set j random(1, 45)
INSERT INTO cron.job_run_details (jobid, job_pid, database, username, command, status, start_time) VALUES (:j, 1234, 'postgres', 'postgres', 'SELECT public.job_' || :j || '()', 'running', now()) RETURNING runid AS rid \gset
UPDATE cron.job_run_details SET status = 'succeeded', return_message = '1 row', end_time = now() WHERE runid = :rid;
