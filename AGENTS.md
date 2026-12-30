# AGENTS.md

Hướng dẫn dành cho AI agent khi làm việc trong repository **mehub**.

## Tổng quan

- **Mục tiêu:** 1 codebase giao diện dùng chung cho **Web + APK điện thoại (Android/iOS) + Desktop (Windows/macOS/Linux)**, chạy nhẹ, làm nhanh và chi phí **$0**.
- **Stack chính:** React (hoặc Vue) + TypeScript + Vite → build ra `dist/` → đóng gói bằng **Vercel** (Web), **Capacitor** (APK/mobile), **Tauri** (Desktop).

## Tài liệu (`docs/`)

Khi cần tra cứu kiến trúc, tech stack, quy ước hoặc hướng dẫn kỹ thuật, **hãy đọc trong thư mục `docs/` trước khi đưa ra quyết định hoặc viết code**:

- [`docs/README.md`](docs/README.md) — Mục lục tổng quan và cách tổ chức tài liệu.
- [`docs/architecture/README.md`](docs/architecture/README.md) — Hướng dẫn thư mục kiến trúc.
- [`docs/architecture/tech-stack.md`](docs/architecture/tech-stack.md) — Tech stack đề xuất, lý do lựa chọn, kiến trúc tổng thể và lưu ý vận hành.

## Quy tắc cho Agent

1. **Đọc đúng tài liệu trước:** Luôn kiểm tra `docs/README.md` và `README.md` trong thư mục con liên quan trước khi đề xuất hoặc thay đổi kiến trúc/công nghệ.
2. **Giữ Rust ở mức tối thiểu:** Với Tauri, ưu tiên viết logic và giao diện bằng TypeScript ở tầng frontend; chỉ cấu hình `tauri.conf.json` trừ khi thật sự cần tích hợp hệ thống.
3. **Bám sát 1 codebase:** Mọi màn hình, state, form và gọi API đặt chung trong `src/` để dùng lại trên cả Web, Mobile và Desktop; tránh phụ thuộc API chỉ có trên trình duyệt web.
4. **Cập nhật tài liệu:** Mỗi khi thêm thư mục mới trong `docs/`, luôn tạo kèm file `README.md` hướng dẫn ngắn gọn trong thư mục đó và cập nhật lại `docs/README.md`.
