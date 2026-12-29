HƯỚNG DẪN ĐƯA LÊN GITHUB (thu-vien-ke-toan)
===========================================
1. Giải nén toàn bộ file trong gói này vào thư mục GỐC của repo thu-vien-ke-toan (cùng cấp index.html):
   - tra-cuu-luat.html
   - laws-data.json
   - scripts/fetch_laws.mjs
   - .github/workflows/update-laws.yml
2. Vào GitHub repo -> Settings -> Actions -> General -> Workflow permissions:
   Chọn "Read and write permissions" -> bấm Save.
3. Vào tab Actions -> "Tự động cập nhật Tra cứu Luật FinHub" -> Run workflow để chạy thử lần đầu.
4. Từ đó hệ thống tự quét RSS chính thống lúc 07:00 sáng giờ Việt Nam mỗi ngày và cập nhật laws-data.json.
