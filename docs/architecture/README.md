# Kiến trúc (`docs/architecture`)

Thư mục này lưu trữ các tài liệu về kiến trúc hệ thống, lựa chọn công nghệ (tech stack) và các lưu ý khi triển khai đa nền tảng (Web, APK Android/iOS, Desktop).

## Danh sách tài liệu

- [`tech-stack.md`](tech-stack.md) — Tech stack đề xuất cho bài toán 1 codebase dùng chung (React/Vue + TypeScript + Vite + Capacitor + Tauri), kiến trúc chi phí $0 và các điểm cần lưu ý khi vận hành.
- [`system-architecture.md`](system-architecture.md) — Kiến trúc hoạt động chi tiết (sơ đồ thành phần, luồng auth Bearer token, upload resumable lên `MeHub/<userId>/`, download/delete và các điểm mở rộng giai đoạn sau).
