-- Add Category.emailPocOnCreate and WorkSupervision table.

ALTER TABLE "Category"
  ADD COLUMN IF NOT EXISTS "emailPocOnCreate" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "WorkSupervision" (
  "id" TEXT NOT NULL,
  "subjectUserId" TEXT NOT NULL,
  "supervisorUserId" TEXT,
  "supervisorRole" TEXT,
  "assignedById" TEXT NOT NULL,
  "note" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkSupervision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkSupervision_subjectUserId_fkey"
    FOREIGN KEY ("subjectUserId") REFERENCES "AppUser"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkSupervision_supervisorUserId_fkey"
    FOREIGN KEY ("supervisorUserId") REFERENCES "AppUser"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkSupervision_assignedById_fkey"
    FOREIGN KEY ("assignedById") REFERENCES "AppUser"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "WorkSupervision_subjectUserId_active_idx"
  ON "WorkSupervision"("subjectUserId", "active");
CREATE INDEX IF NOT EXISTS "WorkSupervision_supervisorUserId_active_idx"
  ON "WorkSupervision"("supervisorUserId", "active");
CREATE INDEX IF NOT EXISTS "WorkSupervision_supervisorRole_active_idx"
  ON "WorkSupervision"("supervisorRole", "active");
