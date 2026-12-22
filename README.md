# ônthi.tin — Ôn tập Tin học đại cương

Trang web tĩnh (HTML + CSS + JavaScript thuần, không cần build, không cần server) để luyện 300 câu trắc nghiệm Tin học đại cương từ file `300cau.md`, với giao diện luyện tập/thi thử theo phong cách Azota.

## Cách sử dụng

1. Mở trực tiếp file `index.html` bằng trình duyệt (Chrome, Edge, Firefox, Safari…). Không cần cài đặt hay chạy server.
2. Chọn **Bắt đầu luyện tập** hoặc **Thi thử có tính giờ** để thiết lập phạm vi, số câu, thời gian và hình thức làm bài.
3. Toàn bộ dữ liệu (câu hỏi, đáp án) và tiến độ được lưu cục bộ trong trình duyệt — không gửi dữ liệu đi đâu, dùng được khi không có mạng.

> Gợi ý: nếu muốn mở bằng server tĩnh, có thể chạy `python -m http.server` trong thư mục này rồi truy cập `http://localhost:8000`.

## Tính năng chính

- **Kho 300 câu hỏi** chia 3 chương, 9 chuyên đề (1.1 → 3.3), có đáp án đầy đủ.
- **Thiết lập linh hoạt**: làm toàn bộ chương trình, theo chương, theo chuyên đề, hoặc luyện lại các câu sai; chọn 10 / 20 / 30 / 50 / tất cả câu; xáo trộn câu hỏi và/hoặc đáp án.
- **Hai chế độ làm bài**:
  - *Luyện tập*: chọn đáp án rồi bấm **Kiểm tra đáp án** để biết ngay đúng/sai và xem đáp án đúng; câu đã kiểm tra được khóa lại, câu chưa kiểm tra tính là bỏ qua.
  - *Thi thử*: đồng hồ đếm ngược, tự động nộp khi hết giờ, chỉ chấm điểm và hiện đáp án sau khi nộp.
- **Bảng câu hỏi** bên cạnh (trên điện thoại là drawer), đánh dấu câu xem lại, chuyển câu nhanh.
- **Kết quả & xem lại**: thang điểm 10, thống kê đúng/sai/bỏ qua/thời gian, kết quả theo chương, lọc câu đúng/sai/bỏ qua/đã đánh dấu, nút **Làm lại bài này** và **Luyện câu sai**.
- **Tự động lưu bài đang làm dở**: thoát ra trang chủ hoặc đóng trình duyệt vẫn làm tiếp được; tự động nộp khi hết giờ kể cả khi đang mở hộp thoại.
- **Lịch sử làm bài & tiến độ theo chương** lưu trên máy; có thể xóa lịch sử (giữ tiến độ ôn theo chương).
- **Phím tắt** trong phòng làm bài: `A`–`D` hoặc `1`–`4` chọn đáp án, `←`/`→` chuyển câu, `F` đánh dấu, `Enter` kiểm tra đáp án / chuyển câu tiếp theo (chế độ luyện tập).
- Giao diện tiếng Việt, responsive từ điện thoại tới màn hình lớn, dùng icon SVG nội tuyến, không phụ thuộc ảnh/font bên ngoài.

## Cấu trúc thư mục

```
├── index.html            # Bố cục trang (trang chủ, phòng làm bài, kết quả, các hộp thoại)
├── styles.css            # Toàn bộ giao diện và responsive
├── app.js                # Logic: thiết lập, làm bài, đồng hồ, chấm điểm, lưu trữ…
├── questions.js          # Dữ liệu 300 câu hỏi (window.QUIZ_DATA) — sinh tự động
├── 300cau.md             # Nguồn câu hỏi gốc
└── tools/
    └── build_data.py     # Script đọc 300cau.md → sinh lại questions.js
```

## Cập nhật dữ liệu câu hỏi

Sau khi sửa `300cau.md`, chạy lại script (cần Python 3):

```bash
python tools/build_data.py
```

Script sẽ kiểm tra cấu trúc (đủ 300 câu, 4 phương án, có đáp án) và ghi đè `questions.js`. Không nên sửa tay `questions.js` vì file này được sinh tự động.

## Dữ liệu lưu trong trình duyệt (localStorage)

| Khóa | Nội dung |
| --- | --- |
| `ontin_session_v1` | Bài làm đang dở (câu hỏi, thứ tự đáp án đã xáo, câu trả lời, câu đã kiểm tra, câu đánh dấu, thời gian còn lại/đã làm…) |
| `ontin_history_v1` | Lịch sử các bài đã nộp (tối đa 60 bài gần nhất) |
| `ontin_stats_v1` | Số lần làm và số lần đúng của từng câu — dùng cho tiến độ theo chương |

Xóa dữ liệu trình duyệt (hoặc dùng chức năng xóa lịch sử / hủy bài làm) sẽ xóa các thông tin trên.
