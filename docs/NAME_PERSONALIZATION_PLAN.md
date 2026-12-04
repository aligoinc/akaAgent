# Cá nhân hoá nội dung theo Tên, Họ, Tên đệm: phương án

04/12/2026. Anh đã chốt (mục 0) và cho code; code trên nhánh `claude/name-personalization` ở cả ba repo, chưa merge, chưa apply V718, chưa deploy / build, chưa mở PR. Đọc code ở akaAgent `dev_3` (`15bac33`), akaAgentWebApp `dev_1` (`eae0278`), akaAgentChatApi `dev` (`fba3f1e`). Số đo lấy từ production bằng câu chỉ đọc; mẫu tên không vào repo. Mọi tên ví dụ trong tài liệu là tên bịa.

Khách phàn nàn tin ra "Chào anh Nguyễn Văn An" thay vì "Chào anh An". Hôm nay chỉ có biến cả tên (`#{FULL_NAME}`, `#{ORIGINAL_NAME}`, `#{INPUT_FULLNAME}`), không có cách lấy riêng phần tên. Tài liệu này nối tiếp `docs/ZALO_VIDEO_UID_GROUP_NAME_PLAN.md` mục 4 và `docs/ZALO_MEDIA_NAME_EXCEL_PLAN_V2.md` mục 3; anh đã chọn hướng biến mới.

## 0. Anh đã chốt và tình trạng (04/12/2026)

Anh chốt: làm luôn Facebook và hai bot (bot từ khoá, bot sự kiện) trong đợt 1; không có ô sửa tên từng người / cột "Tên gọi" (Q6); không công tắc, bật cho mọi khách (Q7); tên ghép "… Anh" lấy 2 chữ ("Tuấn Anh", Q3); còn lại theo đề xuất (ba biến; nguồn tên theo bảng 2.2; máy cũ tạm dừng chiến dịch; nhắn group và gửi dạng chia sẻ chặn lúc lưu). Mục 4.3 (công tắc) và mục 8 đã hết hiệu lực.

Đã code (chưa merge):

- akaAgent: `src/shared/personName.ts` (+ bản chép engine), bộ điền `campaignContentTemplate.ts`, bộ kiểm cú pháp, form Desktop, bot từ khoá / bot sự kiện, Facebook; `SEND_EXCLUSION_RUNNER_VERSION` = 2. [V718](../migrations/migration_v718_name_tokens_runner_guard.sql) (chưa apply; DDL nên apply ngoài giờ làm việc): thân hàm kiểm lúc nhận lượt (dựng trên V666) tạm dừng chiến dịch có biến tên khi bộ chạy < 2, câu cho Desktop và cho Zalo Server khác nhau; bot sự kiện / bot từ khoá với bộ chạy cũ thì DB đổi `#{FIRST_NAME}` thành `#{FULL_NAME}` và bỏ `#{LAST_NAME}` / `#{MIDDLE_NAME}` (không dừng bot). Kiểm `bash scripts/name-personalization/v718-smoke.sh` (PG16, 13 PASS), `node scripts/name-personalization/*-smoke.cjs`.
- akaAgentWebApp: campaign-core (bộ điền, `personName.ts`, xem trước người nhận, menu cá nhân hoá nhóm "Tên, Họ, Tên đệm"), form Web / iOS, SMS và gọi tự động (API điền lúc lưu), bot sự kiện, Quy trình.
- ChatApi: chép lõi engine + `runtime-protocol` (bộ điền, `personName.ts`, phiên bản bộ chạy 2). Bộ cũ ChatApi trên Fly cố ý KHÔNG báo phiên bản 2 (báo ≥ 1 là bỏ qua chặn loại trừ gửi của V666), nên chiến dịch có biến tên chạy bộ cũ trên Fly sẽ bị tạm dừng.

Thứ tự đưa lên: apply V718 (ngoài giờ) → deploy ChatApi (`worker`) và API / Web → phát hành Desktop / App Server → iOS.

## 1. Kết luận ngắn

