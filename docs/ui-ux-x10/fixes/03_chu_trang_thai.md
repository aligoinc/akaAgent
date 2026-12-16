# 03. Chữ trạng thái trống khi trạng thái lạ (vòng 1)

Phát hiện: `fuzz-pure.cjs` `row.emptyStatus` ~37, `row.text` ~29 mỗi hạt giống (data sai cố ý).
Nguyên nhân: `campaignRowView` lấy thẳng `campaign.status`, `switch` không có nhánh mặc định.
Cách sửa: `normalizeCampaignStatus` (cắt khoảng trắng, chữ thường) dùng chung cho lý do ngắn và dòng; nhánh mặc định: trạng thái khác hiện nguyên chữ (viết hoa chữ đầu, tối đa 30 ký tự), rỗng / không phải chữ hiện "Không rõ" (câu mới), không có nút chính.
Giữ nguyên: mọi trạng thái đã biết và trạng thái đang dừng / đang chạy tiếp.
