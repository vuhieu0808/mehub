# Hướng dẫn Màu sắc, Hiệu ứng CSS & Hover (`Liquid Glass UI`)

Tài liệu này tổng hợp toàn bộ token màu, class CSS trong [`src/frontend/src/index.css`](../../src/frontend/src/index.css), bảng ưu tiên/nhóm và **quy chuẩn chọn hiệu ứng `hover:`** cho mọi component mới hoặc chỉnh sửa trong `src/frontend/src/`.

> Mục tiêu: đồng nhất trải nghiệm tương tác trên cả **Web, Android/iOS (Capacitor) và Desktop (Tauri)**, đồng thời tránh các lỗi nháy `backdrop-filter` đã gặp trước đây.

---

## 1. Bảng màu & Token

### Màu thương hiệu & nền (`@theme` trong `index.css`)

| Token / Class | Giá trị | Cách dùng |
| :--- | :--- | :--- |
| `--color-alpine-50` | `#f0f9ff` | Nền phụ cực nhẹ, tint hover |
| `--color-alpine-100` | `#e0f2fe` | Gradient nền chính |
| `--color-alpine-500` | `#0ea5e9` | Điểm nhấn chính (`sky-500`), focus ring, viền hover |
| `--color-alpine-600` | `#0284c7` | Gradient nút chính |
| `--color-alpine-700` | `#0369a1` | Chữ active pill (`sky-700`) |
| `--color-coral-500` | `#f43f5e` | Hành động nguy hiểm / khẩn cấp (`rose-500`) |
| `--color-coral-600` | `#e11d48` | Gradient nút coral |
| Chữ chính | `#0f172a` (`slate-900`) | Tiêu đề, text chính |
| Chữ phụ | `slate-600` / `slate-700` | Meta, nhãn, nút chưa active |
| Chữ mờ / disabled | `slate-400` / `slate-500` | Ngày ngoài tháng, placeholder |

### Thang ưu tiên kế hoạch (`src/frontend/src/features/plans/priority.ts`)

Luôn import `PRIORITY_META` thay vì hardcode màu:

| Mức | Mã | Nhãn | Viền trái | Chip / Badge |
| :--- | :--- | :--- | :--- | :--- |
| `1` | `P1` | Khẩn cấp | `border-l-violet-500` | `bg-violet-500/15 text-violet-700 border-violet-500/25` *(tách khỏi màu đỏ `rose` dành riêng cho **Quá hạn**)* |
| `2` | `P2` | Cao | `border-l-amber-500` | `bg-amber-500/15 text-amber-900 border-amber-500/20` |
| `3` | `P3` | Trung bình | `border-l-sky-500` | `bg-sky-500/15 text-sky-900 border-sky-500/20` |
| `4` | `P4` | Thấp | `border-l-slate-400` | `bg-slate-500/12 text-slate-800 border-slate-400/20` |

### Bảng màu nhóm Kho công việc (`GROUP_COLORS` trong `PlansSidebar.tsx`)

Whitelist duy nhất dùng chung giữa frontend và backend (`group-routes.ts`):
`bg-sky-700`, `bg-indigo-500`, `bg-emerald-500`, `bg-amber-400`, `bg-orange-500`, `bg-rose-400`, `bg-pink-400`, `bg-slate-400`.

---

## 2. Lớp kính mờ (`glass-*`) trong `index.css`

| Class | Mục đích | Lưu ý |
| :--- | :--- | :--- |
| `.glass-chrome` | Thanh điều hướng trên cùng, segmented control pill lớn | Có `backdrop-filter: blur(28px)`, nền `0.52` |
| `.glass-surface` | Khung card chính, sidebar, lưới lịch, timeline | Có `backdrop-filter: blur(28px)`, nền `0.58` |
| `.glass-popover` | Menu nổi, dropdown, popover danh sách ngày | Nền đặc hơn (`0.86`) để dễ đọc chữ đè lên nền khác |
| `.glass-control` | Nút phụ dạng pill, ô input, select | Có sẵn hover sáng nền (`0.56 -> 0.74`) và focus ring xanh |
| `.glass-pill-active` | Tab/pill đang chọn | Chữ `sky-700`, nền trắng `0.72` |
| `.glass-btn-primary` | CTA chính (`+ Thêm`, `Lưu`, `Đăng nhập`) | Gradient `#0ea5e9 -> #0284c7`, active `scale(0.98)` |
| `.glass-btn-coral` | CTA cảnh báo / xoá nổi bật | Gradient `#f43f5e -> #e11d48`, active `scale(0.98)` |