- Thêm ba biến `#{FIRST_NAME}` (Tên), `#{LAST_NAME}` (Họ), `#{MIDDLE_NAME}` (Tên đệm). Tách tên bằng một hàm dùng chung `splitPersonName`, đặt trong bộ điền biến `renderCampaignTemplateText`, nên mọi nơi đang dùng bộ điền đó (Zalo, email, SMS / gọi lúc lưu, lời mời kết bạn, tên gợi nhớ) có biến mới cùng lúc.
- Tên không tách được thì Tên = cả tên (đúng như hôm nay khách gõ `#{FULL_NAME}`), Họ và Tên đệm để trống và bỏ một dấu cách thừa bên cạnh. Không bao giờ ra tin rỗng tên vì tách hỏng.
- Bản thử trên 9.000 tên Zalo + 6.000 tên trong file: tách được khoảng 60% tên, trong số đó sai rõ ràng khoảng 2% (≈ 1% tổng số tên). Tên còn lại giữ nguyên cả tên.
- App cũ để nguyên chữ biến lạ trong tin. Chặn bằng cách nâng phiên bản bộ chạy trong `private.aka_agent_send_exclusion_claim_check` (V666, cả hai hàm nhận lượt đã gọi): nội dung có biến mới mà bộ chạy báo phiên bản < 2 thì tạm dừng chiến dịch kèm câu "cập nhật akaAgent". Thêm công tắc `campaign.name_tokens` để mở dần.
- Đợt 1 chỉ cho Zalo nhắn 1-1, email, SMS, gọi tự động, lời mời kết bạn, tên gợi nhớ. Nhắn group, gửi dạng chia sẻ, Facebook, bot từ khoá, bot sự kiện, Quy trình để đợt 2.

## 2. Biến, nguồn tên, kênh áp dụng

### 2.1 Tên biến

| Biến | Nghĩa | Ví dụ "Nguyễn Văn An" | Ví dụ "Lan Trần" | Ví dụ "Shop Hoa Tươi 24h" |
|---|---|---|---|---|
| `#{FIRST_NAME}` | Tên | An | Lan | Shop Hoa Tươi 24h |
| `#{LAST_NAME}` | Họ | Nguyễn | Trần | (trống) |
| `#{MIDDLE_NAME}` | Tên đệm | Văn | (trống) | (trống) |

Viết hoa, theo đúng kiểu `#{FULL_NAME}` (bộ điền phân biệt hoa thường). Không thêm biến "Họ và tên đệm" gộp ở đợt 1 (câu hỏi Q1).

### 2.2 Nguồn tên theo loại chiến dịch

Bộ điền hôm nay nhận `target.displayName`, `target.originalName`, `inputData.name`:

- `zaloTargetFromFoundUser` (tra SĐT): displayName = tên gợi nhớ hoặc tên Zalo; originalName = tên Zalo thật ([common.ts](../packages/campaign-engine/src/zalo/common.ts)).
- `zaloTargetFromInput` (theo UID): displayName = `input.name` hoặc UID; originalName từ `input.originalName` / `zaloName`.
- `mergeZaloProfileTarget` ghi đè cả hai bằng hồ sơ Zalo khi đọc được hồ sơ.

Đề xuất nguồn để tách (câu hỏi Q2):

| Loại chiến dịch | Thứ tự lấy tên |
|---|---|
| Zalo theo SĐT (`zalo_message_phone`), email, SMS, gọi | tên khách nhập trong file (`input.name`) → tên Zalo thật → tên hiển thị |
| Zalo theo UID (bạn bè, sinh nhật, thành viên nhóm, group thời gian thực, khách cũ, đề xuất) | tên Zalo thật (`originalName`) → tên hiển thị → `input.name` |

Lý do: file của khách thường đã đúng tên người mua (khách tự gõ); với UID thì tên trong data thường là tên quét được, còn tên gợi nhớ (`displayName`) là tên người gửi tự đặt (có thể "Chị Lan khách sỉ"). Đo: chỉ 1,9% dòng `zalo_users` có tên hiển thị khác tên Zalo, nên với UID chọn nguồn nào cũng gần như nhau.

Cần thêm một tuỳ chọn `nameSource` truyền vào bộ điền (`'input_first' | 'zalo_first'`); mặc định theo bảng trên, người gọi tự đặt theo loại chiến dịch.

### 2.3 Kênh và ô áp dụng

