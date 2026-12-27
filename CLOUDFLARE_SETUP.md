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
4. Mở Workers & Pages > chọn Worker `finhub-team` > tab Access > Protect this Worker behind Access.
5. Chọn `All traffic` để bảo vệ production và preview; không chỉ bảo vệ trang chủ.
6. Trong Cloudflare Zero Trust, bật One-time PIN (Email OTP), tạo Allow policy và chỉ thêm email thành viên được duyệt.
7. Không tạo bypass cho đường dẫn `/tools`, `/tools-upload`, JSON hoặc HTML. Worker cũng tự trả 403 nếu không nhận được danh tính đã xác thực từ Worker-level Access.
8. Thử truy cập bằng cửa sổ riêng tư và một email không nằm trong Allow list. Truy cập phải bị chặn.

## GitHub Actions Secrets
Tạo hai repository secrets:
- `CLOUDFLARE_API_TOKEN`: API token chỉ có quyền cần thiết để deploy Workers.
- `CLOUDFLARE_ACCOUNT_ID`: Account ID của Cloudflare.

Workflow `.github/workflows/deploy-cloudflare.yml` chỉ deploy khi có commit vào `main` hoặc chạy thủ công. Chưa cấu hình secrets thì workflow sẽ không thể deploy.

## Cơ chế fail-closed
`worker.js` kiểm tra `ctx.access` và danh tính email trước khi trả bất kỳ static asset nào. Nếu Worker-level Access chưa được bật hoặc không có danh tính hợp lệ, Worker trả HTTP 403. Vì vậy, sau khi deploy nhưng trước khi bật Access, website sẽ tạm thời không mở được thay vì bị công khai.

## Chuyển đổi an toàn
- Giữ GitHub Pages hiện tại trong giai đoạn thử nghiệm.
- Trước khi hợp nhất thay đổi làm bỏ màn hình mật khẩu giả, phải tắt GitHub Pages cũ hoặc bảo đảm nó không còn là đường truy cập công khai. Nếu chưa làm bước này, giữ nguyên `main`.
- Chỉ sau khi Access đã bật và kiểm thử chặn truy cập trực tiếp thành công mới chuyển đường dẫn sử dụng sang Worker.
- Sau khi Worker chạy ổn định, chuyển repository sang Private để bảo vệ mã nguồn. Thao tác đổi quyền riêng tư và tắt GitHub Pages cần người quản trị xác nhận vì có thể ảnh hưởng đường dẫn hiện tại.

## Giới hạn chi phí và mức độ phù hợp
Cấu hình này không yêu cầu gói trả phí hoặc tên miền riêng. Chỉ dùng gói Free và không bật Workers Paid. Nếu tài khoản hiển thị yêu cầu nâng cấp, phương thức thanh toán hoặc xác nhận chi phí, dừng lại và không tiếp tục.

Cloudflare mô tả `workers.dev` phù hợp cho dự án cá nhân/thử nghiệm, không phải lựa chọn khuyến nghị cho hệ thống nghiệp vụ trọng yếu. Vì vậy, phương án miễn phí này phù hợp để chạy thử nội bộ; không xem đây là nơi lưu trữ hoặc xử lý duy nhất cho dữ liệu kế toán nhạy cảm. Cần hoàn tất kiểm toán hành vi mạng của 12 công cụ trước khi dùng dữ liệu thật.

## Kiểm tra sau triển khai
- Trang chủ và 12 công cụ mở đúng.
- File HTML/JSON của công cụ không thể truy cập khi chưa xác thực Access.
- Email ngoài Allow list bị từ chối.
- Các file archive, backup và công cụ chưa tích hợp không nằm trong static assets.
- Console không có lỗi tải tài nguyên; các thư viện CDN cần thiết vẫn hoạt động.
