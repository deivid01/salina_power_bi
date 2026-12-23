BEGIN;
ALTER TABLE "SalesDaily" ADD COLUMN "replacementCost" DECIMAL(24,6);
ALTER TABLE "SyncCoverage" ADD COLUMN "commercialAt" TIMESTAMP(3);
ALTER TABLE "SyncJob" ADD COLUMN "dataset" TEXT NOT NULL DEFAULT 'sales';
CREATE INDEX "SyncJob_dataset_type_createdAt_idx" ON "SyncJob"("dataset", "type", "createdAt");

CREATE TABLE "SalesTargetRevision" (
  "storeId" INTEGER NOT NULL,
  "sectionId" INTEGER NOT NULL,
  "month" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "growth" DECIMAL(16,6) NOT NULL,
  "previousMonthSales" DECIMAL(24,6) NOT NULL,
  "previousYearSales" DECIMAL(24,6) NOT NULL,
  "sourceVersion" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdBy" TEXT NOT NULL,
  CONSTRAINT "SalesTargetRevision_pkey" PRIMARY KEY ("storeId", "sectionId", "month", "version"),
  CONSTRAINT "SalesTargetRevision_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "SalesTargetRevision_month_storeId_idx" ON "SalesTargetRevision"("month","storeId");

CREATE TABLE "LossCoverage" (
  "date" TEXT NOT NULL,
  "storeId" INTEGER NOT NULL,
  "completedAt" TIMESTAMP(3) NOT NULL,
  "sourceVersion" TEXT NOT NULL,
  CONSTRAINT "LossCoverage_pkey" PRIMARY KEY ("date", "storeId")
);
CREATE INDEX "LossCoverage_storeId_date_idx" ON "LossCoverage"("storeId","date");

CREATE TABLE "InventoryAdjustment" (
  "sourceId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "storeId" INTEGER NOT NULL,
  "sectionId" INTEGER,
  "groupId" INTEGER,
  "subgroupId" INTEGER,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "unit" TEXT,
  "code" INTEGER NOT NULL,
  "quantity" DECIMAL(24,6) NOT NULL,
  "withoutTax" DECIMAL(30,12),
  "averageCost" DECIMAL(30,12),
  "replacementCost" DECIMAL(30,12),
  "retail" DECIMAL(30,12),
  CONSTRAINT "InventoryAdjustment_pkey" PRIMARY KEY ("sourceId")
);
CREATE INDEX "InventoryAdjustment_storeId_date_idx" ON "InventoryAdjustment"("storeId","date");
CREATE INDEX "InventoryAdjustment_sectionId_date_idx" ON "InventoryAdjustment"("sectionId","date");
COMMIT;