| Nơi | Đợt 1 | Ghi chú |
|---|---|---|
| Zalo nhắn 1-1 (SĐT, UID) | có | qua `renderZaloTemplateText` |
| Lời mời kết bạn Zalo | có | vẫn cắt 150 ký tự; tách tên làm tin ngắn đi |
| Tên gợi nhớ (đổi alias), tên tag | có | vẫn cắt 50 ký tự |
| Email | có | email đang trả FULL_NAME / ORIGINAL_NAME rỗng; biến mới đọc `input.name` |
| SMS, gọi tự động | có | nội dung dựng lúc lưu (Desktop `smsContent.ts`, Web `smsRecipientContent.ts`, API `aka-agent-control.sms.ts`, `aka-agent-voice.content.ts`) |
| Nhắn group | chặn lúc lưu | FULL_NAME là tên group, tách tên group vô nghĩa |
| Gửi dạng chia sẻ | chặn lúc lưu | hôm nay không điền biến nào (`token_unsupported_here`) |
| Facebook | chặn lúc lưu (đợt 2) | chỉ điền `FULL_NAME` ở [campaignScheduler.ts:20069](../src/main/services/campaignScheduler.ts) |
| Bot từ khoá, bot sự kiện | đợt 2 | quy tắc tạo trên app mới sẽ được Desktop cũ điền: cần chặn riêng |
| Quy trình (journey) | đợt 2 | `journey-core/templates.ts` |

## 3. Hàm tách tên

### 3.1 Quy tắc (theo thứ tự)

1. **Làm sạch:** bỏ phần trong ngoặc, cắt ở ` - | – — _ /`; chỉ giữ chữ, số, dấu cách, `'.?`; tên viết hoa hết / thường hết đổi về hoa chữ đầu (vi-VN).
2. **Giữ nguyên cả tên** khi có: chữ số; dấu `?` (file hỏng dấu); chữ không phải Latin; từ kinh doanh (shop, spa, bđs, cty, tnhh, kế toán, truyền thông, realtor…); hơn 5 từ; một chữ cái lẻ (trừ "Y", "Ý").
3. **Bỏ đuôi gắn thêm:** hn, hcm, sg, dn, hp, ct, agent, sale(s), ceo, manager, admin, official, tv, vip.
4. **Bỏ danh xưng đầu:** ông, bà, cô, chú, bác, mr, ms, mrs, dr, a., c., e., kh, sếp, thầy (không bỏ nếu từ sau là một chữ cái). **Không** bỏ "Anh", "Chị", "Em" vì đó có thể là tên ("Anh Đào").
5. **Một từ:** Tên = từ đó.
6. **Họ kép:** Tôn Thất, Tôn Nữ, Âu Dương.
7. **Họ đứng cuối (xét trước):** tối đa 3 từ, từ cuối là họ phổ biến (Nguyễn, Trần, Lê, Phạm, Huỳnh, Phan, Vũ, Võ, Đặng, Bùi, Đỗ, Ngô, Trương, Đinh, Đoàn, Trịnh) và từ đầu không phải họ phổ biến. Hai từ: Tên = từ đầu. Ba từ có Văn / Thị ở giữa: kiểu Tây, Tên = từ đầu. Ba từ còn lại: Tên = từ giữa ("Ngọc Ánh Phạm" → Ánh).
8. **Họ đứng đầu:** từ đầu thuộc danh sách ~100 họ. Họ yếu (Mai, Hoàng, Lâm, Kim, Hà, Châu, Thái, Quang, Phương, Hoa, Sơn…) chỉ nhận khi tên từ 3 từ. Mọi từ phải là âm tiết tiếng Việt hợp lệ (so trên chữ đã bỏ dấu), không thì giữ nguyên cả tên. Họ = từ đầu, Tên = từ cuối, Tên đệm = phần giữa.
9. **So họ có dấu khi tên có dấu**, để "Hương Nguyên" không bị coi là họ Nguyễn; tên không dấu thì so không dấu.
10. **Còn lại:** Tên = cả tên đã làm sạch, Họ / Tên đệm trống.

Hàm trả `{ first, last, middle, kind }` với `kind` ∈ `surname_first | surname_last | single | no_surname | kept_whole` để màn xem trước giải thích được vì sao.

### 3.2 Số đo (bản thử, chỉ đọc)

Mẫu: 9.000 cặp (tên Zalo, tên hiển thị) lấy ngẫu nhiên từ `zalo_users`; 6.000 tên ở 10 khoảng id của `auto_campaign_input_data` (51 chiến dịch).

| Nhóm | Tên Zalo | Tên trong file |
|---|---|---|
| Họ đứng đầu | 30,4% | 30,4% |
| Họ đứng cuối | 11,7% | 11,3% |
| Một từ | 17,6% | 15,2% |
| Không thấy họ (Tên = cả tên) | 36,0% | 32,3% |
| Giữ nguyên (kinh doanh, viết tắt, quá dài, nước ngoài, có số) | ~4,3% | ~10,8% |

