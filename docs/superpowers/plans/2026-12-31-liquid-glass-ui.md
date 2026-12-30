# Liquid Glass UI & Live Video Wallpaper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thiết kế lại toàn bộ giao diện `src/frontend/` theo phong cách **Light Frost Liquid Glass (chuẩn iOS 26)** với thanh điều hướng nổi (floating glass rail trên Desktop, floating pill trên Mobile) và hình nền video động tối ưu từ `docs/temp/meadow-mountain-clouds-moewalls-com.mp4`.

**Architecture:** Toàn bộ hiệu ứng kính dùng CSS Design Tokens thuần trong `src/frontend/src/index.css` (3 tầng: `.glass-chrome`, `.glass-surface`, `.glass-control` cùng `.glass-pill-active` và `.glass-btn-primary`) kèm fallback `@supports not` cho WebView cũ. Một component `LiveWallpaper.tsx` dùng chung bọc toàn ứng dụng trong `App.tsx`, hiển thị ảnh tĩnh `poster` tức thì, tự pause khi ẩn tab, tôn trọng `prefers-reduced-motion`, và lưu tùy chọn bật/tắt chuyển động vào `localStorage` qua `src/frontend/src/lib/storage.ts`.

**Tech Stack:** React 19, TypeScript 5.7, Vite 6, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React. Không thêm dependency runtime mới.

**Spec:** [`docs/superpowers/specs/2026-12-31-liquid-glass-ui-design.md`](../specs/2026-12-31-liquid-glass-ui-design.md)

## Global Constraints

