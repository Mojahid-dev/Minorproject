CREATE TABLE "saved_study_plan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceKey" VARCHAR(100) NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "planData" JSONB NOT NULL,
    "completedTasks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "saved_study_plan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "saved_study_plan_userId_sourceKey_key" ON "saved_study_plan"("userId", "sourceKey");
CREATE INDEX "saved_study_plan_userId_updatedAt_idx" ON "saved_study_plan"("userId", "updatedAt");
ALTER TABLE "saved_study_plan" ADD CONSTRAINT "saved_study_plan_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
