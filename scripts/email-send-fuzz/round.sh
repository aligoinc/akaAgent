#!/usr/bin/env bash
# Một vòng kiểm thử gửi email + theo dõi mở / bấm:
#   bash scripts/email-send-fuzz/round.sh <hạt giống> [<mẫu dòng thật ngoài repo>]
# Mẫu dòng thật: mảng [lệch giờ máy, lần mở đầu, lần mở cuối, số lần mở, số lần bấm, loại User-Agent, có chính sách]
# lấy chỉ đọc từ production (xem docs/EMAIL_SEND_RELIABILITY_V691.md mục Kiểm thử lặp).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SEED="${1:?hạt giống}"
POOL="${2:-}"
cd "$ROOT"
FAIL=0
run() { local label="$1"; shift; local out; out="$("$@" 2>&1)"; local code=$?
  if [ $code -eq 0 ]; then echo "PASS $label: $(echo "$out" | tail -1)"; else FAIL=1; echo "FAIL $label"; echo "$out" | tail -25; fi; }
run "phân loại lỗi" node scripts/email-send-fuzz/classifier-fuzz.cjs --seed "$SEED" --n 20000
run "SMTP giả + nodemailer" node scripts/email-send-fuzz/smtp-fuzz.cjs --seed "$SEED" --n 300
run "bộ lập lịch" node scripts/email-send-fuzz/scheduler-fuzz.cjs --seed "$SEED" --n 3000
run "DB V691 giờ giả" node scripts/email-send-fuzz/tracking-db-fuzz.cjs --seed "$SEED" --n 400 ${POOL:+--pool "$POOL"}
run "smoke gửi email" node scripts/email-send-failure-smoke.cjs
run "smoke bộ lập lịch" node scripts/email-sender-failure-scheduler-smoke.cjs
run "smoke V691" bash scripts/email-tracking-v691-smoke.sh
run "V694 danh sách email" node scripts/email-suppressions-v694-smoke.cjs --fuzz 3000 --seed "$SEED"
run "typecheck node" npx tsc --noEmit -p tsconfig.node.json
run "typecheck web" npx tsc --noEmit -p tsconfig.web.json
if [ $FAIL -eq 0 ]; then echo "VÒNG $SEED SẠCH"; else echo "VÒNG $SEED CÓ LỖI"; exit 1; fi
