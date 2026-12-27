# Tải hàng loạt hóa đơn điện tử từ Cổng thuế (Chrome Extension)

Công cụ tải hàng loạt file XML hóa đơn **mua vào / bán ra** từ cổng `hoadondientu.gdt.gov.vn`,
dùng chính phiên đăng nhập của bạn trên Chrome. Không gửi dữ liệu đi đâu khác.

## Cài đặt
1. Mở Chrome, vào `chrome://extensions`
2. Bật **Chế độ dành cho nhà phát triển** (Developer mode) ở góc phải trên.
3. Bấm **Tải tiện ích đã giải nén** (Load unpacked) → chọn thư mục `HoaDonXML`.
4. Ghim biểu tượng extension lên thanh công cụ (biểu tượng mảnh ghép).
5. (Khuyên dùng) Nhấn đúp file **`TAO_BIEU_TUONG_DESKTOP.cmd`** trong thư mục tiện ích → trên Desktop có biểu tượng
   **"Tải hóa đơn Cổng thuế"**. Lần sau chỉ cần nhấn đúp biểu tượng này là Chrome mở thẳng trang công cụ.
   - Máy ẩn đuôi file sẽ thấy tên `TAO_BIEU_TUONG_DESKTOP` (biểu tượng bánh răng) — đó là file cần nhấn đúp.
   - Windows có thể hiện cảnh báo SmartScreen vì file .cmd không có chữ ký: bấm **More info → Run anyway**.
   - File chỉ tạo 1 lối tắt trên Desktop, không sửa gì khác trong máy.
   - Không di chuyển/xóa thư mục tiện ích sau khi cài (cả Chrome lẫn lối tắt đều dùng thư mục này).

Mã tiện ích được cố định là `ggemlmhpgkcekaifppeldlbgbekkkpal` trên mọi máy, nên trang công cụ luôn ở địa chỉ
`chrome-extension://ggemlmhpgkcekaifppeldlbgbekkkpal/hoa-don.html`.

## Sử dụng
1. Đăng nhập `https://hoadondientu.gdt.gov.vn` như bình thường (MST, mật khẩu, mã captcha).
2. Bấm biểu tượng extension → một tab công cụ mở ra.
3. Bấm **Kiểm tra đăng nhập** → phải hiện "Đã đăng nhập MST: ...".
4. Chọn **Mua vào / Bán ra**, khoảng ngày, nguồn (HĐĐT, máy tính tiền).
5. Bấm **Bắt đầu tải**. Giữ tab công cụ mở cho tới khi xong.

