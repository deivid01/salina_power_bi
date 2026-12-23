-- AlterTable
ALTER TABLE "SalesDaily" ADD COLUMN     "sourceVersion" TEXT NOT NULL DEFAULT 'pdv-v1-unreconciled';

-- CreateTable
CREATE TABLE "SyncCoverage" (
    "date" TEXT NOT NULL,
    "storeId" INTEGER NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "sourceVersion" TEXT NOT NULL,

    CONSTRAINT "SyncCoverage_pkey" PRIMARY KEY ("date","storeId")
);

-- CreateIndex
CREATE INDEX "SyncCoverage_storeId_date_idx" ON "SyncCoverage"("storeId", "date");

-- AddForeignKey
ALTER TABLE "SyncCoverage" ADD CONSTRAINT "SyncCoverage_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A cobertura anterior deriva exclusivamente de execuções concluídas, inclusive janelas sem itens.
INSERT INTO "SyncCoverage" ("date", "storeId", "completedAt", "sourceVersion")
SELECT to_char(day_value, 'YYYY-MM-DD'), store_id, MAX(r."finishedAt"), 'pdv-v1-unreconciled'
FROM "SyncRun" r
CROSS JOIN LATERAL generate_series(r."startDate"::date, r."endDate"::date, INTERVAL '1 day') day_value
CROSS JOIN LATERAL unnest(r."storeIds") store_id
JOIN "Store" s ON s.id = store_id
WHERE r.status = 'success' AND r."finishedAt" IS NOT NULL
GROUP BY day_value, store_id;
