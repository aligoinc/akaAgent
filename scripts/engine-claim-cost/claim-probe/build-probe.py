#!/usr/bin/env python3
# Sinh bản "dò" CHỈ ĐỌC của claim engine v2 từ đúng thân production (V717, docs/ENGINE_CLAIM_COST_V717.md mục "Cách đo").
#   python3 -I scripts/engine-claim-cost/claim-probe/build-probe.py <fixture.json> <thư mục ra> [số lô]
# fixture.json: scripts/fixtures/engine-claim-cost/live-20261204.json hoặc ảnh chụp mới cùng dạng (functions.<chữ ký>.def). Bản dò = thân
# claim với: bỏ FOR UPDATE / khoá tư vấn, bỏ mọi lệnh ghi (giữ chỗ, tạm dừng data, ghi chú, nhận data), chống gửi lặp gọi bản sao chỉ đọc
# pg_temp.cd_ro (bỏ FOR UPDATE và CTE ghi "paused"), và chèn pg_temp.lap('<bước>') sau từng bước để ghi thời gian + số khối theo bảng.
# Mọi chỗ sửa kiểm nguyên văn dòng gốc (chk): thân claim khác bản đã viết thì dừng, không sinh bản dò sai.
# Kết quả: <thư mục ra>/probe-run-<k>.sql (mỗi lô một giao dịch: tạo hàm tạm, chuyển sang read only, chạy, ROLLBACK).
import os,sys,re,json,hashlib
fix=json.load(open(sys.argv[1])); out_dir=sys.argv[2]; nb=int(sys.argv[3]) if len(sys.argv)>3 else 4
here=os.path.dirname(os.path.abspath(__file__))
claim_def=fix['functions']['public.aka_agent_engine_claim_target_v1(jsonb)']['def']
cd_def=fix['functions']['public.aka_agent_apply_campaign_delivery_cooldown(bigint,bigint,bigint,bigint[])']['def']
if hashlib.md5(claim_def.encode()).hexdigest()!='8d45e070990c03a5a98884f5660a19e6':
    raise SystemExit('thân claim không phải bản 8d45e070… (V670): sửa lại danh sách dòng trong build-probe.py trước khi dùng')
L=claim_def.split('\n')
# 1-based line helpers
def chk(n, sub):
    if sub not in L[n-1]:
        raise SystemExit(f'line {n} mismatch: expected {sub!r} in {L[n-1]!r}')
