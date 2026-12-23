-- Reversão manual. As tabelas guardam somente cópias do ERP e podem ser extraídas novamente.
-- Os indicadores só são removidos quando nenhuma meta os utiliza.
BEGIN;
DELETE FROM "SyncBatch" b USING "SyncJob" j WHERE b."jobId" = j."id" AND j."dataset" IN ('inventory','finance','accounting');
DELETE FROM "SyncJob" WHERE "dataset" IN ('inventory','finance','accounting');
ALTER TABLE "SyncBatch" DROP CONSTRAINT "SyncBatch_period";
ALTER TABLE "SyncBatch" ADD CONSTRAINT "SyncBatch_four_days" CHECK("endDate">="startDate" AND ("endDate"::date-"startDate"::date)<=3);
DROP TABLE "DatasetCoverage", "StockDaily", "ProductMonth", "ProductGroup", "FinanceTitle", "AccountBalance";
DELETE FROM "Indicator" i WHERE i."id" IN ('stock_turnover','stock_days','payment_days','receipt_days','financial_cycle')
  AND NOT EXISTS (SELECT 1 FROM "Target" t WHERE t."indicatorId" = i."id");
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '202612230001_financial_intelligence';
COMMIT;
