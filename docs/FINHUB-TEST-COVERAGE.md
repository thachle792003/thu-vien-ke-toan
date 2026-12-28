# Ma trận kiểm thử FinHub

Tài liệu này phân biệt rõ **kiểm tra khởi động** với **kiểm thử luồng nghiệp vụ**. Trang mở được không đồng nghĩa với việc công thức, import, đối chiếu hoặc xuất báo cáo đã được xác minh.

## Kiểm thử nền tảng

| Nhóm | Phạm vi | Mức xác nhận |
|---|---|---|
| Sảnh FinHub | Truy cập công khai không đăng nhập, mở phiên công cụ, giữ dữ liệu localStorage/IndexedDB, hướng dẫn theo công cụ, Dark Mode, Mèo Mỡ desktop/mobile, panel pháp lý | PASS trong browser smoke |
| Thư viện công cụ | Nhóm danh mục từ tools.json, tìm kiếm, trạng thái không có kết quả, ghim/yêu thích | PASS |
| Thanh điều hướng phiên | Chiều rộng sidebar 248px, màu điều hướng active theo design token sảnh | PASS |
| Workspace Backup | Export storage, che secret mặc định, IndexedDB record/key, Blob, ArrayBuffer, Date, SHA-256, bảo toàn nguồn, không gọi mạng ngoài | PASS |
| Hợp đồng & Thanh toán | Migration dữ liệu cũ, invoice register, OCR, chặn hóa đơn trùng, DNTT nhiều dòng, phụ lục theo ngày hiệu lực, thanh toán một phần, đối chiếu số dư, backup/restore | PASS với dữ liệu giả lập |
| Multi-company | Registry riêng, tạo spreadsheet, save/load, archive/restore, cô lập theo access code, chuyển workspace trên UI | PASS với dữ liệu giả lập |
| PWA | Precache shell, JSON cache không phụ thuộc query string, mở thư viện và tìm kiếm ngoại tuyến | PASS; chỉ cam kết cho sảnh/thư viện |
| GitHub PAT | Mặc định sessionStorage khi chưa có token đã lưu; vẫn giữ lựa chọn localStorage cũ | PASS trong smoke test |
| Secret scan | Quét mẫu credential phổ biến trên tệp văn bản Git theo dõi; không in giá trị bí mật | PASS — 79 tệp văn bản, không phát hiện mẫu credential độ tin cậy cao |

## Kiểm thử theo 17 công cụ

| Công cụ | Kiểm tra khởi động | Luồng nghiệp vụ sâu đã có | Giới hạn còn lại |
|---|---|---|---|
| SMART QUERY | PASS | Chưa có | Chưa kiểm tra import, truy vấn và kết quả đối chiếu |
| AI FILE PREPROCESSOR | PASS | PASS — nhập TXT, giữ nội dung, tạo Markdown, bật xuất và xóa kết quả | Chưa kiểm tra PDF/Excel lớn |
| ONE FOR ALL | PASS | Chưa có | Chưa kiểm tra import và logic đối chiếu |
| SMART AUDIT | PASS | Chưa có | Chưa kiểm tra mapping, phân tích và báo cáo |
| PIN FINANCIAL INTELLIGENCE | PASS | PASS — tạo 6 doanh nghiệp giả lập, chuyển doanh nghiệp và kiểm tra kỳ không lẫn | Chưa kiểm tra đầy đủ nhập BCTC, công thức, cảnh báo và xuất báo cáo |
| LẬP TỜ KHAI THUẾ TNCN | PASS | Chưa có | Chưa kiểm tra tính toán và xuất tờ khai với bộ dữ liệu chuẩn |
| TỔNG HỢP TỜ KHAI GTGT & TNCN | PASS | Chưa có | Chưa kiểm tra đọc XML thực tế và đối chiếu tổng hợp |
| OPERA VAT CONTROL | PASS | PASS — self-test dịch công thức, mở rộng vùng, ghi công thức ExcelJS và chuyển kiểu số an toàn | Chưa kiểm tra import workbook và đối chiếu FO/FB/SPA/Bảng kê |
| POS 3-WAY RECONCILIATION | PASS | PASS — self-test tích hợp phải báo thành công 100% | Chưa kiểm tra toàn bộ ba workbook đầu vào và file kết quả |
| FO CASH FLOW FORECAST | PASS | Chưa có | Chưa kiểm tra nhập dữ liệu và dự báo dòng tiền |
| HOTEL COST & SALES AUTOMATION | PASS | Chưa có | Chưa kiểm tra mapping, tính cost và sales |
| BEETRACT INVENTORY CONVERTER | PASS | PASS — nạp workbook demo, nhận diện 3 dòng tài sản và trạng thái dữ liệu mẫu | Chưa kiểm tra chuyển đổi workbook vận hành đầu vào/đầu ra |
| TẠO PHIẾU LƯƠNG | PASS | Chưa có | Chưa kiểm tra đọc bảng lương và xuất phiếu |
| PIN INVOICE AUTOMATION | PASS — trang khởi chạy | Chưa có | Chưa chạy Chrome Extension runtime, quyền Outlook hoặc tải hóa đơn thật |
| HOADONXML | PASS — trang khởi chạy | Chưa có | Chưa chạy Chrome Extension runtime và xử lý XML thật |
| SO SÁNH NHANH 2 FILE | PASS | PASS — dữ liệu CSV giả lập, dòng thay đổi/thêm/xóa và trạng thái bật xuất | Chưa xác minh nội dung file XLSX/CSV tải xuống |
| QUẢN LÝ HỢP ĐỒNG & THANH TOÁN | PASS | PASS — các luồng chi tiết được mô tả ở phần nền tảng | Không dùng dữ liệu vận hành thật trong CI |

