-- Add requestedByUserId to WorkLog and RecurringTaskLog
ALTER TABLE "WorkLog"
  ADD COLUMN IF NOT EXISTS "requestedByUserId" TEXT;

ALTER TABLE "RecurringTaskLog"
  ADD COLUMN IF NOT EXISTS "requestedByUserId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'WorkLog_requestedByUserId_fkey'
  ) THEN
    ALTER TABLE "WorkLog"
      ADD CONSTRAINT "WorkLog_requestedByUserId_fkey"
      FOREIGN KEY ("requestedByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'RecurringTaskLog_requestedByUserId_fkey'
  ) THEN
    ALTER TABLE "RecurringTaskLog"
      ADD CONSTRAINT "RecurringTaskLog_requestedByUserId_fkey"
      FOREIGN KEY ("requestedByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- EffortViewer table
CREATE TABLE IF NOT EXISTS "EffortViewer" (
  "id" TEXT NOT NULL,
  "taskLogId" TEXT,
  "workLogId" TEXT,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EffortViewer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EffortViewer_taskLogId_fkey" FOREIGN KEY ("taskLogId") REFERENCES "RecurringTaskLog"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EffortViewer_workLogId_fkey" FOREIGN KEY ("workLogId") REFERENCES "WorkLog"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EffortViewer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "EffortViewer_taskLogId_idx" ON "EffortViewer"("taskLogId");
CREATE INDEX IF NOT EXISTS "EffortViewer_workLogId_idx" ON "EffortViewer"("workLogId");
CREATE INDEX IF NOT EXISTS "EffortViewer_userId_idx" ON "EffortViewer"("userId");

-- EffortComment table
CREATE TABLE IF NOT EXISTS "EffortComment" (
  "id" TEXT NOT NULL,
  "taskLogId" TEXT,
  "workLogId" TEXT,
  "userId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EffortComment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EffortComment_taskLogId_fkey" FOREIGN KEY ("taskLogId") REFERENCES "RecurringTaskLog"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EffortComment_workLogId_fkey" FOREIGN KEY ("workLogId") REFERENCES "WorkLog"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EffortComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "EffortComment_taskLogId_createdAt_idx" ON "EffortComment"("taskLogId", "createdAt");
CREATE INDEX IF NOT EXISTS "EffortComment_workLogId_createdAt_idx" ON "EffortComment"("workLogId", "createdAt");
