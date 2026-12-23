BEGIN;
-- AlterTable
ALTER TABLE "Target" ADD COLUMN     "evidenceNote" TEXT,
ADD COLUMN     "indicatorId" TEXT,
ADD COLUMN     "indicatorName" TEXT,
ADD COLUMN     "manualValue" DECIMAL(24,6),
ADD COLUMN     "referenceId" TEXT,
ADD COLUMN     "unit" TEXT;

-- CreateTable
CREATE TABLE "Indicator" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "calculation" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Indicator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndustryReference" (
    "id" TEXT NOT NULL,
    "organization" TEXT NOT NULL,
    "metricKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" DECIMAL(20,6),
    "unit" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "publishedDate" TEXT,
    "sourceUrl" TEXT NOT NULL,
    "methodology" TEXT NOT NULL,
    "verification" TEXT NOT NULL,
    "revisionOf" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IndustryReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashScenario" (
    "id" TEXT NOT NULL,
    "storeId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "openingBalance" DECIMAL(20,2),
    "reserve" DECIMAL(20,2) NOT NULL,
    "input" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "revisionOf" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashScenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncJob" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "storeIds" INTEGER[],
    "status" TEXT NOT NULL DEFAULT 'queued',
    "activeKey" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "SyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncBatch" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "runId" TEXT,
    "errorCode" TEXT,

    CONSTRAINT "SyncBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IndustryReference_organization_metricKey_createdAt_idx" ON "IndustryReference"("organization", "metricKey", "createdAt");

-- CreateIndex
CREATE INDEX "CashScenario_storeId_createdAt_idx" ON "CashScenario"("storeId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SyncJob_activeKey_key" ON "SyncJob"("activeKey");

-- CreateIndex
CREATE INDEX "SyncJob_status_createdAt_idx" ON "SyncJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SyncBatch_status_nextAttemptAt_idx" ON "SyncBatch"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "SyncBatch_jobId_startDate_endDate_key" ON "SyncBatch"("jobId", "startDate", "endDate");


INSERT INTO "Indicator" (id,name,unit,calculation,"updatedAt") VALUES
('sales','Vendas PDV','currency','sales',CURRENT_TIMESTAMP),
('margin','Margem bruta','percentage',NULL,CURRENT_TIMESTAMP),
('loss','Perdas operacionais','percentage',NULL,CURRENT_TIMESTAMP),
('growth','Crescimento das vendas','percentage','growth',CURRENT_TIMESTAMP),
('efficiency','Eficiência operacional','percentage',NULL,CURRENT_TIMESTAMP);
UPDATE "Target" t SET "indicatorId"=t.kind,"indicatorName"=i.name,unit=i.unit FROM "Indicator" i WHERE i.id=t.kind;
ALTER TABLE "Target" ALTER COLUMN "indicatorId" SET NOT NULL, ALTER COLUMN "indicatorName" SET NOT NULL, ALTER COLUMN unit SET NOT NULL;

-- AddForeignKey
ALTER TABLE "Target" ADD CONSTRAINT "Target_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "Indicator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashScenario" ADD CONSTRAINT "CashScenario_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncBatch" ADD CONSTRAINT "SyncBatch_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "SyncJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE FUNCTION preserve_reference_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Referências publicadas são imutáveis; registre uma nova revisão'; END; $$;
CREATE TRIGGER "IndustryReference_immutable" BEFORE UPDATE OR DELETE ON "IndustryReference" FOR EACH ROW EXECUTE FUNCTION preserve_reference_record();
ALTER TABLE "CashScenario" ADD CONSTRAINT "CashScenario_reserve_nonnegative" CHECK(reserve>=0);
ALTER TABLE "SyncBatch" ADD CONSTRAINT "SyncBatch_four_days" CHECK("endDate">="startDate" AND ("endDate"::date-"startDate"::date)<=3);
ALTER TABLE "SyncBatch" ADD COLUMN "completedUnits" INTEGER NOT NULL DEFAULT 0;

INSERT INTO "IndustryReference" (id,organization,"metricKey",name,value,unit,period,"publishedDate","sourceUrl",methodology,verification,"createdBy") VALUES
('abras-loss-2025','ABRAS','loss','Perdas operacionais médias','1.82','percentage','2025','2026-05-04','https://www.abras.com.br/comites/eficiencia-operacional/noticias/35085/eficiencia-operacional-sobe-para-9818-aponta-pesquisa-da-abras','Média setorial publicada na pesquisa de eficiência com dados de 2025. Não equivale automaticamente a uma categoria de ajuste ou perda do ERP.','official_checked','seed-run6'),
('abras-efficiency-2025','ABRAS','efficiency','Eficiência operacional','98.18','percentage','2025','2026-05-04','https://www.abras.com.br/comites/eficiencia-operacional/noticias/35085/eficiencia-operacional-sobe-para-9818-aponta-pesquisa-da-abras','Indicador setorial de eficiência divulgado para 2025. Adoção de meta exige conferir equivalência metodológica; não homologa uma apuração da empresa.','official_checked','seed-run6'),
('apas-ivs-method','APAS','ivs','Índice de Vendas dos Supermercados',NULL,'percentage','Metodologia',NULL,'https://apas.com.br/indice-de-vendas-dos-supermercados-ivs/','Acompanha faturamento de supermercados paulistas em duas bases: mesmas lojas e todas as lojas. A série detalhada depende de acesso autorizado à APAS; nenhum valor foi presumido.','official_checked','seed-run6'),
('apas-ips-method','APAS','ips','Índice de Preços dos Supermercados',NULL,'percentage','Metodologia',NULL,'https://apas.com.br/indice-de-precos-dos-supermercados-ips/','Acompanha variações de preços no setor paulista, com 225 itens em seis categorias. Não é margem nem crescimento real de vendas; série detalhada requer publicação ou acesso autorizado.','official_checked','seed-run6');
COMMIT;
