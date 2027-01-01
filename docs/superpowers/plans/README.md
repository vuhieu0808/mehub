# Implementation Plans (`docs/superpowers/plans`)

Thư mục này chứa các kế hoạch triển khai chi tiết (từng task nhỏ, có kiểm thử và commit riêng) được tạo từ các bản spec trong `docs/superpowers/specs/`.

## Danh sách kế hoạch

- [`2026-12-30-mehub-mvp.md`](2026-12-30-mehub-mvp.md) — Kế hoạch triển khai MVP cho **mehub** (7 task: Backend DB/Auth/Notes/Links/Google Drive Files + Frontend responsive/Notes/Links/Files + cấu hình đóng gói Capacitor/Tauri).
- [`2026-12-31-liquid-glass-ui.md`](2026-12-31-liquid-glass-ui.md) — Kế hoạch triển khai giao diện Liquid Glass (Light Frost, chuẩn iOS 26) & nền video động tối ưu (5 task).
- [`2026-12-31-plans-calendar.md`](2026-12-31-plans-calendar.md) — Kế hoạch triển khai phân hệ Kế hoạch (schema + `/api/plans` + Vitest + Lịch tháng & Dòng thời gian + Liquid Glass UI, 5 task).

- [`2027-01-01-notes-redesign.md`](2027-01-01-notes-redesign.md) — Kế hoạch triển khai lại phân hệ Ghi chú (`Quick Note`: `note_groups` backend + test, 2 chế độ **Bảng nhóm** & **Kho ghi chú**, popover `Hiển thị`, `Chọn nhiều`, autosave và đồng bộ `Liquid Glass UI`, 6 task).
- [`2027-01-01-shared-items-architecture.md`](2027-01-01-shared-items-architecture.md) — Kế hoạch triển khai kiến trúc 3 bảng dùng chung (`items` + `notes` + `plans`, migration idempotent, API JOIN + dọn `items` mồ côi, unit test và verify container, 4 task).
- [`2027-01-02-recurring-plans.md`](2027-01-02-recurring-plans.md) — Kế hoạch triển khai lịch lặp lại kiểu Google Calendar (Master Series + `JSONB` rule + Override con, 3 phạm vi `this`/`following`/`all`, modal tùy chỉnh) và cụm chỉnh ngày/giờ mới cho cả `event` & `task` (7 task).
- [`2027-01-02-files-folders-metadata.md`](2027-01-02-files-folders-metadata.md) — Kế hoạch triển khai quản lý thư mục (`folders` + `files`), metadata (`description`, `tags`), tìm kiếm toàn cục (`pg_trgm` + GIN), upload folder, move chống vòng lặp và xóa đệ quy (6 task).
