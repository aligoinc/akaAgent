#!/usr/bin/env python3
# Tổng hợp kết quả các lô bản dò (JSON của `supabase db query --linked -o json`): thời gian / số khối / khối đọc đĩa theo bước.
#   python3 -I scripts/engine-claim-cost/claim-probe/summarize.py <thư mục> probe-0.json probe-1.json ...
import json,sys,os,collections
sp=sys.argv[1]; files=sys.argv[2:]
laps=collections.defaultdict(lambda: {'n':0,'ms':0.0,'f':None,'h':None}); res=[]; groups=None
for fn in files:
    d=json.load(open(os.path.join(sp,fn)))['rows'][0]['json_build_object']
    groups=d['groups']
    for l in d['laps'] or []:
        x=laps[l['name']]; x['n']+=l['n']; x['ms']+=float(l['ms'])
        x['f']=[a+b for a,b in zip(x['f'] or [0]*len(l['f']), l['f'])]; x['h']=[a+b for a,b in zip(x['h'] or [0]*len(l['h']), l['h'])]
    res+= d['results'] or []
warm=[r for r in res if not r['w']]
tot=sum(float(r['ms']) for r in warm)
print('probes', len(res), 'measured (excluding 8 warm-up/batch)', len(warm), 'total ms %.0f, mean %.1f ms' % (tot, tot/max(len(warm),1)))
st=collections.Counter(r['s'] for r in warm); print('status', dict(st))
for rt in ('desktop','server','fly'):
    w=[float(r['ms']) for r in warm if r['rt']==rt]
    if w: w.sort(); print(rt, len(w), 'mean %.1f p50 %.1f p90 %.1f max %.1f' % (sum(w)/len(w), w[len(w)//2], w[int(len(w)*.9)], w[-1]))
T=sum(x['ms'] for x in laps.values())
print('\n%-22s %6s %9s %6s %8s %8s   reads by group (fetched-hit)' % ('section','n','ms','%','hit','read'))
for name,x in sorted(laps.items(), key=lambda kv:-kv[1]['ms']):
    f=x['f'] or []; h=x['h'] or []
    rd=[a-b for a,b in zip(f,h)]
    det=' '.join('%s:%d' % (groups[i][:8], rd[i]) for i in range(len(rd)) if rd[i])
    print('%-22s %6d %9.1f %5.1f%% %8d %8d   %s' % (name, x['n'], x['ms'], 100*x['ms']/T, sum(h), sum(rd), det))
