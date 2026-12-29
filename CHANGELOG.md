# Lịch sử phiên bản FinHub

## [1.11.7] — 2026-12-29
- Cân chỉnh hai công cụ Tra cứu luật và Tiếng Anh kế toán dùng toàn bộ chiều rộng vùng làm việc, giảm khoảng trống hai bên.
- Đồng bộ chiều cao iframe theo viewport và đặt nền đặc để không lộ hình nền Mèo Mỡ phía sau khi đang mở công cụ.
- Giữ nguyên chức năng, dữ liệu và bố cục nghiệp vụ bên trong từng công cụ; cập nhật PWA cache.


## [1.11.6] — 2026-12-29
- Dùng trực tiếp `assets/finhub-cat-background.webp` (ảnh gốc đã có trên GitHub), bỏ ảnh tách nền khỏi lớp hiển thị.
- Cân chỉnh kích thước, vị trí và hòa màu nhẹ để ảnh khớp nền FinHub; không thay đổi màu giao diện hoặc chức năng.
- Cập nhật PWA cache.


## [1.11.5] — 2026-12-29
- Tách nền trực tiếp ảnh Mèo Mỡ người dùng cung cấp; thêm ảnh trong suốt mới và đặt ở vùng nội dung dưới như ảnh tham chiếu.
- Cập nhật PWA cache để tải ảnh mới; giữ nguyên màu nền và chức năng.


## [1.11.4] — 2026-12-29
- Sửa lỗi xếp lớp: ảnh Mèo Mỡ dùng lớp nền z-index dương trong stacking context của ứng dụng; các vùng nội dung được đặt phía trên ảnh.
- Giữ nguyên màu nền, bố cục và chức năng công cụ; cập nhật cache PWA.


## [1.11.3] — 2026-12-29
- Sửa lớp hiển thị Mèo Mỡ: chuyển ảnh sang lớp nền riêng của ứng dụng, phía sau nội dung; xử lý trang danh mục để không che ảnh.
- Giữ nguyên màu nền, bố cục và chức năng các công cụ; cập nhật cache PWA.


## [1.11.2] — 2026-12-29
- Khắc phục HTML injection khi dữ liệu từ file JSON thuật ngữ kế toán tiếng Anh được hiển thị.
- Khắc phục HTML injection từ tiêu đề/cell trong file Excel của công cụ POS 3-way reconciliation.
- Bổ sung kiểm thử trình duyệt với dữ liệu đầu vào chứa HTML không tin cậy; cập nhật cache PWA.


## [1.11.1] — 2026-12-29
- Sửa lớp hình nền Mèo Mỡ: chuyển sang background trực tiếp của body để tránh bị stacking context che khuất.
- Tăng kích thước hiển thị hợp lý trên desktop và mobile; tăng phiên bản cache PWA.


## [1.11.0] — 2026-12-29
- Tích hợp Công cụ so sánh giá và Công cụ upload giá vào Smile.
- Bỏ danh sách NCC cố định; người dùng tự nhập danh bạ theo công ty.
- Tách cấu hình danh bạ Smile theo tên công ty trên trình duyệt hiện tại.
- Thay lớp mèo SVG vẽ lại bằng ảnh Mèo Mỡ gốc đã tách nền; giữ nguyên màu nền FinHub.


## [1.10.0] — 2026-12-29
- Đưa Tra cứu luật và Tiếng Anh kế toán vào vùng nội dung FinHub; điều hướng nội bộ, không mở tab mới.
- Duy trì hai trang công cụ trong iframe cùng origin để giữ dữ liệu localStorage và chức năng riêng của từng công cụ.
- Thay lớp nền mèo ghép cảnh bằng minh họa Mèo Mỡ SVG nền trong suốt; bỏ opacity thấp, soft-light và bộ lọc hòa màu để không làm đổi màu nền sáng/tối.
- Cập nhật PWA shell và cache version.


