# WordCounter Pro — Changelog

## v3.0.0 — 2026 Studio Rebuild

### 1. Sửa toàn bộ lỗi P0 & Hồi quy nghiêm trọng
- **Khôi phục hoàn chỉnh Dark / Light Mode không nhấp nháy (Zero-FOUC):** Bổ sung `<meta name="color-scheme" content="light dark">` kèm blocking inline script ngay trong `<head>`, đồng bộ khóa thống nhất `bari_theme` (tự động kế thừa từ `wc_theme`, `theme`, `pro_v2_dark`), đồng bộ đa tab (`storage`) và phản hồi thay đổi hệ điều hành (`matchMedia`).
- **Chuyển toàn bộ hộp thoại sang `<dialog closedby="any">` chuẩn 2026:** Toàn bộ 6 hộp thoại (Lưu lịch sử, Tìm & Thay thế, Phân tích từ khóa, So sánh Diff, Phím tắt & Trợ giúp, Xác nhận hành động) dùng `showModal()`, nút đóng hoạt động chuẩn xác, phím `Esc`, khóa cuộn nền (`overscroll-behavior: contain` trên `dialog:modal` & `dialog::backdrop`), fallback click-outside cho Safari bằng kiểm tra tọa độ `pointerdown`/`pointerup` và hiệu ứng `@starting-style` + `transition-behavior: allow-discrete`.
- **Nối lại toàn bộ nút & phím tắt bị đứt:**
  - Nối `#helpBtn`, `Ctrl+S` (Lưu lịch sử), `Ctrl+Shift+C` (Sao chép văn bản), `Ctrl+H` / `Ctrl+F` (Tìm & Thay thế), `Ctrl+K` (Xóa sạch có xác nhận), `Ctrl+/` (Trợ giúp), `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` (Hoàn tác / Làm lại), `Esc` (Đóng menu/hộp thoại).
  - Nối **Sao chép báo cáo thống kê** (`stats-to-clipboard`) xuất định dạng Markdown rõ ràng kèm top từ khóa.
  - Đưa menu **Xuất (.txt / .md + YAML / .json / .html)** ra thẳng thanh công cụ chính và bổ sung độ trễ `1000ms` cho `URL.revokeObjectURL` để tương thích Safari.
  - Đưa bộ điều khiển **Đọc văn bản (TTS)** (Phát / Tạm dừng / Dừng, ngôn ngữ `VI`/`EN`, tốc độ `0.8×–1.5×`, tự chia đoạn chống ngắt giọng dài) ra trực tiếp thanh công cụ chính.
- **Sửa triệt để lỗi NLP tiếng Việt & Unicode (`js/stats.js`, `js/transforms.js`):**
  - Sửa `capitalize`: loại bỏ `\b` ASCII gây sai dấu tiếng Việt (`"tiếng việt đẹp"` giờ ra đúng `"Tiếng Việt Đẹp"`).
  - Sửa `sentence`: dùng `toLocaleLowerCase('vi')`, nhận diện viết hoa sau `.`, `!`, `?`, `…`, `\n` và dấu ngoặc/ngoặc kép mở `["'“‘(«\[]`.
  - Sửa `reverse`: tách cụm ký tự bằng `Intl.Segmenter('vi', { granularity: 'grapheme' })` (fallback `[...line.normalize('NFC')]`) để không làm vỡ dấu kết hợp tiếng Việt hay emoji ZWJ.
  - Sửa lỗi Prototype Collision trong `stats.js`: thay `freqMap = {}` bằng `new Map()` để các từ `"constructor"`, `"toString"`, `"valueOf"`, `"__proto__"` không làm sập bảng tần suất.
  - Chuẩn hóa đếm ký tự theo Grapheme (`Intl.Segmenter`), bỏ dấu câu đứng độc lập (`-`, `—`, `•`, `/`) khỏi số từ, bảo vệ từ viết tắt tiếng Việt/Anh (`TP.HCM`, `PGS.TS.`, `ThS.`, `TS.`, `GS.`, `KS.`, `CN.`, `Q.`, `P.`, `v.v.`, `Mr.`, `Mrs.`, `Dr.`, số thập phân, URL, email), thay `new Blob()` bằng `TextEncoder` cho dung lượng UTF-8.
