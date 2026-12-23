-- Contas existentes já usam senha própria: o padrão mantém o acesso delas como está.
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
