-- CreateEnum
CREATE TYPE "AiCallOutcome" AS ENUM ('STARTED', 'OK', 'RATE_LIMITED', 'UNAVAILABLE', 'REJECTED', 'INVALID_OUTPUT');

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "source" TEXT;

-- CreateTable
CREATE TABLE "ai_calls" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "outcome" "AiCallOutcome" NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_calls_createdAt_idx" ON "ai_calls"("createdAt");