**PASS khởi động** chỉ xác nhận trang trả HTTP 200, có tiêu đề/nội dung và không phát sinh lỗi JavaScript trong lượt smoke. **Chưa có** nghĩa là chưa có kiểm thử luồng nghiệp vụ tự động đủ sâu, không phải kết luận công cụ bị lỗi.

## Giới hạn kiểm thử hiện tại

- Các test nghiệp vụ tự động dùng browser context riêng và dữ liệu tổng hợp; không ghi vào dữ liệu thật của người dùng.
- Hai trang PIN Invoice Automation và HoaDonXML là launcher; extension runtime, quyền Outlook và quyền trình duyệt chưa được xác minh trong CI.
- PWA hiện bảo đảm sảnh/thư viện và dữ liệu danh mục ngoại tuyến; công cụ chưa mở lần nào hoặc phụ thuộc CDN ngoài có thể vẫn cần Internet.
- Chưa có kiểm thử hiệu năng định lượng trên thiết bị người dùng, kiểm thử tải đồng thời, kiểm thử WCAG đầy đủ hoặc kiểm thử xâm nhập.
- Secret scan đã kiểm tra 79 tệp văn bản được Git theo dõi và không phát hiện mẫu credential độ tin cậy cao. Tệp nhị phân như XLSX/PDF không được quét nội dung; bộ lọc này không thay thế GitHub Secret Scanning, CodeQL, rà soát thủ công hoặc thu hồi khóa đã lộ.
- Các workbook mẫu đang được liên kết từ `resources/opera-vat-control` và `resources/hotel-cost-sales` cần được chủ sở hữu xác nhận là dữ liệu giả lập/đã ẩn danh trước khi coi là an toàn cho repository công khai.

## Điều kiện mở rộng kiểm thử

1. Mỗi công cụ phải có bộ fixture tổng hợp, không chứa dữ liệu khách sạn/kế toán thật.
2. Kiểm tra cả kết quả tính toán, số dòng, tổng tiền, sai lệch và các trường hợp dữ liệu trống/trùng/sai định dạng.
3. Kiểm tra file xuất bằng cách mở lại và xác minh sheet, header, kiểu dữ liệu, công thức và tổng số.
4. Các thao tác ghi sổ, gửi hóa đơn, ghi nhận thanh toán hoặc cập nhật dữ liệu nguồn phải được mô phỏng; CI không thực hiện trên hệ thống thật.
5. Chỉ nâng trạng thái từ “Chưa có” lên “PASS” khi có fixture, assertion và log CI tương ứng.
