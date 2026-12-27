# FinHub – triển khai miễn phí trên Cloudflare Workers

## Mục tiêu
- Dùng Workers Static Assets và địa chỉ `workers.dev`, không cần tên miền riêng.
- Dùng Cloudflare Access với Email OTP và danh sách email được phép.
- Chỉ xuất bản các tệp FinHub đang dùng; các thư mục lưu trữ, bản nháp và công cụ chưa tích hợp bị loại khỏi gói assets bằng `.assetsignore`.
- Không lưu API token trong mã nguồn. Token chỉ đặt trong GitHub Actions Secrets.

## Điều kiện trước khi triển khai
1. Có tài khoản Cloudflare ở gói Free và quyền quản trị tài khoản.
2. Tạo Worker từ cấu hình `wrangler.jsonc` hoặc để GitHub Actions tạo Worker khi deploy.
3. Sau khi Worker được tạo, lấy URL `https://finhub-team.<subdomain>.workers.dev`.
4. Trong Cloudflare Zero Trust, tạo Access application loại Self-hosted cho đúng hostname Worker.
5. Chọn đăng nhập bằng One-time PIN (Email OTP), tạo Allow policy và chỉ thêm email thành viên được duyệt.
6. Bật bảo vệ cả production Worker domain; không tạo ngoại lệ cho đường dẫn `/tools`, `/tools-upload`, JSON hoặc HTML.
7. Thử truy cập bằng cửa sổ riêng tư và một email không nằm trong Allow list. Truy cập phải bị chặn.

## GitHub Actions Secrets
Tạo hai repository secrets:
- `CLOUDFLARE_API_TOKEN`: API token chỉ có quyền cần thiết để deploy Workers.
- `CLOUDFLARE_ACCOUNT_ID`: Account ID của Cloudflare.

Workflow `.github/workflows/deploy-cloudflare.yml` chỉ deploy khi có commit vào `main` hoặc chạy thủ công. Chưa cấu hình secrets thì workflow sẽ không thể deploy.

## Chuyển đổi an toàn
- Giữ GitHub Pages hiện tại trong giai đoạn thử nghiệm.
- Chỉ sau khi Access đã bật và kiểm thử chặn truy cập trực tiếp thành công mới chuyển đường dẫn sử dụng sang Worker.
- Sau đó mới cân nhắc tắt GitHub Pages và chuyển repository sang Private. Hai thao tác này cần người quản trị thực hiện vì có thể ảnh hưởng đường dẫn hiện tại và quyền truy cập repository.

## Giới hạn chi phí
Cấu hình này không yêu cầu gói trả phí hoặc tên miền riêng. Chỉ dùng gói Free và không bật Workers Paid. Nếu tài khoản hiển thị yêu cầu nâng cấp, phương thức thanh toán hoặc xác nhận chi phí, dừng lại và không tiếp tục.

## Kiểm tra sau triển khai
- Trang chủ và 12 công cụ mở đúng.
- File HTML/JSON của công cụ không thể truy cập khi chưa xác thực Access.
- Email ngoài Allow list bị từ chối.
- Các file archive, backup và công cụ chưa tích hợp không nằm trong static assets.
- Console không có lỗi tải tài nguyên; các thư viện CDN cần thiết vẫn hoạt động.
