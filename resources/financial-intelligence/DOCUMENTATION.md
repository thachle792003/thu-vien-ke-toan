# PIN FINANCIAL INTELLIGENCE — FINAL
## Tài liệu Hướng dẫn Cài đặt, Sử dụng & Kiến trúc Hệ thống

### 1. Giới thiệu & Cài đặt (Windows 11 — Chrome / Edge Offline)
`PIN_FINANCIAL_INTELLIGENCE_FINAL.html` là ứng dụng phân tích báo cáo tài chính (BCTC), đối chiếu liên báo cáo và hỗ trợ đánh giá rủi ro kiểm toán chạy **100% offline** trên trình duyệt máy tính cá nhân (Chrome hoặc Microsoft Edge trên Windows 11).

**Cách mở và sử dụng:**
1. Giải nén file `PIN_FINANCIAL_INTELLIGENCE_FINAL_PACKAGE.zip` vào một thư mục trên máy tính (ví dụ: `D:\PIN_FI_FINAL\`).
2. Nhấp đúp vào file `PIN_FINANCIAL_INTELLIGENCE_FINAL.html` để mở bằng **Google Chrome** hoặc **Microsoft Edge**.
3. Không cần cài đặt máy chủ, không cần kết nối Internet, không gửi dữ liệu tài chính ra ngoài.

---

### 2. Kiến trúc Hệ thống 7 Tầng
1. **Presentation Layer:** Giao diện tiếng Việt gồm Sidebar điều hướng, Topbar lọc Doanh nghiệp/Kỳ, 13 màn hình Dashboard, biểu đồ SVG tương tác, Ma trận rủi ro (Heatmap) và chế độ In/Xuất PDF.
2. **Application Engine (`PINApp`):** Điều phối luồng làm việc giữa nhập liệu, chuẩn hóa, tính toán, kiểm tra rủi ro, báo cáo và lưu trữ.
3. **Financial Engine (`PINFinancialEngine`):** Tính 35+ chỉ số tài chính theo `formula_catalog.json`, phân tích Common-Size, biến động ngang nhiều kỳ và Chất lượng lợi nhuận & dòng tiền (Module 4).
4. **Audit Engine (`PINAuditEngine`):** Đánh giá 15 quy tắc đối chiếu liên báo cáo (`XST001–XST015`) và 40 quy tắc rủi ro kiểm toán (`AR001–AR040`) với nguyên tắc thận trọng (`Not Evaluable` khi thiếu dữ liệu).
5. **Knowledge Engine (`KB_DATA`):** Tích hợp nguyên vẹn 12 module Knowledge Base V1.0.4 (73 chỉ tiêu từ điển, 35 công thức, 40 quy tắc rủi ro, 15 liên báo cáo, 8 hồ sơ ngành, 13 chuẩn mực VSA, 12 nguồn pháp lý).
6. **Data Engine (`PINReader`):** Đọc đa file `.xlsx`, `.xlsm`, `.csv`, `.tsv`, `.json`, hỗ trợ mapping theo dòng (BCTC chuẩn) và theo cột, tự động gợi ý mapping và chuẩn hóa đơn vị/dấu/số liệu.
7. **Local Storage & Security (`PINStorage`):** Lưu trữ tách biệt trên **IndexedDB** với 10 kho dữ liệu (`entities`, `periods`, `sources`, `normalized_data`, `analysis_results`, `risk_results`, `cross_results`, `reports`, `audit_log`, `kb_versions`).

---

### 3. Hướng dẫn Sử dụng Nhanh
1. **Tạo hoặc Nạp Doanh nghiệp & Kỳ:** Vào mục **1. Doanh nghiệp & Kỳ**. Bạn có thể tạo doanh nghiệp mới hoặc nhấn **"Nạp 6 doanh nghiệp giả lập (KB Test Cases)"** để trải nghiệm ngay toàn bộ hệ thống.
2. **Nhập dữ liệu BCTC:** Vào **2. Nhập dữ liệu & Mapping**, chọn 1 hoặc nhiều file Excel/CSV/TSV/JSON. Chọn sheet, dòng tiêu đề, cột chỉ tiêu và cột số liệu kỳ hiện tại/kỳ trước. Kiểm tra các dòng có trạng thái `Review Required` rồi nhấn **"Lưu dữ liệu chuẩn hóa & Chạy phân tích"**.
3. **Xem Dashboard & Truy xuất nguồn:** Duyệt 13 màn hình phân tích ở thanh bên trái. Nhấn **"Truy xuất"** ở bất kỳ chỉ số hoặc **"Thủ tục & Bằng chứng"** ở bất kỳ quy tắc rủi ro nào để xem công thức, dữ liệu đầu vào và thủ tục kiểm toán đề xuất.
4. **Xuất Báo cáo:** Vào **Báo cáo & Xuất Excel/PDF**, chọn **"Xuất Excel (.xlsx)"** để tải file Excel đa sheet hoặc **"Xuất PDF / In báo cáo"** để lưu PDF chuẩn Unicode tiếng Việt qua trình duyệt.

---

### 4. Sao lưu & Khôi phục Dữ liệu
- Dữ liệu IndexedDB gắn với trình duyệt và thiết bị đang dùng.
- Vào mục **Sao lưu, Khôi phục & Log** → nhấn **"Xuất toàn bộ dữ liệu Backup (.json)"** định kỳ.
- Khi chuyển máy hoặc cần khôi phục, chọn file `.json` đã sao lưu để nạp lại dữ liệu (có cảnh báo xác nhận trước khi khôi phục).

---

### 5. Giới hạn Đã Biết
- Chưa hỗ trợ định dạng Excel `.xls` (BIFF cũ) hoặc file Excel đặt mật khẩu mã hóa.
- PDF dạng ảnh scan chưa tích hợp sẵn bộ OCR tự động trong file HTML đơn (cần trích xuất văn bản/chuyển đổi trước hoặc nạp thư viện OCR local).
- Benchmark ngành để mặc định `"Chưa có benchmark phù hợp"` theo chính sách không tự tạo ngưỡng khi chưa có nguồn xác minh.
- Mọi cảnh báo rủi ro là tín hiệu hỗ trợ phân tích, **không** thay thế bằng chứng kiểm toán hay ý kiến kiểm toán viên.
