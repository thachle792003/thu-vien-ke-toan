FinHub v1.5.0 - GitHub Release assets

Tạo GitHub Release với tag v1.5.0 trong repository sau khi PR được duyệt. Đính kèm hai ZIP với đúng tên:

1. HoaDonXML-v2.0.2-finhub.zip
2. PIN-Invoice-Automation-v3.4.0-finhub.zip

Các launcher dùng URL releases/latest/download/<tên-file>; do đó cần upload đủ hai assets trước khi công bố website. Không commit ZIP vào repository.

PIN yêu cầu nhập Extension ID một lần; HoaDonXML dùng ID cố định. PIN lưu dữ liệu trong IndexedDB/Chrome Storage; FinHub không xóa dữ liệu extension khi kết thúc phiên. Gemini OCR gửi PDF scan/ảnh đến Google Gemini khi người dùng cấu hình API Key và sử dụng OCR. Chỉ cài và dùng extension với tài khoản, email và hóa đơn được đơn vị cho phép.