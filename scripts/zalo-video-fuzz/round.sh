#!/usr/bin/env bash
# Một vòng thử lặp đợt 1 gửi video Zalo (docs/ZALO_VIDEO_SEND_PLAN.md mục 9): form V8 trên mẫu thật + mẫu cố ý sai, công tắc V10,
# câu giao một phần V720, luật chú thích V6A trên tên tệp thật (v6a-real), giả lập gửi tệp qua code thật với lỗi tiêm ngẫu nhiên. Mã thoát khác 0 khi có bộ nào báo lỗi.
# Dùng: CHAT_REPO=<akaAgentChatApi> WEBAPP_REPO=<akaAgentWebApp> LC_ALL=C bash scripts/zalo-video-fuzz/round.sh <seed> <mẫu thật.json> <thư mục kết quả> [số lượt giả lập]
set -u
SEED=${1:?seed}; POOL=${2:?pool}; OUT=${3:?out}; SIMS=${4:-12}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$OUT"
cd "$ROOT"
status=0
run() { local name=$1; shift; "$@" > "$OUT/$name.log" 2>&1; local rc=$?; echo "$name rc=$rc"; [ $rc -eq 0 ] || status=1; }
run form node scripts/zalo-video-fuzz/form-fuzz.cjs --seed "$SEED" --cases 4000 --pool "$POOL" --dump "$OUT/form-fails.json"
run switches node scripts/zalo-video-fuzz/switches-fuzz.cjs --seed "$SEED" --cases 1500 --dump "$OUT/switches-fails.json"
run v720 node scripts/zalo-video-fuzz/v720-fuzz.cjs --seed "$SEED" --cases 3000 --dump "$OUT/v720-fails.json"
run v6a node scripts/zalo-video-fuzz/v6a-real.cjs --pool "$POOL" --seed "$SEED" --dump "$OUT/v6a-fails.json"
for i in $(seq 1 "$SIMS"); do
  s=$((SEED * 1000 + i))
  run "sim-$i" node scripts/zalo-video-fuzz/send-sim.cjs --seed "$s" --targets 25 --port $((56200 + (s % 700))) --out "$OUT/sim-$i.json"
done
python3 - "$OUT" "$SIMS" <<'EOF'
import json, sys, os
out, sims = sys.argv[1], int(sys.argv[2])
rows = []
for i in range(1, sims + 1):
    p = os.path.join(out, f'sim-{i}.json')
    if not os.path.exists(p): rows.append((i, 'KHÔNG CÓ KẾT QUẢ', '', '', '')); continue
    d = json.load(open(p))
    rows.append((i, d['config'], d['faults'], d['switches'] or '-', len(d['violations'])))
for r in rows: print('sim', *r)
EOF
echo "VÒNG seed=$SEED: $([ $status -eq 0 ] && echo SẠCH || echo CÓ LỖI)"
exit $status
