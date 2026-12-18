# Build và kiểm tra

> Chuyển từ AGENTS.md ngày 28/10/2026, dòng 324–344. Nội dung và ràng buộc được giữ; chỉ sửa đường dẫn Markdown.
> Trạng thái “đã/chưa apply/deploy/phát hành” bên dưới là lịch sử. Đối chiếu [CURRENT_STATE](../CURRENT_STATE.md), audit mới nhất và live trước mọi thao tác. Không coi ghi chú quyền cũ là cho phép mở lại quyền.

## Hướng dẫn hiện hành — 10/11/2026

Bổ sung, không thay thế câu nào trong vùng bảo toàn bên dưới.

**Build bộ cài phát hành.** Làm theo biên nhận gần nhất trong
`docs/audits/akaagent-<ver>-*/` ([9.4.0](../../audits/akaagent-9.4.0-20261106/README.md),
[9.5.0](../../audits/akaagent-9.5.0-20261110/README.md)): nhánh `codex/release-<ver>` từ
`origin/dev_v2` (trước 17/12/2026 là `dev_3`), commit chỉ đổi `package.json`, `package-lock.json`, `version.txt`; hai typecheck và
smoke phù hợp; `build:win` → `build:mac` → `build:mac:intel`. Ghi manifest checksum đầu vào build
trước/sau khi build (làm bù sau build là không được). Hậu kiểm tối thiểu: `version.txt` trong
`resources/` của cả ba bản (updater đọc file này) và version ASAR/PE/Info.plist; kiến trúc executable
và mọi `.node` (Mac có thêm `fsevents.node`); quét JWT `service_role`/anon, `sb_secret_` và resource
Server trên toàn bộ file đóng gói; payload installer Windows và DMG mount read-only khớp app; installer
cũ giữ checksum; native host khôi phục; log lệnh có thời điểm.

**Có cần build lại App Server không.** Server chỉ đóng gói đồ thị import tĩnh từ
`src/server/{main,preload,renderer}` (`electron.server.vite.config.ts`). Lấy danh sách file bằng
`esbuild` `bundle`+`metafile` (`packages:'external'`, alias `@shared`/`@server`), giao với
`git diff --name-only <source_commit của Server lần trước> <commit build>` (commit nằm trong
`build-receipt.json`), rồi xét file giao có chạy trên đường Zalo Server (`runtimeTarget==='server'`;
Server không chạy Facebook/webview) hay không. 9.3.0 → 9.5.0: 3/166 file giao, chỉ dùng cho Desktop,
nên không build lại.

**Build riêng App Server.** Server cần thay đổi mà Desktop cùng số chưa có thì tăng bản vá
(vd [9.5.1](../../audits/akaagent-server-9.5.1-20261110/README.md)); Server không có updater/feed.
Chụp lại `dist-server/private/verification-before.json` (mọi `.exe` dưới `dist-server/` và native
host) ngay trước build, vì `scripts/staff-rls/verify-private-server-build.cjs` so với file này.
Dựng đồ thị bằng esbuild thì renderer Server vào từ `src/server/renderer/index.ts`.

**Build trong worktree (13/11/2026, 9.6.0).** `git worktree add .claude/worktrees/release-<ver> -b codex/release-<ver>
origin/dev_v2`, commit version, rồi `npm ci` (~15 giây; postinstall dựng `better-sqlite3` cho Electron arm64). Script build chỉ dọn
`dist/`/`dist-server/` của chính worktree, không đụng bộ cài trong repo chính. Bộ kiểm App Server đọc
`dist-server/private/verification-before.json` của checkout đang build, nên tạo file này trong worktree ngay trước
`build:server:win:private`. Xong thì chép bộ cài sang `dist/build-<ver>/` và `dist-server/` của repo chính. Script hậu kiểm Desktop
của 9.4.0 (`~/.codex/builds/akaagent-9.4.0-*/verify-build.cjs`) dùng lại được: đổi `root`, số bản, `(9<<16)+<minor>`, và dùng
`path.resolve` cho file nằm ngoài worktree. Script, log, manifest của 9.6.0 ở `dist/build-9.6.0-work/` của repo chính.

**Bộ script dùng lại (14/11/2026, 9.7.0).** `dist/build-9.7.0-work/` của repo chính có đủ một lượt build, chạy trong worktree
release: `snapshot.cjs before` (manifest đầu vào, checksum bộ cài cũ của repo chính, `before.json`) → `run-checks.sh` (typecheck +
smoke, gồm smoke của các PR mới phải tự thêm) → `run-builds.sh` → chụp `dist-server/private/verification-before.json` →
`build:server:win:private` → `verify-private-server-build.cjs <thư mục private>` → `verify-build.cjs` (sinh từ bản trước bằng sed:
đường dẫn worktree, số bản, `(9<<16)+<minor>`, tiền tố thư mục tạm) → `snapshot.cjs after` → `server-graph.cjs` (đồ thị App Server
giao diff từ Server lần trước) → `make-receipt.cjs` (receipt JSON từ các file kiểm). Đổi số bản trong các script rồi chạy đúng thứ tự.
Smoke hỏng thì chạy lại ở commit trước PR liên quan (worktree tạm, `node_modules` symlink) để biết lỗi có sẵn hay do bản build.

**Chỉ build Desktop (16/11/2026, 9.8.0).** `dist/build-9.8.0-work/` của repo chính là bộ script trên, bỏ hai bước App Server.
`verify-build.cjs` kiểm thêm dấu nguồn của các PR mới trong `out/main/index.js` và một dấu phải vắng (lời gọi V498 đã bỏ).
`server-graph.cjs` phải chạy từ **gốc worktree** (`node dist/build-<ver>-work/server-graph.cjs`): khoá `metafile` của esbuild tính
theo thư mục đang đứng. Chạy từ thư mục work thì mọi đường dẫn lệch và kết quả luôn là 0 file đổi, không báo lỗi (9.8.0: 0 → 12 khi
chạy đúng chỗ).

**Dấu kiểm trong `out/main/index.js` (17/11/2026, 9.9.0).** Chỉ chọn chuỗi của code thật sự được gọi: hàm repository export mà
không nơi nào gọi bị bỏ khỏi bản build (9.9.0: `aka_agent_campaign_repeat_state_v1` của `getCampaignRepeatStates`), hậu kiểm báo
thiếu dấu dù bản build đúng. Kiểm trước bằng `grep -o` trên `out/main/index.js` của worktree sau `npm run build`. Smoke dò mã nguồn bằng
regex dễ lệch khi PR khác thêm phần tử vào cùng danh sách (`aff-partner-desktop-smoke` hỏng ở 9.9.0 vì #690 thêm khoá sau
`affiliate.program`): xem log trước khi coi là lỗi app.

