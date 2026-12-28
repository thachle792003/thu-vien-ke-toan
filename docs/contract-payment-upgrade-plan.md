# Kế hoạch nâng cấp — Quản lý Hợp đồng & Thanh toán

## Trạng thái
- Nhánh triển khai: `feature/contract-payment-workflow-v2`
- Bản chính hiện tại được giữ nguyên; chưa hợp nhất vào `main`.
- Phạm vi nghiệp vụ đã được người dùng duyệt.
- Bước đầu đã chuẩn hóa tên hiển thị và font tiếng Việt.
- Đã bổ sung tab **Nhà cung cấp**, biểu mẫu tạo NCC và danh sách tra cứu.
- Đã thêm kiểm tra trùng mã NCC và MST khi tạo mới; MST được chuẩn hóa về chữ số để tránh trùng do dấu cách/ký tự phân cách.
- Dữ liệu hợp đồng cũ được chuyển đổi bổ sung thành hồ sơ NCC và liên kết bằng `supplierId`; giữ nguyên mã hợp đồng, nội dung và các trường lịch sử.
- Khi tạo hợp đồng mới, hệ thống liên kết NCC theo MST trước, sau đó theo mã NCC; nếu thông tin mã và MST xung đột thì chặn lưu để người dùng rà soát.
- Đã kiểm tra cú pháp JavaScript của trang sau thay đổi.
- Đã chạy kiểm thử mô phỏng hàm chuyển đổi dữ liệu cũ: hợp đồng cùng MST được gom về một NCC; cùng mã NCC nhưng khác MST được tách thành hồ sơ riêng; khác mã nhưng cùng MST được liên kết chung.
- Chưa có lượt GitHub Actions mới được ghi nhận cho các commit triển khai NCC; chưa có kiểm thử giao diện trên trình duyệt với dữ liệu thật.
- Phần danh mục NCC mới chưa được kiểm thử trên dữ liệu thực; chưa coi đây là bản sẵn sàng vận hành.

## Quy trình nghiệp vụ được duyệt
1. Quản lý danh mục nhà cung cấp; một nhà cung cấp có nhiều hợp đồng.
2. Tiếp nhận PDF/ảnh scan hợp đồng, phụ lục, hóa đơn và chứng từ; OCR nhận diện, phân loại; dữ liệu không chắc chắn phải chờ người dùng xác nhận.
3. Quản lý hợp đồng, phụ lục và lịch sử điều chỉnh; không ghi đè mất lịch sử.
4. Lưu file gốc trên Google Drive; lưu dữ liệu có cấu trúc và liên kết trên Google Sheets. Chỉ báo đồng bộ thành công khi nhận được xác nhận thực tế.
5. Lập DNTT gồm đúng hai loại: **Tạm ứng** và **Thanh toán**. Không có hoàn ứng/quyết toán hoàn ứng.
6. Một hợp đồng có thể có nhiều DNTT theo nhiều đợt. Một DNTT có thể chứa nhiều hóa đơn và nhiều dòng khoản chi, tất cả cùng thuộc một hợp đồng.
7. Theo dõi riêng tiền tạm ứng thực tế, tiền thanh toán thực tế, DNTT chờ xử lý và số dư hợp đồng. Có thể tạm ứng một phần rồi thanh toán phần còn lại hoặc theo nhiều lần.
8. Báo cáo danh sách nhà cung cấp, hợp đồng, DNTT, lịch sử thanh toán, số dư và tình trạng hồ sơ.

- Đã bổ sung phụ lục hợp đồng theo dạng append-only: số phụ lục, nội dung, ngày ký, ngày hiệu lực, mức điều chỉnh tăng/giảm, trạng thái hiệu lực và liên kết file.
- Giá trị hợp đồng gốc `totalValue` được giữ nguyên; giá trị hiện hành được tính bằng giá trị gốc cộng các điều chỉnh của phụ lục đã có hiệu lực. Phụ lục chưa có hiệu lực không ảnh hưởng giá trị hiện hành.
- Kiểm tra trùng số phụ lục trong cùng hợp đồng; chặn điều chỉnh khiến giá trị hợp đồng âm; phụ lục đánh dấu đã có hiệu lực bắt buộc có ngày hiệu lực.
- Đã đưa giá trị hiện hành vào kiểm tra vượt ngân sách, tổng quan, chi tiết và bảng kê xuất; CSV phân biệt giá trị gốc, điều chỉnh và giá trị hiện hành.
- Phụ lục được lưu cục bộ và ghi nhật ký thao tác; chưa gửi qua endpoint Google Sheets cũ vì endpoint `no-cors` không xác nhận được kết quả ghi.

