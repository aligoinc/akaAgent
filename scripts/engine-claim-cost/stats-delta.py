#!/usr/bin/env python3
# Hiệu hai ảnh scripts/engine-claim-cost/stats-snapshot.sql (JSON của `supabase db query --linked -o json`): pg_stat_statements của các RPC
# engine, chỉ mục / bảng (lượt quét, khối đọc từ bộ nhớ / đĩa). python3 -I scripts/engine-claim-cost/stats-delta.py <thư mục> A.json B.json
import json,sys,os
sp=sys.argv[1]; A=sys.argv[2]; B=sys.argv[3]
a=json.load(open(os.path.join(sp,A)))['rows'][0]['json_build_object']
b=json.load(open(os.path.join(sp,B)))['rows'][0]['json_build_object']
from datetime import datetime
import re
def P(x):
    x=re.sub(r'\.(\d+)', lambda m: '.'+(m.group(1)+'000000')[:6], x); return datetime.fromisoformat(x)
ta=P(a['at']); tb=P(b['at']); dt=(tb-ta).total_seconds()
print('window', a['at'], '->', b['at'], round(dt,1), 's')
tot={k: float(b['pgss_tot'][k])-float(a['pgss_tot'][k]) for k in b['pgss_tot']}
print('ALL toplevel: calls %d, exec %.0f s (%.2f cores), hit %.0f, read %.0f, wal %.1f MB' % (tot['calls'], tot['ms']/1000, tot['ms']/1000/dt, tot['hit'], tot['rd'], tot['wal']/1e6))
ka={(r['role'],r['fn']):r for r in a['pgss']}
print('%-22s %-34s %7s %9s %8s %8s %8s %8s' % ('role','fn','calls','ms/call','hit/c','rd/c','wal/c','%time'))
rows=[]
for r in b['pgss']:
    k=(r['role'],r['fn']); o=ka.get(k)
    if not o: continue
    dc=r['calls']-o['calls']
    if dc<=0: continue
    dm=r['ms']-o['ms']
    rows.append((dm,k,dc,dm/dc,(r['hit']-o['hit'])/dc,(r['rd']-o['rd'])/dc,(float(r['wal'])-float(o['wal']))/dc))
for dm,k,dc,mpc,h,rd,w in sorted(rows,reverse=True):
    print('%-22s %-34s %7d %9.1f %8.0f %8.1f %8.0f %7.1f%%' % (k[0],k[1],dc,mpc,h,rd,w,100*dm/tot['ms']))
ia={(r['t'],r['i']):r for r in a['idx']}
print('\nINDEX deltas (top by blocks hit+read)')
out=[]
for r in b['idx']:
    o=ia.get((r['t'],r['i']))
    if not o: continue
    d={k:(r[k] or 0)-(o[k] or 0) for k in ('scan','tr','tf','hit','rd')}
    out.append((d['hit']+d['rd'],r['t'],r['i'],d))
for s,t,i,d in sorted(out,reverse=True)[:22]:
    print('%-26s %-58s scans %9d tupread %11d fetch %10d hit %10d read %7d' % (t,i[:58],d['scan'],d['tr'],d['tf'],d['hit'],d['rd']))
ta_={r['t']:r for r in a['tab']}
print('\nTABLE deltas (top by heap blocks)')
out=[]
for r in b['tab']:
    o=ta_.get(r['t'])
    if not o: continue
    d={k:(r[k] or 0)-(o[k] or 0) for k in ('seq','seqr','iscan','ifetch','upd','hupd','ins','hhit','hrd')}
    out.append((d['hhit']+d['hrd'],r['t'],d))
for s,t,d in sorted(out,reverse=True)[:16]:
    print('%-34s seq %6d seqread %10d iscan %9d ifetch %10d upd %7d hot %7d ins %6d hhit %10d hrd %7d' % (t[:34],d['seq'],d['seqr'],d['iscan'],d['ifetch'],d['upd'],d['hupd'],d['ins'],d['hhit'],d['hrd']))
