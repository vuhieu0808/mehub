# Recurring Plans & Google Calendar Time Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement full Google Calendar-style recurrence (Master Series + `JSONB` rule + Override rows supporting `this` / `following` / `all` scopes) and the Google Calendar-style date/time picker row in `PlanModal` for both `event` and `task`.

**Architecture:** Store recurring plans as a single master row with a `recurrence JSONB` rule and `excluded_dates TEXT[]` array, plus optional override rows pointing to `series_id` with `original_date_key`. Expand occurrences purely on the frontend using local `YYYY-MM-DD` keys inside `recurrence.ts` across Month, Week, Day, Timeline, and Reminder views.

**Tech Stack:** PostgreSQL, Node.js + Fastify + TypeScript + Zod + Vitest, React 18 + TypeScript + Vite + Tailwind CSS + Lucide icons.

**Spec:** [`docs/superpowers/specs/2027-01-02-recurring-plans-design.md`](../specs/2027-01-02-recurring-plans-design.md)

## Global Constraints

- Zero new npm dependencies (no `rrule` library).
- Keep all UI/logic in the single shared frontend codebase (`src/frontend/src/`).
- Follow `docs/ui/design-guide.md`:
  - All modals use `createPortal(..., document.body)`, `useAnimatedPresence`, `.glass-popover rounded-[28px]`.
  - Hover inside `.glass-popover` uses dark tint (`hover:bg-slate-900/10`), never `hover:bg-white/*`.
  - Never nest `backdrop-filter` / `backdrop-blur-*` inside `.glass-surface` or `.glass-popover`.
- Local date keys always use `"YYYY-MM-DD"` format to prevent GMT+7 / UTC midnight drift.
- After code changes, commit on the current branch and rebuild affected containers (`backend` and/or `frontend`) per `AGENTS.md`.

---

## File Structure

- **Modify:** `src/backend/src/db/schema.sql` — add `recurrence`, `excluded_dates`, `series_id`, `original_date_key` columns and indexes on `plans`.
- **Modify:** `src/backend/src/modules/plans/routes.ts` — Zod validation for `RecurrenceRule`, scope handling (`this` / `following` / `all`) for `PATCH` and `DELETE`, return new fields from `mapPlan`.
- **Modify:** `src/backend/src/modules/plans/plans.test.ts` — unit/integration tests for recurring CRUD and all 3 scopes.
- **Modify:** `src/frontend/src/lib/types.ts` — add `RecurrenceRule`, `RecurrenceScope`, and recurrence metadata fields on `PlanItem`.
- **Create:** `src/frontend/src/features/plans/recurrence.ts` — pure TypeScript recurrence presets, human-readable labels, and `expandPlansForRange()`.
- **Create:** `src/frontend/src/features/plans/CustomRecurrenceModal.tsx` — Google Calendar-style custom recurrence modal.
- **Create:** `src/frontend/src/features/plans/RecurringScopeModal.tsx` — 3-scope confirmation modal (`Chỉ buổi này` / `Buổi này và các buổi sau` / `Tất cả các buổi`).
- **Modify:** `src/frontend/src/features/plans/PlanModal.tsx` — redesign date/time row + `Cả ngày` checkbox + recurrence preset dropdown for `event` and `task`.
- **Modify:** `src/frontend/src/features/plans/PlansView.tsx` — wire `scope` + `occurrenceDateKey` on edit, delete, drag-drop, and toggle-done (defaulting task `done` to `"this"`), plus reload/sync from API.
- **Modify:** `src/frontend/src/features/plans/PlansMonthGrid.tsx`, `PlansTimeGrid.tsx`, `PlansTimeline.tsx`, `PlansSidebar.tsx`, `PlanCard.tsx` — expand recurring instances for each view's visible range and show small `Repeat` icon indicator.

---

### Task 1: Database Schema & Idempotent Migration

**Files:**
- Modify: `src/backend/src/db/schema.sql`

**Interfaces:**
- Produces columns on `plans`: `recurrence JSONB`, `excluded_dates TEXT[] NOT NULL DEFAULT '{}'`, `series_id UUID REFERENCES plans(id) ON DELETE CASCADE`, `original_date_key TEXT`.

- [ ] **Step 1: Update `src/backend/src/db/schema.sql`**

Add the 4 columns to the `CREATE TABLE IF NOT EXISTS plans` block AND append idempotent `ALTER TABLE` statements + indexes so existing databases migrate cleanly on startup:

