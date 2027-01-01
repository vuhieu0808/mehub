# Thiết kế: Quản lý thư mục, metadata và tìm kiếm nhanh cho Tệp tin (`Files`)

**Ngày:** 2027-01-02  
**Phạm vi:** Database schema (`PostgreSQL`), Backend API (`src/backend/src/modules/files/`), Frontend UI (`src/frontend/src/features/files/`).

## 1. Mục tiêu & Quyết định kiến trúc

1. **PostgreSQL làm nguồn dữ liệu duy nhất cho hiển thị:** Toàn bộ cấu trúc thư mục, tên, mô tả, tags và kết quả tìm kiếm đều do PostgreSQL lưu trữ và trả về. Không gọi Google Drive khi duyệt thư mục hoặc tìm kiếm.
2. **Google Drive lưu phẳng (flat storage):** Mọi file vẫn nằm trong thư mục `MeHub/<userId>/` trên Google Drive. Chỉ gọi Google Drive khi:
   - Upload file (`init-upload` → resumable PUT trực tiếp → `complete`)
   - Download từng file (`GET /api/files/:id/download`)
   - Xóa file hoặc xóa folder đệ quy (`DELETE`)
3. **Hai bảng chuẩn hóa (`folders` + `files`):** Tách riêng folder (chỉ quản lý cây & metadata) và file (quản lý thêm `drive_file_id`, `mime_type`, `size_bytes`, `status`), giữ tương thích ngược với API và dữ liệu `files` hiện có.
4. **Metadata hỗ trợ tìm kiếm nhanh:** Cả `folders` và `files` đều có `name`, `description` và `tags TEXT[]`, đánh index `pg_trgm` (GIN) và GIN trên `tags` để tìm kiếm toàn cục nhanh trên toàn bộ cây thư mục.
5. **Phạm vi đợt này:**
   - Tạo folder, sửa folder/file (`name`, `description`, `tags`), di chuyển (`move`) sang folder khác (có kiểm tra chống vòng lặp).
   - Upload file đơn/nhiều file và upload cả folder (`webkitdirectory`), bỏ qua file lỗi hoặc 0 byte rồi hiện tổng kết.
   - Xóa folder đệ quy có modal cảnh báo số lượng folder/file con và tổng dung lượng.
   - Tải xuống từng file (chưa làm tải xuống cả folder dạng `.zip`).

## 2. Database Schema (`src/backend/src/db/schema.sql`)

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tránh trùng tên folder (không phân biệt hoa/thường) trong cùng một thư mục cha (kể cả gốc NULL)
CREATE UNIQUE INDEX IF NOT EXISTS idx_folders_unique_name_per_parent
  ON folders(user_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(name));

