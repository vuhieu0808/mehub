# Thiết kế Giao diện Liquid Glass & Hình nền Video động

**Ngày:** 2026-12-31
**Phạm vi:** Redesign toàn bộ lớp giao diện dùng chung tại `src/frontend/` (Web / Vercel, Android APK / Capacitor, Desktop / Tauri). Giữ nguyên 100% logic API, xác thực, dữ liệu và hợp đồng backend.

## 1. Mục tiêu & Quyết định đã chốt

- **Nguồn cảm hứng nền:** `docs/temp/meadow-mountain-clouds-moewalls-com.mp4` (10.2 giây, ~15.2 MB) — khung cảnh núi tuyết, bầu trời xanh, mây trắng và hoa đồng cỏ đỏ san hô rất sáng.
- **Phong cách:** **Light Frost (chuẩn iOS 26)** — kính trắng mờ nhiều tầng, viền phản sáng specular mảnh, chữ tối sắc nét, không khí thoáng sáng hài hòa với cảnh núi.
- **Điều hướng:** **Floating Liquid Glass** — Desktop dùng floating glass rail tách rời mép màn hình; Mobile dùng floating pill top bar & bottom navigation lơ lửng an toàn vùng safe-area.
- **Kiến trúc kỹ thuật:** **Phương án A (CSS Design Tokens + Component dùng chung)** — không thêm dependency animation/UI nặng, đảm bảo mượt trên cả Android tầm trung và giữ bundle tối thiểu.
- **Video nền:** Nén nhẹ thành bản ~2–4 MB (`muted`, không âm thanh, lặp mượt) kèm ảnh tĩnh dự phòng (`poster`), nút bật/tắt chuyển động và tự tôn trọng `prefers-reduced-motion`.

## 2. Hệ thống Màu sắc & 3 Tầng Kính (`src/frontend/src/index.css`)

### Bảng màu (rút từ video nền)

| Token | Giá trị | Vai trò |
| :--- | :--- | :--- |
| Primary Accent (Alpine Sky) | `#0284c7` → `#0ea5e9` (`sky-600` / `sky-500`) | Nút hành động chính, active icon/label, focus ring, progress bar |
| Secondary Accent (Meadow Coral) | `#e11d48` / `#f43f5e` (`rose-600` / `rose-500`) | Badge **Đã ghim** trong Ghi chú, thao tác xóa/cảnh báo (dùng tiết chế) |
| Ink Primary | `#0f172a` (`slate-900`) | Tiêu đề, tên tệp/ghi chú/liên kết |
| Ink Secondary | `#334155` (`slate-700`) | Nội dung chính, nhãn form |
| Ink Muted | `#475569` (`slate-600`) | Phụ đề, ngày cập nhật, placeholder (đảm bảo đọc rõ trên nền sáng) |

### 3 Tầng kính mờ (Multi-layer Frost + Specular Edge)

1. **`.glass-chrome`** — Dùng cho floating rail (Desktop), floating header & floating bottom pill (Mobile).
   - Nền: `rgba(255, 255, 255, 0.42)`
   - Backdrop: `blur(24px) saturate(180%)`
   - Viền: `1px solid rgba(255, 255, 255, 0.72)`
   - Inner sheen: `inset 0 1px 0 rgba(255, 255, 255, 0.85), inset 0 -1px 0 rgba(255, 255, 255, 0.25)`
   - Bóng đổ: `0 16px 40px -12px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.06)`
2. **`.glass-surface`** — Dùng cho card Tệp tin/Ghi chú/Liên kết, form tạo/sửa, thẻ Đăng nhập, màn hình Auth error. **Đục hơn `chrome`** để bảo toàn độ tương phản chữ ngay cả khi nằm trên vùng hoa đỏ hoặc mây trắng.
   - Nền: `rgba(255, 255, 255, 0.70)`
   - Backdrop: `blur(20px) saturate(160%)`
   - Viền: `1px solid rgba(255, 255, 255, 0.78)`
   - Inner sheen: `inset 0 1px 0 rgba(255, 255, 255, 0.90)`
   - Bóng đổ: `0 10px 30px -12px rgba(15, 23, 42, 0.12), 0 1px 3px rgba(15, 23, 42, 0.05)`
