# Thiết kế Lịch Lặp Lại & Bộ Chọn Thời Gian Kiểu Google Calendar (`Plans`)

- **Ngày:** 2027-01-02
- **Trạng thái:** Chờ duyệt
- **Phạm vi:** `src/backend/` (schema, migration, plans API, tests) & `src/frontend/src/features/plans/` (types, recurrence engine, `PlanModal`, `CustomRecurrenceModal`, `RecurringScopeModal`, các view Lịch/Timeline/Reminder)

---

## 1. Mục tiêu

Bổ sung tính năng **lặp lại sự kiện và công việc** tương tự Google Calendar cùng **cụm chỉnh ngày/giờ gọn gàng** trong `PlanModal`:

1. Hỗ trợ cả **Sự kiện (`event`)** và **Công việc (`task` có ngày)**.
2. Đủ 7 preset trong dropdown lặp lại:
   - Không lặp lại
   - Hằng ngày
   - Hằng tuần vào `<Thứ>`
   - Hằng tháng vào `<Thứ X thứ N>`
   - Hằng năm vào `<ngày dd/mm>`
   - Mỗi ngày làm việc (Thứ Hai – Thứ Sáu)
   - Tùy chỉnh… (mở modal `CustomRecurrenceModal`)
3. Modal **Lặp lại tùy chỉnh**:
   - `Lặp lại mỗi [N] [ngày | tuần | tháng | năm]`
   - Khi `tuần`: chọn nhiều thứ trong tuần (`CN T2 T3 T4 T5 T6 T7`)
   - Khi `tháng`: chọn `Ngày D hằng tháng` hoặc `<Thứ X thứ N>`
   - `Kết thúc`: `Không bao giờ` / `Vào ngày [date]` / `Sau [N] lần`
4. Hỗ trợ đầy đủ **3 phạm vi** khi sửa, xóa, hoặc kéo-thả buổi lặp:
   - **Chỉ buổi này** (`"this"`)
   - **Buổi này và các buổi sau** (`"following"`)
   - **Tất cả các buổi** (`"all"`)
   - Riêng đánh dấu **hoàn thành** trên 1 `task` lặp mặc định áp dụng cho **`"this"`** (không mở popup hỏi).
5. Cụm chỉnh thời gian kiểu Google Calendar trong `PlanModal`:
   - `event`: `[dd/mm/yyyy] [HH:mm] đến [HH:mm] [dd/mm/yyyy]` + checkbox `Cả ngày` + dropdown `Không lặp lại ▾` + badge múi giờ local (`GMT+7`).
   - `task`: `[dd/mm/yyyy] [HH:mm]` + nút `Bỏ ngày` + checkbox `Cả ngày` + dropdown `Không lặp lại ▾` (vô hiệu hóa khi chưa có ngày).

---

## 2. Kiến trúc dữ liệu (Phương án 1: Master Series + `JSONB` Rule + Override con)

Không sinh trước hàng trăm dòng vật lý trong PostgreSQL, không cài thêm thư viện ngoài (`rrule`).

### 2.1 Thay đổi bảng `plans` (`src/backend/src/db/schema.sql` & `migrate.ts`)

Thêm 4 cột (migration idempotent với `ADD COLUMN IF NOT EXISTS`):

```sql
ALTER TABLE plans
  ADD COLUMN IF NOT EXISTS recurrence JSONB,
  ADD COLUMN IF NOT EXISTS excluded_dates TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES plans(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS original_date_key TEXT;

CREATE INDEX IF NOT EXISTS idx_plans_series_id
  ON plans(user_id, series_id)
  WHERE series_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_plans_series_original_date
  ON plans(series_id, original_date_key)
  WHERE series_id IS NOT NULL AND original_date_key IS NOT NULL;
```

### 2.2 Cấu trúc `RecurrenceRule`

```ts
export type RecurrenceFreq = "daily" | "weekly" | "monthly" | "yearly";
export type RecurrenceMonthlyMode = "dayOfMonth" | "nthWeekday";
export type RecurrenceEndType = "never" | "on" | "after";

export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number; // 1..365
  byWeekdays?: number[]; // 0 = CN, 1 = T2 ... 6 = T7 (dùng khi freq === "weekly")
  monthlyMode?: RecurrenceMonthlyMode; // mặc định "dayOfMonth"
  endType: RecurrenceEndType;
  endDate?: string; // "YYYY-MM-DD" khi endType === "on"
  endCount?: number; // 1..999 khi endType === "after"
}
```

### 2.3 Quy ước các loại dòng trong `plans`

