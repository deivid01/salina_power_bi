ALTER TABLE "User" ADD COLUMN "username" TEXT;
UPDATE "User" SET "username" = lower(btrim("email"));
-- Colisões após normalização interrompem a migration; nenhum usuário é renomeado arbitrariamente.
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
ALTER TABLE "User" ALTER COLUMN "username" SET NOT NULL,
  ALTER COLUMN "email" DROP NOT NULL;
