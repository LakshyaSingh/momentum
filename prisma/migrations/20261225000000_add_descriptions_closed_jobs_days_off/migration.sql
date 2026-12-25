-- Saved job descriptions, closed-posting labels on the queue, planned days off.
--
-- Additive only: new nullable columns and one new table, so the version of the
-- app running before this deploy keeps working. Apply it BEFORE deploying the
-- code that reads these columns.

-- AlterTable
ALTER TABLE "applications" ADD COLUMN "jobDescription" TEXT;

-- AlterTable
ALTER TABLE "queued_jobs" ADD COLUMN "closedAt" TIMESTAMP(3),
ADD COLUMN "jobDescription" TEXT,
ADD COLUMN "linkCheckedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "days_off" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "days_off_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "days_off_userId_startDate_idx" ON "days_off"("userId", "startDate");

-- AddForeignKey
ALTER TABLE "days_off" ADD CONSTRAINT "days_off_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-Level Security: deny-all, as for every public table (see
-- 20260527000000_enable_rls_deny_all). Without it the new table would be
-- readable through Supabase's PostgREST endpoint with the anon key.
ALTER TABLE "days_off" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "days_off" FORCE  ROW LEVEL SECURITY;
