-- Medicines: lots (batches with expiry dates), categories, Rx flag and storage conditions.
--
-- Stock that already exists can't be dropped, so every variant that has stock
-- or receipt lines gets one placeholder lot, "LEGACY", that never expires.
-- (The demo data is reseeded right after this migration anyway.)

-- Units: pieces stay, metres become packs.
ALTER TYPE "UnitOfMeasure" RENAME VALUE 'M' TO 'PACK';

CREATE TYPE "Category" AS ENUM ('MEDICINES', 'VITAMINS', 'CONSUMABLES', 'ANTISEPTICS', 'DIAGNOSTICS', 'HYGIENE', 'MOTHER_BABY', 'DERMOCOSMETICS', 'ORTHOPEDICS');
CREATE TYPE "Storage" AS ENUM ('ROOM', 'COLD');

ALTER TABLE "Product"
  ADD COLUMN "category" "Category" NOT NULL DEFAULT 'MEDICINES',
  ADD COLUMN "rx" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "storage" "Storage" NOT NULL DEFAULT 'ROOM',
  ALTER COLUMN "uom" SET DEFAULT 'PACK';
CREATE INDEX "Product_category_idx" ON "Product"("category");

ALTER TABLE "Cell" ADD COLUMN "storage" "Storage" NOT NULL DEFAULT 'ROOM';

-- Lots
CREATE TABLE "Lot" (
    "id" SERIAL NOT NULL,
    "variantId" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "expiresAt" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Lot_variantId_number_key" ON "Lot"("variantId", "number");
CREATE UNIQUE INDEX "Lot_id_variantId_key" ON "Lot"("id", "variantId");
CREATE INDEX "Lot_expiresAt_idx" ON "Lot"("expiresAt");
ALTER TABLE "Lot" ADD CONSTRAINT "Lot_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Lot" ("variantId", "number", "expiresAt")
SELECT DISTINCT "variantId", 'LEGACY', DATE '2099-12-31'
FROM (SELECT "variantId" FROM "Unit" UNION SELECT "variantId" FROM "ReceiptLine") v;

-- Receipt lines carry the lot as printed on the delivery
ALTER TABLE "ReceiptLine"
  ADD COLUMN "lotNumber" TEXT NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN "expiresAt" DATE NOT NULL DEFAULT DATE '2099-12-31';
ALTER TABLE "ReceiptLine" ALTER COLUMN "lotNumber" DROP DEFAULT, ALTER COLUMN "expiresAt" DROP DEFAULT;

-- Stock is now kept per lot per cell
ALTER TABLE "Unit" ADD COLUMN "lotId" INTEGER;
UPDATE "Unit" u SET "lotId" = l.id FROM "Lot" l WHERE l."variantId" = u."variantId" AND l."number" = 'LEGACY';
ALTER TABLE "Unit" ALTER COLUMN "lotId" SET NOT NULL;
DROP INDEX "Unit_variantId_cellId_key";
CREATE UNIQUE INDEX "Unit_lotId_cellId_key" ON "Unit"("lotId", "cellId");
CREATE INDEX "Unit_variantId_idx" ON "Unit"("variantId");
-- Composite key: a stock record's lot always belongs to the same variant.
ALTER TABLE "Unit" ADD CONSTRAINT "Unit_lotId_variantId_fkey" FOREIGN KEY ("lotId", "variantId") REFERENCES "Lot"("id", "variantId") ON DELETE CASCADE ON UPDATE CASCADE;