**Build 10.0.0 (18/11/2026).** `dist/build-10.0.0-work/` của repo chính: script để luôn ở thư mục này (không chép vào worktree), đường
dẫn worktree ghi cứng trong script, log ghi thẳng vào đây; `make-receipt.cjs` ghi biên nhận vào `docs/audits/` của worktree.
`CLAUDE.md` của checkout chính thường có thay đổi chưa commit của phiên khác và có thể đổi giữa lúc build, nên chỉ ghi checksum trước /
sau, không kiểm giữ nguyên. Lên số chính (9 → 10): trước khi build kiểm mọi chỗ so phiên bản (updater `compareVersions`, ngưỡng
`desktop.updates.startup_prompt_max_version`, V511 `desktopMinVersion`) và chạy `updater.ts` thật với máy chủ phiên bản giả
(`00-v10-updater-check.cjs`); PE kiểm `(10<<16)+0`. `scripts/startup-update-prompt-smoke-test.cjs` hỏng từ `321e41fc` (bản giả chỉ có
`.from`, repository đọc RPC `aka_agent_desktop_startup_policy`), đừng dùng làm bằng chứng. Dấu kiểm mới phải vắng trong main của bản
trước (đọc `out/main/index.js` từ `app.asar` bản trước): nhiều câu tiến trình của engine trùng câu bộ cũ đã có ("🔀 Đã xáo trộn danh
sách", "đã được tạm dừng."), nên chọn tên hàm / khoá riêng của PR. `v572-smoke` chạy code block trong Chrome, có lúc lệch ở bản đối
chứng V563 (thời điểm hộp thoại của trang giả): chạy lại trước khi kết luận.

**Build lại cùng số bản (18/11/2026, 10.0.0 lần 2).** Bản đã build mà `dev_3` có code mới thì build lại cùng số: đổi tên
`dist/build-<ver>/` thành `dist/build-<ver>-r1-<base>/` (không xoá) và chuyển bằng chứng lần 1 vào thư mục con `r1-<base>/` của thư mục
work trước khi chạy lại, vì script ghi đè log cùng tên. Trước khi build lại, chép `out/main/index.js` và renderer từ `app.asar` của lần 1
để kiểm dấu của PR mới vắng ở lần 1. Version đã merge vào `dev_3` thì nhánh build lại không có commit đổi version. Biên nhận giữ lần 1 ở
mục riêng (receipt khoá `rebuild.replaces_round_1`).

**Build 10.1.0 (19/11/2026).** `dist/build-10.1.0-work/` của repo chính, cùng bộ script của 10.0.0 (đổi worktree, số bản,
`(10<<16)+1`). Bản đối chứng cho dấu mới là `app.asar` giải nén bằng `7za` từ bộ cài 10.0.0 đang trên feed; dấu mới của bản trước
(`markers-new.json` của nó) chuyển thành dấu phải còn. Hai smoke cần chú ý: `run-ai-chat-images-ui-smoke.cjs` dùng Chromium riêng của
Playwright (không có trên máy build) và chỉ nhận Chrome qua `AI_CHAT_UI_CHROMIUM`, không qua `CHROMIUM_PATH`;
`server-rest-request-reduction-smoke.cjs` chạy nguyên văn thân `sleepBetweenTargets` trong VM nên hỏng khi thân hàm gọi thêm hàm import (sau #724
cần cấp `monotonicNow`). Kịch bản engine trên DB như production thêm `SCENARIO_MULTI_SLOT_ARRAY=1` (V585, cần kèm `SCENARIO_CAMPAIGN_REPEAT=1`).
Build lại lần 2 cùng ngày vì #726 merge sau khi cắt nhánh: nhánh `codex/release-<ver>-r2` từ `dev_3` mới + cherry-pick commit version
(version chưa merge), cất bộ cài / bằng chứng lần 1 như 10.0.0. Chạy lại smoke bằng script lấy từ commit khác phải `git fetch` trước:
`git show <sha>:<file> > tệp` với commit chưa có trên máy cho tệp rỗng, và node chạy tệp rỗng vẫn thoát 0.

**Build 10.2.0 (20/11/2026).** `dist/build-10.2.0-work/` của repo chính, script sinh từ 10.1.0 (đổi worktree, số bản, `(10<<16)+2`, bỏ phần
đối chiếu lần 1). Bản đối chứng là main / renderer giải nén bằng `7za` từ bộ cài 10.1.0 lần 2 đang trên feed; dấu của 10.0.0 và 10.1.0 đều phải
còn. Hai bài kiểm hỏng vì chính bài kiểm, không phải app: `upgrade-portal-desktop-smoke` (#732) so nguyên đối tượng thông báo của `uiStore` bằng
`assert.deepEqual`, nên vỡ khi #749 thêm khoá `extraAction` (bản chép bỏ khoá đó khỏi phép so: 22/22 đạt); `campaign-repeat-v561-smoke` có nhánh
theo giờ chạy coi từ 22:00 VN là "quá giờ trong ngày", nhưng chiến dịch thử dừng 23:59 và chạy lại sau 1 giờ nên 22:00–22:59 hàm DB vẫn hẹn chạy lại
(đúng V558): chạy bộ kiểm trước 22:00 hoặc sau 23:00. Smoke mới cần Chrome: `run-upgrade-portal-ui-smoke.cjs` qua `UPGRADE_UI_CHROMIUM`,
`v591/v597/v598/v603-smoke` và `facebook-messages-smoke` qua `CHROMIUM_PATH`. Giả lập dừng app: `scenarios.cjs --seeds 12 --interrupt 0.08 --pages 3`.

**Build 10.3.0 (21/11/2026, Desktop + App Server).** `dist/build-10.3.0-work/` của repo chính, script sinh từ 10.2.0 (đổi worktree, số bản,
`(10<<16)+3`); đối chứng là main / renderer giải nén từ bộ cài 10.2.0 đang trên feed. **Không chạy bộ kiểm song song với build:** `build:win`,
`build:mac:intel` và `build:server:win:private` thay `node_modules/better-sqlite3` của worktree bằng bản Windows / x64 trong lúc đóng gói (dựng lại
khi xong), nên các bài dùng SQLite cùng lúc lỗi `dlopen` hoặc báo đạt mà không chạy gì (phát lại Facebook ra 0 dòng khớp, thoát 0). Build trước
thì xong mọi build rồi mới chạy toàn bộ bộ kiểm. Bài kiểm dựng hàm của bộ lập lịch trong VM / harness phải được thêm hàm import mới mỗi khi PR thêm
lời gọi vào hàm được dựng (10.3.0: `isWebAccountPlatform` trong `server-rest-request-reduction-smoke`, `isGroupPostAnonymous` trong harness
`post-bump-content-rotation`); bài dò mã nguồn theo cửa sổ ký tự cố định vỡ khi hàm dài ra (`post-bump-fixes-smoke`, cửa sổ 6.000). Nhánh theo giờ
chạy của `campaign-repeat-v561-smoke` còn hỏng ở khoảng 23:3x VN (gửi lặp lại x phút sang ngày mới): chạy bộ kiểm trước 22:00 hoặc sau 00:00.
`zalo-campaign-engagement-smoke-test` và `campaign-pending-reason-smoke` hỏng sẵn trên `dev_3` (cũng hỏng trên `37efb347`). App Server: chụp
`dist-server/private/verification-before.json` (mọi `.exe` dưới `dist-server/` + module gốc, đường dẫn tương đối gốc worktree) ngay trước build,
bản build tự lấy khoá backend bằng `supabase projects api-keys` của phiên đã đăng nhập.

**Build 10.4.0 (22/11/2026, chỉ Desktop).** `dist/build-10.4.0-work/` của repo chính, script sinh từ 10.3.0 (đổi worktree, số bản,
`(10<<16)+4`); đối chứng là main / renderer giải nén từ bộ cài 10.3.0 đang trên feed. Typecheck trước build, build xong cả ba bản rồi mới chạy
toàn bộ bộ kiểm. Bản chép đã vá của các bài kiểm hỏng ở 10.3.0 (`server-rest`, `post-bump-*`, `upgrade-portal`) chạy luôn trong `run-checks.sh`
dưới tên `*-patched`, khỏi chạy lại riêng. Bài kiểm DB dùng `scripts/notification-daily-reports/pgenv.sh` (V621 / V622 / V624) không chạy được
trên bash 3.2 của Mac (`"${AS[@]}"` rỗng dưới `set -u`, `declare -A`): dùng bản chép `dist/build-10.4.0-work/bash32/`. Ngoài
`campaign-repeat-v561-smoke` (22:00–22:59 VN), bài kiểm V621 / V622 cũng hỏng theo giờ chạy từ 23:00 VN (fixture đặt lịch `now() + 1 giờ`):
chạy bộ kiểm trước 22:00 hoặc từ 00:02 (lúc 00:00:44 `campaign-repeat-v561-smoke` còn hỏng ở nhóm engine kết thúc lượt, 00:01:13 thì đạt). `akabiz-auto-sync-desktop-smoke` cần `better-sqlite3` cho Node: chạy bằng
`ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron …` thay vì `npm rebuild` (rebuild đổi module của worktree mà build đang dùng).

**Build 10.5.0 (23/11/2026, chỉ Desktop).** `dist/build-10.5.0-work/` của repo chính, script sinh từ 10.4.0 (đổi worktree, số bản,
`(10<<16)+5`); đối chứng là main / renderer giải nén từ bộ cài 10.4.0 đang trên feed. Ba bài DB V621 / V622 / V624 chạy thẳng bằng bản chép
`bash32/` trong `run-checks.sh`. Đính chính 10.4.0: `smoke_v622` hỏng theo giờ chạy từ **21:00 VN**, không phải 23:00 (`v622_tests.sql` đặt
chiến dịch đăng fanpage ở `now() + 3 giờ`); V621 vẫn từ 23:00. Muốn chạy V622 sau 21:00 thì dùng bản chép `dist/build-10.5.0-work/patched-v622/`
(chỉ đổi hai khoảng thành + 20 / + 40 phút). Bộ kiểm chạy 20:57–21:33 VN (~36 phút cho 122 bước), nên bắt đầu trước 21:00 thì mọi bài theo giờ đều qua
trừ V622.

**Build 10.6.0 (25/11/2026, Desktop + App Server).** `dist/build-10.6.0-work/` của repo chính; `run-builds.sh` nay chạy luôn App Server sau ba
bản Desktop (chụp `dist-server/private/verification-before.json` → `build:server:win:private` → `verify-private-server-build.cjs`). Bài kiểm dựng
lại hàm của bộ lập lịch theo danh sách tên (zalo-share-repeat, campaign-repeat-scheduler / runtime-e2e, run-campaign-schedule-ai-ui) vỡ mỗi khi PR
thêm lời gọi / hằng mới vào hàm được dựng (10.6.0: `handleRecurringRefreshAfterCompletion`, `SCHEDULE_DAY_TOKEN` của #784); bản chép đã vá ở
`patched-repeat/`, `patched-schedule-ai/`, và bản chép nằm ngoài `scripts/` thì phải đổi `require('./…')` sang đường tuyệt đối.
`engine-v2-multi-slot-array-v585-smoke` hỏng trước 08:00 VN (ca 6 hẹn 08:00 hôm nay). Bài Python `scripts/fb-ai-filter/test_*.py` trên Mac cần
`PGUSER=postgres`. `WEBAPP_REPO` nên là bản `git archive origin/dev_1 packages apps` (đủ `apps/web`). Tệp phát lại dữ liệu thật ở scratchpad
(`replay-inputs/`) có thể bị dọn giữa hai lần build (25/11 00:04 VN): mất thì ba bài phát lại không chạy được, ghi rõ trong biên nhận.

**Build 10.7.0 (26/11/2026, Desktop + App Server).** `dist/build-10.7.0-work/` của repo chính, script sinh từ 10.6.0 (đổi worktree, số bản,
`(10<<16)+7`, `server-graph.cjs` so với `dc3ca157`); đối chứng là main / renderer giải nén từ bộ cài 10.6.0 đang trên feed. Bài mới của
#789–#797 trên Mac cần môi trường riêng (chạy lại trong `run-reruns.sh`): bài giao diện dùng Chromium riêng của Playwright nên phải đặt
`EMAIL_PROMPT_UI_CHROMIUM` / `SX_UI_CHROMIUM` là Chrome của máy; `zalo-received-marks/fuzz-loop.cjs` cần `--pgbin <PG17>`;
`zalo-tag-sync/v660-smoke.sh` hỏng trên bash 3.2 (mảng `RUN` rỗng dưới `set -u`): dùng bản chép `bash32/v660-smoke.sh`;
`zalo-tag-sync/fly-tag-sync-fuzz.cjs` cần `CHAT_REPO` là bản ChatApi có `packages/zalo-zca-adapter/src/tagSync.ts` (checkout ChatApi chính
có thể đang ở nhánh cũ). `staff-email-prompt/run-email-prompt-ui-smoke.cjs` hỏng ở bước 7 từ #789 là lỗi bài kiểm (điền vào form cũ đang bị gỡ khi đổi scope), sửa ở #800.
`WEBAPP_REPO` = `git archive origin/dev_1 packages apps` (đủ `apps/web`) thì `campaign-result-groups-desktop-smoke` đạt.

**Build 10.8.0 (26/11/2026 tối, Desktop + App Server, cùng đợt deploy ChatApi + Web).** `dist/build-10.8.0-work/`, script sinh từ 10.7.0
(đổi worktree, số bản, `(10<<16)+8`, `server-graph.cjs` so với `3832c81d`). Đối chứng là `out/main/index.js` và mọi `.js` của `out/renderer`
lấy từ `app.asar` Mac ARM64 còn trong worktree `release-10.7.0` (cùng lần build với `akaAgent.dmg` trên feed, so sha256 trước khi dùng);
dấu mới chọn bằng cách lấy chuỗi trong các dòng `src/` thêm từ `3832c81d`, giữ chuỗi có trong bundle mới mà vắng trong bundle cũ.
`CHAT_REPO` của bộ kiểm trỏ vào `git archive origin/dev` của ChatApi đã `npm ci` (checkout ChatApi chính còn ở `dev` 19/11).
`desktop-session-rls/session-clock-skew-smoke.cjs` hỏng từ #804 vì `supabaseClient.ts` import thêm `../../shared/campaignSendExclusion` mà
bài chưa giả module này: bản chép `patched-session/` thêm mock thì 15/15 đạt. Kiểm WebApp trên `git archive`: phải
`npm run build -w @aka-agent/control-api` trước `npm run typecheck` / `npm test`, không thì mọi workspace báo thiếu `@aka-agent/control-api`.
Trước khi deploy Web, so source map của bản đang chạy với git (bản trên máy có thể do tài khoản Fly khác deploy, 26/11: v145 / v146).

**Build lại 10.8.0 lần 2 (27/11/2026, chỉ Desktop, đã phát hành lần 1).** Bản đã phát hành mà build lại cùng số thì máy đang chạy số đó
không nhận qua bộ cập nhật: hỏi anh giữ số hay tăng số trước khi build (27/11 anh chốt giữ 10.8.0). Làm như 10.0.0 lần 2: nhánh
`codex/release-<ver>-r2` từ `dev_3`, cất `dist/build-<ver>` thành `dist/build-<ver>-r1-<nền>` và bằng chứng vào `<work>/r1-<nền>/`; đối chứng là
bundle lần 1 giải nén từ app.asar của worktree lần 1 (so sha256 dmg với SHA256SUMS lần 1). **Bản chép bài kiểm (`patched-*`, `bash32/`,
`server-rest-smoke-webplatform.cjs`, `upgrade-portal-smoke-extraaction.cjs`, `patched-v585/make.py`) ghi cứng đường dẫn worktree và thư mục work:**
chép sang lượt mới phải sửa cả các tệp này (`grep -rlE "worktrees/release-<ver>([^-]|$)"`), không thì chúng kiểm code của worktree cũ mà vẫn
báo đạt. `server-rest-smoke-webplatform.cjs` cần thêm hàm giả `hasActiveLaneRun` và `legacyRunAccounts` (#805 / #810) cho ca
`runAccountCampaignQueue`. 27/11 các thư mục `dist/build-9.x … 10.7.0` và `dist/build-10.x-work` của repo chính đã bị xoá (không rõ ai, giữa
21:31 VN 26/11 và 06:14 VN 27/11): `verify-build.cjs` của lần 2 bỏ qua `markers-new.json` không còn và ghi danh sách vào biên nhận. Chọn dấu mới:
`dist/build-10.8.0-work/gen-markers.cjs`; PR chỉ xoá code thì thêm chuỗi bị xoá vào `MARKERS_ABSENT`.

**Build 10.9.0 (27/11/2026 tối, Desktop + App Server, cùng đợt deploy ChatApi + Chat Web + Web).** `dist/build-10.9.0-work/`, script sinh từ
10.8.0 lần 2 (đối chứng dấu nguồn là bundle 10.8.0 lần 2). Bộ kiểm chạy trong một phiên nền mà phiên đó kết thúc giữa chừng: tách phần còn lại
thành `run-checks-rest.sh` (đầu `run-checks.sh` + các bước từ chỗ dừng), ghi nối vào cùng `03-checks-summary.log`. So lỗi với lần trước bằng
dòng lỗi đầu tiên sau khi thay tên worktree / thư mục work (`compare-failures.cjs` so đuôi log nên báo khác chỉ vì đường dẫn đổi). Bài kiểm có ngày
cố định hỏng khi tính năng mới chặn ngày đã qua (#825: `run-campaign-schedule-ai-ui-smoke.cjs` có ngày kết thúc 21/10/2026): bản chép
`patched-schedule-ai-clock/` dựng một entry mới import `date-shim.ts` trước tệp gốc để đặt `Date` của trang thử về ngày dữ liệu mẫu. Bài theo
thời gian (`v663-smoke`) hỏng khi máy chạy song song `npm run verify` của ChatApi: chạy lại lúc máy rảnh. Bài DB mới dùng `"${ARR[@]}"` rỗng dưới
`set -u` (V672) hỏng trên bash 3.2: chép vào `bash32/`. Anh có thể phát hành ngay sau khi build, trước khi bộ kiểm xong (27/11: 17:46 VN):
kiểm feed trước khi ghi "chưa phát hành" vào biên nhận.

**Build 11.0.0 (30/11/2026, chỉ Desktop, cùng đợt deploy ChatApi + Web).** `dist/build-11.0.0-work/`, script sinh từ 10.9.0 (đổi worktree, số
bản, `(11<<16)+0`, `server-graph.cjs` so với `1e2690fb`); đối chứng là main / renderer lấy từ `app.asar` Mac ARM64 còn trong worktree
`release-10.9.0` (so sha256 dmg với feed trước). `WEBAPP_REPO` là `git archive` cả repo (có `scripts/`, nên `schedule-end-ui-fuzz` đạt). Bộ kiểm
chạy bằng `nohup` tách khỏi phiên nên không bị dừng giữa chừng (231 bước, 90 phút khi máy tải nặng). Gọi đúng hai bài Bot từ khoá:
`node_modules/.bin/electron scripts/keyword-bot/messenger-electron-smoke.cjs`, và `match-fuzz.cjs` với `CHAT_REPO` là **checkout git** của ChatApi
(bài chạy `git archive origin/dev`). Bài giao diện có hạn chờ 8–10 giây (`upgrade-portal-ui`, `data-scan-browser-help`) và bài so thời điểm
(`v663`, `v684`) hỏng khi máy chạy VMware: chạy lại lúc rảnh. `facebook-page-identity-smoke-test.cjs` hỏng từ trước (harness thiếu
`isNativeGroupPostShare`). `campaign-schedule-ai-ui-smoke-patched` trong `run-reruns.sh` nay trỏ vào `patched-schedule-ai-clock/`.

**Bản Windows riêng gửi một khách (01/12/2026, 11.0.0 + bản sửa form Quản lý proxy).** Worktree tách rời (`git worktree add --detach`) từ
đúng commit đã phát hành (`234b16d8`) rồi `git apply` bản vá, không lấy `dev_3` mới; giữ nguyên số bản để khách nhận bản phát hành kế tiếp qua
bộ cập nhật (bản đó phải có bản sửa, không thì khách mất). Hậu kiểm bằng cách so `app.asar` với bộ cài đã phát hành: `out/main`, preload, thư viện
phải trùng; đổi một file giao diện làm đổi tên mọi chunk import nó, nên so nội dung sau khi bỏ mã băm trong tên. Script `dist/build-11.0.0-proxy-work/`,
bộ cài + zip `dist/build-11.0.0-proxy/`.

**Build 11.1.0 (01/12/2026, Desktop + App Server, cùng đợt deploy ChatApi + Chat Web + Web).** `dist/build-11.1.0-work/`, script sinh từ 11.0.0,
`run-builds.sh` lấy từ 10.9.0 (có App Server). Đối chứng là main / renderer từ `app.asar` Mac ARM64 của worktree `release-11.0.0`. PR chỉ đổi CSS
(#870) không có dấu trong main / renderer: tìm luật mới trong `out/renderer/assets/index-*.css`. Trên macOS `cp -R <thư mục>/` chép nội dung chứ
không chép thư mục (bỏ dấu `/` cuối), nên thư mục work lần này có vài tệp thừa ở gốc. Bài SQL của #863 hỏng trên bash 3.2: `bash32/smoke_v697.sh`.

**Build App Server 11.1.1 (02/12/2026, chỉ App Server, sau #877).** `dist/build-server-11.1.1-work/`: `snapshot.cjs` / `server-graph.cjs` sinh từ
11.1.0 (đổi worktree, nền đồ thị `367808f6`), `run-server-build.sh` là phần App Server của `run-builds.sh`; bộ kiểm rút gọn chạy sau khi giao
bộ cài, `--base 367808f6`. Desktop giữ 11.1.0. [Biên nhận](../../audits/akaagent-server-11.1.1-20261202/README.md).

**Build 11.2.0 (02/12/2026 tối, Desktop + App Server, cùng đợt deploy ChatApi `api` + Chat Web).** `dist/build-11.2.0-work/`, script sinh từ 11.1.0
(đổi worktree, số bản, `(11<<16)+2`, `server-graph.cjs` so với `11a95157` của App Server 11.1.1, `gen-markers.cjs` so với `367808f6`). Worktree
`release-11.1.0` đã dọn nên đối chứng là main / renderer giải nén từ `dist/build-11.1.0/akaAgent.dmg` (mount `hdiutil attach -readonly`, đọc
`app.asar` bằng `@electron/asar`; so số byte với feed trước). `--chat-repo` dùng worktree ChatApi đã `npm ci` + `npm run verify` cho lần deploy.
Bài kiểm của PR chưa có trong `checks.cjs` (#878: `scripts/assistant-sales-today/`) chạy riêng: SQL cần `PGBIN` / `NOTIFY_PG_BIN` là Postgres 16 của
Homebrew; V701 / V706 dùng `pgenv.sh` (mảng rỗng dưới `set -u`) và `paste -sd' '` không có `-` (BSD) nên chạy bản chép `bash32-sales/`. Đừng
chờ bộ kiểm bằng `pgrep -f '<chuỗi>'` trong `until` / `while`: mẫu khớp chính vòng lặp zsh đó, lệnh chờ không bao giờ thoát. Anh phát hành ngay sau
khi giao bộ cài (20:27 VN): kiểm feed trước khi ghi biên nhận. Kiểm App Server đã lên VPS mà không vào máy: `edge_logs` IP `103.153.72.222` có đợt
`recover_server_zalo_running_state` (tiến trình cũ dừng) rồi đợt `aka_agent_claim_account_operation` (bản mới nạp phiên); bản mới có RPC mới thì đếm
RPC đó trước / sau (11.2.0: `aka_agent_followup_campaign_engagement`).

**Build 11.5.0 (08/12/2026, Desktop + App Server).** `dist/build-11.5.0-work/`, script sinh từ 11.4.0 (đổi worktree, số bản, `(11<<16)+5`, `server-graph.cjs` / `gen-markers.cjs` so với `456206b9`). Thư mục work của 10.x và 11.0–11.3 đã bị dọn khỏi máy: `verify-build.cjs` chỉ đòi `markers-new.json` của bản liền trước, bản cũ hơn ghi vào `markers_prev_files_missing`. Đối chứng main / renderer giải nén từ `dist/build-11.4.0/akaAgent.dmg` (`hdiutil attach -readonly -nobrowse -mountpoint <thư mục tạm>`, `@electron/asar`). `gen-markers.cjs` không ra dấu main cho #950 (thay đổi là tên thuộc tính, không phải chuỗi): thêm tay `enginePaceHolds`, `enginePaceHeld`, `paceRemainingMs` sau khi `grep -c` thấy có ở bản mới, vắng ở 11.4.0. Bộ kiểm chạy song song `--root` bản `git archive` không được (bộ chạy gọi `git diff`): dựng `git worktree add --detach` vào scratchpad, nối `node_modules`, `--full --only …`. Từ #950, bài form cũ dựng riêng form sửa (`campaign-schedule-ai-ui-smoke`, `web-scan-form-ui-smoke`, `next-day-start-ui-smoke`, `schedule-end-ui-fuzz`) hỏng ở bước Lưu vì bản giả `getCampaignConfig` trả `null` và không có hộp "Lưu thay đổi"; bài riêng của #950 (`campaign-edit-flow-smoke.cjs` tìm WebApp ở `../../akaAgentWebApp` so với `scripts/`, không đọc biến môi trường) chưa có trong `checks.cjs`; #959 (merge `dev_3` 08/12) sửa các bài form cũ, thêm bài #950 vào `checks.cjs` và cho `campaign-edit-flow-smoke` đọc `WEBAPP_REPO`. [Biên nhận](../../audits/akaagent-11.5.0-20261208/README.md).

**Build 11.6.0 (09/12/2026, Desktop + App Server).** `dist/build-11.6.0-work/`, script sinh từ 11.5.0 bằng `sed` (đổi `ae3d1cd5` → commit version mới trước, rồi `456206b9` → `ae3d1cd5`, `11.5.0` → `11.6.0` trước `11.4.0` → `11.5.0`, `(11<<16)+6`); danh sách `markers-new.json` của `verify-build.cjs` phải giữ cả 11.4.0 (lệnh `sed` đổi 11.4.0 thành 11.5.0 làm mất nó). Đối chứng giải nén từ `dist/build-11.5.0/akaAgent.dmg`: `out/main/index.js` và nối 97 tệp `out/renderer/**/*.js` (`@electron/asar` `listPackage` / `extractFile`). Bài riêng của #964 (`scripts/listing-post/*`) chưa có trong `checks.cjs`: chạy riêng (logic / runner / edit / form-rules / review-watcher / website-login / source-* / v738 / v748 / v749 / v751 không cần Electron, vài giây; `blocks-electron-smoke` 14,5 phút; cần `CHAT_REPO` cho bài DB). `account-actions-smoke` / `limit-progress-smoke` nạp `campaignActionDescriptors.ts` bằng bản đồ import cố định nên hỏng từ #964 (`./listingPost`); `v740-smoke` chỉ dựng tới V747. Lint Chat Web hết RAM khi máy đang build Desktop: `NODE_OPTIONS=--max-old-space-size=8192`. [Biên nhận](../../audits/akaagent-11.6.0-20261209/README.md).

**Build 11.7.0 (10/12/2026, Desktop + App Server).** `dist/build-11.7.0-work/`, script sinh từ 11.6.0 bằng `sed` (đổi `34eca4fb` → commit version mới trước, rồi `ae3d1cd5` → `34eca4fb`, `57c16a20` → `78d3b38f`, `11.6.0` → `11.7.0` trước `11.5.0` → `11.6.0`, `(11<<16)+7`); sau `sed` phải thêm lại `build-11.5.0-work/markers-new.json` vào `prevFiles` của `verify-build.cjs`. Đối chứng giải nén từ `dist/build-11.6.0/akaAgent.dmg` (`hdiutil attach -readonly -nobrowse`, chép `app.asar`, `@electron/asar` `extractFile`). ChatApi `api` đã chạy đúng commit cần cho `worker` (tới đầu `dev` chỉ đổi tài liệu) thì deploy `worker` bằng chính image của `api` (`flyctl machine update --image <tag@digest> --skip-start`), không dựng image mới. Bài riêng của hôm nay chưa có trong `checks.cjs`, chạy riêng: `scripts/zalo-blocked-phone/v753-smoke.cjs` (`PG_MODULE_DIR`), `v754-smoke.cjs`, `scripts/find-data-sources/{v755,v756,blocks,desktop-record,data-group-sources-ui}-smoke.cjs`, `scripts/find-data-group-keyword-search/{v752,v757}-smoke.cjs` (`CHAT_REPO`), `scripts/listing-post/*`; ca đo tốc độ của `v753-smoke` (ngưỡng 2 ms) hỏng khi máy đang build, chạy lại lúc rảnh thì đạt. `account-actions-smoke` / `limit-progress-smoke` đạt từ #974. [Biên nhận](../../audits/akaagent-11.7.0-20261210/README.md).

**Build 11.8.0 (11/12/2026, chỉ Desktop).** `dist/build-11.8.0-work/`, script sinh từ 11.7.0 bằng `sed` như lần trước (`b3a443c8` → commit version mới trước, rồi `34eca4fb` → `b3a443c8`, `78d3b38f` → `73ed9cd3`, `11.7.0` → `11.8.0` trước `11.6.0` → `11.7.0`, `(11<<16)+8`); sau `sed` thêm lại `build-11.6.0-work/markers-new.json` vào `prevFiles` và sửa sha256 bản đối chứng trong chú thích. `server-graph.cjs` ra 0 tệp đổi nên bỏ bước App Server khỏi `run-builds.sh`. Trước khi build Desktop có phần gọi API Web mới thì kiểm đường API đã lên: gọi không token phải ra 401, không ra 404 (404 cũng là câu trả lời của đường không tồn tại). Bài riêng của #979 chưa có trong `checks.cjs`: `scripts/ai-assistant/{contract,desktop_api}_smoke.cjs` (`WEBAPP_REPO`), `scripts/run-aka-assistant-desktop{,-app}-ui-smoke.cjs` (`AKA_ASSISTANT_UI_CHROMIUM=<Chrome>`); hai bài giao diện bấm `Control+j` mà app dùng ⌘J trên Mac (`IS_MAC`), nên trên Mac phải chạy bản chép đổi `Meta+j` (`dist/build-11.8.0-work/patched-mac/`). `run-campaign-diagnostics-ui-smoke.cjs` hỏng sẵn từ trước #979 (menu không có mục "Chẩn đoán"). [Biên nhận](../../audits/akaagent-11.8.0-20261211/README.md).

**Build 11.9.0 (13/12/2026, Desktop + App Server, cùng đợt deploy ChatApi `zalo_runtime` + `worker`).** `dist/build-11.9.0-work/`, script chép từ 11.8.0 rồi đổi bằng script Python (worktree, số bản, `(11<<16)+9`, `prevFiles` thêm `build-11.8.0-work/markers-new.json`); `gen-markers.cjs` so từ `73ed9cd3` (nền của 11.8.0), bản đối chứng là `out/main` + `out/renderer` giải nén từ `app.asar` Mac ARM64 của worktree `release-11.8.0` (so sha256 dmg với `SHA256SUMS` 11.8.0 trước); `server-graph.cjs` vẫn so với `b3a443c8` (App Server đang ở VPS) và ra 16 tệp nên ghép lại bước App Server của 11.7.0 vào `run-builds.sh`. Lõi engine đổi thì chép sang ChatApi bằng `scripts/sync-campaign-engine.cjs --to <worktree ChatApi từ origin/dev>` chạy từ worktree phát hành trước khi commit version (để `SOURCE.json` ghi commit `dev_3`, `sourceDirty` false). Chạy bộ kiểm ngay sau 00:00 VN thì `schedule-fixes-sim` (2 ca weekly / monthly có giờ dừng) và `multi-slot-v585-smoke` hỏng theo giờ: chạy lại trên code bản trước cùng lúc để đối chứng. [Biên nhận](../../audits/akaagent-11.9.0-20261213/README.md).

**Build 12.3.0 (17/12/2026, chỉ Desktop, nền `dev_v2`).** Bản đầu build từ `dev_v2`: release worktree từ `origin/dev_v2`, `snapshot.cjs` ghi `base_head` của `origin/dev_v2`, `gen-markers.cjs` lấy first-parent `5419aa6a..HEAD` (gồm cả commit trực tiếp của dung688, không chỉ merge PR). Hậu kiểm báo thiếu dấu cũ có thể không phải mất code: bundle đổi tên lớp trùng tên (`Stop` → `Stop$1` / `Stop2` khi có thêm một lớp `Stop`), hoặc câu được sửa chính tả; kiểm bằng `grep` mã nguồn ở `origin/dev_v2` và bundle mới trước khi kết luận, rồi khai dấu thay thế trong `verify-build.cjs` (`RENAMED_PREV`, `RENAMED_RENDERER`). Bộ kiểm nạp TS bằng bảng `load(file, imports)` (`account-actions`, `limit-progress`) hỏng mỗi khi `campaignActionDescriptors.ts` import thêm module (12.3.0: `./tiktokSearch`); khai thêm vào bản chép là chạy, và `limit-progress` bắt được khoá `extra_settings` mới mà `LIMIT_PROGRESS_EXTRA_KEYS` chưa xin. `run.cjs` chép lại `scripts/release-checks/patched` vào `{WORK}/patched` ở mỗi lần chạy, nên bản chép tự vá trong đó bị ghi đè: giữ bản vá ở thư mục riêng (`patched-checks/`) rồi chép lại trước khi chạy tay. Lint Chat Web cả repo hết bộ nhớ ở `app/chat-client.tsx` (11 nghìn dòng): lint riêng tệp đổi, cần `NODE_OPTIONS=--max-old-space-size=10240` cho tệp lớn. [Biên nhận](../../audits/akaagent-12.3.0-20261217/README.md).

**Build 12.4.0 (18/12/2026, Desktop + App Server, cùng đợt deploy cả ba nhóm ChatApi).** `dist/build-12.4.0-work/`, script chép từ 12.3.0 (`gen-markers.cjs` từ `b19ef50e`, đối chứng giải nén từ `dist/build-12.3.0/akaAgent.dmg`), `run-builds.sh` lấy của 12.2.0 vì có bước App Server, `server-graph.cjs` so với `ab36772f` (App Server 12.2.0). Bài riêng chưa có trong `checks.cjs`: `scripts/account-campaign-load/*`, `range-selection/run-*`, `run-priority/*`, `search-in-lists/run-search-ui-smoke.cjs` (cần `SEARCH_UI_CHROMIUM=<Chrome>`; bản chép chờ thêm 50–100 ms ở `patched-search/`), `zalo-group-link-no-proxy-fallback-smoke.cjs`. `server-rest-smoke` phải dùng bản chép ở `patched-server-rest/` có `getPendingCampaigns` trả lại hàng đợi (#1043).

**Build 12.2.0 (16/12/2026, Desktop + App Server).** Nền dev_3 `5419aa6a`, đối chứng dấu kiểm là app.asar Mac ARM64 của 12.1.0 (dmg `87e3bcbd…`, `dist/build-12.2.0-work/base-12.1.0/`), khoảng commit `9b48f728..HEAD`, `--base bdaeb4f0` cho bộ kiểm. Thư mục work chép từ 12.1.0 bằng `sed s/12.1.0/12.2.0/` rồi sửa tay các chỗ trỏ bản đối chứng (base, `PE_MS`, danh sách dấu cũ thêm 12.1.0). Đổi `version.txt` bằng Python thì đừng viết `open(f,'w').write(open(f).read()...)`: lệnh mở để ghi chạy trước nên tệp bị xoá trắng (đã gặp, sửa bằng amend). Bộ cài App Server nằm trong `dist-server/private/<giờ>/`, không ở `dist-server/` của worktree. Mỗi PR thêm module dùng chung mới (`tiktokMessage.ts`, `serverTarget.ts`) làm hỏng các bài kiểm tự nạp module bằng bảng import (`campaign-account-actions-smoke`, `campaign-limit-progress-smoke`, bản chép `patched-session` của bộ kiểm): đọc lỗi `Unexpected dependency` / `Cannot find module` rồi chạy bản chép khai thêm module đó để xác nhận. Đổi `src/shared/*` chép từ WebApp (vd `campaignRepeat.ts`) mà không chép ngược thì `repeat-scheduler-smoke` báo khác bản WebApp.

**Build 12.1.0 (15/12/2026, Desktop + App Server).** Nền dev_3 `9b48f728`, đối chứng dấu kiểm là app.asar Mac ARM64 của 12.0.0 (dmg `fe913c86…`, `dist/build-12.1.0-work/base-12.0.0/`), khoảng commit `2f8e1023..HEAD`. App Server build lại vì đồ thị import của gói Server (esbuild metafile từ `src/server/main/*`) giao với diff từ lần build App Server trước (11.9.0, nền `41977527`) có lõi engine đổi (#1021). Bộ kiểm `--base 55838862`: 4 hỏng ngoài danh sách giống hệt 12.0.0; `server-rest-smoke` cần bản chép khai `isTiktokPlatform`. Test `web` của WebApp chạy cùng lúc với build Desktop có thể hỏng vài ca hẹn giờ (`CampaignsPage.test.tsx`), chạy lại riêng thì đạt. Image Web dựng từ `dev_1` hỏng ở bước PWA khi tệp JS chính quá 2 MiB: so kích thước `assets/index-*.js` của bản đang chạy (`curl -sI`) trước khi tin bản đang chạy dựng được từ `dev_1`.

**Build 12.0.0 (14/12/2026, chỉ Desktop).** Build 11.10.0 trước rồi anh bảo đổi số thành 12.0.0: dừng bộ kiểm đang chạy (`TaskStop`; bài `scenarios` để lại một `postgres` mồ côi, tắt tay), tạo worktree / nhánh phát hành mới từ `dev_3` mới nhất (có thêm PR merge trong lúc đó), chép thư mục work và `base-11.9.0/` rồi đổi bằng Python (`(12<<16)+0`, số bản, commit nền); xoá worktree + nhánh 11.10.0 chưa đẩy, đổi tên thư mục bộ cài cũ để không phát hành nhầm. Bộ cập nhật so phiên bản từng phần bằng số (`compareVersions`), nên lên số chính 12 không cần sửa gì. Bản x.0.0 thì `run.cjs` chạy đủ mọi bài. `gen-markers` không sinh dấu cho PR chỉ thêm câu ngắn (#1015): kiểm tay bằng `grep` trên `out/main/index.js`. Migration của người khác có md5 sổ khác tệp: thử bỏ xuống dòng cuối trước (`$(git show …)` cắt mất), V785 trùng sau khi bỏ, V794 vẫn khác. [Biên nhận](../../audits/akaagent-12.0.0-20261214/README.md).

**Bộ kiểm rút gọn (từ bản sau 11.1.0, theo yêu cầu 01/12/2026).** Thay `run-checks.sh` + `run-reruns.sh` trong thư mục work:

```bash
node scripts/release-checks/run.cjs --work <dist/build-<ver>-work> --base <commit bản phát hành trước> \
  --chat-repo <git archive ChatApi đã npm ci + build> --chat-git <checkout git ChatApi> --webapp-repo <git archive akaAgentWebApp>
```

- Thứ tự: build hết → hậu kiểm → **giao bộ cài + checksum ngay** → chạy bộ kiểm → báo kết quả; còn bài hỏng chưa giải thích thì báo ngay.
  Vẫn không chạy bộ kiểm song song với build.
- 5 bài cùng lúc (`--jobs`). Bài dài (từ khoảng 20 giây, bảng `LONG` trong `checks.cjs`) chỉ chạy khi bản build đổi phần nó kiểm hoặc đổi chính
  bài kiểm; bài ngắn luôn chạy. Bản `x.0.0`, đổi thư viện trong `package.json`, hoặc `--full` thì chạy đủ. `--dry-run` in trước bài nào chạy / bỏ.
- `campaign-schedule-ai-ui-smoke` ghi đè ảnh trong `docs/audits/ai-form-configs-v416/limits/`: bộ chạy liệt kê tệp bị đổi, trả lại bằng `git checkout --`.
- Bài hỏng lúc chạy song song tự chạy lại một mình ở cuối (giữ cả hai log). Bài hỏng sẵn (`KNOWN`) chỉ được bỏ qua khi log có đúng dấu đã ghi.
  Mã thoát 1 = còn bài hỏng chưa giải thích. Kết quả: `03-checks-summary.log`, `03-checks-result.json` (có cả bài bỏ qua kèm lý do: ghi vào biên nhận).
- PR có bài kiểm mới: thêm một dòng vào `CHECKS`; bài dài thì thêm điều kiện vào `LONG`. Bài gốc hỏng vì bài kiểm cũ / bash 3.2 thì để bản chép
  trong `scripts/release-checks/patched/` (`__ROOT__`, `__PATCHED__` được thay lúc chạy), sửa bài gốc xong thì bỏ bản chép.
- Đo trên 11.1.0 (so với `07fff1a4`): 214 bài trong 7,3 phút (cách cũ 242 bước, 61 phút, chưa tính 6 phút chạy lại), bài chạy ở cả hai lần cho
  cùng kết quả và cùng số dòng đạt; bỏ 19 bài dài vì bản không đổi phần đó, 3 bài thiếu dữ liệu phát lại. `--full`: 233 bài, 17,1 phút;
  `keyword-bot-ui-smoke` và `data-scan-browser-help-smoke` hỏng lúc song song, đạt khi chạy một mình (bài sau nay luôn chạy một mình).

**Mẹo hậu kiểm trên máy Mac.** Thử SQLite trong app đóng gói:
`ELECTRON_RUN_AS_NODE=1 <app>/Contents/MacOS/akaAgent probe.js` và require
`Resources/app.asar/node_modules/better-sqlite3` (đường `app.asar.unpacked` lỗi `Cannot find module
'bindings'`); bản Intel thêm `arch -x86_64`. `node_modules/7zip-bin/mac/arm64/7za x <Setup.exe>
resources/app.asar …` đọc thẳng payload NSIS để so với `dist/win-unpacked`. `strings` của macOS
không có `-el`; đọc version PE bằng `toString('utf16le')`.

<!-- BEGIN PRESERVED SOURCE -->
## Commands

```bash
npm install              # Lần đầu — auto chạy electron-builder install-app-deps
npm run dev              # Dev mode (HMR cho renderer, watch cho main)
npm run build            # Build production (out/main + out/preload + out/renderer)
npm run build:win        # Build → đóng gói NSIS installer (Windows)
npm run build:mac        # Build → đóng gói DMG (macOS Apple Silicon)
npm run build:mac:intel  # Build → đóng gói DMG (macOS Intel)
npm run preview          # Preview production build

# Typecheck — KHÔNG có lint/test commands
npx tsc --noEmit -p tsconfig.node.json   # Main + preload + shared
npx tsc --noEmit -p tsconfig.web.json    # Renderer
```

Project KHÔNG có test framework / lint config. Verify bằng tsc + manual smoke test. Sau migration_v4 (drop engine v1) typecheck phải sạch 0 errors — bất kỳ error nào là regression.

Windows packaging có native module `better-sqlite3`; luôn dùng `npm run build:win` để script prepare `win32-x64` `.node`, verify header `MZ`, rồi restore native module host. Không chạy trực tiếp `electron-builder --win` sau khi build macOS/Intel vì có thể đóng gói nhầm Mach-O vào installer Windows.
Zalo Server Windows cũng phải build bằng `npm run build:server:win`; verifier phải dùng executable/profile Server và không áp contract dependency riêng của desktop như `playwright-core`, vì bundle Server không import Playwright. Mọi hook trong `build/installer.nsh` dành cho desktop phải được compile-time gate bằng `PRODUCT_NAME == akaAgent`, nếu không Electron Builder sẽ tự áp chúng lên installer Zalo Server.


<!-- END PRESERVED SOURCE -->