## Phạm vi giao diện
- Tổng quan
- Nhà cung cấp
- Hợp đồng & Phụ lục
- Đề nghị thanh toán
- Theo dõi thanh toán
- Kho hồ sơ & Đồng bộ

## Thành phần phải loại bỏ hoặc thay thế
- Nhãn Newtown Diamond và các tên file xuất mang thương hiệu này.
- Nguồn quỹ cố định Quỹ vận hành/Quỹ bảo trì và các biểu đồ/bộ lọc chỉ phục vụ mô hình đó.
- Vai trò Maker/Checker giả lập bằng lựa chọn giao diện; không mô tả đó là kiểm soát phê duyệt thật.
- Chức năng hoàn ứng.
- Đồng bộ Google Sheets kiểu `no-cors` không xác nhận được kết quả ghi.
- Lưu file scan lớn dạng Data URL trong localStorage làm kho chính.

## Nguyên tắc dữ liệu
- Không tự động xóa, ghi đè hoặc di chuyển dữ liệu lịch sử.
- Sao lưu và có phương án quay lui trước khi đổi cấu trúc dữ liệu.
- Tạo khóa liên kết ổn định giữa nhà cung cấp, hợp đồng, phụ lục, hóa đơn, DNTT, dòng DNTT, giao dịch thanh toán và file Drive.
- Không tự ghép OCR khi độ tin cậy thấp hoặc có nhiều hợp đồng cùng nhà cung cấp phù hợp.
- Không coi duyệt DNTT là đã chi tiền; trạng thái đã thanh toán phải dựa trên giao dịch chi thực tế được ghi nhận.
- Một DNTT chỉ được tham chiếu một hợp đồng; các hóa đơn/dòng chi trong DNTT phải cùng hợp đồng.
- Kiểm tra tổng tạm ứng + thanh toán thực tế và các khoản đã cam kết so với giá trị hợp đồng hiệu lực; trường hợp vượt phải cảnh báo và yêu cầu xác nhận theo quy trình.

## Lộ trình kỹ thuật
### Giai đoạn 1 — Chuẩn hóa nền
- Hoàn tất đổi tên, font và giao diện tiếng Việt.
- Loại bỏ branding và các thành phần quỹ đặc thù.
- Rà soát luồng trạng thái DNTT/thanh toán, loại bỏ phê duyệt giả lập.

### Giai đoạn 2 — Mô hình dữ liệu
- Bổ sung danh mục nhà cung cấp độc lập.
- Bổ sung phụ lục và lịch sử điều chỉnh hợp đồng.
- Bổ sung loại DNTT, nhiều dòng chi tiết, nhiều hóa đơn và liên kết file.
- Bổ sung tính số dư, chống trùng và kiểm tra giới hạn hợp đồng.

### Giai đoạn 3 — OCR và lưu trữ
- OCR nhiều file, phân loại tài liệu, hàng đợi xác nhận.
- Google OAuth/Drive upload và Google Sheets API hoặc Apps Script có phản hồi xác thực.
- Lưu file gốc trên Drive; Sheets lưu metadata và URL; có hàng đợi đồng bộ khi lỗi.

### Giai đoạn 4 — Kiểm thử
- Kiểm thử nhà cung cấp có nhiều hợp đồng.
- Kiểm thử nhiều phụ lục và thay đổi giá trị hợp đồng.
- Kiểm thử một DNTT nhiều hóa đơn/nhiều khoản chi cùng hợp đồng.
- Kiểm thử DNTT không thể trộn chứng từ của hợp đồng khác.
- Kiểm thử tạm ứng một phần, thanh toán nhiều lần và thanh toán phần còn lại.
- Kiểm thử không đánh dấu đã thanh toán khi chỉ mới lập/duyệt DNTT.
- Kiểm thử OCR confidence thấp, trùng MST/số hóa đơn và ghép nhầm hợp đồng.
- Kiểm thử Google Drive/Sheets thành công, lỗi quyền, mất mạng và đồng bộ lại.
- Kiểm thử tiếng Việt UTF-8 trên Chrome, file xuất và báo cáo.
- Kiểm thử sao lưu/khôi phục dữ liệu cũ và bảo toàn lịch sử.

## Tiêu chí phát hành
Chỉ đề xuất hợp nhất sau khi các kiểm thử dữ liệu, nghiệp vụ và lưu trữ đạt; không tự động xuất bản lên `main` hoặc GitHub Pages.

