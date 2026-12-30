# Chạy local bằng Docker & Build cloud bằng GitHub Actions

Tài liệu này giúp bạn chạy toàn bộ **Web + Backend + PostgreSQL** ở máy local mà **không cần cài PostgreSQL hay Rust**, đồng thời build file cài đặt **Android APK** và **Windows Desktop (Tauri)** trên GitHub Actions miễn phí.

---

## 1. Chạy local bằng Docker Compose

### Chuẩn bị biến môi trường (tùy chọn Google Drive)
- Nếu chỉ test đăng nhập / Notes / Links, bạn **chưa cần** tạo file `server/.env`.
- Nếu muốn test upload/download Google Drive thật, copy `server/.env.example` thành `server/.env` rồi điền `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` (chạy `cd server && npm run drive:token` **trên máy host** để lấy token).

### Khởi động cả 3 service (`db`, `server`, `web`)
```bash
docker compose up --build
```
- **Web:** `http://localhost:8080`
- **Backend API:** `http://localhost:3001` (health check: `http://localhost:3001/api/health`)
- **PostgreSQL:** `localhost:5432` (tự động chạy `npm run migrate` mỗi lần container `server` khởi động)

### Tạo tài khoản admin đầu tiên
Mở terminal khác khi Docker đang chạy:
```bash
docker compose exec \
  -e SEED_ADMIN_EMAIL=admin@mehub.local \
  -e SEED_ADMIN_PASSWORD=MatKhauManh123 \
  -e SEED_ADMIN_NAME="Admin" \
  server npm run seed:admin
```

### Dừng & dọn dẹp
```bash
# Dừng (giữ nguyên dữ liệu DB)
docker compose down

# Dừng và xóa luôn volume DB local
docker compose down -v
```

---

## 2. GitHub Actions (không cần cài Rust hay Android Studio trên máy)

Hai workflow đã được tạo sẵn trong `.github/workflows/`:

1. **`ci.yml`** — tự chạy mỗi khi push/PR vào `main`:
   - Build frontend (`npm run build`).
   - Chạy test & build backend (`cd server && npm test && npm run build`).
2. **`build-apps.yml`** — chạy tay từ tab **Actions → Build Mobile & Desktop Apps → Run workflow** (hoặc khi push tag `v*`):
   - **Android APK (`ubuntu-latest`):** tự tạo/sync project Capacitor Android và build `app-debug.apk`, upload vào **Artifacts**.
   - **Windows Desktop Tauri (`windows-latest`):** tự bỏ qua nếu chưa có `src-tauri/tauri.conf.json`. Khi bạn thêm `src-tauri/`, GitHub Actions sẽ tự cài Rust + build `.msi` / `.exe` và upload vào **Artifacts** — máy cá nhân **không cần cài Rust compiler hay MSVC Build Tools**.

> **Lưu ý:** Khi chạy tay `build-apps.yml`, hãy điền `api_base_url` là URL HTTPS backend thật (ví dụ `https://mehub-api.onrender.com`), hoặc lưu sẵn Repository Variable tên `VITE_API_BASE_URL` trong **Settings → Secrets and variables → Actions → Variables**.
