# Checklist triển khai hệ thống ($0)

Tài liệu này tổng hợp các bước cài đặt thực tế từ đầu tới cuối để chạy **mehub** với chi phí **$0**.

---

## 1. Google Cloud & Google Drive API (lấy 1 Refresh Token dùng chung)

1. Truy cập Google Cloud Console, tạo project mới (ví dụ `mehub-personal`).
2. Vào **APIs & Services → Library**, bật **Google Drive API**.
3. Vào **APIs & Services → OAuth consent screen**:
   - Chọn **External**, điền thông tin cơ bản (App name `mehub`, User support email, Developer contact).
   - Thêm scope `https://www.googleapis.com/auth/drive.file`.
   - **Quan trọng:** Bấm **Publish App** để chuyển trạng thái sang **In production**. Nếu để ở chế độ *Testing*, `refresh_token` sẽ hết hạn sau 7 ngày (`invalid_grant`).
4. Vào **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application** (hoặc Desktop app).
   - Thêm Authorized redirect URI: `http://localhost:53682/callback`.
   - Lưu lại `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET`.
5. Lấy `GOOGLE_DRIVE_REFRESH_TOKEN` trên máy local:
   ```bash
   cd src/backend
   cp .env.example .env
   # Điền GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET vào src/backend/.env
   npm install
   npm run drive:token
   ```
   Mở URL in ra ở terminal, đăng nhập bằng tài khoản Google Drive chứa dữ liệu và cấp quyền. Terminal sẽ in ra `GOOGLE_DRIVE_REFRESH_TOKEN`.
6. *(Tùy chọn)* Tạo sẵn thư mục `MeHub` trên Google Drive và lấy ID từ URL để điền vào `DRIVE_ROOT_FOLDER_ID`. Nếu để trống, server sẽ tự tạo thư mục `MeHub/<userId>/` khi người dùng tải lên tệp đầu tiên.

---

## 2. Database PostgreSQL ($0 — Neon hoặc Supabase)

1. Tạo project PostgreSQL miễn phí trên **Neon** hoặc **Supabase**.
2. Lấy chuỗi kết nối `DATABASE_URL` (có SSL nếu dịch vụ yêu cầu, ví dụ `?sslmode=require`).
3. Chạy migration tạo bảng (`users`, `files`, `notes`, `links`) và seed tài khoản admin đầu tiên:
   ```bash
   cd src/backend
   # Đặt DATABASE_URL và thông tin admin trong src/backend/.env hoặc biến môi trường shell
   npm run migrate

   SEED_ADMIN_EMAIL=admin@example.com \
   SEED_ADMIN_PASSWORD="MatKhauManhTu12KyTu" \
   SEED_ADMIN_NAME="Admin" \
   npm run seed:admin
   ```
   > Trên Windows PowerShell, đặt biến môi trường bằng `$env:SEED_ADMIN_EMAIL="..."` trước khi chạy `npm run seed:admin`.

---

## 3. Backend API trên Render Free (`src/backend/`)

1. Tạo **Web Service** mới trên Render, kết nối repository **mehub**.
2. Cấu hình build & start:
   - **Root Directory:** `src/backend`
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Cấu hình toàn bộ Environment Variables (khớp `server/.env.example`):
   - `PORT`: `3001` (hoặc để Render tự cấp qua `PORT`)
   - `DATABASE_URL`: chuỗi kết nối PostgreSQL từ bước 2
   - `JWT_ACCESS_SECRET`: chuỗi ngẫu nhiên tối thiểu 32 ký tự
   - `JWT_REFRESH_SECRET`: chuỗi ngẫu nhiên khác tối thiểu 32 ký tự
   - `JWT_ACCESS_TTL`: `30m`
   - `JWT_REFRESH_TTL`: `30d`
   - `CORS_ORIGINS`: danh sách origin cách nhau bởi dấu phẩy, bao gồm URL Vercel và origin của Mobile/Desktop:
     ```text
     https://<ten-app>.vercel.app,capacitor://localhost,https://localhost,tauri://localhost,http://tauri.localhost
     ```
   - `MAX_UPLOAD_BYTES`: `104857600` (100 MB)
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`
   - `DRIVE_ROOT_FOLDER_ID` *(tùy chọn)*
4. Kiểm tra sau deploy: truy cập `https://<ten-service>.onrender.com/api/health` trả về `{"status":"ok"}`.
   - *Lưu ý Render Free:* Service sẽ ngủ sau ~15 phút không có traffic; request đầu tiên có thể mất 30–60 giây để khởi động lại.

---

## 4. Web App trên Vercel ($0)

1. Import repository **mehub** vào Vercel.
2. Cấu hình project:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `src/frontend`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Thêm Environment Variable:
   - `VITE_API_BASE_URL=https://<ten-service>.onrender.com`
4. Deploy và kiểm tra đăng nhập, tải lên / tải xuống tệp, ghi chú, liên kết.
5. Cập nhật lại `CORS_ORIGINS` trên Render nếu domain Vercel thực tế khác với giá trị đã điền ở bước 3.

---

## 5. Đóng gói Android APK bằng Capacitor

File cấu hình [`capacitor.config.ts`](../../src/frontend/capacitor.config.ts) đã được chuẩn bị sẵn với `appId: "app.mehub.personal"`, `appName: "mehub"`, `webDir: "dist"` và `server.androidScheme: "https"`.

1. Build `dist/` với URL backend production:
   ```bash
   cd src/frontend
   VITE_API_BASE_URL=https://<ten-service>.onrender.com npm run build
   ```
2. Cài đặt Capacitor (chỉ làm một lần khi bắt đầu đóng gói Android) và đồng bộ thư mục `dist/`:
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   ```
3. Mở project Android trong Android Studio:
   ```bash
   npx cap open android
   ```
   Trong Android Studio chọn **Build → Build Bundle(s) / APK(s) → Build APK(s)** để xuất file `.apk` cài đặt lên máy cá nhân.
4. Đảm bảo `CORS_ORIGINS` trên Render có `https://localhost` và `capacitor://localhost`.

---

## 6. Đóng gói Desktop bằng Tauri (Rust tối thiểu)

Theo quy ước trong `AGENTS.md`, toàn bộ giao diện và logic gọi API nằm trong `src/` (TypeScript); không viết logic nghiệp vụ bằng Rust.

1. Khởi tạo Tauri trong repo (chỉ cấu hình `src-tauri/tauri.conf.json`):
   - `build.beforeBuildCommand`: `"npm run build"`
   - `build.frontendDist`: `"../dist"`
2. Build ứng dụng desktop trỏ về backend Render:
   ```bash
   VITE_API_BASE_URL=https://<ten-service>.onrender.com npm run tauri build
   ```
3. Đảm bảo `CORS_ORIGINS` trên Render có `tauri://localhost` và `http://tauri.localhost`.
