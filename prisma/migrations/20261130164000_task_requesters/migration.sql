CREATE TABLE IF NOT EXISTS "TaskRequester" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskRequester_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TaskRequester_taskId_userId_key" ON "TaskRequester"("taskId", "userId");
CREATE INDEX IF NOT EXISTS "TaskRequester_userId_idx" ON "TaskRequester"("userId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TaskRequester_taskId_fkey') THEN
    ALTER TABLE "TaskRequester" ADD CONSTRAINT "TaskRequester_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "RecurringTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TaskRequester_userId_fkey') THEN
    ALTER TABLE "TaskRequester" ADD CONSTRAINT "TaskRequester_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
