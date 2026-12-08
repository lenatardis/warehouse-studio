-- CreateEnum
CREATE TYPE "Dispensing" AS ENUM ('RX', 'OTC', 'MIXED', 'HOSPITAL', 'UNKNOWN');

-- AlterTable
ALTER TABLE "Variant" ADD COLUMN     "regNumber" TEXT;

-- CreateTable
CREATE TABLE "RegisterEntry" (
    "regNumber" TEXT NOT NULL,
    "tradeName" TEXT NOT NULL,
    "inn" TEXT,
    "form" TEXT NOT NULL,
    "dispensing" "Dispensing" NOT NULL,
    "dispensingText" TEXT,
    "composition" TEXT,
    "pharmGroup" TEXT,
    "atc" TEXT,
    "applicant" TEXT,
    "applicantCountry" TEXT,
    "manufacturer" TEXT,
    "manufacturerCountry" TEXT,
    "validFrom" DATE,
    "validUntil" DATE,
    "terminatedOn" DATE,
    "terminationReason" TEXT,
    "shelfLifeMonths" INTEGER,
    "shelfLifeText" TEXT,
    "instructionUrl" TEXT,

    CONSTRAINT "RegisterEntry_pkey" PRIMARY KEY ("regNumber")
);

-- CreateTable
CREATE TABLE "RegisterSource" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "version" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "licence" TEXT NOT NULL,
    "fetchedOn" DATE NOT NULL,
    "latestRegistration" DATE NOT NULL,
    "rows" INTEGER NOT NULL,
    "loadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegisterSource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RegisterEntry_tradeName_idx" ON "RegisterEntry"("tradeName");

-- CreateIndex
CREATE INDEX "Variant_regNumber_idx" ON "Variant"("regNumber");

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_regNumber_fkey" FOREIGN KEY ("regNumber") REFERENCES "RegisterEntry"("regNumber") ON DELETE SET NULL ON UPDATE CASCADE;


-- One row only: the copy of the register that is loaded.
ALTER TABLE "RegisterSource" ADD CONSTRAINT "RegisterSource_one_row" CHECK ("id" = 1);
