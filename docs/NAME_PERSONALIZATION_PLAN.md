# Cá nhân hoá nội dung theo Tên, Họ, Tên đệm: phương án

04/12/2026. Anh đã chốt (mục 0) và cho code; code trên nhánh `claude/name-personalization` ở cả ba repo, đã merge 04/12/2026 theo yêu cầu ("Pr và mege"): akaAgent `dev_3` qua [#924](https://github.com/aligoinc/akaAgent/pull/924), WebApp `dev_1` qua [aligoinc/akaAgentWebApp#378](https://github.com/aligoinc/akaAgentWebApp/pull/378), ChatApi `dev` qua [aligoinc/akaAgentChatApi#237](https://github.com/aligoinc/akaAgentChatApi/pull/237). V718 đã apply akachat 20:42:04 VN 04/12/2026 ([biên nhận](../migrations/snapshots/name-tokens-v718/apply-receipt.json)). Chưa deploy / build. Đọc code ở akaAgent `dev_3` (`15bac33`), akaAgentWebApp `dev_1` (`eae0278`), akaAgentChatApi `dev` (`fba3f1e`). Số đo lấy từ production bằng câu chỉ đọc; mẫu tên không vào repo. Mọi tên ví dụ trong tài liệu là tên bịa.

Khách phàn nàn tin ra "Chào anh Nguyễn Văn An" thay vì "Chào anh An". Hôm nay chỉ có biến cả tên (`#{FULL_NAME}`, `#{ORIGINAL_NAME}`, `#{INPUT_FULLNAME}`), không có cách lấy riêng phần tên. Tài liệu này nối tiếp `docs/ZALO_VIDEO_UID_GROUP_NAME_PLAN.md` mục 4 và `docs/ZALO_MEDIA_NAME_EXCEL_PLAN_V2.md` mục 3; anh đã chọn hướng biến mới.

## 0. Anh đã chốt và tình trạng (04/12/2026)

Anh chốt: làm luôn Facebook và hai bot (bot từ khoá, bot sự kiện) trong đợt 1; không có ô sửa tên từng người / cột "Tên gọi" (Q6); không công tắc, bật cho mọi khách (Q7); tên ghép "… Anh" lấy 2 chữ ("Tuấn Anh", Q3); còn lại theo đề xuất (ba biến; nguồn tên theo bảng 2.2; máy cũ tạm dừng chiến dịch; nhắn group và gửi dạng chia sẻ chặn lúc lưu). Công tắc `campaign.name_tokens` không làm (mục 4.3 cũ đã bỏ).

Đã code, đã merge (PR ở đầu tài liệu):

- akaAgent: `src/shared/personName.ts` (nguồn; bản chép engine), bộ điền `campaignContentTemplate.ts`, bộ kiểm cú pháp, form Desktop, bot từ khoá / bot sự kiện, Facebook (nhận cả biến viết thường / có dấu cách như `#{FULL_NAME}`); `SEND_EXCLUSION_RUNNER_VERSION` = 2. [V718](../migrations/migration_v718_name_tokens_runner_guard.sql) (đã apply 20:42:04 VN 04/12/2026, sổ `20261204134204`), mục 4.2.
- akaAgentWebApp: campaign-core (bộ điền, `personName.ts`, xem trước người nhận, menu cá nhân hoá nhóm "Tên, Họ, Tên đệm"), form Web / iOS, SMS và gọi tự động (API điền lúc lưu), bot sự kiện, Quy trình, AI viết nội dung.
- ChatApi: chép lõi engine + `runtime-protocol` (bộ điền, `personName.ts`, phiên bản bộ chạy 2), bot Chat. Bộ cũ ChatApi trên Fly cố ý KHÔNG báo phiên bản 2 (báo ≥ 1 là bỏ qua chặn loại trừ gửi của V666), nên chiến dịch có biến tên chạy bộ cũ trên Fly sẽ bị tạm dừng.

Kiểm thử lặp theo yêu cầu ("Kiểm thử và cải tiến … ít nhất 3 vòng không còn vấn đề gì cả"), mục 6.2: 55 vòng, vòng 53–55 sạch liền, mỗi vòng ~10.000 tên thật mới lấy chỉ đọc + 5.000 tên tạo sinh có đáp án + 1.250 dữ liệu sai cố ý, so với bộ đọc độc lập và 5 bản chép; V718 có bộ thử ngẫu nhiên riêng trên PG16 (mục 6.3). Kiểm: `node scripts/name-personalization/smoke.cjs`, `bash scripts/name-personalization/v718-smoke.sh` (16 PASS), `node scripts/name-personalization/v718-fuzz.cjs`, `node scripts/name-personalization/fuzz-loop.cjs`.

Thứ tự đưa lên: mục 7.

## 1. Kết luận ngắn

- Thêm ba biến `#{FIRST_NAME}` (Tên), `#{LAST_NAME}` (Họ), `#{MIDDLE_NAME}` (Tên đệm). Tách tên bằng một hàm dùng chung `splitPersonName`, đặt trong bộ điền biến `renderCampaignTemplateText`, nên mọi nơi đang dùng bộ điền đó (Zalo, email, SMS / gọi lúc lưu, lời mời kết bạn, tên gợi nhớ, bot, Quy trình) có biến mới cùng lúc.
- Tên không tách được thì Tên = cả tên đã làm sạch (như hôm nay khách gõ `#{FULL_NAME}`), Họ và Tên đệm để trống và bỏ một dấu cách thừa bên cạnh. Không bao giờ ra tin rỗng tên vì tách hỏng; tên giữ chỗ (SĐT, email, "Khách hàng 05872", "Người dùng Facebook") ra Tên trống như biến tên hôm nay khi data không có tên.
- Sau kiểm thử lặp, tên thật chia: họ đứng đầu ~25–29%, họ đứng cuối ~9–11%, một từ ~9–15%, không thấy họ (Tên = cả tên) ~28–37%, giữ nguyên (kinh doanh, viết tắt, có số, quá dài…) ~8% tên Zalo / ~24% tên trong file + danh bạ (mục 3.2). Lỗi còn lại là các loại ở mục 9.
- App cũ để nguyên chữ biến lạ trong tin. Chặn bằng phiên bản bộ chạy (V718, mục 4.2): chiến dịch có biến tên mà bộ chạy báo phiên bản < 2 thì tạm dừng kèm câu "cập nhật akaAgent"; bot với bộ chạy cũ được đổi `#{FIRST_NAME}` thành `#{FULL_NAME}`.
- Nhắn group và gửi dạng chia sẻ chặn biến tên lúc lưu (tên group không phải tên người; gửi chia sẻ không điền biến).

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

| Nơi | Biến tên | Ghi chú |
|---|---|---|
| Zalo nhắn 1-1 (SĐT, UID) | có | qua `renderZaloTemplateText` |
| Lời mời kết bạn Zalo | có | vẫn cắt 150 ký tự |
| Tên gợi nhớ (đổi alias), tên tag | có | vẫn cắt 50 ký tự |
| Email | có | biến mới đọc `input.name` |
| SMS, gọi tự động | có | nội dung dựng lúc lưu (Desktop `smsContent.ts`, Web `smsRecipientContent.ts`, API `aka-agent-control.sms.ts`, `aka-agent-voice.content.ts`) |
| Facebook | có | nhận cả biến viết thường / có dấu cách (`#{ first_name }`) như `#{FULL_NAME}`. Nhắn tin (bạn bè, UID, hộp thư Page) lấy tên người nhận; đăng bài / comment lấy tên của dòng data (nhóm, bài) nên tách tên vô nghĩa, giao diện không có nút (mục 2.4) |
| Bot từ khoá, bot sự kiện, bot Chat | có | bộ chạy cũ nhận tin đã đổi sang `#{FULL_NAME}` (mục 4.2) |
| Quy trình (journey) | có | `journey-core/templates.ts` |
| Nhắn group | chặn lúc lưu | `#{FULL_NAME}` là tên group, tách tên group vô nghĩa |
| Gửi dạng chia sẻ | chặn lúc lưu | hôm nay không điền biến nào (`token_unsupported_here`) |

### 2.4 Nút chèn biến trên giao diện (bổ sung 04/12/2026)

| Ô soạn | Desktop | Web | iOS |
|---|---|---|---|
| Form chiến dịch: nội dung, mục nâng cao | menu cá nhân hoá (form thường + Agent) | menu "Cá nhân hóa" | nhóm "Tên, Họ, Tên đệm" + nút Tên ở dải chèn nhanh |
| Lời mời kết bạn, mẫu tên gợi nhớ, SMS gửi kèm | menu cá nhân hoá | menu "Cá nhân hóa" | `NameTokenField`: Họ tên, Tên, Họ, Tên đệm (+ SĐT ở tên gợi nhớ chiến dịch theo SĐT) |
| Mẫu nội dung | kênh Zalo, SMS, tin nhắn Facebook | kênh Zalo, SMS, tin nhắn Facebook | bảng "Thông tin khác" (Zalo, SMS) |
| Bot từ khoá Facebook | Họ tên, Tên, Họ, Tên đệm | (chỉ Desktop) | (không có) |
| Bot sự kiện | trang Web nhúng | Họ tên, Tên, Họ, Tên đệm | (không có) |
| Quy trình | trang Web nhúng | Họ tên, Tên, Họ, Tên đệm | (không có) |
| Form Facebook (đăng bài, comment) | không có nút | không có nút, gợi ý chỉ `#{FULL_NAME}` | không có nút, gợi ý chỉ `#{FULL_NAME}` |

Nhắn group và gửi dạng chia sẻ không có ba nút (mục 2.3). Kiểm: Desktop `CONTENT_TEMPLATE_UI_CHROMIUM=/opt/pw-browsers/chromium node scripts/name-personalization/run-content-template-tokens-ui-smoke.cjs` (5 kênh, bấm thật; bản trước 04/12 hỏng ở kênh Đăng bài Facebook), `scripts/keyword-bot/run-keyword-bot-ui-smoke.cjs`; Web `apps/web/src/test/nameTokenInserts.test.tsx`, `TemplatesPage.test.tsx`; iOS `NameTokenField.test.tsx`, `TokenText.test.ts`, `TokenInput.test.tsx`. Mẫu nội dung kênh đăng bài / comment Facebook giữ nút Tên khách như cũ, không có Tên / Họ / Tên đệm.

## 3. Hàm tách tên

### 3.1 Quy tắc

Luật chi tiết và ví dụ nằm ở chú thích của [personName.ts](../src/shared/personName.ts) (nguồn duy nhất); bộ ca ở `scripts/name-personalization/cases.json`. Tóm tắt theo thứ tự xét:

1. **Làm sạch:** bỏ ký tự ẩn, link / email, phần trong ngoặc; Ð / ð gõ thay Đ / đ đổi về Đ / đ; cắt ở dấu phân cách (` - | – — _ /`, `|`, `,`, `;`) và lấy đoạn đầu có chữ, bỏ qua đoạn chỉ có danh xưng / chức danh ("A - Thanh Hằng"); chỉ giữ chữ / số / dấu cách / `'.?`; chữ viết thường hết / HOA hết đổi về hoa chữ đầu.
2. **Tên giữ chỗ** (SĐT, số, email, link, "Khách hàng 05872", "Người dùng Facebook", "Tài khoản bị khóa"): Tên trống.
3. **Giữ nguyên cả tên** khi có chữ số, dấu `?`, chữ không phải Latin, từ / cụm kinh doanh (shop, spa, bđs, cty, nhà đất, cho thuê, visa…), hơn 5 từ, chữ viết tắt không có nguyên âm, danh xưng đứng giữa tên ("… Chị …"), có tên tỉnh ở cuối mà phần trước không ra tên người.
4. **Bỏ ở hai đầu, lặp tới khi không đổi:** đuôi gắn thêm (hn, hcm, sale, ceo, vip…), danh xưng đầu (ông, bà, cô, chú, mr, a., c., sếp… nhưng không bỏ "Anh", "Chị", "Em" vì có thể là tên), chức danh nghề ở đầu / cuối ("Bác Sĩ Thanh", "Lan Giáo Viên"; chức danh có dấu trùng tên thì không bỏ), số ở cuối, tên tỉnh / thành phố ở cuối khi phần trước ra tên người ("Hùng Đà Nẵng" → Hùng), ghi chú sau chữ "Mẹ".
5. **Chữ cuối kéo dài** ("Yếnn", "Túuu"): tách bản đã bỏ chữ lặp, chỉ nhận khi ra tên có họ.
6. **Một từ:** Tên = từ đó.
7. **Thứ tự Việt (họ đứng đầu):** từ đầu thuộc ~100 họ; họ yếu (Mai, Hoàng, Lâm, Kim, Hà, Châu…) chỉ nhận khi tên từ 3 từ; họ kép (Tôn Nữ, Tôn Thất, Âu Dương); họ viết tắt ("Ng"); "Văn" / "Thị" chỉ đứng ngay sau họ nên chữ trước chúng là họ dù không có trong danh sách. Họ = từ đầu, Tên = từ cuối, Tên đệm = phần giữa.
8. **Thứ tự Tây / đảo (họ phổ biến đứng cuối):** "Lan Trần" → Lan; "Ngọc Ánh Phạm" → Ánh; "An Văn Nguyễn" → An; tên đứng trước họ + Văn / Thị ("Hiền Trần Thị" → Hiền); tên hai chữ viết trước họ + Văn / Thị ("Ngọc Diệp Nguyễn Thị" → Diệp); Văn / Thị đứng đầu, họ đứng cuối ("Thị Lan Phương Nguyễn" → Phương); tên hai chữ rồi hai họ ("Kim Loan Võ Nguyễn" → Loan); tên gọi + họ tên đầy đủ ("Minh Trần Đức Minh" → Minh); họ ghi thêm ở cuối tên 4 chữ ("Vũ Việt Cường Ngô" → Cường).
9. **Tên ghép "… Anh":** Tên lấy hai chữ ("Tuấn Anh"), trừ khi chữ trước là Văn / Thị đứng ngay sau họ ("Nguyễn Văn Anh" → Anh).
10. **So họ có dấu khi tên có dấu**, để "Hương Nguyên" không bị coi là họ Nguyễn; tên không dấu so không dấu, và với tên không dấu thì bỏ qua các họ trùng tên / tên đệm hay gặp ("Tran" có thể là Trân, "Dinh" có thể là Đình).
11. **Hai họ phổ biến liền nhau** ("Lê Nguyễn") hoặc ba họ: không biết chữ nào là họ, giữ cả tên.
12. **Còn lại:** Tên = cả tên đã làm sạch, Họ / Tên đệm trống.

Hàm trả `{ first, last, middle, kind }` với `kind` ∈ `surname_first | surname_last | single | no_surname | kept_whole | empty` để màn xem trước giải thích được vì sao.

### 3.2 Số đo (chỉ đọc)

Bản thử đầu (trước kiểm thử lặp): 9.000 cặp tên `zalo_users` + 6.000 tên `auto_campaign_input_data`, đọc tay ước sai ~2% trong số tên tách được (~1% tổng số tên).

Sau kiểm thử lặp, đo trên 3 mẫu thật vòng 51–53 (32.000 tên, lấy ngẫu nhiên `tablesample`):

| Nhóm | Tên Zalo (`zalo_users`, `chat_zalo_account_user`) | Tên trong file + danh bạ (`auto_campaign_input_data`, `auto_account_contacts`) |
|---|---|---|
| Họ đứng đầu | 28,5% | 24,7% |
| Họ đứng cuối | 11,2% | 8,6% |
| Một từ | 15,4% | 8,9% |
| Không thấy họ (Tên = cả tên) | 37,1% | 28,0% |
| Giữ nguyên (kinh doanh, viết tắt, có số, quá dài…) | 7,5% | 24,0% |
| Tên giữ chỗ / rỗng (Tên trống) | 0,2% | 5,8% |

Danh bạ có cả tên nhóm / page nên tỉ lệ giữ nguyên cao. Vòng 46–55 đọc tay mọi tên thật mới ở các nhóm dễ sai (họ đứng cuối, chữ giữa là họ, tên 4 chữ trở lên, chữ đầu là họ trùng tên…), ~2.500–3.000 tên mỗi vòng: không gặp lỗi mới ngoài các loại ở mục 9.

### 3.3 Khách xem trước và sửa

- **Xem trước từng người nhận:** thêm cột "Tên / Họ / Tên đệm" trong bảng người nhận xem trước (Web `recipientPreview.ts`, Desktop `CampaignContentPreviewTab.tsx`), và đánh dấu dòng "giữ nguyên cả tên" để khách thấy chỗ cần sửa.
- **Sửa:** không có ô sửa từng người, không cột "Tên gọi" (anh chốt Q6). Khách muốn tên khác thì sửa cột tên trong file.

## 4. Chặn app cũ và mở dần

### 4.1 Vì sao phải chặn

Bộ điền để nguyên biến lạ, nên Desktop / App Server cũ sẽ gửi chữ `#{FIRST_NAME}` cho khách. Bộ kiểm cú pháp chặn biến lạ ở đường lưu chỉ từ Desktop 10.6.0, chỉ chặn được lúc lưu chứ không chặn được máy cũ chạy chiến dịch do máy mới / Web tạo.

### 4.2 Cách chặn (V718)

- Nâng `SEND_EXCLUSION_RUNNER_VERSION` 1 → 2 ([campaignSendExclusion.ts](../src/shared/campaignSendExclusion.ts), engine `zalo/sendExclusionRules.ts`, ChatApi `runtime-protocol/src/campaignSendExclusion.ts`). Version 2 = "điền được biến tên". Bộ chạy báo phiên bản qua header `x-aka-send-exclusion-runner` (Desktop / App Server) hoặc `ctx.sendExclusionRunner` (engine v2); `private.aka_agent_client_runner_version` chỉ nhận chuỗi số 1–3 chữ số sau khi bỏ dấu cách hai đầu, còn lại = 0.
- `private.aka_agent_has_name_tokens` nhận biến tên viết hoa / thường, có dấu cách trong ngoặc (cùng tập dấu cách `\s` của JavaScript), đúng như Facebook điền (`LOOSE_NAME_TOKEN_PATTERN`).
- `private.aka_agent_send_exclusion_claim_check` (dựng trên thân V666, kiểm md5): bộ chạy < 2 nhận lượt chiến dịch có biến tên trong `content` / `extra_settings` thì tạm dừng chiến dịch kèm ghi chú (câu cho Desktop và cho Zalo Server khác nhau); bộ chạy ≥ 1 vẫn bỏ qua phần loại trừ gửi như V666.
- Bot sự kiện (`aka_agent_event_bot_claim_v1`, `aka_agent_desktop_event_bot_claim_v1`) và bot từ khoá (`aka_agent_desktop_keyword_bot`) không tạm dừng: bộ chạy < 2 nhận tin đã đổi `#{FIRST_NAME}` → `#{FULL_NAME}` và bỏ `#{LAST_NAME}` / `#{MIDDLE_NAME}` kèm một dấu cách. Chỉ đổi biến viết đúng vì bot chỉ điền biến viết đúng.
- **Bộ cũ ChatApi trên Fly** gọi claim bằng SQL trực tiếp, không có header, nên bị coi là runner 0 và chiến dịch có biến tên bị tạm dừng. Đúng ý: bộ cũ Fly chưa điền biến mới.
- SMS / gọi: nội dung dựng sẵn lúc lưu, máy cũ chỉ gửi chuỗi đã dựng, không cần chặn.

### 4.3 Công tắc

Không làm (anh chốt Q7: bật cho mọi khách). Menu cá nhân hoá luôn có ba biến.

## 5. Chỗ phải sửa

### 5.1 Lõi dùng chung (nguồn `personName.ts` ở akaAgent `src/shared`, chép nguyên văn)

- File mới `personName.ts` (`splitPersonName`, danh sách họ, regex âm tiết). Chép sang akaAgent `src/shared/personName.ts`, engine `packages/campaign-engine/src/content/personName.ts`, ChatApi engine + `runtime-protocol`. Thêm vào bài kiểm md5 như các file chép hiện có.
- `campaignContentTemplate.ts`: WebApp `campaign-core/src/campaignContentTemplate.ts:53`; bản chép akaAgent `src/shared/campaignContentTemplate.ts`, engine `content/campaignContentTemplate.ts`, ChatApi `runtime-protocol/src/campaignContentTemplate.ts`. Thêm ba biến, tuỳ chọn `nameSource`, bỏ dấu cách thừa khi biến rỗng. Số dòng ở mục 5 là lúc đọc code, đã lệch sau khi sửa.
- `contentSyntax.ts`: WebApp `:96`; Desktop `src/shared/contentSyntax.ts:95` (`SIMPLE_TOKENS`), `:106` (`NAME_TOKENS`), `:108` (`FACEBOOK_TOKEN`), `:482`, `:640`, `:657`, `:679`, `:843`, `:1258`, `:1261`. Biến mới: được dùng ở kênh đợt 1, `token_unsupported_here` ở group / chia sẻ, tính độ dài 0 ký tự như biến data.

### 5.2 akaAgent

- Engine: `zalo/common.ts:145` (`renderZaloTemplateText`), `messagePhone.ts:759`, `:762`, `:866` (lời mời, `FRIEND_REQUEST_MAX_LENGTH`), `auxiliary.ts:191` (alias / tag), `smsPush.ts:119`, `validation.ts:120-122` (bảng biến theo cột data, CFG13), `eventBot/index.ts:73-77`, `:98`.
- Bộ chạy cũ: [campaignScheduler.ts:17692](../src/main/services/campaignScheduler.ts) (`renderZaloTemplateText`), `:20069-20074` (Facebook).
- `src/shared/smsContent.ts:151`, `src/shared/keywordBot.ts:623`.
- Giao diện: `CampaignFormModal.tsx:1190`, `:9730`, `:9809-9821`, `:16166`; `CampaignAgentFormModal.tsx:1135`, `:9634`, `:9713-9725`, `:16070`; `ContentTemplateWorkspace.tsx:148-170`; `ContentPreviewModal.tsx:61-63`, `:110`; `CampaignContentPreviewTab.tsx:126`; `KeywordBotRulesTab.tsx:321-325` (bài kiểm `scripts/keyword-bot/run-keyword-bot-ui-smoke.cjs`).
- Phiên bản bộ chạy: `campaignSendExclusion.ts:30`, engine `sendExclusionRules.ts:30`.
- Migration V718 (mục 4.2).

### 5.3 akaAgentWebApp

- `campaign-core`: `contentPreview.ts:12-14`, `:49`; `recipientPreview.ts:179-199`, `:414-419`, `:723-798`; `contentComposer.ts:38-91`; `personalizationRules.ts:6` (`ZALO_PROFILE_TOKEN_ACTIONS`); `campaignFormLogic.ts:197`; `smsRecipientContent.ts:93`.
- API: `aka-agent-control.sms.ts:186`, `aka-agent-voice.content.ts:67`; AI viết nội dung `control-api/src/campaignContentAgent.ts`, `contentAgentSession.ts` (dạy AI biết biến mới).
- Web: `CampaignPersonalizationDropdown.tsx:110-113`, `TemplatesPage.tsx` (`personalizationAction`), `EventBotMessageEditor.tsx`, `journeys/formControls.tsx` (`PERSONALIZATION_TOKENS`). iOS: `TokenText.tsx:4-6`, `TemplateForm.tsx` (`TOKENS`), `campaign/NameTokenField.tsx` (lời mời kết bạn, tên gợi nhớ, SMS gửi kèm).
- `journey-core/templates.ts`.

### 5.4 akaAgentChatApi

- Chép lõi engine (`scripts/sync-campaign-engine.cjs`) + `runtime-protocol` (`campaignContentTemplate.ts`, `personName.ts`, `campaignSendExclusion.ts`).
- Bộ cũ Fly: `apps/system-worker/src/campaignContent.ts:320`; báo phiên bản ở `campaignRuntimeRepository.ts:1544` (mục 4.2).
- Bot sự kiện Chat: `chat-domain/src/chatbotEvent.ts:725`.

### 5.5 Giữ các bản chép khớp

`personName.ts` có 5 bản giống từng byte: akaAgent `src/shared` (nguồn) và `packages/campaign-engine/src/content`, WebApp `packages/campaign-core/src`, ChatApi `packages/runtime-protocol/src` và `packages/campaign-engine/src/content`. Sửa ở akaAgent rồi chép; bộ thử lặp (nhóm S12, R6) so kết quả của cả 5 bản.

## 6. Kiểm thử

### 6.1 Bộ ca và smoke

- `scripts/name-personalization/cases.json`: bộ ca tên bịa theo từng luật mục 3.1, cả ca bẫy ("Anh Đào", "Hương Nguyên", tên có `?`, tên kinh doanh). `node scripts/name-personalization/smoke.cjs` chạy bộ ca trên bản akaAgent + bộ điền + bộ kiểm cú pháp.
- `bash scripts/name-personalization/v718-smoke.sh` (16 PASS): V718 trên PG16 dựng từ thân production (V666 / V681), apply, gỡ, chạy lại.

### 6.2 Kiểm thử lặp (`fuzz-loop.cjs`)

Chạy: `WEBAPP_REPO=<akaAgentWebApp> CHAT_REPO=<akaAgentChatApi> node scripts/name-personalization/fuzz-loop.cjs --seed N --n 5000 [--real <mẫu tên thật ngoài repo>] [--dump <tệp ngoài repo>]`. Mã thoát 1 khi có ca hỏng.

Mỗi vòng: lấy mẫu tên thật mới bằng câu chỉ đọc (`zalo_users`, `chat_zalo_account_user`, `auto_campaign_input_data`, `auto_account_contacts`, `tablesample … repeatable(<hạt giống mới>)`, ~10.000 tên), chạy hai hạt giống (mỗi hạt 5.000 tên tạo sinh có đáp án, 1.250 dữ liệu sai cố ý, 3.000 tên thật ngẫu nhiên), rồi đọc tay các tên chưa gặp ở vòng trước. Có sửa code hay bộ thử thì vòng đó không tính sạch.

Nhóm kiểm:

- S1–S14 tách tên: khuôn kết quả, không tự thêm chữ, có chữ thì có Tên, phần tên sạch (cách thừa, ký tự ẩn, dấu rời), không tách thì Họ / Tên đệm trống, HOA và thường như nhau, tách lại ra như cũ, thời gian (đo lại khi máy khựng), khớp bộ đọc độc lập viết lại theo luật 3.1, 5 bản chép ra như nhau, tên giữ chỗ ra Tên trống, danh xưng không nằm trong Tên.
- T1 tên tạo sinh đúng đáp án.
- R1–R6 điền biến: không sót biến, không sinh NUL, giá trị và dấu cách khi trống, chọn nguồn tên, các bản chép điền như nhau.
- C0–C3 kiểm cú pháp: group / chia sẻ chặn biến tên, cho lưu thì gửi không sót biến, Web = Desktop.
- P1–P6 đường điền khác: SMS Desktop / Web, bot từ khoá, bot sự kiện, bot Chat, xem trước khớp lúc gửi.
- L1 họ yếu không trùng họ phổ biến khi bỏ dấu.

Ca khớp một giới hạn đã ghi (mục 9) không tính hỏng; bộ thử đánh dấu bằng `base.limit` (27 loại, đều là tên không dấu hoặc thứ tự hiếm).

Kết quả: 55 vòng. Vòng 1–52 tìm và sửa lỗi tách tên (chữ kéo dài, chữ Ð thay Đ, tên không dấu, thứ tự Tây, Văn / Thị đứng đầu, họ ghi lại ở cuối, hai / ba họ liền nhau, chức danh trùng tên, tên giữ chỗ…) và hai lỗi bộ thử (nhận nhầm `@…` là email; đo thời gian dính lúc máy khựng). Vòng 53, 54, 55 sạch liền: không nhóm kiểm nào hỏng ở cả hai hạt giống, đọc tay tên mới chỉ còn các loại ở mục 9. Sau đó typecheck renderer báo regex `TONE_MARKS` dùng cờ `u` (tsconfig.web không đặt target), đã bỏ cờ (các dấu thanh đều trong BMP nên không đổi cách khớp); tách lại 208.129 tên thật khác nhau của cả 54 mẫu bằng bản trước / sau: 0 khác, chạy lại vòng 55 trên 5 bản chép mới vẫn sạch.

### 6.3 V718 (`v718-fuzz.cjs`)

Chạy: `CHAT_REPO=<akaAgentChatApi> node scripts/name-personalization/v718-fuzz.cjs --seed N --n 4000` (PG16 cục bộ, `PGBIN` đổi thư mục). So các hàm V718 với mô hình JS viết riêng: nhận biết biến tên (mẫu lỏng, chép từ app và kiểm khớp), đổi cho bộ chạy cũ, phiên bản bộ chạy từ tham số / header (khoảng trắng, JSON hỏng, số / chuỗi / null), bước nhận lượt và hai bot. Hạt giống 1–4 sạch. Kiểm chính bộ thử bằng `V718_MUTANT=strict|pgspace|nocase|notrim|oldrunner` (thay một hàm bằng bản cố ý sai): cả 5 đều bị bắt.

### 6.4 Chưa kiểm

- Chưa chạy trên Electron / App Server / Fly thật, chưa gửi tin thật.
- Chưa dựng Desktop bản đã phát hành (10.9.0, 11.2.0) chạy chiến dịch có biến mới để xem tạm dừng thật.

## 7. Thứ tự đưa lên

1. Apply V718 **ngoài giờ làm việc** (CREATE OR REPLACE FUNCTION làm PostgREST nạp lại schema). **Đã apply 20:42:04 VN 04/12/2026.** Chiến dịch chưa ai dùng biến mới nên V718 không đổi gì cho tới khi có khách gõ biến.
2. Deploy ChatApi `worker` (engine Fly điền biến, bot Chat) và API / Web (form, xem trước, SMS / gọi lúc lưu, bot sự kiện, Quy trình). Từ đây khách Web gõ được biến; chiến dịch chạy trên Desktop / App Server bản cũ bị V718 tạm dừng với câu "cập nhật akaAgent".
3. Build + cài App Server, phát hành Desktop.
4. Phát hành iOS.

Không có công tắc (anh chốt Q7), nên giữ đúng thứ tự 1 → 2: deploy Web trước V718 thì máy cũ gửi nguyên chữ biến.

## 8. Câu đã chốt

- Q1 Chỉ ba biến Tên / Họ / Tên đệm (theo đề xuất).
- Q2 Nguồn tên theo bảng mục 2.2 (theo đề xuất).
- Q3 Tên ghép "… Anh" lấy 2 chữ ("Tuấn Anh").
- Q4 Máy cũ gặp chiến dịch có biến mới thì tạm dừng chiến dịch (theo đề xuất); bot với bộ chạy cũ đổi `#{FIRST_NAME}` thành `#{FULL_NAME}`.
- Q5 Facebook và hai bot làm luôn trong đợt 1.
- Q6 Không làm ô sửa tên từng người / cột "Tên gọi".
- Q7 Không công tắc, bật cho mọi khách.

## 9. Giới hạn

Tách tên dựa trên luật, không chắc 100%. Các loại sai đã biết, bộ thử ghi là giới hạn (ví dụ đều là tên bịa):

- Cụm kinh doanh / biệt danh không nằm trong danh sách từ kinh doanh (từ vựng mở): "Hoàng Hoa Kiểng Sài Gòn", "Lê Chữ Ký Số" ra một phần cụm làm Tên. Từ kinh doanh viết không dấu trùng tên người (kiểu "hoa tuoi", "co gioi") cũng vậy.
- Địa chỉ trong tên ("Trần Văn Hẻm 12") không nhận ra.
- Tên chỉ có hai chữ đều là họ (kiểu "<họ> <họ>"): không biết chữ nào là tên, lấy theo thứ tự Việt (chữ đầu là họ).
- Tên không dấu có "Nguyen" / "Tran" ở cuối (trùng tên Nguyên / Trân), hoặc tên đứng đầu trùng họ: đọc theo thứ tự Việt.
- Họ hiếm đứng đầu + "Việt Nam" / tên địa danh; tên 3 chữ có chữ cuối giống họ; thứ tự Tây hiếm ("Quoc Thai Tran").
- "X Đình + họ phổ biến cuối" ("Phúc Đình Nguyễn") ra Tên = Đình.
- Dấu gạch dính chữ ("An- Cửa hàng") không cắt như dấu gạch có cách hai bên.
- Tên Hàn / Trung viết Latin, biệt danh, tên có emoji: thường ra cả tên.
- Không đoán giới tính từ tên mới (vẫn dùng `#{SEX{...}}`).
- Tên trong data có sẵn chữ `#{FIRST_NAME}` (hoặc biến cũ) thì cũng được điền như biến; chuỗi `$&` trong tên có từ trước, không do tính năng này.
- Máy Desktop < 9.6.0 (không báo phiên bản bộ chạy) và bộ cũ ChatApi trên Fly luôn bị tạm dừng khi chiến dịch có biến mới.
