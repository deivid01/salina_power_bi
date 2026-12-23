-- Vendas por dia, loja e produto: base do ABC por seção, grupo, subgrupo e produto em qualquer período.
CREATE TABLE "ProductDaily" (
  "storeId" INTEGER NOT NULL,
  "date" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "quantity" DECIMAL(24,6) NOT NULL,
  "sales" DECIMAL(24,6) NOT NULL,
  "replacementCost" DECIMAL(24,6) NOT NULL,
  CONSTRAINT "ProductDaily_pkey" PRIMARY KEY ("storeId","date","productId")
);
