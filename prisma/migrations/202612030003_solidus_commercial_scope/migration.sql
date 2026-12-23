BEGIN;
ALTER TABLE "SalesDaily" ADD COLUMN "commercialSales" DECIMAL(24,6);
ALTER TABLE "SyncCoverage" ADD COLUMN "commercialVersion" TEXT;
COMMIT;
