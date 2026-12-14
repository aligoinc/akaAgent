#!/usr/bin/env bash
# Một vòng kiểm thử trọn bộ (chỉ cụm Postgres tạm + mã dựng thư, không chạm DB thật):
#   lớp 1 dữ liệu tổng hợp (5 seed) + lớp 1 mẫu production đã ẩn danh (nếu có VONG_MAU_THAT) + lớp 2 Trợ lý aka (3 seed)
#   + nội dung email (5 seed, mã dựng thư thật của akaAgentWebApp) + smoke V794.
#   NOTIFY_PG_TMP=<thư mục user postgres đọc được> WEBAPP_REPO=<akaAgentWebApp> VONG_OUT=<thư mục> [VONG_MAU_THAT=<json>] \
#     bash scripts/notification-expired-stop/vong/tron_vong.sh <số vòng>
set -uo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
R="$1"; rc=0
s() { seq $((R * 10 + 1)) $((R * 10 + $1)); }
echo "== vòng $R: lớp 1 tổng hợp";        VONG_MAU_THAT= bash "$DIR/vong.sh" $(s 5) 2>&1 | grep -E 'seed|so khớp|LỆCH|lỗi|KHÁC' || true
for x in $(s 5); do python3 "$DIR/vong.py" cmp "${VONG_OUT}/$x" >/dev/null 2>&1 || rc=1; done
if [ -n "${VONG_MAU_THAT:-}" ]; then
  echo "== vòng $R: lớp 1 mẫu production"; VONG_MAU_THAT="$VONG_MAU_THAT" bash "$DIR/vong.sh" $((R * 100)) 2>&1 | grep -E 'mẫu thật|so khớp|LỆCH|lỗi' || true
  python3 "$DIR/vong.py" cmp "${VONG_OUT}/$((R * 100))" >/dev/null 2>&1 || rc=1
fi
echo "== vòng $R: lớp 2 Trợ lý aka";      bash "$DIR/vong_tro_ly.sh" $(s 3) 2>&1 | grep -E 'so khớp|LỆCH|lỗi|KHÁC' || true
for x in $(s 3); do python3 "$DIR/vong_tro_ly.py" cmp "${VONG_OUT}/l2-$x" >/dev/null 2>&1 || rc=1; done
echo "== vòng $R: nội dung email"
(cd "$WEBAPP_REPO" && npx tsx --tsconfig apps/api/tsconfig.json "$DIR/noi_dung_email.ts" $(s 5) 2>&1 | tail -3) || rc=1
echo "== vòng $R: smoke V794"
NOTIFY_PG_PORT=55794 bash "$DIR/../smoke_v794.sh" 2>&1 | tail -1 | grep -q '^PASS' && echo "PASS V794" || { echo "smoke HỎNG"; rc=1; }
echo "== vòng $R: $([ $rc = 0 ] && echo SẠCH || echo CÓ VẤN ĐỀ)"
exit $rc
