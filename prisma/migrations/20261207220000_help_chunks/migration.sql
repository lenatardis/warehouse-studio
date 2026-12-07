-- CreateTable
CREATE TABLE "HelpChunk" (
    "id" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "href" TEXT,
    "hash" TEXT NOT NULL,
    "embedding" DOUBLE PRECISION[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HelpChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HelpChunk_locale_idx" ON "HelpChunk"("locale");