3. **`.glass-control`** — Dùng cho ô tìm kiếm, input, textarea, tag chip, nút phụ.
   - Nền: `rgba(255, 255, 255, 0.56)` (hover `0.78`, focus `0.88`)
   - Backdrop: `blur(12px) saturate(140%)`
   - Viền: `1px solid rgba(255, 255, 255, 0.75)`
   - Phản hồi chạm: `transition` mượt và `active:scale-[0.98]`.
4. **Active Pill Indicator (`.glass-pill-active`)** — Dùng cho mục đang chọn trong thanh điều hướng.
   - Nền: `rgba(255, 255, 255, 0.88)`
   - Inner highlight + bóng nhẹ tách khối khỏi nền `glass-chrome`.
5. **Nút chính Alpine Sky (`.glass-btn-primary`)**:
   - Gradient: `linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%)`
   - Inner sheen: `inset 0 1px 0 rgba(255, 255, 255, 0.45)`
   - Bóng đổ xanh dịu: `0 8px 20px -8px rgba(2, 132, 199, 0.55)`
6. **Fallback khi trình duyệt/WebView không hỗ trợ `backdrop-filter`**:
   - Khối `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` chuyển các lớp kính về nền trắng bán đục `rgba(255, 255, 255, 0.92)`.

## 3. Hệ thống Video nền động (`LiveWallpaper`)

### Tài nguyên media

- `src/frontend/public/wallpaper/meadow-bg.mp4` — bản tối ưu từ `docs/temp/meadow-mountain-clouds-moewalls-com.mp4` (H.264, tắt audio `-an`, độ phân giải tối đa 1920px hoặc 1280px, `movflags +faststart`, dung lượng mục tiêu ~2–4 MB).
- `src/frontend/public/wallpaper/meadow-poster.jpg` — trích từ frame đại diện đầu video, chất lượng web (~150–300 KB), hiện ngay tức thì trong lúc video tải hoặc khi người dùng tắt chuyển động.
- *Lưu ý môi trường:* Trên máy phát triển hiện chưa có `ffmpeg` trong PATH. Khi triển khai, cần cài `ffmpeg` (hoặc nén bằng công cụ ngoài) để tạo đúng 2 file trên; file gốc trong `docs/temp/` không được commit nguyên bản 15.2 MB vào `public/`.

### Component `src/frontend/src/components/LiveWallpaper.tsx`

- **Vị trí lớp:** `fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none` với lớp nền fallback gradient trời xanh (`from-sky-300 via-sky-200 to-emerald-100`).
- **Thẻ media:**
  - Luôn hiển thị `<img>` hoặc CSS `background-image` từ `meadow-poster.jpg` với `object-cover` để không bao giờ bị màn hình trắng/đen khi video chưa tải xong hoặc autoplay bị chặn.
  - Render `<video autoPlay loop muted playsInline preload="metadata" poster="/wallpaper/meadow-poster.jpg">` khi `motionEnabled === true`.
- **Lớp scrim bảo vệ độ tương phản:** Một lớp `div` gradient siêu nhẹ (`from-sky-950/10 via-transparent to-sky-950/20`) đặt ngay trên video và dưới nội dung để đảm bảo rìa trên/dưới luôn rõ nét mà không làm xỉn cảnh núi.
- **Tối ưu pin & khả năng truy cập:**
  - Đọc `window.matchMedia("(prefers-reduced-motion: reduce)")`: nếu người dùng chưa tự chọn preference, mặc định tắt chuyển động khi hệ thống yêu cầu giảm chuyển động.
  - Lắng nghe `visibilitychange`: tự gọi `video.pause()` khi `document.hidden === true` và `video.play()` lại khi quay lại tab/app (nếu `motionEnabled === true`).
  - Nếu `video.play()` bị reject (autoplay policy), giữ nguyên ảnh `poster` tĩnh và không văng lỗi console.

