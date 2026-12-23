BEGIN;
ALTER TABLE "SyncBatch" ADD COLUMN "storeIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
UPDATE "SyncBatch" b SET "storeIds"=j."storeIds" FROM "SyncJob" j WHERE b."jobId"=j.id;
ALTER TABLE "SyncBatch" ALTER COLUMN "storeIds" DROP DEFAULT;

CREATE FUNCTION salina_search_key(value TEXT) RETURNS TEXT IMMUTABLE LANGUAGE SQL AS $$
  SELECT regexp_replace(btrim(lower(translate(value,'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç','AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc'))),'\s+',' ','g');
$$;
UPDATE "Indicator" SET "nameKey"=salina_search_key(name);
ALTER TABLE "IndustryReference"
  ADD COLUMN category TEXT NOT NULL DEFAULT 'outros',
  ADD COLUMN aliases TEXT NOT NULL DEFAULT '',
  ADD COLUMN "publicationTitle" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "referenceYear" INTEGER,
  ADD COLUMN "documentType" TEXT NOT NULL DEFAULT 'pesquisa',
  ADD COLUMN classification TEXT NOT NULL DEFAULT 'sector_observation',
  ADD COLUMN "searchText" TEXT NOT NULL DEFAULT '';
CREATE INDEX "IndustryReference_category_referenceYear_documentType_idx" ON "IndustryReference"(category,"referenceYear","documentType");
CREATE FUNCTION index_industry_reference() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  NEW."searchText"=salina_search_key(concat_ws(' ',NEW.organization,NEW.name,NEW."metricKey",NEW.methodology,NEW.aliases,NEW."publicationTitle",NEW.category,NEW.period));
  RETURN NEW;
END; $$;
CREATE TRIGGER "IndustryReference_search" BEFORE INSERT ON "IndustryReference" FOR EACH ROW EXECUTE FUNCTION index_industry_reference();
-- Apenas metadados novos são preenchidos; valores e publicações históricas ficam intactos.
ALTER TABLE "IndustryReference" DISABLE TRIGGER "IndustryReference_immutable";
UPDATE "IndustryReference" SET
 category=CASE "metricKey" WHEN 'loss' THEN 'perdas' WHEN 'efficiency' THEN 'eficiencia' WHEN 'ivs' THEN 'vendas' WHEN 'ips' THEN 'precos' ELSE 'outros' END,
 aliases=CASE "metricKey" WHEN 'loss' THEN 'perdas operacionais quebras desperdicio' WHEN 'efficiency' THEN 'eficiencia operacional produtividade' WHEN 'ivs' THEN 'crescimento das vendas faturamento IVS APAS' WHEN 'ips' THEN 'inflacao precos IPS APAS' ELSE '' END,
 "referenceYear"=CASE WHEN period ~ '^\d{4}$' THEN period::integer ELSE NULL END,
 "documentType"=CASE WHEN value IS NULL THEN 'metodologia' ELSE 'noticia' END,
 classification=CASE WHEN value IS NULL THEN 'methodology' ELSE 'sector_observation' END,
 "publicationTitle"=CASE WHEN organization='ABRAS' THEN 'Pesquisa de Eficiência Operacional ABRAS 2026' ELSE name END;
UPDATE "IndustryReference" SET "searchText"=salina_search_key(concat_ws(' ',organization,name,"metricKey",methodology,aliases,"publicationTitle",category,period));
ALTER TABLE "IndustryReference" ENABLE TRIGGER "IndustryReference_immutable";

INSERT INTO "IndustryReference" (id,organization,"metricKey",name,value,unit,period,"publishedDate","sourceUrl",methodology,verification,"createdBy",category,aliases,"publicationTitle","referenceYear","documentType",classification) VALUES
('abras-net-profit-2024','ABRAS','net_profit','Margem de lucro líquido média','2.9','percentage','2024',NULL,'https://superhiper.abras.com.br/pdf/313.pdf','SuperHiper, maio de 2025, página 112. Percentual do lucro líquido sobre o faturamento; 413 empresas respondentes, representando 60,7% do setor. Média histórica observada em 2024, não meta recomendada. Apuração contábil da empresa exige equivalência de base e componentes.','official_checked','seed-run7','rentabilidade','lucro liquido margem liquida rentabilidade liquida resultado liquido','SuperHiper maio 2025 — Ranking ABRAS 2025',2024,'pesquisa','historical_average'),
('abras-flvo-conventional-2025','ABRAS','flvo_loss','Perdas FLVO — varejo convencional nacional','5.04','percentage','2025','2026-06-30','https://www.abras.com.br/comites/eficiencia-operacional/noticias/35086/minas-gerais-recupera-eficiencia-operacional','Pesquisa ABRAS 2026, dados de 2025: perdas de frutas, legumes, verduras e ovos (FLVO), formato convencional, referência nacional citada em matéria sobre Minas Gerais. Não é participação da seção nas perdas totais nem meta de quebra da loja; compatibilidade com o ERP não validada.','official_checked','seed-run7','perdas','quebras hortifruti hortifrutigranjeiros FLV FLVO frutas legumes verduras ovos perdas','Minas Gerais recupera eficiência operacional',2025,'noticia','sector_observation'),
('abras-flvo-cashcarry-2025','ABRAS','flvo_loss','Perdas FLVO — atacado e atacarejo nacional','5.45','percentage','2025','2026-06-30','https://www.abras.com.br/comites/eficiencia-operacional/noticias/35086/minas-gerais-recupera-eficiencia-operacional','Referência nacional de perdas da seção FLVO em atacado/atacarejo, dados de 2025 na Pesquisa ABRAS 2026. Recorte de formato diferente do varejo convencional. Referência contextual; não utilizar automaticamente como meta de quebra da loja.','official_checked','seed-run7','perdas','quebras hortifruti hortifrutigranjeiros FLV FLVO frutas legumes verduras ovos perdas','Minas Gerais recupera eficiência operacional',2025,'noticia','sector_observation'),
('abras-loss-conventional-2025','ABRAS','loss','Perdas — varejo convencional nacional','2.15','percentage','2025','2026-06-30','https://www.abras.com.br/comites/eficiencia-operacional/noticias/35086/minas-gerais-recupera-eficiencia-operacional','Pesquisa ABRAS 2026, dados de 2025. Ineficiência operacional nacional no formato convencional. Não equivale à média de todos os formatos (1,82%) nem à perda isolada de FLVO. Exige conferência de formato e metodologia.','official_checked','seed-run7','perdas','perdas operacionais quebras convencional supermercado','Minas Gerais recupera eficiência operacional',2025,'noticia','sector_observation');
COMMIT;
