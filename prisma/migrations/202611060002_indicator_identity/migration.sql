BEGIN;
ALTER TABLE "Indicator" ADD COLUMN "nameKey" TEXT;
UPDATE "Indicator" SET "nameKey"=lower(btrim(name));
ALTER TABLE "Indicator" ALTER COLUMN "nameKey" SET NOT NULL;
CREATE UNIQUE INDEX "Indicator_nameKey_key" ON "Indicator"("nameKey");
ALTER TABLE "Target" ADD CONSTRAINT "Target_referenceId_fkey" FOREIGN KEY ("referenceId") REFERENCES "IndustryReference"(id) ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
