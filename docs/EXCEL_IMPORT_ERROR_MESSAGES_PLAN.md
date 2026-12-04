# Báo lỗi rõ + hướng dẫn sửa khi file data sai định dạng — phương án

04/12/2026. Anh yêu cầu lên phương án riêng cho mục 4 của [phương án gộp](ZALO_MEDIA_NAME_EXCEL_PLAN_V2.md). **Đã code theo đề xuất 04/12/2026, tình trạng ở mục 10.** Không đổi production (DB chỉ đọc).
Đọc code ở akaAgent `dev_3` (`15bac33`) và akaAgentWebApp `dev_1` (`eae0278`). Mọi câu "hôm nay khách thấy" ở mục 2 đều đã chạy thử bằng đúng code kiểm file của Desktop
(`readImportWorkbook` → `importWorkbookTables` → `detectImportColumns` → `mapImportTable` → `verifyImportRows`, thư viện `xlsx` 0.18.5 như app; script thử ở scratchpad phiên, không vào repo).

## 10. Tình trạng code (04/12/2026)

Anh bảo "Làm theo đề xuất của bạn / thực thi cho xong" và chốt cả 6 câu ở mục 8 theo đề xuất:
- Q1: dùng các câu ở mục 2.
- Q2: UID giống SĐT thì chặn; UID ngắn hơn 15 chữ số chỉ cảnh báo.
- Q3: file mẫu không có dòng ví dụ.
- Q4: không thêm link hướng dẫn.
- Q5: Desktop giữ `zalo_add_group_member` theo SĐT.
- Q6: không ghi lý do loại xuống DB.

