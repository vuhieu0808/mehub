# Thiết kế lại phân hệ Ghi chú (`Quick Note`) — Bảng nhóm & Kho ghi chú

- **Ngày:** 2027-01-01
- **Trạng thái:** Chờ duyệt spec trước khi lập kế hoạch triển khai
- **Tham chiếu:** [`docs/ui/design-guide.md`](../../ui/design-guide.md), [`src/backend/src/modules/plans/group-routes.ts`](../../../src/backend/src/modules/plans/group-routes.ts)

---

## 1. Mục tiêu & Phạm vi

Thiết kế lại tab **Ghi chú** (`src/frontend/src/features/notes/`) thành trải nghiệm **Quick Note** gồm 2 chế độ xem chuyển đổi linh hoạt qua popover **Hiển thị**, kèm hệ thống **Nhóm ghi chú** đồng bộ backend tương tự `plan_groups`, chế độ **Chọn nhiều** (thao tác hàng loạt) và tuân thủ đầy đủ quy chuẩn CSS `Liquid Glass UI` + `hover:` từ phần **Kế hoạch**.

**Trong phạm vi:**
- Bảng DB `note_groups` và bộ API `/api/note-groups` (CRUD, batch seed, reorder, đồng bộ tên nhóm với `notes.tags[1]`).
- Giao diện **Quick Note** với 2 chế độ:
  1. **Bảng nhóm** (`board`): các cột nhóm ngang + badge số lượng + nút `+ Ghi chú` dưới mỗi cột + chế độ **Chọn nhiều** (ghim/bỏ ghim, chuyển nhóm, xóa hàng loạt) + modal kính mờ tạo/sửa ghi chú.
  2. **Kho ghi chú** (`library`): bố cục 3 cột (danh sách nhóm dọc bên trái + danh sách ghi chú nhóm đang chọn ở giữa + khung soạn thảo trực tiếp bên phải có autosave debounce `600ms`).
- Popover **Kiểu xem ghi chú** (nút `Hiển thị`): segmented toggle **Bảng nhóm** / **Kho ghi chú** kèm 2 thẻ preview (*Đơn giản dễ nhìn* / *Sắp xếp gọn gàng hơn*).
- Responsive đầy đủ trên Web, Android (Capacitor) và Desktop (Tauri) trong 1 codebase `src/frontend/src/`.
- Bỏ nút avatar tròn góc phải header Ghi chú để không trùng với thông tin tài khoản ở sidebar trái / header mobile của `App.tsx`.

**Ngoài phạm vi:**
- Rich-text editor phức tạp (WYSIWYG / slash command).
- Chia sẻ ghi chú giữa nhiều người dùng.
- Endpoint bulk riêng cho backend (dùng `PATCH`/`DELETE /api/notes/:id` hiện có qua `Promise.allSettled`).

---

## 2. Thiết kế Backend (`note_groups`)