CREATE INDEX IF NOT EXISTS idx_folders_user_parent ON folders(user_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_folders_name_trgm ON folders USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_folders_desc_trgm ON folders USING GIN (description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_folders_tags ON folders USING GIN (tags);

ALTER TABLE files
  ADD COLUMN IF NOT EXISTS folder_id UUID REFERENCES folders(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_files_user_folder ON files(user_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_files_name_trgm ON files USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_files_desc_trgm ON files USING GIN (description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_files_tags ON files USING GIN (tags);
```

Ghi chú:
- `folder_id = NULL` hoặc `parent_id = NULL` biểu diễn thư mục gốc (Root).
- Khi xóa folder trong DB, khóa ngoại `ON DELETE CASCADE` tự động xóa toàn bộ folder con và dòng `files` con; backend chịu trách nhiệm xóa các `drive_file_id` liên quan trên Google Drive trước khi xóa DB.

## 3. Backend API (`src/backend/src/modules/files/`)

Giữ nguyên `src/backend/src/modules/drive/` (Drive client). Tách rõ:
- `routes.ts` — các route của `files` (list/search, init-upload, complete, update, download, delete, tags).
- `folder-routes.ts` — các route của `folders` (create, tree, stats, update/move, delete).

### 3.1. Duyệt & Tìm kiếm (100% PostgreSQL)

- **`GET /api/files`**
  - Query params:
    - `folderId` (optional UUID) — thư mục đang mở; bỏ trống = gốc.
    - `q` (optional string) — từ khóa tìm kiếm theo `name`, `description` hoặc phần tử trong `tags`.
    - `type` (optional enum: `all | folder | image | video | audio | document | archive | other`).
    - `tag` (optional string) — lọc chính xác theo 1 tag.
  - **Chế độ duyệt thư mục** (không có `q`, không có `tag`, và `type` bỏ trống hoặc `all`):
    - Trả về `{ breadcrumbs, folders, files }` thuộc đúng `folderId` đó (`status = 'ready'` cho file).
    - `breadcrumbs`: mảng `{ id, name }[]` từ gốc đến `folderId` (dựng bằng `WITH RECURSIVE`).
    - Sắp xếp: folder theo `name ASC`, file theo `created_at DESC`.
  - **Chế độ tìm kiếm toàn cục** (có `q`, `tag`, hoặc `type` khác `all`):
    - Quét toàn bộ folder và file `ready` của user khớp điều kiện:
      - `q`: `name ILIKE $q OR COALESCE(description, '') ILIKE $q OR EXISTS (SELECT 1 FROM unnest(tags) t WHERE t ILIKE $q)`.
      - `tag`: `$tag = ANY(tags)`.
      - `type`: nếu `folder` thì chỉ trả folders; nếu nhóm MIME (`image`, `video`, `audio`, `document`, `archive`, `other`) thì chỉ trả files khớp MIME.
    - Trả về `{ breadcrumbs: [], folders, files, isSearch: true }`.
    - Mỗi item trả kèm `folderPath` (chuỗi đường dẫn ví dụ `"Học tập / Toán"`, rỗng hoặc `"Gốc"` nếu ở root) để người dùng biết vị trí của kết quả.
- **`GET /api/files/tags`**: Trả về `{ tags: string[] }` là tập hợp tag duy nhất từ `folders` và `files` (`status = 'ready'`) của user, sắp xếp alphabet.
- **`GET /api/folders/tree`**: Trả về `{ folders: { id, parentId, name }[] }` phẳng để frontend dựng cây chọn đích khi di chuyển.

### 3.2. Quản lý Folder

- **`POST /api/folders`**
  - Body: `{ name, parentId?: uuid | null, description?: string | null, tags?: string[], onConflict?: "error" | "reuse" }`.
  - Kiểm tra `parentId` (nếu có) thuộc về `userId`, sai trả `404 FOLDER_NOT_FOUND`.
  - `tags`: trim, bỏ rỗng, loại trùng, giới hạn tối đa 20 tag mỗi item, mỗi tag tối đa 50 ký tự.
  - Nếu trùng tên (không phân biệt hoa/thường) trong cùng `parentId`:
    - `onConflict = "error"` (mặc định): trả `409 FOLDER_NAME_EXISTS`.
    - `onConflict = "reuse"`: trả `200` với folder đã tồn tại (dùng cho luồng upload folder).
- **`PATCH /api/folders/:id`**
  - Body: `{ name?, description?, tags?, parentId?: uuid | null }`.
  - Kiểm tra quyền sở hữu (`404` nếu không tồn tại).
  - Nếu có `parentId`: kiểm tra không thể di chuyển folder vào chính nó (`400 INVALID_MOVE_TARGET`) hoặc vào bất kỳ folder con cháu nào của nó (dùng `WITH RECURSIVE`, trả `400 INVALID_MOVE_TARGET`).
  - Trùng tên tại đích trả `409 FOLDER_NAME_EXISTS`.
- **`GET /api/folders/:id/stats`**
  - Dùng `WITH RECURSIVE` trả `{ folderCount, fileCount, totalBytes }` (chỉ tính folder con bên trong và file `status = 'ready'`, không tính chính folder đang hỏi vào `folderCount`).
- **`DELETE /api/folders/:id`**
  - Dùng `WITH RECURSIVE` thu thập toàn bộ `drive_file_id` (khác `NULL`) của mọi file trong folder này và các folder con.
  - Xóa trên Google Drive với concurrency giới hạn (3 request đồng thời). `drive.deleteFile` đã bỏ qua HTTP 404 nếu file không còn trên Drive.
  - Nếu gặp lỗi Google Drive (`DriveAuthError` → `502`, lỗi khác → ném lỗi), dừng lại và **không** xóa bản ghi trong DB để tránh rò rỉ file mồ côi trên Drive.
  - Khi tất cả file Drive đã xóa thành công, chạy `DELETE FROM folders WHERE id = $1 AND user_id = $2` (DB cascade xóa toàn bộ cây con) và trả `204`.

### 3.3. Quản lý File

- **`POST /api/files/init-upload`**
  - Mở rộng body: `{ name, mimeType, sizeBytes, folderId?: uuid | null, description?: string | null, tags?: string[] }`.
  - Nếu có `folderId`, kiểm tra folder thuộc `userId` (`404 FOLDER_NOT_FOUND`).
  - Giữ nguyên logic tạo `pending` row và tạo resumable upload URL vào `users.drive_folder_id`.
- **`POST /api/files/:id/complete`**: Giữ nguyên hoàn toàn.
- **`PATCH /api/files/:id`**
  - Body: `{ name?, description?, tags?, folderId?: uuid | null }`.
  - Kiểm tra file thuộc `userId` (`404`) và `folderId` đích (nếu có) thuộc `userId` (`404 FOLDER_NOT_FOUND`).
- **`GET /api/files/:id/download`**: Giữ nguyên — chỉ lúc này mới gọi Google Drive để stream file về.
- **`DELETE /api/files/:id`**: Giữ nguyên.

## 4. Chuẩn hóa dữ liệu trả về (`src/frontend/src/lib/types.ts`)

```ts
export interface FolderItem {
  id: string;
  parentId: string | null;
  name: string;
  description: string | null;
  tags: string[];
  folderPath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileItem {
  id: string;
  folderId: string | null;
  name: string;
  description: string | null;
  tags: string[];
  folderPath?: string;
  mimeType: string;
  sizeBytes: number;
  status: "pending" | "ready";
  createdAt: string;
  updatedAt: string;
}

export interface BreadcrumbItem {
  id: string;
  name: string;
}

export interface FolderTreeNode {
  id: string;
  parentId: string | null;
  name: string;
}

export interface FolderStats {
  folderCount: number;
  fileCount: number;
  totalBytes: number;
}
```

## 5. Luồng Upload Folder ở Frontend

1. Nút **Tải thư mục** kích hoạt `<input type="file" webkitdirectory multiple />` (nếu thiết bị/WebView không hỗ trợ chọn thư mục, nút **Tải tệp** vẫn hỗ trợ `multiple` để chọn nhiều file).
2. Khi người dùng chọn xong, frontend lọc danh sách file:
   - Tách file 0 byte vào danh sách bỏ qua/lỗi.
   - Đọc `webkitRelativePath` (vd: `"DuAn/docs/spec.pdf"` → đường dẫn folder `["DuAn", "DuAn/docs"]`).
3. Sắp xếp các đường dẫn folder theo độ sâu tăng dần và gọi `POST /api/folders` với `onConflict: "reuse"`, lưu cache `relativeDirPath -> folderId` trên client.
4. Nếu một folder lỗi tạo, đánh dấu các file trực tiếp/con của folder đó vào danh sách lỗi và tiếp tục các nhánh còn lại.
5. Upload các file hợp lệ với concurrency tối đa 2 file song song: `init-upload` (kèm `folderId` từ cache) → resumable PUT lên Drive → `complete`.
6. Cập nhật tiến trình theo thời gian thực (`UploadProgressPanel`): số file hoàn tất / tổng số, tên & % file hiện tại.
7. Khi kết thúc: refresh lại danh sách folder/file hiện tại; nếu có lỗi/file bị bỏ qua, hiển thị panel tổng kết (ví dụ: *"Đã tải lên 18/20 tệp • 2 lỗi"* kèm chi tiết có nút đóng).

## 6. Giao diện Frontend (`src/frontend/src/features/files/`)

Tuân thủ [`docs/ui/design-guide.md`](../../ui/design-guide.md) (lớp kính mờ `glass-*`, modal qua `createPortal(..., document.body)`, hover dùng `translate` + `shadow`, không dùng `hover:bg-white/*` trong `.glass-popover`).

Tách `FilesView.tsx` thành các file gọn, mỗi file một trách nhiệm:
- **`FilesView.tsx`**: Toolbar (ô tìm kiếm debounce 250ms, bộ lọc loại file, nút lọc tag nhanh, nút **Tạo thư mục**, **Tải tệp**, **Tải thư mục**), breadcrumbs điều hướng (click để nhảy cấp), danh sách folder (hiện trước) và file (hiện sau). Trên từng card hiển thị `name`, `description` (nếu có, 1–2 dòng cắt gọn), chips `tags`, và `folderPath` (chỉ khi đang ở chế độ tìm kiếm toàn cục).
- **`FolderModal.tsx`**: Tạo mới hoặc sửa folder (`name`, `description`, `tags`).
- **`FileEditModal.tsx`**: Sửa thông tin file (`name`, `description`, `tags`).
- **`MoveModal.tsx`**: Chọn thư mục đích từ `GET /api/folders/tree` (gồm cả mục **Thư mục gốc**); tự động ẩn chính folder đang di chuyển và toàn bộ con cháu của nó.
- **`DeleteConfirmModal.tsx`**: Xác nhận xóa file hoặc folder. Với folder, gọi `GET /api/folders/:id/stats` để hiện cảnh báo rõ ràng (số thư mục con, số tệp tin và tổng dung lượng sẽ bị xóa vĩnh viễn trên cả DB và Google Drive).
- **`UploadProgressPanel.tsx`**: Hiển thị tiến trình upload đơn lẻ/hàng loạt/folder và tổng kết lỗi (nếu có).
- **`file-helpers.ts`**: Hàm dùng chung cho format dung lượng, ngày tháng, icon theo MIME, map mã lỗi API, hàm upload resumable, và trigger tải file xuống.

## 7. Kiểm thử & Đảm bảo chất lượng

- **Backend unit tests (`src/backend/src/modules/files/files.test.ts`):**
  - Test tương thích ngược: `init-upload` không truyền `folderId`/`description`/`tags` vẫn hoạt động bình thường.
  - Test CRUD folder: tạo, trùng tên cùng parent (`409`), `onConflict: "reuse"` (`200`), sửa `name`/`description`/`tags`, trả `breadcrumbs`.
  - Test di chuyển folder: move hợp lệ, chặn move vào chính nó (`400`), chặn move vào folder con (`400`).
  - Test tìm kiếm toàn cục: khớp theo `name`, `description`, `tag`, lọc theo `type`, trả kèm `folderPath`.
  - Test `DELETE /api/folders/:id`: xóa đệ quy Drive trước DB sau; khi Drive báo lỗi (`DriveAuthError`) thì DB vẫn giữ nguyên toàn bộ folder/file.
- **Frontend verification:**
  - `tsc --noEmit` và `npm run build` sạch lỗi.
  - Kiểm tra rebuild container Docker theo quy ước `AGENTS.md` (`cd src && docker compose up -d --build backend frontend`).
