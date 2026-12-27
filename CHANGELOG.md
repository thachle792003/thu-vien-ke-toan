# Lịch sử phiên bản FinHub

Dùng Semantic Versioning (MAJOR.MINOR.PATCH). Mỗi bản phát hành cập nhật đồng bộ `VERSION.json`, phiên bản giao diện, cache PWA và mục này. Dùng Git commit/tag để khôi phục bản cũ.

## [1.1.0] — 2026-12-27
- Gom 13 công cụ thành 5 nhóm: Doanh Thu, Chi Phí, Đối Chiếu, Báo Cáo, Khác; danh sách thu gọn, mở chi tiết theo từng công cụ.
- Giữ tìm kiếm, ghim, hướng dẫn và giao diện sáng/tối.
- Bổ sung ngày rà soát nghiệp vụ và trạng thái căn cứ pháp lý. Hiện đánh dấu **Chưa xác minh / Chưa rà soát độc lập**.
- Thêm xuất/nhập JSON cho thiết lập FinHub (ghim, giao diện, Profile), không gồm dữ liệu nghiệp vụ của từng công cụ.
- Thêm manifest, biểu tượng, service worker PWA cơ bản và metadata chia sẻ Open Graph.
- Nút góp ý và GA4 chờ cấu hình; chưa gửi analytics khi chưa điền ID.

## [1.0.0] — 2026-12-27 (baseline)
- Mốc nền trước nâng cấp, commit `99ae633d6386a5688b78d06ee02bda9d2e29c6fd`.
