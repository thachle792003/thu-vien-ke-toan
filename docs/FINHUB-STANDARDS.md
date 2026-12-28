# FinHub — Quy tắc chung về giao diện và phát triển

**Phạm vi áp dụng:** sảnh chờ, thư viện công cụ, phiên công cụ và các khu vực sẽ được tích hợp tiếp theo.

## 1. Nguyên tắc sản phẩm
- Ưu tiên tối giản, dễ đọc và thao tác nhanh; chỉ hiển thị nội dung phục vụ tác vụ hiện tại.
- Không thêm thẻ thống kê, bảng điều khiển, banner, nút hoặc thông tin trùng lặp nếu không giải quyết nhu cầu cụ thể.
- Mỗi khu vực có một mục đích chính; nội dung chi tiết chỉ mở khi người dùng yêu cầu.
- Không đổi tên, xóa hoặc di chuyển chức năng đã được sử dụng nếu chưa có phê duyệt.

## 2. Ngôn ngữ và trình bày
- Nội dung giao diện mặc định bằng tiếng Việt có dấu, UTF-8; dùng font hỗ trợ tiếng Việt.
- Dùng cùng hệ thống token màu, kiểu chữ, khoảng cách, bo góc, đường viền, trạng thái hover/focus và kích thước điều hướng.
- Tiêu đề, nhãn, nút và thông báo phải ngắn, nhất quán; tránh dùng nhiều cách gọi cho cùng một hành động.
- Không dùng màu sắc hoặc hiệu ứng chỉ để trang trí. Trạng thái quan trọng phải có chữ, không chỉ dựa vào màu.
- Responsive theo tối thiểu ba vùng: điện thoại, tablet và desktop; không tràn ngang, chồng chữ hoặc che nội dung.
- Tôn trọng `prefers-reduced-motion`, bàn phím, focus nhìn thấy được và nhãn truy cập cho điều khiển.

## 3. Điều hướng và bố cục
- Sidebar, header và vùng nội dung phải có cấu trúc, chiều cao, khoảng cách và hành vi thống nhất.
- Mỗi trang chỉ có một điều hướng chính; trạng thái mục đang chọn phải rõ ràng.
- Nút quay về sảnh, mở thư viện và mở công cụ phải có hành vi dự đoán được.
- Trên mobile, menu phải mở/đóng được bằng nút, đóng khi chọn khu vực phù hợp và không che nội dung ngoài ý muốn.
- Phiên công cụ không tự ý xóa hoặc ghi đè localStorage, IndexedDB hay dữ liệu của công cụ khác.

## 4. Thành phần và tương tác
- Ưu tiên thành phần dùng lại được thay vì tạo nhiều biến thể gần giống.
- Một hành động chính chỉ nên có một nút chính; hành động phụ dùng kiểu nhẹ hơn.
- Trạng thái tải, rỗng, lỗi và thành công cần ngắn gọn, có hướng xử lý tiếp theo.
- Không để nút giả, liên kết hỏng, vùng bấm quá nhỏ hoặc hành động không có phản hồi.
- Không tự động chạy hành động có thể thay đổi dữ liệu nguồn, gửi dữ liệu ra ngoài hoặc xóa dữ liệu khi chưa có xác nhận phù hợp.

## 5. Bảo toàn dữ liệu và bảo mật
- Chạy quét mẫu credential có độ tin cậy cao trên các tệp văn bản được Git theo dõi trước khi merge.
- Không đưa dữ liệu kế toán, nhân sự, khách sạn, thông tin nhà cung cấp, mật khẩu, token hoặc bí mật vào repository công khai.
- Không ghi token/API key vào mã nguồn, URL, log hoặc thông báo lỗi.
- Chỉ sao lưu/khôi phục đúng phạm vi được mô tả; không tuyên bố backup giao diện là backup dữ liệu nghiệp vụ.
- Khi thay đổi storage, migration hoặc cấu trúc dữ liệu, phải có kiểm thử tương thích ngược và bảo toàn dữ liệu.
- Xử lý dữ liệu hiển thị bằng escaping; không đưa nội dung không tin cậy trực tiếp vào HTML.

## 6. Quy tắc mã nguồn
- Ưu tiên sửa nguyên nhân gốc với thay đổi nhỏ, có thể hoàn tác.
- Không thêm thư viện, dịch vụ ngoài hoặc kiến trúc mới nếu trình duyệt có thể đáp ứng.
- Tránh CSS override chồng lớp, selector trùng lặp, mã chết và logic lặp. Chỉ dọn dẹp khi có thể chứng minh không còn được sử dụng.
- Tách dữ liệu cấu hình khỏi logic khi phù hợp; không hard-code thông tin thay đổi thường xuyên.
- Giữ ID kỹ thuật bằng tiếng Anh; văn bản người dùng nhìn thấy bằng tiếng Việt.

## 7. Tiêu chuẩn kiểm thử trước khi merge
- JSON, manifest, đường dẫn, ảnh, tài liệu hướng dẫn và liên kết nội bộ hợp lệ.
- JavaScript phải qua kiểm tra cú pháp; không có lỗi runtime/console chưa được giải thích trong các luồng đã kiểm tra.
- Smoke test toàn bộ công cụ: HTTP thành công, trang hiển thị, không có lỗi JavaScript khi khởi chạy.
- Kiểm thử riêng các luồng nghiệp vụ quan trọng bằng dữ liệu tổng hợp: nhập, kiểm tra, tính toán, xuất, trùng lặp, dữ liệu rỗng/lỗi và lưu/khôi phục.
- Kiểm thử giao diện desktop/mobile: sidebar, header, tìm kiếm, lọc, mở công cụ, quay lại, reload và trạng thái rỗng.
- Kiểm thử không làm mất dữ liệu: dữ liệu cũ, localStorage, IndexedDB, dữ liệu công cụ khác và lịch sử.
- Không đánh đồng “trang tải thành công” với “nghiệp vụ đã được kiểm thử đầy đủ”.
- Mọi kết quả phải ghi rõ PASS, FAIL hoặc NOT TESTED; không bỏ qua lỗi chỉ vì trang vẫn mở được.

## 8. Quy trình thay đổi
1. Xác định phạm vi và tiêu chí chấp nhận.
2. Đọc mã nguồn và kiểm tra hành vi hiện tại.
3. Nêu tác động và rủi ro; giữ nguyên nghiệp vụ ngoài phạm vi.
4. Sửa theo từng phần nhỏ.
5. Chạy test liên quan và regression test.
6. Tạo PR kèm danh sách file, kết quả test và phần chưa kiểm chứng.
7. Chỉ merge/phát hành khi đã có phê duyệt cần thiết.

## 9. Ranh giới phạm vi đợt hiện tại
Đợt rà soát giao diện hiện tại ưu tiên sảnh chờ, thư viện công cụ, shell phiên công cụ và khả năng khởi chạy 17 công cụ. Các khu vực Tra cứu luật, Tiếng Anh kế toán và Tiện ích khác sẽ được rà soát theo cùng bộ quy tắc trong giai đoạn tiếp theo, không tự ý tái thiết kế trong đợt này.
