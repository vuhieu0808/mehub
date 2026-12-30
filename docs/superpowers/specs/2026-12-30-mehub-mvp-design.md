# Thiết kế MVP — mehub

**Ngày:** 2026-12-30  
**Trạng thái:** Chờ người dùng duyệt bản spec  
**Phạm vi:** MVP (Auth tài khoản được cấp, File Google Drive, Ghi chú, Lưu Link)

---

## 1. Mục tiêu & nguyên tắc

- **1 codebase giao diện dùng chung (`src/`):** React + TypeScript + Vite + Tailwind CSS → build ra `dist/` → đóng gói cho **Web (Vercel)**, **Android APK (Capacitor)**, và **Desktop (Tauri)**.
- **Chi phí $0:** Vercel Hobby + Render Free + PostgreSQL miễn phí (Neon hoặc Supabase) + Google Drive cá nhân của chủ dự án.
- **Lưu trữ tập trung trên 1 Google Drive cá nhân:** Chỉ tài khoản Google của chủ dự án (admin) kết nối Google Drive bằng OAuth 2.0 (scope `drive.file`). Mỗi người dùng được cấp quyền sẽ có thư mục riêng `MeHub/<userId>/` bên trong Drive đó.
- **Giữ Rust ở mức tối thiểu:** Với Tauri, toàn bộ UI/logic nằm ở TypeScript; chỉ cấu hình `tauri.conf.json` trừ khi thật sự cần tích hợp hệ thống.

### Ngoài phạm vi MVP (Giai đoạn 2)
- Lịch / nhắc việc (`calendar_events`).
- Đăng nhập bằng Google Sign-In theo allowlist email.
- Render/preview Markdown (trong MVP, `notes.content` vẫn lưu text thuần hoặc cú pháp Markdown bình thường).

---

## 2. Kiến trúc tổng thể & cấu trúc thư mục

```text
mehub/
├── src/                  # Frontend dùng chung (React + TS + Vite + Tailwind)
│   ├── app/              # Router, providers, layout responsive (sidebar desktop / bottom nav mobile)
│   ├── features/         # Modules độc lập: auth, files, notes, links
│   ├── lib/              # API client (HTTPS + Bearer token), storage adapter (Web/Capacitor/Tauri)
│   └── components/       # UI components tái sử dụng
├── src-tauri/            # Cấu hình Tauri Desktop (giữ Rust tối thiểu)
├── android/              # Project Capacitor Android (`npx cap add android`)
├── server/               # Backend Node.js + TypeScript (Fastify + PostgreSQL)
│   └── src/
│       ├── config/       # Env validation, CORS whitelist
│       ├── modules/      # auth, users, files, notes, links, drive
│       └── db/           # Schema & migrations PostgreSQL
└── docs/                 # Tài liệu dự án (mỗi thư mục con có README.md)
```