### Lưu trạng thái bật/tắt chuyển động (`src/frontend/src/lib/storage.ts`)

Bổ sung 2 hàm gọn theo đúng pattern sẵn có trong `storage.ts`:
- `loadMotionPref(): boolean | null` (key `"mehub_bg_motion"`)
- `saveMotionPref(enabled: boolean): void`

Khi chưa có giá trị trong `localStorage` (`null`), `App` dùng `!prefersReducedMotion`.

## 4. Bố cục & Thiết kế Từng Màn hình

Không thêm framework UI mới; giữ mọi thay đổi trong `src/frontend/src/` và `src/frontend/index.html`.

### `src/frontend/index.html`
- Đổi màu nền dự phòng `<body>` từ `bg-slate-50` sang nền sáng tông trời nhẹ `bg-sky-100 text-slate-900 antialiased` để tránh nháy trắng/xám trước khi poster tải xong.

### `src/frontend/src/app/App.tsx` (Khung điều hướng & trạng thái phiên)
- Bọc toàn bộ ứng dụng (bao gồm trạng thái **Loading**, **Auth Error**, **Login**, và **Main Workspace**) trong `<LiveWallpaper motionEnabled={motionEnabled} />`.
- **Desktop (`md+`):**
  - Floating Glass Rail bên trái (`sticky top-4 m-4 mr-0 h-[calc(100dvh-2rem)] w-64 shrink-0 rounded-[28px] glass-chrome`).
  - Gồm: Logo MeHub (gradient Alpine Sky), danh sách 3 tab (`Tệp tin`, `Ghi chú`, `Liên kết`) với `.glass-pill-active` khi đang chọn, nút **Nền động / Tĩnh** (icon `Play`/`Pause` gọn nhẹ kèm nhãn), thẻ thông tin người dùng (nền kính nhẹ `bg-white/45 rounded-2xl`), và nút Đăng xuất.
  - Vùng nội dung chính có `px-8 py-8` cuộn độc lập phía trên video nền cố định.
- **Mobile (`< md`):**
  - **Floating Top Bar:** `sticky top-[calc(env(safe-area-inset-top)+8px)] z-20 mx-3 mt-2 rounded-full glass-chrome px-3.5 py-2` gồm logo + tên MeHub, nút icon bật/tắt nền động, và nút Đăng xuất gọn.
  - **Floating Bottom Navigation:** `fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-20 grid grid-cols-3 gap-1 rounded-full glass-chrome p-1.5` với `.glass-pill-active` bo tròn cho tab đang chọn.
  - **Padding dưới vùng cuộn:** `pb-28` để card cuối cùng không bao giờ bị che khuất bởi thanh tab nổi.
- **Màn hình Checking Auth & Auth Error:** Dùng `.glass-surface rounded-[28px]` nổi giữa nền video.

### `src/frontend/src/features/auth/LoginView.tsx`
- Thẻ đăng nhập trung tâm dùng `.glass-surface rounded-[32px] p-7 sm:p-9` nổi trên cảnh núi tuyết.
- Logo chữ **M** trong ô bo tròn `rounded-2xl` gradient Alpine Sky có specular highlight.
- Input email & mật khẩu dùng `.glass-control rounded-2xl`.
- Nút Đăng nhập dùng `.glass-btn-primary rounded-2xl`.
- Khối thông báo lỗi (`rose-50/85 border-rose-200 text-rose-700`) và thông báo waking up (`amber-50/85 border-amber-200 text-amber-900`) bán trong suốt có `backdrop-blur-sm`.

