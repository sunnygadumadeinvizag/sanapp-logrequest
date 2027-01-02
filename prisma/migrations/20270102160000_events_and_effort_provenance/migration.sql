ALTER TABLE "RecurringTask"
  ADD COLUMN IF NOT EXISTS "isEvent" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "createdByUserId" TEXT;

ALTER TABLE "RecurringTaskLog"
  ADD COLUMN IF NOT EXISTS "loggedByUserId" TEXT;

DO $$ BEGIN
  ALTER TABLE "RecurringTask"
    ADD CONSTRAINT "RecurringTask_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "RecurringTaskLog"
    ADD CONSTRAINT "RecurringTaskLog_loggedByUserId_fkey"
    FOREIGN KEY ("loggedByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
