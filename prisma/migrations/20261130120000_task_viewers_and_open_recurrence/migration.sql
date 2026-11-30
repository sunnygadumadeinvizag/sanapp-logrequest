ALTER TYPE "TaskRecurrence" ADD VALUE IF NOT EXISTS 'OPEN';

CREATE TABLE IF NOT EXISTS "TaskViewer" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskViewer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TaskViewer_taskId_userId_key" ON "TaskViewer"("taskId", "userId");
CREATE INDEX IF NOT EXISTS "TaskViewer_userId_idx" ON "TaskViewer"("userId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TaskViewer_taskId_fkey') THEN
    ALTER TABLE "TaskViewer" ADD CONSTRAINT "TaskViewer_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "RecurringTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TaskViewer_userId_fkey') THEN
    ALTER TABLE "TaskViewer" ADD CONSTRAINT "TaskViewer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