out={}
ins_after={}  # line -> list of lines to insert after
repl={}       # line -> replacement text (None = delete)
def after(n, s): ins_after.setdefault(n, []).append(s)
def lap(n, name): after(n, f"  PERFORM pg_temp.lap('{name}');")
chk(1,'CREATE OR REPLACE FUNCTION public.aka_agent_engine_claim_target_v1(p_ctx jsonb)')
repl[1]='CREATE OR REPLACE FUNCTION pg_temp.claim_probe(p_ctx jsonb)'
chk(103,'END IF;'); lap(103,'s00_args')
chk(109,'pg_advisory_xact_lock'); repl[109]='    NULL; -- probe: no advisory lock'
chk(118,'pg_advisory_xact_lock'); repl[118]='      NULL;'
chk(127,'pg_advisory_xact_lock'); repl[127]='      NULL;'
chk(129,'END IF;'); lap(129,'s01_staff')
chk(130,'FOR UPDATE;'); repl[130]=L[129].replace(' FOR UPDATE;',';')
chk(152,'END IF;'); lap(152,'s02_campaign')
chk(154,'FOR UPDATE;'); repl[154]=L[153].replace(' FOR UPDATE;',';')
chk(174,'END IF;'); lap(174,'s03_account')
chk(202,'END IF;'); lap(202,'s04_legacy_busy')
chk(280,'END IF;'); lap(280,'s05_access_limits')
chk(290,'END IF;'); lap(290,'s06_data_group')
chk(307,'FOR UPDATE;'); repl[307]=L[306].replace(' FOR UPDATE;',';')
chk(341,'END IF;'); lap(341,'s07_lane_lease')
chk(343,'INSERT INTO public.auto_engine_leases')
for n in range(343,354): repl[n]=None
chk(353,'heartbeat_at = EXCLUDED.heartbeat_at')
chk(357,'aka_agent_send_exclusion_claim_check')
repl[356]='  BEGIN IF c.status IN (\'chờ xử lý\', \'đang chạy\')'
repl[358]='    c.status := \'tạm dừng\';'
chk(359,'END IF;'); repl[359]="  END IF; EXCEPTION WHEN read_only_sql_transaction THEN c.status := 'tạm dừng'; END;"
chk(360,"campaign_paused"); lap(359,'s08_excl_claim')
chk(382,'EXECUTE'); repl[382]='      NULL; -- probe: no finalize'
repl[383]='      NULL;'
chk(418,'END IF;'); lap(418,'s09_status_checks')
chk(445,"shuffleGroupList"); lap(445,'s10_setup')
chk(458,'FOR UPDATE SKIP LOCKED;'); repl[458]=L[457].replace(' FOR UPDATE SKIP LOCKED;',';')
chk(466,'FOR UPDATE SKIP LOCKED;'); repl[466]=L[465].replace(' FOR UPDATE SKIP LOCKED;',';')
chk(467,'END IF;'); lap(467,'s11_head')
chk(480,'UPDATE public.auto_campaign_input_data'); repl[480]='        NULL; -- probe: no pause write'
chk(487,'CONTINUE;'); repl[487]="        PERFORM pg_temp.lap('s12_excl'); CONTINUE;"
chk(490,'END IF;'); lap(490,'s12_excl')
chk(493,"EXECUTE 'SELECT x.decision, x.note FROM public.aka_agent_apply_campaign_delivery_cooldown"); repl[493]=L[492].replace('public.aka_agent_apply_campaign_delivery_cooldown','pg_temp.cd_ro')
chk(497,'END;'); lap(497,'s13_cooldown')
chk(502,'UPDATE public.auto_campaigns'); repl[502]='      NULL;'; repl[503]=None
chk(517,'END LOOP;'); lap(517,'s14_loop_rest')
chk(568,'END IF;'); lap(536,'s15_target_key'); lap(568,'s16_target_check')
chk(578,'END IF;'); lap(578,'s17_act_lock')
chk(583,'aka_agent_engine_action_limit'); lap(583,'s18_act_limit')
chk(595,'END IF;'); lap(595,'s19_act_daily')
chk(613,'END IF;'); lap(613,'s20_act_window')
chk(658,'END LOOP;'); repl[658]="    PERFORM pg_temp.lap('s21_act_rest');\n  END LOOP;"
chk(666,'END IF;'); lap(666,'s22_require_any')
chk(673,'UPDATE public.auto_campaigns'); repl[673]='    NULL;'; repl[674]=None
chk(685,'END IF;'); lap(685,'s23_shuffle')
chk(689,'BEGIN'); chk(711,'END;')
for n in range(689,712): repl[n]=None
after(688, '  v_run_id := -1;')
res=[]
for i,line in enumerate(L, start=1):
    if i in repl:
        if repl[i] is not None: res.append(repl[i])
    else:
        res.append(line)
    for s in ins_after.get(i, []): res.append(s)
probe='\n'.join(res)
assert not [l for l in probe.split('\n') if 'FOR UPDATE' in l and not l.strip().startswith('--')], [l for l in probe.split('\n') if 'FOR UPDATE' in l]
assert 'INSERT INTO' not in probe and 'DELETE FROM' not in probe
assert not re.search(r'UPDATE public\.', probe), [l for l in probe.split('\n') if re.search(r'UPDATE public\.', l)]
probe_sql=probe+';\n'
# cooldown read-only copy
c=cd_def
c=c.replace('CREATE OR REPLACE FUNCTION public.aka_agent_apply_campaign_delivery_cooldown(','CREATE OR REPLACE FUNCTION pg_temp.cd_ro(',1)
assert c.count('  ORDER BY i.id\n  FOR UPDATE;')==1
c=c.replace('  ORDER BY i.id\n  FOR UPDATE;','  ORDER BY i.id;')
i0=c.index('  ),\n  paused AS (')
i1=c.index('    RETURNING i.id\n  )\n')+len('    RETURNING i.id\n  )\n')
c=c[:i0]+'  )\n'+c[i1:]
assert c.count('  LEFT JOIN paused AS p ON p.id = d.input_data_id\n')==1
c=c.replace('  LEFT JOIN paused AS p ON p.id = d.input_data_id\n','')
assert 'UPDATE' not in c.split('$function$')[1], 'update left'
cd_sql=c+';\n'
head=open(os.path.join(here,'probe-head.sql')).read(); tail=open(os.path.join(here,'probe-tail.sql')).read()
os.makedirs(out_dir, exist_ok=True)
for k in range(nb):
    t=tail.replace(':MOD', str(nb)).replace(':K', str(k))
    open(os.path.join(out_dir, f'probe-run-{k}.sql'),'w').write(head+cd_sql+probe_sql+t)
print('ok:', nb, 'lô ở', out_dir)