## [1.9.0] — 2026-12-29
- Tích hợp công cụ Tiếng Anh Kế toán vào Thư viện công cụ và mục Tiếng Anh kế toán trên thanh điều hướng.
- Giữ nguyên nội dung từ vựng, flashcard, mẫu email, trắc nghiệm, từ ghim, từ tự thêm và chức năng sao lưu/khôi phục JSON.
- Đồng bộ chế độ sáng/tối với FinHub qua khóa `finhub_dark_v1`; thêm liên kết quay lại FinHub.
- Đưa trang công cụ vào PWA shell và đồng bộ phiên bản phát hành.


## [1.8.1] — 2026-12-29
- Khôi phục độ hiển thị của hình nền Mèo Mỡ: tăng độ rõ, nới vùng mặt nạ hòa trộn và bỏ chế độ hòa trộn soft-light làm ảnh quá mờ.
- Điều chỉnh riêng độ hiển thị ở chế độ tối và màn hình điện thoại; giữ lớp ảnh độc lập phía sau giao diện để không làm mờ chữ.
- Tăng phiên bản PWA cache để trình duyệt nhận CSS nền mới.


## [1.8.0] — 2026-12-29
- Hòa trộn hình nền Mèo Mỡ với màu nền FinHub bằng lớp phủ chuyển sắc mềm; giảm độ nổi của ảnh ở chế độ tối để không xuất hiện đường biên ghép.
- Thiết kế lại bảng màu tối, tăng tương phản chữ và đồng bộ nền thẻ, ô nhập liệu, nút, thanh bên và trạng thái tương tác.
- Tích hợp Tra cứu Luật Thuế & Kế toán vào mục Tra cứu luật; mở công cụ trong tab riêng và đồng bộ chế độ sáng/tối với FinHub.
- Bổ sung kiểm soát nội dung hiển thị từ dữ liệu luật, chỉ cho phép liên kết nguồn HTTPS và đưa trang/dữ liệu luật vào PWA cache.
- Đồng bộ phiên bản phát hành và ngày cập nhật từ VERSION.json.

## [1.7.1] — 2026-12-29
- Bỏ mục “Tiện ích khác” khỏi thanh điều hướng; tất cả công cụ, kể cả công cụ tiện ích, được hiển thị tập trung trong Thư viện công cụ.
- Phân loại Xưởng xử lý Tài liệu & File vào nhóm “Tài liệu & tiện ích” bên trong thư viện, không tạo khu vực điều hướng riêng.
- Mở công cụ trực tiếp trong tab riêng, bỏ lớp iframe trung gian; giữ nguyên tab FinHub.
- Đồng bộ nền trang và sửa vị trí Mèo Mỡ để không che nội dung thao tác.
- Cập nhật phiên bản FinHub và cache PWA.

## [1.7.0] — 2026-12-29
- Tích hợp Xưởng xử lý Tài liệu & File vào mục Tiện ích khác; giữ nguyên các chức năng PDF, ảnh, OCR, văn bản và QR.
- Bổ sung hướng dẫn sử dụng, biểu tượng riêng và theo dõi công cụ đã mở qua lịch sử gần đây của FinHub.
- Làm mềm vùng chuyển màu quanh nền mèo để ảnh hòa vào màu nền website trên desktop và điện thoại.


## [1.6.2] — 2026-12-28
- Tích hợp công cụ theo dõi hợp đồng, chứng từ, ĐNTT, thanh toán và OCR.
- Bổ sung cảnh báo giới hạn Maker/Checker, thông báo đồng bộ không xác thực máy chủ và lọc URL HTTP(S).
- Đăng ký dọn dữ liệu và cấu hình của công cụ khi kết thúc phiên FinHub.
- Mở rộng danh mục rà soát pháp lý lên 16 công cụ; sửa auto-discovery bỏ qua file HTML rời ở thư mục tools/ gốc.


## [1.6.1] — 2026-12-28
- Nâng cache Service Worker từ v1.6.0 lên v1.6.1 để trình duyệt tải lại `services/githubSync.js` và `settings.js` mới thay vì dùng JavaScript cũ.
- Cập nhật thông báo lỗi GitHub API, hiển thị HTTP method, endpoint và nội dung phản hồi để xác định chính xác bước nạp bị lỗi.
- Đồng bộ phiên bản giao diện, manifest metadata và kiểm tra phiên bản.


