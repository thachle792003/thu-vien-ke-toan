# Triển khai quản lý người truy cập FinHub

## Phạm vi

- Tạo Google Sheet riêng tư gồm hai tab "Phân quyền" và "Nhật ký truy cập".
- Google Apps Script kiểm tra mã truy cập phía máy chủ; mã không được nhúng trong HTML/JavaScript công khai.
- Trang chủ, trang cài đặt và trang phiên session.html yêu cầu xác thực trước khi hiển thị/mở phiên.
- Mỗi lần mở phiên công cụ ghi tên hiển thị công cụ vào nhật ký.
- Quản trị viên có thể thêm mã, chặn/mở khóa, xóa tài khoản và xem 20 nhật ký gần nhất.

## Triển khai trong 4 bước

1. **Tạo Apps Script:** mở https://script.google.com, tạo dự án mới, thay nội dung Code.gs bằng toàn bộ mã trong [Code_Access.gs](../Code_Access.gs). Chạy hàm setupAccessControl và cấp quyền. Hàm tự tạo Google Sheet riêng tư, hai tab, lưu Sheet ID vào Script Properties và tạo mã quản trị đầu tiên. Xem Execution log để lấy URL Sheet và mã quản trị; lưu mã ở nơi riêng tư.
2. **Deploy Web App:** chọn Deploy → New deployment → Web app; Execute as: Me; Who has access: Anyone (nếu chính sách tài khoản cho phép). Deploy, cấp quyền nếu được hỏi và sao chép URL kết thúc bằng /exec. Không đưa URL Sheet hoặc mã quản trị vào mã nguồn công khai.
3. **Đăng nhập FinHub:** mở website, nhập URL Web App và mã quản trị ban đầu. Trong menu quản trị, thêm tài khoản Người dùng/Quản trị. Gửi mã riêng cho từng người, không đăng mã trong nhóm công khai.
4. **Kiểm tra vận hành:** đăng nhập bằng một mã Người dùng; mở thử công cụ; kiểm tra hai tab Sheet; thử chặn mã đó rồi mở lại phiên; xác nhận bị từ chối; sau đó mở khóa. Chỉ đưa vào sử dụng sau khi các kiểm tra này thành công.

## Cấu trúc Google Sheet

**Phân quyền:** Mã truy cập | Họ tên | Vai trò | Trạng thái | Lần truy cập cuối | Số lần truy cập.

**Nhật ký truy cập:** Thời gian | Mã truy cập | Họ tên | Hành động / Công cụ đã mở | Trạng thái.

Sheet được tạo trong Drive của tài khoản triển khai và mặc định không chia sẻ công khai. Không thay đổi quyền chia sẻ Sheet sang công khai.

## Lưu ý bảo mật và giới hạn

- GitHub Pages là hosting tĩnh công khai. Lớp xác thực này kiểm soát giao diện FinHub và luồng mở công cụ qua session.html; nó **không thể biến các tệp HTML/JS trong repository công khai thành tài nguyên bí mật**. Người biết URL tệp công cụ có thể truy cập trực tiếp hoặc tải tệp nguồn. Không lưu dữ liệu bí mật hoặc thông tin nhạy cảm trong các công cụ công khai. Muốn bảo vệ nội dung công cụ thực sự, cần chuyển nội dung đó sang dịch vụ có xác thực phía máy chủ.
- Mã truy cập là bearer code: ai có mã đều có thể dùng mã đó. Mã được lưu trong localStorage của trình duyệt và hiển thị trong Sheet riêng tư cho quản trị viên. Không dùng chung mã giữa nhiều người.
- Web App cần chạy dưới tài khoản có quyền với Sheet. Nếu tổ chức không cho phép triển khai Web App với quyền truy cập phù hợp, cần quản trị viên Google Workspace cấu hình.
- Trình duyệt gọi Apps Script bằng POST đơn giản với body JSON dạng text/plain để tránh preflight CORS; Apps Script ContentService có thể chuyển hướng phản hồi sang miền googleusercontent.com. Khả năng đọc phản hồi vẫn phải được kiểm tra trên URL triển khai thật. Nếu trình duyệt báo CORS hoặc không nhận JSON, đăng nhập sẽ bị giữ khóa chứ không tự cho qua.
- Chưa có URL Web App thật nên chưa thể kiểm thử tích hợp Google Sheet/Apps Script trong môi trường người dùng. CI chỉ kiểm tra mã và mô phỏng endpoint; không thay thế bước Deploy và kiểm tra bằng tài khoản thật.
- Đăng nhập lại trang chủ sẽ cập nhật số lần truy cập. Mở công cụ cập nhật lần truy cập cuối và thêm nhật ký nhưng không tăng số lần đăng nhập.

## Cập nhật API cho Quản lý Hợp đồng & Thanh toán nhiều công ty
Sau khi nhận phiên bản mới của FinHub, cần cập nhật mã Code_Access.gs trong cùng dự án Apps Script đang triển khai:
1. Sao lưu nội dung Code_Access.gs hiện tại.
2. Thay nội dung bằng phiên bản mới trong nhánh triển khai đã được duyệt.
3. Lưu và triển khai phiên bản mới của Web App (cập nhật deployment hiện có để giữ nguyên URL nếu Google cho phép).
4. Giữ nguyên quyền truy cập và tài khoản quản trị hiện có; không chạy lại setupAccessControl() nếu Sheet quản trị đã được khởi tạo.
5. Đăng nhập FinHub rồi mở công cụ Quản lý Hợp đồng & Thanh toán. Công cụ sẽ đọc URL và mã truy cập từ phiên đăng nhập hiện có, sau đó gọi các hành động quản lý công ty.
6. Kiểm tra tạo Sheet riêng, lưu/nạp dữ liệu, chuyển công ty, lưu trữ và khôi phục bằng dữ liệu thử trước khi nhập dữ liệu kế toán thật.

Lưu ý: Apps Script chạy với quyền của tài khoản triển khai. Google Spreadsheet mới được tạo trong Drive của tài khoản đó và mặc định không được chia sẻ tự động. Không xóa Sheet quản trị truy cập hoặc Sheet công ty khi đang kiểm thử.
