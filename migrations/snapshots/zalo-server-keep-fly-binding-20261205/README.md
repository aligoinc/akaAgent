# Dọn một lần: bật lại binding Fly cho tài khoản Zalo Server bị trả về App Server khi hết gói (05/12/2026)

## Vì sao

Tới ChatApi `dev` `e8170b3`, `ZaloServerSessionHandoffRepository.listToVps` trả tài khoản Zalo Server về App Server
khi `aka_agent_zalo_server_flag_route` sai, kể cả khi chỉ vì gói Server hết hạn trong lúc cờ `use_new_zalo_runtime`
còn bật. `completeToVps` tắt binding Fly (giữ phiên), chuyển dòng chép sang `to_vps`. App Server không chạy tổ chức hết
gói; gia hạn xong ChatApi mở lại dòng `to_fly` và chờ App Server ghi `vps_released_at`, mà App Server không chạy nhân
viên đó nên không bao giờ ghi. Tài khoản đứng mãi, app vẫn hiện "đã đăng nhập" (tổ chức 2240, 2263, 2292, 2311, 2384).

Bản sửa ChatApi [aligoinc/akaAgentChatApi#242](https://github.com/aligoinc/akaAgentChatApi/pull/242) (merge `dev` 11:16 VN
05/12/2026, `36cc110c`; chưa deploy `api`): `listToVps` chỉ trả về khi tắt cờ; `claimReleasedToFly` chỉ chép cho tổ chức
đang chạy được trên Fly và bỏ qua tài khoản đã có binding đang chạy; trả về App Server khi dòng chép chưa xong thì luôn ghi
phiên Fly về.

## Làm gì

`apply.sql`: bật lại binding Fly cũ (còn phiên) và đóng dòng chép (`to_fly`, `completed_at`) cho 96 tài khoản:

- 94 tài khoản của 61 tổ chức Fly đang hết gói (dòng `to_vps`; 56 quét QR thẳng trên Fly, 38 chép từ App Server sang
  trước đó). Fly chạy lại khi tổ chức gia hạn; trước lúc đó runtime không nhận vì tổ chức ngoài danh sách chạy Fly.
- 12471 (tổ chức 2240) và 12759 (2311): tổ chức đã gia hạn, dòng `to_fly` chờ App Server thả từ 26/11 và 02/12. Fly
  chạy lại ngay; phiên đã chết thì runtime báo "chưa đăng nhập", khách quét QR lại như trước.

12666 và 12700 (tổ chức 2292) đã được phiên khác gỡ lúc 10:19 VN 05/12 (tạo `zalo_accounts` từ binding rồi chép lại), không
nằm trong danh sách.

Điều kiện từng tài khoản (kiểm lúc soạn bằng `check.sql`, chỉ đọc: 96 / 96 đạt, dấu danh sách
`b1b65053bdcfd61bb60e66905c588da6`) và kiểm lại trong `apply.sql` sau khi khoá dòng:

- tổ chức bật cờ, không Chat, không `separate`; tài khoản Zalo Server còn sống;
- dòng chép là `to_vps`, hoặc `to_fly` chưa xong;
- chưa có binding nào đang chạy; binding cũ đang tắt, còn phiên;
- không tài khoản khác trong tổ chức đang dùng cùng nick.

Dòng nào không còn đúng thì cả lượt dừng, không ghi gì. Lúc lập danh sách còn kiểm thêm: binding cũ bị tắt bởi chính lượt
trả về (lệch dưới 5 giây với dòng nhật ký "Đã trả phiên Zalo Server về App Server.").

## Thứ tự

1. Deploy ChatApi `api` có bản sửa. Chạy `apply.sql` trước lúc đó thì bản cũ trả các tài khoản về App Server lại sau
   15 giây (tổ chức hết gói).
2. Chạy thử `apply.sql` trong giao dịch huỷ (đổi `COMMIT` thành `ROLLBACK`), rồi chạy thật.
3. Gỡ: `rollback.sql` (tắt lại binding đã bật khi phiên chưa đổi, trả dòng chép về như trước).

## Kiểm thử

- Chạy nguyên văn `apply.sql` / `rollback.sql` trên DB cục bộ (PGlite, schema Chat của ChatApi), dữ liệu giả cùng 96 mã
  tài khoản / binding, trạng thái dòng chép đúng như production lúc soạn, thêm tài khoản mồi ngoài danh sách: 10 / 10 ca
  đạt. `apply.sql` bật đúng 96 binding, đóng đúng 96 dòng chép, không đụng tài khoản mồi; chạy lại thì dừng, không ghi gì;
  một dòng không còn đúng (binding đã bật, tài khoản đã xoá, dòng chép đã xong, tắt cờ, binding mất phiên) thì dừng, không
  ghi gì; nick trùng thì ràng buộc `uq_chat_zalo_account_organization_account_org` của DB đã chặn. Sau `apply.sql`, ChatApi
  bản sửa giữ cả 96 binding và chỉ chạy Fly cho 12471, 12759; bản cũ trả 94 tài khoản về App Server sau 2 nhịp.
  `rollback.sql` ngay sau đó trả binding và dòng chép về đúng như trước (trừ `updated_at`); phiên đã đổi trên Fly thì giữ
  binding đó.
- Kiểm lại production (chỉ đọc) 05/12/2026 ~10:58 VN: 96 / 96 vẫn đúng điều kiện, dấu danh sách khớp, dấu phiên trong
  `rollback.sql` khớp 96 / 96, dòng chép không đổi.

## Tình trạng

**Đã chạy trên production 11:57:15 VN 05/12/2026** theo yêu cầu ("Chạy thật"), sau khi `api` chạy bản có #242 (deploy
11:37 VN). Trước đó kiểm lại 96 / 96 đúng điều kiện và chạy thử trong giao dịch huỷ. Sau khi chạy: 96 binding bật, 96
dòng chép đã xong; 12471 và 12759 lên Fly ngay (runtime "ready" 11:57:27 VN, phiên cũ còn dùng được); không tài khoản nào
bị trả về App Server. Không chạy lại. Biên nhận: `apply-receipt.json`.