---

## 3. Quy chuẩn chọn hiệu ứng `hover:` theo loại thành phần

Chọn đúng mẫu bên dưới để UI phản hồi rõ ràng, thống nhất và **giữ nguyên 100% màu sắc gốc** (chỉ dùng chuyển động nhẹ & đổ bóng thay vì đổi màu viền/chữ/nền làm mất thanh màu ưu tiên):

| Loại thành phần | Mức độ | Class Tailwind khuyến nghị | Ví dụ đang dùng |
| :--- | :--- | :--- | :--- |
| **Card nội dung bấm được** (item trong danh sách, timeline) | Rõ ràng | `transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)]` *(không dùng `hover:border-*` để tránh ghi đè viền màu ưu tiên `border-l-*`)* | `PlanCard.tsx` |
| **Tiêu đề bên trong card** | Không đổi màu | Giữ nguyên `text-slate-900` | `PlanCard.tsx` |
| **Ô lưới lịch (trong tháng)** | Rõ ràng | `transition-all duration-150 hover:bg-white/65 hover:shadow-[inset_0_0_0_1px_rgba(15,23,42,0.14)]` | `PlansMonthGrid.tsx` |
| **Ô lưới lịch (ngoài tháng)** | Nhẹ | `hover:bg-slate-900/15 hover:shadow-[inset_0_0_0_1px_rgba(15,23,42,0.18)]` | `PlansMonthGrid.tsx` |
| **Chip sự kiện / task trên lịch** | Rõ ràng | `transition-all duration-150 hover:-translate-y-px hover:shadow-sm` *(không dùng `hover:brightness-*` làm xỉn màu gốc)* | `PlansMonthGrid.tsx` |
| **Nút phụ `glass-control` (ví dụ `+ Thêm`)** | Rõ ràng | `transition-all duration-150 hover:-translate-y-px hover:shadow-md` | `PlansTimeline.tsx` |
| **Nút icon nhỏ** (checkbox, `+`, star, arrow) | Vừa | `transition-all duration-150 hover:scale-110 hover:shadow-sm` *(nút đặt ở cạnh phải card dùng `self-center` để căn giữa dọc)* | `PlanCard.tsx`, `PlansMonthGrid.tsx` |
| **Mục trong menu / popover** | Vừa | `transition-all duration-150 hover:translate-x-0.5 hover:shadow-sm` (riêng item danh sách menu thao tác: `hover:bg-slate-900/8`, xoá: `hover:bg-rose-500/15`) | `PlanCard.tsx`, `PlansMonthGrid.tsx` |
| **Trigger chữ phụ dạng pill** (`+N mục khác`) | Nhẹ–vừa | `inline-flex items-center rounded-full px-1.5 py-0.5 transition-all duration-150 hover:bg-slate-900/10 hover:text-slate-950` | `PlansMonthGrid.tsx` |
| **Tab / segmented item chưa active** | Nhẹ | `transition-colors duration-150 hover:bg-white/55 hover:text-slate-900` | `App.tsx`, `PlansView.tsx` |
| **Nút hành động nguy hiểm (Xoá / Đăng xuất)** | Rõ ràng | `hover:bg-rose-500/15 hover:text-rose-700` | `App.tsx`, `PlanCard.tsx`, `PlansSidebar.tsx` |
| **CTA chính (`.glass-btn-primary`)** | Có sẵn | Dùng class `.glass-btn-primary` (tự tăng `brightness(1.04)` + bóng sâu hơn) | Nút `+ Thêm`, `Lưu` |