| Loại dòng | `recurrence` | `series_id` | `original_date_key` | Ý nghĩa |
| :--- | :--- | :--- | :--- | :--- |
| Kế hoạch đơn lẻ | `NULL` | `NULL` | `NULL` | Hành vi cũ, không đổi |
| Chuỗi gốc (Master) | `{ ... }` | `NULL` | `NULL` | Đại diện toàn bộ chuỗi lặp |
| Bản ghi ghi đè (Override) | `NULL` | `master.id` | `"YYYY-MM-DD"` | Ghi đè riêng 1 buổi trong chuỗi gốc |

Mỗi bản ghi override tạo **dòng `items` riêng** (copy `title`/`body` từ bản ghi gốc tại thời điểm tạo) để sửa tiêu đề/ghi chú của *"Chỉ buổi này"* không làm biến đổi các buổi khác.

---

## 3. Thiết kế Backend API (`src/backend/src/modules/plans/routes.ts`)

Mọi endpoint giữ nguyên tương thích ngược cho các kế hoạch đơn lẻ.

### 3.1 Zod schema bổ sung
- `recurrenceSchema`: validate `freq`, `interval` (int `1..365`), `byWeekdays` (mảng int `0..6`, tối đa 7, không trùng), `monthlyMode`, `endType`, `endDate` (regex `/^\d{4}-\d{2}-\d{2}$/` khi `endType === "on"`), `endCount` (int `1..999` khi `endType === "after"`).
- `recurrenceScopeSchema = z.enum(["this", "following", "all"])`.
- `dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)`.

### 3.2 `GET /api/plans` & `POST /api/plans`
- `mapPlan` trả thêm 4 trường: `recurrence`, `excludedDates`, `seriesId`, `originalDateKey`.
- `POST /api/plans` chấp nhận `recurrence` tùy chọn (bỏ qua/từ chối nếu `kind === "task"` và `dueAt === null`).

### 3.3 `PATCH /api/plans/:id`
Nhận thêm tùy chọn trong body: `scope?: "this" | "following" | "all"` và `occurrenceDateKey?: string`.

- **Không có `scope` hoặc bản ghi không phải chuỗi lặp:** cập nhật như cũ.
- **`scope === "this"`** (bắt buộc `occurrenceDateKey`):
  - Tìm master row (`target.series_id ?? target.id`).
  - Nếu đã tồn tại override cho `(master.id, occurrenceDateKey)`: cập nhật trực tiếp bản ghi override (và `items` của nó).
  - Nếu chưa có: trong 1 transaction, tạo `items` mới + tạo dòng override trong `plans` (`series_id = master.id`, `original_date_key = occurrenceDateKey`, `recurrence = NULL`, `excluded_dates = '{}'`), kế thừa các trường chưa thay đổi từ master.
- **`scope === "following"`** (bắt buộc `occurrenceDateKey`):
  - Tìm master row.
  - Tính `masterStartKey` theo UTC/local nhất quán (dùng `occurrenceDateKey` để cắt: ngày liền trước `prevDayKey = addDays(occurrenceDateKey, -1)`).
  - Nếu `occurrenceDateKey <= masterStartKey`: cập nhật trực tiếp master row như `"all"` và xóa các override `>= occurrenceDateKey`.
  - Ngược lại, trong 1 transaction:
    1. Cắt `master.recurrence = { ...master.recurrence, endType: "on", endDate: prevDayKey }` (bảo toàn số lần nếu cần).
    2. Xóa các override con có `original_date_key >= occurrenceDateKey`.
    3. Xóa các ngày `>= occurrenceDateKey` khỏi `master.excluded_dates`.
    4. Tạo dòng `items` mới + dòng master mới bắt đầu từ `occurrenceDateKey` với dữ liệu & `recurrence` mới (có thể là `NULL` nếu người dùng đổi về không lặp).
- **`scope === "all"`:**
  - Cập nhật thẳng master row (và `items` của nó). Nếu chỉ sửa nội dung/giờ/ưu tiên/rule mà không đổi ngày gốc thì giữ nguyên ngày bắt đầu của master.

### 3.4 `DELETE /api/plans/:id`
Nhận query params: `?scope=this|following|all&occurrenceDateKey=YYYY-MM-DD`.

- **`scope === "this"`** (bắt buộc `occurrenceDateKey`):
  - Trong 1 transaction: thêm `occurrenceDateKey` vào `master.excluded_dates` (không trùng) và xóa bản ghi override con tại ngày đó nếu có.
- **`scope === "following"`** (bắt buộc `occurrenceDateKey`):
  - Nếu `occurrenceDateKey <= masterStartKey`: xóa thẳng master row (`ON DELETE CASCADE` dọn sạch override con).
  - Ngược lại: cắt `master.recurrence = { ...master.recurrence, endType: "on", endDate: prevDayKey }` và xóa mọi override có `original_date_key >= occurrenceDateKey`.
