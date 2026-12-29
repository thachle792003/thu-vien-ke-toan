# FinHub — Thư viện công cụ kế toán

FinHub là thư viện các công cụ kế toán, kiểm toán, thuế và vận hành khách sạn chạy trên trình duyệt.

**Website:** https://thachle792003.github.io/thu-vien-ke-toan/

**Phiên bản:** 1.11.5

## Cấu trúc repository

- `tools/`: các công cụ HTML đang được FinHub khai báo và sử dụng.
- `assets/tool-covers.svg`: bộ ảnh SVG đại diện cho từng công cụ.
- `resources/`: tài liệu hướng dẫn và tệp tham khảo đi kèm.
- `archive/source-packages/`: gói nguồn được giữ lại để dự phòng.
- `archive/pending-review/`: gói chưa đủ dữ liệu để xác định công cụ bên trong; chưa đưa vào FinHub.
- `backups/`: bản sao lưu giao diện cũ.
- `tools.json`: danh mục công cụ.
- `guides.json`: hướng dẫn theo từng công cụ.
- `laws-data.json`: dữ liệu văn bản cho mục Tra cứu luật.
- `legal-lookup/`: công cụ tra cứu văn bản pháp luật, hiển thị trong vùng nội dung FinHub.
- `tools/tieng-anh-ke-toan/`: công cụ học tiếng Anh chuyên ngành kế toán, hiển thị trong vùng nội dung FinHub.
- `assets/finhub-meo-mo-transparent.webp`: ảnh Mèo Mỡ gốc đã tách nền, hiển thị như watermark phía sau nội dung.

## Phiên bản

- Phiên bản hiện tại: **1.11.4** (`VERSION.json`).
- Lịch sử thay đổi: `CHANGELOG.md`; Git commit là mốc khôi phục.
- Dùng Semantic Versioning: MAJOR thay đổi không tương thích, MINOR thêm tính năng, PATCH sửa lỗi.

## Tra cứu luật

Mục **Tra cứu luật** trên thanh điều hướng hiển thị công cụ Tra cứu Luật Thuế & Kế toán ngay trong FinHub; dữ liệu và ghi chú vẫn lưu cục bộ trên trình duyệt. Dữ liệu văn bản nằm tại `laws-data.json`; ghi chú, văn bản ghim và văn bản người dùng tự thêm được lưu cục bộ trong trình duyệt.

## Cấu hình tùy chọn

- `config.js`: điền URL Google Form vào `feedbackFormUrl` và mã GA4 vào `ga4MeasurementId`. Để trống thì analytics tắt; nút góp ý báo chưa cấu hình.
- PWA lưu bộ khung FinHub, danh mục công cụ, hướng dẫn và dữ liệu sảnh để hỗ trợ mở thư viện khi ngoại tuyến. Công cụ chưa từng mở hoặc phụ thuộc thư viện CDN bên ngoài vẫn có thể cần Internet.
- GitHub Personal Access Token mặc định chỉ lưu trong `sessionStorage`; chỉ lưu lâu dài trong `localStorage` khi người dùng chủ động bỏ chọn chế độ phiên.
- Sao lưu JSON chỉ gồm mục ghim, giao diện và Profile, không gồm dữ liệu nghiệp vụ.

## Thêm công cụ mới

Xem [Hướng dẫn thêm công cụ](HUONG_DAN_THEM_CONG_CU.md). Mỗi công cụ cần có thư mục riêng trong `tools/<tool-id>/`, file `index.html`, ảnh đại diện và một mục hướng dẫn tương ứng.

## Lưu ý dữ liệu

Repository và GitHub Pages này là công khai. Không tải lên bảng lương thật, dữ liệu nhân viên, hóa đơn, thông tin nhà cung cấp, dữ liệu khách sạn, mật khẩu, token hoặc dữ liệu kế toán nội bộ. Các công cụ xử lý trong trình duyệt không đồng nghĩa với việc dữ liệu đã được bảo vệ khỏi người sử dụng chung thiết bị.

Các gói trong `archive/pending-review/` chưa được kiểm tra nội dung và không được khai báo trong FinHub.
