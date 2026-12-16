# 04. Lịch tuần / tháng hiện lộn thứ tự, lặp, quá dài (vòng 1)

Phát hiện: `fuzz-pure.cjs` `overview.weekOrder` ~30, `overview.monthDays` ~3, `overview.length` ~6 mỗi hạt giống, trên data thật ("3,4,5,6,8,7,2"; "01, 02, …, 31"; lỗi gõ "…,14,1,5,16,…").
Nguyên nhân: `describeCampaignSchedule` hiện chuỗi đúng như lưu.
Cách sửa: đọc ngày đúng như bộ chạy (`parseNumberList`, campaignRepository.ts: tách dấu phẩy, số nguyên trong khoảng, bỏ trùng, sắp tăng); đủ 7 ngày → "Mọi ngày trong tuần", đủ 31 → "Mọi ngày trong tháng" (câu mới); tháng gộp ≥3 ngày liền thành "a–b", quá 6 đoạn → "N ngày mỗi tháng" (câu mới); giờ dừng sai (25:61) thì bỏ.
Giữ nguyên: câu Hằng ngày, giờ, ngày kết thúc.