- **Sửa Undo/Redo, CSS Tokens, Toast & Bảo mật XSS:**
  - Xây dựng lại máy trạng thái Undo/Redo ổn định (snapshot trước mọi thao tác chuyển đổi/STT/Replace/Import/Restore, debounce 600ms khi gõ, cập nhật trạng thái `disabled` trực tiếp trên `#undoBtn`/`#redoBtn`).
  - Loại bỏ hoàn toàn biến không định nghĩa `var(--primary)`, chuẩn hóa hệ thống Design Token 3 tầng đạt tương phản WCAG AA >= 4.5:1 ở cả 2 giao diện.
  - Xây dựng Toast, danh sách Lịch sử, Tần suất từ khóa và Diff bằng DOM API (`createElement` + `textContent`) — loại bỏ 100% nguy cơ XSS.
  - Bổ sung `execCommand('copy')` fallback cho môi trường `file:///` / non-HTTPS và tối ưu `updateAll()` bằng `requestAnimationFrame` + debounce cho văn bản > 50.000 ký tự.

### 2. Tính năng nâng cấp 2026
- **Thanh mục tiêu & Preset nền tảng 1-chạm:** Không giới hạn, X/Twitter (280), SEO Title (60), SEO Meta (160), TikTok (2.200), LinkedIn (3.000), Instagram (2.200) hoặc Tùy chỉnh theo số ký tự/từ; đổi màu xanh → cam (≥80%) → đỏ (>100%).
- **Tìm kiếm & Thay thế Regex thực thụ:** Hỗ trợ `Regex`, `Phân biệt HOA/thường`, `Khớp toàn từ` chuẩn Unicode tiếng Việt, đếm kết quả trực tiếp, báo lỗi cú pháp Regex thân thiện, **Thay kế tiếp** và **Thay tất cả**.
- **Phân tích cụm từ 1-gram, 2-gram & 3-gram + Lọc từ dừng (Stopwords VI/EN):** Hiển thị mật độ phần trăm và nhấn để mở nhanh trong Tìm & Thay thế.
- **Nhập giọng nói theo con trỏ (Live Cursor-Aware STT):** Hiển thị dải nháp trực tiếp (interim ghost pill), chèn văn bản đúng tại vị trí `selectionStart`, chọn `VI`/`EN` và tự động xử lý gọn khi trình duyệt ngắt sau khoảng lặng.
- **Lịch sử thông minh & So sánh khác biệt (`js/history-diff.js`):** Ghim lên đầu, Đổi tên trực tiếp, Lọc bản đã ghim, Khôi phục và So sánh **Song song (Side-by-Side) / Gộp dòng (Unified)** tô màu xanh/đỏ từng dòng và từ thay đổi.
- **Nhập tệp kéo thả & Bỏ định dạng Markdown (`stripmd`):** Kéo thả hoặc chọn tệp `.txt`, `.md`, `.srt`, `.csv`, `.json` trực tiếp vào khung soạn thảo.
- **100% Ngoại tuyến & Chuẩn hóa A11y/PWA:** Thay toàn bộ Font Awesome CDN bằng icon SVG nội tuyến sắc nét, tích hợp nút `← in4` gọn gàng ngay trong `<header>` (tự phân giải đường dẫn cục bộ & GitHub Pages), bổ sung `manifest.webmanifest` và `sw.js` (chỉ đăng ký trên `https:` / `localhost`).

---

## v2.0 — Kiến trúc module hóa ban đầu
- Tách mã nguồn từ 1 tệp `index.html` sang `css/style.css` và `js/{stats,transforms,speech,app}.js`.
- Thêm nhận diện giọng nói cơ bản, lọc trùng dòng, sắp xếp dòng và xuất Markdown.