## Cập nhật triển khai và kiểm thử — 28/12/2026
- Đã bổ sung danh mục hóa đơn độc lập trong dữ liệu `state.invoices`; tự chuyển đổi các hóa đơn GTGT đã lưu trong hồ sơ hợp đồng cũ mà không xóa chứng từ gốc.
- Danh mục hóa đơn hiển thị nhà cung cấp/MST, hợp đồng, ký hiệu, số hóa đơn, ngày, giá trị và liên kết hồ sơ.
- Bổ sung trường ký hiệu hóa đơn; kiểm tra trùng theo MST + số hóa đơn + ký hiệu, đồng thời coi dữ liệu lịch sử thiếu ký hiệu là trường hợp cần chặn trùng thận trọng.
- Dòng chi tiết DNTT tự liên kết `invoiceId` khi số hóa đơn khớp duy nhất trong cùng hợp đồng; vẫn giữ `invoiceNo` để đọc dữ liệu cũ.
- Các luồng OCR lưu hóa đơn vào danh mục hóa đơn độc lập; OCR tạo DNTT từ hóa đơn cũng tạo hồ sơ hóa đơn và liên kết `invoiceId` vào dòng DNTT.
- OCR ghi nhận thanh toán chỉ chấp nhận loại UNC/Phiếu chi, có số tham chiếu, số tiền dương và bằng chứng dạng ảnh hoặc link; chặn trùng số UNC trong cùng hợp đồng.
- Bảng tổng hợp hợp đồng tách riêng tạm ứng đã chi, thanh toán đã chi, tổng giải ngân, khoản chưa gắn DNTT, ĐNTT còn chờ chi và phần giá trị hợp đồng chưa cam kết.
- Số dư hợp đồng chưa cam kết được tính sau khi trừ giải ngân thực tế và phần DNTT chưa chi; DNTT trả thiếu chứng từ vẫn được tính là cam kết đang chờ.
- Chỉ phụ lục đã đến ngày hiệu lực mới điều chỉnh giá trị hợp đồng hiện hành; phụ lục tương lai vẫn được lưu trong lịch sử nhưng chưa làm tăng/giảm giá trị hiện hành.
- Bảng kê CSV hợp đồng và thanh toán có các cột phân tách tạm ứng/thanh toán và số dư cam kết.
- Bổ sung kiểm soát khi ghi nhận thanh toán: bắt buộc số UNC/phiếu chi và bằng chứng dạng link hoặc ảnh; chặn trùng số tham chiếu trong cùng hợp đồng. DNTT chỉ chuyển đã thanh toán khi tổng giao dịch thanh toán thực tế đủ số tiền DNTT.
- Sửa tính tổng DNTT từ các dòng chi tiết để cảnh báo vượt giá trị hợp đồng hoạt động đúng với giao diện mới.
- Chuẩn hóa bước nhập các trường tiền VND thành số nguyên 1 đồng; tránh lỗi trình duyệt từ chối số tiền hợp lệ do kết hợp `min=1` và `step=1000`.
- Chỉ tự liên kết `invoiceId` khi số hóa đơn khớp duy nhất trong hợp đồng; nếu có nhiều ký hiệu trùng số, giữ số hóa đơn dạng text để người dùng rà soát, không tự gán nhầm.
- Sửa luồng kiểm tra vượt ngân sách ở bước thanh toán một phần: cam kết còn lại của DNTT vẫn được tính đúng, không bị cộng thiếu.
- Thay cơ chế gửi `no-cors` bằng yêu cầu CORS có đọc JSON và chỉ ghi nhận đồng bộ thành công khi máy chủ trả HTTP thành công cùng `{ok:true}` hoặc `{success:true}`. URL đã lưu không còn bị hiển thị như kết nối đã xác minh. Chưa có endpoint Apps Script/OAuth thực để kiểm thử tích hợp.
- Nâng bản sao lưu JSON lên schema v3, bao gồm danh mục nhà cung cấp và hóa đơn; khi khôi phục dữ liệu cũ, hệ thống chạy bổ sung chuyển đổi NCC/hóa đơn.
- Bổ sung `scripts/test-contract-payment.mjs` và bước Playwright riêng trong GitHub Actions để kiểm thử chuyển đổi dữ liệu cũ, chặn trùng hóa đơn, phụ lục append-only, DNTT nhiều dòng, liên kết hóa đơn, yêu cầu bằng chứng thanh toán, thanh toán từng phần và sao lưu JSON.

## Giới hạn còn lại trước khi có thể xác nhận sẵn sàng vận hành
- Chưa có Google OAuth Client ID, cấu hình Google Drive API/Sheets API hoặc Apps Script endpoint trả JSON hợp lệ; upload file Drive và đồng bộ Sheets thực tế chưa thể kiểm thử.
- Dữ liệu file scan vẫn còn dùng localStorage/Data URL ở một số luồng; chưa chuyển kho file sang Drive và chưa loại bỏ rủi ro dung lượng/phiên FinHub.
- Chưa có kiểm thử bằng dữ liệu thật, tài khoản Google thật, khôi phục từ bản sao lưu người dùng hoặc đánh giá bảo mật độc lập.
- Không mở công cụ production qua FinHub launcher trước khi xuất bản sao lưu workspace; không sửa `session-manager.js` trong PR này.