### `src/frontend/src/features/files/FilesView.tsx`
- Thanh công cụ: search input `.glass-control rounded-full` + nút **Tải tệp lên** `.glass-btn-primary rounded-full`.
- Thẻ tiến trình tải lên: `.glass-surface rounded-[24px]`, thanh progress track `bg-slate-900/10` + fill gradient Alpine Sky.
- Danh sách tệp tin: mỗi dòng là `.glass-surface rounded-[24px]` với icon file trong ô kính xanh nhẹ (`bg-sky-500/15 text-sky-700`).
- Giữ nguyên xác nhận xóa inline 2 bước; nút Tải xuống dùng kiểu kính xanh nhạt, nút Xóa dùng kiểu kính đỏ san hô khi hover/xác nhận.
- Trạng thái Loading / Error / Empty dùng `.glass-surface rounded-[28px]`.

### `src/frontend/src/features/notes/NotesView.tsx`
- Thanh công cụ & dãy lọc thẻ (`#tag`) dùng `.glass-control rounded-full`; thẻ đang chọn dùng gradient Alpine Sky chữ trắng.
- Form tạo/sửa ghi chú: `.glass-surface rounded-[28px]` với input/textarea `.glass-control rounded-2xl`.
- Card ghi chú: `.glass-surface rounded-[24px]`; ghi chú **Đã ghim** có viền ánh san hô nhẹ (`border-rose-300/70 ring-1 ring-rose-200/50`) và badge `Đã ghim` tông **Meadow Coral** (`bg-rose-500/15 text-rose-700`).
- Khung nội dung ghi chú bên trong card dùng `bg-white/45 border border-white/60 rounded-2xl` để dễ đọc văn bản dài mà vẫn thấy chiều sâu kính.

### `src/frontend/src/features/links/LinksView.tsx`
- Đồng bộ cùng thanh công cụ, tag filter chips, form tạo/sửa và các trạng thái Loading / Error / Empty với `NotesView` và `FilesView`.
- Tiêu đề liên kết dùng `text-sky-800 hover:text-sky-600` để nổi bật và dễ đọc trên nền kính sáng.
- Nút **Mở** dùng kính xanh Alpine Sky; nút Sửa/Xóa giữ kiểu kính nhẹ đồng bộ.

## 5. Ràng buộc & Ngoài phạm vi

- Không thay đổi bất kỳ endpoint, payload, hoặc luồng xử lý lỗi nào của backend (`src/backend/`).
- Không sửa cấu hình Rust của Tauri (`AGENTS.md` quy tắc #2).
- Không thêm thư viện runtime mới (như `framer-motion` hoặc component library).
- Chưa làm chế độ Dark Mode trong đợt này (chỉ chốt **Light Frost**).
- Chưa thêm hiệu ứng SVG refraction (`feDisplacementMap`) hoặc con trỏ ánh sáng động để đảm bảo FPS ổn định trên thiết bị di động.

## 6. Tiêu chí kiểm tra khi hoàn thành

1. `npm run build` trong `src/frontend/` (`tsc && vite build`) chạy sạch không lỗi TypeScript hay Vite.
2. Không còn file video 15.2 MB nào bị nhúng trực tiếp vào `src/frontend/public/` (chỉ dùng bản tối ưu + `meadow-poster.jpg`).
3. Kiểm tra giao diện trên cả Desktop (1440px / 1280px) và Mobile (375px–390px):
   - Chữ dễ đọc trên cả vùng mây trắng và vùng hoa đỏ của video nền.
   - Floating glass rail (Desktop) và floating pill bottom bar (Mobile) không che khuất nội dung hoặc vi phạm safe-area.
   - Nút bật/tắt nền động hoạt động ngay lập tức, giữ trạng thái sau khi reload trang.
   - Toàn bộ chức năng đăng nhập, tìm kiếm, tạo/sửa/ghim/xóa ghi chú, lưu/mở/xóa liên kết, tải lên/tải xuống/xóa tệp hoạt động bình thường.
