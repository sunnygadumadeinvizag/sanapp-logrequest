ALTER TABLE "RecurringTask"
  ADD COLUMN IF NOT EXISTS "excludeFromWorkHours" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "WorkLog"
  ADD COLUMN IF NOT EXISTS "effortBreakdown" JSONB;

ALTER TABLE "RecurringTaskLog"
  ADD COLUMN IF NOT EXISTS "effortBreakdown" JSONB;
