#!/usr/bin/env python3
"""Tổng hợp kết quả bench: python3 summarize.py <thư mục results>. In Markdown ra stdout."""
import csv, glob, os, statistics, sys

RES = sys.argv[1]


def phases(name):
    out = {}
    path = os.path.join(RES, name)
    if os.path.exists(path):
        for line in open(path):
            if '=' in line:
                k, v = line.strip().split('=', 1)
                out[k] = float(v)
    return out


def pct(values, p):
    if not values:
        return None
    values = sorted(values)
    k = max(0, min(len(values) - 1, int(round(p / 100.0 * (len(values) - 1)))))
    return values[k]


def fmt(v, nd=1):
    return '—' if v is None else f'{v:.{nd}f}'


# 1. Lô xoá: thời gian, tốc độ, WAL theo bước, tách lượt sạch (không tải ghi) và lượt có tải ghi.
rows = list(csv.DictReader(open(os.path.join(RES, 'batches.csv'))))
clean_last = int(open(os.path.join(RES, 'clean_last_call.txt')).read().strip() or 0)
ret = phases('phases_ret.txt')
print('## Lô xoá theo bước\n')
print('| Bước | Pha | Số lô có xoá | Dòng xoá | ms/lô p50 | p95 | max | Dòng/giây (lúc xoá) | WAL byte/dòng |')
print('|---|---|---:|---:|---:|---:|---:|---:|---:|')
for step in ['events', 'steps', 'steps_lag', 'runs', 'runs_lag', 'ai_log', 'logs', 'zalo', 'cron']:
    for label, cond in [('không tải ghi', lambda r: int(r['call_id']) <= clean_last),
                        ('có tải ghi', lambda r: int(r['call_id']) > clean_last)]:
        b = [r for r in rows if r['step'] == step and r['deleted'] not in ('', None) and int(r['deleted']) > 0 and cond(r)]
        if not b:
            continue
        ms = [float(r['ms']) for r in b]
        n = sum(int(r['deleted']) for r in b)
        wal = sum(int(r['wal_bytes']) for r in b)
        print(f"| {step} | {label} | {len(b)} | {n:,} | {fmt(pct(ms, 50))} | {fmt(pct(ms, 95))} | {fmt(max(ms))} | "
              f"{n / (sum(ms) / 1000):,.0f} | {wal / n:,.0f} |")
tot_n = sum(int(r['deleted']) for r in rows if r['step'] != '_summary' and r['deleted'] not in ('', None))
tot_w = sum(int(r['wal_bytes']) for r in rows if r['step'] != '_summary' and r['wal_bytes'] not in ('', None))
print(f'\nTổng: {tot_n:,} dòng, WAL {tot_w / 1024**3:.2f} GiB (gồm WAL của tải ghi chạy song song trong pha có tải).\n')

# Thời gian mỗi lượt CALL (từ dòng tóm tắt).
calls = {}
for r in rows:
    calls.setdefault(int(r['call_id']), []).append(r)
durs = []
for cid, rs in sorted(calls.items()):
    ts = [r['at'] for r in rs]
    if len(ts) > 1:
        from datetime import datetime
        def p(x):
            x = x.replace(' ', 'T')
            if x.endswith('+07') or x.endswith('+00'):
                x = x + ':00'
            return datetime.fromisoformat(x)
        try:
            durs.append((cid, (p(max(ts)) - p(min(ts))).total_seconds(), sum(int(r['deleted'] or 0) for r in rs if r['step'] != '_summary')))
        except Exception:
            pass
if durs:
    print('Thời gian từng lượt CALL (giây, dòng): ' + ', '.join(f'#{c}: {d:.1f} s / {n:,}' for c, d, n in durs) + '\n')

# 2. Độ trễ tải ghi (pgbench -l): mốc so với lúc CIC / lúc xoá.
def latencies(prefix, name):
    out = []
    for f in glob.glob(os.path.join(RES, f'pgb_{prefix}_{name}.*')):
        if f.endswith('.out'):
            continue
        for line in open(f):
            parts = line.split()
            if len(parts) >= 6:
                out.append((float(parts[4]) + float(parts[5]) / 1e6, float(parts[2]) / 1000.0))
    return out


def window_stats(samples, lo, hi):
    v = [ms for t, ms in samples if lo <= t < hi]
    return len(v), pct(v, 50), pct(v, 95), pct(v, 99), (max(v) if v else None)


for prefix, ph, a, b, c in [('cic', phases('phases_cic.txt'), 'writers_start', 'cic_start', 'cic_end'),
                            ('ret', ret, 'writers_start', 'calls_start', 'calls_end')]:
    if not ph:
        continue
    title = 'CREATE INDEX CONCURRENTLY' if prefix == 'cic' else 'xoá theo lô'
    print(f'## Độ trễ tải ghi (ms): trước và trong lúc {title} '
          f'(mốc {ph[b] - ph[a]:.0f} s, trong lúc {ph[c] - ph[b]:.0f} s)\n')
    print('| Luồng | Mốc: số / p50 / p95 / p99 / max | Trong lúc: số / p50 / p95 / p99 / max |')
    print('|---|---|---|')
    for name in ['desktop', 'logs', 'events', 'ai', 'zalo', 'cron', 'reads']:
        s = latencies(prefix, name)
        if not s:
            continue
        b0 = window_stats(s, ph[a], ph[b])
        b1 = window_stats(s, ph[b], ph[c])
        f = lambda w: f'{w[0]} / {fmt(w[1])} / {fmt(w[2])} / {fmt(w[3])} / {fmt(w[4])}'
        print(f'| {name} | {f(b0)} | {f(b1)} |')
    if 'index_bytes' in ph:
        print(f"\nChỉ mục run_step_id: {ph['index_bytes'] / 1024**2:.0f} MiB, tạo trong {ph['cic_end'] - ph['cic_start']:.1f} s.")
    lf = os.path.join(RES, f'locks_{prefix}.csv')
    if os.path.exists(lf):
        ls = list(csv.DictReader(open(lf)))
        waits = [x for x in ls if int(x['lock_waiting'] or 0) > 0]
        print(f'\nMẫu chờ khoá (mỗi 200 ms): {len(waits)}/{len(ls)} mẫu có phiên chờ khoá, nhiều nhất '
              f"{max([int(x['lock_waiting']) for x in ls] or [0])} phiên cùng lúc.")
        qs = sorted({x['lock_queries'] for x in waits if x['lock_queries']})
        for q in qs[:8]:
            print(f'- `{q}`')
    print()
