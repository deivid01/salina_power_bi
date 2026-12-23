-- Lotes diários continuam limitados a quatro dias; conjuntos mensais usam lotes de até quatro meses inteiros.
ALTER TABLE "SyncBatch" DROP CONSTRAINT "SyncBatch_four_days";
ALTER TABLE "SyncBatch" ADD CONSTRAINT "SyncBatch_period" CHECK (
  "endDate" >= "startDate" AND (
    ("endDate"::date - "startDate"::date) <= 3
    OR ("startDate" LIKE '%-01' AND ("endDate"::date - "startDate"::date) <= 122)
  )
);
CREATE TABLE "DatasetCoverage" (
  "dataset" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "storeId" INTEGER NOT NULL,
  "through" TEXT NOT NULL,
  "completedAt" TIMESTAMP(3) NOT NULL,
  "sourceVersion" TEXT NOT NULL,
  CONSTRAINT "DatasetCoverage_pkey" PRIMARY KEY ("dataset","month","storeId")
);
CREATE TABLE "StockDaily" (
  "date" TEXT NOT NULL,
  "storeId" INTEGER NOT NULL,
  "sectionId" INTEGER NOT NULL,
  "stockValue" DECIMAL(24,6) NOT NULL,
  "negativeValue" DECIMAL(24,6) NOT NULL,
  "cogs" DECIMAL(24,6) NOT NULL,
  "salesWithoutCost" DECIMAL(24,6) NOT NULL,
  CONSTRAINT "StockDaily_pkey" PRIMARY KEY ("date","storeId","sectionId")
);
CREATE INDEX "StockDaily_storeId_date_idx" ON "StockDaily"("storeId","date");
CREATE TABLE "ProductMonth" (
  "month" TEXT NOT NULL,
  "storeId" INTEGER NOT NULL,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "unit" TEXT,
  "sectionId" INTEGER NOT NULL,
  "groupId" INTEGER NOT NULL,
  "subgroupId" INTEGER NOT NULL,
  "stockQuantityDays" DECIMAL(24,6) NOT NULL,
  "stockValueDays" DECIMAL(24,6) NOT NULL,
  "closingQuantity" DECIMAL(24,6) NOT NULL,
  "closingValue" DECIMAL(24,6) NOT NULL,
  "soldQuantity" DECIMAL(24,6) NOT NULL,
  "cogs" DECIMAL(24,6) NOT NULL,
  "sales" DECIMAL(24,6) NOT NULL,
  "replacementCost" DECIMAL(24,6) NOT NULL,
  "lastSale" TEXT,
  CONSTRAINT "ProductMonth_pkey" PRIMARY KEY ("month","storeId","productId")
);
CREATE INDEX "ProductMonth_month_sectionId_idx" ON "ProductMonth"("month","sectionId");
CREATE TABLE "ProductGroup" (
  "sectionId" INTEGER NOT NULL,
  "groupId" INTEGER NOT NULL,
  "subgroupId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "ProductGroup_pkey" PRIMARY KEY ("sectionId","groupId","subgroupId")
);
CREATE TABLE "FinanceTitle" (
  "id" BIGSERIAL NOT NULL,
  "month" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "storeId" INTEGER NOT NULL,
  "supplierId" INTEGER,
  "supplierName" TEXT,
  "method" TEXT,
  "entryDate" DATE NOT NULL,
  "dueDate" DATE NOT NULL,
  "settledDate" DATE,
  "amount" DECIMAL(24,6) NOT NULL,
  "titles" INTEGER NOT NULL,
  CONSTRAINT "FinanceTitle_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceTitle_kind_check" CHECK ("kind" IN ('payable','receivable'))
);
CREATE INDEX "FinanceTitle_month_idx" ON "FinanceTitle"("month");
CREATE INDEX "FinanceTitle_role_entryDate_idx" ON "FinanceTitle"("role","entryDate");
CREATE INDEX "FinanceTitle_settledDate_idx" ON "FinanceTitle"("settledDate");
CREATE TABLE "AccountBalance" (
  "month" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "level" INTEGER NOT NULL,
  "opening" DECIMAL(24,6) NOT NULL,
  "debit" DECIMAL(24,6) NOT NULL,
  "credit" DECIMAL(24,6) NOT NULL,
  "closing" DECIMAL(24,6) NOT NULL,
  CONSTRAINT "AccountBalance_pkey" PRIMARY KEY ("month","code")
);
INSERT INTO "Indicator" ("id","name","nameKey","unit","calculation","updatedAt") VALUES
  ('stock_turnover','Giro de estoque','giro de estoque','ratio','stock-turnover',CURRENT_TIMESTAMP),
  ('stock_days','Prazo médio de estocagem','prazo medio de estocagem','days','stock-days',CURRENT_TIMESTAMP),
  ('payment_days','Prazo médio de pagamento','prazo medio de pagamento','days','payment-days',CURRENT_TIMESTAMP),
  ('receipt_days','Prazo médio de recebimento','prazo medio de recebimento','days','receipt-days',CURRENT_TIMESTAMP),
  ('financial_cycle','Ciclo financeiro','ciclo financeiro','days','financial-cycle',CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
