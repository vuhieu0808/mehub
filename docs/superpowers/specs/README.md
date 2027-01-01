# Design Specs (`docs/superpowers/specs`)

Thư mục này chứa các bản thiết kế (spec) chi tiết của từng giai đoạn / tính năng trong dự án **mehub**.

## Danh sách tài liệu

- [`2026-12-30-mehub-mvp-design.md`](2026-12-30-mehub-mvp-design.md) — Thiết kế MVP: Backend Node.js/TS + PostgreSQL + Google Drive cá nhân (`MeHub/<userId>/`), Auth tài khoản được cấp, Files, Notes, Links trên Web/APK/Desktop.
- [`2026-12-31-liquid-glass-ui-design.md`](2026-12-31-liquid-glass-ui-design.md) — Thiết kế lại giao diện Liquid Glass (Light Frost, chuẩn iOS 26) với floating navigation, tông màu Alpine Sky & Meadow Coral, và nền video động tối ưu.
- [`2026-12-31-plans-calendar-design.md`](2026-12-31-plans-calendar-design.md) — Thiết kế phân hệ Kế hoạch (task + event hợp nhất, thang ưu tiên P1–P4, Dòng thời gian dọc và Lịch tháng chuẩn VN).
- [`2027-01-01-notes-redesign-design.md`](2027-01-01-notes-redesign-design.md) — Thiết kế lại phân hệ Ghi chú (`Quick Note`) gồm 2 chế độ **Bảng nhóm** & **Kho ghi chú**, popover `Hiển thị`, nhóm ghi chú đồng bộ backend (`note_groups`), chế độ `Chọn nhiều` và đồng bộ `Liquid Glass UI`.
- [`2027-01-01-shared-items-architecture-design.md`](2027-01-01-shared-items-architecture-design.md) — Kiến trúc 3 bảng dùng chung (`items` gốc + `notes` 1–1 + `plans` N–1) với migration idempotent, đồng bộ tức thời `title`/`body` và tự dọn `items` mồ côi.
- [`2027-01-02-recurring-plans-design.md`](2027-01-02-recurring-plans-design.md) — Thiết kế lịch lặp lại kiểu Google Calendar (Master Series + `JSONB` rule + Override con, đủ 3 phạm vi `this`/`following`/`all`, modal tùy chỉnh) và cụm chỉnh ngày/giờ mới cho cả `event` & `task`.
- [`2027-01-02-files-folders-metadata-design.md`](2027-01-02-files-folders-metadata-design.md) — Thiết kế quản lý thư mục (`folders` + `files`), lưu phẳng trên Google Drive, metadata (`description`, `tags`), index tìm kiếm toàn cục (`pg_trgm` + GIN), upload folder và xóa đệ quy.
