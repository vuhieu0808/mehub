# Thiết kế phân hệ Kế hoạch (Lịch tháng & Dòng thời gian)

**Ngày:** 2026-12-31
**Phạm vi:** Thêm tab **Kế hoạch** vào MeHub (PostgreSQL + Fastify + React Liquid Glass UI), dùng chung 1 codebase cho Web, Android/iOS (Capacitor) và Desktop (Tauri).

## 1. Mục tiêu

- Quản lý tập trung cả **Công việc có hạn chót (`task`)** lẫn **Sự kiện/khoảng thời gian (`event`)** trong cùng một nơi.
- Cung cấp 2 chế độ xem chuẩn, dễ nhìn, responsive trên cả desktop lẫn mobile:
  1. **Dòng thời gian (Vertical Agenda Timeline):** nhóm rõ theo `Quá hạn → Hôm nay → Ngày mai → 7 ngày tới → Sau đó → Chưa xếp lịch`.
  2. **Lịch tháng (Month Calendar):** lưới 6×7 chuẩn Việt Nam (`T2 → CN`), chọn ngày xem chi tiết ngay.
- Hệ thống ưu tiên **P1–P4** thống nhất màu sắc và thứ tự sắp xếp, kết hợp tự động làm nổi bật mục **Quá hạn** để nhìn vào biết ngay nên xử lý việc gì trước.
- Không thêm dependency lịch nặng ở frontend; tự viết date helper thuần TypeScript dùng `Intl.DateTimeFormat('vi-VN')`.

## 2. Ngoài phạm vi v1 (YAGNI)

- Lặp lại định kỳ (recurring rules).
- Thông báo đẩy / nhắc nhở (push notifications).
- Liên kết chéo sang Ghi chú (`notes`) hoặc Tệp tin (`files`).
- Kéo-thả đổi ngày trực tiếp trên lưới lịch.
- Chế độ trục giờ (Hourly Day/Week Grid) hoặc biểu đồ Gantt ngang.

## 3. Kiến trúc dữ liệu (PostgreSQL)

Thêm bảng `plans` vào `src/backend/src/db/schema.sql`:

```sql
CREATE TABLE IF NOT EXISTS plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('task', 'event')),
  title TEXT NOT NULL,
  description TEXT,
  priority SMALLINT NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 4),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
  all_day BOOLEAN NOT NULL DEFAULT false,
  start_at TIMESTAMPTZ,
  end_at TIMESTAMPTZ,
  due_at TIMESTAMPTZ,
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_at IS NULL OR start_at IS NULL OR end_at >= start_at),
  CHECK (kind <> 'event' OR start_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_plans_user_id ON plans(user_id);
CREATE INDEX IF NOT EXISTS idx_plans_user_start ON plans(user_id, start_at);
CREATE INDEX IF NOT EXISTS idx_plans_user_due ON plans(user_id, due_at);

CREATE TABLE IF NOT EXISTS plan_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'bg-slate-400',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_plan_groups_user_pos ON plan_groups(user_id, position);
```

Bảng `plan_groups` lưu danh sách nhóm **Kho công việc** (tên, màu chấm, thứ tự) theo từng `user_id` để đồng bộ giữa các trình duyệt/thiết bị. Quan hệ với `plans` tiếp tục dựa trên `plans.tags[1]` (1-indexed trong PostgreSQL).

### Quy ước trường thời gian

- `kind = 'task'`: dùng `due_at` làm hạn chót (cho phép `NULL` = chưa xếp lịch); `start_at` và `end_at` để `NULL`.
- `kind = 'event'`: bắt buộc có `start_at`; `end_at` tuỳ chọn (nếu có phải `>= start_at`); `due_at` để `NULL`.
- `all_day = true`: hiển thị nhãn `Cả ngày` và không tính quá hạn cho đến hết ngày local (`23:59:59.999`).

### Thang ưu tiên `priority`

| Giá trị | Mã | Nhãn | Màu nhận diện (Tailwind) |
| :--- | :--- | :--- | :--- |
| `1` | `P1` | Khẩn cấp | `rose-500` (viền trái 3px + chấm đặc + badge) |
| `2` | `P2` | Cao | `amber-500` |
| `3` | `P3` | Trung bình | `sky-500` (mặc định) |
| `4` | `P4` | Thấp | `slate-400` |