Đọc tay 3 vòng, vòng cuối: sai rõ 2 / 120 tên họ đứng đầu (~1,7%), ~1 / 60 tên họ đứng cuối. Ước tính sai ~2% trong số tên tách được, ~1% tổng số tên. Tên không tách được ra cả tên như hôm nay, không tệ hơn.

Lỗi còn biết:
- Tên ghép hai âm tiết: "Tuấn Anh", "Lan Anh", "Mai Anh" ra Tên = "Anh" (2,4% số tên tách được có Tên = "Anh"). Câu hỏi Q3.
- Tên Hàn / Hoa viết Latin, chữ kinh doanh mà âm tiết hợp lệ ("Tích Cực"), cặp hai họ khó đoán thứ tự.

### 3.3 Khách xem trước và sửa

- **Xem trước từng người nhận:** thêm cột "Tên / Họ / Tên đệm" trong bảng người nhận xem trước (Web `recipientPreview.ts`, Desktop `CampaignContentPreviewTab.tsx`), và đánh dấu dòng "giữ nguyên cả tên" để khách thấy chỗ cần sửa.
- **Sửa:** đợt 1 không có ô sửa từng người. Đề xuất đợt 2: cột "Tên gọi" trong file tải lên (`input.firstName`), có thì dùng thẳng, không tách (câu hỏi Q6).

## 4. Chặn app cũ và mở dần

### 4.1 Vì sao phải chặn

Bộ điền để nguyên biến lạ, nên Desktop / App Server cũ sẽ gửi chữ `#{FIRST_NAME}` cho khách. Bộ kiểm cú pháp chặn biến lạ ở đường lưu chỉ từ Desktop 10.6.0, chỉ chặn được lúc lưu chứ không chặn được máy cũ chạy chiến dịch do máy mới / Web tạo.

### 4.2 Cách chặn

- Nâng `SEND_EXCLUSION_RUNNER_VERSION` 1 → 2 ([campaignSendExclusion.ts:30](../src/shared/campaignSendExclusion.ts), engine `zalo/sendExclusionRules.ts:30`, ChatApi `runtime-protocol/src/campaignSendExclusion.ts:30`). Version 2 = "điền được biến tên".
- Migration thay `private.aka_agent_send_exclusion_claim_check` (V666): hôm nay runner ≥ 1 thì trả NULL ngay. Bản mới: runner ≥ 1 mới bỏ qua phần loại trừ gửi như cũ; runner < 2 thì kiểm `content` + `extra_settings::text` có `#\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\}` không, có thì tạm dừng chiến dịch kèm "akaAgent trên máy này là bản cũ nên chưa điền được Tên / Họ / Tên đệm. Hãy cập nhật akaAgent rồi bấm Tiếp tục." (câu chờ anh duyệt). Dựng trên thân V666 production, kiểm md5 trước / sau.
- **Bộ cũ ChatApi trên Fly** gọi `aka_agent_claim_campaign_runtime_v2` bằng SQL trực tiếp, không có header, nên bị coi là runner rỗng. Hôm nay vậy là đúng (bộ cũ Fly chưa có biến mới). Khi sửa bộ cũ Fly thì phải báo phiên bản: đặt `set_config('request.headers', '{"x-aka-send-exclusion-runner":"2"}', true)` trong cùng giao dịch trước khi gọi claim (`packages/database/src/campaignRuntimeRepository.ts:1544`).
- SMS / gọi: nội dung dựng sẵn lúc lưu, máy cũ chỉ gửi chuỗi đã dựng, không cần chặn. Nhưng Web / Desktop cũ lưu thì bộ kiểm cú pháp cũ từ chối biến lạ: chấp nhận.

### 4.3 Công tắc

`auto_system_settings` `campaign.name_tokens` = `{"audience":"off"|"admin_akabiz"|"all"}`. Chỉ ẩn / hiện biến trong menu cá nhân hoá và bộ kiểm cú pháp ở form. Bộ chạy không đọc công tắc (đã có biến thì luôn điền). Thiếu dòng = off.

## 5. Chỗ phải sửa

### 5.1 Lõi dùng chung (nguồn ở WebApp `packages/campaign-core`, chép nguyên văn)

