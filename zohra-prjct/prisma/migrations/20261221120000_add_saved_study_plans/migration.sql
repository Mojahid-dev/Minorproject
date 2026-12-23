CREATE TABLE "saved_study_plan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fingerprint" VARCHAR(32) NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "plan" JSONB NOT NULL,
    "completed" JSONB NOT NULL DEFAULT '[]',
    "addedToTasksAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_study_plan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "saved_study_plan_userId_fingerprint_key"
    ON "saved_study_plan"("userId", "fingerprint");

CREATE INDEX "saved_study_plan_userId_createdAt_idx"
    ON "saved_study_plan"("userId", "createdAt");

ALTER TABLE "saved_study_plan"
    ADD CONSTRAINT "saved_study_plan_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