- **`scope === "all"`** (hoặc kế hoạch đơn lẻ): xóa thẳng master row (`ON DELETE CASCADE` tự xóa toàn bộ override con).

---

## 4. Engine mở rộng lịch lặp (`src/frontend/src/features/plans/recurrence.ts`)

Module thuần TypeScript, không phụ thuộc React hay thư viện ngoài.

### 4.1 Mở rộng theo khoảng ngày (`expandPlansForRange`)
Input: `(plans: PlanItem[], rangeStartKey: string, rangeEndKey: string)`
Output: `PlanItem[]` (đã mở rộng, sẵn sàng đưa vào mọi view).

Quy tắc:
1. Tách 3 nhóm:
   - `overrides`: map theo `${plan.seriesId}:${plan.originalDateKey}`.
   - `masters`: các dòng có `recurrence != null && seriesId == null`.
   - `standalone`: các dòng không lặp và không có `seriesId`.
2. Đưa toàn bộ `standalone` vào kết quả.
3. Với mỗi `master`:
   - Tạo tập `excluded = new Set(master.excludedDates)`.
   - Duyệt các ngày phát sinh từ ngày bắt đầu của `master` theo `rule`:
     - `daily`: nhảy mỗi `interval` ngày.
     - `weekly`: theo các thứ trong `byWeekdays` (mặc định là thứ của ngày bắt đầu), mỗi `interval` tuần.
     - `monthly`:
       - `dayOfMonth`: cùng ngày `D` (clamp về ngày cuối tháng nếu tháng không có ngày 29/30/31).
       - `nthWeekday`: cùng `<Thứ X thứ N>` (ví dụ Thứ Bảy đầu tiên, hỗ trợ `nth = 5` hiểu là thứ cuối cùng của tháng).
     - `yearly`: cùng ngày/tháng mỗi `interval` năm (clamp 29/02 về 28/02 ở năm không nhuận).
   - Dừng khi:
     - `endType === "on"` và `dateKey > rule.endDate`
     - `endType === "after"` và `emittedTotal >= rule.endCount`
     - `dateKey > rangeEndKey` (chốt an toàn vòng lặp vô hạn)
   - Nếu `dateKey` nằm trong `excluded`: bỏ qua (nếu là ngày bị xóa lẻ).
   - Nếu tồn tại `override` cho `${master.id}:${dateKey}`: bỏ qua bản sinh ảo vì override thật sẽ thay thế.
   - Ngược lại, nếu khoảng thời gian của buổi lặp giao với `[rangeStartKey, rangeEndKey]`:
     - Sinh `PlanItem` ảo với:
       - `id`: `${master.id}__${dateKey}` (duy nhất cho React key / drag-drop)
       - `masterId`: `master.id` (dùng khi gọi API)
       - `occurrenceDateKey`: `dateKey`
       - `isRecurringInstance`: `true`
       - `startAt`, `endAt` (giữ nguyên thời lượng `endAt - startAt` kể cả sự kiện nhiều ngày) hoặc `dueAt` được dịch đúng sang `dateKey` theo giờ local.
4. Đưa các `override` nằm trong khoảng `[rangeStartKey, rangeEndKey]` (mà ngày gốc không bị exclude do xóa lẻ) vào kết quả với `masterId = override.seriesId`, `occurrenceDateKey = override.originalDateKey`, `isRecurringInstance = true`.

### 4.2 Khoảng ngày mở rộng theo từng view
- `PlansMonthGrid`: `[cells[0].key, cells[41].key]` (42 ô lưới).
- `PlansTimeGrid`: `[days[0].key, days[days.length - 1].key]` (1 hoặc 7 ngày).
- `PlansTimeline` & `PlansSidebar` (Reminder): `[today - 7 ngày, today + 30 ngày]`.

---

## 5. Thiết kế giao diện (Liquid Glass, bám sát `docs/ui/design-guide.md`)

Tất cả modal dùng `createPortal(..., document.body)`, `useAnimatedPresence`, `.glass-popover rounded-[28px]`, hover bên trong popover dùng `hover:bg-slate-900/10` (không dùng `hover:bg-white/*`), không lồng `backdrop-filter`.

### 5.1 `PlanModal.tsx`
- **Sự kiện (`event`):**
  ```text
  [ 02/01/2027 ]  [ 09:00 ]  đến  [ 10:00 ]  [ 02/01/2027 ]
  [ ] Cả ngày     [ Không lặp lại ▾ ]     GMT+7
  ```
  - Tích `Cả ngày` → ẩn 2 ô giờ, chỉ hiện `[02/01/2027] đến [02/01/2027]`.
  - Bỏ tích `Cả ngày` → tự điền giờ mặc định (`09:00 – 10:00`), đổi giờ bắt đầu tự giữ nguyên thời lượng.
