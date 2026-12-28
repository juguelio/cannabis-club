-- CreateTable
CREATE TABLE "CocoWebEvent" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "question" TEXT,
    "topic" TEXT,
    "outcome" TEXT NOT NULL,
    "repeated" BOOLEAN NOT NULL DEFAULT false,
    "vote" TEXT,
    "wanted" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CocoWebEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CocoWebRule" (
    "scope" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "topic" TEXT,
    "state" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CocoWebRule_pkey" PRIMARY KEY ("scope","question")
);

-- CreateIndex
CREATE INDEX "CocoWebEvent_createdAt_idx" ON "CocoWebEvent"("createdAt");

-- CreateIndex
CREATE INDEX "CocoWebEvent_scope_question_revision_idx" ON "CocoWebEvent"("scope", "question", "revision");