- Không thay đổi backend (`src/backend/`), endpoint, payload hoặc logic xác thực.
- Không sửa cấu hình Rust của Tauri (`AGENTS.md` quy tắc #2).
- Không thêm thư viện runtime mới (như `framer-motion` hoặc UI library).
- Chỉ dùng 1 codebase giao diện trong `src/frontend/src/` cho Web, Capacitor Android và Tauri Desktop (`AGENTS.md` quy tắc #3).
- Không copy nguyên bản file video 15.2 MB vào `src/frontend/public/`; chỉ dùng bản đã nén `meadow-bg.mp4` (~2–4 MB, tắt audio) và `meadow-poster.jpg` (~150–300 KB).
- Bảng màu chuẩn: Alpine Sky (`#0284c7` → `#0ea5e9`), Meadow Coral (`#e11d48` / `#f43f5e`, dùng tiết chế cho trạng thái đã ghim/cảnh báo/xóa), chữ tối rõ nét (`slate-900` / `slate-700` / `slate-600`).
- Verification gate cho mọi task code: `cd src/frontend && npm run build` (`tsc && vite build`) pass sạch không lỗi.

---

### Task 1: Tạo tài nguyên nền video tối ưu (`meadow-bg.mp4` + `meadow-poster.jpg`)

**Files:**
- Create: `src/frontend/public/wallpaper/meadow-bg.mp4`
- Create: `src/frontend/public/wallpaper/meadow-poster.jpg`
- Source (read-only, do not commit): `docs/temp/meadow-mountain-clouds-moewalls-com.mp4`

**Interfaces:**
- Produces:
  - Static asset URL `/wallpaper/meadow-bg.mp4`
  - Static asset URL `/wallpaper/meadow-poster.jpg`

- [ ] **Step 1: Kiểm tra / cài đặt `ffmpeg`**

Run:
```powershell
Get-Command ffmpeg -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
```
If not found, install via winget (or stop and ask user if winget is unavailable):
```powershell
winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
```

- [ ] **Step 2: Tạo thư mục đích, nén video và trích ảnh poster**

Run:
```powershell
New-Item -ItemType Directory -Force -Path "src/frontend/public/wallpaper" | Out-Null
ffmpeg -y -i "docs/temp/meadow-mountain-clouds-moewalls-com.mp4" -an -vf "scale='min(1600,iw)':-2" -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -movflags +faststart "src/frontend/public/wallpaper/meadow-bg.mp4"
ffmpeg -y -i "docs/temp/meadow-mountain-clouds-moewalls-com.mp4" -frames:v 1 -vf "scale='min(1600,iw)':-2" -q:v 3 "src/frontend/public/wallpaper/meadow-poster.jpg"
```

- [ ] **Step 3: Kiểm tra dung lượng file đầu ra**

Run:
```powershell
Get-Item "src/frontend/public/wallpaper/*" | Select-Object Name, @{N="SizeMB";E={[math]::Round($_.Length / 1MB, 2)}}
```
Expected: `meadow-bg.mp4` nằm trong khoảng ~1.5–4.5 MB (nếu > 5 MB, tăng `-crf` lên `30` hoặc giảm scale về `1280` rồi chạy lại); `meadow-poster.jpg` < 0.5 MB.

- [ ] **Step 4: Commit**

```powershell
git add src/frontend/public/wallpaper/meadow-bg.mp4 src/frontend/public/wallpaper/meadow-poster.jpg
git commit -m "assets: add optimized meadow live wallpaper and poster fallback"
```

---

### Task 2: Design tokens Liquid Glass, `index.html`, và motion preference helper

**Files:**
- Modify: `src/frontend/src/index.css`
- Modify: `src/frontend/index.html`
- Modify: `src/frontend/src/lib/storage.ts`

**Interfaces:**
- Produces (CSS classes): `.glass-chrome`, `.glass-surface`, `.glass-control`, `.glass-pill-active`, `.glass-btn-primary`, `.glass-btn-coral`
- Produces (TS helpers in `src/frontend/src/lib/storage.ts`):
  - `loadMotionPref(): boolean | null`
  - `saveMotionPref(enabled: boolean): void`

- [ ] **Step 1: Viết design tokens và các class Liquid Glass vào `src/frontend/src/index.css`**

Replace `src/frontend/src/index.css` with:
```css
@import "tailwindcss";

@theme {
  --color-alpine-50: #f0f9ff;
  --color-alpine-100: #e0f2fe;
  --color-alpine-500: #0ea5e9;
  --color-alpine-600: #0284c7;
  --color-alpine-700: #0369a1;
  --color-coral-500: #f43f5e;
  --color-coral-600: #e11d48;
}

@layer base {
  html,
  body,
  #root {
    min-height: 100%;
  }

  body {
    color: #0f172a;
    background: linear-gradient(180deg, #bae6fd 0%, #e0f2fe 50%, #d1fae5 100%);
  }
}

@layer components {
  .glass-chrome {
    background: rgba(255, 255, 255, 0.42);
    backdrop-filter: blur(24px) saturate(180%);
    -webkit-backdrop-filter: blur(24px) saturate(180%);
    border: 1px solid rgba(255, 255, 255, 0.72);
    box-shadow:
      0 16px 40px -12px rgba(15, 23, 42, 0.16),
      0 2px 8px rgba(15, 23, 42, 0.06),
      inset 0 1px 0 rgba(255, 255, 255, 0.85),
      inset 0 -1px 0 rgba(255, 255, 255, 0.25);
  }

  .glass-surface {
    background: rgba(255, 255, 255, 0.7);
    backdrop-filter: blur(20px) saturate(160%);
    -webkit-backdrop-filter: blur(20px) saturate(160%);
    border: 1px solid rgba(255, 255, 255, 0.78);
    box-shadow:
      0 10px 30px -12px rgba(15, 23, 42, 0.12),
      0 1px 3px rgba(15, 23, 42, 0.05),
      inset 0 1px 0 rgba(255, 255, 255, 0.9);
  }

  .glass-control {
    background: rgba(255, 255, 255, 0.56);
    backdrop-filter: blur(12px) saturate(140%);
    -webkit-backdrop-filter: blur(12px) saturate(140%);
    border: 1px solid rgba(255, 255, 255, 0.75);
    box-shadow:
      0 2px 8px -4px rgba(15, 23, 42, 0.08),
      inset 0 1px 0 rgba(255, 255, 255, 0.8);
    transition:
      background-color 160ms ease,
      border-color 160ms ease,
      box-shadow 160ms ease,
      transform 120ms ease;
  }

  .glass-control:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.78);
  }

  .glass-control:focus {
    background: rgba(255, 255, 255, 0.88);
    border-color: rgba(14, 165, 233, 0.65);
    box-shadow:
      0 0 0 3px rgba(14, 165, 233, 0.2),
      inset 0 1px 0 rgba(255, 255, 255, 0.95);
    outline: none;
  }

  .glass-pill-active {
    background: rgba(255, 255, 255, 0.88);
    color: #0369a1;
    border: 1px solid rgba(255, 255, 255, 0.95);
    box-shadow:
      0 6px 16px -6px rgba(15, 23, 42, 0.16),
      inset 0 1px 0 rgba(255, 255, 255, 1);
  }

  .glass-btn-primary {
    background: linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%);
    color: #ffffff;
    border: 1px solid rgba(255, 255, 255, 0.35);
    box-shadow:
      0 8px 20px -8px rgba(2, 132, 199, 0.55),
      inset 0 1px 0 rgba(255, 255, 255, 0.45);
    transition:
      transform 120ms ease,
      box-shadow 160ms ease,
      filter 160ms ease;
  }

  .glass-btn-primary:hover:not(:disabled) {
    filter: brightness(1.04);
    box-shadow:
      0 10px 24px -8px rgba(2, 132, 199, 0.65),
      inset 0 1px 0 rgba(255, 255, 255, 0.55);
  }

  .glass-btn-primary:active:not(:disabled),
  .glass-control:active:not(:disabled) {
    transform: scale(0.98);
  }

  .glass-btn-primary:focus-visible {
    outline: none;
    box-shadow:
      0 0 0 3px rgba(14, 165, 233, 0.35),
      0 8px 20px -8px rgba(2, 132, 199, 0.55),
      inset 0 1px 0 rgba(255, 255, 255, 0.45);
  }

  .glass-btn-coral {
    background: linear-gradient(135deg, #f43f5e 0%, #e11d48 100%);
    color: #ffffff;
    border: 1px solid rgba(255, 255, 255, 0.3);
    box-shadow:
      0 6px 16px -6px rgba(225, 29, 72, 0.45),
      inset 0 1px 0 rgba(255, 255, 255, 0.35);
    transition:
      transform 120ms ease,
      filter 160ms ease;
  }

  .glass-btn-coral:hover:not(:disabled) {
    filter: brightness(1.05);
  }

  .glass-btn-coral:active:not(:disabled) {
    transform: scale(0.98);
  }
}

@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass-chrome,
  .glass-surface,
  .glass-control {
    background: rgba(255, 255, 255, 0.92);
  }
}
```

- [ ] **Step 2: Cập nhật `src/frontend/index.html`**

Change line 8 from:
```html
  <body class="bg-slate-50 text-slate-900 antialiased">
```
to:
```html
  <body class="bg-sky-100 text-slate-900 antialiased">
```

- [ ] **Step 3: Thêm `loadMotionPref` và `saveMotionPref` vào `src/frontend/src/lib/storage.ts`**

Append to `src/frontend/src/lib/storage.ts`:
```ts
const MOTION_KEY = "mehub_bg_motion";

export function loadMotionPref(): boolean | null {
  try {
    const raw = localStorage.getItem(MOTION_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return null;
  } catch {
    return null;
  }
}

export function saveMotionPref(enabled: boolean): void {
  try {
    localStorage.setItem(MOTION_KEY, String(enabled));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
```

- [ ] **Step 4: Kiểm tra build TypeScript + Vite**

Run: `cd src/frontend && npm run build`
Expected: exit code 0, no TypeScript or Vite errors.

- [ ] **Step 5: Commit**

```powershell
git add src/frontend/src/index.css src/frontend/index.html src/frontend/src/lib/storage.ts
git commit -m "feat(web): add Liquid Glass CSS design tokens and motion pref storage"
```

---

### Task 3: Component `LiveWallpaper` và khung điều hướng nổi (`App.tsx`)

**Files:**
- Create: `src/frontend/src/components/LiveWallpaper.tsx`
- Modify: `src/frontend/src/app/App.tsx`

**Interfaces:**
- Consumes: `loadMotionPref`, `saveMotionPref` from `../lib/storage`; CSS classes from Task 2; assets from Task 1.
- Produces: `LiveWallpaper({ motionEnabled: boolean })`

- [ ] **Step 1: Tạo `src/frontend/src/components/LiveWallpaper.tsx`**

```tsx
import { useEffect, useRef } from "react";

interface LiveWallpaperProps {
  motionEnabled: boolean;
}

export function LiveWallpaper({ motionEnabled }: LiveWallpaperProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !motionEnabled) return;

    const tryPlay = () => {
      if (document.hidden) {
        video.pause();
        return;
      }
      void video.play().catch(() => {
        // Autoplay may be blocked by browser policy; poster remains visible.
      });
    };

    tryPlay();
    document.addEventListener("visibilitychange", tryPlay);
    return () => {
      document.removeEventListener("visibilitychange", tryPlay);
    };
  }, [motionEnabled]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none bg-gradient-to-b from-sky-300 via-sky-200 to-emerald-100"
    >
      <img
        src="/wallpaper/meadow-poster.jpg"
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
      />
      {motionEnabled && (
        <video
          ref={videoRef}
          src="/wallpaper/meadow-bg.mp4"
          poster="/wallpaper/meadow-poster.jpg"
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-sky-950/12 via-white/5 to-sky-950/20" />
    </div>
  );
}
```

- [ ] **Step 2: Cập nhật `src/frontend/src/app/App.tsx` sang Floating Liquid Glass Shell**

Update `src/frontend/src/app/App.tsx` to:
- Initialize `motionEnabled` state from `loadMotionPref()`, falling back to `!window.matchMedia("(prefers-reduced-motion: reduce)").matches`.
- Add `handleToggleMotion()` calling `saveMotionPref(next)`.
- Render `<LiveWallpaper motionEnabled={motionEnabled} />` across all 4 shell states (`checkingAuth`, `authError`, `LoginView`, and authenticated workspace).
- Desktop (`md+`): floating rail (`sticky top-4 m-4 mr-0 flex h-[calc(100dvh-2rem)] w-64 shrink-0 flex-col rounded-[28px] glass-chrome`) with logo MeHub (`bg-gradient-to-br from-sky-400 to-sky-600`), 3 tabs (`glass-pill-active` when active), motion toggle button (`Pause`/`Play`), user card (`bg-white/45 rounded-2xl border border-white/60`), and logout button.
- Mobile (`< md`): floating top pill (`sticky top-[calc(env(safe-area-inset-top)+8px)] z-20 mx-3 mt-2 rounded-full glass-chrome px-3.5 py-2`) with logo, motion toggle icon button, and compact logout button; floating bottom pill (`fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-20 grid grid-cols-3 gap-1 rounded-full glass-chrome p-1.5`); `<main>` uses `pb-28` so bottom pill never overlaps list items.
- Checking-auth and auth-error screens use `.glass-surface rounded-[28px]` with Alpine Sky spinner/buttons.

- [ ] **Step 3: Kiểm tra build**

Run: `cd src/frontend && npm run build`
Expected: exit code 0.

- [ ] **Step 4: Commit**

```powershell
git add src/frontend/src/components/LiveWallpaper.tsx src/frontend/src/app/App.tsx
git commit -m "feat(web): add LiveWallpaper and floating Liquid Glass app shell"
```

---

### Task 4: Redesign `LoginView.tsx` theo Liquid Glass

**Files:**
- Modify: `src/frontend/src/features/auth/LoginView.tsx`

**Interfaces:**
- Consumes: `LoginViewProps { onLogin: (user: User) => void }` (unchanged); CSS classes from Task 2.

- [ ] **Step 1: Cập nhật markup & styling của `LoginView.tsx`**

Update only visual classes (preserve all auth state, validation, `wakingUp` timer, and `mapLoginError` logic):
- Outer wrapper: `flex min-h-dvh items-center justify-center px-4 py-8` (transparent so `LiveWallpaper` shines through).
- Card container: `w-full max-w-sm rounded-[32px] glass-surface p-7 sm:p-9`.
- Logo badge: `mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-sky-600 text-lg font-bold text-white shadow-[0_10px_24px_-8px_rgba(2,132,199,0.6),inset_0_1px_0_rgba(255,255,255,0.45)]`.
- Subtitle: `text-slate-600` (readable on frosted glass).
- Inputs: `glass-control w-full rounded-2xl py-2.5 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-500 disabled:opacity-60`.
- Error alert: `rounded-2xl border border-rose-200/80 bg-rose-50/85 px-3.5 py-2.5 text-sm text-rose-700 backdrop-blur-sm`.
- Waking-up alert: `rounded-2xl border border-amber-200/80 bg-amber-50/85 px-3.5 py-2.5 text-xs text-amber-900 backdrop-blur-sm`.
- Submit button: `glass-btn-primary flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60`.

- [ ] **Step 2: Kiểm tra build**

Run: `cd src/frontend && npm run build`
Expected: exit code 0.

- [ ] **Step 3: Commit**

```powershell
git add src/frontend/src/features/auth/LoginView.tsx
git commit -m "feat(web): restyle LoginView with Liquid Glass card and Alpine Sky controls"
```

---

### Task 5: Redesign `FilesView.tsx`, `NotesView.tsx`, và `LinksView.tsx` theo Liquid Glass

**Files:**
- Modify: `src/frontend/src/features/files/FilesView.tsx`
- Modify: `src/frontend/src/features/notes/NotesView.tsx`
- Modify: `src/frontend/src/features/links/LinksView.tsx`

**Interfaces:**
- Consumes: CSS classes `.glass-surface`, `.glass-control`, `.glass-btn-primary`, `.glass-btn-coral` from Task 2. No changes to any API calls, state, or event handlers.

- [ ] **Step 1: Cập nhật styling cho `FilesView.tsx`**

Apply consistently while keeping all upload/download/delete/search logic intact:
- Search input: `glass-control w-full rounded-full py-2.5 pr-9 pl-10 text-sm text-slate-900 placeholder:text-slate-500`
- Primary upload button: `glass-btn-primary inline-flex shrink-0 items-center justify-center gap-2 rounded-full px-4.5 py-2.5 text-sm font-semibold disabled:opacity-60`
- Upload progress card: `glass-surface rounded-[24px] p-4` with track `bg-slate-900/10` and fill `bg-gradient-to-r from-sky-400 to-sky-600`, percentage label `text-sky-700`.
- Action error alert: `rounded-2xl border border-rose-200/80 bg-rose-50/85 px-4 py-2.5 text-sm text-rose-700 backdrop-blur-sm`.
- Loading / error / empty states: `glass-surface rounded-[28px]`.
- Empty icon badge: `bg-sky-500/15 text-sky-700 border border-white/60`.
- File cards: `glass-surface rounded-[24px] p-4 transition hover:bg-white/80`, file icon box `bg-sky-500/15 text-sky-700 border border-white/60 rounded-2xl`.
- Download button: `glass-control inline-flex items-center gap-1.5 rounded-full border-sky-200/80 bg-sky-50/75 px-3 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-100/90`.
- Delete confirm button: `glass-btn-coral rounded-full px-3 py-1.5 text-xs font-medium`.
- Delete / Cancel buttons: `glass-control rounded-full` (`text-rose-600` for delete).

- [ ] **Step 2: Cập nhật styling cho `NotesView.tsx`**

Apply consistently while keeping all CRUD/pin/tag/search logic intact:
- Search input & `+ Ghi chú mới` button: same `glass-control rounded-full` & `glass-btn-primary rounded-full`.
- Tag filter chips: `glass-control rounded-full` when inactive, `glass-btn-primary rounded-full` when selected.
- Create/edit form: `glass-surface rounded-[28px] p-5 sm:p-6`, inputs/textarea `glass-control rounded-2xl`, pinned checkbox wrapper `glass-control rounded-2xl`, submit `glass-btn-primary rounded-full`, cancel `glass-control rounded-full`.
- Note cards: `glass-surface rounded-[24px] p-5`; pinned note adds `border-rose-300/75 ring-1 ring-rose-200/60`.
- Pinned badge: `bg-rose-500/15 text-rose-700 border border-rose-200/70 rounded-full`.
- Note content preview box: `rounded-2xl border border-white/60 bg-white/45 p-3.5 text-sm text-slate-700`.
- Action buttons (Ghim/Sửa/Xóa/Xác nhận/Hủy): rounded-full glass pills; pinned toggle uses coral tint when active.
- Loading / error / empty states: `glass-surface rounded-[28px]`.

- [ ] **Step 3: Cập nhật styling cho `LinksView.tsx`**

Apply consistently while keeping all CRUD/tag/search/URL validation logic intact:
- Same `glass-control rounded-full` search/chips and `glass-btn-primary rounded-full` CTA.
- Create/edit form: `glass-surface rounded-[28px] p-5 sm:p-6`, inputs/textarea `glass-control rounded-2xl`.
- Link cards: `glass-surface rounded-[24px] p-5 transition hover:bg-white/80`.
- Link title anchor: `text-sky-800 hover:text-sky-600`.
- Open button: `glass-control rounded-full border-sky-200/80 bg-sky-50/75 text-sky-800 hover:bg-sky-100/90`.
- Loading / error / empty states: `glass-surface rounded-[28px]`.

- [ ] **Step 4: Kiểm tra build TypeScript + Vite**

Run: `cd src/frontend && npm run build`
Expected: exit code 0, zero warnings/errors.

- [ ] **Step 5: Kiểm tra nhanh asset & không có file 15.2 MB trong `public/`**

Run:
```powershell
Get-ChildItem -Path src/frontend/public -Recurse | Select-Object FullName, @{N="SizeMB";E={[math]::Round($_.Length / 1MB, 2)}}
```
Expected: Chỉ có `meadow-bg.mp4` (< 5 MB) và `meadow-poster.jpg` (< 0.5 MB).

- [ ] **Step 6: Commit**

```powershell
git add src/frontend/src/features/files/FilesView.tsx src/frontend/src/features/notes/NotesView.tsx src/frontend/src/features/links/LinksView.tsx
git commit -m "feat(web): restyle Files, Notes, and Links views with Liquid Glass"
```

---

## Kiểm tra thủ công cuối cùng (Visual QA)

Sau khi chạy xong 5 task, mở `npm run dev` (hoặc `npm run preview`) trong `src/frontend/` và kiểm tra:
- Desktop (`1440×900` & `1280×720`): floating rail tách mép trái rõ nét, nền video chạy mượt quanh viền, chữ dễ đọc trên cả vùng hoa đỏ và vùng mây trắng.
- Mobile (`390×844` / `360×740`): floating top bar & bottom pill không che nội dung cuối danh sách, nút bật/tắt nền động hoạt động tức thì và giữ nguyên sau khi tải lại trang.
- Chuyển tab giữa `Tệp tin`, `Ghi chú`, `Liên kết` và thử tạo/sửa/ghim/xóa ghi chú, lưu/mở/xóa liên kết, tải lên/tải xuống/xóa tệp (khi có backend chạy).