- **Công việc (`task`):**
  ```text
  [ 02/01/2027 ]  [ 09:00 ]     Bỏ ngày
  [ ] Cả ngày     [ Không lặp lại ▾ ]
  ```
  - Khi bấm `Bỏ ngày` → `dueAt: null`, khóa dropdown lặp lại và reset về `Không lặp lại`.
- Các ô ngày/giờ mở popover `GlassDatePicker` / `GlassTimePicker` gọn ngay dưới ô bấm (không đẩy giãn layout modal).
- Dropdown lặp lại hiển thị 7 preset theo đúng ngày bắt đầu đang chọn; bấm `Tùy chỉnh…` mở `CustomRecurrenceModal`.

### 5.2 `CustomRecurrenceModal.tsx` *(mới)*
- Tiêu đề: `Lặp lại tùy chỉnh`
- `Lặp lại mỗi` `[number input]` `[ngày | tuần | tháng | năm ▾]`
- Khi `freq === "weekly"`: 7 nút tròn `CN T2 T3 T4 T5 T6 T7` (multi-select, luôn giữ ít nhất 1 thứ được chọn).
- Khi `freq === "monthly"`: radio `Ngày D hằng tháng` / `<Thứ X thứ N>`.
- `Kết thúc`:
  - `Không bao giờ`
  - `Vào ngày` `[date picker]` (mặc định +3 tháng)
  - `Sau` `[number input]` `lần` (mặc định `13`)
- Footer: `Hủy` (`glass-control`) và `Xong` (`glass-btn-primary`).

### 5.3 `RecurringScopeModal.tsx` *(mới)*
- Mở ra khi người dùng **sửa**, **xóa**, hoặc **kéo-thả** một buổi có `isRecurringInstance === true`.
- Tiêu đề động: `Chỉnh sửa sự kiện lặp lại` / `Xóa sự kiện lặp lại` / `Di chuyển sự kiện lặp lại`.
- 3 lựa chọn radio:
  - `Chỉ buổi này`
  - `Buổi này và các buổi sau`
  - `Tất cả các buổi`
- Footer: `Hủy` và `Xác nhận` (hoặc nút `Xóa` tông `rose` khi xóa).

### 5.4 Chỉ báo lặp lại trên lịch & thẻ
- Hiển thị icon nhỏ `Repeat` (`h-3 w-3 opacity-70`) trên `PlanCard`, block trong `PlansTimeGrid`, và chip trong `PlansMonthGrid` đối với các mục thuộc chuỗi lặp.

---

## 6. Xử lý lỗi & biên

- Chống lỗi ngày không tồn tại (vd. 31/02, 30/04) bằng clamp về ngày cuối tháng.
- Đảm bảo `byWeekdays` luôn có ít nhất 1 thứ (fallback về thứ của ngày bắt đầu).
- Nếu `endDate < startDate`, báo lỗi ngay trong `CustomRecurrenceModal` và khóa nút `Xong`.
- Sau khi `PATCH`/`DELETE` với `scope = "this" | "following" | "all"`, reload lại `GET /api/plans` (hoặc merge chuẩn từ response backend trả về danh sách `{ plans }` mới của chuỗi) để đảm bảo UI luôn khớp DB 100%, không bị lệch ảo giữa master và override.

---

## 7. Kế hoạch kiểm thử

1. **Backend tests (`src/backend/src/modules/plans/plans.test.ts`):**
   - Tạo `event` và `task` có `recurrence` (daily, weekly with `byWeekdays`, monthly, yearly, `endType = on/after`).
   - `PATCH scope=this` tạo override độc lập và không sửa master.
   - `PATCH scope=following` cắt `endDate` master, xóa override cũ `>= dateKey`, tạo master mới.
   - `PATCH scope=all` cập nhật master và giữ nguyên rule.
   - `DELETE scope=this` thêm vào `excluded_dates` và xóa override ngày đó.
   - `DELETE scope=following` cắt chuỗi (hoặc xóa hẳn nếu `<= startDate`).
   - `DELETE scope=all` xóa master và cascade toàn bộ override.
2. **Frontend build & kiểm thử thủ công:**
   - `tsc && vite build` không lỗi.
   - Kiểm tra tạo, mở rộng trên Tháng / Tuần / Ngày / Dòng thời gian / Reminder.
   - Kiểm tra modal `CustomRecurrenceModal` và `RecurringScopeModal` (sửa/xóa/kéo-thả/hoàn thành task).
   - Rebuild cả container `backend` và `frontend` qua Docker Compose.