```sql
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
  recurrence JSONB,
  excluded_dates TEXT[] NOT NULL DEFAULT '{}',
  series_id UUID REFERENCES plans(id) ON DELETE CASCADE,
  original_date_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_at IS NULL OR start_at IS NULL OR end_at >= start_at),
  CHECK (kind <> 'event' OR start_at IS NOT NULL)
);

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

- [ ] **Step 2: Verify migration runs cleanly inside backend**

Run: `cd src/backend && npm run build`
Expected: PASS (0 TypeScript errors).

- [ ] **Step 3: Commit**

```bash
git add src/backend/src/db/schema.sql
git commit -m "feat(db): add recurrence and override columns to plans table"
```

---

### Task 2: Backend Recurrence Validation, Scoped PATCH/DELETE & Tests

**Files:**
- Modify: `src/backend/src/modules/plans/routes.ts`
- Modify: `src/backend/src/modules/plans/plans.test.ts`

**Interfaces:**
- Consumes: `plans` columns from Task 1.
- Produces:
  - `POST /api/plans` accepting optional `recurrence`
  - `GET /api/plans` returning `recurrence`, `excludedDates`, `seriesId`, `originalDateKey`
  - `PATCH /api/plans/:id` accepting optional `scope?: "this" | "following" | "all"` and `occurrenceDateKey?: string`
  - `DELETE /api/plans/:id?scope=this|following|all&occurrenceDateKey=YYYY-MM-DD`

- [ ] **Step 1: Add Zod schemas & helper functions in `src/backend/src/modules/plans/routes.ts`**

```ts
const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const recurrenceScopeSchema = z.enum(["this", "following", "all"]);

const recurrenceRuleSchema = z
  .object({
    freq: z.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().min(1).max(365).default(1),
    byWeekdays: z
      .array(z.number().int().min(0).max(6))
      .max(7)
      .transform((arr) => Array.from(new Set(arr)).sort((a, b) => a - b))
      .optional(),
    monthlyMode: z.enum(["dayOfMonth", "nthWeekday"]).optional(),
    endType: z.enum(["never", "on", "after"]),
    endDate: dateKeySchema.optional(),
    endCount: z.number().int().min(1).max(999).optional(),
  })
  .superRefine((rule, ctx) => {
    if (rule.endType === "on" && !rule.endDate) {
      ctx.addIssue({ code: "custom", message: "Thiếu ngày kết thúc lặp lại." });
    }
    if (rule.endType === "after" && !rule.endCount) {
      ctx.addIssue({ code: "custom", message: "Thiếu số lần lặp lại." });
    }
  });

type RecurrenceRule = z.infer<typeof recurrenceRuleSchema>;