## [1.6.0] — 2026-12-27
- Bổ sung trang Cài đặt GitHub: cấu hình repository/branch/thư mục đích và quản lý PAT trong localStorage hoặc sessionStorage.
- Hỗ trợ kéo thả, chọn nhiều file/chọn thư mục; lọc định dạng, đường dẫn nguy hiểm và file trên 2 MB.
- Nạp theo Git Data API thành một commit, tạo nhánh import mặc định, sinh IMPORT_REQUEST.md và tùy chọn mở Pull Request.
- Tách GitHub API thành services/githubSync.js; token không nằm trong mã nguồn hoặc file commit.


## [1.5.1] — 2026-12-27
- Loại bỏ khu vực “Bạn muốn làm gì hôm nay?” và toàn bộ CSS/JavaScript chỉ phục vụ khu vực này.
- Chuẩn hóa 15 công cụ thành 5 nhóm nghiệp vụ thống nhất; đồng bộ danh mục, bộ lọc hướng dẫn và kiểm thử.
- Cập nhật số phiên bản hiển thị và cache PWA để tránh giữ giao diện cũ.


## [1.5.0] — 2026-12-27
- Tích hợp PIN Invoice Automation v3.4.0 và HoaDonXML v2.0.2 dưới dạng tiện ích Chrome/Edge; FinHub kiểm tra kết nối và chỉ mở Dashboard khi xác minh đúng tên, ID và phiên bản.
- Bổ sung hướng dẫn cài đặt lần đầu; các lần sau tự kết nối khi extension đã cài và phản hồi đúng.
- Tách liên kết tải extension qua GitHub Releases, không đưa gói ZIP vào mã nguồn website.
- Tăng cường launcher: chỉ hiển thị thông báo bằng text, không chèn dữ liệu phản hồi extension qua HTML động.
- Giới hạn external message bridge theo origin FinHub/localhost; sửa phản hồi phiên bản PIN thành 3.4.0 và loại bỏ optional host permission https://*/* không được sử dụng.
- Bổ sung cảnh báo về dữ liệu Outlook lưu trong extension và việc gửi PDF scan/ảnh đến Google Gemini khi bật OCR.
- Mở rộng phạm vi giám sát pháp lý và kiểm thử từ 13 lên 15 công cụ.


## [1.4.1] — 2026-12-27
- Mở rộng danh mục rà soát pháp lý đủ 13 công cụ; phân biệt căn cứ đã nhận diện, có khả năng chịu tác động và chưa rà soát đầy đủ.
- Bổ sung inventory căn cứ/nhóm chủ đề pháp lý theo từng công cụ; không mặc định công cụ chưa rà soát là không có căn cứ pháp lý.
- Nâng cấp trạng thái giám sát: ghi rõ phạm vi kiểm tra, số lượt thành công/thất bại và giới hạn do chưa kết nối API CSDLQGPL.
- Phân biệt thay đổi nội dung trang nguồn với thay đổi pháp luật; kết quả tìm kiếm chỉ là tín hiệu cần xác minh.
- Bổ sung cảnh báo khi truy vấn phát hiện bị lỗi và lưu lịch sử 90 lần chạy gần nhất.
- Mở rộng kiểm thử parser, domain chính thức, inventory 13 công cụ và giao diện cảnh báo.


