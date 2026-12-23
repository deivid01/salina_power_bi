-- Reversão manual. As demais tabelas permanecem intactas; o ERP continua sendo a origem dos dados removidos.
BEGIN;
DELETE FROM "DatasetCoverage" WHERE "dataset"='productDaily';
DROP TABLE "ProductDaily";
DELETE FROM "_prisma_migrations" WHERE "migration_name"='202612230003_product_daily';
COMMIT;