## 4. Backend API (`src/backend/src/modules/plans/routes.ts`)

Đăng ký trong `src/backend/src/app.ts` cạnh `notes` và `links`. Toàn bộ route yêu cầu `requireAuth` và luôn lọc theo `user_id = request.user.id`.

### `GET /api/plans`

Query params (validate bằng `zod`):

- `from`, `to` (ISO-8601 datetime, tuỳ chọn):
  - Nếu có truyền `from` / `to`: lấy các `event` có khoảng `[start_at, COALESCE(end_at, start_at)]` giao với `[from, to]`, và các `task` có `due_at` nằm trong `[from, to]`.
- `includeOverdue` (`"true"` | `"false"`, mặc định `"false"`): khi `"true"` sẽ lấy thêm các `task` chưa xong (`status <> 'done'`) có `due_at < from` (hoặc `< now()` nếu không có `from`).
- `includeUnscheduled` (`"true"` | `"false"`, mặc định `"false"`): khi `"true"` sẽ lấy thêm các `task` có `due_at IS NULL`.
- `kind`: `'task'` | `'event'`.
- `priority`: danh sách phân cách bằng dấu phẩy từ `1..4` (ví dụ `1` hoặc `1,2` cho bộ lọc nhanh `P1–P2`).
- `status`: `'todo'` | `'in_progress'` | `'done'` | `'active'` (trong đó `'active'` lọc `status IN ('todo', 'in_progress')`).
- `tag`: lọc chính xác phần tử trong `tags`.
- `q`: tìm kiếm `ILIKE` trên `title` và `description`.

Thứ tự sắp xếp mặc định:

```sql
ORDER BY
  (status = 'done') ASC,
  priority ASC,
  COALESCE(due_at, start_at) ASC NULLS LAST,
  created_at DESC
```

### `POST /api/plans`

Body (validate bằng `zod`):
- `kind`: `'task' | 'event'` (bắt buộc)
- `title`: string 1..200 (bắt buộc, trim)
- `description`: string <= 4000 | null (tuỳ chọn)
- `priority`: integer 1..4 (mặc định `3`)
- `status`: `'todo' | 'in_progress' | 'done'` (mặc định `'todo'`)
- `allDay`: boolean (mặc định `false`)
- `startAt`: ISO datetime | null (bắt buộc khi `kind === 'event'`, ép `null` khi `kind === 'task'`)
- `endAt`: ISO datetime | null (nếu có và có `startAt`, bắt buộc `endAt >= startAt`; ép `null` khi `kind === 'task'`)
- `dueAt`: ISO datetime | null (chỉ áp dụng khi `kind === 'task'`; ép `null` khi `kind === 'event'`)
- `tags`: string[] tối đa 20 thẻ (mặc định `[]`, trim và bỏ rỗng)

Trả về `201 Created` với `{ plan }`.

### `PATCH /api/plans/:id`

Cập nhật từng phần (dùng cả cho tick nhanh `{ status: 'done' | 'todo' }`). Kiểm tra lại tính hợp lệ sau khi merge với bản ghi hiện tại (ví dụ: nếu là `event` thì `startAt` không được xoá thành `null`, và `endAt >= startAt`). Trả về `200 OK` với `{ plan }`, hoặc `404` nếu không tồn tại / không thuộc user.

### `DELETE /api/plans/:id`

Xoá bản ghi theo `id` và `user_id`. Trả về `204 No Content` hoặc `404`.

### Định dạng JSON trả về (`PlanItem`)

```ts
export type PlanKind = "task" | "event";
export type PlanPriority = 1 | 2 | 3 | 4;
export type PlanStatus = "todo" | "in_progress" | "done";

export interface PlanItem {
  id: string;
  kind: PlanKind;
  title: string;
  description: string | null;
  priority: PlanPriority;
  status: PlanStatus;
  allDay: boolean;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PlanGroup {
  id: string;
  name: string;
  color: string;
  position?: number;
  createdAt?: string;
  updatedAt?: string;
}
```

### 4.1. Nhóm Kho công việc (`src/backend/src/modules/plans/group-routes.ts`)

Toàn bộ route yêu cầu `requireAuth`, luôn cô lập theo `user_id`, validate `name` (trim `1..40` ký tự) và `color` theo whitelist bảng màu chuẩn (`GROUP_COLORS`).