Kết quả nằm trong `Downloads\HoaDonXML\`:
- `HoaDon_MuaVao_20240101_20240131.zip` — chứa các file XML + `BangKe_....csv`
- Tên mỗi file: `<KýHiệuMẫuSố><KýHiệu>_<SốHĐ>_<MSTNgườiBán>.xml`, ví dụ `1C24TAA_12_0101234567.xml`
- Muốn có file lẻ: chuột phải vào file ZIP → **Extract All**.
- Bảng kê CSV có cột cuối **"Xem hóa đơn"** (liên kết tới bản HTML trong `XemHoaDon` / `KhongCoXML`). Bấm được sau khi giải nén ZIP; nhiều phần thì giải nén tất cả vào cùng một thư mục.
- Thư mục `XemHoaDon/`: bản xem/in HTML của từng hóa đơn có XML — **lấy nguyên file HTML của cổng** trong gói tải XML
  (nếu HTML của cổng cần file đi kèm thì cả bộ nằm trong thư mục con cùng tên). Chỉ khi gói của cổng không có HTML,
  công cụ mới tự dựng bản xem từ file XML gốc.
- **Lưu ý:** file XML hóa đơn không mở bằng **HTKK** (HTKK chỉ đọc tờ khai thuế). Xem bằng file HTML ở trên,
  nhập vào phần mềm kế toán, hoặc dùng chức năng tra cứu bằng file XML trên cổng.
- Trên 1.000 hóa đơn: tự chia nhiều file `..._Phan1of3.zip`, `..._Phan2of3.zip`... Bảng kê CSV đầy đủ nằm trong file cuối.
- Bị **Dừng** hoặc **hết phiên đăng nhập** giữa chừng: phần đã tải vẫn được lưu thành `..._DoDang.zip`
  (kèm bảng kê tới thời điểm đó). Đăng nhập lại rồi chạy tiếp khoảng ngày còn thiếu.

## Danh sách tổng hợp hóa đơn (từ bản 1.3.0)
- Ô **"Tải Danh sách tổng hợp hóa đơn"**: tải file Excel giống hệt khi bấm nút **Xuất hóa đơn** trên cổng
  (tab "Tra cứu hóa đơn điện tử bán ra / mua vào"), mỗi tháng × mỗi nhóm 1 file, lưu trong `DanhSachTongHop/`:
  - Bán ra: `DS_BanRa_HĐĐT_...xlsx`, `DS_BanRa_Máy_tính_tiền_...xlsx`
  - Mua vào: `DS_MuaVao_HĐĐT_đã_cấp_mã_...`, `DS_MuaVao_HĐĐT_không_mã_...`, `DS_MuaVao_Máy_tính_tiền_...`
- Tháng nào không có hóa đơn thì không xuất file.
- Hóa đơn **máy tính tiền luôn chạy trước**: mỗi tháng hỏi captcha 1 lần (công cụ lấy danh sách qua file Excel "Xuất hóa đơn" của cổng). Cần để nguyên tab cổng đã đăng nhập.
  Nhập hết captcha ở đầu, sau đó công cụ tự chạy phần còn lại.
- Chỉ cần danh sách tổng hợp, không cần XML: bỏ chọn ô **"Tải file XML từng hóa đơn"** — chạy nhanh hơn nhiều.

## Ghi chú
- Khoảng thời gian dài được tự chia theo tháng (cổng chỉ cho tra cứu tối đa 1 tháng mỗi lần).
- Mua vào gồm: đã cấp mã (ttxly=5) và không mã (ttxly=6).
- Hóa đơn **máy tính tiền**: cổng bắt nhập captcha khi tìm kiếm. Công cụ chạy nhóm này **trước tiên**,
  hiện khung vàng có ảnh captcha lấy từ cổng — bạn gõ mã rồi Enter (mỗi tháng 1 lần). Nhập xong các tháng
  thì công cụ tự tải tất cả phần còn lại. Mã sai/hết hạn sẽ được hỏi lại; "Bỏ qua tháng này" để bỏ qua.
- Hóa đơn **không có XML** (thường là HĐ không mã, cổng không lưu hồ sơ gốc): công cụ lấy dữ liệu từ chức năng
  "Xem hóa đơn" và lưu vào thư mục `KhongCoXML/` gồm:
  - `....html` — bản thể hiện hóa đơn (người bán, người mua, hàng hóa, thuế, tổng tiền), mở bằng trình duyệt
  - `....json` — toàn bộ dữ liệu gốc mà cổng trả về
  Đây là bản để đối chiếu/tra cứu, **không phải file XML gốc có chữ ký số**. Nếu cần XML hợp lệ để lưu trữ, xin người bán.
- API cổng hiện tại: `https://hoadondientu.gdt.gov.vn/api/...` (bản cũ dùng cổng `:30000` đã bỏ).
- Phiên đăng nhập cổng hết hạn sau một thời gian; nếu báo lỗi 401, đăng nhập lại rồi chạy tiếp.
- Nếu bị lỗi 429/500 nhiều: mở mục **Nâng cao**, tăng "Nghỉ giữa các lượt tải" lên 800–1500 ms.
- Phần tùy chọn chỉ có 2 ô: **Tải file XML từng hóa đơn** và **Tải Danh sách tổng hợp hóa đơn**.
  Hóa đơn không có XML luôn được lưu bản HTML + JSON; bảng kê CSV luôn có trong file ZIP.
- Nếu báo không tìm thấy phiên đăng nhập: đăng nhập cổng trong **cùng cửa sổ Chrome**, để tab cổng mở,
  rồi bấm "Kiểm tra đăng nhập" lại. Công cụ tự lấy phiên, không bao giờ cần dán token hay mật khẩu.

## Bảo mật và sử dụng đúng mực
- Tiện ích chỉ có quyền trên `hoadondientu.gdt.gov.vn`; không đọc trang thuế khác, không gửi dữ liệu ra ngoài.
- Token đăng nhập chỉ dùng trong lúc chạy, không lưu lại. Không dán token vào công cụ trên máy lạ.
- Captcha do **người dùng tự nhập**; công cụ không giải hay vượt captcha.
- Luôn nghỉ tối thiểu 300 ms giữa các lượt tải để không gây quá tải cho cổng.
- Bảng kê CSV đã chặn chèn công thức Excel (tên người bán/mua bắt đầu bằng `= + - @`).
- Dữ liệu hóa đơn có thông tin của đối tác/khách hàng (tên, MST, có thể có thông tin cá nhân):
  lưu ở nơi an toàn, không chia sẻ ra ngoài phạm vi công việc kế toán.
- Đây là công cụ cá nhân, không phải sản phẩm của Tổng cục Thuế. Chỉ dùng với tài khoản của chính doanh nghiệp bạn.

## Cấu trúc
| File | Vai trò |
|---|---|
| `manifest.json` | Khai báo extension (Manifest V3) |
| `background.js` | Bấm biểu tượng → mở tab công cụ |
| `hoa-don.html`, `app.css` | Giao diện (trang công cụ) |
| `icons/` | Biểu tượng tiện ích + `hoa-don.ico` cho lối tắt Desktop |
| `TAO_BIEU_TUONG_DESKTOP.cmd`, `scripts/TaoLoiTat.ps1` | Tạo lối tắt trên Desktop (không cần khi đăng lên Chrome Web Store) |
| `app.js` | Lấy danh sách hóa đơn, tải XML, xuất bảng kê |
| `zip.js` | Đọc/ghi file ZIP (không cần thư viện ngoài) |