### Quy tắc Hover mở Popover / Menu
- Áp dụng cho các trigger như **`+N mục khác`** (`PlansMonthGrid.tsx`) và **nút mũi tên `ArrowRight`** (`PlanCard.tsx`, tab Reminder & Kho công việc trong `PlansSidebar.tsx`):
  1. Mở khi `onMouseEnter` **và giữ `onClick`** để vẫn dùng tốt trên thiết bị cảm ứng/mobile.
  2. Thêm **timer trễ đóng `180ms`** khi `onMouseLeave`, huỷ timer khi chuột vào popover/menu, và dọn timer khi unmount.
  3. **Bắt buộc dùng `createPortal(..., document.body)`** khi menu/popover `position: fixed` nằm bên trong ancestor có `backdrop-filter` hoặc `overflow-hidden` (ví dụ `PlanCard` bên trong `PlansTimeline`).

---

## 4. Các hiệu ứng chuyển động & Animation (`index.css`)

| Class | Công dụng |
| :--- | :--- |
| `.animate-rise-in` | Mở menu / popover / modal trượt nhẹ từ dưới lên (`220ms`) |
| `.animate-drop-out` | Đóng menu / popover / modal trượt xuống (`180ms`, dùng kèm `usePresenceValue`) |
| `.animate-fade-in` / `.animate-fade-out` | Mờ dần cho overlay / backdrop |
| `.tab-enter` | Gắn lên wrapper khi chuyển tab/mode — tự animate trực tiếp `.glass-surface` / `.glass-chrome` |
| `.hover-rise` | Hiện nút con từ từ khi hover `.group` cha |
| `.plans-scroll` | Scrollbar dọc `10px` (có track nhẹ & thumb rõ, `scrollbar-gutter: stable`, `padding-right: 8px`). Không dùng `margin-right` âm khi cha có `overflow-hidden`; thay vào đó đặt `md:pr-[18px]` lên toolbar để mép phải toolbar thẳng hàng với card còn scrollbar nằm **kế bên** card. |

Tất cả animation đều tôn trọng `@media (prefers-reduced-motion: reduce)`.

---

## 5. Ràng buộc quan trọng & Các lỗi cần tránh

1. **Không lồng `backdrop-filter` khi hover:** Thẻ con nằm bên trong `.glass-surface` (ví dụ `PlanCard`) chỉ dùng nền trắng bán trong suốt + shadow + lift, **không** gắn thêm `backdrop-blur` hay `glass-*` để tránh tạo Backdrop Root lồng nhau gây nháy nền.
2. **Giữ nguyên màu gốc khi hover:** Tránh dùng `hover:border-*` trên card có viền màu ưu tiên (`border-l-*`) vì shorthand `border-color` sẽ ghi đè cả 4 cạnh; tránh `hover:brightness-*` trên chip màu. Ưu tiên `translate`, `scale` và `shadow`.
3. **Render menu/popover `position: fixed` qua `createPortal(..., document.body)`:** Mọi ancestor có `backdrop-filter` hoặc `transform` đều tạo containing block mới làm lệch toạ độ `fixed` và có thể bị `overflow-hidden` cắt mất.
4. **Không dùng `margin-right` âm cho thanh cuộn bên trong `overflow-hidden`:** Với `.plans-scroll`, luôn giữ thanh trượt trong vùng hiển thị và thêm `md:pr-[18px]` ở toolbar phía trên để căn thẳng mép phải.
5. **Không animate `opacity`/`transform` ở thẻ cha chứa `.glass-surface`:** Dùng class `.tab-enter` ở cha để CSS animate trực tiếp từng `.glass-surface`/`.glass-chrome`.
6. **Chống tràn ở ô lưới cố định:** Với ô grid chiều cao động (như Lịch tháng), luôn có `overflow-hidden` và tính số lượng chip theo chiều cao hàng (`ResizeObserver`) để chữ `+N mục khác` không tràn qua viền.
7. **Nhấn mạnh tương tác bàn phím & mobile:** Mọi hover-to-open hoặc nút ẩn khi hover (`md:opacity-0 md:group-hover/cell:opacity-100`) đều phải có `focus-within` / `focus-visible` và hiển thị sẵn hoặc thao tác được bằng chạm trên mobile.
8. **Không dùng `hover:bg-white/*` bên trong `.glass-popover` (modal/popup):** Nền `.glass-popover` vốn đã là trắng `0.86`, nên hover màu trắng sẽ **gần như vô hình**. Với button/link/option/ngày/giờ bên trong modal hoặc popover, **luôn dùng tông tối nhẹ `hover:bg-slate-900/8` (hoặc `/10`)** kèm viền `hover:border-slate-900/16` (`.glass-popover button.glass-control:hover` trong `index.css` đã áp dụng sẵn). Với `input`/`textarea` bên trong popover, giữ nền trắng sáng (`0.98`) và chỉ đậm viền (`border-slate-900/20`).