- `GET /api/plan-groups` → `{ groups: PlanGroup[] }`, sắp xếp theo `position ASC, created_at ASC`.
- `POST /api/plan-groups` → tạo nhóm mới ở cuối danh sách (`position = MAX + 1`), trả `201 { group }`. Trùng tên trong cùng user trả `409 DUPLICATE_NAME`.
- `POST /api/plan-groups/batch` → phục vụ **khởi tạo/migrate 1 lần** (khử trùng tên, giữ nguyên thứ tự, `ON CONFLICT (user_id, name) DO NOTHING`), trả `{ groups }`.
- `PATCH /api/plan-groups/reorder` → nhận `{ ids: string[] }`, cập nhật `position` theo thứ tự mảng trong một câu lệnh SQL nguyên tử, trả `{ groups }`.
- `PATCH /api/plan-groups/:id` → cập nhật `name` và/hoặc `color`. Khi đổi `name`, dùng CTE SQL nguyên tử để đồng thời cập nhật `plans.tags[1]` từ tên cũ sang tên mới cho các plan của user đó. Trả `200 { group }`, `404` nếu không tìm thấy hoặc `409` nếu trùng tên.
- `DELETE /api/plan-groups/:id` → dùng CTE SQL nguyên tử xóa nhóm và gọi `array_remove(tags, old_name)` trên mọi `plans` của user đó để task tự rơi về nhóm mặc định (`Cần làm`), không bị mồ côi. Trả `204`.

> **Migrate 1 lần từ `localStorage`:** Khi `GET /api/plan-groups` trả về rỗng, `PlansView` đọc key cũ `mehub_plan_groups_v2` (nếu có) để gọi `POST /api/plan-groups/batch`; nếu không có thì tự seed nhóm mặc định `{ name: "Cần làm", color: "bg-sky-700" }`. Sau khi đồng bộ xong, key `mehub_plan_groups_v2` được xóa khỏi trình duyệt.

## 5. Thiết kế giao diện Frontend (`src/frontend/src/features/plans/`)

Tuân thủ toàn bộ token **Liquid Glass UI** hiện có (`glass-surface`, `glass-chrome`, `glass-control`, `glass-pill-active`, `glass-btn-primary`).

### Điều hướng

- Thêm tab thứ 4 **`Kế hoạch`** (`CalendarDays` từ `lucide-react`) vào `TABS` trong `src/frontend/src/app/App.tsx`.
- Trên mobile bottom nav: đổi `grid-cols-3` → `grid-cols-4`, nhãn gọn để không bị tràn dòng ở màn hình `360px`.

### Cấu trúc component

| File | Trách nhiệm |
| :--- | :--- |
| `priority.ts` | Bảng cấu hình duy nhất cho `P1–P4` (nhãn, badge, viền trái, chấm màu, checkbox ring) và trạng thái quá hạn. |
| `dateUtils.ts` | Tạo lưới 42 ngày `T2 → CN`, format ngày/giờ `vi-VN`, kiểm tra `isOverdue`, kiểm tra event/task có rơi vào ngày `YYYY-MM-DD`, gom nhóm Timeline theo giờ local. |
| `PlanCard.tsx` | Thẻ hiển thị 1 task hoặc event: checkbox hoàn thành (`task`) hoặc icon đồng hồ (`event`), viền trái màu ưu tiên, badge `P1–P4` + badge `Quá hạn` nếu quá hạn, giờ/ngày, tags, nút sửa/xoá. Mục đã xong giảm `opacity-55` và gạch ngang tiêu đề. |
| `PlansTimeline.tsx` | Dòng thời gian dọc theo nhóm ngày: `Quá hạn` (nền `rose-500/8`, chỉ hiện khi có dữ liệu) → `Hôm nay` (luôn hiện kèm tóm tắt số lượng: ví dụ `2 P1 · 1 sự kiện · 3/5 xong`) → `Ngày mai` → `7 ngày tới` (tách từng ngày) → `Sau đó` → `Chưa xếp lịch` (có thể thu gọn). |
| `PlansMonthGrid.tsx` | Tiêu đề `← Tháng MM, YYYY →` + nút `Hôm nay`; lưới 6×7 chuẩn VN (`T2 → CN`); desktop (`md+`) hiện tối đa 3 chip màu ưu tiên + `+N`; mobile hiện tối đa 4 chấm màu + `+N`. Kèm panel chi tiết các mục của ngày đang chọn và nút `+ Thêm vào ngày này`. |
| `PlanModal.tsx` | Dialog glass tạo/sửa `task` hoặc `event`: chuyển loại bằng segmented control, chọn nhanh `P1–P4` bằng nút màu, toggle `Cả ngày`, input ngày/giờ phù hợp với loại, trạng thái, mô tả, tags. Tự điền sẵn ngày đang chọn khi tạo mới. |
| `PlansView.tsx` | Điều phối state (chế độ `timeline` / `month`, tháng đang xem, ngày đang chọn, bộ lọc, tìm kiếm, modal), gọi API `/api/plans`, optimistic toggle status. |

