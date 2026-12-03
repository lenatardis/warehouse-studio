-- AlterTable
ALTER TABLE "Movement" ADD COLUMN     "batchId" UUID,
ADD COLUMN     "note" TEXT;

-- CreateIndex
CREATE INDEX "Movement_batchId_idx" ON "Movement"("batchId");


-- Stock can never go negative, whatever the application does.
-- (Prisma can't express CHECK constraints, so it lives only in this migration.)
ALTER TABLE "Unit" ADD CONSTRAINT "Unit_qty_not_negative" CHECK (qty >= 0);