### 2.1. Schema (`src/backend/src/db/schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS note_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'bg-slate-400',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_note_groups_user_pos ON note_groups(user_id, position);
```

### 2.2. API Routes (`src/backend/src/modules/notes/group-routes.ts`)

Đăng ký qua `registerNoteGroupRoutes(app, db, requireAuth)` trong `src/backend/src/app.ts`.

Dùng chung whitelist 8 màu với `plan_groups`:
`bg-sky-700`, `bg-indigo-500`, `bg-emerald-500`, `bg-amber-400`, `bg-orange-500`, `bg-rose-400`, `bg-pink-400`, `bg-slate-400`.

| Method | Endpoint | Hành vi |
| :--- | :--- | :--- |
| `GET` | `/api/note-groups` | Trả về `{ groups }` sắp xếp `position ASC, created_at ASC`. |
| `POST` | `/api/note-groups` | Tạo nhóm mới `{ name, color? }`; trùng tên trả `409 DUPLICATE_NAME`. |
| `POST` | `/api/note-groups/batch` | Seed nhiều nhóm (`ON CONFLICT (user_id, name) DO NOTHING`) và trả về toàn bộ `{ groups }`. |
| `PATCH` | `/api/note-groups/reorder` | Cập nhật `position` theo thứ tự mảng UUID `{ ids }`. |
| `PATCH` | `/api/note-groups/:id` | Đổi `name` và/hoặc `color`. Khi đổi `name`, tự động cập nhật `tags[1]` của mọi ghi chú thuộc nhóm cũ trong cùng CTE query (giống `plan_groups`). |
| `DELETE` | `/api/note-groups/:id` | Xóa nhóm và gọi `array_remove(tags, oldName)` trên bảng `notes` của user trong cùng CTE query. |

### 2.3. Quy ước nhóm mặc định & ghi chú chưa phân nhóm

- Khi frontend gọi `GET /api/note-groups` và nhận mảng rỗng `[]`, tự động gọi `POST /api/note-groups/batch` để seed 4 nhóm mặc định:
  1. `Ý tưởng` (`bg-slate-400`)
  2. `Cá nhân` (`bg-sky-700`)
  3. `Công việc` (`bg-emerald-500`)
  4. `Ghi chú họp` (`bg-amber-400`)
- Nhóm chính của một `NoteItem` được quy ước là **`note.tags[0]`**. Các thẻ từ `note.tags.slice(1)` là thẻ phụ (giữ tương thích ngược 100% với dữ liệu `notes` hiện có).
- Ghi chú có `tags` rỗng hoặc `tags[0]` không khớp với nhóm nào đang tồn tại sẽ được gom vào cột/mục ảo **Chưa phân nhóm** (chỉ hiển thị khi có ít nhất 1 ghi chú như vậy; không thể đổi tên/xóa mục ảo này).

---

## 3. Thiết kế Frontend (`src/frontend/src/features/notes/`)

### 3.1. Cập nhật dùng chung

- **`src/frontend/src/lib/types.ts`:** thêm interface `NoteGroup` (`id`, `name`, `color`, `position?`, `createdAt?`, `updatedAt?`) và `NoteViewMode = "board" | "library"`.
- **`src/frontend/src/app/App.tsx`:**
  - Cho phép tab `notes` dùng `max-w-6xl` (giống `plans`).
  - Ẩn heading `<h1>Ghi chú</h1>` mặc định khi `activeTab === "notes"` để `NotesView` tự render tiêu đề **Quick Note** cùng hàng với toolbar.

### 3.2. Cấu trúc component

| File | Trách nhiệm |
| :--- | :--- |
| `NotesView.tsx` | Orchestrator: tải song song `/api/notes` và `/api/note-groups` (seed 4 nhóm nếu rỗng), lưu `viewMode` vào `localStorage` (`mehub_note_view_mode_v1`), quản lý tìm kiếm (lọc trực tiếp phía client + debounce), CRUD nhóm/ghi chú, chế độ `multiSelect` + `selectedIds`, và render `NotesHeader` + chế độ đang chọn + `NoteModal`. |
| `NotesHeader.tsx` | Render hàng tiêu đề **Quick Note** + toolbar thay đổi theo chế độ:<br>- **`board`**: `Chọn nhiều` · `Hiển thị` · `Tìm ghi chú...` · `+ Thêm nhóm` · `+ Thêm ghi chú`.<br>- **`library`**: `Hiển thị` · `Tìm ghi chú...`. |
| `NotesDisplayPopover.tsx` | Popover **Kiểu xem ghi chú** mở từ nút `Hiển thị`: sử dụng `AnimatedPanel` (`.glass-popover`), segmented toggle **Bảng nhóm** / **Kho ghi chú** (nút active `bg-slate-900 text-white shadow-sm`), 2 thẻ preview SVG/wireframe (**Đơn giản dễ nhìn** / **Sắp xếp gọn gàng hơn**). Hỗ trợ đóng bằng click ngoài và phím `Escape`. |
| `NotesBoardView.tsx` | Chế độ **Bảng nhóm**: lưới cột ngang (desktop hiển thị gọn 4 cột/cuộn ngang mượt khi >4 nhóm). Mỗi cột có:<br>- Header pill `.glass-surface` gồm chấm tròn màu nhóm + tên nhóm + badge số lượng + nút menu `ArrowRight`/`MoreHorizontal` (hover mở + click cho mobile, `createPortal(..., document.body)` + timer đóng `180ms`).<br>- Danh sách thẻ ghi chú (có badge ghim nếu `isPinned`, xem trước 2–3 dòng nội dung, checkbox tròn khi bật `Chọn nhiều`).<br>- Nút `+ Ghi chú` dạng pill `.glass-control` bên dưới cột.<br>Khi `multiSelect` bật và `selectedIds.size > 0`, hiển thị thanh hành động nổi (`.glass-chrome`, `.animate-rise-in`) gồm: số lượng đã chọn, `Ghim / Bỏ ghim`, `Chuyển nhóm` (popover portal), `Xóa` (có bước xác nhận inline), và `Hủy`. |
| `NotesLibraryView.tsx` | Chế độ **Kho ghi chú**: bố cục 3 cột cao toàn khung trên desktop (`lg:h-[calc(100dvh-4rem)]`):<br>- **Cột trái** (`.glass-surface`): header **Nhóm ghi chú** + `+ Thêm nhóm`, danh sách nhóm dọc có chấm tròn + tên + số lượng, hỗ trợ kéo-thả sắp xếp và menu đổi tên/màu/xóa (portal).<br>- **Cột giữa**: header tên nhóm đang chọn + `+ thêm ghi chú`, đường kẻ ngang mảnh, danh sách ghi chú cuộn dọc bằng `.plans-scroll` (toolbar/header có `md:pr-[18px]`).<br>- **Cột phải** (`.glass-surface`): nhúng `NoteEditorPane`.<br>Trên mobile (`< lg`), hiển thị dạng drill-down 3 bước (`Nhóm` → `Danh sách ghi chú` → `Soạn thảo`) kèm nút `Quay lại`. |
| `NoteEditorPane.tsx` | Khung soạn thảo trực tiếp cho `NotesLibraryView`: input tiêu đề, textarea nội dung (giữ font rõ ràng, tự co giãn), quản lý thẻ phụ (`tags.slice(1)`), dropdown chọn nhóm (`tags[0]`), nút `Ghim`, `Lưu` ngay, `Xóa` (xác nhận inline). Tự lưu (`PATCH /api/notes/:id`) sau `600ms` ngừng gõ; hiển thị trạng thái *Chưa lưu / Đang lưu… / Đã lưu*. Hủy timer khi đổi ghi chú hoặc unmount và flush/clear sạch tránh ghi đè ghi chú khác. |
| `NoteModal.tsx` | Modal kính mờ (`.glass-popover`, `.animate-rise-in` / `.animate-drop-out`) để tạo mới hoặc chỉnh sửa ghi chú ở chế độ **Bảng nhóm** (và tạo mới nhanh từ `+ Thêm ghi chú`). Đồng bộ bố cục và thao tác `Escape` / backdrop click với `PlanModal`. |
| `NoteGroupMenu.tsx` | Menu hành động nhóm dùng chung cho `NotesBoardView` và `NotesLibraryView`: đổi tên inline, chọn 1 trong 8 màu `GROUP_COLORS`, xóa nhóm (có xác nhận). Luôn render qua `createPortal(..., document.body)` để tránh bị cắt bởi `overflow-hidden` hoặc lệch toạ độ do `backdrop-filter`. |

### 3.3. Quy chuẩn CSS `Liquid Glass UI` & `hover:` (theo `docs/ui/design-guide.md`)

- **Lớp kính:** `.glass-chrome` (floating bulk bar, segmented container), `.glass-surface` (cột nhóm trái, panel editor phải, header cột bảng nhóm, thẻ ghi chú không lồng thêm `backdrop-filter`), `.glass-popover` (`NotesDisplayPopover`, `NoteModal`, `NoteGroupMenu`, popover chọn nhóm), `.glass-control` (nút pill, ô tìm kiếm, `+ Ghi chú`), `.glass-btn-primary` (Lưu/Tạo), `.glass-btn-coral` (Xác nhận xóa).
- **Tránh lồng `backdrop-filter`:** Thẻ ghi chú nằm bên trong `.glass-surface` (như item ở cột giữa `NotesLibraryView`) dùng nền trắng bán trong suốt (`bg-white/60`) + border mảnh (`border-white/75`) thay vì `.glass-surface`.
- **Hiệu ứng hover giữ nguyên màu gốc:**
  - Thẻ ghi chú bấm được: `transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.18)]` (không dùng `hover:border-*`).
  - Nút phụ `.glass-control`: `transition-all duration-150 hover:-translate-y-px hover:shadow-md`.
  - Nút icon nhỏ: `transition-all duration-150 hover:scale-110 hover:shadow-sm`.
  - Mục trong menu/popover: `transition-all duration-150 hover:translate-x-0.5 hover:bg-slate-900/8` (mục xóa: `hover:bg-rose-500/15 hover:text-rose-700`).
  - Segmented tab chưa active: `transition-colors duration-150 hover:bg-white/55 hover:text-slate-900`.
- **Chuyển động & thanh cuộn:**
  - Chuyển đổi giữa **Bảng nhóm** ↔ **Kho ghi chú** gắn `.tab-enter` lên wrapper (chỉ bật sau lần đầu chuyển mode để không nháy khi F5).
  - Các vùng cuộn dọc dùng `.plans-scroll`, đặt `md:pr-[18px]` lên phần header/toolbar phía trên.
  - Popover/menu mở bằng `onMouseEnter` + `onClick` (mobile/touch), đóng trễ `180ms` khi `onMouseLeave`, hủy timer khi chuột vào popover và dọn timer khi unmount.

---

## 4. Xử lý lỗi & Edge Cases

- **Tạo/đổi tên nhóm trùng:** bắt `409 DUPLICATE_NAME`, rollback optimistic state và hiển thị thông báo tiếng Việt.
- **Autosave trong `NoteEditorPane`:** dùng ref lưu `noteId` đang sửa và `AbortController` / kiểm tra `requestId` trước khi cập nhật state để phản hồi lưu cũ không ghi đè ghi chú mới chọn. Nếu tiêu đề rỗng, không gọi API autosave và báo nhắc nhỏ cạnh nút `Lưu`.
- **Thao tác hàng loạt (`Chọn nhiều`):** dùng `Promise.allSettled`; nếu một số item lỗi thì giữ lại các item lỗi trong `selectedIds` và hiển thị thông báo lỗi số lượng thất bại.
- **Xóa nhóm đang chọn:** ở `library`, tự chuyển `selectedGroupId` sang nhóm kế tiếp còn lại (hoặc `null`).

---

## 5. Kiểm thử

- **Backend unit test:** `src/backend/src/modules/notes/note-groups.test.ts` (mô phỏng `group-routes.test.ts`):
  - `GET /api/note-groups` trả danh sách đúng thứ tự.
  - `POST /api/note-groups` tạo thành công & trả `409` khi trùng tên.
  - `POST /api/note-groups/batch` bỏ qua tên trùng và seed đủ 4 nhóm.
  - `PATCH /api/note-groups/reorder` cập nhật `position`.
  - `PATCH /api/note-groups/:id` đổi tên đồng bộ `tags[1]` của ghi chú cũ & đổi màu.
  - `DELETE /api/note-groups/:id` xóa nhóm và gỡ tag khỏi ghi chú.
- **Frontend verification:**
  - Chạy `npm run build` (TypeScript + Vite) tại `src/frontend/` không lỗi.
  - Chạy `npm test` tại `src/backend/` pass toàn bộ.
  - Kiểm tra thủ công cả 2 chế độ trên desktop & mobile: chuyển đổi popover `Hiển thị`, tạo/đổi tên/đổi màu/kéo-thả/xóa nhóm, tạo/sửa/autosave/ghim/xóa ghi chú, `Chọn nhiều` (ghim, chuyển nhóm, xóa), hover menu portal và hiệu ứng kính không bị nháy.