- **Web, APK và Desktop** chỉ giao tiếp với **`server/`** qua HTTPS REST API (ngoại trừ lúc upload trực tiếp dữ liệu file lên Resumable Upload URL của Google Drive).
- **`server/`** là nơi **duy nhất** giữ thông tin xác thực Google Drive (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`, `DRIVE_ROOT_FOLDER_ID`) và chuỗi kết nối PostgreSQL (`DATABASE_URL`).

---

## 3. Mô hình dữ liệu (PostgreSQL)

Tất cả bảng dữ liệu người dùng đều có cột `user_id` để cô lập tuyệt đối theo từng tài khoản.

### `users`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `email` | `TEXT` | UNIQUE, NOT NULL |
| `password_hash` | `TEXT` | NULLABLE (để sẵn cho Google Sign-In allowlist ở giai đoạn 2) |
| `display_name` | `TEXT` | NOT NULL |
| `role` | `TEXT` | `'admin' \| 'member'`, NOT NULL, default `'member'` |
| `drive_folder_id` | `TEXT` | NULLABLE — ID thư mục `MeHub/<userId>/` trên Google Drive |
| `is_active` | `BOOLEAN` | NOT NULL, default `true` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` |

### `files`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `user_id` | `UUID` | FK → `users.id`, NOT NULL, indexed |
| `drive_file_id` | `TEXT` | UNIQUE, NULLABLE khi `status = 'pending'`, NOT NULL khi `status = 'ready'` |
| `name` | `TEXT` | NOT NULL |
| `mime_type` | `TEXT` | NOT NULL |
| `size_bytes` | `BIGINT` | NOT NULL |
| `status` | `TEXT` | `'pending' \| 'ready'`, NOT NULL, default `'pending'` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` |

### `notes`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `user_id` | `UUID` | FK → `users.id`, NOT NULL, indexed |
| `title` | `TEXT` | NOT NULL |
| `content` | `TEXT` | NOT NULL (text thuần hoặc cú pháp Markdown) |
| `tags` | `TEXT[]` | NOT NULL, default `'{}'` |
| `is_pinned` | `BOOLEAN` | NOT NULL, default `false` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` |

### `links`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `user_id` | `UUID` | FK → `users.id`, NOT NULL, indexed |
| `url` | `TEXT` | NOT NULL |
| `title` | `TEXT` | NOT NULL |
| `description` | `TEXT` | NULLABLE |
| `tags` | `TEXT[]` | NOT NULL, default `'{}'` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` |

---

## 4. Xác thực & phân quyền

- **Không có đăng ký công khai.** Tài khoản admin đầu tiên được tạo qua script seed khi triển khai. Admin tạo hoặc khóa tài khoản thành viên qua `/api/admin/users`.
- **Cơ chế phiên đa nền tảng (Bearer Token):**
  - Không dùng cookie cross-site vì Web (Vercel), APK (`capacitor://localhost`), và Desktop (`tauri://localhost`) khác origin với backend (`onrender.com`).
  - Access token (JWT ngắn hạn, 15–60 phút) gửi qua header `Authorization: Bearer <accessToken>`.
  - Refresh token dùng để cấp lại access token khi hết hạn qua `POST /api/auth/refresh`.
  - Frontend lưu token qua adapter chung `src/lib/storage.ts` để tách biệt chi tiết lưu trữ từng nền tảng.
- **Mật khẩu:** Hash bằng `argon2` hoặc `bcrypt`. Tài khoản có `is_active = false` bị từ chối ở mọi endpoint.

---

## 5. Tích hợp Google Drive (`MeHub/<userId>/`)

### Thiết lập 1 lần cho chủ Drive
- OAuth 2.0 scope: `https://www.googleapis.com/auth/drive.file`.
- Dùng script setup chạy 1 lần trên máy cá nhân để lấy `GOOGLE_DRIVE_REFRESH_TOKEN`, sau đó cấu hình vào biến môi trường của backend trên Render cùng `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, và `DRIVE_ROOT_FOLDER_ID` (tùy chọn; nếu bỏ trống backend tự tạo/tìm folder `MeHub`).
- **Lưu ý quan trọng:** Đặt OAuth Consent Screen trên Google Cloud Console ở chế độ **In production** (dùng cá nhân không cần verify) để tránh giới hạn refresh token hết hạn sau 7 ngày của chế độ *Testing*.

### Cấp phát thư mục theo `userId`
- Khi user upload file lần đầu (`users.drive_folder_id IS NULL`), backend đảm bảo tồn tại folder gốc `MeHub`, tạo folder con tên đúng `<userId>` bên trong `MeHub`, rồi lưu ID vào `users.drive_folder_id`.

### Luồng Upload / Download / Delete
- **Upload (Resumable Upload Session):**
  1. Client gọi `POST /api/files/init-upload` với `{ name, mimeType, sizeBytes }`.
  2. Backend tạo bản ghi `files` với `status = 'pending'`, gọi Google Drive API khởi tạo Resumable Upload Session với `parents: [drive_folder_id]`, trả về `{ fileId, uploadUrl }`.
  3. Client `PUT` nội dung file trực tiếp lên `uploadUrl` (không tốn RAM/băng thông của Render Free, hỗ trợ theo dõi tiến độ).
  4. Sau khi Google Drive trả về `id` file mới, client gọi `POST /api/files/:id/complete` với `{ driveFileId }`.
  5. Backend kiểm tra lại với Google Drive API rằng `driveFileId` tồn tại và nằm đúng trong `drive_folder_id` của user đó, sau đó cập nhật `drive_file_id` và `status = 'ready'`.
- **Download:** `GET /api/files/:id/download` → backend xác minh `files.user_id === currentUser.id`, sau đó stream nội dung file từ Google Drive API về client kèm header `Content-Type` và `Content-Disposition`.
- **Delete:** `DELETE /api/files/:id` → backend xác minh quyền sở hữu, xóa file trên Google Drive (nếu đã có `drive_file_id`), rồi xóa bản ghi trong DB.

---

## 6. REST API Endpoints (MVP)

### Auth & Admin
- `POST /api/auth/login` — đăng nhập email/mật khẩu
- `POST /api/auth/refresh` — làm mới access token
- `GET /api/auth/me` — lấy thông tin user hiện tại
- `POST /api/admin/users` — (admin) tạo tài khoản mới
- `PATCH /api/admin/users/:id` — (admin) cập nhật tên, vai trò hoặc khóa/mở `is_active`

### Files
- `GET /api/files` — liệt kê file có `status = 'ready'` của user (hỗ trợ `?q=` tìm theo tên)
- `POST /api/files/init-upload` — khởi tạo upload resumable
- `POST /api/files/:id/complete` — xác nhận hoàn tất upload & đồng bộ DB
- `GET /api/files/:id/download` — tải file (stream qua backend)
- `DELETE /api/files/:id` — xóa file trên Drive & DB

### Notes
- `GET /api/notes` — danh sách ghi chú (hỗ trợ `?q=`, `?tag=`)
- `POST /api/notes` — tạo ghi chú
- `PATCH /api/notes/:id` — cập nhật ghi chú (title, content, tags, is_pinned)
- `DELETE /api/notes/:id` — xóa ghi chú

### Links
- `GET /api/links` — danh sách link (hỗ trợ `?q=`, `?tag=`)
- `POST /api/links` — tạo link (validate URL `http://` hoặc `https://`)
- `PATCH /api/links/:id` — cập nhật link
- `DELETE /api/links/:id` — xóa link

---

## 7. Giao diện dùng chung & CORS

- **Responsive layout:**
  - Màn hình rộng (Web / Desktop): sidebar trái với các mục *Files*, *Notes*, *Links*, *Account*.
  - Màn hình hẹp / dọc (APK / mobile web): bottom navigation bar cho *Files*, *Notes*, *Links*, và nút *Account* ở header.
- **Trải nghiệm khởi động nguội (cold start):** Khi request đầu tiên tới Render Free mất thời gian phản hồi, UI hiển thị trạng thái kết nối rõ ràng thay vì màn hình trắng/đơ.
- **CORS whitelist trên backend:** cho phép cấu hình qua biến môi trường `CORS_ORIGINS`, bao gồm:
  - Origin web trên Vercel (`https://<domain>.vercel.app`)
  - `capacitor://localhost` và `https://localhost` (Capacitor Android/iOS)
  - `tauri://localhost` và `http://tauri.localhost` (Tauri macOS/Linux/Windows WebView2)
  - `http://localhost:5173` (dev local)

---

## 8. Xử lý lỗi & an toàn

- **Cô lập dữ liệu bắt buộc:** Mọi query `files`, `notes`, `links` đều lọc theo `user_id = currentUser.id`. Trả `404` nếu bản ghi không tồn tại hoặc không thuộc quyền sở hữu của user hiện tại.
- **Validate đầu vào:** Dùng `zod` trên backend cho mọi body/query/params (đặc biệt validate URL cho `links`, giới hạn độ dài tên file, kích thước file tối đa hợp lý qua env `MAX_UPLOAD_BYTES`).
- **Dọn file `pending` lỗi:** Bản ghi `files` ở trạng thái `pending` không xuất hiện ở `GET /api/files` và có thể dọn định kỳ các bản ghi quá 24 giờ.
- **Lỗi đặc thù Google Drive:** Bắt riêng `invalid_grant` (refresh token hết hạn/bị thu hồi) và `storageQuotaExceeded` (hết dung lượng Drive), trả mã lỗi rõ ràng (502/507) để frontend hiển thị thông báo dễ hiểu.

---

## 9. Chiến lược kiểm thử

- **Backend (Vitest):**
  - Test xác thực (login đúng/sai, tài khoản bị khóa `is_active = false`, refresh token).
  - Test cô lập dữ liệu (user A không đọc/sửa/tải/xóa được tài nguyên của user B).
  - Test CRUD đầy đủ cho `notes` và `links`.
  - Test luồng `init-upload` → `complete` (verify folder ownership) → `download` → `delete` với Google Drive client được mock.
- **Frontend:**
  - Chạy `npm run build` sạch sẽ (TypeScript + Vite) ra `dist/`.
  - Kiểm tra tay các luồng chính (Login, Upload/Download/Delete File, CRUD Notes, CRUD Links) trên Web; kiểm tra tương thích giao diện trên Tauri dev và Capacitor Android khi khởi tạo project.
