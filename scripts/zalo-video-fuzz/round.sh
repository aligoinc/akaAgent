#!/usr/bin/env bash
# Một vòng thử lặp đợt 1 gửi video Zalo (docs/ZALO_VIDEO_SEND_PLAN.md mục 9): form V8 trên mẫu thật + mẫu cố ý sai, công tắc V10,
# câu giao một phần V732, luật chú thích V6A trên tên tệp thật (v6a-real), giả lập gửi tệp qua code thật với lỗi tiêm ngẫu nhiên. Mã thoát khác 0 khi có bộ nào báo lỗi.
# Đường Fly (fly-sim: worker + Chat Core + runtime ChatApi thật, tệp lấy từ chiến dịch Zalo Server trong mẫu thật).
# Dùng: CHAT_REPO=<akaAgentChatApi> WEBAPP_REPO=<akaAgentWebApp> LC_ALL=C bash scripts/zalo-video-fuzz/round.sh <seed> <mẫu thật.json> <thư mục kết quả> [số lượt giả lập Desktop] [số lượt giả lập Fly]
set -u
SEED=${1:?seed}; POOL=${2:?pool}; OUT=${3:?out}; SIMS=${4:-12}; FLYS=${5:-8}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$OUT"
cd "$ROOT"
status=0
run() { local name=$1; shift; "$@" > "$OUT/$name.log" 2>&1; local rc=$?; echo "$name rc=$rc"; [ $rc -eq 0 ] || status=1; }
run form node scripts/zalo-video-fuzz/form-fuzz.cjs --seed "$SEED" --cases 4000 --pool "$POOL" --dump "$OUT/form-fails.json"
run switches node scripts/zalo-video-fuzz/switches-fuzz.cjs --seed "$SEED" --cases 1500 --dump "$OUT/switches-fails.json"
run v732 node scripts/zalo-video-fuzz/v732-fuzz.cjs --seed "$SEED" --cases 3000 --dump "$OUT/v732-fails.json"
run v6a node scripts/zalo-video-fuzz/v6a-real.cjs --pool "$POOL" --seed "$SEED" --dump "$OUT/v6a-fails.json"
for i in $(seq 1 "$SIMS"); do
  s=$((SEED * 1000 + i))
  run "sim-$i" node scripts/zalo-video-fuzz/send-sim.cjs --seed "$s" --targets 25 --port $((56200 + (s % 700))) --out "$OUT/sim-$i.json"
done
for i in $(seq 1 "$FLYS"); do
  s=$((SEED * 1000 + 500 + i))
  run "fly-$i" node scripts/zalo-video-fuzz/fly-sim.cjs --seed "$s" --targets 25 --pool "$POOL" --port $((57000 + (s % 800))) --out "$OUT/fly-$i.json"
done
python3 - "$OUT" "$SIMS" "$FLYS" <<'EOF'
import json, sys, os
out, sims, flys = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
for kind, n in (('sim', sims), ('fly', flys)):
    for i in range(1, n + 1):
        p = os.path.join(out, f'{kind}-{i}.json')
        if not os.path.exists(p): print(kind, i, 'KHÔNG CÓ KẾT QUẢ'); continue
        d = json.load(open(p))
        print(kind, i, d['config'], d['faults'], d['switches'] or '-', len(d['violations']))
EOF
echo "VÒNG seed=$SEED: $([ $status -eq 0 ] && echo SẠCH || echo CÓ LỖI)"
exit $status