- File mới `personName.ts` (`splitPersonName`, danh sách họ, regex âm tiết). Chép sang akaAgent `src/shared/personName.ts`, engine `packages/campaign-engine/src/content/personName.ts`, ChatApi engine + `runtime-protocol`. Thêm vào bài kiểm md5 như các file chép hiện có.
- `campaignContentTemplate.ts`: WebApp `campaign-core/src/campaignContentTemplate.ts:53`; bản chép akaAgent `src/shared/campaignContentTemplate.ts`, engine `content/campaignContentTemplate.ts`, ChatApi `runtime-protocol/src/campaignContentTemplate.ts`. Thêm ba biến, tuỳ chọn `nameSource`, bỏ dấu cách thừa khi biến rỗng.
- `contentSyntax.ts`: WebApp `:96`; Desktop `src/shared/contentSyntax.ts:95` (`SIMPLE_TOKENS`), `:106` (`NAME_TOKENS`), `:108` (`FACEBOOK_TOKEN`), `:482`, `:640`, `:657`, `:679`, `:843`, `:1258`, `:1261`. Biến mới: được dùng ở kênh đợt 1, `token_unsupported_here` ở group / chia sẻ / Facebook, tính độ dài 0 ký tự như biến data.

### 5.2 akaAgent

- Engine: `zalo/common.ts:145` (`renderZaloTemplateText`), `messagePhone.ts:759`, `:762`, `:866` (lời mời, `FRIEND_REQUEST_MAX_LENGTH`), `auxiliary.ts:191` (alias / tag), `smsPush.ts:119`, `validation.ts:120-122` (bảng biến theo cột data, CFG13), `eventBot/index.ts:73-77`, `:98` (đợt 2).
- Bộ chạy cũ: [campaignScheduler.ts:17692](../src/main/services/campaignScheduler.ts) (`renderZaloTemplateText`), `:20069-20074` (Facebook, đợt 2).
- `src/shared/smsContent.ts:151`, `src/shared/keywordBot.ts:623` (đợt 2).
- Giao diện: `CampaignFormModal.tsx:1190`, `:9730`, `:9809-9821`, `:16166`; `CampaignAgentFormModal.tsx:1135`, `:9634`, `:9713-9725`, `:16070`; `ContentTemplateWorkspace.tsx:148-170`; `ContentPreviewModal.tsx:61-63`, `:110`; `CampaignContentPreviewTab.tsx:126`; `KeywordBotRulesTab.tsx:321` (đợt 2).
- Phiên bản bộ chạy: `campaignSendExclusion.ts:30`, engine `sendExclusionRules.ts:30`.
- Migration mới thay claim check + công tắc.

### 5.3 akaAgentWebApp

- `campaign-core`: `contentPreview.ts:12-14`, `:49`; `recipientPreview.ts:179-199`, `:414-419`, `:723-798`; `contentComposer.ts:38-91`; `personalizationRules.ts:6` (`ZALO_PROFILE_TOKEN_ACTIONS`); `campaignFormLogic.ts:197`; `smsRecipientContent.ts:93`.
- API: `aka-agent-control.sms.ts:186`, `aka-agent-voice.content.ts:67`; AI viết nội dung `control-api/src/campaignContentAgent.ts`, `contentAgentSession.ts` (dạy AI biết biến mới).
- Web: `CampaignPersonalizationDropdown.tsx:110-113`, `EventBotMessageEditor.tsx` (đợt 2). iOS: `TokenText.tsx:4-6`.
- `journey-core/templates.ts` (đợt 2).

### 5.4 akaAgentChatApi

- Chép lõi engine (`scripts/sync-campaign-engine.cjs`) + `runtime-protocol` (`campaignContentTemplate.ts`, `personName.ts`, `campaignSendExclusion.ts`).
- Bộ cũ Fly: `apps/system-worker/src/campaignContent.ts:320`; báo phiên bản ở `campaignRuntimeRepository.ts:1544` (mục 4.2).
- Bot sự kiện Chat: `chat-domain/src/chatbotEvent.ts:725` (đợt 2).

### 5.5 Giữ các bản chép khớp

Nguồn duy nhất là WebApp `campaign-core`. Mỗi repo thêm `personName.ts` vào bài kiểm md5 hiện có (như `contentSyntax.ts`, `campaignContentTemplate.ts`). Sửa luật tách tên: sửa WebApp → chép → chạy bộ ca tên ở mục 6 trên cả ba repo.

## 6. Kiểm thử