function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function toUtcDateKey(value: string | Date | null): string | null {
  if (!value) return null;
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
```

Update `createPlanSchema` to include `recurrence: recurrenceRuleSchema.nullable().optional()`.
Update `patchPlanSchema` to include `scope: recurrenceScopeSchema.optional()` and `occurrenceDateKey: dateKeySchema.optional()`.
Update `PlanMetaRow` and `mapPlan()` and all `SELECT`/`RETURNING` lists to include `recurrence`, `excluded_dates`, `series_id`, `original_date_key` mapped to `recurrence`, `excludedDates`, `seriesId`, `originalDateKey`.

- [ ] **Step 2: Implement scoped `PATCH /api/plans/:id` (`this`, `following`, `all`)**

- When `scope === "this"` and `occurrenceDateKey` is provided:
  - Resolve `masterId = current.series_id ?? current.id`.
  - Check if override exists for `(masterId, occurrenceDateKey)`.
  - If exists: update that override row and its `items` row.
  - Else: insert a new `items` row copied from `current` (applying new `title`/`description`), insert override row with `series_id = masterId`, `original_date_key = occurrenceDateKey`, `recurrence = NULL`, `excluded_dates = '{}'`.
- When `scope === "following"` and `occurrenceDateKey` is provided:
  - Resolve `master` row (`current.series_id ?? current.id`).
  - Compute `prevDayKey = addDaysToDateKey(occurrenceDateKey, -1)`.
  - Compute `masterStartKey = toUtcDateKey(master.kind === "task" ? master.due_at : master.start_at)`.
  - If `masterStartKey && occurrenceDateKey <= masterStartKey`: delete overrides `>= occurrenceDateKey` and update master in place.
  - Else: trim `master.recurrence = { ...master.recurrence, endType: "on", endDate: prevDayKey }`, delete overrides with `original_date_key >= occurrenceDateKey`, prune `excluded_dates` `>= occurrenceDateKey`, and insert a new `items` + new master row with the updated payload & rule.
- When `scope === "all"` (or omitted):
  - Resolve `masterId = current.series_id ?? current.id` if `scope === "all"`, else `current.id`.
  - Update that row and its `items` row directly.

- [ ] **Step 3: Implement scoped `DELETE /api/plans/:id`**

Parse optional query `?scope=this|following|all&occurrenceDateKey=YYYY-MM-DD`:
- If `scope === "this"` and `occurrenceDateKey`:
  - Resolve `masterId = current.series_id ?? current.id`.
  - Append `occurrenceDateKey` into `excluded_dates` (using `array_append` guarded by `NOT ($1 = ANY(excluded_dates))`).
  - Delete any override row for `(masterId, occurrenceDateKey)` and clean up its orphaned `items` row.
- If `scope === "following"` and `occurrenceDateKey`:
  - Resolve `master` row.
  - If `masterStartKey && occurrenceDateKey <= masterStartKey`: delete master row (`ON DELETE CASCADE` removes overrides) and clean orphaned `items`.
  - Else: trim `master.recurrence = { ...master.recurrence, endType: "on", endDate: prevDayKey }`, delete overrides `>= occurrenceDateKey`, clean orphaned `items`.
- Else (`scope === "all"` or standalone): delete row (`ON DELETE CASCADE` removes all overrides) and clean orphaned `items`.

- [ ] **Step 4: Write tests in `src/backend/src/modules/plans/plans.test.ts`**

Add tests verifying:
1. Create recurring event & task with `recurrence` rule and read back via `GET /api/plans`.
2. `PATCH` with `scope: "this"` creates an independent override row with `seriesId === master.id`.
3. `PATCH` with `scope: "following"` trims master `endDate` and creates a new master row.
4. `DELETE` with `scope: "this"` adds date to `excludedDates` and removes any override for that date.
5. `DELETE` with `scope: "following"` trims master `endDate` and deletes future overrides.
6. `DELETE` with `scope: "all"` removes master and cascades overrides.

- [ ] **Step 5: Run backend tests**

Run: `cd src/backend && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/backend/src/modules/plans/routes.ts src/backend/src/modules/plans/plans.test.ts
git commit -m "feat(plans-api): support recurring rules and this/following/all scopes"
```

---

### Task 3: Frontend Types & Pure Recurrence Engine

**Files:**
- Modify: `src/frontend/src/lib/types.ts`
- Create: `src/frontend/src/features/plans/recurrence.ts`

**Interfaces:**
- Produces in `src/frontend/src/lib/types.ts`:
  - `RecurrenceFreq`, `RecurrenceMonthlyMode`, `RecurrenceEndType`, `RecurrenceRule`, `RecurrenceScope`
  - Optional fields on `PlanItem`: `recurrence?: RecurrenceRule | null`, `excludedDates?: string[]`, `seriesId?: string | null`, `originalDateKey?: string | null`, `isRecurringInstance?: boolean`, `masterId?: string`, `occurrenceDateKey?: string`
- Produces in `src/frontend/src/features/plans/recurrence.ts`:
  - `getRecurrencePresets(dateKey: string): Array<{ key: string; label: string; rule: RecurrenceRule | null }>`
  - `formatRecurrenceSummary(rule: RecurrenceRule | null | undefined, anchorDateKey: string): string`
  - `expandPlansForRange(plans: PlanItem[], rangeStartKey: string, rangeEndKey: string): PlanItem[]`
  - `getWeekdayOccurrenceInMonth(date: Date): { weekday: number; nth: number; label: string }`

- [ ] **Step 1: Update `src/frontend/src/lib/types.ts`**

Add the `RecurrenceRule` / `RecurrenceScope` types and optional recurrence fields to `PlanItem`.

- [ ] **Step 2: Create `src/frontend/src/features/plans/recurrence.ts`**

Implement pure local-date (`YYYY-MM-DD`) expansion supporting:
- `daily`, `weekly` (with `byWeekdays`), `monthly` (`dayOfMonth` with end-of-month clamping and `nthWeekday` supporting `1..4` and last weekday), `yearly` (clamping Feb 29 on non-leap years).
- `endType`: `"never"`, `"on"` (`endDate`), `"after"` (`endCount`).
- `excludedDates` skipping and `override` replacement by `${seriesId}:${originalDateKey}`.
- Preserving event duration (`endAt - startAt`) including multi-day events.
- Hard safety guard (`maxIterations = 2000` per master) to prevent infinite loops on malformed rules.

- [ ] **Step 3: Verify TypeScript compiles cleanly**

Run: `cd src/frontend && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/frontend/src/lib/types.ts src/frontend/src/features/plans/recurrence.ts
git commit -m "feat(plans): add recurrence types and pure local-date expansion engine"
```

---

### Task 4: `CustomRecurrenceModal` & `RecurringScopeModal`

**Files:**
- Create: `src/frontend/src/features/plans/CustomRecurrenceModal.tsx`
- Create: `src/frontend/src/features/plans/RecurringScopeModal.tsx`

**Interfaces:**
- `CustomRecurrenceModalProps`: `{ open: boolean; anchorDateKey: string; initialRule: RecurrenceRule | null; onClose: () => void; onApply: (rule: RecurrenceRule) => void }`
- `RecurringScopeModalProps`: `{ open: boolean; action: "edit" | "delete" | "move"; title?: string; onClose: () => void; onConfirm: (scope: RecurrenceScope) => void }`

- [ ] **Step 1: Create `src/frontend/src/features/plans/CustomRecurrenceModal.tsx`**

Liquid Glass modal (`createPortal`, `useAnimatedPresence`, `.glass-popover rounded-[28px]`, `z-[60]` so it layers cleanly above `PlanModal`):
- `Lặp lại mỗi` `[interval number input 1..365]` `[GlassSelect: ngày / tuần / tháng / năm]`.
- When `freq === "weekly"`: 7 circular toggle buttons `CN T2 T3 T4 T5 T6 T7` (always keeps at least 1 selected).
- When `freq === "monthly"`: radio buttons `Ngày D hằng tháng` and `<Thứ X thứ N>`.
- `Kết thúc`: radio group `Không bao giờ` / `Vào ngày` (inline toggle `GlassDatePicker`, validates `endDate >= anchorDateKey`) / `Sau` `[endCount 1..999]` `lần`.
- Footer: `Hủy` (`glass-control rounded-full`) + `Xong` (`glass-btn-primary rounded-full`).

- [ ] **Step 2: Create `src/frontend/src/features/plans/RecurringScopeModal.tsx`**

Liquid Glass modal (`createPortal`, `useAnimatedPresence`, `.glass-popover rounded-[28px]`, `z-[60]`):
- Title dynamic by `action`:
  - `edit`: `"Chỉnh sửa mục lặp lại"`
  - `delete`: `"Xóa mục lặp lại"`
  - `move`: `"Di chuyển mục lặp lại"`
- 3 radio options: `"Chỉ buổi này"` (`"this"`), `"Buổi này và các buổi sau"` (`"following"`), `"Tất cả các buổi"` (`"all"`).
- Footer: `Hủy` + `Xác nhận` (or `Xóa` in `rose` tone when `action === "delete"`).

- [ ] **Step 3: Verify TypeScript compiles cleanly**

Run: `cd src/frontend && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/frontend/src/features/plans/CustomRecurrenceModal.tsx src/frontend/src/features/plans/RecurringScopeModal.tsx
git commit -m "feat(plans): add CustomRecurrenceModal and RecurringScopeModal"
```

---

### Task 5: Redesign `PlanModal.tsx` with Google Calendar Date/Time Row & Recurrence Dropdown

**Files:**
- Modify: `src/frontend/src/features/plans/PlanModal.tsx`

**Interfaces:**
- Consumes: `getRecurrencePresets`, `formatRecurrenceSummary` from `recurrence.ts`, `CustomRecurrenceModal` from Task 4.
- Produces: `PlanFormPayload` with `recurrence: RecurrenceRule | null`.

- [ ] **Step 1: Update `PlanFormPayload` and state in `PlanModal.tsx`**

Add `recurrence: RecurrenceRule | null`, `allDay: boolean`, `customRecurrenceOpen: boolean`, `activePicker: "startDate" | "endDate" | null`.

- [ ] **Step 2: Replace the old date/time section with the Google Calendar row**

For **`event`**:
- Row 1: `[Start date pill] [Start time picker] đến [End time picker] [End date pill]`
  - When `allDay` is checked, hide the two time pickers and show `[Start date pill] đến [End date pill]`.
  - When `allDay` is unchecked and times are empty, default to `09:00` – `10:00`.
  - When `startTime` changes on same-day event, preserve existing duration (pushing `endTime` forward if needed).
- Row 2: `[ ] Cả ngày` checkbox + `[Recurrence dropdown ▾]` + subtle `GMT+7` badge.

For **`task`**:
- Row 1: `[Date pill] [Time picker]` + `Bỏ ngày` button (if scheduled).
  - When `allDay` is checked, hide the time picker.
- Row 2: `[ ] Cả ngày` checkbox + `[Recurrence dropdown ▾]` (disabled when `Chưa xếp lịch`).

Preset dropdown uses `AnimatedPanel` + `.glass-popover` listing all 7 presets from `getRecurrencePresets(dateKey)` plus `"Tùy chỉnh…"` opening `CustomRecurrenceModal`. Show `formatRecurrenceSummary(recurrence, dateKey)` as the dropdown trigger label when a custom rule is active.

- [ ] **Step 3: Verify TypeScript compiles cleanly**

Run: `cd src/frontend && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/frontend/src/features/plans/PlanModal.tsx
git commit -m "feat(plans): redesign PlanModal with Google Calendar time row and recurrence selector"
```

---

### Task 6: Wire Expansion, Scoped Actions & Repeat Icon Across Calendar Views

**Files:**
- Modify: `src/frontend/src/features/plans/PlansView.tsx`
- Modify: `src/frontend/src/features/plans/PlansMonthGrid.tsx`
- Modify: `src/frontend/src/features/plans/PlansTimeGrid.tsx`
- Modify: `src/frontend/src/features/plans/PlansTimeline.tsx`
- Modify: `src/frontend/src/features/plans/PlansSidebar.tsx`
- Modify: `src/frontend/src/features/plans/PlanCard.tsx`

- [ ] **Step 1: Expand recurring plans per view**

- In `PlansMonthGrid.tsx`: call `expandPlansForRange(plans, cells[0].key, cells[41].key)`.
- In `PlansTimeGrid.tsx`: call `expandPlansForRange(plans, days[0].key, days[days.length - 1].key)`.
- In `PlansTimeline.tsx` & `PlansSidebar.tsx`: call `expandPlansForRange(plans, addDaysKey(today, -7), addDaysKey(today, 30))`.

- [ ] **Step 2: Add subtle `Repeat` icon indicator**

Render `<Repeat className="h-3 w-3 shrink-0 opacity-70" />` on recurring items in:
- `PlanCard.tsx`
- `PlansMonthGrid.tsx` chips
- `PlansTimeGrid.tsx` timed blocks and all-day bars

- [ ] **Step 3: Wire `RecurringScopeModal` in `PlansView.tsx`**

- For standalone plans: `handleSave`, `handleDelete`, `handleMoveToDate`, `handleMoveToDateTime`, `handleToggleDone` behave exactly as before.
- For recurring occurrences (`plan.isRecurringInstance` or `plan.recurrence` or `plan.seriesId`):
  - **Save edit:** open `RecurringScopeModal` (`action="edit"`), then call `PATCH /api/plans/${targetId}` with `{ ...payload, scope, occurrenceDateKey }`, then refresh `loadPlans()`.
  - **Delete:** open `RecurringScopeModal` (`action="delete"`), then call `DELETE /api/plans/${targetId}?scope=${scope}&occurrenceDateKey=${occurrenceDateKey}`, then refresh `loadPlans()`.
  - **Drag-drop move:** open `RecurringScopeModal` (`action="move"`), then call `PATCH /api/plans/${targetId}` with updated timestamps + `scope` + `occurrenceDateKey`, then refresh `loadPlans()`.
  - **Toggle done on recurring task:** directly call `PATCH /api/plans/${targetId}` with `{ status: nextStatus, scope: "this", occurrenceDateKey }`, then refresh `loadPlans()` (no modal prompt).

- [ ] **Step 4: Verify frontend builds cleanly**

Run: `cd src/frontend && npm run build`
Expected: PASS (0 errors).

- [ ] **Step 5: Commit**

```bash
git add src/frontend/src/features/plans/
git commit -m "feat(plans): expand recurring plans across all views with scope modal and repeat icon"
```

---

### Task 7: Final Verification & Container Rebuild

- [ ] **Step 1: Run backend tests**

Run: `cd src/backend && npm test`
Expected: PASS.

- [ ] **Step 2: Rebuild & restart both `backend` and `frontend` containers**

Run: `cd src && docker compose up -d --build backend frontend`
Expected: Both containers built and running healthy; `backend` applies `schema.sql` migration automatically.

- [ ] **Step 3: Verify `git status` is clean**

Run: `git status`
Expected: `nothing to commit, working tree clean`.
