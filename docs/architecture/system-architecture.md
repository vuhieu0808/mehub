# Kiến trúc hoạt động (`mehub`)

Tài liệu này mô tả cách các thành phần của **mehub** phối hợp với nhau khi chạy thực tế để dễ tra cứu và chỉnh sửa ở các giai đoạn sau.

---

## 1. Sơ đồ tổng thể

```mermaid
flowchart LR
    subgraph Clients["Frontend chung (src/ → dist/)"]
        Web["Web (Vercel)"]
        APK["Android APK (Capacitor)"]
        Desk["Desktop (Tauri)"]
    end

    subgraph Backend["Backend (server/ — Render Free)"]
        API["REST API (Fastify + TypeScript)"]
        Auth["Auth & Phân quyền (JWT + Refresh)"]
        DriveSvc["Drive Service (1 OAuth refresh token)"]
    end

    subgraph Data["Lưu trữ ($0)"]
        DB[("PostgreSQL (Neon / Supabase)")]
        GDrive[("Google Drive cá nhân<br/>MeHub/&lt;userId&gt;/")]
    end

    Web & APK & Desk -- "HTTPS + Bearer Token" --> API
    API --> Auth
    API --> DB
    API --> DriveSvc
    DriveSvc -- "OAuth 2.0 (drive.file)" --> GDrive
    Web & APK & Desk -. "PUT trực tiếp qua<br/>Resumable Upload URL" .-> GDrive
```

### Trách nhiệm từng lớp
- **Clients (`src/`):** Chỉ hiển thị giao diện, quản lý state và gọi REST API về `server/`. Không giữ bất kỳ secret nào của Google Drive hay Database.
- **Backend (`server/`):** Kiểm tra đăng nhập & quyền sở hữu (`user_id`), CRUD `notes` / `links`, quản lý metadata `files`, và là nơi **duy nhất** giữ credential Google Drive (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`).
- **PostgreSQL:** Lưu `users`, `notes`, `links`, và metadata `files` (gồm trạng thái `pending` / `ready`, `drive_file_id`).
- **Google Drive cá nhân:** Chỉ lưu file nhị phân thật của người dùng, tách riêng theo thư mục `MeHub/<userId>/`.

---

## 2. Luồng đăng nhập & duy trì phiên (Bearer Token)

```mermaid
sequenceDiagram
    participant C as Client (Web / APK / Desktop)
    participant S as Backend API
    participant DB as PostgreSQL

    C->>S: POST /api/auth/login (email, password)
    S->>DB: Kiểm tra user & is_active = true
    DB-->>S: User hợp lệ
    S-->>C: { accessToken (ngắn hạn), refreshToken, user }
    C->>S: Request API kèm Authorization: Bearer <accessToken>
    Note over C,S: Khi accessToken hết hạn (401)
    C->>S: POST /api/auth/refresh (refreshToken)
    S-->>C: { accessToken mới }
```

- Không dùng cookie cross-site vì 3 nền tảng có origin khác backend (`vercel.app`, `capacitor://localhost`, `tauri://localhost`).
- Adapter `src/lib/storage.ts` bọc việc lưu token để sau này có thể thay bằng secure storage riêng cho APK/Desktop mà không sửa code tính năng.

---

## 3. Luồng upload file & tự động đồng bộ (`MeHub/<userId>/`)

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Backend API
    participant DB as PostgreSQL
    participant G as Google Drive API

    C->>S: POST /api/files/init-upload (name, mimeType, sizeBytes)
    S->>DB: Đọc users.drive_folder_id
    opt Chưa có thư mục user
        S->>G: Tạo/tìm MeHub/<userId>/
        G-->>S: drive_folder_id
        S->>DB: Lưu users.drive_folder_id
    end
    S->>DB: Tạo bản ghi files (status = 'pending')
    S->>G: Khởi tạo Resumable Upload Session (parents: [drive_folder_id])
    G-->>S: uploadUrl
    S-->>C: { fileId, uploadUrl }

    C->>G: PUT dữ liệu file trực tiếp lên uploadUrl
    G-->>C: { id: driveFileId }

    C->>S: POST /api/files/:id/complete ({ driveFileId })
    S->>G: Xác minh file tồn tại & đúng folder của user
    S->>DB: Cập nhật drive_file_id, status = 'ready'
    S-->>C: Metadata file hoàn chỉnh
```

### Vì sao thiết kế 2 bước `init-upload` → `complete`?
- **Không nghẽn backend miễn phí:** Dữ liệu file đi thẳng từ client lên Google Drive, không chiếm RAM/băng thông Render Free.
- **Đảm bảo dữ liệu sạch:** Chỉ những file có `status = 'ready'` mới hiện trong `GET /api/files`. File upload dở dang bị đứt mạng sẽ nằm ở `pending` và có thể dọn định kỳ.

---

## 4. Luồng tải & xóa file

- **Download (`GET /api/files/:id/download`):** Backend kiểm tra `files.user_id === currentUser.id`, sau đó stream file từ Google Drive API về client kèm `Content-Type` và `Content-Disposition`. Nhờ vậy client không bao giờ cần token Google Drive.
- **Delete (`DELETE /api/files/:id`):** Backend kiểm tra quyền sở hữu, xóa file trên Google Drive (nếu có `drive_file_id`), rồi xóa record trong PostgreSQL.

---

## 5. Điểm dễ mở rộng ở giai đoạn sau

- **Lịch (Calendar):** Thêm bảng `calendar_events` có `user_id`, thêm module `server/src/modules/calendar/` và `src/features/calendar/`.
- **Google Sign-In theo allowlist:** Cột `users.password_hash` đã cho phép `NULL`. Chỉ cần thêm endpoint verify Google ID Token và kiểm tra email có trong `users` với `is_active = true`.
- **Markdown render:** `notes.content` đã lưu nguyên văn cú pháp Markdown; chỉ cần bổ sung component preview ở frontend (`src/features/notes/`).
- **Đổi hosting backend / database:** Vì frontend chỉ phụ thuộc `VITE_API_BASE_URL` và backend chỉ phụ thuộc `DATABASE_URL` + env Google Drive, việc chuyển từ Render/Neon sang nền tảng khác không cần sửa logic nghiệp vụ.
