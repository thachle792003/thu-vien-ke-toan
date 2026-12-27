BEETRACK IMAGE ASSISTANT v2.3.0

CÀI ĐẶT / NÂNG CẤP
1. Giải nén file ZIP mới.
2. Mở Chrome và truy cập chrome://extensions
3. Bật Developer mode (Chế độ dành cho nhà phát triển).
4. Chọn Load unpacked (Tải tiện ích đã giải nén) và trỏ tới thư mục Beetrack_Image_Assistant_v2.3 (hoặc gỡ bản cũ rồi tải lại).
5. Tải lại trang https://ttcplaza-danang.beetrack.vn/

CẢI TIẾN GIAO DIỆN & TỈ LỆ MÁY TÍNH TRONG v2.3.0
- Khắc phục xung đột CSS với Beetrack (lớp .show của Bootstrap làm 3 ảnh xếp dọc thành dải ngang dẹt): đổi sang .bia-open và khóa grid 3 cột ngang bằng !important.
- Mở rộng khung công cụ hợp lý cho màn hình máy tính (520px, giới hạn chiều cao theo viewport, tiêu đề cố định kèm nút thu gọn "−", phần thân cuộn mượt để KHÔNG bao giờ tràn khỏi đỉnh màn hình).
- Ảnh kết quả hiển thị nguyên tỉ lệ gốc (object-fit: contain, khung 128px) trên nền xám nhạt để nhìn rõ toàn bộ sản phẩm mà không bị cắt đầu/cuối.
- Thêm chế độ bấm vào ảnh (kết quả tìm kiếm hoặc ảnh chờ) để phóng to toàn màn hình (nhấn Esc hoặc bấm ra ngoài để đóng).
- Ẩn triệt để thẻ <input id="bia-filepicker"> nội bộ để không lộ nút "Choose Files / No file chosen" ở cuối bảng.
- Rút gọn các khu vực phụ (vùng kéo thả, tùy chọn chất lượng) cho thoáng và cân đối.

GIỮ NGUYÊN TOÀN BỘ TÍNH NĂNG CŨ
- Tìm tự động 3 ảnh phù hợp từ mạng (Bing Images -> Openverse -> Wikimedia Commons).
- Nút "Gán ảnh này" (tải về, chuyển JPEG chuẩn, lưu giữ kèm nhãn từ khóa và gửi thẳng) và "+ Lưu chờ".
- Ctrl + V toàn trang và kéo thả ảnh.
- Tự động chuyển sang JPEG chuẩn (nền trắng #FFFFFF cho ảnh trong suốt, kiểm tra byte FF D8 FF).
- Giữ nguyên ảnh cho đến khi tự hủy (IndexedDB), chọn nhiều ảnh, gắn mã hình/ghi chú riêng.
- Không mở cửa sổ chọn tệp nếu trường tải ảnh đã sẵn sàng (kèm page-hook.js khi bắt nút thủ công).
- Hỏi xác nhận trước khi thay thế ảnh cũ và kiểm tra phản hồi DOM thực tế.
