# Hướng dẫn thêm công cụ vào FinHub

FinHub lấy danh sách thẻ công cụ từ file `tools.json`. Mỗi công cụ nên nằm trong một thư mục riêng bên trong `tools/`.

## 1. Cấu trúc thư mục

```text
thu-vien-ke-toan/
├── index.html
├── tools.json
└── tools/
    ├── smart-query/
    │   └── index.html
    ├── ten-cong-cu-moi/
    │   └── index.html
    └── ...
```

## 2. Thêm file HTML

1. Tạo thư mục mới trong `tools/`, dùng tên ngắn, không dấu, viết thường và nối bằng dấu gạch ngang.
2. Đưa file HTML của công cụ vào thư mục đó.\n3. Chọn một biểu tượng trong `assets/tool-covers.svg` và khai báo trường `image` trong `tools.json`.
4. Đặt tên file chính là `index.html`.
5. Giữ nguyên các file CSS, JavaScript, hình ảnh hoặc thư viện đi kèm trong cùng thư mục hoặc thư mục con tương ứng. Không xóa hay đổi tên các tài nguyên mà HTML đang tham chiếu.

Ví dụ: `tools/doi-chieu-ota/index.html`.

## 3. Khai báo trong tools.json

Mở `tools.json`, thêm một object vào mảng JSON. Thay dấu ngoặc vuông cuối cùng và nhớ đặt dấu phẩy giữa các object:

```json
{
  "id": "doi-chieu-ota",
  "name": "ĐỐI CHIẾU OTA",
  "group": "Doanh thu",
  "version": "v1.0",
  "ext": ".html",
  "filename": "index.html",
  "path": "./tools/doi-chieu-ota/index.html",
  "desc": "Mô tả ngắn về công cụ",
  "icon": "OTA",
  "image": "./assets/tool-covers.svg#smart-query"
}
```

## 4. Ý nghĩa các trường

| Trường | Ý nghĩa |
|---|---|
| `id` | Mã duy nhất, không dấu; không trùng với công cụ khác |
| `name` | Tên hiển thị trên thẻ FinHub |
| `group` | Nhóm chi tiết dùng trong hướng dẫn |\n| `category` | Một trong 5 nhóm: Doanh Thu, Chi Phí, Đối Chiếu, Báo Cáo, Khác |\n| `lastReviewedAt` | Ngày rà soát nghiệp vụ; null nếu chưa kiểm chứng |\n| `legalBasisStatus` | Tình trạng xác minh căn cứ pháp lý |
| `version` | Phiên bản |
| `ext` | Loại file, thường là `.html` |
| `filename` | Tên file chính, thường là `index.html` |
| `path` | Đường dẫn tương đối từ thư mục gốc website |
| `desc` | Mô tả trên thẻ |
| `icon` | Ký hiệu dự phòng khi chưa có ảnh |\n| `image` | Đường dẫn ảnh SVG đại diện trong `assets/` |

**Lưu ý:** `id` phải duy nhất. Có thể dùng `index.html` cho tất cả thư mục công cụ vì FinHub nhận diện mỗi công cụ bằng `id` và đường dẫn riêng.

## 5. Kiểm tra sau khi thêm

1. Kiểm tra JSON hợp lệ, đặc biệt là dấu phẩy và dấu ngoặc kép.
2. Commit thư mục công cụ và thay đổi `tools.json` lên nhánh `main`.
3. Mở FinHub và nhấn `Ctrl + F5`.
4. Kiểm tra tên, nhóm, mô tả và nút **Mở công cụ**.
5. Mở thử công cụ để kiểm tra các chức năng và tài nguyên đi kèm.

## 6. Giới hạn cần biết

- GitHub Pages là nơi lưu trữ website tĩnh; thêm file vào GitHub không tự động tạo mục trong FinHub nếu chưa khai báo trong `tools.json`.
- HTML có thể chạy trực tiếp trên trình duyệt nếu không phụ thuộc backend hoặc môi trường cục bộ đặc biệt.
- Không tải dữ liệu kế toán, khách hàng, nhà cung cấp hoặc thông tin nội bộ nhạy cảm lên repository công khai.
- Không thay đổi đường dẫn hoặc tên các file phụ thuộc khi chưa kiểm tra tham chiếu trong HTML.

## 7. Quy tắc quản lý phiên bản và khôi phục

- Phiên bản FinHub được quản lý riêng trong `VERSION.json`; lịch sử phát hành ghi tại `CHANGELOG.md`.
- Phiên bản của từng công cụ khai báo trong trường `version` của `tools.json`. Khi sửa logic hoặc giao diện của một công cụ, phải kiểm tra phiên bản hiện tại, tăng số phiên bản theo mức thay đổi và ghi rõ mã công cụ, phiên bản cũ → mới, nội dung thay đổi trong `CHANGELOG.md`.
- Không tự đổi các nhãn phiên bản cũ như `Final` hoặc `V2` khi chưa xác định được phiên bản thực tế từ mã nguồn.
- Trước khi cập nhật, giữ nguyên bản đang chạy bằng Git commit. Nếu bản mới phát sinh lỗi, dùng commit trước đó để tạo bản sửa/khôi phục; không ghi đè lịch sử commit.
- Không ghi ngày cập nhật pháp lý nếu chưa kiểm tra văn bản, hiệu lực và phạm vi áp dụng. Để `lastReviewedAt: null` và trạng thái chưa rà soát cho đến khi có người kiểm chứng.
