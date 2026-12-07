#!/usr/bin/env bash
# Một vòng kiểm thử lặp đăng fanpage (docs/FANPAGE_PLAN.md bản 3, mục 0): cùng hạt giống cho cả 4 tầng.
#   bash scripts/fanpage-fuzz/round.sh <hạt giống> [<thư mục mẫu thật ngoài repo>]
# FUZZ_SCALE=N nhân số ca của mọi tầng (mặc định 1).
# Cần: CHAT_REPO=<thư mục có node_modules/pg> cho tầng bộ chạy; FANPAGE_UI_CHROMIUM=<Chrome> nếu Playwright chưa có Chromium.
set -u
SEED="${1:?hạt giống}"
REAL="${2:-}"
SCALE="${FUZZ_SCALE:-1}"
cd "$(dirname "$0")/../.."
REAL_ARGS=()
[ -n "$REAL" ] && REAL_ARGS=(--real "$REAL")
fail=0
run() {
  local name="$1"; shift
  local out
  out="$("$@" 2>&1)"; local code=$?
  echo "$out" | grep -E '^\{"seed"|^VẤN ĐỀ|seed [0-9]+: ' | head -40
  [ $code -ne 0 ] && { echo "== $name: HỎNG (mã $code)"; fail=1; } || echo "== $name: đạt"
}
run logic node scripts/fanpage-fuzz/logic-fuzz.cjs --seed "$SEED" --cases $((3000 * SCALE)) ${REAL_ARGS[@]+"${REAL_ARGS[@]}"}
run block node scripts/fanpage-fuzz/block-fuzz.cjs --seed "$SEED" --cases $((160 * SCALE)) ${REAL_ARGS[@]+"${REAL_ARGS[@]}"}
run scheduler env LC_ALL=C node scripts/fanpage-fuzz/scheduler-fuzz.cjs --seed "$SEED" --cases $((12 * SCALE)) ${REAL_ARGS[@]+"${REAL_ARGS[@]}"}
run ui node scripts/fanpage-fuzz/ui-fuzz.cjs --seed "$SEED" --cases $((10 * SCALE)) ${REAL_ARGS[@]+"${REAL_ARGS[@]}"}
[ $fail -eq 0 ] && echo "VÒNG $SEED: SẠCH" || echo "VÒNG $SEED: CÓ VẤN ĐỀ"
exit $fail
