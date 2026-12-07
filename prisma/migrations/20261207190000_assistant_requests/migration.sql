-- CreateTable
CREATE TABLE "AssistantRequest" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssistantRequest_key_createdAt_idx" ON "AssistantRequest"("key", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantRequest_createdAt_idx" ON "AssistantRequest"("createdAt");