- **Bộ ca tên** (`scripts/name-personalization/cases.json`, tên bịa): ~300 ca theo từng quy tắc mục 3.1, cả ca bẫy ("Anh Đào", "Hương Nguyên", "Phú Lộc Phan", tên có `?`, tên kinh doanh). Chạy cùng file trên cả ba repo.
- **Đo trên dữ liệu thật, chỉ đọc**: script lấy mẫu ngẫu nhiên mới mỗi lần, in bảng mục 3.2 và 100 mẫu để đọc tay; mẫu để ngoài repo. Ngưỡng: sai rõ ≤ 3% trong tên tách được.
- **Bộ điền**: mọi ô (tin, lời mời, alias, email, SMS) × mọi nguồn tên × biến rỗng (không thừa dấu cách, không dòng trống).
- **Bộ kiểm cú pháp**: biến mới bị chặn đúng ở group / chia sẻ / Facebook, được phép ở kênh đợt 1, công tắc off thì ẩn.
- **Chặn app cũ**: PG cục bộ chạy migration mới trên thân V666 production; ca runner NULL / 1 / 2 × có / không biến × loại trừ gửi cũ / mới (không đổi hành vi V666). Dựng Desktop 10.9.0 / 11.2.0 từ commit phát hành (như `campaign-parallel-run-desktop-runner-smoke.cjs`) chạy chiến dịch có biến mới: phải tạm dừng, không gửi chữ biến.
- **Giao diện**: chọn biến trong menu, xem trước từng người nhận, cảnh báo dòng "giữ nguyên cả tên".

## 7. Thứ tự làm và đưa lên

1. WebApp `campaign-core`: `personName.ts`, bộ điền, bộ kiểm cú pháp, xem trước. Bộ ca tên.
2. Chép sang akaAgent (shared + engine) và ChatApi; nâng phiên bản bộ chạy lên 2.
3. Migration claim check + công tắc (off). **Apply ngoài giờ làm việc** (CREATE OR REPLACE FUNCTION làm PostgREST nạp lại schema).
4. Deploy ChatApi `worker` (engine Fly điền biến), sau đó `api` nếu đổi bộ cũ.
5. Build + cài App Server.
6. Deploy API / Web.
7. Phát hành Desktop.
8. Công tắc `admin_akabiz`, thử thật trên tổ chức 1 (Zalo SĐT, UID, email, SMS, lời mời, alias).
9. Công tắc `all`. Phát hành iOS sau.
10. Đợt 2: Facebook, bot từ khoá, bot sự kiện, Quy trình, cột "Tên gọi".

Công tắc chỉ bật sau khi bước 3–7 xong, nên khách chưa thể tạo nội dung có biến mới trước lúc mọi nơi chạy đã điền được; claim check là lưới đỡ cho máy chưa cập nhật.

## 8. Câu cần anh quyết

- **Q1.** Chỉ ba biến Tên / Họ / Tên đệm, hay thêm biến gộp "Họ và tên đệm"?
- **Q2.** Nguồn tên theo bảng mục 2.2 (SĐT / email / SMS ưu tiên tên trong file, UID ưu tiên tên Zalo thật) có đúng ý anh không?
- **Q3.** Tên ghép như "Tuấn Anh", "Lan Anh": giữ cả hai âm tiết khi âm cuối là "Anh" (sẽ ra "Tuấn Anh"), hay chỉ lấy âm cuối ("Anh") như hôm nay?
- **Q4.** Máy cũ gặp chiến dịch có biến mới: tạm dừng chiến dịch (đề xuất), hay bỏ qua data đó?
- **Q5.** Facebook và hai bot để đợt 2 được không?
- **Q6.** Có làm ô sửa tên từng người / cột "Tên gọi" trong file ở đợt 2 không?
- **Q7.** Mở công tắc: admin akaBiz thử trước rồi mới mọi khách (đề xuất), hay mở luôn?

## 9. Giới hạn

- Tách tên dựa trên quy tắc, không chắc 100%: ~1% tổng số tên sẽ sai phần Tên. Tên lạ / kinh doanh luôn ra cả tên.
- Không đoán được giới tính từ tên mới (vẫn dùng `#{SEX{...}}` như hôm nay).
- Tên Zalo người dùng tự đặt (biệt danh, có emoji) sẽ ra cả tên.
- Máy Desktop < 9.6.0 (không báo phiên bản bộ chạy) và bộ cũ ChatApi chưa sửa sẽ luôn bị tạm dừng nếu chiến dịch có biến mới.
