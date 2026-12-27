# PIN Invoice Automation (v3.1.0) — Hệ thống Quản lý & Thu thập Hóa đơn Đầu vào Outlook Web

Hệ thống Chrome Extension Manifest V3 chạy **100% cục bộ trên trình duyệt Chrome**, tích hợp trực tiếp với **New Outlook Web** (`outlook.office.com`, `outlook.office365.com`, `outlook.live.com`, `outlook.cloud.microsoft`), không cần máy chủ ngoài, không cần đăng ký Microsoft Graph API hay Power Automate, không lưu mật khẩu và **không tự ý gửi, xóa, di chuyển hay đánh dấu đã đọc email**.

## 1. Hướng dẫn cài đặt / cập nhật trên Chrome
1. Giải nén tệp `pin-invoice-automation.zip` vào một thư mục trên máy (ví dụ `D:\PIN_Extension\`).
2. Mở Chrome và truy cập `chrome://extensions/`.
3. Bật **Chế độ dành cho nhà phát triển (Developer mode)** ở góc trên bên phải.
4. Nếu cài mới: bấm **Tải tiện ích đã giải nén (Load unpacked)** và chọn thư mục vừa giải nén. Nếu cập nhật: giải nén đè vào thư mục cũ rồi bấm biểu tượng **Tải lại (Reload)** trên thẻ **PIN Invoice Automation**.
5. Bấm biểu tượng **PIN Invoice** trên thanh công cụ Chrome → chọn **Mở Dashboard**.
6. Bấm **F5** tải lại tab Outlook Web đang mở để tiện ích kết nối đồng bộ.

## 2. Hướng dẫn sử dụng nhanh các phân hệ
- **Tổng quan (Dashboard):** Xem toàn bộ 11 chỉ số hộp thư & hóa đơn theo **Hôm nay / Tháng / Năm / Khoảng ngày tùy chọn**. Bấm trực tiếp vào bất kỳ thẻ KPI nào để đi thẳng tới danh sách dữ liệu chi tiết tương ứng, hoặc xem bảng **Đối soát nhanh Email ↔ Hóa đơn ↔ Tệp đính kèm**.
- **Outlook tích hợp:** Giao diện 3 cột giống Outlook (Thư mục & Bộ lọc bên trái, Danh sách email ở giữa, Ngăn đọc nội dung bên phải). Tìm theo tên công ty, người gửi, tiêu đề, số hóa đơn, ngày gửi. Bấm **"Mở & Kiểm tra email gốc"** để nhảy đúng tới email đó trên Outlook Web.
- **Quét & Tải tự động:** Chọn thư mục Outlook và khoảng ngày cần quét → bấm **"Quét hàng loạt (có Checkpoint)"**. Nếu bị gián đoạn giữa chừng, bấm **"Tiếp tục quét từ Checkpoint"** để quét tiếp mà không quét lại từ đầu. Tích chọn các email chưa tải đủ tệp → bấm **"Tải & Lưu hàng loạt email đã chọn"**.
- **Xác nhận & Kiểm soát:** Danh sách riêng cho các hóa đơn **Chờ xác nhận** hoặc **Cảnh báo thủ công** (thiếu MST, lệch cộng tiền, sai MST người mua, PDF scan cần OCR). Bấm **"Xem trước & Xác nhận"** để xem PDF, sửa/xác nhận thông tin, chọn thư mục lưu riêng (nếu cần) và tích **"Ghi nhớ mapping Người gửi → MST & Tên NCC"** cho các lần quét sau.
- **Lưu trữ chuẩn hóa:** Toàn bộ tệp PDF/XML của cùng một nhà cung cấp được gom chung vào `PIN_HOA_DON/<Năm>/Thang_<MM>/<MST_TEN_NCC>/<TEN_NCC>_<NGAY_HD>_HD_<SO_HD>.<ext>` và không bao giờ tự ghi đè file cũ.
- **Đối soát & Báo cáo + Xuất Excel:** Kiểm tra số lượng email ↔ hóa đơn ↔ tệp đính kèm, truy ngược từ hóa đơn đã lưu về email gốc và xuất Excel `.xlsx` 3 sheet có công thức `SUM`.

## 3. Kiểm thử tự động
Chạy bộ kiểm thử đơn vị bằng Node.js:
```bash
node artifacts/file_generation/ttl=63d/intermediate/run_tests.js
```
