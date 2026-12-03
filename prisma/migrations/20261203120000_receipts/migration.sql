-- CreateEnum
CREATE TYPE "MovementReason" AS ENUM ('RECEIPT', 'RECEIPT_REVERSAL', 'PICK', 'MOVE', 'ADJUST');

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('UAH', 'USD', 'EUR');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED');

-- DropIndex
DROP INDEX "Unit_variantId_idx";

-- AlterTable
-- Convert the existing free-text reasons in place instead of dropping the column
-- (Prisma's default), so the movement history keeps its reasons. Any row whose
-- reason isn't one of the enum values makes this fail loudly instead of losing data.
ALTER TABLE "Movement" ADD COLUMN     "receiptId" INTEGER;
ALTER TABLE "Movement"
  ALTER COLUMN "reason" TYPE "MovementReason" USING "reason"::"MovementReason",
  ALTER COLUMN "reason" SET NOT NULL;

-- CreateTable
CREATE TABLE "Supplier" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" SERIAL NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "supplierId" INTEGER NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'UAH',
    "exchangeRate" DECIMAL(12,6) NOT NULL DEFAULT 1,
    "docTotal" DECIMAL(14,2) NOT NULL,
    "comment" TEXT,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "postedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptLine" (
    "id" SERIAL NOT NULL,
    "receiptId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "variantId" INTEGER NOT NULL,
    "cellId" INTEGER NOT NULL,
    "qty" INTEGER NOT NULL,
    "unitPrice" DECIMAL(12,4) NOT NULL,

    CONSTRAINT "ReceiptLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_name_key" ON "Supplier"("name");

-- CreateIndex
CREATE INDEX "Receipt_status_idx" ON "Receipt"("status");

-- CreateIndex
CREATE INDEX "Receipt_date_idx" ON "Receipt"("date");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_supplierId_number_key" ON "Receipt"("supplierId", "number");

-- CreateIndex
CREATE INDEX "ReceiptLine_variantId_idx" ON "ReceiptLine"("variantId");

-- CreateIndex
CREATE INDEX "ReceiptLine_cellId_idx" ON "ReceiptLine"("cellId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptLine_receiptId_position_key" ON "ReceiptLine"("receiptId", "position");

-- CreateIndex
CREATE INDEX "Movement_receiptId_idx" ON "Movement"("receiptId");

-- CreateIndex
CREATE INDEX "Movement_createdAt_idx" ON "Movement"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Unit_variantId_cellId_key" ON "Unit"("variantId", "cellId");

-- AddForeignKey
ALTER TABLE "Movement" ADD CONSTRAINT "Movement_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptLine" ADD CONSTRAINT "ReceiptLine_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptLine" ADD CONSTRAINT "ReceiptLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptLine" ADD CONSTRAINT "ReceiptLine_cellId_fkey" FOREIGN KEY ("cellId") REFERENCES "Cell"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