## [1.4.0] — 2026-12-27
- Thu gọn thống kê đầu trang thành một dòng tổng số công cụ; bỏ hai thẻ thống kê còn lại.
- Bỏ khu vực “Dùng gần đây” và “Bộ lối tắt theo ca việc” khỏi giao diện.
- Thêm góc “Rà soát pháp lý” dạng thu gọn, liệt kê công cụ thuế/VAT đã khai báo căn cứ pháp lý.
- GitHub Actions tự chạy lúc 07:00 hằng ngày (giờ Việt Nam), kiểm tra thay đổi nội dung tại các trang nguồn chính thức đã khai báo và tìm kết quả mới từ nguồn pháp luật chính thức theo nhóm văn bản/lĩnh vực.
- Tự cập nhật trạng thái, thời điểm kiểm tra, cảnh báo thay đổi, kết quả mới và lỗi truy cập nguồn vào `legal-monitor/latest.json` để website hiển thị.
- Lưu dấu vết so sánh giữa các lần chạy trong `legal-monitor/state.json`; có thể chạy lại thủ công bằng workflow_dispatch.
- Cảnh báo là tín hiệu sàng lọc, không phải kết luận pháp lý hoặc bảo đảm phát hiện toàn bộ văn bản mới; người dùng vẫn cần xác minh văn bản gốc, hiệu lực và tác động đến công thức/mẫu/mapping.
- Giữ nguyên 13 công cụ, thao tác mở/tải/hướng dẫn trong chi tiết và Dark Mode.

## [1.3.0] — 2026-12-27
- Thêm mục “Dùng gần đây”, lưu tối đa 5 công cụ mở gần nhất trên thiết bị.
- Thêm phím tắt `/` và `Ctrl + K` để chuyển nhanh đến ô tìm kiếm.
- Tích hợp thao tác `Mở công cụ`, `Tải HTML` và `Hướng dẫn` trong phần mở rộng của từng công cụ; bỏ mục Hướng dẫn riêng trên thanh điều hướng để tiết kiệm không gian.
- Thêm hộp “Có gì mới” theo phiên bản và badge “Mới” cho công cụ TNCN đang dùng nhãn TT89/2026.
- Bổ sung ngày tra cứu nguồn chính sách công khai và liên kết nguồn chính thức cho ba công cụ thuế; trạng thái chưa rà soát độc lập vẫn được hiển thị rõ.
- Nhắc xuất thiết lập khi ghim từ 5 công cụ trở lên; bổ sung sao lưu/khôi phục lịch sử gần đây và các bộ lối tắt.
- Cho phép tạo, sửa, xóa và chạy bộ lối tắt theo ca việc từ các công cụ đã ghim.
- Giữ nguyên Dark Mode hiện có, không tạo thêm cơ chế giao diện trùng lặp.

## [1.2.1] — 2026-12-27
- Bổ sung bộ file tham khảo đầu vào cho OPERA VAT CONTROL và POS 3-WAY RECONCILIATION.
- Bổ sung liên kết tải workbook mẫu Cost Report, Cost Food, Cost Beverage và file tham khảo cho HOTEL COST & SALES.
- Bổ sung chức năng tạo/tải mẫu Excel 18 cột cho BEETRACT INVENTORY CONVERTER.
- Mở rộng kiểm tra tự động: phân tích cú pháp JavaScript nhúng, xác minh đường dẫn mẫu và chạy headless Chromium smoke test cho 13 công cụ.
- CI xác nhận 13/13 trang khởi chạy, POS Self-Test và tải mẫu Excel Beetract thành công; chưa thay thế kiểm thử nhập/xử lý/xuất với dữ liệu nghiệp vụ.
- Các công cụ nhận dữ liệu xuất từ phần mềm hoặc XML/PDF linh hoạt được ghi rõ là không dùng mẫu Excel trống thay thế báo cáo gốc.
- Căn phải nhãn phiên bản, tăng khoảng cách và đường phân cách giữa các dòng công cụ; gộp hai nhóm lọc hướng dẫn trùng nghĩa.
- Ẩn nhãn phiên bản khi chưa khai báo, thay số 0 tải ban đầu bằng dấu chờ và đồng bộ phiên bản hiển thị trên website lên v1.2.1.


## [1.2.0] — 2026-12-27
- Thêm khu vực “Bạn muốn làm gì hôm nay?” để lọc công cụ theo tình huống công việc.
- Bổ sung tên hiển thị tiếng Việt bên cạnh tên gốc, kèm mô tả ngắn ngay trong danh sách.
- Giữ nguyên ID, đường dẫn, chức năng, phân nhóm, hướng dẫn và dữ liệu cá nhân hiện có.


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
