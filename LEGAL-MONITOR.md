# FinHub – giám sát pháp lý

## Mục đích
Theo dõi tín hiệu thay đổi pháp lý liên quan đến các công cụ kế toán/thuế trong thư viện. Đây là lớp sàng lọc và nhắc việc, không phải dịch vụ tư vấn pháp luật hoặc xác nhận tuân thủ.

## Phạm vi
- `tools.json`: khai báo trạng thái bao phủ pháp lý của 13 công cụ.
- `legal-monitor/coverage.json`: danh mục rà soát, căn cứ đã nhận diện và các chủ đề cần xác minh.
- `legal-monitor/watchlist.json`: nguồn và truy vấn phát hiện.
- `legal-monitor/latest.json`: kết quả lần chạy gần nhất để giao diện đọc.
- `legal-monitor/state.json`: dấu vết so sánh nội dung và URL qua các lần chạy.
- `legal-monitor/history.json`: tối đa 90 lần chạy gần nhất.

## Lịch chạy
GitHub Actions chạy lúc 00:00 UTC (07:00 giờ Việt Nam) mỗi ngày; có thể chạy thủ công bằng workflow_dispatch. Lịch schedule chỉ chạy trên nhánh mặc định của repository. Khi PR chưa merge, các lần chạy push trên nhánh feature chỉ phục vụ kiểm thử.

## Phương pháp hiện tại
1. Tải các trang nguồn được cấu hình, kiểm tra HTTPS và tên miền sau redirect.
2. Chuẩn hóa phần nội dung HTML có thể đọc và so sánh SHA-256 với lần trước.
3. Dùng Bing RSS như một lớp phát hiện kết quả công khai; chỉ chấp nhận URL HTTPS thuộc danh sách domain đã cho phép.
4. Ghi cảnh báo khi nội dung trang thay đổi, có URL chính thức mới hoặc một nguồn/truy vấn không kiểm tra được.
5. Ghi lại thời gian, số lượt kiểm tra thành công/thất bại và lịch sử.

### Giới hạn quan trọng
- Thay đổi hash trang web không đồng nghĩa văn bản pháp luật đã được sửa đổi.
- Kết quả tìm kiếm mới không chứng minh văn bản đã ban hành hoặc có hiệu lực.
- Không có kết quả tìm kiếm không chứng minh không có văn bản mới.
- Một số trang động chỉ được theo dõi qua truy vấn phát hiện, không được hash.
- Trạng thái xanh chỉ có nghĩa là không phát hiện tín hiệu trong phạm vi nguồn công khai đã cấu hình; không có nghĩa công cụ đã tuân thủ pháp luật.
- Các mục `potential` và `unreviewed` là phạm vi cần người phụ trách rà soát sâu, không phải kết luận pháp lý.

## Kết nối CSDL quốc gia về pháp luật
CSDL quốc gia về pháp luật công bố dữ liệu có cấu trúc và tài liệu hướng dẫn kết nối/khai thác. Một số phương thức kết nối dành cho cơ quan, đơn vị có thể yêu cầu đầu mối phối hợp và quyền truy cập qua hạ tầng tích hợp. Repository hiện chưa có endpoint, thông tin cấp quyền hoặc thông tin xác thực được cung cấp cho FinHub; do đó `officialApiConnected=false` là trạng thái trung thực.

Khi có tài liệu kỹ thuật chính thức, quyền khai thác và thông tin tích hợp hợp lệ, có thể bổ sung adapter để đọc các trường:
- số/ký hiệu, loại văn bản, cơ quan ban hành;
- ngày ban hành, ngày hiệu lực, ngày hết hiệu lực;
- hiệu lực toàn bộ/một phần;
- quan hệ sửa đổi, bổ sung, thay thế, bãi bỏ, hợp nhất;
- văn bản căn cứ và văn bản hướng dẫn.

Không lưu khóa/API token trong mã nguồn. Nếu tích hợp được cấp quyền, lưu thông tin xác thực trong GitHub Actions Secrets và giới hạn quyền tối thiểu.

## Quy trình xử lý cảnh báo
1. Mở URL nguồn chính thức và tải văn bản gốc.
2. Xác minh số hiệu, ngày ban hành, ngày hiệu lực và phạm vi áp dụng.
3. Kiểm tra quan hệ sửa đổi/thay thế/bãi bỏ và điều khoản chuyển tiếp.
4. Xác định công cụ, mẫu biểu, mapping, công thức hoặc logic bị ảnh hưởng.
5. Người phụ trách duyệt riêng mọi thay đổi nghiệp vụ trước khi sửa công cụ.

## Trạng thái công cụ
- `confirmed`: đã phát hiện tham chiếu/căn cứ trong mã nguồn hoặc metadata; chưa đồng nghĩa đã xác minh hiệu lực và tuân thủ.
- `potential`: có chức năng/trường dữ liệu có thể chịu tác động pháp lý; cần kiểm tra sâu.
- `unreviewed`: chưa rà soát đầy đủ; không được hiểu là không có căn cứ pháp lý.

## Kiểm thử
Chạy:
```bash
node --test scripts/legal-monitor.test.mjs
node scripts/legal-monitor.mjs
node scripts/validate-finhub.mjs
```