### Thanh điều khiển trên cùng của `PlansView`

- Hàng 1: Segmented pill **`Dòng thời gian`** | **`Lịch tháng`** + nút chính **`+ Thêm`**.
- Hàng 2 (cuộn ngang mượt trên mobile): Ô tìm kiếm + chip lọc nhanh (`Tất cả`, `Cần làm`, `P1–P2`, `Đã xong`) + lọc loại (`Công việc` / `Sự kiện`) + lọc `tag` (khi có tag).

## 6. Luồng dữ liệu & Xử lý lỗi

- **Tải dữ liệu:**
  - Khi ở chế độ **Dòng thời gian**: gọi `GET /api/plans?includeOverdue=true&includeUnscheduled=true` (kèm filter `kind`, `priority`, `status`, `tag`, `q` nếu có).
  - Khi ở chế độ **Lịch tháng**: gọi `GET /api/plans?from=<đầu lưới 42 ngày>&to=<cuối lưới 42 ngày>` để hiển thị đầy đủ cả các ngày rìa tháng trước/sau.
- **Đánh dấu hoàn thành nhanh (Optimistic UI):** Bấm checkbox cập nhật state local ngay lập tức; nếu `PATCH /api/plans/:id` thất bại thì rollback state cũ và hiển thị thông báo lỗi gọn.
- **Trạng thái biên:**
  - Không có kế hoạch nào: empty state thân thiện với nút **`+ Thêm kế hoạch`**.
  - Lọc không ra kết quả: empty state kèm nút **`Xoá bộ lọc`**.
  - Lỗi mạng: banner lỗi kèm nút **`Thử lại`** theo đúng pattern của `NotesView` / `LinksView`.
- **Múi giờ:** Mọi phép nhóm ngày (`Quá hạn`, `Hôm nay`, `Ngày mai`, ô lịch tháng) đều tính theo giờ local của thiết bị để khớp với người dùng Việt Nam (`UTC+7`) cũng như mọi múi giờ khác.

## 7. Kế hoạch kiểm thử

- **Backend (`src/backend/src/modules/plans/plans.test.ts` & `group-routes.test.ts`):**
  - Tạo, đọc, cập nhật từng phần (toggle `status`), xoá `task` và `event`.
  - Validate lỗi `400` khi `event` thiếu `startAt` hoặc `endAt < startAt`.
  - Lọc `from/to` khớp cả `event` kéo dài nhiều ngày (overlap) lẫn `task` theo `dueAt`, cùng `includeOverdue` và `includeUnscheduled`.
  - Kiểm tra thứ tự ưu tiên: chưa xong trước xong → `P1` trước `P4` → mốc thời gian gần nhất.
  - Đảm bảo cô lập dữ liệu giữa 2 user (không đọc/sửa/xoá được kế hoạch của người khác).
  - `plan-groups`: kiểm tra auth, tạo mới, chặn trùng tên `409`, chặn màu ngoài whitelist `400`, batch migrate khử trùng tên, reorder, đổi tên đồng bộ `plans.tags[1]`, xóa nhóm gỡ tag trên `plans.tags`, và cô lập dữ liệu giữa 2 user.
- **Frontend:**
  - Chạy `npm run build` (`tsc && vite build`) để đảm bảo sạch lỗi TypeScript và bundle.
  - Kiểm tra thủ công cả hai chế độ `Dòng thời gian` và `Lịch tháng` ở viewport desktop và mobile (`360px`–`390px`).