- Lượt CI đầy đủ gần nhất trước hai tinh chỉnh cuối: `Validate FinHub #151` đã thành công, gồm validate mã nguồn, test Workspace Backup, test nghiệp vụ hợp đồng/thanh toán và smoke test tất cả công cụ. Hai tinh chỉnh tiếp theo (dọn debug test và xử lý số hóa đơn trùng khác ký hiệu) đang chờ lượt CI xác nhận lại.

## Kiểm thử hồi quy bổ sung — 28/12/2026
- Bổ sung test OCR tạo hóa đơn trong hồ sơ hợp đồng; OCR tạo DNTT từ hóa đơn phải tạo hồ sơ hóa đơn và liên kết invoiceId.
- Bổ sung test OCR ghi nhận thanh toán thiếu ảnh/link phải bị chặn.
- Bổ sung test tạm ứng và thanh toán được ghi nhận riêng; thanh toán từng phần cập nhật trạng thái và số dư cam kết.
- Bổ sung test phụ lục có ngày hiệu lực tương lai: vẫn lưu lịch sử nhưng không làm thay đổi giá trị hợp đồng hiện hành trước ngày hiệu lực.
- Bảng kê CSV hợp đồng/thanh toán đã tách loại DNTT, tạm ứng đã chi, thanh toán đã chi, cam kết chưa chi và số dư chưa cam kết.
- Đã dọn nhãn Newtown, nguồn quỹ, Maker/Checker và mô tả no-cors còn sót; nhật ký cũ vẫn giữ dữ liệu lịch sử nhưng hiển thị thống nhất “Người thao tác”.
- Sửa thứ tự lưu token Google trước khi gửi lệnh kiểm tra kết nối; ngắt kết nối sẽ xóa token đã lưu trên trình duyệt.
- CI Validate FinHub #164–#172 đã thành công; lượt #172 xác nhận cả validate mã nguồn, test Workspace Backup, test nghiệp vụ hợp đồng/thanh toán và smoke test toàn bộ công cụ.

## Bổ sung kiến trúc nhiều công ty — 28/12/2026
- Dùng chung Web App Apps Script của FinHub Access Control; client đọc endpoint và mã truy cập từ phiên đăng nhập FinHub hiện có, không yêu cầu người dùng nhập thêm một endpoint/token riêng cho từng công ty.
- Mỗi mã truy cập sở hữu danh mục công ty riêng trong Sheet quản trị riêng tư. Mỗi công ty được tạo một Google Spreadsheet riêng trong Drive của tài khoản triển khai Apps Script; không tự động chia sẻ Sheet cho người khác.
- Thanh chọn công ty đặt ở đầu công cụ. Chuyển công ty sẽ lưu trạng thái đang làm, nạp snapshot của công ty được chọn và đổi liên kết khung Google Sheet tương ứng.
- Sheet công ty có tab **Dữ liệu đồng bộ**. Snapshot JSON được chia thành các phần nhỏ để tránh giới hạn kích thước một ô; chỉ công bố revision mới sau khi ghi đủ các phần. Dữ liệu cục bộ vẫn được giữ nếu đồng bộ thất bại.
- Tạo công ty đầu tiên sẽ chuyển dữ liệu cục bộ cũ sang công ty mới. Tạo công ty tiếp theo bắt đầu bằng dữ liệu trống, không sao chép dữ liệu của công ty đang chọn.
- Lưu trữ chỉ loại công ty khỏi danh sách đang theo dõi; không xóa Google Sheet hoặc dữ liệu. Có thể khôi phục từ danh sách công ty đã lưu trữ.
- Quyền truy cập dữ liệu công ty được kiểm tra lại ở Apps Script theo mã truy cập sở hữu; người dùng khác không thể liệt kê hoặc đọc Sheet của công ty đó.
- Giới hạn hiện tại: snapshot tối đa 8 MB mỗi lần đồng bộ; file ảnh nhúng Data URL có thể làm tăng dung lượng. Chưa triển khai tải file scan lên Google Drive riêng.
- Chưa triển khai Apps Script vào tài khoản Google thực tế; cần kiểm thử CORS, quyền tạo Spreadsheet, ghi/nạp dữ liệu và đổi công ty trên endpoint thật trước khi vận hành.

