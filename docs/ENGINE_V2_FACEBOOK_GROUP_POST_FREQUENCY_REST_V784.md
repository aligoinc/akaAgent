# V784: FB02 đăng nhóm thì tài khoản nghỉ 6 giờ, không dừng chiến dịch

Tiếp câu 42392 của hộp thư lỗi, sau V736. Anh chốt 14/12/2026 qua bốn hộp chọn: tài khoản tự nghỉ rồi tự chạy, nghỉ 6 giờ mỗi lần, không bao giờ dừng chiến dịch, ghi chú dùng câu chờ sẵn có.

**Trạng thái:** nhánh `claude/fb02-account-rest`, [PR #1005](https://github.com/aligoinc/akaAgent/pull/1005) vào `dev_3`. **Đã apply akachat 15:36:59 VN 14/12/2026** theo yêu cầu ("Mở PR và apply"): sổ `20261214083653`, md5 sổ = tệp `a8cffc5d…`, không apply lại. Chỉ dữ liệu, không nạp lại schema, 0 lỗi 5xx ([biên nhận](../migrations/snapshots/engine-facebook-v784/apply-receipt.json)). Trước đó đã chạy thử trên production trong giao dịch rồi huỷ.

## Vì sao

FB02 là lúc Facebook hiện chữ đỏ "giới hạn tần suất bạn đăng bài" trong hộp Tạo bài viết và không cho đăng. Số đo 08–14/12 (sau V736), 516 lần FB02 ở 106 tài khoản:

- Chặn theo tài khoản, không theo nhóm:
  - Ngay sau FB02, cùng tài khoản đăng nhóm khác thì 256 lần lại FB02, chỉ 41 lần đăng được.
  - Chỉ 21/426 nhóm bị FB02 ở từ hai tài khoản trở lên.
  - 89 ngày-tài khoản dính FB02 mà không đăng được bài nào.
- Mỗi ngày khoảng 1% số nhóm đăng bị FB02. Khoảng 20% tài khoản có đăng nhóm bị ít nhất một lần.
- 153 đợt chặn. Tính từ lần FB02 đầu tới lần đăng được kế tiếp của tài khoản (nên có thể dài hơn thật), giữa chừng khoảng 15 giờ:
  - dưới 3 giờ: 20%;
  - 3–12 giờ: 25%;
  - 12–24 giờ: 33%;
  - trên 24 giờ: 22%;
  - dài nhất khoảng 6 ngày.
- Hiện FB02 tạm dừng chiến dịch, và khách bấm Tiếp tục ngay trong lúc Facebook còn chặn:
  - 75 đợt có từ hai lần FB02, 12 đợt từ 10 lần trở lên.
  - Chiến dịch tắt "Xáo trộn danh sách group" đăng lại đúng một nhóm mỗi lần bấm. Chiến dịch 71173 đăng một nhóm 9 lần trong 5 ngày.

## Đổi gì

Chỉ dữ liệu, không thay hàm (không nạp lại schema PostgREST). Dòng chính sách FB02 × `fb_post_group` (id 596, nguồn `v736`) được thêm ba trường:

- `campaign_effect = 'hold'`
- `streak_threshold = 1`
- `campaign_hold_minutes = 360`

`aka_agent_engine_report_v1` đã có nhánh nghỉ từ V762 (FB59): chính sách khai hold kèm số phút và đủ ngưỡng thì khoá thao tác đăng nhóm của tài khoản rồi kết thúc lượt, không dừng chiến dịch. Ngưỡng 1 nghĩa là lần FB02 đầu tiên đã nghỉ.

| | Trước V784 (V736) | Sau V784 |
|---|---|---|
| Chiến dịch | Tạm dừng, chờ khách bấm Tiếp tục | Không dừng. Mọi chiến dịch đăng nhóm của tài khoản chờ 6 giờ rồi tự chạy |
| Tài khoản | Không khoá | Khoá riêng thao tác đăng nhóm 360 phút. Comment, nhắn tin… vẫn chạy |
| Data + nhóm chia sẻ kèm | Về hàng đợi, không tính lượt | Như cũ |
| Lịch sử từng nhóm | `❌ Đăng bài "…": Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02)` | Như cũ |
| Ghi chú chiến dịch | "Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch." | "⏳ Facebook báo tài khoản đăng bài vào nhóm quá nhanh, chạy tiếp lúc 21:20 14/12 (FB02)" (câu chờ sẵn có của `aka_agent_engine_wait_note`) |
| Facebook vẫn chặn sau 6 giờ | (khách tự bấm lại) | Thử đúng 1 nhóm, FB02 thì nghỉ thêm 6 giờ, lặp tới khi Facebook gỡ chặn, không bao giờ dừng |
| FB02 "không chắc" (nút Đăng mờ / còn "Đang đăng") | Đóng data, nhóm chia sẻ UNK01, dừng chiến dịch | Đóng data như cũ, tài khoản nghỉ 6 giờ, không dừng |

Chuỗi data lỗi của chiến dịch chỉ về 0 khi đăng được bài, nên sau mỗi lần nghỉ chỉ thử đúng một nhóm. Khoá đang có mà dài hơn (ví dụ FB59 3 giờ, hay khoá khác) thì giữ khoá dài hơn (V671).

## Hiệu lực

Có hiệu lực ngay khi apply với mọi máy chạy engine Facebook (Desktop ≥ 9.9.0), không cần build. Bộ chạy cũ (tài khoản "chạy ngẫu nhiên") không đổi. Lượt đang chạy lúc apply dùng chính sách mới ở lần báo kế tiếp.

## Kiểm

- `CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/engine-v2-facebook/v784-smoke.cjs`: 6/6 đạt.
  - Chạy trên PG17: DB như production sau V736, hai hàm vá theo V762.
  - Nguyên văn migration chỉ đổi dòng v736, đúng 3 trường + mô tả.
  - Chỉ FB02 ở đăng nhóm đổi quyết định (9 tổ hợp pha × trạng thái), và chỉ thêm hold / ngưỡng / số phút.
  - Không apply lại được: sổ có V784, dòng bị sửa sau V736, hay `report_v1` thiếu nhánh nghỉ đều bị từ chối.
  - Bản gỡ trả đúng như cũ.
- `FB_DESKTOP_ONLY=V784 … desktop-fb-smoke.cjs`: 6/6 đạt. Chạy bộ lập lịch Desktop thật, code block 2871 bản V736 kèm bước chọn nhóm chia sẻ:
  - FB02 thì nghỉ 360 phút, không dừng chiến dịch.
  - Đang nghỉ thì không mở nhóm nào, ghi chú là câu chờ.
  - Lặp 6 lần vẫn không dừng chiến dịch.
  - Facebook gỡ chặn thì đăng nốt cả danh sách.
  - FB02 "không chắc" vẫn nghỉ.
  - FB49 và hộp đóng giữ nguyên.
- Đối chứng: `V784_SKIP=1` (không áp chính sách) thì 5/6 ca hỏng, đúng bản đang chạy.
- Chạy thử trên production 14/12 trong một giao dịch rồi huỷ: migration và bản gỡ đều qua kiểm trước / sau. Dòng 596 ra hold / 1 / 360, rồi về bản V736. Production không đổi.

## Apply / gỡ

- Apply: `migrations/migration_v784_engine_facebook_group_post_frequency_rest.sql`. Chỉ dữ liệu, giờ nào cũng được. Sinh bằng `node scripts/build-v784-sql.cjs`; `--check` so tệp với bản sinh.
- Gỡ: `migrations/rollback_v784_engine_facebook_group_post_frequency_rest.sql`. Gỡ V784 trước rồi mới gỡ V736: bản gỡ V736 tắt cả dòng v736.

## Theo dõi sau apply

```sql
-- Tài khoản đang nghỉ đăng nhóm vì FB02.
select count(*) from public.auto_account_action_status
 where action_code = 'fb_post_group' and disabled_error_code = 'err_group_post_frequency_limit' and is_disable and date_enable > now();
-- Chiến dịch còn bị tạm dừng vì FB02 sau lúc apply (phải về 0 với lượt mới; chiến dịch đã dừng trước apply giữ nguyên tới khi khách bấm Tiếp tục).
select count(*) from public.auto_campaigns where status = 'tạm dừng' and note like '%(FB02)%' and updated_at > '<giờ apply>';
```
