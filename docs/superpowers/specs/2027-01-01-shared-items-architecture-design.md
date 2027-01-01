# Kiến trúc 3 bảng dùng chung (`items` + `notes` + `plans`)

- **Ngày:** 2027-01-01
- **Trạng thái:** Chờ duyệt spec trước khi lập kế hoạch triển khai
- **Tham chiếu:** [`src/backend/src/db/schema.sql`](../../../src/backend/src/db/schema.sql), [`src/backend/src/db/migrate.ts`](../../../src/backend/src/db/migrate.ts)

---

## 1. Mục tiêu & Phạm vi

Chuyển mô hình dữ liệu giữa **Quick note (`notes`)** và **Kế hoạch (`plans`)** sang kiến trúc **Class-Table Inheritance (3 bảng)** để dùng chung **1 nguồn dữ liệu duy nhất** (`items.title`, `items.body`) và tạo nền móng sạch cho các phân hệ tương lai (*Project*, *To-do list*, *Wiki*…).

**Quan hệ dữ liệu đã chốt:**
- **`items` (bảng gốc):** chứa thông tin dùng chung (`id`, `user_id`, `title`, `body`, `created_at`, `updated_at`).
- **`notes` (1–1 với `items`):** `item_id` là PK đồng thời là FK → `items(id) ON DELETE CASCADE`.
- **`plans` (N–1 với `items`):** `id` là PK riêng, `item_id` là FK → `items(id) ON DELETE CASCADE`. Một `item` có thể đồng thời có 1 `note` và nhiều `plan` (ví dụ vừa ở *Kho công việc*, vừa ở *Lịch hôm nay*).
- **`note_groups` và `plan_groups`:** giữ nguyên độc lập để mỗi phân hệ có nhóm/màu/thứ tự riêng.

---

## 2. Schema Database (`src/backend/src/db/schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_items_user_id ON items(user_id);

