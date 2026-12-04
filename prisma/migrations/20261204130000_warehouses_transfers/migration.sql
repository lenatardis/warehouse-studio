-- Several warehouses and transfer documents between them.
--
-- Existing cells and receipts all belong to the main warehouse, created here
-- as KYIV. (The demo data is reseeded right after this migration anyway.)

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('DRAFT', 'SHIPPED', 'RECEIVED');

-- AlterEnum
ALTER TYPE "MovementReason" ADD VALUE 'TRANSFER_OUT';
ALTER TYPE "MovementReason" ADD VALUE 'TRANSFER_IN';

-- DropIndex
DROP INDEX "Cell_code_key";

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Warehouse_code_key" ON "Warehouse"("code");
INSERT INTO "Warehouse" ("code", "name", "city") VALUES ('KYIV', 'Kyiv main warehouse', 'Kyiv');

-- AlterTable
ALTER TABLE "Cell" ADD COLUMN "warehouseId" INTEGER;
UPDATE "Cell" SET "warehouseId" = (SELECT id FROM "Warehouse" WHERE code = 'KYIV');
ALTER TABLE "Cell" ALTER COLUMN "warehouseId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Movement" ADD COLUMN     "transferId" INTEGER;

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN "warehouseId" INTEGER;
UPDATE "Receipt" SET "warehouseId" = (SELECT id FROM "Warehouse" WHERE code = 'KYIV');
ALTER TABLE "Receipt" ALTER COLUMN "warehouseId" SET NOT NULL;

-- CreateTable
CREATE TABLE "Transfer" (
    "id" SERIAL NOT NULL,
    "number" TEXT NOT NULL,
    "fromWarehouseId" INTEGER NOT NULL,
    "toWarehouseId" INTEGER NOT NULL,
    "status" "TransferStatus" NOT NULL DEFAULT 'DRAFT',
    "comment" TEXT,
    "shippedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "actor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransferLine" (
    "id" SERIAL NOT NULL,
    "transferId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "lotId" INTEGER NOT NULL,
    "fromCellId" INTEGER NOT NULL,
    "toCellId" INTEGER,
    "qty" INTEGER NOT NULL,

    CONSTRAINT "TransferLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Transfer_number_key" ON "Transfer"("number");

-- CreateIndex
CREATE INDEX "Transfer_status_idx" ON "Transfer"("status");

-- CreateIndex
CREATE INDEX "TransferLine_lotId_idx" ON "TransferLine"("lotId");

-- CreateIndex
CREATE UNIQUE INDEX "TransferLine_transferId_position_key" ON "TransferLine"("transferId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Cell_warehouseId_code_key" ON "Cell"("warehouseId", "code");

-- CreateIndex
CREATE INDEX "Movement_transferId_idx" ON "Movement"("transferId");

-- CreateIndex
CREATE INDEX "Receipt_warehouseId_idx" ON "Receipt"("warehouseId");

-- AddForeignKey
ALTER TABLE "Cell" ADD CONSTRAINT "Cell_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Movement" ADD CONSTRAINT "Movement_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_fromWarehouseId_fkey" FOREIGN KEY ("fromWarehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_toWarehouseId_fkey" FOREIGN KEY ("toWarehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferLine" ADD CONSTRAINT "TransferLine_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferLine" ADD CONSTRAINT "TransferLine_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferLine" ADD CONSTRAINT "TransferLine_fromCellId_fkey" FOREIGN KEY ("fromCellId") REFERENCES "Cell"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferLine" ADD CONSTRAINT "TransferLine_toCellId_fkey" FOREIGN KEY ("toCellId") REFERENCES "Cell"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma can't express
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_between_two_warehouses" CHECK ("fromWarehouseId" <> "toWarehouseId");
ALTER TABLE "TransferLine" ADD CONSTRAINT "TransferLine_qty_positive" CHECK ("qty" > 0);
