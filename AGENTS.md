# AGENTS.md

Hướng dẫn dành cho AI agent khi làm việc trong repository **mehub**.

## Tổng quan

- **Mục tiêu:** 1 codebase giao diện dùng chung cho **Web + APK điện thoại (Android/iOS) + Desktop (Windows/macOS/Linux)**, chạy nhẹ, làm nhanh và chi phí **$0**.
- **Stack chính:** React + TypeScript + Vite → build ra `src/frontend/dist/` → đóng gói bằng **Vercel** (Web), **Capacitor** (APK/mobile), **Tauri** (Desktop). Backend Node.js + Fastify + PostgreSQL + Google Drive API nằm ở `src/backend/`.

## Cấu trúc thư mục

```text
mehub/
├── src/
│   ├── docker-compose.yml   # File Docker Compose tổng nối cả backend & frontend
│   ├── frontend/            # React + TS + Vite + Tailwind + Capacitor/Tauri + docker-compose.yml
│   └── backend/             # Fastify + TS + PostgreSQL + Google Drive + docker-compose.yml
├── docs/                    # Tài liệu dự án (mỗi thư mục con có README.md)
└── .github/workflows/       # CI & build cloud (Android APK / Windows Tauri)
```

## Tài liệu (`docs/`)

Khi cần tra cứu kiến trúc, tech stack, quy ước hoặc hướng dẫn kỹ thuật, **hãy đọc trong thư mục `docs/` trước khi đưa ra quyết định hoặc viết code**:

- [`docs/README.md`](docs/README.md) — Mục lục tổng quan và cách tổ chức tài liệu.
- [`docs/architecture/README.md`](docs/architecture/README.md) — Hướng dẫn thư mục kiến trúc.
- [`docs/architecture/tech-stack.md`](docs/architecture/tech-stack.md) — Tech stack đề xuất, lý do lựa chọn, kiến trúc tổng thể và lưu ý vận hành.
- [`docs/architecture/system-architecture.md`](docs/architecture/system-architecture.md) — Kiến trúc hoạt động chi tiết.
- [`docs/deployment/README.md`](docs/deployment/README.md) — Hướng dẫn triển khai `$0`, Docker local và GitHub Actions.
- [`docs/ui/design-guide.md`](docs/ui/design-guide.md) — Quy chuẩn màu sắc, lớp kính mờ (`glass-*`), animation và cách chọn hiệu ứng `hover:`.

## Quy tắc cho Agent

1. **Đọc đúng tài liệu trước:** Luôn kiểm tra `docs/README.md` và `README.md` trong thư mục con liên quan trước khi đề xuất hoặc thay đổi kiến trúc/công nghệ.
2. **Giữ Rust ở mức tối thiểu:** Với Tauri, ưu tiên viết logic và giao diện bằng TypeScript ở tầng frontend (`src/frontend/`); chỉ cấu hình `tauri.conf.json` trừ khi thật sự cần tích hợp hệ thống.
3. **Bám sát 1 codebase:** Mọi màn hình, state, form và gọi API đặt chung trong `src/frontend/src/` để dùng lại trên cả Web, Mobile và Desktop; tránh phụ thuộc API chỉ có trên trình duyệt web.
4. **Cập nhật tài liệu:** Mỗi khi thêm thư mục mới trong `docs/`, luôn tạo kèm file `README.md` hướng dẫn ngắn gọn trong thư mục đó và cập nhật lại `docs/README.md`.
5. **Luôn commit và rebuild container:** Sau mỗi thay đổi code, luôn commit thay đổi lên branch hiện tại và rebuild/khởi động lại container liên quan (ví dụ `cd src && docker compose up -d --build frontend` hoặc `backend`). Với thay đổi chỉ gồm tài liệu `.md`, chỉ cần commit (không cần rebuild container).