CREATE TABLE IF NOT EXISTS notes (
  item_id UUID PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tags TEXT[] NOT NULL DEFAULT '{}',
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notes_user_id ON notes(user_id);

CREATE TABLE IF NOT EXISTS plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('task', 'event')),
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
CREATE INDEX IF NOT EXISTS idx_plans_item_id ON plans(user_id, item_id);
CREATE INDEX IF NOT EXISTS idx_plans_user_start ON plans(user_id, start_at);
CREATE INDEX IF NOT EXISTS idx_plans_user_due ON plans(user_id, due_at);
```

**Chính sách giới hạn độ dài:**
- `items.title`: `1..200` ký tự (trimmed).
- `items.body`: tối đa `100000` ký tự (dùng chung cho cả `notes.content` và `plans.description`, tránh cắt ngắn nội dung khi một note dài được thêm vào Kế hoạch).

---

## 3. Migration dữ liệu cũ (`src/backend/src/db/migrate.ts`)

Migration phải **idempotent** và chạy trong **1 transaction (`BEGIN` / `COMMIT`, `ROLLBACK` nếu lỗi)**:

1. Kiểm tra `information_schema.columns`:
   - Nếu bảng `notes` **chưa tồn tại** (DB mới tinh): chạy thẳng `schema.sql`.
   - Nếu bảng `notes` **đã tồn tại và còn cột `title`** (schema cũ):
     1. Tạo bảng `items` mới (nếu chưa có).
     2. Copy toàn bộ `notes` cũ sang `items`, **giữ nguyên `notes.id` làm `items.id`** (`ON CONFLICT (id) DO NOTHING`).
     3. Đổi tên `notes` → `notes_legacy`, tạo bảng `notes` mới (`item_id PK`), copy `(id → item_id, user_id, tags, is_pinned, created_at, updated_at)`.
     4. Với bảng `plans` cũ:
        - Đổi tên `plans` → `plans_legacy`, tạo bảng `plans` mới (có `item_id NOT NULL`, bỏ `title`, `description`, `note_id`).
        - Nếu dòng `plans_legacy` có `note_id` **và** `items.id = note_id` tồn tại: chèn vào `plans` mới với `item_id = note_id` (kế thừa trực tiếp nội dung của note gốc).
        - Ngược lại (plan độc lập hoặc `note_id` null/mồ côi): tạo 1 dòng mới trong `items (id, user_id, title, body, created_at, updated_at)` dùng `gen_random_uuid()`, rồi chèn dòng vào `plans` mới với `item_id` vừa tạo.
     5. Xóa `plans_legacy` và `notes_legacy`.
     6. Đảm bảo toàn bộ index của `items`, `notes`, `plans` được tạo đầy đủ.
   - Nếu bảng `notes` **đã có cột `item_id`** (đã migrate): bỏ qua bước chuyển đổi, chỉ chạy `CREATE TABLE/INDEX IF NOT EXISTS`.

---

## 4. Thiết kế Backend API

### 4.1. `/api/notes` (`src/backend/src/modules/notes/routes.ts`)

- **`GET /api/notes`:**
  - `SELECT n.item_id, n.tags, n.is_pinned, i.title, i.body, i.created_at, i.updated_at FROM notes n JOIN items i ON i.id = n.item_id WHERE ... ORDER BY n.is_pinned DESC, i.updated_at DESC`.
  - Search `?q=` lọc trên `i.title ILIKE ... OR i.body ILIKE ...`.
  - Trả về: `{ id: row.item_id, itemId: row.item_id, title, content: row.body, tags, isPinned, createdAt, updatedAt }`.
- **`POST /api/notes`:**
  - Trong 1 transaction (hoặc helper `withTransaction` tương thích `DbClient` mock): `INSERT INTO items` → `INSERT INTO notes (item_id, ...)`.
- **`PATCH /api/notes/:id`:**
  - Kiểm tra `notes.item_id = $id AND notes.user_id = $userId`.
  - Cập nhật `items` (`title`, `body`, `updated_at = now()`) và `notes` (`tags`, `is_pinned`, `updated_at = now()`) trong 1 transaction (nếu có truyền trường tương ứng).
  - Mọi `plans` cùng `item_id` tự động phản ánh `title` và `body` mới ngay lập tức.
- **`DELETE /api/notes/:id`:**
  - Xóa dòng trong `notes`.
  - **Dọn `items` mồ côi:** nếu không còn dòng nào trong `plans` trỏ `item_id` đó thì xóa luôn dòng trong `items`. Nếu còn `plans`, **giữ nguyên** `items` và `plans`.

### 4.2. `/api/plans` (`src/backend/src/modules/plans/routes.ts`)

- **`GET /api/plans`:**
  - `SELECT p.id, p.item_id, p.kind, p.priority, p.status, p.all_day, p.start_at, p.end_at, p.due_at, p.tags, p.created_at, i.title, i.body, i.updated_at FROM plans p JOIN items i ON i.id = p.item_id WHERE ...`.
  - Search `?q=` lọc trên `i.title ILIKE ... OR i.body ILIKE ...`.
  - Hỗ trợ query `?itemId=<uuid>` (và giữ alias `?noteId=<uuid>` lọc cùng cột `p.item_id`).
  - Trả về: `{ id, itemId, noteId: itemId, kind, title, description: body || null, priority, status, allDay, startAt, endAt, dueAt, tags, createdAt, updatedAt }`.
- **`POST /api/plans`:**
  - Chấp nhận `itemId` (hoặc alias `noteId`).
  - Nếu có `itemId`/`noteId`: xác minh `items.id = $itemId AND items.user_id = $userId` (trả `404` nếu không tồn tại hoặc không thuộc user). Không tạo dòng `items` trùng; chỉ `INSERT INTO plans (item_id, ...)`.
  - Nếu không có `itemId`/`noteId`: `INSERT INTO items` → `INSERT INTO plans`.
- **`PATCH /api/plans/:id`:**
  - Nếu body có `title` hoặc `description`: cập nhật `items.title` / `items.body` + `items.updated_at = now()`.
  - Cập nhật các trường lịch/ưu tiên/trạng thái/tags trên bảng `plans`.
  - Ghi chú gốc cùng `item_id` tự động phản ánh `title` và `body` mới ngay lập tức.
- **`DELETE /api/plans/:id`:**
  - Xóa dòng trong `plans`.
  - **Dọn `items` mồ côi:** nếu không còn dòng nào trong `notes` **và** không còn dòng nào trong `plans` khác trỏ `item_id` đó thì xóa dòng trong `items`.

### 4.3. `/api/note-groups` (`src/backend/src/modules/notes/group-routes.ts`)

Không đổi — vẫn thao tác trên bảng `note_groups` và cột `notes.tags` (hiện vẫn nằm ở bảng `notes`).

---

## 5. Cập nhật Frontend

- **`src/frontend/src/lib/types.ts`:**
  - Thêm `itemId?: string;` vào `NoteItem`.
  - Thêm `itemId?: string;` vào `PlanItem` (giữ `noteId?: string | null;` làm alias tương thích ngược).
- **`src/frontend/src/features/notes/NotePlanActions.tsx`:**
  - Truyền/dùng `itemId` khi gọi `GET /api/plans?itemId=...` và `POST /api/plans` với `{ itemId }`.
  - Không thay đổi giao diện hay hành vi toggle (`Thêm vào kho công việc` / `Thêm vào lịch hôm nay`).

---

## 6. Kiểm thử

- Backend unit tests (`vitest`):
  - `src/backend/src/modules/notes/shared-items.test.ts`:
    - Tạo note → tạo 2 plan (backlog + today) cùng `itemId` → sửa `title`/`content` bên note → cả 2 plan thấy ngay nội dung mới.
    - Sửa `title`/`description` bên plan → note gốc và plan còn lại thấy ngay nội dung mới.
    - Xóa 1 plan không xóa note và không xóa plan còn lại.
    - Xóa note khi còn plan → plan vẫn còn nguyên dữ liệu `items`.
    - Xóa nốt đối tượng cuối cùng → dòng `items` mồ côi được dọn sạch.
    - Chặn tạo plan trỏ vào `itemId` của user khác (`404`).
  - Cập nhật mock DB trong `notes-links.test.ts`, `plans.test.ts`, `group-routes.test.ts` (nếu cần) để toàn bộ suite pass.
- Verification thực tế:
  - Chạy `npm --prefix src/backend test`.
  - Chạy `npx --prefix src/frontend tsc -p src/frontend/tsconfig.json --noEmit && npm --prefix src/frontend run build`.
  - Rebuild cả 2 container Docker và kiểm tra `migrate.ts` chuyển đổi an toàn dữ liệu thật đang có trong `mehub-db-1` (kiểm tra số lượng `items`, `notes`, `plans` trước & sau migration).