---

## 6. Quy chuẩn Popup / Modal biểu mẫu (`PlanModal`, `NoteModal`, `LinkModal`)

Mọi form tạo mới hoặc chỉnh sửa chính (kế hoạch, ghi chú, liên kết…) đều dùng **popup modal** thống nhất thay vì đặt form inline trong trang:

- **Portal & Animation:** Render qua `createPortal(..., document.body)` kết hợp `useAnimatedPresence(open, 180)`.
  - Backdrop: `fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]` + `animate-fade-in` / `animate-fade-out`.
  - Khung hộp thoại: `glass-popover w-full max-w-[540px] space-y-5 rounded-[28px] p-6` + `animate-rise-in` / `animate-drop-out`.
- **Accessibility & Validation bằng CSS của app:**
  - Gắn `role="dialog"`, `aria-modal="true"`, `aria-label` rõ ràng lên `<form>`/`<div>`.
  - Gắn `noValidate` lên `<form>` (không dùng `required` mặc định gây tooltip trình duyệt); kiểm tra bằng TypeScript và hiển thị lỗi qua banner `role="alert"` với style `rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-700`.
- **Header chỉnh tiêu đề trực tiếp:** Đặt ô `<input>` tiêu đề lớn ngay trên header (`min-w-0 flex-1 bg-transparent text-2xl font-bold tracking-tight text-slate-900 placeholder:text-slate-400 outline-none`, `autoFocus`) ngang hàng với nút đóng `X` (`h-8 w-8 rounded-full`). Không tách thành heading tĩnh + input đóng hộp bên dưới.
- **Nhãn trường & Input:**
  - Label: `mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-500 uppercase`.
  - Input / Textarea: dùng `.glass-control rounded-2xl`.
- **Đóng modal:** Hỗ trợ cả nút `X`, nút `Hủy`, phím `Escape`, và click ra ngoài backdrop (khóa toàn bộ thao tác đóng khi đang lưu `saving`).
- **Footer:** Nút phụ `Hủy` (`glass-control rounded-full`) và CTA chính `Lưu <đối tượng>` / `Lưu thay đổi` (`glass-btn-primary rounded-full`).

---

## 7. Ghi chú rà soát hiện tại (các chỗ chưa đồng nhất nếu muốn chỉnh sau)

- `FilesView.tsx`, `LinksView.tsx`, `NotesView.tsx`: các card `.glass-surface` đang dùng `hover:bg-white/80` đơn giản — khi rảnh có thể nâng lên cùng mẫu card hover rõ ràng như `PlanCard.tsx`.
- `PlansSidebar.tsx`: các item trong menu chuột phải/arrow vẫn đang dùng `hover:bg-white/70` và `hover:bg-rose-500/12` — có thể đổi sang `hover:translate-x-0.5 hover:bg-slate-900/8` và `hover:bg-rose-500/15` để khớp hoàn toàn với `PlanCard.tsx`.
- `PlansSidebar.tsx` & `GlassPickers.tsx`: một số nút icon dùng `hover:bg-white/60` hoặc `hover:bg-white/75` khá nhẹ trên nền sáng.