Đã code cả 5 đợt. Đã merge 04/12/2026 theo yêu cầu ("Pr và mege"): akaAgent `dev_3` qua [#912](https://github.com/aligoinc/akaAgent/pull/912), WebApp `dev_1` qua [aligoinc/akaAgentWebApp#374](https://github.com/aligoinc/akaAgentWebApp/pull/374). Chưa deploy API/Web, chưa build Desktop, chưa phát hành iOS, không migration.
- **Bản gốc dùng chung:**
  - WebApp `packages/control-api/src/campaignImportReasons.ts` có bảng mã lý do (câu + cách sửa), cảnh báo cả file, câu lỗi file / Google Sheet, cột file mẫu và gom lý do.
  - `zaloUidImport.ts` thêm `zaloImportUidIssue` (`UID_LOOKS_PHONE` chặn SĐT trong cột UID).
  - Desktop chép nguyên văn hai file vào `src/shared/`; bài kiểm so md5.
- **Kiểm file** (`campaignImportVerification.ts` ở cả hai repo):
  - Mọi dòng bị loại mang `reasonCode`. Ô số từ 1e15 trở lên là `UID_ROUNDED` (chặn UID 16 chữ số đã bị Excel cắt).
  - Tìm dòng tiêu đề trong 20 dòng đầu (`headerIndex`).
  - SĐT tách thêm theo xuống dòng và theo `/` khi mọi phần có từ 9 chữ số.
  - Ô ngày nhận ra bằng `SSF.is_date` (`PHONE_IS_DATE`).
  - File xuất có thêm cột "Cách sửa".
  - Nhãn Facebook đổi sang tiếng Việt.
- **Cửa sổ Upload** (Web `CampaignDataUploadModal.tsx` và Desktop cùng tên):
  - Khung "Vì sao bị loại" gom theo lý do, bấm để lọc, kèm cách sửa.
  - Cảnh báo cả file: tiêu đề không ở dòng 1, CSV hỏng dấu, cột UID dạng số, UID ngắn.
  - Có cột "Cách sửa", nút "Tải file mẫu" (`createImportSampleWorkbook`, cột ID định dạng chữ) và mục "Chuẩn bị file đúng".
  - Câu lỗi khi file có mật khẩu hoặc không phải Excel.
- **Google Sheet:** API Web và Desktop (`campaignImportHandlers.ts`) dùng `IMPORT_SHEET_MESSAGES` / `importSheetHttpMessage`.
- **API "Thêm data":** trả thêm `invalidReasons` (mã, câu, cách sửa, số dòng, vài dòng mẫu) thay vì bỏ dòng sai lặng lẽ.

Kiểm thử:
- Desktop: `WEBAPP_REPO=<akaAgentWebApp> node scripts/campaign-import-reasons-smoke.cjs` (9), `node scripts/campaign-import-verification-smoke.cjs` (56 ca), cả hai typecheck, `ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a node scripts/campaign-import-ui-smoke.cjs` đạt hết (chạy bản chép bỏ bước chụp ảnh cuối: cửa sổ ẩn treo khi chụp trong container).
- `scripts/campaign-import-review-smoke.cjs` hỏng sẵn ở HEAD (`process is not defined` khi nạp handler).
- WebApp: typecheck mọi gói; vitest control-api 1.068, campaign-core 601, API 3.055; web 1.802/1.807 (5 bài `CampaignDetailDock.test.tsx` hỏng sẵn vì thiếu `UiFeedbackProvider`); mobile 1.348/1.348.

### 10.1 Kiểm thử lặp (04/12/2026)

Anh yêu cầu "Kiểm thử và cải tiến … cho đến khi ít nhất 3 vòng không còn vấn đề gì cả".

Bộ thử: WebApp `scripts/campaign-import-fuzz/` (`round.mts` + `run.sh`).
- Mỗi vòng dựng 400 file ngẫu nhiên: xlsx, csv (`,` `;` tab), Google Sheet, dán chữ, file mẫu akaBiz.
- Dữ liệu trộn mẫu thật đọc chỉ đọc từ `auto_campaign_input_data`, để ngoài repo (`--pool`), và dữ liệu cố tình sai:
  - SĐT máy bàn, thiếu / thừa số, ngày tháng, chữ chen số, nhiều số trong một ô, dạng 9.1E+08;
  - UID bị Excel làm tròn, SĐT trong cột UID, UID có dấu `'`;
  - ô `#N/A`, tên hỏng dấu (có cả 33 tên hỏng thật);
  - dòng tiêu đề nằm sau dòng tựa, trùng, file hỏng, quá 10.000 dòng.
- Kết quả mong đợi ghi lúc sinh ca, không tính lại bằng code đang kiểm.
- Kiểm thêm: mọi dòng bị loại có mã + cách sửa, không còn chữ tiếng Anh, số đếm khớp, có cột "Cách sửa".
- `--impl desktop` chạy cùng file trên `src/shared` của akaAgent, ca "Thêm thành viên vào group" bỏ qua vì Desktop chỉ nhận SĐT. `--digest` để so kết quả hai bên.

Lệnh chạy:

```
P=<mẫu ngoài repo>
bash scripts/campaign-import-fuzz/run.sh --seed N --files 400 --pool $P
AKA_AGENT_REPO=<akaAgent> bash scripts/campaign-import-fuzz/run.sh --impl desktop --seed N --files 400 --pool $P
```

Lỗi tìm ra và đã sửa (cả hai repo, trừ ô SĐT-hoặc-UID chỉ có ở Web):
- Ô `#N/A` / `#VALUE!` dạng chữ (CSV, Sheet) không bị coi là lỗi công thức (`isExcelErrorText`).
- Ngày tháng viết bằng chữ trong cột SĐT ra lý do sai, giờ là `PHONE_IS_DATE`.
- Ô không có chữ số nào ra "chữ chen giữa các chữ số", giờ là `PHONE_EMPTY`.
- Ô ngày định dạng `d-mmm-yy` không được nhận ra; file xlsx phải đọc với `cellNF`.
- UID dạng `1.23E+18` trong CSV ra `UID_INVALID`, giờ là `UID_ROUNDED`.
- UID có dấu `'` đầu ô bị loại; `+84 912 345 678` trong cột UID ra `UID_INVALID`, giờ là `UID_LOOKS_PHONE`.
- Tiêu đề `Họ và tên`, `UID Zalo` không được nhận (kéo theo không tìm thấy dòng tiêu đề sau dòng tựa).
- Tên hỏng dấu thật kiểu `??c L?` không bật cảnh báo hỏng dấu.
- Web, dán danh sách cho "Thêm thành viên vào group": số máy bàn, ngày, chữ đều được nhận như UID hợp lệ. Giờ chỉ nhận UID khi ô toàn chữ số, từ 13 chữ số, không có nhiều số trong một ô (`importPhoneOrUidField`). UID dán vào cột SĐT của file vẫn được nhận.

Ba vòng cuối sạch liền:
- Web: seed 21, 22, 23 (400 file mỗi vòng).
- Desktop: seed 21–23.
- Hai bên so kết quả từng file trên seed 24–26: 311 / 323 / 317 file giống hệt, 0 khác.

## 0. Kết luận

1. Ngoài chuyện câu báo chung chung, có **hai lỗ để data sai lọt vào chiến dịch**, nặng hơn chuyện câu chữ:
   - **SĐT nằm trong cột UID Zalo được nhận như UID** (`normalizeZaloImportUid` chỉ đòi `^\d{5,30}$`). Production 03–04/12: 4.011 / 30.492 data "Nhắn tin thành viên nhóm" là SĐT, 6 chiến dịch của tổ chức 2342; cả 6 đã bị engine dừng vì DAT02 lúc chạy. Bắt ngay lúc nhập thì khách không phải tạo chiến dịch rồi mới biết.
   - **UID 16 chữ số trong ô số Excel bị cắt mà vẫn được nhận** (giá trị dưới 2^53 nên qua `Number.isSafeInteger`; Excel đã thay chữ số thứ 16 bằng 0, tức là UID của người khác). Thử: ô số `1234567890123456` → nhận `1234567890123450`. Production 1 ngày chưa thấy ca nào (14 UID 16 chữ số, không cái nào tận cùng 0), nhưng là lỗi im lặng, nên chặn.
2. Nhóm còn lại là câu báo: hầu hết lý do dồn vào một câu "Số điện thoại Việt Nam không hợp lệ." (ô ngày, số cố định, số nước ngoài, hai số cách `/`, xuống dòng, dấu cách, UID trong cột SĐT, thiếu chữ số); nhãn tiếng Anh lộ ra ("group URL không hợp lệ hoặc bị thiếu."); file có mật khẩu báo câu tiếng Anh của thư viện; CSV hỏng dấu và tiêu đề không ở dòng 1 không có cảnh báo nào.
3. Đề xuất: một **bảng lý do có mã** (mã + câu + một dòng cách sửa) dùng chung Desktop / Web / iOS / API, khung **"Vì sao bị loại"** gom theo lý do, **cảnh báo cả file** trước khi kiểm, file xuất lỗi có cột **"Cách sửa"**, **file mẫu theo loại data** trên Desktop, nhận thêm `/` và xuống dòng giữa hai SĐT, tìm dòng tiêu đề trong 20 dòng đầu.
4. Gốc dùng chung đặt ở WebApp `packages/campaign-core`; Desktop chép nguyên văn + bài so md5. Không migration. Cần deploy Web và phát hành Desktop; iOS / API đi sau.

## 1. Đường đi của file hôm nay

| Nơi | Đọc file | Kiểm từng dòng | Hiển thị |
|---|---|---|---|
| Desktop (form chiến dịch, form Agent, Thêm data, Nhóm data qua `DataGroupManagerModal`) | [campaignImportWorkbook.ts](../src/shared/campaignImportWorkbook.ts) `readImportWorkbook` (CSV chỉ UTF-8 / UTF-16 có BOM, tự đoán dấu phân cột) | [campaignImportVerification.ts](../src/shared/campaignImportVerification.ts) `verifyImportRows` (lý do là chuỗi viết thẳng trong code) | [CampaignDataUploadModal.tsx](../src/renderer/src/components/CampaignPanels/CampaignDataUploadModal.tsx): 5 tab, chọn cột tay, nhóm Hợp lệ / Lỗi / Trùng / Đã có…, bảng 100 dòng/trang có cột "Lý do", nút Excel từng nhóm, thông báo tổng `checkedMessage` (dòng 184) |
| Desktop link Google Sheet | [campaignImportHandlers.ts](../src/main/ipc/handlers/campaignImportHandlers.ts) `fetchSheetWorkbook` | như trên | như trên |
| Web | WebApp `packages/campaign-core/src/campaignImportWorkbook.ts` (thêm `createImportTemplateWorkbook`) | `packages/campaign-core/src/campaignImportVerification.ts` (thêm kiểu `phone_or_uid`, câu trùng khác chữ) | `apps/web/src/features/CampaignDataUploadModal.tsx` (có "Tải file mẫu" 9 cột trống, dòng 1016) |
| Web link Sheet | WebApp `apps/api/src/modules/aka-agent-control/aka-agent-control.utilities.ts` dòng 275–310 | như Web | như Web |
| API "Thêm data" | `aka-agent-control.service.ts` dòng 2700–2723 | phân loại `invalidIndexes` | chỉ trả `skippedInvalidCount`, không lý do |
| iOS | `apps/mobile/src/api/importFile.ts` (`raw: false`, chỉ sheet đầu) | `rowsToCampaignInputs` (đơn giản hơn); form Facebook dùng `readImportTable` + bộ kiểm Web | không có bảng lý do từng dòng |

Hai bản kiểm của Desktop và Web lệch nhau: `campaignImportVerification.ts` 187 dòng diff (Web có `phone_or_uid`, alias `zalouid`, `groupuid`, `tên`, `zalo`; Web coi "Thêm thành viên vào group" là `phone_or_uid`, Desktop là `phone`), `campaignImportWorkbook.ts` 17 dòng (Web có file mẫu), `phone.ts` 73 dòng (chỉ khác kiểu / export, logic như nhau).

## 2. Các tình huống, hôm nay khách thấy gì, đề xuất

Mức: **Chặn** = dòng vào nhóm Lỗi; **Nhắc** = vẫn nhận, hiện cảnh báo; **Nhận thêm** = hôm nay loại, đề xuất nhận.
Câu đề xuất cần anh duyệt; cột "Cách sửa" là dòng thứ hai hiện dưới câu và ra cột riêng trong file xuất.

### 2.1 Số điện thoại

| # | Trong file | Hôm nay (đã chạy thử) | Mã | Câu đề xuất / Cách sửa | Mức |
|---|---|---|---|---|---|
| P1 | Ô số mất số 0 đầu (`912345678`) | Nhận, tự thêm 0 | — | Giữ | — |
| P2 | Ô chữ dạng khoa học `8.49123E+10` | "Số dạng khoa học có thể thiếu chữ số. Vui lòng nhập số đầy đủ." ([:72](../src/shared/campaignImportVerification.ts:72)) | `PHONE_SCIENTIFIC` | "Excel đã đổi số này sang dạng 8.49E+10 nên mất chữ số." / "Đặt cột SĐT ở dạng Text (Định dạng ô → Văn bản) rồi gõ lại số đầy đủ." | Chặn |
| P3 | Ô ngày tháng (`09/01/2026`) | "Số điện thoại Việt Nam không hợp lệ." (giá trị gốc ra số serial `46031`) | `PHONE_IS_DATE` | "Ô này đang là ngày tháng, không phải số điện thoại." / "Kiểm tra đúng cột SĐT đã chọn, hoặc đặt cột ở dạng Text rồi gõ lại." | Chặn |
| P4 | Số cố định `02438123456`, số nước ngoài `+1 415…` | "Số điện thoại Việt Nam không hợp lệ." ([:84](../src/shared/campaignImportVerification.ts:84)) | `PHONE_NOT_VN_MOBILE` | "Đây là số máy bàn hoặc số nước ngoài." / "Chỉ nhận số di động Việt Nam 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09." | Chặn |
| P5 | Thiếu / thừa chữ số (`091234567`) | "Số điện thoại Việt Nam không hợp lệ." | `PHONE_LENGTH` | "Số có 9 chữ số, số di động phải có 10 chữ số." (in đúng số đếm) / "Kiểm tra lại số trong file gốc." | Chặn |
| P6 | Hai số cách `/`, xuống dòng | "Số điện thoại Việt Nam không hợp lệ." | — | Nhận thêm: tách như dấu `,` `;`, đi theo lựa chọn "Nếu một ô chứa nhiều SĐT" sẵn có | Nhận thêm |
| P7 | Hai số cách nhau dấu cách (`0912345672 0987654323`) | "Số điện thoại Việt Nam không hợp lệ." | `PHONE_MULTIPLE` | "Ô có hai số điện thoại viết liền bằng dấu cách." / "Ngăn cách các số bằng dấu phẩy, hoặc mỗi số một dòng." (không tự tách vì `091 234 5678` cũng có dấu cách) | Chặn |
| P8 | Chữ chen giữa số (`09 a12…`) | "Số điện thoại Việt Nam không hợp lệ." | `PHONE_HAS_TEXT` | "Ô có chữ chen giữa các chữ số." / "Chỉ để lại số điện thoại trong ô." (chữ ở hai đầu như "Zalo: 09…" hôm nay đã nhận, giữ) | Chặn |
| P9 | UID Zalo nằm trong cột SĐT | "Số điện thoại Việt Nam không hợp lệ." | `PHONE_LOOKS_UID` | "Đây là UID Zalo, không phải số điện thoại." / "Chọn loại chiến dịch nhắn theo UID, hoặc chọn lại cột SĐT." | Chặn |
| P10 | Ô trống | "Thiếu số điện thoại." | `PHONE_EMPTY` | Giữ câu, thêm: "Xóa dòng trống hoặc điền số." | Chặn |
| P11 | Ô lỗi Excel `#VALUE!`, `#N/A` | "Ô dữ liệu người nhận bị lỗi Excel #VALUE!. Vui lòng sửa ô nguồn rồi nhập lại." ([:286](../src/shared/campaignImportVerification.ts:286)) | `CELL_FORMULA_ERROR` | "Ô đang báo lỗi công thức #VALUE!." / "Sửa công thức hoặc dán giá trị (Dán đặc biệt → Giá trị) rồi tải lại." | Chặn |
| P12 | Số đầu 11 số cũ (`0123…`) | Nhận, đổi sang đầu mới | — | Giữ | — |

### 2.2 UID Zalo (Nhắn tin thành viên nhóm, Nhóm data UID Zalo)

| # | Trong file | Hôm nay | Mã | Câu đề xuất / Cách sửa | Mức |
|---|---|---|---|---|---|
| U1 | Ô số 17–19 chữ số (Excel làm tròn, hiện `8.12346E+18`) | "UID Zalo không hợp lệ hoặc bị thiếu." ([:315](../src/shared/campaignImportVerification.ts:315)) | `UID_ROUNDED` | "Excel đã làm tròn UID này (ô đang ở dạng số) nên không còn đúng người." / "Đặt cột UID ở dạng Text rồi dán lại UID gốc, hoặc dán danh sách vào tab Form txt." | Chặn |
| U2 | **Ô số 16 chữ số** (Excel cắt chữ số cuối thành 0) | **Nhận im lặng UID sai** | `UID_ROUNDED` | Như U1. Luật: ô có kiểu số mà giá trị ≥ 10^15 thì coi là đã làm tròn (Excel chỉ giữ 15 chữ số), bất kể có qua `isSafeInteger` | Chặn (đổi hành vi) |
| U3 | **SĐT trong cột UID** | **Nhận như UID**, engine dừng chiến dịch DAT02 lúc chạy | `UID_LOOKS_PHONE` | "Đây là số điện thoại, không phải UID Zalo." / "Dùng chiến dịch Nhắn tin theo SĐT, hoặc chọn lại cột UID." | Chặn (đổi hành vi) |
| U4 | Số quá ngắn (5–14 chữ số) | Nhận | `UID_TOO_SHORT` | "UID Zalo thường dài 16–19 chữ số, số này chỉ có N chữ số." | Nhắc hoặc chặn: **anh quyết** (Q2) |
| U5 | Có chữ / link | "UID Zalo không hợp lệ hoặc bị thiếu." | `UID_INVALID` | "UID Zalo chỉ gồm chữ số." / "Kiểm tra lại cột đã chọn." | Chặn |

### 2.3 Link nhóm Zalo, Facebook, email

| # | Trong file | Hôm nay | Mã | Câu đề xuất / Cách sửa |
|---|---|---|---|---|
| L1 | `https://zalo.me/abcxyz`, chỉ mã `abcxyz` | "Link group Zalo không hợp lệ hoặc bị thiếu." | `GROUP_LINK_FORMAT` | "Link nhóm Zalo phải có dạng zalo.me/g/… ." / "Mở nhóm trên Zalo → Chia sẻ link nhóm rồi dán lại link đầy đủ." |
| L2 | Facebook thiếu link | "group URL không hợp lệ hoặc bị thiếu.", "UID/link bạn bè không hợp lệ…", "PSID khách inbox Page…" (nhãn `types.ts:1130–1139` lộ ra) | `FB_TARGET_MISSING` | Câu theo loại: "Thiếu link nhóm Facebook.", "Thiếu link trang cá nhân hoặc UID Facebook.", … (đổi nhãn sang tiếng Việt, không đổi luật) |
| E1 | `an@gmail`, `b @gmail.com` | "Email không hợp lệ hoặc bị thiếu." | `EMAIL_FORMAT` / `EMAIL_EMPTY` | "Email thiếu phần đuôi (.com, .vn…)." / "Email có dấu cách." — tách theo kiểu sai, cách sửa "Sửa lại địa chỉ email trong file." |

### 2.4 Cả file (cảnh báo trước khi bấm Kiểm tra)

| # | Tình huống | Hôm nay | Mã | Đề xuất |
|---|---|---|---|---|
| F1 | Tiêu đề ở dòng 3 (dòng tên bảng, ô gộp phía trên) | Không nhận ra cột; dòng tên bảng ra "Thiếu số điện thoại", dòng tiêu đề "SĐT" ra "Số điện thoại Việt Nam không hợp lệ", **cột Tên bị bỏ mất** | `HEADER_NOT_FIRST_ROW` | Tìm dòng tiêu đề trong 20 dòng đầu (như `templateImportSchema` đã làm), bỏ các dòng phía trên; báo "Dòng tiêu đề ở dòng 3, đã bỏ 2 dòng phía trên." Không thấy tiêu đề: "Chưa nhận ra cột SĐT. Chọn cột ở bên dưới." |
| F2 | CSV lưu kiểu cũ (Excel "CSV (Comma delimited)" trên Windows) | Không báo; tên thành ký tự lạ (`�`) hoặc `?`, tiêu đề có dấu không nhận ra nên cũng mất cột Tên | `CSV_ENCODING` | Đếm ô có `�` hoặc `?` kẹp giữa hai chữ ở cột Tên / tiêu đề; quá 2% thì cảnh báo: "Tên trong file bị hỏng dấu tiếng Việt." / "Trong Excel chọn Lưu thành → CSV UTF-8, hoặc lưu .xlsx, rồi tải lại." Không chặn |
| F3 | File có mật khẩu | Câu tiếng Anh của SheetJS "File is password-protected" | `FILE_PASSWORD` | "File đang đặt mật khẩu." / "Mở file trong Excel, bỏ mật khẩu (Tệp → Thông tin → Bảo vệ sổ làm việc) rồi tải lại." |
| F4 | Đuôi .xlsx mà không phải Excel | "Không thể đọc file Excel. Vui lòng kiểm tra lại định dạng file." | `FILE_NOT_EXCEL` | Giữ ý, thêm "Mở bằng Excel rồi Lưu thành .xlsx." |
| F5 | Đuôi .xls mà là chữ thường (đổi đuôi) | Đọc như văn bản, ra dòng "Thiếu số điện thoại" | `FILE_NOT_EXCEL` | Như F4 khi không nhận ra cột nào |
| F6 | Sai / lẫn dấu phân cột CSV | "Không xác định được dấu phân cột CSV…" ([workbook:40](../src/shared/campaignImportWorkbook.ts:40)) | `CSV_SEPARATOR` | Giữ, rút gọn: "Không đọc được cột trong file CSV." / "Lưu file thành .xlsx rồi tải lại." |
| F7 | Quá 10.000 dòng | Có câu ([:8](../src/shared/campaignImportVerification.ts:8)) | `ROW_LIMIT` | Giữ, thêm số dòng đếm được |
| F8 | Chưa chọn cột người nhận | Mỗi dòng ra "Thiếu số điện thoại" | `NO_TARGET_COLUMN` | Một câu cho cả file, không kiểm từng dòng: "Chưa chọn cột SĐT." |
| F9 | Cột SĐT dạng số cả cột (dấu hiệu sẽ còn U1/U2/P2 về sau) | Không báo | `NUMERIC_ID_COLUMN` | Nhắc: "Cột UID đang ở dạng số trong Excel, nên đặt dạng Text." |
| F10 | Cột Tên chứa SĐT / tên công ty | Không báo | — | Để đợt sau (gắn với phương án biến Tên / Họ ở phương án gộp mục 3) |

### 2.5 Google Sheet

| # | Tình huống | Desktop hôm nay | Web hôm nay | Đề xuất (mã `SHEET_*`) |
|---|---|---|---|---|
| S1 | Chưa chia sẻ | "Không thể đọc link sheet. Vui lòng bật chia sẻ "Anyone with link" hoặc dùng link CSV/XLS/XLSX export hợp lệ." ([handlers:211](../src/main/ipc/handlers/campaignImportHandlers.ts:211)) | "…bật chia sẻ “Bất kỳ ai có đường liên kết”…" | Câu Web cho cả hai + cách bấm: "Bấm Chia sẻ → Quyền truy cập chung → Bất kỳ ai có đường liên kết." |
| S2 | Link sai / sheet đã xóa (404) | "Không thể tải link sheet. HTTP 404." | "Không thể tải Google Sheet (HTTP 404)." | "Không tìm thấy Google Sheet này. Kiểm tra lại link." (không in mã HTTP) |
| S3 | Không phải link Google | "Link sheet không hợp lệ." | "Chỉ hỗ trợ link Google Sheet từ docs.google.com." | Câu Web cho cả hai |

### 2.6 Trùng

Câu trùng hai bản khác chữ: Desktop "Trùng dữ liệu sau chuẩn hóa trong lần upload này.", Web "Trùng dữ liệu trong lần nhập này (sau khi chuẩn hóa)." → một câu `DUPLICATE_IN_FILE` "Trùng với dòng N trong file." (đã có cột "Trùng với dòng"). Hai lý do "Bị bỏ theo lựa chọn…" giữ, đặt mã `PHONE_POLICY_*`.

## 3. Số đo trên production (chỉ đọc, 04/12/2026)

Đọc 400.000 id cuối của `auto_campaign_input_data` (03/12 11:46 → 04/12 11:52 VN, 398.604 dòng chưa xóa), nối `auto_campaigns` theo id.

| Đo | Kết quả |
|---|---|
| Data "Nhắn tin thành viên nhóm" (UID Zalo) | 30.492 dòng; 26.152 dài 17–19 chữ số, 15 dài 16 chữ số |
| UID thực chất là SĐT (`^(0\|84)\d{9}$`) | **4.011 dòng (13%), 6 chiến dịch, đều tổ chức 2342**; cả 6 đang "tạm dừng", ghi chú data "Data là số điện thoại, không phải UID Zalo (DAT02)" |
| UID 16 chữ số dưới 2^53 tận cùng bằng 0 (dấu hiệu Excel cắt) | 0 / 14 |
| UID 17–19 chữ số tận cùng `000` | 27 (đúng mức ngẫu nhiên ~1/1000, không thấy dấu làm tròn lọt qua) |
| Tên có `?` kẹp giữa hai chữ hoặc ký tự `�` | 3.908 + 108 / 201.728 dòng có tên (2%); 3.905 thuộc tổ chức 582 (Nhắn tin theo SĐT), còn lại lẻ tẻ ở chiến dịch Facebook (có thể là tên nhóm thật có dấu `?`) |

Không đo được: lý do loại từng dòng (kiểm trên máy khách / trình duyệt, không lưu DB), số lần khách tải file lỗi rồi bỏ, file có mật khẩu, tiêu đề lệch dòng. Muốn đo sau này: xem câu hỏi Q6.

## 4. Thiết kế

### 4.1 Bảng lý do có mã (gốc của mọi thứ còn lại)

- File mới WebApp `packages/campaign-core/src/campaignImportReasons.ts`: `IMPORT_REASONS: Record<ImportReasonCode, { message: string; fix: string; level: 'block' | 'warn' }>` và hàm dựng câu có tham số (số chữ số, dòng tiêu đề, mã lỗi Excel).
- `ImportVerificationEntry` thêm `reasonCode`; `reason` vẫn là câu (giữ tương thích với bảng / file xuất hiện có, bài kiểm cũ so chữ thì sửa theo câu mới).
- Hàm phân loại SĐT trả mã thay vì một câu `invalid`: kiểm theo thứ tự ô lỗi → trống → ngày (ô kiểu ngày, hoặc giá trị số trong khoảng serial 1–80.000 có định dạng ngày) → khoa học → giống UID (≥ 15 chữ số) → nhiều số → có chữ chen → máy bàn / nước ngoài → sai độ dài. **Không đổi tập dòng được nhận**, trừ P6 (nhận thêm) và U2 / U3 (chặn thêm).
- Câu do anh duyệt nằm một chỗ; Desktop / Web / iOS / API đọc cùng bảng.

### 4.2 Khung "Vì sao bị loại"

Ngay dưới dải nhóm kết quả, khi nhóm Lỗi > 0: mỗi mã một dòng, xếp theo số dòng giảm dần — "**1.204 dòng** · Excel đã làm tròn UID · Cách sửa: …  [Xem các dòng]". Bấm "Xem các dòng" lọc bảng Lỗi theo mã. Hôm nay khách phải lật từng trang 100 dòng mới biết lỗi gì. `checkedMessage` thêm lý do nhiều nhất: "… · 1.204 lỗi (phần lớn: Excel đã làm tròn UID)".

### 4.3 Cảnh báo cả file

Chạy ngay sau khi đọc file / Sheet, trước "Kiểm tra dữ liệu", dải vàng phía trên phần chọn cột: F1, F2, F3 (báo đỏ thay alert), F8, F9. Hàm thuần `analyzeImportTable(table, target, mapping)` trong `campaign-core`, trả danh sách mã + tham số; không đọc DB.

### 4.4 File xuất dòng lỗi

`importExportMatrix` thêm cột "Cách sửa" sau "Lý do" và cột "Mã lý do" cuối (để hỗ trợ tra). Cột Uid / Mobile ghi kiểu chữ (`t: 's'`, định dạng `@`) để khách sửa xong tải lại không bị Excel đổi lần nữa; hôm nay `aoa_to_sheet` ghi chuỗi nên đã là chữ, chỉ thêm định dạng cột `@` cho ô khách gõ mới.

### 4.5 File mẫu theo loại data

- Desktop thêm nút "Tải file mẫu" như Web (dùng chung `createImportTemplateWorkbook`).
- Mẫu theo loại data đang nhập thay cho một mẫu 9 cột: SĐT (Tên, SĐT, Info1…), UID Zalo (Tên, UID), Link nhóm Zalo (Link nhóm), Email (Tên, Email), Facebook (Link). Cột định danh đặt dạng Text sẵn (`z: '@'` cho 1.000 dòng đầu), tiêu đề in đậm, **có một dòng ví dụ ghi rõ "Ví dụ, xóa dòng này"** hay không: anh quyết (Q3; Web hiện cố ý không có dòng ví dụ).
- Mẫu 9 cột akaBiz giữ cho tab "Từ template Excel akaBiz".

### 4.6 Hướng dẫn ngắn

Khối gấp "Chuẩn bị file đúng" ở tab Excel / Sheet, 4–5 gạch đầu dòng theo loại data (dòng 1 là tiêu đề; cột SĐT / UID để dạng Text; mỗi ô một số; lưu .xlsx hoặc CSV UTF-8; Sheet phải chia sẻ). Link bài hướng dẫn nếu anh có (Q4).

### 4.7 Nhận thêm

- P6: tách `/` và xuống dòng như `,` `;` ở `verifyImportRows` (phần `parts`) và `detectImportColumns` (đếm điểm cột).
- F1: dò dòng tiêu đề trong 20 dòng đầu ở `detectImportColumns`; trả `headerIndex` thay cho `hasHeader` (giữ `hasHeader` để mã cũ chạy). Ô "Bỏ qua dòng đầu" thành "Dòng tiêu đề: dòng N".

## 5. Một bản gốc dùng chung

- **Gốc ở WebApp `packages/campaign-core`** (`campaignImportVerification.ts`, `campaignImportWorkbook.ts`, file mới `campaignImportReasons.ts`, `phone.ts`). Lý do: Web đã có phần Desktop thiếu (`phone_or_uid`, file mẫu), iOS và API cùng repo dùng thẳng; đúng cách các hợp đồng dùng chung khác (`campaignInputDuplicates`, `campaignScheduleEnd`…).
- Desktop chép nguyên văn sang `src/shared/` bằng script `scripts/sync-campaign-import.cjs` (đổi đường import `@aka-agent/control-api` → `./…`, giống cách các file chung khác), bài `scripts/campaign-import-parity-smoke.cjs` so md5 sau khi bỏ dòng import (chạy với `WEBAPP_REPO=…`). Phần riêng Desktop (đọc Sheet trong tiến trình chính, `CampaignImportDataRow` trong `types.ts`) để ngoài các file chép.
- Trước khi chép phải gộp hai bản cũ: đưa `phone_or_uid` vào Desktop (Desktop "Thêm thành viên vào group" đang là `phone`, Web là `phone_or_uid`: **anh quyết giữ khác hay theo Web**, Q5), câu trùng một bản.
- iOS: đợt này chỉ dùng câu + mã của bảng 4.1 ở chỗ báo lỗi hiện có (`readImportFile` đọc `raw: false`, nên UID dài ra chữ dạng `8.12E+18`; dự kiến rơi vào nhánh khoa học, chưa chạy thử trên iOS). Màn hình "Vì sao bị loại" trên iOS để sau.
- API "Thêm data" (`aka-agent-control.service.ts` 2700–2723): trả thêm `invalidReasons: [{ code, count, sampleRows }]` (≤ 20 dòng mẫu) cạnh `skippedInvalidCount`; Web hiện "N dòng bị bỏ, phần lớn vì …". Thêm trường, không đổi trường cũ, app cũ không ảnh hưởng.
- Link Sheet: gộp câu Desktop (`campaignImportHandlers.ts`) và API (`utilities.ts`) vào bảng mã `SHEET_*`.

Không migration, không đổi bộ chạy.

## 6. Kiểm thử

- **Bộ file cố định** `scripts/fixtures/campaign-import-bad-files/` (dựng bằng script, không commit file nhị phân lớn): mỗi dòng của mục 2 một ca — xlsx (ô số, ô ngày, ô khoa học, ô lỗi, ô gộp, tiêu đề dòng 3), xls BIFF, csv UTF-8, csv UTF-8 có BOM, csv cp1258 thật (byte tiếng Việt Windows), csv có `?` do Excel thay, csv `;`, file đổi đuôi, file có mật khẩu (tạo bằng `msoffcrypto-tool` hoặc lấy một file mẫu nhỏ đặt sẵn).
- **So cũ / mới**: chạy bản kiểm cũ (git ref) và mới trên cả bộ file + mẫu data thật ẩn danh (giá trị cột SĐT / UID 30 ngày, ngoài repo): tập dòng được nhận **chỉ được khác** ở P6 (thêm), U2 / U3 (bớt). Mọi khác biệt khác là lỗi.
- **Bộ kiểm ngẫu nhiên**: sinh giá trị SĐT / UID với nhiều kiểu sai, kiểm mỗi dòng bị loại có đúng một mã, mã khớp kiểu sai đã sinh.
- Bài có sẵn: `node scripts/campaign-import-verification-smoke.cjs`, `campaign-import-review-smoke.cjs`, `campaign-import-ui-smoke.cjs`, `run-campaign-data-validation-ui-smoke.cjs` (cập nhật câu); WebApp vitest `packages/campaign-core` (`campaignImportVerification.test.js`, `campaignImportWorkbook.test.ts`), `apps/web/e2e/campaign-import-verification.spec.ts` (thêm ca khung "Vì sao bị loại", file mẫu theo loại).
- Bài so md5 Desktop ↔ WebApp.

## 7. Thứ tự đề xuất

| Đợt | Việc | Nơi | Đưa lên |
|---|---|---|---|
| 1 | Chặn U3 (SĐT trong cột UID) và U2 / U1 (UID bị làm tròn) với câu mới — hai lỗ để data sai vào chiến dịch | campaign-core → Desktop | Deploy Web, phát hành Desktop |
| 2 | Bảng mã lý do 4.1 + câu mục 2 + khung "Vì sao bị loại" + cột "Cách sửa" khi xuất | campaign-core, hai modal | như trên |
| 3 | Cảnh báo cả file (F1–F3, F8, F9), dò tiêu đề 20 dòng, nhận thêm `/` + xuống dòng | campaign-core, hai modal | như trên |
| 4 | File mẫu theo loại data trên cả hai, khối "Chuẩn bị file đúng" | hai modal | như trên |
| 5 | API Thêm data trả lý do; iOS dùng câu mới; gộp câu Google Sheet | WebApp API, iOS, Desktop main | Deploy API, phát hành iOS |

Đợt 1 làm được độc lập, nhỏ, nên làm trước. Đợt 2–4 nên cùng một lần phát hành Desktop.

## 8. Câu cần anh quyết

- **Q1.** Duyệt các câu ở mục 2 (hoặc sửa). Đặc biệt U1/U2/U3, F2, F3, S1.
- **Q2.** UID Zalo ngắn hơn 15 chữ số: chặn hay chỉ nhắc? (Đề xuất: chặn khi giống SĐT (U3), còn lại nhắc, vì chưa chắc mọi UID Zalo cũ đều ≥ 16 chữ số.)
- **Q3.** File mẫu có một dòng ví dụ ("Ví dụ, xóa dòng này") hay chỉ tiêu đề như Web hiện nay?
- **Q4.** Có bài hướng dẫn chuẩn bị file để gắn link không?
- **Q5.** "Thêm thành viên vào group" trên Desktop có nhận cả UID như Web (`phone_or_uid`) không?
- **Q6.** Có muốn ghi số lượng lý do loại (chỉ mã + số đếm, không ghi data) về DB để đo sau này không? Cần thêm một RPC ghi nhẹ; đề xuất **chưa làm** ở đợt này.

## 9. Giới hạn

- Câu "có chữ lẫn" (P8) và "nhiều số" (P7) là phỏng đoán theo hình dạng ô; có thể có ô hiếm rơi nhầm mã, nhưng không đổi việc nhận / loại.
- Cảnh báo hỏng dấu (F2) chỉ đoán theo ký tự; tên thật có `?` (hiếm) có thể bị nhắc oan, nên chỉ nhắc, không chặn.
- Ô ngày (P3) chỉ nhận ra khi Excel lưu kiểu ngày; khách gõ "09/01/2026" thành chữ thì vẫn ra P4/P5.
- File có mật khẩu: câu dựa trên câu lỗi của thư viện `xlsx` (đọc mã nguồn), chưa thử bằng file thật.
- iOS chỉ đọc sheet đầu và không có bảng lý do; đợt này không đổi.
- Không đo được tần suất từng lý do trên máy khách (mục 3).
